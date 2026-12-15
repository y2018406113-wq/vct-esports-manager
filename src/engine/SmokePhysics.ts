import type { ActiveUtilityInstance, LivePlayerState, Point2D, TeamSide } from '../types';
import type { CombatStepContext } from './CombatResolver';
import {
  checkLineOfSight, distance, isPointInSmoke, isPointWalkable, isSegmentWalkable, pointToSegmentDistance,
} from './Navigation';
import { SMOKE_COMBAT_CALIBRATION as cfg } from './SimulationCalibration';

export const silentWeapon = (id: string) => id === 'phantom' || id === 'ghost';
type Pose = { smokeId?: string; ready: boolean; facing: number; position: Point2D };
type Sound = {
  side: TeamSide; smokeId: string; area: Point2D; until: number; range: number;
  kind: 'plant' | 'shot';
};

function preAimed(p: Pose, at: Point2D) {
  const bearing = Math.atan2(at.y - p.position.y, at.x - p.position.x);
  return Math.cos(p.facing - bearing) >= Math.cos(cfg.preAimHalfAngleRad);
}

// 仅修正被烟覆盖的默认静态架点。沿朝向可见的一侧找离烟边一步的位置，
// 留出集结→进点→包点的通路。找不到合法位置则保持原路径，绝不直接改角色坐标。
export function smokeEdgeHold(
  map: CombatStepContext['map'], p: LivePlayerState, anchor: Point2D, watch: Point2D,
  active: ActiveUtilityInstance[],
): Point2D {
  if (p.microCommand !== 'AUTO') return anchor;
  const smoke = active.find(u => u.utilityType === 'smoke' && u.remainingSec > 0 &&
    distance(anchor, u.position) <= u.radius);
  if (!smoke || isPointInSmoke(watch, active)) return anchor;
  // 单团边界可能仍在相邻烟中。只扩展与原架点烟幕连通的烟团，不找无关烟点。
  // 与实际寻路的两侧各 2 单位净空一致；仅相切/薄边相交不应把两个独立架点桥接成一个。
  const pathMargin = 2;
  const connected = new Set([smoke]);
  for (const volume of connected) {
    for (const other of active) {
      if (other.utilityType === 'smoke' && other.remainingSec > 0 && !connected.has(other) &&
          distance(other.position, volume.position) <= volume.radius + other.radius - 2 * pathMargin) connected.add(other);
    }
    const direction = Math.atan2(watch.y - volume.position.y, watch.x - volume.position.x);
    for (const side of [0, 1, -1, 2, -2, 3, -3]) {
      const angle = direction + side * Math.PI / 6;
      const point = {
        x: volume.position.x + (volume.radius + 5) * Math.cos(angle),
        y: volume.position.y + (volume.radius + 5) * Math.sin(angle),
      };
      if (distance(point, watch) < 24 || isPointInSmoke(point, active) ||
          !isPointWalkable(map, point, 3) || !isSegmentWalkable(map, anchor, point, pathMargin) ||
          checkLineOfSight(map, point, watch, active) !== 'clear') continue;
      if (active.some(u => u.remainingSec > 0 && (u.utilityType === 'molly' || u.utilityType === 'blast' ||
          u.utilityType === 'trap' || u.utilityType === 'lockdown') && distance(point, u.position) <= u.radius)) continue;
      if (map.retakeNodes.some(r => {
        const goal = map.siteZones.find(z => z.site === r.targetSite)?.plantPoint;
        return pointToSegmentDistance(point, r.stagingPosition, r.entryPosition) < 12 ||
          (goal && pointToSegmentDistance(point, r.entryPosition, goal) < 12);
      })) continue;
      return point;
    }
  }
  return anchor;
}

/** 单回合局部缓存，不进入队伍情报、地图状态或存档。 */
export class SmokePhysics {
  private poses = new Map<string, Pose>();
  private occupants = new Map<string, ActiveUtilityInstance>();
  private exits = new Map<string, { until: number; watchers: Map<string, boolean> }>();
  private sounds = new Map<string, Sound>();

  reset() {
    this.poses.clear();
    this.occupants.clear();
    this.exits.clear();
    this.sounds.clear();
  }

  inside(p: LivePlayerState) {
    return this.occupants.has(p.playerId);
  }

