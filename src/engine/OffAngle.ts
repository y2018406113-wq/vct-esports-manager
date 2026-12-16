import type { LivePlayerState, Point2D, TacticalMapData, TeamSide } from '../types';
import { checkLineOfSight, distance, isSegmentWalkable, pointToSegmentDistance } from './Navigation';
import { createSeededRng } from './SeededRng';

const NORMAL_NEAR = 85; // Like CombatResolver, close footsteps do not allow a free blind spot.
const FIRE_WINDOW = 0.62;
const CHAIN_WINDOW = 1.6;
const CORNER_REACH = 98;
const CLEAR_DOT = Math.cos(Math.PI * 0.48);
const labels = {
  setup: '偏离常规枪线，贴掩体藏位',
  pass: '暂不扣扳机，放过第一身位',
  scanned: '藏位被探测道具发现，放弃伏击',
  cleared: '藏位被主动清角发现，放弃伏击',
  shot: '抓到背身窗口，开枪偷袭',
  kill: '非常规点位偷到背身击杀',
  multi: '非常规点位连抓背身，完成连杀',
  counter: '藏位被排查后遭反杀',
} as const;
type Moment = keyof typeof labels;
type Hold = { position: Point2D; watch: Point2D };

function distanceToCover(map: TacticalMapData, p: Point2D): number {
  let nearest = 26;
  for (const wall of map.collisionPolygons) {
    if (!wall.blocksSight && !wall.blocksVision) continue;
    for (let i = 0, j = wall.points.length - 1; i < wall.points.length; j = i++) {
      nearest = Math.min(nearest, pointToSegmentDistance(p, wall.points[j]!, wall.points[i]!));
    }
  }
  return nearest;
}

/** Move off the expected crosshair line, but stay on real reachable floor next to solid cover. */
export function offAngleHold(map: TacticalMapData, base: Hold, turn: number): Hold | undefined {
  const { position, watch } = base;
  const dx = watch.x - position.x, dy = watch.y - position.y, size = Math.hypot(dx, dy);
  if (size < 55) return;
  const x = dx / size, y = dy / size;
  for (const side of [turn, -turn]) for (const gap of [31, 43, 57]) for (const depth of [0, -16, 16]) {
    const p = { x: position.x - y * gap * side + x * depth, y: position.y + x * gap * side + y * depth };
    if (!isSegmentWalkable(map, position, p, 3) || distanceToCover(map, p) >= 26) continue;
    if (checkLineOfSight(map, p, watch) === 'clear') return { position: p, watch };
  }
}

interface Setup extends Hold {
  actor: LivePlayerState;
  postPlant: boolean;
  deadline: number;
  wait: boolean;
  armed: boolean;
  arrived: boolean;
  used: boolean;
  passedId?: string;
  passedUntil?: number;
  firstShot?: number;
  kills: number;
}

export class OffAngleRound {
  readonly stats = { attempts: 0, setups: 0, scanned: 0, cleared: 0, passes: 0,
    shots: 0, hits: 0, kills: 0, multiKills: 0, counterKills: 0 };
  private plans = new Map<string, Setup>();
  private exposed = new Map<string, number>();
  private considered = new Set<string>();
  private attempted: Record<TeamSide, boolean> = { A: false, B: false };
  private rolls: Record<TeamSide, number> = { A: 1, B: 1 };
  private moments: Array<{ text: string; kill: boolean }> = [];
  private seed = '';

  resetRound(seed: string, map: TacticalMapData, round: number) {
    this.plans.clear();
    this.exposed.clear();
    this.considered.clear();
    this.moments.length = 0;
    this.attempted.A = this.attempted.B = false;
    this.seed = JSON.stringify([seed, 'off-angle', map.id, round]);
    this.rolls.A = createSeededRng(this.seed + ':A')();
    this.rolls.B = createSeededRng(this.seed + ':B')();
  }

  private report(p: LivePlayerState, kind: Moment) {
    this.moments.push({ text: p.handle + ' · ' + labels[kind],
      kill: kind === 'kill' || kind === 'multi' || kind === 'counter' });
  }

  drain() { return this.moments.length ? this.moments.splice(0) : undefined; }

  maySetUp(p: LivePlayerState, postPlant: boolean) {
    return this.plans.has(p.playerId) || (!this.attempted[p.teamSide] && !this.considered.has(p.playerId) &&
      this.rolls[p.teamSide] < (postPlant ? 0.12 : 0.19));
  }

  place(map: TacticalMapData, actor: LivePlayerState, base: Hold, now: number, postPlant: boolean) {
    const old = this.plans.get(actor.playerId);
    if (old) { old.used = true; return old; }
    if (!this.maySetUp(actor, postPlant) || distance(actor.position, base.position) > CORNER_REACH) return;
    this.considered.add(actor.playerId);
    const rng = createSeededRng(this.seed + ':' + actor.playerId);
    const spot = offAngleHold(map, base, rng() < 0.5 ? 1 : -1);
    if (!spot) return;
    // Pre-plant defenders can be in position well before an execute reaches them.
    const plan: Setup = { ...spot, actor, postPlant, deadline: now + (postPlant ? 5.5 : 18),
      wait: rng() < 0.61, armed: false, arrived: false, used: true, kills: 0 };
    this.plans.set(actor.playerId, plan);
    this.attempted[actor.teamSide] = true;
    this.stats.attempts++;
    return plan;
  }

