import type { LivePlayerState, Point2D } from '../types';
import { distance } from './Navigation';

export const EXECUTE = { flash: .45, entry: .77, trade: .97, leash: 55 } as const;
export const RETAKE = { flash: .35, push: .6, wait: 3.15 } as const;

export function readyForExecute(players: LivePlayerState[], gate: Point2D, center: Point2D, seconds: number) {
  if (seconds >= 7) return true;
  let count = 0;
  for (const p of players) {
    if (!p.alive || p.microCommand === 'LURK' || p.microCommand === 'HOLD_ANGLE' || p.microCommand === 'FALL_BACK') continue;
    if ((distance(p.position,gate) <= 140 || distance(p.position,center) < 185) && ++count >= 2) return true;
  }
  return false;
}

export function desperateSave(own: number, opponents: number, key: boolean) {
  return !key && ((own === 1 && opponents >= 4) || (own === 2 && opponents === 5));
}

/** Shared round clock. Player iteration order must never decide who gets released. */
export class RetakeClock {
  started?: number;
  smoke?: number;
  push?: number;
  count = 0;
  need = 0;
  update(now: number, ready: number, alive: number, slack: number, waitCap: number = RETAKE.wait) {
    this.started ??= now;
    this.need = Math.min(3,alive);
    this.count = Math.min(ready,this.need);
    if (this.count === this.need || now - this.started >= waitCap || slack <= RETAKE.push)
      this.smoke ??= now;
    if (alive <= 1 || slack <= 0 || (this.smoke !== undefined && now - this.smoke >= RETAKE.push))
      this.push ??= now;
  }
}
