import { playerStyle } from '../data/playerStyle';
import type { BuyTier, DroppedWeapon, LivePlayerState, MicroStyle, Player, Point2D, TacticalMapData, TeamSide } from '../types';
import { WEAPON_PICKUP_RANGE } from './CombatResolver';
import { WEAPON_TIER_ORDER } from './EconomyManager';
import { nearbyHazards } from './AreaEffects';
import { checkLineOfSight, distance, isSegmentWalkable, pointToSegmentDistance } from './Navigation';
import type { TacticalEventOutput } from './TacticalAI';
import type { UtilitySystem } from './UtilitySystem';

type Actor = LivePlayerState;
type Scene = 'opening' | 'paired' | 'flank' | 'intercept' | 'flash' | 'smoke' | 'area' | 'trade' | 'advantage' | 'clutch' | 'eco';
type Pace = Readonly<{ scene: Scene; label: string; factor: number }>;
const PACES = {
  flash: { scene: 'flash', label: '吃闪急停，等视野恢复', factor: 0 },
  smoke: { scene: 'smoke', label: '烟边收步，等队友', factor: 0 },
  advantage: { scene: 'advantage', label: '人数领先，放慢脚步等补位', factor: 0.86 },
  intercept: { scene: 'intercept', label: '转身绕后，抢回防路线', factor: 1.04 },
  deepIntercept: { scene: 'intercept', label: '转身绕后，抢回防路线', factor: 1.07 },
  flank: { scene: 'flank', label: '放慢脚步，单摸控边', factor: 0.94 },
  deepFlank: { scene: 'flank', label: '放慢脚步，单摸控边', factor: 0.87 },
  pair: { scene: 'paired', label: '身边有队友，提速探点', factor: 1.05 },
  wait: { scene: 'paired', label: '先等补枪位，再探前点', factor: 0.88 },
  support: { scene: 'opening', label: '压住节奏，跟进补位', factor: 0.93 },
} as const satisfies Record<string, Pace>;
type Detour = { scene: 'trade' | 'eco'; label: string; goal: Point2D; until: number; dropId?: string; trade?: boolean };
type Local = { actor: Actor; allies: Actor[]; now: number; map: TacticalMapData; util: UtilitySystem };
export type DetourInput = Local & { drops?: readonly DroppedWeapon[]; tier?: BuyTier; inDuel?: () => boolean };
export type PaceInput = Local & {
  opponents: number; next: Point2D; flank: boolean; intercept?: boolean; opening: boolean; coordinating?: boolean;
};
type Motion = {
  style: Readonly<MicroStyle>;
  press?: Pace;
  nextScan: number;
  seenSmoke?: Set<string>;
  brakeUntil?: number;
  advantageUntil?: number;
  detour?: Detour;
};

function hasNearAlly(p: Actor, allies: Actor[], gap: number) {
  for (const ally of allies) if (ally !== p && distance(ally.position, p.position) < gap) return true;
  return false;
}

function hasFollower({ actor: p, allies, next, map, util }: PaceInput, maxGap: number) {
  const { x, y } = p.position;
  const dx = next.x - x, dy = next.y - y;
  for (const ally of allies) if (ally !== p && !ally.blindTimer && !ally.disarmedSec &&
    (ally.position.x - x) * dx + (ally.position.y - y) * dy < 0 &&
    distance(ally.position, p.position) <= maxGap &&
    checkLineOfSight(map, p.position, ally.position, util.activeUtilities) === 'clear') return true;
  return false;
}

/** No hidden enemy coordinates, independent random draw or rating/aim buffs.
 * All temporary state is scoped to a single round, including repeated buy-phase setup. */
export class PlayerMicro {
  private readonly actors = new Map<string, Motion>();
  private readonly announced = new Set<string>();
  private loss?: { side: TeamSide; at: number; position: Point2D };
  private readonly taken = new Set<string>();

