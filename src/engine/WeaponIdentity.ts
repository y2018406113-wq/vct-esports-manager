import type { ActiveUtilityInstance, LivePlayerState, Point2D, TacticalMapData, Weapon } from '../types';
import { checkLineOfSight, distance, isPointInSmoke, isPointWalkable, isSegmentWalkable, segmentIntersectsPolygon, segmentToPolygonDistance } from './Navigation';
import { MAP_UNITS_TO_METERS } from './SimulationCalibration';
import { silentWeapon } from './SmokePhysics';

// 经理模式的相对命中曲线，不是官方第一人称散布数据。曲线在射程断点处连续；
// 伤害和弹匣由装备表结算，消音只影响枪线，不改变报点权限或武器技能。
const ramp = (meters: number, a: number, b: number) => Math.max(0, Math.min(1, (meters - a) / (b - a)));
export const tracerless = (id: string) => silentWeapon(id) || id === 'spectre';

export function matchupScale(w: Weapon, m: number, moving: boolean, holding: boolean, first: boolean): number {
  const holdingStill = holding && !moving;
  switch (w.id) {
    case 'shorty':
    case 'bucky':
    case 'judge': {
      // 近距（含可见的同烟贴脸）按一组有效弹丸结算；超过各自射程迅速散失。
      const limit = w.effectiveRangeMeters;
      const near = w.id === 'bucky' ? 1.31 : w.id === 'judge' ? 1.23 : 1.17;
      return near - (near - 0.32) * ramp(m, limit * .55, limit * 1.85);
    }
    case 'frenzy': return 1.04 - 0.22 * ramp(m, 10, 24);
    case 'classic': return 1 - .10 * ramp(m, 25, 40);
    case 'ghost': return moving ? 1 : 1 + .045 * ramp(m, 14, 30);
    case 'bandit': return 1 - .16 * ramp(m, 30, 45);
    case 'sheriff': return !moving && first ? 1.04 : 1 - .08 * ramp(m, 24, 42);
    case 'stinger': return 1.06 - .46 * ramp(m, 10, 25);
    case 'spectre': return 1 - .28 * ramp(m, 20, 32);
    case 'bulldog': return !moving && first ? 1 + .06 * ramp(m, 12, 24) : 1;
    case 'guardian': return moving ? .9 : 1 + .08 * ramp(m, 18, 35);
    // 近中距保留射速优势；长线连续转火不能同时吃满稳定首发和高射速。
    case 'phantom': return 1 - (first ? .09 : .24) * ramp(m, 20, 45);
    case 'vandal':
    case 'warden':
      // 狂徒全距 160，不把连续射击的散布错误地换成伤害衰减。
      if (!first && !moving) return 1 - .12 * ramp(m, 12, 40);
      return w.id === 'warden' && !moving ? 1 + .08 * ramp(m, 20, 40) : 1;
    case 'marshal': return moving ? 1.55 : .95;
    case 'outlaw': return .91 + .09 * ramp(m, 6, 20);
    case 'operator': return .8 + .2 * ramp(m, 6, 22) + (holdingStill ? .12 * ramp(m, 20, 38) : 0);
    case 'ares':
    case 'odin': {
      if (moving) return .83;
      if (first) return w.id === 'odin' ? .94 : 1;
      return (w.id === 'odin' ? 1.12 : 1.07) - .13 * ramp(m, 24, 45);
    }
    default: return 1;
  }
}

// 视线已通过时，矮箱仅掩住部分模型。机枪保留穿点压制能力。
// 绝不跳过实体墙、技能墙、烟雾判定，也不从不可见目标位置选点。
export function partialCoverScale(map: TacticalMapData, from: Point2D, to: Point2D, weapon: Weapon) {
  if (weapon.category === 'Heavy') return 1;
  const covered = map.collisionPolygons.some(p => p.kind === 'box' && p.blocksBullets &&
    !p.blocksSight && !p.blocksVision && segmentIntersectsPolygon(from, to, p.points) &&
    // 只有目标紧靠矮箱才能受掩护，远处横穿视线的矮箱不应双向削弱。
    segmentToPolygonDistance(to, to, p.points) * MAP_UNITS_TO_METERS <= 2.5);
  return !covered ? 1 : weapon.wallPenetration === 'High' ? .95 : weapon.wallPenetration === 'Medium' ? .87 : .75;
}

const closeRange = (id: string) => id === 'shorty' || id === 'bucky' || id === 'judge';
const longRange = (id: string) => id === 'operator' || id === 'warden';

// 只在自动架点时调整接敌停步距离，不改变转点、下包、回防或手绘路线。
export function holdRange(actor: LivePlayerState, base: number) {
  if (actor.microCommand !== 'AUTO' || actor.disarmedSec) return base;
  if (closeRange(actor.weaponId)) return Math.min(base, 12 / MAP_UNITS_TO_METERS);
  return longRange(actor.weaponId) ? base * 1.25 : base;
}

type Hold = { position: Point2D } & ({ watch: Point2D } | { watchPoint: Point2D });
const holds = new WeakMap<Hold, { map: TacticalMapData; long?: Point2D; close?: Point2D }>();

// 只微调原自动架点，沿原观察方向前后移动至多约 3 米，静态合法点按原架点对象缓存。
// 必须能走过去、仍能看住同一路口。找不到则保留教练/地图原案。
export function weaponHold(map: TacticalMapData, actor: LivePlayerState, hold: Hold, active: ActiveUtilityInstance[]) {
  const { position } = hold;
  const watch = 'watch' in hold ? hold.watch : hold.watchPoint;
  if (actor.microCommand !== 'AUTO' || actor.disarmedSec) return position;
  const id = actor.weaponId;
  const close = closeRange(id), long = longRange(id);
  if (!close && !long) return position;
  const span = distance(position, watch);
  if (span < 1 || (close && span < 60)) return position;
  let cache = holds.get(hold);
  if (!cache || cache.map !== map) holds.set(hold, cache = { map });
  const slot = long ? 'long' : 'close';
  let goal = cache[slot];
  if (!goal) {
    goal = position;
    for (const delta of [36, 24, 16]) {
      const t = (long ? -delta : delta) / span;
      const point = { x: position.x + (watch.x - position.x) * t, y: position.y + (watch.y - position.y) * t };
      if (!isPointWalkable(map, point, 3) || !isSegmentWalkable(map, position, point, 2) ||
          checkLineOfSight(map, point, watch) !== 'clear') continue;
      goal = point;
      break;
    }
    cache[slot] = goal;
  }
  if (!active.length) return goal;
  if (isPointInSmoke(position, active)) return position; // 交给原有出烟避让
  // 只找本架点前方的小范围烟边，绝不追踪烟内的人。
  if (close) {
    for (const u of active) {
      if (u.utilityType !== 'smoke' || u.remainingSec <= 0) continue;
      const d = distance(position, u.position);
      const step = d - u.radius - 6;
      if (step < 0 || step > 36 || distance(watch, u.position) >= span) continue;
      const edge = { x: position.x + (u.position.x - position.x) * step / d,
        y: position.y + (u.position.y - position.y) * step / d };
      if (!isSegmentWalkable(map, position, edge, 2) || checkLineOfSight(map, position, edge, active) !== 'clear') continue;
      goal = edge;
      break;
    }
  }
  if (goal === position || checkLineOfSight(map, position, goal, active) !== 'clear') return position;
  const candidate = goal;
  if (active.some(u => u.remainingSec > 0 && distance(candidate, u.position) <= u.radius &&
      ['smoke', 'molly', 'blast', 'trap', 'lockdown', 'wall'].includes(u.utilityType))) return position;
  return candidate;
}
