import type { CollisionPolygon, LedgeJumpLink, NavEdge, NavNode, Point2D, TacticalMapData } from '../types';
import { inAbyssDangerAir, onAbyssDanger } from '../data/maps/abyssDanger';
import { MAP_UNITS_TO_METERS, SMOKE_COMBAT_CALIBRATION } from './SimulationCalibration';

export type LineOfSightResult = 'clear' | 'smoke' | 'wall';

export interface SmokeVolume {
  position?: Point2D;
  endPosition?: Point2D;
  center?: Point2D;
  radius: number;
  remainingSec?: number;
  utilityType?: string;
  agentId?: string;
}

export interface FindPathOptions {
  margin?: number;
  snapToWalkable?: boolean;
  smooth?: boolean;
}

const EPS = 1e-9;

type FloorGrid = {
  res: number;
  data: Uint8Array;
  sightGap?: (x: number, y: number) => boolean;
  blockedPrefix?: Uint32Array;
  rayMemo?: Float64Array;
};

const floorGridCache = new WeakMap<TacticalMapData, FloorGrid>();

function decodeBase64ToBytes(b64: string): Uint8Array {
  if (typeof atob === 'function') {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    return bytes;
  }
  return Uint8Array.from(Buffer.from(b64, 'base64'));
}

function getFloorGrid(map: TacticalMapData): FloorGrid | null {
  const wg = map.walkableGrid;
  if (!wg) return null;
  let cached = floorGridCache.get(map);
  if (!cached) {
    const bytes = decodeBase64ToBytes(wg.floorBitsBase64);
    const total = wg.resolution * wg.resolution;
    const data = new Uint8Array(total);
    for (let i = 0; i < total; i++) {
      data[i] = (bytes[i >> 3]! >> (i & 7)) & 1;
    }
    cached = {
      res: wg.resolution,
      data,
      sightGap: map.id === 'abyss' && map.ledgeJumps ? inAbyssDangerAir : undefined,
    };
    floorGridCache.set(map, cached);
  }
  return cached;
}

function cell(value: number, coordSpace: number, resolution: number) {
  return Math.floor((value / coordSpace) * resolution);
}

function isFloorCell(grid: FloorGrid, x: number, y: number): boolean {
  if (x < 0 || x >= grid.res || y < 0 || y >= grid.res) return false;
  return grid.data[y * grid.res + x] === 1;
}

function isGridPointFloor(grid: FloorGrid, coordSpace: number, x: number, y: number): boolean {
  return isFloorCell(grid, cell(x, coordSpace, grid.res), cell(y, coordSpace, grid.res));
}

function isGridPointSight(grid: FloorGrid, space: number, x: number, y: number): boolean {
  return isGridPointFloor(grid, space, x, y) || grid.sightGap?.(x, y) === true;
}

// A certificate only: a single non-floor cell (or an invalid bound) means the
// original per-point checks still run. The final endpoint is computed exactly
// as the sampler does at t=1; interpolated coordinates lie between these ends.
function gridBoxIsAllFloor(
  grid: FloorGrid, coordSpace: number, x0: number, y0: number, x1: number, y1: number, margin: number,
): boolean {
  const r = grid.res;
  if (!(coordSpace > 0 && Number.isFinite(coordSpace))) return false;
  const left = cell(Math.min(x0, x1) - margin, coordSpace, r);
  const right = cell(Math.max(x0, x1) + margin, coordSpace, r);
  const top = cell(Math.min(y0, y1) - margin, coordSpace, r);
  const bottom = cell(Math.max(y0, y1) + margin, coordSpace, r);
  if (!(left >= 0 && right < r && top >= 0 && bottom < r)) return false;

  const width = r + 1;
  let prefix = grid.blockedPrefix;
  if (!prefix) {
    if (!Number.isInteger(r) || r <= 0 || r > 512) return false;
    prefix = new Uint32Array(width * width);
    for (let y = 0; y < r; y++) {
      let blocked = 0;
      const prev = y * width, next = prev + width;
      for (let x = 0; x < r; x++) {
        if (grid.data[y * r + x] !== 1) blocked++;
        prefix[next + x + 1] = prefix[prev + x + 1]! + blocked;
      }
    }
    grid.blockedPrefix = prefix;
  }
  const start = top * width, end = (bottom + 1) * width;
  return prefix[end + right + 1]! - prefix[start + right + 1]! -
    prefix[end + left]! + prefix[start + left]! === 0;
}

