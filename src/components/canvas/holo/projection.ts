import type { Point2D, SiteId, TacticalMapData } from '../../../types';
import type { TacticalMapProps } from '../TacticalMap';

export type HoloFocus = SiteId | 'overview';
export interface HoloOpeningSetup {
  attacking:boolean;
  rects:readonly [number,number,number,number][];
  selectedId:string;
  onMove:(id:string,point:Point2D)=>void;
  onSelect:(id:string)=>void;
  snap:(point:Point2D)=>Point2D|null;
}
export type HoloFrame = Pick<TacticalMapProps,
  'coachFocus' | 'positionCuts' | 'replayRevision' | 'simSpeed' | 'map' | 'players' | 'activeUtilities' | 'tracers' | 'damagePopups' | 'ultimateCasts' | 'killFeed' |
  'telestratorRoutes' | 'tacticalMarkers' | 'showTelestrator' | 'povPlayerId' | 'attackingSide' | 'spikePlanted' | 'spikePosition' | 'roundNumber' | 'roundPhase' | 'roundElapsedSec' | 'paused' | 'renderSuspended'
> & { following?: boolean; abilityHighlights?: readonly { playerId: string; label: string }[]; spikeTimerSec?: number; openingSetup?: HoloOpeningSetup };

export function mapToStage(point: Point2D, space: number, height = 0) {
  return [point.x - space / 2, height, point.y - space / 2] as const;
}

// PlaneGeometry 顶面 UV 的 y 原点在南侧，地图格网的首行在北侧。
export function floorMask(grid: TacticalMapData['walkableGrid']) {
  if (!grid) throw new Error('No original floor grid');
  const bytes = atob(grid.floorBitsBase64);
  const count = grid.resolution * grid.resolution;
  if (count <= 0 || bytes.length * 8 < count) throw new Error('Incomplete original floor grid');
  const data = new Uint8Array(count);
  for (let i = 0; i < count; i++) data[i] = (bytes.charCodeAt(i >> 3) >> (i & 7) & 1) * 255;
  return data;
}

export const fraction = (remaining: number, duration: number) =>
  duration > 0 ? Math.max(0, Math.min(1, remaining / duration)) : 0;

export const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));

export function orbitView(zoom: number, aspect: number, yaw: number, space: number, pitch = Math.PI / 3) {
  // Project the diagonal of the whole model, including its base, before applying site zoom.
  const span = (Math.abs(Math.cos(yaw)) + Math.abs(Math.sin(yaw))) * space;
  const height = Math.max((span + space * .08) / aspect, span * Math.sin(pitch) + space * .13) / zoom;
  return { halfWidth: height * aspect / 2, halfHeight: height / 2 };
}

export function smoothTo(value: number, target: number, dt: number) {
  return Math.abs(value - target) < 0.0001 ? target : value + (target - value) * -Math.expm1(-dt * 14);
}

export function shortestTurn(from: number, to: number) {
  return Math.atan2(Math.sin(to - from), Math.cos(to - from));
}
