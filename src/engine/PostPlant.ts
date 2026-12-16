import type {
  ActiveUtilityInstance, DefuseCue, LivePlayerState, Player, Point2D, SiteZone, TacticalMapData,
} from '../types';
import { checkLineOfSight, distance, isPointWalkable, isSegmentWalkable, pointInPolygon } from './Navigation';
import type { TacticalEventOutput } from './TacticalAI';

export const DEFUSE_DURATION_SEC = 7;
export const HALF_DEFUSE_SEC = DEFUSE_DURATION_SEC / 2;
export const DEFUSE_RADIUS = 24;
const EPS = 1e-8;

type DefusePhase = 'NONE' | 'FAKE_TAPPING' | 'BAITING_ANGLE' | 'STICKING_DEFUSE' | 'CLEARING_HALF';

/** One physical interaction per spike. Operator ownership survives closer arrivals, but
 * not death, movement, manual overrides or contact. Only the checkpoint transfers. */
export class DefuseDuel {
  phase: DefusePhase = 'NONE';
  defuserId: string | null = null;
  progressSec = 0;
  half = false;
  attempted = false;
  phaseTimerSec = 0;
  cue?: DefuseCue;
  readonly alert = { active: false, reactAtSec: 0, expiresAtSec: 0, listeners: [] as string[] };
  private stopAtHalf = false;
  private interruptedAt = -Infinity;

  get operatorId() {
    return this.phase === 'FAKE_TAPPING' || this.phase === 'STICKING_DEFUSE' ? this.defuserId : null;
  }
  get isFake() { return this.phase === 'FAKE_TAPPING' || this.phase === 'BAITING_ANGLE'; }
  get neededSec() { return DEFUSE_DURATION_SEC - this.progressSec; }

  interrupt(now: number): void {
    this.progressSec = this.half ? HALF_DEFUSE_SEC : 0;
    this.phase = 'NONE';
    this.defuserId = null;
    this.cue = undefined;
    this.interruptedAt = now;
  }

  heard(id: string, now: number) {
    return this.alert.active && now >= this.alert.reactAtSec && now < this.alert.expiresAtSec &&
      this.alert.listeners.includes(id);
  }

  // A tap announces the spike, never the operator's identity, position or intention.
  private tap(now: number, spike: Point2D, attackers: LivePlayerState[], audibleRadius: number) {
    const listeners = attackers.filter(p => distance(p.position, spike) <= audibleRadius)
      .sort((a, b) => distance(a.position, spike) - distance(b.position, spike));
    this.alert.active = listeners.length > 0;
    this.alert.reactAtSec = now + 0.18;
    this.alert.expiresAtSec = now + 3.2;
    this.alert.listeners = listeners.map(p => p.playerId);
  }

