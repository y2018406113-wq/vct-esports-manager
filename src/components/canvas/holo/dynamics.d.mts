import type { LivePlayerState, TacticalMapData } from '../../../types';
import type { HoloFrame } from './projection';

type ScreenPoint = { x: number; y: number };
type WorldPoint = { x: number; y: number; z: number };
type ScreenBox = { left: number; top: number; right: number; bottom: number };

type TimedVisual<K extends 'tracers' | 'damagePopups'> =
  NonNullable<HoloFrame[K]>[number] & { createdAtRoundSec?: number };

export type HoloDynamicsFrame = Omit<HoloFrame, 'tracers' | 'damagePopups'> & {
  spikePlanted?: boolean;
  spikeTimerSec?: number;
  positionCuts?: Readonly<Record<string, number>>;
  tracers?: readonly TimedVisual<'tracers'>[];
  damagePopups?: readonly TimedVisual<'damagePopups'>[];
};

export interface HoloDynamicsView {
  /** dt/time from the stage's render loop, seconds. time is held when frozen. */
  dt: number;
  time: number;
  frozen: boolean;
  width: number;
  height: number;
  changed: boolean;
  zoom?: number;
  hover?: ScreenPoint | null;
  reserved?: readonly ScreenBox[];
  isOccluded?: (world: WorldPoint) => boolean;
}

export function hasFullUltimate(player: Pick<LivePlayerState, 'alive' | 'ultPoints' | 'maxUltPoints'>): boolean;
export function recordedEffectAge(
  event: { createdAtMs?: number; createdAtRoundSec?: number },
  roundTime: number | undefined, wallNow: number,
): number;

export function fitNameplate(
  x: number, y: number, w: number, h: number, width: number, height: number, occupied: readonly ScreenBox[], disc?: ScreenBox,
): ScreenBox | null;
export function hoverInSmoke(
  hover: ScreenPoint | null | undefined, center: ScreenPoint, xEdge: ScreenPoint, zEdge: ScreenPoint,
): boolean;

export function createHoloDynamics(options: {
  scene: object;
  labelLayer: HTMLDivElement;
  map: TacticalMapData;
  project: (world: WorldPoint) => ScreenPoint;
  /** Render-only map elevation in unshifted coordinates. Opts a refined deck into engraved actors. */
  heightAt?: (x: number, y: number) => number;
}): {
  update(frame: HoloDynamicsFrame, view: HoloDynamicsView): { smokes: number; shots: number; impacts: number; waves: number; recentEffects: number };
  hover(pointer: ScreenPoint | null): void;
  dispose(): void;
};