  tick(ctx: CombatStepContext, alive: LivePlayerState[]) {
    const now = ctx.roundTimeSec;
    const smokes = ctx.activeUtilities.filter(u => u.utilityType === 'smoke' && u.remainingSec > 0);
    if (!smokes.length && !this.exits.size) {
      if (this.poses.size || this.sounds.size) this.reset();
      return;
    }
    this.occupants.clear();
    for (const [key, sound] of this.sounds) {
      if (sound.until <= now || !smokes.some(s => s.id === sound.smokeId)) this.sounds.delete(key);
    }
    const current = new Map<string, Pose>();
    for (const p of alive) {
      const volume = smokes.find(s => distance(s.position, p.position) <= s.radius);
      if (volume) {
        this.occupants.set(p.playerId, volume);
        // 传感器使用真实埋包动作而非“持包”或“拆包”状态。
        if (p.hasSpike && !ctx.spikePlanted && ctx.isPlayerPlantingOrDefusing(p.playerId)) {
          this.emit(p, now, 'plant');
        }
      }
      const ready = !volume && !!p.holdingAngle && !ctx.isPlayerMoving(p.playerId) &&
        !ctx.areaAimState?.(p.playerId) && !p.blindTimer && !ctx.isPlayerPlantingOrDefusing(p.playerId);
      current.set(p.playerId, { smokeId: volume?.id, ready, facing: p.facingRad, position: { ...p.position } });
    }

    for (const [id, e] of this.exits) {
      const target = current.get(id);
      if (!target || target.smokeId || now >= e.until) this.exits.delete(id);
      else for (const w of e.watchers.keys()) {
        const watcher = current.get(w);
        if (!watcher?.ready || !preAimed(watcher, target.position)) e.watchers.delete(w);
      }
    }
    for (const target of alive) {
      const prev = this.poses.get(target.playerId);
      if (!prev?.smokeId || this.inside(target)) continue;
      // 烟消失、换烟或技能远距传送不是越过烟边。
      if (!smokes.some(s => s.id === prev.smokeId) || distance(prev.position, target.position) > cfg.soundCellUnits) continue;
      const watchers = new Map<string, boolean>();
      for (const w of alive) {
        if (w.teamSide === target.teamSide) continue;
        const before = this.poses.get(w.playerId);
        const after = current.get(w.playerId)!;
        // 移动 AI 在看到人时会立即转向：必须在前一帧已经架这个角。
        if (before?.ready && after.ready && preAimed(before, target.position) && preAimed(after, target.position) &&
            checkLineOfSight(ctx.map, w.position, target.position, ctx.activeUtilities) === 'clear') {
          watchers.set(w.playerId, true);
        }
      }
      if (watchers.size) this.exits.set(target.playerId, { until: now + cfg.exitWindowSec, watchers });
    }
    this.poses = current;
  }

  hasFirstShot(watcher: string, target: string) {
    return this.exits.get(target)?.watchers.get(watcher) === true;
  }

  // 出烟一方需重新辨认该架点者。原来的负反应计时不能从烟里带出来；
  // 这是观察者对的状态，不冻结移动、技能或与无关敌人的交火。
  reacquiring(target: string, watcher: string) {
    return this.exits.get(target)?.watchers.has(watcher) ?? false;
  }

  consume(watcher: string) {
    for (const e of this.exits.values()) if (e.watchers.has(watcher)) e.watchers.set(watcher, false);
  }

  // 不记录发声者 ID 或坐标。格点相对烟心取整，即使目标离开也只向旧声区尝试。
  emit(p: LivePlayerState, now: number, kind: Sound['kind'], quiet = false) {
    const smoke = this.occupants.get(p.playerId);
    if (!smoke) return;
    const key = p.teamSide + ':' + smoke.id;
    const previous = this.sounds.get(key);
    if (kind === 'plant' && previous?.kind === 'plant') {
      previous.until = now + cfg.returnFireWindowSec;
      return;
    }
    const cell = cfg.soundCellUnits;
    const x = Math.round((p.position.x - smoke.position.x) / cell) * cell;
    const y = Math.round((p.position.y - smoke.position.y) / cell) * cell;
    const scale = Math.min(1, smoke.radius / Math.max(1, Math.hypot(x, y)));
    this.sounds.set(key, {
      side: p.teamSide, smokeId: smoke.id, kind, until: now + cfg.returnFireWindowSec,
      area: { x: smoke.position.x + x * scale, y: smoke.position.y + y * scale },
      range: cfg.blindSpamMaxDistUnits * (quiet ? 0.5 : 1),
    });
  }

  // 选定声区时没有访问任何敌方选手。真视/正常交火优先。
  hear(shooter: LivePlayerState, weapon: string, ctx: CombatStepContext) {
    if (!this.sounds.size || shooter.duelAgainst || this.inside(shooter) || shooter.blindTimer ||
        !(silentWeapon(weapon) || weapon === 'odin' || weapon === 'ares')) return;
    let best: Sound | undefined;
    let nearest = Infinity;
    for (const cue of this.sounds.values()) {
      if (cue.side === shooter.teamSide) continue;
      const d = distance(shooter.position, cue.area);
      if (d > cue.range || d >= nearest ||
          checkLineOfSight(ctx.map, shooter.position, cue.area, ctx.activeUtilities) !== 'smoke') continue;
      nearest = d;
      best = cue;
    }
    return best;
  }

  // 只有发射结算才检测该区域有无人；走空不能改瞄别处，也不算命中。
  resolve(cue: Sound, ctx: CombatStepContext, shooter: LivePlayerState) {
    return ctx.players.find(p => p.alive && !p.duelAgainst && p.teamSide === cue.side &&
      this.occupants.get(p.playerId)?.id === cue.smokeId && distance(p.position, cue.area) <= cfg.soundCellUnits &&
      checkLineOfSight(ctx.map, shooter.position, p.position, ctx.activeUtilities) === 'smoke');
  }
}