  refresh(now: number, postPlant: boolean, allowed: (p: LivePlayerState) => boolean,
    seen: (oppositeSide: TeamSide, id: string) => boolean) {
    for (const [id, p] of this.plans) {
      p.armed = false; // Evasion, objective and coach overrides never leave live fire discipline behind.
      if (!p.used || !p.actor.alive || p.postPlant !== postPlant || !allowed(p.actor) || now >= p.deadline ||
          (p.firstShot !== undefined && now >= p.firstShot + CHAIN_WINDOW)) {
        this.plans.delete(id);
      } else if ((p.actor.revealedTimer ?? 0) > 0) {
        this.cancel(p, now, 'scanned');
      } else if (p.firstShot === undefined && seen(p.actor.teamSide === 'A' ? 'B' : 'A', id)) {
        this.cancel(p, now, 'cleared');
      }
      p.used = false;
    }
  }

  arm(actor: LivePlayerState) {
    const plan = this.plans.get(actor.playerId);
    if (!plan || actor.blindTimer || distance(actor.position, plan.position) > 3) return;
    plan.armed = true;
    actor.facingRad = Math.atan2(plan.watch.y - actor.position.y, plan.watch.x - actor.position.x);
    if (plan.arrived) return;
    plan.arrived = true;
    this.stats.setups++;
    this.report(actor, 'setup');
  }

  ready(playerId: string) { return this.plans.get(playerId)?.armed ?? false; }
  hasSetup(playerId: string) { return this.plans.has(playerId); }
  get hasPlans() { return this.plans.size > 0; }

  private cancel(plan: Setup, now: number, why: 'scanned' | 'cleared') {
    this.plans.delete(plan.actor.playerId);
    if (plan.firstShot !== undefined) return; // Firing already gave the ambush away.
    this.exposed.set(plan.actor.playerId, now + 2.5);
    this.stats[why]++;
    this.report(plan.actor, why);
  }

  /** Called only on a real, clear contact already acquired within the normal visibility cone. */
  ignorePassed(shooter: LivePlayerState, enemy: LivePlayerState, now: number, angle: number, gap: number) {
    const plan = this.plans.get(shooter.playerId);
    if (!plan?.armed) return false;
    if (!(enemy.blindTimer ?? 0) && (gap <= NORMAL_NEAR || this.towardsShooter(enemy, angle) >= CLEAR_DOT)) {
      if (plan.firstShot === undefined) this.cancel(plan, now, 'cleared');
      return false;
    }
    return enemy.playerId === plan.passedId && now < (plan.passedUntil ?? 0);
  }

  private towardsShooter(enemy: LivePlayerState, shooterToEnemy: number) {
    return -Math.cos(enemy.facingRad - shooterToEnemy);
  }

  /** A legitimate firing opportunity, including the initial reaction timer and cooldown. */
  beforeShot(shooter: LivePlayerState, enemy: LivePlayerState, now: number, angle: number, gap: number, enemies: number) {
    const plan = this.plans.get(shooter.playerId);
    if (!plan?.armed) return;
    const rear = gap > NORMAL_NEAR && gap <= 230 && this.towardsShooter(enemy, angle) < -0.32;
    if (rear && plan.firstShot === undefined && plan.wait && !plan.passedId && enemies >= 2) {
      plan.passedId = enemy.playerId;
      plan.passedUntil = now + FIRE_WINDOW;
      this.stats.passes++;
      this.report(shooter, 'pass');
      return 'wait';
    }
    plan.firstShot ??= now;
    if (!rear) return;
    this.stats.shots++;
    if (now === plan.firstShot) this.report(shooter, 'shot');
    return 'rear';
  }

  fired(shooter: LivePlayerState, now: number) {
    const plan = this.plans.get(shooter.playerId);
    if (!plan) return;
    if (!plan.armed) this.plans.delete(shooter.playerId);
    else plan.firstShot ??= now;
  }

  hit() { this.stats.hits++; }

  kill(shooter: LivePlayerState, victim: LivePlayerState, rear: boolean, now: number) {
    if (rear) {
      const plan = this.plans.get(shooter.playerId);
      if (plan) {
        plan.kills++;
        this.stats.kills++;
        if (plan.kills === 2) this.stats.multiKills++;
        this.report(shooter, plan.kills === 2 ? 'multi' : 'kill');
      }
    }
    if ((this.exposed.get(victim.playerId) ?? -Infinity) >= now) {
      this.exposed.delete(victim.playerId);
      this.stats.counterKills++;
      this.report(victim, 'counter');
    }
  }
}