  constructor(roster: Record<string, Player>, matchStyles?: ReadonlyMap<string, Readonly<MicroStyle>>) {
    for (const [id, player] of Object.entries(roster)) {
      const style = matchStyles?.get(id) ?? playerStyle(player);
      const press: Pace | undefined = style.aggression >= 82
        ? { scene: 'opening', label: '主动前压抢信息', factor: 1 + (style.aggression - 70) / 200 }
        : undefined;
      this.actors.set(id, { style, press, nextScan: 0 });
    }
  }

  style(p: Actor) { return this.actors.get(p.playerId)?.style; }

  firstLoss(p: Actor, now: number) {
    this.loss = { side: p.teamSide, at: now, position: { ...p.position } };
  }

  // One headline per situation per round. Describe an action, not a predicted success.
  report(output: TacticalEventOutput, actor: Actor, scene: Scene, action: string) {
    if (this.announced.has(scene)) return;
    this.announced.add(scene);
    output.commentaryMessages.push({
      text: '【招牌】' + actor.handle + ' · ' + action, category: 'TACTIC', importance: 'normal',
    });
  }

  /** Before a normal route: allow one short, direct, walkable side step.
   * The simulator remains the sole owner of pickups, kills, duels and economy. */
  detour(ctx: DetourInput): Detour | undefined {
    const { actor: p, allies, now, map, util, drops } = ctx;
    const m = this.actors.get(p.playerId);
    if (!m || p.hasSpike || p.blindTimer || p.disarmedSec || p.duelAgainst || allies.length < 2) return;
    const { aggression, discipline } = m.style;
    const lost = this.loss?.side === p.teamSide && now - this.loss.at < 1.6 ? this.loss : undefined;
    const scavenge = (ctx.tier === 'Eco' || ctx.tier === 'Half') && drops?.length &&
      (WEAPON_TIER_ORDER[p.weaponId] ?? 0) <= 3;
    if (!m.detour && ((!lost && !scavenge) || now < m.nextScan)) return;
    const reach = 32 + 0.32 * aggression + 0.25 * discipline;
    const nearbyEligibleDrop = (drop: DroppedWeapon) => {
      if (!drop.ownerSide || drop.ownerSide === p.teamSide || this.taken.has(drop.id) ||
          (WEAPON_TIER_ORDER[drop.weaponId] ?? 0) < 5) return false;
      const gap = distance(p.position, drop.position);
      return !(gap <= WEAPON_PICKUP_RANGE || gap > reach);
    };
    // No local first-loss event or live detour: if all drops fail the cheap
    // ownership, upgrade or range test, keep the same scan cadence without a
    // redundant visibility sweep. Candidate/path selection order is unchanged.
    if (!m.detour && !lost && scavenge && !drops!.some(nearbyEligibleDrop)) {
      m.nextScan = now + 0.2;
      return;
    }
    if (ctx.inDuel?.()) {
      m.detour = undefined;
      m.nextScan = now + 0.2;
      return;
    }
    const canWalk = (goal: Point2D) =>
      isSegmentWalkable(map, p.position, goal, 2) &&
      checkLineOfSight(map, p.position, goal, util.activeUtilities) === 'clear' &&
      !nearbyHazards(p, map, util).some(z => pointToSegmentDistance(z.center, p.position, goal) < z.radius);
    if (m.detour) {
      const d = m.detour;
      if (now < d.until && distance(p.position, d.goal) > 2 &&
          (!d.dropId || (scavenge && drops!.some(drop => drop.id === d.dropId))) && canWalk(d.goal)) return d;
      m.detour = undefined;
    }
    m.nextScan = now + 0.2;
    if (lost) {
      const gap = distance(p.position, lost.position);
      if (gap >= 14 && gap <= 104 && !allies.some(a => a !== p && !a.hasSpike &&
          distance(a.position, lost.position) < gap)) {
        const follow = aggression >= 76 || (discipline >= 66 && gap < 80);
        const scale = follow ? Math.min(1, 42 / gap) : -20 / gap;
        const goal = { x: p.position.x + (lost.position.x - p.position.x) * scale,
          y: p.position.y + (lost.position.y - p.position.y) * scale };
        if (canWalk(goal)) {
          this.loss = undefined;
          return m.detour = { goal, scene: 'trade', trade: follow, until: now + 0.72,
            label: follow ? '队友先倒，抢身位补枪' : '队友先倒，后撤重整' };
        }
      }
    }
    if (scavenge) {
      for (const drop of drops!) {
        if (!nearbyEligibleDrop(drop) || !canWalk(drop.position)) continue;
        this.taken.add(drop.id);
        return m.detour = { goal: { ...drop.position }, scene: 'eco', dropId: drop.id, until: now + 1.1,
          label: '经济局绕步，尝试偷枪' };
      }
    }
  }