function isGridPointWalkable(
  grid: FloorGrid, coordSpace: number, x: number, y: number, margin: number,
): boolean {
  // Preserve the original sampling coordinates and division order. Reuse the
  // unchanged axis for cardinal offsets and the four diagonal grid indices.
  const r = grid.res, gx = cell(x, coordSpace, r), gy = cell(y, coordSpace, r);
  if (!isFloorCell(grid, gx, gy)) return false;
  if (margin <= 0) return true;
  if (
    !isFloorCell(grid, cell(x + margin, coordSpace, r), gy) ||
    !isFloorCell(grid, cell(x - margin, coordSpace, r), gy) ||
    !isFloorCell(grid, gx, cell(y + margin, coordSpace, r)) ||
    !isFloorCell(grid, gx, cell(y - margin, coordSpace, r))
  ) return false;
  const d = margin * 0.70710678;
  const xp = cell(x + d, coordSpace, r), xm = cell(x - d, coordSpace, r);
  const yp = cell(y + d, coordSpace, r), ym = cell(y - d, coordSpace, r);
  if (!isFloorCell(grid, xp, yp) || !isFloorCell(grid, xm, yp) ||
      !isFloorCell(grid, xp, ym) || !isFloorCell(grid, xm, ym)) return false;
  if (margin > 5) {
    const m2 = margin * 0.5;
    if (
      !isFloorCell(grid, cell(x + m2, coordSpace, r), gy) ||
      !isFloorCell(grid, cell(x - m2, coordSpace, r), gy) ||
      !isFloorCell(grid, gx, cell(y + m2, coordSpace, r)) ||
      !isFloorCell(grid, gx, cell(y - m2, coordSpace, r))
    ) return false;
  }
  return true;
}

const SIGHT_GRID_MARGIN = -1;
const GRID_MEMO_CAP = 4096;

function sampleGridRay(
  grid: FloorGrid, space: number, x0: number, y0: number, dx: number, dy: number, mode: number,
): boolean {
  const sight = mode === SIGHT_GRID_MARGIN;
  const margin = sight ? 0 : mode;
  const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) / (sight ? 2.5 : 2.2)));
  if (steps >= 8 && Number.isSafeInteger(steps) &&
      gridBoxIsAllFloor(grid, space, x0, y0, x0 + dx, y0 + dy, margin)) return true;

  if (sight) {
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      if (!isGridPointSight(grid, space, x0 + dx * t, y0 + dy * t)) return false;
    }
  } else {
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      if (!isGridPointWalkable(grid, space, x0 + dx * t, y0 + dy * t, margin)) return false;
    }
  }
  return true;
}

/** Cache only the immutable decoded floor raster. Never memoize actual LOS,
 * which also reads the current polygons, smoke, and ability walls. */
function gridRayIsClear(
  grid: FloorGrid, space: number, from: Point2D, to: Point2D, mode: number,
): boolean {
  const x0 = from.x, y0 = from.y, x1 = to.x, y1 = to.y;
  const dx = x1 - x0, dy = y1 - y0;
  // Tiny rays cost less to sample. Invalid/extreme inputs fall back unchanged.
  if (space <= 0 || !Number.isFinite(space + x0 + y0 + x1 + y1 + mode) ||
      (Math.abs(dx) < 18 && Math.abs(dy) < 18)) return sampleGridRay(grid, space, x0, y0, dx, dy, mode);
  const memo = grid.rayMemo ??= new Float64Array(GRID_MEMO_CAP * 8);
  // Rounded values choose a slot only. A hit also requires all directed
  // coordinates and the sampling mode/space to match the original numbers.
  const hash = Math.imul((x0 * 32) | 0, 0x9e3779b1) ^ Math.imul((y0 * 32) | 0, 0x85ebca77) ^
    Math.imul((x1 * 32) | 0, 0xc2b2ae3d) ^ Math.imul((y1 * 32) | 0, 0x27d4eb2f) ^
    Math.imul((mode * 32) | 0, 0x165667b1);
  const slot = (hash & (GRID_MEMO_CAP - 1)) * 8;
  const previous = memo[slot];
  if (previous && memo[slot + 1] === x0 && memo[slot + 2] === y0 &&
      memo[slot + 3] === x1 && memo[slot + 4] === y1 &&
      memo[slot + 5] === mode && memo[slot + 6] === space) return previous === 1;

  const clear = sampleGridRay(grid, space, x0, y0, dx, dy, mode);
  memo[slot] = clear ? 1 : 2;
  memo[slot + 1] = x0;
  memo[slot + 2] = y0;
  memo[slot + 3] = x1;
  memo[slot + 4] = y1;
  memo[slot + 5] = mode;
  memo[slot + 6] = space;
  return clear;
}

export function distance(a: Point2D, b: Point2D): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

export function pointToSegmentDistance(p: Point2D, a: Point2D, b: Point2D): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= EPS) {
    return distance(p, a);
  }
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

export function pointOnSegment(
  p: Point2D,
  a: Point2D,
  b: Point2D,
  tolerance = 1e-6,
): boolean {
  return pointToSegmentDistance(p, a, b) <= tolerance;
}

