import type { Side, WireFrame } from './model'

// Full-map 2.5D observer broadcast projection:
// Both seats receive the complete 10-player battlefield state (positions, facing,
// tracers, kills, utilities, spike plant/defuse, HP/weapons/economy), while
// keeping each seat's uncommitted blind tactical selections strictly private.
export class SeatVision {
  clear() {
    /* stateless observer projection */
  }
  project(f: WireFrame, side: Side, buying: boolean): WireFrame {
    return {
      ...f,
      vision: 'observer',
      lastKnown: [],
      controlledSide: side,
      tacticalMarkers: [],
      timeout: {
        ...f.timeout,
        // Never leak uncommitted pending buff selections during prep/timeout.
        selectedBuff: buying ? null : f.timeout.selectedBuff,
      },
    }
  }
}