  /** Pace only: never change the captain's route, release a split or cross a wall. */
  pace(ctx: PaceInput): Pace | undefined {
    const { actor: p, now, allies, opponents, next, util, map } = ctx;
    const m = this.actors.get(p.playerId);
    if (!m) return;
    const { aggression, lurk, clutchIQ, discipline } = m.style;
    if ((p.blindTimer ?? 0) > 0) {
      if (discipline >= 72 && !p.hasSpike) return PACES.flash;
      return;
    }
    // Team movement (a rotation already called, a split release or a pack)
    // outranks discretionary waits. A flash still removes you from the fight.
    if (p.hasSpike || ctx.coordinating) return;

    if (discipline >= 72 && aggression < 75) {
      if ((m.brakeUntil ?? 0) > now) return PACES.smoke;
      for (const smoke of util.activeUtilities) {
        if (smoke.utilityType !== 'smoke' || smoke.remainingSec <= 0 || m.seenSmoke?.has(smoke.id) ||
            smoke.ownerSide === p.teamSide) continue;
        const gap = distance(p.position, smoke.position) - smoke.radius;
        if (gap <= 0 || gap > 15 || pointToSegmentDistance(smoke.position, p.position, next) >= smoke.radius ||
            checkLineOfSight(map, p.position, smoke.position) === 'wall') continue;
        // The pause only makes sense if a live teammate can close the gap
        // behind us on this side of the smoke; do not leave a rotation stranded.
        if (!hasFollower(ctx, 95)) continue;
        (m.seenSmoke ??= new Set()).add(smoke.id);
        m.brakeUntil = now + Math.min(smoke.remainingSec, 0.3 + (discipline - 72) / 100);
        return PACES.smoke;
      }
    }
    if (allies.length > opponents && opponents > 0 && discipline >= 76 &&
        (m.advantageUntil ?? Infinity) > now) {
      // A numerical lead alone tells us nothing about the nearest partner's
      // route. Give one local rendezvous a short beat, not a permanent brake
      // while teammates are on another lane or blocked by a wall.
      if (!hasNearAlly(p, allies, 70) && hasFollower(ctx, 105)) {
        m.advantageUntil ??= now + 0.65;
        return PACES.advantage;
      }
      if (m.advantageUntil !== undefined) m.advantageUntil = now;
    }
    if (ctx.intercept && lurk >= 80) {
      return lurk >= 90 ? PACES.deepIntercept : PACES.intercept;
    }
    if (ctx.flank && lurk >= 73 && now >= 2.2) {
      return lurk >= 90 ? PACES.deepFlank : PACES.flank;
    }
    if (ctx.opening && now >= 2.2 && now < 3.8) {
      if (m.press) return m.press;
      if (now >= 3 && aggression >= 62 && clutchIQ >= 82 && discipline >= 65) {
        return hasNearAlly(p, allies, 65) ? PACES.pair : PACES.wait;
      }
      if (discipline >= 80 && aggression < 45) return PACES.support;
    }
  }
}
