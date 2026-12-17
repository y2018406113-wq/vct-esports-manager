import type { HoloFrame } from './projection';

// Snapshots clone the actors and utilities at every read. Compare only the visual
// inputs, never the map mesh, navigation grid, callbacks or presentation controls.
export function visualKey(f: HoloFrame): string {
  return JSON.stringify([
    f.map.id, f.roundNumber, f.roundPhase, f.roundElapsedSec, f.replayRevision, f.paused,
    f.povPlayerId, f.following, f.attackingSide, f.spikePlanted, f.spikePosition, f.spikeTimerSec,
    f.players.map(p => [
      p.playerId, p.handle, p.teamSide, p.position.x, p.position.y, p.facingRad, p.alive, p.deaths,
      p.hp, p.ultPoints, p.maxUltPoints, p.hasSpike, p.blindTimer, f.positionCuts?.[p.playerId], p.ledgeJump?.progress,
    ]),
    f.activeUtilities?.map(u => [u.id, u.utilityType, u.position, u.endPosition, u.radius, u.remainingSec, u.totalSec]),
    f.tracers, f.damagePopups,
    f.killFeed?.map(k => [k.id, k.roundNumber, k.timestampSec, k.abilityId, k.victimPosition]),
  ]);
}

// At most one pending callback. A draw only schedules its successor while the
// camera is easing; the next simulation tick otherwise owns the wake-up.
export function createFramePump(draw: (now: number, frame: HoloFrame, changed: boolean) => boolean) {
  let visible = false, disposed = false;
  let frame: HoloFrame | undefined, version: string | undefined, rendered: string | undefined;
  let raf: number | null = null;
  function wake() {
    if (!disposed && visible && frame && raf === null) raf = requestAnimationFrame(run);
  }
  function run(now: number) {
    raf = null;
    if (!visible || disposed || !frame) return;
    const changed = rendered !== version;
    rendered = version;
    if (draw(now, frame, changed)) wake();
  }
  function setVisible(next: boolean) {
    if (next === visible || disposed) return;
    visible = next;
    if (!visible) {
      if (raf !== null) cancelAnimationFrame(raf);
      raf = null;
    } else if (frame) {
      version = visualKey(frame);
      wake();
    }
  }
  function update(next: HoloFrame) {
    if (disposed) return;
    frame = next;
    if (!visible) return; // retain the newest snapshot without processing hidden frames
    const key = visualKey(next);
    if (key === version) return;
    version = key;
    wake();
  }
  return {
    wake, setVisible, update,
    dispose() { setVisible(false); disposed = true; frame = undefined; },
  };
}

// Count sustained misses, not a single compilation spike or deliberate slow
// playback. Recover much more slowly than we drop to avoid resize oscillation.
export class PixelBudget {
  private slow = 0;
  private fastMs = 0;
  private reduction = 0;

  sample(ms: number, speed = 1) {
    const expected = 1000 / (60 * Math.min(1, speed));
    this.slow = Math.max(0, this.slow + (ms > expected * 1.6 ? 1 : -2));
    this.fastMs = ms <= expected * 1.15 ? this.fastMs + ms : 0;
    if (this.slow >= 16 || this.fastMs >= 4000) {
      this.reduction = Math.min(5, Math.max(0, this.reduction + (this.slow >= 16 ? 1 : -1)));
      this.resetSampling();
    }
  }
  resetSampling() { this.slow = this.fastMs = 0; }
  ratio(native: number) {
    const cap = Math.min(1.45, native);
    return Math.max(Math.min(1, cap), cap - this.reduction * .1);
  }
}