function orientation(p: Point2D, q: Point2D, r: Point2D): number {
  return (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
}

export function segmentsIntersect(
  a1: Point2D,
  a2: Point2D,
  b1: Point2D,
  b2: Point2D,
): boolean {
  const minAx = Math.min(a1.x, a2.x) - EPS;
  const maxAx = Math.max(a1.x, a2.x) + EPS;
  const minAy = Math.min(a1.y, a2.y) - EPS;
  const maxAy = Math.max(a1.y, a2.y) + EPS;
  const minBx = Math.min(b1.x, b2.x) - EPS;
  const maxBx = Math.max(b1.x, b2.x) + EPS;
  const minBy = Math.min(b1.y, b2.y) - EPS;
  const maxBy = Math.max(b1.y, b2.y) + EPS;

  if (maxAx < minBx || maxBx < minAx || maxAy < minBy || maxBy < minAy) {
    return false;
  }

  const o1 = orientation(a1, a2, b1);
  const o2 = orientation(a1, a2, b2);
  const o3 = orientation(b1, b2, a1);
  const o4 = orientation(b1, b2, a2);

  if (
    ((o1 > EPS && o2 < -EPS) || (o1 < -EPS && o2 > EPS)) &&
    ((o3 > EPS && o4 < -EPS) || (o3 < -EPS && o4 > EPS))
  ) {
    return true;
  }

  if (Math.abs(o1) <= EPS && pointOnSegment(b1, a1, a2, 1e-6)) return true;
  if (Math.abs(o2) <= EPS && pointOnSegment(b2, a1, a2, 1e-6)) return true;
  if (Math.abs(o3) <= EPS && pointOnSegment(a1, b1, b2, 1e-6)) return true;
  if (Math.abs(o4) <= EPS && pointOnSegment(a2, b1, b2, 1e-6)) return true;

  return false;
}

export function pointInPolygon(point: Point2D, polygon: Point2D[]): boolean {
  if (polygon.length < 3) return false;

  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const pi = polygon[i]!;
    const pj = polygon[j]!;

    if (pointOnSegment(point, pj, pi, 1e-6)) {
      return true;
    }

    const intersects =
      (pi.y > point.y) !== (pj.y > point.y) &&
      point.x < ((pj.x - pi.x) * (point.y - pi.y)) / (pj.y - pi.y) + pi.x;

    if (intersects) {
      inside = !inside;
    }
  }

  return inside;
}

export function segmentIntersectsPolygon(a: Point2D, b: Point2D, polygon: Point2D[]): boolean {
  return segmentBlockedByPolygon(a, b, polygon, 0, segmentBounds(a, b));
}

function segmentBounds(a: Point2D, b: Point2D) {
  return { minX: Math.min(a.x, b.x), maxX: Math.max(a.x, b.x),
    minY: Math.min(a.y, b.y), maxY: Math.max(a.y, b.y) };
}

// Geometry is evaluated live, including if the caller swaps any polygon.
// The only fast rejection is beyond a conservative axis-aligned envelope.
function segmentBlockedByPolygon(
  a: Point2D, b: Point2D, polygon: Point2D[], margin: number, bounds: ReturnType<typeof segmentBounds>,
): boolean {
  if (polygon.length < 3) return false;

  // Quick AABB rejection
  let minPx = Infinity;
  let minPy = Infinity;
  let maxPx = -Infinity;
  let maxPy = -Infinity;
  for (const pt of polygon) {
    if (pt.x < minPx) minPx = pt.x;
    if (pt.y < minPy) minPy = pt.y;
    if (pt.x > maxPx) maxPx = pt.x;
    if (pt.y > maxPy) maxPy = pt.y;
  }
  const { minX, maxX, minY, maxY } = bounds;
  const disjoint = maxX < minPx - EPS || minX > maxPx + EPS ||
    maxY < minPy - EPS || minY > maxPy + EPS;
  if (disjoint) {
    if (margin <= 0) return false;
    const pad = Math.max(margin, EPS);
    if (maxX < minPx - pad || minX > maxPx + pad ||
        maxY < minPy - pad || minY > maxPy + pad) return false;
  } else {
    if (pointInPolygon(a, polygon) || pointInPolygon(b, polygon)) return true;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
      if (segmentsIntersect(a, b, polygon[j]!, polygon[i]!)) return true;
    }
  }
  // Only an overlapping envelope reached here. The original edge distances
  // are still compared to the original margin, with no widened contact rule.
  return margin > 0 && segmentDistanceToEdges(a, b, polygon) < margin;
}

export function segmentIntersectsCircle(
  a: Point2D,
  b: Point2D,
  center: Point2D,
  radius: number,
): boolean {
  if (radius <= 0) return false;
  return pointToSegmentDistance(center, a, b) <= radius;
}

export function segmentToSegmentDistance(
  a: Point2D,
  b: Point2D,
  c: Point2D,
  d: Point2D,
): number {
  if (segmentsIntersect(a, b, c, d)) return 0;
  return Math.min(
    pointToSegmentDistance(a, c, d),
    pointToSegmentDistance(b, c, d),
    pointToSegmentDistance(c, a, b),
    pointToSegmentDistance(d, a, b),
  );
}

