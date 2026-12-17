import type { Point2D } from '../types';

export const MOVEMENT_COMMIT_SEC = 0.6;
const WINDOW_SEC = 1.5;
const SAMPLE_CAPACITY = 92; // 1.5s at the engine's fixed 60 Hz, plus edge samples
const NET_DISPLACEMENT_SQUARED = 25 * 25;
const MIN_STEP_SQUARED = 0.04;

/** Actual position deltas, not angle/facing or the desired steering vector.
 * Round-local, deterministic, and no allocations in the per-tick observation. */
export class MovementWatch {
  private readonly history = new Float64Array(SAMPLE_CAPACITY * 3);
  private head = 0;
  private count = 0;
  private x = 0;
  private y = 0;
  private dx = 0;
  private dy = 0;
  private step = 0;
  private last = -Infinity;
  private turn1 = -Infinity;
  private turn2 = -Infinity;
  private turn3 = -Infinity;
  stuck = false;

  reset(p: Point2D, now: number): void {
    this.history[0] = this.x = p.x;
    this.history[1] = this.y = p.y;
    this.history[2] = this.last = now;
    this.head = this.step = this.dx = this.dy = 0;
    this.count = 1;
    this.turn1 = this.turn2 = this.turn3 = -Infinity;
    this.stuck = false;
  }

  /** One real advance→retreat is not a loop. A second nearby reversal
   * permits an early commitment before the full three-turn watchdog fires. */
  isWavering(now: number): boolean {
    if (this.turn2 < now - WINDOW_SEC - 1e-8) return false;
    const i = this.head * 3;
    const dx = this.x - this.history[i]!, dy = this.y - this.history[i + 1]!;
    return dx * dx + dy * dy < NET_DISPLACEMENT_SQUARED;
  }

  observe(p: Point2D, now: number, exempt = false): void {
    const dx = p.x - this.x, dy = p.y - this.y, step = dx * dx + dy * dy;
    // Ability relocation, a revival, buy-phase setup and intentionally held angles
    // are not steering changes. Doubling one sim tick never adds another sample.
    if ((exempt && step < MIN_STEP_SQUARED) || step > 100 || now - this.last > 0.35 || now < this.last) {
      this.reset(p, now);
      return;
    }
    if (now === this.last) return;
    this.last = now;
    this.x = p.x;
    this.y = p.y;
    const cutoff = now - WINDOW_SEC - 1e-8;
    const history = this.history;
    while (this.count && (history[this.head * 3 + 2]! < cutoff || this.count === SAMPLE_CAPACITY)) {
      this.head = (this.head + 1) % SAMPLE_CAPACITY;
      this.count--;
    }
    const i = ((this.head + this.count++) % SAMPLE_CAPACITY) * 3;
    history[i] = p.x;
    history[i + 1] = p.y;
    history[i + 2] = now;
    if (step < MIN_STEP_SQUARED) return;
    const dot = dx * this.dx + dy * this.dy;
    // cos(120°) = -0.5. Small corrections and a clean right-angle turn are not reversals.
    if (dot < 0 && dot * dot >= 0.25 * step * this.step) {
      this.turn3 = this.turn2;
      this.turn2 = this.turn1;
      this.turn1 = now;
    }
    this.dx = dx;
    this.dy = dy;
    this.step = step;
    const first = this.head * 3;
    const netX = p.x - history[first]!, netY = p.y - history[first + 1]!;
    if (this.turn3 >= cutoff && netX * netX + netY * netY < NET_DISPLACEMENT_SQUARED) this.stuck = true;
  }
}

/** Come off the pressure cue in one direction even if LOS blinks at a corner.
 * A different urgent cue supersedes a commitment instead of waiting out its timer. */
export function committedDirection<T extends { until: number; kind: string }>(
  prior: T | undefined, now: number, newKind?: string,
): T | undefined {
  return prior && now < prior.until && (!newKind || prior.kind === newKind) ? prior : undefined;
}
