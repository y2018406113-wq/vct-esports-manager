import type { LivePlayerState } from '../../../types';
import { clamp, shortestTurn, type HoloFrame } from './projection';

// A/B are stable team IDs. Attack/defence flip at half-time and must not
// determine who inherits the camera. Hold the last seat on a team wipe.
export function followSeat<P extends Pick<LivePlayerState,'playerId' | 'teamSide' | 'alive'>>(
  seats: readonly P[], id?: string | null,
): P | undefined {
  const index = seats.findIndex(p => p.playerId === id);
  const current = seats[index];
  if (!current) return seats.find(p => p.alive);
  if (current.alive) return current;
  for (let i = 1; i < seats.length; i++) {
    const next = seats[(index + i) % seats.length];
    if (next?.alive && next.teamSide === current.teamSide) return next;
  }
  return current;
}

type Pose = { x: number; y: number; heading: number };
type Frame = Pick<HoloFrame,'positionCuts' | 'roundNumber' | 'roundElapsedSec' | 'replayRevision'>;
type Subject = Pick<LivePlayerState,'position' | 'facingRad' | 'playerId'>;
type FollowPose = Pose & {
  id: string; now: number; round?: number; seconds?: number; revision?: number; cut?: number;
  holdUntil?:number;
  flight?: { from: Pose; start: number };
};

// Smooth normal motion at the same rate as the pawn. Only a seat change gets
// its own bounded flight, never a replay seek, teleport or new-round reset.
export function followPose(prev: FollowPose | undefined, p: Subject, f: Frame, now: number, frozen: boolean): FollowPose {
  const dest: FollowPose = {
    x: p.position.x, y: p.position.y, heading: p.facingRad, id: p.playerId, now,
    round: f.roundNumber, seconds: f.roundElapsedSec, revision: f.replayRevision, cut: f.positionCuts?.[p.playerId],
  };
  if (!prev || prev.round !== dest.round || prev.revision !== dest.revision ||
      (dest.seconds ?? 0) < (prev.seconds ?? 0) || (prev.id === dest.id && prev.cut !== dest.cut)) return dest;
  if (!frozen && prev.id!==dest.id && now<(prev.holdUntil??0)) return prev;
  dest.holdUntil=prev.id!==dest.id ? now+520 : prev.holdUntil;
  const flight = prev.id === dest.id ? prev.flight : {
    from: { x: prev.x, y: prev.y, heading: prev.heading }, start: now,
  };
  const from = flight?.from ?? prev;
  let mix: number;
  if (flight) {
    const t = clamp((now - flight.start) / 360, 0, 1);
    if (t === 1) return dest;
    dest.flight = flight;
    mix = t * t * (3 - 2 * t);
  } else {
    if (frozen || now - prev.now > 180) return dest;
    if (Math.hypot(prev.x-dest.x,prev.y-dest.y)<2) {dest.x=prev.x;dest.y=prev.y;}
    if (Math.abs(shortestTurn(prev.heading,dest.heading))<.035) dest.heading=prev.heading;
    mix = -Math.expm1(-Math.max(0, now - prev.now) * .029);
  }
  dest.x = from.x + (dest.x - from.x) * mix;
  dest.y = from.y + (dest.y - from.y) * mix;
  dest.heading = from.heading + shortestTurn(from.heading, dest.heading) * mix;
  return dest;
}