export function isPointInSmoke(
  point: Point2D,
  activeSmokes: SmokeVolume[] = [],
): boolean {
  for (const smoke of activeSmokes) {
    if (smoke.remainingSec !== undefined && smoke.remainingSec <= 0) {
      continue;
    }
    const kind = smoke.utilityType;
    if (kind === undefined || kind === 'smoke') {
      const center = smoke.position ?? smoke.center;
      if (center && distance(point, center) <= smoke.radius) {
        return true;
      }
    } else if (kind === 'wall' && smoke.position && smoke.endPosition) {
      const halfWidth = Math.max(4, smoke.radius || 8);
      if (
        pointToSegmentDistance(point, smoke.position, smoke.endPosition) <=
        halfWidth
      ) {
        return true;
      }
    }
  }
  return false;
}

export function segmentToPolygonDistance(
  a: Point2D,
  b: Point2D,
  polygon: Point2D[],
): number {
  if (polygon.length < 3) return Infinity;
  if (segmentIntersectsPolygon(a, b, polygon)) return 0;
  return segmentDistanceToEdges(a, b, polygon);
}

function segmentDistanceToEdges(a: Point2D, b: Point2D, polygon: Point2D[]): number {
  let minDist = Infinity;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const p1 = polygon[j]!;
    const p2 = polygon[i]!;
    const d1 = pointToSegmentDistance(p1, a, b);
    const d2 = pointToSegmentDistance(a, p1, p2);
    const d3 = pointToSegmentDistance(b, p1, p2);
    if (d1 < minDist) minDist = d1;
    if (d2 < minDist) minDist = d2;
    if (d3 < minDist) minDist = d3;
  }
  return minDist;
}

function doesPolygonBlockMovement(poly: CollisionPolygon): boolean {
  return poly.blocksMovement !== false;
}

function doesPolygonBlockSight(poly: CollisionPolygon): boolean {
  return poly.blocksSight ?? poly.blocksVision;
}

// 静态地图的障碍物先按包围盒排除。边缘仍走下方原有的多边形与距离判定。
const boundsCache = new WeakMap<CollisionPolygon, { left: number; top: number; right: number; bottom: number }>();
function outsideObstacle(poly: CollisionPolygon, point: Point2D, margin: number): boolean {
  let bounds = boundsCache.get(poly);
  if (!bounds) {
    const xs = poly.points.map(p => p.x);
    const ys = poly.points.map(p => p.y);
    bounds = { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) };
    boundsCache.set(poly, bounds);
  }
  const pad = Math.max(margin, 1e-6);
  return point.x < bounds.left - pad || point.x > bounds.right + pad ||
    point.y < bounds.top - pad || point.y > bounds.bottom + pad;
}

export function isPointWalkable(
  map: TacticalMapData,
  point: Point2D,
  margin = 0,
): boolean {
  const safeMargin = Math.max(0, margin);
  if (
    point.x < safeMargin ||
    point.x > map.coordinateSpace - safeMargin ||
    point.y < safeMargin ||
    point.y > map.coordinateSpace - safeMargin
  ) {
    return false;
  }

  const grid = getFloorGrid(map);
  if (grid && !isGridPointWalkable(grid, map.coordinateSpace, point.x, point.y, safeMargin)) {
    return false;
  }

  for (const poly of map.collisionPolygons) {
    if (!doesPolygonBlockMovement(poly) || outsideObstacle(poly, point, safeMargin)) continue;
    if (pointInPolygon(point, poly.points)) {
      return false;
    }
    if (safeMargin > 0) {
      for (let i = 0, j = poly.points.length - 1; i < poly.points.length; j = i++) {
        if (pointToSegmentDistance(point, poly.points[j]!, poly.points[i]!) < safeMargin) {
          return false;
        }
      }
    }
  }

  return true;
}

export function isSegmentWalkable(
  map: TacticalMapData,
  a: Point2D,
  b: Point2D,
  margin = 0,
): boolean {
  const safeMargin = Math.max(0, margin);
  if (
    a.x < safeMargin ||
    a.x > map.coordinateSpace - safeMargin ||
    a.y < safeMargin ||
    a.y > map.coordinateSpace - safeMargin ||
    b.x < safeMargin ||
    b.x > map.coordinateSpace - safeMargin ||
    b.y < safeMargin ||
    b.y > map.coordinateSpace - safeMargin
  ) {
    return false;
  }

  const grid = getFloorGrid(map);
  if (grid && !gridRayIsClear(grid, map.coordinateSpace, a, b, safeMargin)) return false;

  const bounds = segmentBounds(a, b);
  const degenerate = a.x === b.x && a.y === b.y;
  for (const poly of map.collisionPolygons) {
    if (!doesPolygonBlockMovement(poly)) continue;
    if (degenerate) {
      // Preserve the standalone point/edge path at zero length.
      if (segmentIntersectsPolygon(a, b, poly.points) ||
          (safeMargin > 0 && segmentToPolygonDistance(a, b, poly.points) < safeMargin)) return false;
    } else if (segmentBlockedByPolygon(a, b, poly.points, safeMargin, bounds)) {
      return false;
    }
  }

  return true;
}