  step(args: {
    now: number; dt: number; clock: number; spike: Point2D; audibleRadius: number;
    def: LivePlayerState; roster?: Player; attackers: LivePlayerState[]; allies: number;
    exposed: boolean; inSmoke: boolean; disciplined: boolean; output: TacticalEventOutput;
    soloIQ?: number;
  }): boolean {
    const { now, dt, clock, spike, def, roster, attackers, allies, exposed, inSmoke, output } = args;
    const announce = (label: string) => {
      this.cue = { atSec: now, playerId: def.playerId, handle: def.handle, label };
      output.commentaryMessages.push({ text: def.handle + ' · ' + label, category: 'SPIKE', importance: 'highlight' });
    };
    // Preserve the timing/sound rules. A solo player's style changes only
    // whether and how long they risk a tap when there is spare time.
    const skill = allies === 1 && args.soloIQ !== undefined
      ? 54 + args.soloIQ * 0.4
      : ((roster?.gameSense ?? 82) + (roster?.clutch ?? 82)) / 2;
    const margin = clock - this.neededSec;
    const force = attackers.length > 0 && (margin <= 0.85 || (inSmoke && def.hp <= 30));
    const release = (half: boolean) => {
      this.phase = half ? 'CLEARING_HALF' : 'BAITING_ANGLE';
      this.progressSec = this.half ? HALF_DEFUSE_SEC : 0;
      const baitWindow = args.soloIQ === undefined ? 2.1 : 1.1 + args.soloIQ / 100;
      this.phaseTimerSec = Math.min(half ? 1.25 : baitWindow, clock - this.neededSec - 0.35);
      def.aiState = half ? 'RETAKE_EXEC' : 'FAKE_DEFUSE';
      def.intentLabel = half ? '半拆存盘 · 停拆清人' : '假拆诱敌 · 松手架枪';
    };

    if (!attackers.length && this.phase === 'FAKE_TAPPING') this.phase = 'STICKING_DEFUSE';
    if (this.phase === 'BAITING_ANGLE' || this.phase === 'CLEARING_HALF') {
      this.phaseTimerSec -= dt;
      if (attackers.length && !force && this.phaseTimerSec > EPS) return true;
      this.phase = 'NONE';
      this.defuserId = null;
      this.cue = undefined;
    }
    if (exposed && !force && this.phase !== 'FAKE_TAPPING') {
      if (this.defuserId) this.interrupt(now);
      return false;
    }

    if (this.phase === 'NONE') {
      const canProbe = !force && !this.half && !this.attempted && attackers.length > 0 &&
        margin >= (args.disciplined ? 2.4 : 3.2) && skill >= 78;
      const bait = canProbe && attackers.length === 1 && allies <= 2;
      this.stopAtHalf = canProbe && attackers.length >= 2 && allies <= 2 && skill >= 80;
      this.attempted ||= bait || this.stopAtHalf;
      this.defuserId = def.playerId;
      this.tap(now, spike, attackers, args.audibleRadius);
      output.defuseStarted = true;
      if (bait) {
        this.phase = 'FAKE_TAPPING';
        this.phaseTimerSec = Math.min(1, Math.max(0.5, 0.75 - (skill - 80) / 80));
        output.fakeDefuseTriggered = { defuserId: def.playerId, defuserHandle: def.handle };
        announce('假拆诱敌');
      } else {
        this.phase = 'STICKING_DEFUSE';
        if (force) announce(inSmoke ? '顶烟强拆' : '极限强拆');
      }
    }

    // The frame that released an old operator cannot also advance a new one.
    const elapsed = this.interruptedAt === now ? 0 : dt;
    if (this.phase === 'FAKE_TAPPING') {
      def.aiState = 'FAKE_DEFUSE';
      def.intentLabel = '假拆诱敌 · 轻点爆能器';
      this.phaseTimerSec -= elapsed;
      this.progressSec += elapsed;
      if (this.phaseTimerSec <= EPS) release(false);
      return true;
    }

    def.aiState = 'DEFUSING';
    def.intentLabel = force ? (inSmoke ? '顶烟强拆' : '极限强拆') :
      this.half ? '继续后半拆' : this.stopAtHalf ? '抢半拆检查点' : '正在拆除爆能器';
    this.progressSec += elapsed;
    if (!this.half && this.progressSec + EPS >= HALF_DEFUSE_SEC) {
      this.half = true;
      this.progressSec = Math.max(this.progressSec, HALF_DEFUSE_SEC);
      const stop = this.stopAtHalf && attackers.length > 0 && !force;
      announce('爆能器半拆已存（50%）' + (stop ? ' · 停拆清人' : ''));
      if (stop) release(true);
    }
    if (this.progressSec + EPS >= DEFUSE_DURATION_SEC) {
      this.progressSec = DEFUSE_DURATION_SEC;
      output.spikeDefusedNow = { defuserId: def.playerId };
      def.ultPoints = Math.min(def.maxUltPoints, def.ultPoints + 1);
      this.defuserId = null;
      this.phase = 'NONE';
    }
    return true;
  }
}

type Guard = { position: Point2D; watchPoint: Point2D };

/** Prefer map-authored off-site cover. Subsequent guards fan out rather than
 * stacking on the same corner. Never use a hidden opponent to rank a position. */
export function chooseGuard(map: TacticalMapData, zone: SiteZone, spike: Point2D, others: Map<string, Guard>): Guard {
  const spots = map.postPlantSpots.filter(s => s.site === zone.site);
  const occupied = Array.from(others.values());
  const available = spots.filter(s => !occupied.some(o => distance(o.position, s.position) < 24));
  const backups = zone.defaultPostPlantPositions.map(position => ({ position, watchPoint: spike }));
  const pool = available.length ? available : backups.length ? backups : spots;
  let best = pool[others.size % pool.length];
  let bestScore = -Infinity;
  for (const spot of pool) {
    const p = spot.position;
    if (!isPointWalkable(map, p, 2)) continue;
    const spacing = Math.min(90, ...occupied.map(o => distance(o.position, p)));
    const covered = checkLineOfSight(map, p, spike) === 'wall';
    const score = spacing + (covered ? 40 : 0) + (pointInPolygon(p, zone.plantPolygon) ? 0 : 30)
      - Math.max(0, distance(p, spike) - 155) * 0.5;
    if (score > bestScore) { bestScore = score; best = spot; }
  }
  return best ?? { position: zone.center, watchPoint: spike };
}

/** Only evaluate angles the actor can currently see; accept a short, walkable
 * step behind cover only when it isolates exactly one of the visible opponents. */
export function isolateAngle(
  map: TacticalMapData, origin: Point2D, opponents: LivePlayerState[], effects: ActiveUtilityInstance[],
): Point2D | null {
  const visible = opponents.filter(p => distance(origin, p.position) < 320 &&
    checkLineOfSight(map, origin, p.position, effects) === 'clear');
  if (visible.length < 2) return null;
  for (const r of [18, 34, 50]) {
    for (let i = 0; i < 12; i++) {
      const angle = i * Math.PI / 6;
      const p = { x: origin.x + r * Math.cos(angle), y: origin.y + r * Math.sin(angle) };
      if (!isSegmentWalkable(map, origin, p, 2)) continue;
      const exposed = visible.filter(e => checkLineOfSight(map, p, e.position, effects) === 'clear');
      if (exposed.length === 1) return p;
    }
  }
  return null;
}