export function checkLineOfSight(
  map: TacticalMapData,
  from: Point2D,
  to: Point2D,
  activeSmokes: SmokeVolume[] = [],
): LineOfSightResult {
  const grid = getFloorGrid(map);
  if (grid && !gridRayIsClear(grid, map.coordinateSpace, from, to, SIGHT_GRID_MARGIN)) return 'wall';

  const bounds = segmentBounds(from, to);
  for (const poly of map.collisionPolygons) {
    if (!doesPolygonBlockSight(poly)) continue;
    if (segmentBlockedByPolygon(from, to, poly.points, 0, bounds)) {
      return 'wall';
    }
  }

  // 实体技能墙优先级高于圆烟；烟幕哪怕先插入也不能让另一侧受到压制伤害。
  let obscured = false;
  for (const smoke of activeSmokes) {
    if (smoke.remainingSec !== undefined && smoke.remainingSec <= 0) continue;
    const kind = smoke.utilityType;
    if (kind === undefined || kind === 'smoke') {
      if (obscured) continue;
      const center = smoke.position ?? smoke.center;
      if (!center || !segmentIntersectsCircle(from, to, center, smoke.radius)) continue;
      // 只豁免当前烟团。另一团烟的边界或技能墙仍会挡住视线。
      if (distance(from, to) * MAP_UNITS_TO_METERS <= SMOKE_COMBAT_CALIBRATION.contactMeters + EPS &&
          distance(from, center) <= smoke.radius && distance(to, center) <= smoke.radius) continue;
      obscured = true;
    } else if (kind === 'wall' && smoke.position && smoke.endPosition) {
      if (segmentToSegmentDistance(from, to, smoke.position, smoke.endPosition) <= Math.max(4, smoke.radius || 8)) {
        if (smoke.agentId === 'sage' || smoke.agentId === 'deadlock') return 'wall';
        obscured = true;
      }
    }
  }
  if (obscured) return 'smoke';

  return 'clear';
}

export function hasLineOfSight(
  map: TacticalMapData,
  from: Point2D,
  to: Point2D,
  activeSmokes: SmokeVolume[] = [],
): boolean {
  return checkLineOfSight(map, from, to, activeSmokes) === 'clear';
}

export function findNearestWalkablePoint(
  map: TacticalMapData,
  point: Point2D,
  margin = 4,
): Point2D | null {
  const clamped: Point2D = {
    x: Math.max(margin, Math.min(map.coordinateSpace - margin, point.x)),
    y: Math.max(margin, Math.min(map.coordinateSpace - margin, point.y)),
  };

  if (isPointWalkable(map, clamped, margin)) {
    return clamped;
  }

  const radii = [6, 12, 20, 30, 44, 60, 80, 110];
  const steps = 16;
  for (const r of radii) {
    for (let i = 0; i < steps; i++) {
      const angle = (i / steps) * Math.PI * 2;
      const candidate: Point2D = {
        x: Math.max(margin, Math.min(map.coordinateSpace - margin, clamped.x + Math.cos(angle) * r)),
        y: Math.max(margin, Math.min(map.coordinateSpace - margin, clamped.y + Math.sin(angle) * r)),
      };
      if (isPointWalkable(map, candidate, margin)) {
        return candidate;
      }
    }
  }

  let bestNode: NavNode | null = null;
  let bestDist = Infinity;
  for (const node of map.navNodes) {
    if (!isPointWalkable(map, node.position, margin)) continue;
    const d = distance(clamped, node.position);
    if (d < bestDist) {
      bestDist = d;
      bestNode = node;
    }
  }

  return bestNode ? { ...bestNode.position } : null;
}

export function getNavEdges(map: TacticalMapData): NavEdge[] {
  if (map.navEdges && map.navEdges.length > 0) {
    return map.navEdges;
  }
  const nodeMap = new Map<string, NavNode>();
  for (const node of map.navNodes) {
    nodeMap.set(node.id, node);
  }
  const seen = new Set<string>();
  const edges: NavEdge[] = [];
  for (const node of map.navNodes) {
    for (const neighborId of node.neighbors) {
      const neighbor = nodeMap.get(neighborId);
      if (!neighbor) continue;
      const key = node.id < neighborId ? `${node.id}::${neighborId}` : `${neighborId}::${node.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      edges.push({
        from: node.id,
        to: neighborId,
        weight: Number(distance(node.position, neighbor.position).toFixed(2)),
      });
    }
  }
  return edges;
}

const adjacencyCache = new WeakMap<
  TacticalMapData,
  Map<number, { nodeMap: Map<string, NavNode>; adj: Map<string, Array<{ id: string; cost: number }>> }>
>();

function getCachedAdjacency(
  map: TacticalMapData,
  margin: number,
): { nodeMap: Map<string, NavNode>; adj: Map<string, Array<{ id: string; cost: number }>> } {
  let byMargin = adjacencyCache.get(map);
  if (!byMargin) {
    byMargin = new Map();
    adjacencyCache.set(map, byMargin);
  }
  let cached = byMargin.get(margin);
  if (!cached) {
    cached = buildAdjacency(map, margin);
    byMargin.set(margin, cached);
  }
  // A search appends temporary edges by replacing those entries. The untouched
  // lists and their readonly edge costs don't need another deep copy.
  return { nodeMap: cached.nodeMap, adj: new Map(cached.adj) };
}

function buildAdjacency(
  map: TacticalMapData,
  margin: number,
): { nodeMap: Map<string, NavNode>; adj: Map<string, Array<{ id: string; cost: number }>> } {
  const nodeMap = new Map<string, NavNode>();
  const adj = new Map<string, Array<{ id: string; cost: number }>>();

  for (const node of map.navNodes) {
    nodeMap.set(node.id, node);
    adj.set(node.id, []);
  }

  const addUndirected = (aId: string, bId: string, explicitWeight?: number) => {
    const a = nodeMap.get(aId);
    const b = nodeMap.get(bId);
    if (!a || !b) return;
    if (!isSegmentWalkable(map, a.position, b.position, margin)) return;
    const cost = explicitWeight ?? distance(a.position, b.position);
    const listA = adj.get(aId)!;
    if (!listA.some((e) => e.id === bId)) {
      listA.push({ id: bId, cost });
    }
    const listB = adj.get(bId)!;
    if (!listB.some((e) => e.id === aId)) {
      listB.push({ id: aId, cost });
    }
  };

  for (const edge of map.navEdges ?? []) {
    addUndirected(edge.from, edge.to, edge.weight);
  }
  for (const node of map.navNodes) {
    for (const neighborId of node.neighbors) {
      addUndirected(node.id, neighborId);
    }
  }

  return { nodeMap, adj };
}

function smoothPath(
  map: TacticalMapData,
  rawPath: Point2D[],
  margin: number,
): Point2D[] {
  if (rawPath.length <= 2) return rawPath;

  const smoothed: Point2D[] = [rawPath[0]!];
  let idx = 0;

  while (idx < rawPath.length - 1) {
    let farthest = idx + 1;
    for (let j = rawPath.length - 1; j > idx + 1; j--) {
      if (isSegmentWalkable(map, rawPath[idx]!, rawPath[j]!, margin)) {
        farthest = j;
        break;
      }
    }
    smoothed.push(rawPath[farthest]!);
    idx = farthest;
  }

  return smoothed;
}

export function getLedgeJump(map: TacticalMapData, from: Point2D, to: Point2D): LedgeJumpLink | undefined {
  if (!map.ledgeJumps) return undefined;
  const same = (a: Point2D, b: Point2D) => Math.abs(a.x - b.x) < 0.01 && Math.abs(a.y - b.y) < 0.01;
  for (const link of map.ledgeJumps) {
    if (same(from, link.from) && same(to, link.to)) return link;
    if (same(from, link.to) && same(to, link.from)) return { from: link.to, to: link.from, durationSec: link.durationSec };
  }
  return undefined;
}

export function findPath(
  map: TacticalMapData,
  start: Point2D,
  goal: Point2D,
  options: FindPathOptions = {},
): Point2D[] {
  // Only an explicit Danger landing/departure opts into a leap. Ordinary
  // B routes still use the main bridge, so a normal move never cuts the void.
  if (map.id !== 'abyss' || !map.ledgeJumps || onAbyssDanger(start) === onAbyssDanger(goal))
    return walkPath(map, start, goal, options);
  const leaving = onAbyssDanger(start);
  const margin = options.margin ?? 0;
  let best: Point2D[] = [];
  let bestLength = Infinity;
  for (const link of map.ledgeJumps) {
    const [takeoff, landing] = leaving ? [link.to, link.from] : [link.from, link.to];
    if (!isPointWalkable(map, takeoff, margin) || !isPointWalkable(map, landing, margin) ||
        checkLineOfSight(map, takeoff, landing) === 'wall') continue;
    const approach = walkPath(map, start, takeoff, options);
    if (!approach.length) continue;
    const exit = walkPath(map, landing, goal, options);
    if (!exit.length) continue;
    const route = [...approach, ...exit];
    const length = getPathLength(route);
    if (length < bestLength) {
      best = route;
      bestLength = length;
    }
  }
  return best;
}

function walkPath(
  map: TacticalMapData,
  start: Point2D,
  goal: Point2D,
  options: FindPathOptions,
): Point2D[] {
  const margin = options.margin ?? 0;
  const shouldSmooth = options.smooth ?? true;

  let startPt: Point2D | null = start;
  let goalPt: Point2D | null = goal;

  if (!isPointWalkable(map, startPt, margin)) {
    startPt = options.snapToWalkable
      ? findNearestWalkablePoint(map, startPt, Math.max(2, margin))
      : null;
  }
  if (!isPointWalkable(map, goalPt, margin)) {
    goalPt = options.snapToWalkable
      ? findNearestWalkablePoint(map, goalPt, Math.max(2, margin))
      : null;
  }

  if (!startPt || !goalPt) {
    return [];
  }

  if (distance(startPt, goalPt) <= 1e-6) {
    return [{ ...startPt }];
  }

  if (isSegmentWalkable(map, startPt, goalPt, margin)) {
    return [{ ...startPt }, { ...goalPt }];
  }

  const { nodeMap, adj } = getCachedAdjacency(map, margin);
  const START_ID = '__START__';
  const GOAL_ID = '__GOAL__';

  const posMap = new Map<string, Point2D>();
  for (const [id, node] of nodeMap.entries()) {
    posMap.set(id, node.position);
  }
  posMap.set(START_ID, startPt);
  posMap.set(GOAL_ID, goalPt);

  const startEdges: Array<{ id: string; cost: number }> = [];
  const goalInEdges = new Set<string>();

  for (const node of map.navNodes) {
    if (isSegmentWalkable(map, startPt, node.position, margin)) {
      startEdges.push({ id: node.id, cost: distance(startPt, node.position) });
    }
    if (isSegmentWalkable(map, node.position, goalPt, margin)) {
      goalInEdges.add(node.id);
    }
  }

  // Fallback bridge node if a valid point sits behind a narrow lip without direct node LOS
  const tryInsertBridge = (
    anchor: Point2D,
    prefix: string,
    asStart: boolean,
  ): boolean => {
    const radii = [16, 32, 52, 76];
    const angles = 16;
    for (const r of radii) {
      for (let i = 0; i < angles; i++) {
        const theta = (i / angles) * Math.PI * 2;
        const candidate: Point2D = {
          x: anchor.x + Math.cos(theta) * r,
          y: anchor.y + Math.sin(theta) * r,
        };
        if (!isPointWalkable(map, candidate, margin)) continue;
        if (!isSegmentWalkable(map, anchor, candidate, margin)) continue;
        for (const node of map.navNodes) {
          if (isSegmentWalkable(map, candidate, node.position, margin)) {
            const bridgeId = `${prefix}_BRIDGE`;
            posMap.set(bridgeId, candidate);
            if (asStart) {
              startEdges.push({ id: bridgeId, cost: distance(anchor, candidate) });
              adj.set(bridgeId, [{ id: node.id, cost: distance(candidate, node.position) }]);
            } else {
              const list = adj.get(node.id);
              if (list) {
                adj.set(node.id, [...list, { id: bridgeId, cost: distance(node.position, candidate) }]);
              }
              adj.set(bridgeId, []);
              goalInEdges.add(bridgeId);
            }
            return true;
          }
        }
      }
    }
    return false;
  };

  if (startEdges.length === 0) {
    tryInsertBridge(startPt, '__START', true);
  }
  if (goalInEdges.size === 0) {
    tryInsertBridge(goalPt, '__GOAL', false);
  }

  if (startEdges.length === 0 || goalInEdges.size === 0) {
    return [];
  }

  adj.set(START_ID, startEdges);
  adj.set(GOAL_ID, []);
  for (const nodeId of goalInEdges) {
    const pos = posMap.get(nodeId)!;
    const list = adj.get(nodeId);
    if (list) {
      adj.set(nodeId, [...list, { id: GOAL_ID, cost: distance(pos, goalPt) }]);
    }
  }

  // Standard A* search
  const openSet = new Set<string>([START_ID]);
  const cameFrom = new Map<string, string>();
  const gScore = new Map<string, number>([[START_ID, 0]]);
  const fScore = new Map<string, number>([[START_ID, distance(startPt, goalPt)]]);

  while (openSet.size > 0) {
    let current = '';
    let bestF = Infinity;
    for (const id of openSet) {
      const f = fScore.get(id) ?? Infinity;
      if (f < bestF) {
        bestF = f;
        current = id;
      }
    }

    if (current === GOAL_ID) {
      const reconstructed: Point2D[] = [];
      let cursor: string | undefined = GOAL_ID;
      while (cursor !== undefined) {
        reconstructed.push({ ...posMap.get(cursor)! });
        cursor = cameFrom.get(cursor);
      }
      reconstructed.reverse();
      return shouldSmooth ? smoothPath(map, reconstructed, margin) : reconstructed;
    }

    openSet.delete(current);
    const currentG = gScore.get(current) ?? Infinity;

    for (const neighbor of adj.get(current) ?? []) {
      const tentativeG = currentG + neighbor.cost;
      if (tentativeG < (gScore.get(neighbor.id) ?? Infinity)) {
        cameFrom.set(neighbor.id, current);
        gScore.set(neighbor.id, tentativeG);
        const nPos = posMap.get(neighbor.id)!;
        fScore.set(neighbor.id, tentativeG + distance(nPos, goalPt));
        openSet.add(neighbor.id);
      }
    }
  }

  return [];
}

/** 依次连接回防集结点、入口和目标。断路时不绘制穿墙直线。 */
export function routeThrough(map: TacticalMapData, ...stops: Point2D[]): Point2D[] {
  const points: Point2D[] = [];
  for (let i = 1; i < stops.length; i++) {
    const leg = findPath(map, stops[i - 1]!, stops[i]!, { margin: 2 });
    if (!leg.length) return [];
    points.push(...(i === 1 ? leg : leg.slice(1)));
  }
  return points;
}

export function getPathLength(path: Point2D[]): number {
  let total = 0;
  for (let i = 1; i < path.length; i++) {
    total += distance(path[i - 1]!, path[i]!);
  }
  return total;
}

export function findNearestCallout(
  map: TacticalMapData,
  point: Point2D,
): NavNode | null {
  let best: NavNode | null = null;
  let bestDist = Infinity;
  for (const node of map.navNodes) {
    const d = distance(point, node.position);
    if (d < bestDist) {
      bestDist = d;
      best = node;
    }
  }
  return best;
}

function raySegmentIntersectionT(
  origin: Point2D,
  dirX: number,
  dirY: number,
  maxRange: number,
  segA: Point2D,
  segB: Point2D,
): number | null {
  const sDx = segB.x - segA.x;
  const sDy = segB.y - segA.y;
  const denom = dirX * sDy - dirY * sDx;
  if (Math.abs(denom) <= EPS) return null;

  const qPx = segA.x - origin.x;
  const qPy = segA.y - origin.y;
  const t = (qPx * sDy - qPy * sDx) / denom;
  const u = (qPx * dirY - qPy * dirX) / denom;

  if (t >= 0 && t <= maxRange && u >= -1e-6 && u <= 1 + 1e-6) {
    return t;
  }
  return null;
}

export function raycastWalls(
  map: TacticalMapData,
  origin: Point2D,
  angleRad: number,
  maxRange: number,
): Point2D {
  const dirX = Math.cos(angleRad);
  const dirY = Math.sin(angleRad);
  let minT = maxRange;

  const grid = getFloorGrid(map);
  if (grid && isGridPointSight(grid, map.coordinateSpace, origin.x, origin.y)) {
    const step = 2.5;
    for (let t = step; t <= maxRange; t += step) {
      if (!isGridPointSight(grid, map.coordinateSpace, origin.x + dirX * t, origin.y + dirY * t)) {
        let lo = t - step;
        let hi = t;
        for (let k = 0; k < 4; k++) {
          const mid = (lo + hi) * 0.5;
          if (isGridPointSight(grid, map.coordinateSpace, origin.x + dirX * mid, origin.y + dirY * mid)) {
            lo = mid;
          } else {
            hi = mid;
          }
        }
        minT = hi;
        break;
      }
    }
  }

  const minX = origin.x - minT;
  const maxX = origin.x + minT;
  const minY = origin.y - minT;
  const maxY = origin.y + minT;

  for (const poly of map.collisionPolygons) {
    if (!doesPolygonBlockSight(poly)) continue;
    const pts = poly.points;
    if (pts.length < 3) continue;

    // Fast polygon AABB check
    let pMinX = Infinity;
    let pMaxX = -Infinity;
    let pMinY = Infinity;
    let pMaxY = -Infinity;
    for (const pt of pts) {
      if (pt.x < pMinX) pMinX = pt.x;
      if (pt.x > pMaxX) pMaxX = pt.x;
      if (pt.y < pMinY) pMinY = pt.y;
      if (pt.y > pMaxY) pMaxY = pt.y;
    }
    if (pMaxX < minX || pMinX > maxX || pMaxY < minY || pMinY > maxY) {
      continue;
    }

    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const t = raySegmentIntersectionT(origin, dirX, dirY, minT, pts[j]!, pts[i]!);
      if (t !== null && t < minT) {
        minT = t;
      }
    }
  }

  return {
    x: origin.x + dirX * minT,
    y: origin.y + dirY * minT,
  };
}

export function computeVisionConePolygon(
  map: TacticalMapData,
  origin: Point2D,
  facingRad: number,
  fovRad = Math.PI * 0.42,
  maxRange = 175,
  rayCount = 22,
): Point2D[] {
  const points: Point2D[] = [{ x: origin.x, y: origin.y }];
  const startAngle = facingRad - fovRad / 2;
  const steps = Math.max(4, rayCount);

  for (let i = 0; i <= steps; i++) {
    const angle = startAngle + (fovRad * i) / steps;
    points.push(raycastWalls(map, origin, angle, maxRange));
  }

  return points;
}
