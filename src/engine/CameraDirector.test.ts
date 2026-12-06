import { describe, expect, it } from 'vitest';
import { TEAMS_BY_ID } from '../data';
import type { LivePlayerState, Point2D } from '../types';
import {
  CameraDirector,
  computeBoundingBoxZoom,
  computeClampedCameraTransform,
} from './CameraDirector';
import { FIXED_DT, MatchSimulator } from './SimulationLoop';

function makePlayer(
  id: string,
  teamSide: 'A' | 'B',
  position: Point2D,
  overrides?: Partial<LivePlayerState>,
): LivePlayerState {
  return {
    playerId: id,
    handle: id,
    teamSide,
    agentId: 'jett',
    hp: 100,
    armor: 50,
    credits: 3000,
    alive: true,
    kills: 0,
    deaths: 0,
    assists: 0,
    weaponId: 'vandal',
    hasSpike: false,
    ultPoints: 0,
    maxUltPoints: 8,
    position,
    facingRad: 0,
    microCommand: 'AUTO',
    ...overrides,
  };
}

describe('CameraDirector Engine & Viewport Clamping', () => {
  it('strictly clamps camera viewport within [0, 1000] map bounds so zero black borders appear when zoomed', () => {
    const viewports = [
      { w: 640, h: 640 },
      { w: 800, h: 600 },
      { w: 500, h: 500 },
    ];
    const extremeCenters = [
      { x: -100, y: -100 },
      { x: 0, y: 0 },
      { x: 1000, y: 0 },
      { x: 0, y: 1000 },
      { x: 1200, y: 1200 },
      { x: 500, y: 500 },
    ];

    for (const vp of viewports) {
      for (const zoom of [1.0, 1.15, 1.5, 1.8, 2.0]) {
        for (const c of extremeCenters) {
          const tf = computeClampedCameraTransform(c.x, c.y, zoom, vp.w, vp.h);
          expect(tf.zoom).toBeGreaterThanOrEqual(1.0);
          expect(tf.zoom).toBeLessThanOrEqual(2.0);
          if (1000 * tf.effectiveScale >= vp.w) {
            expect(tf.offsetX).toBeLessThanOrEqual(0.001);
            expect(tf.offsetX + 1000 * tf.effectiveScale).toBeGreaterThanOrEqual(vp.w - 0.001);
          }
          if (1000 * tf.effectiveScale >= vp.h) {
            expect(tf.offsetY).toBeLessThanOrEqual(0.001);
            expect(tf.offsetY + 1000 * tf.effectiveScale).toBeGreaterThanOrEqual(vp.h - 0.001);
          }
          expect(tf.visibleMinX).toBeGreaterThanOrEqual(0);
          expect(tf.visibleMaxX).toBeLessThanOrEqual(1000);
          expect(tf.visibleMinY).toBeGreaterThanOrEqual(0);
          expect(tf.visibleMaxY).toBeLessThanOrEqual(1000);
        }
      }
    }
  });

  it('keeps BUY_PHASE and early non-engaged LIVE_ROUND at 1.0x full overview, then smoothly zooms into engagements keeping all combatants inside frame', () => {
    const director = new CameraDirector();
    const players = [
      makePlayer('a1', 'A', { x: 750, y: 820 }),
      makePlayer('a2', 'A', { x: 780, y: 800 }),
      makePlayer('b1', 'B', { x: 770, y: 200 }),
      makePlayer('b2', 'B', { x: 240, y: 210 }),
    ];

    // 1. BUY_PHASE stays 1.0x
    const buyFrame = director.update({
      enabled: true,
      phase: 'BUY_PHASE',
      roundNumber: 1,
      roundElapsedSec: 0,
      attackingSide: 'A',
      players,
      spikePlanted: false,
      spikePosition: null,
      viewportWidth: 640,
      viewportHeight: 640,
      dtSec: 1 / 60,
    });
    expect(buyFrame.mode).toBe('OVERVIEW');
    expect(buyFrame.zoom).toBeCloseTo(1.0, 2);

    // 2. Combat erupts near A site (760, 260) & (840, 320)
    const combatPlayers = [
      makePlayer('a1', 'A', { x: 760, y: 280 }),
      makePlayer('a2', 'A', { x: 790, y: 340 }),
      makePlayer('b1', 'B', { x: 830, y: 230 }),
      makePlayer('b2', 'B', { x: 210, y: 780 }), // far lurker not in fight
    ];

    let prevZoom = 1.0;
    let lastFrame = buyFrame;
    for (let i = 0; i < 90; i += 1) {
      lastFrame = director.update({
        enabled: true,
        phase: 'LIVE_ROUND',
        roundNumber: 1,
        roundElapsedSec: 12 + i / 60,
        attackingSide: 'A',
        players: combatPlayers,
        spikePlanted: false,
        spikePosition: null,
        tracers:
          i === 0
            ? [{ id: 'tr-1', from: { x: 760, y: 280 }, to: { x: 830, y: 230 }, headshot: true }]
            : [],
        viewportWidth: 640,
        viewportHeight: 640,
        dtSec: 1 / 60,
      });
      // Smooth progression (no single-frame snap jump > 0.15 zoom)
      expect(Math.abs(lastFrame.zoom - prevZoom)).toBeLessThan(0.15);
      prevZoom = lastFrame.zoom;
    }

    expect(lastFrame.mode).toBe('COMBAT_FOCUS');
    expect(lastFrame.zoom).toBeGreaterThan(1.3);
    expect(lastFrame.zoom).toBeLessThanOrEqual(2.0);
    // All active A-site combatants stay strictly inside visible viewport
    for (const fighter of [combatPlayers[0]!, combatPlayers[1]!, combatPlayers[2]!]) {
      expect(fighter.position.x).toBeGreaterThan(lastFrame.visibleMinX + 20);
      expect(fighter.position.x).toBeLessThan(lastFrame.visibleMaxX - 20);
      expect(fighter.position.y).toBeGreaterThan(lastFrame.visibleMinY + 20);
      expect(fighter.position.y).toBeLessThan(lastFrame.visibleMaxY - 20);
    }

    // 3. Round end smoothly zooms back out to ~1.0x within ~1.0s
    let roundEndFrame = lastFrame;
    for (let i = 0; i < 60; i += 1) {
      roundEndFrame = director.update({
        enabled: true,
        phase: 'ROUND_END',
        roundNumber: 1,
        roundElapsedSec: 14,
        attackingSide: 'A',
        players: combatPlayers,
        spikePlanted: false,
        spikePosition: null,
        viewportWidth: 640,
        viewportHeight: 640,
        dtSec: 1 / 60,
      });
    }
    expect(roundEndFrame.mode).toBe('ROUND_END_PULLBACK');
    expect(roundEndFrame.zoom).toBeLessThan(1.04);
    expect(roundEndFrame.centerX).toBeCloseTo(500, 0);
    expect(roundEndFrame.centerY).toBeCloseTo(500, 0);
  });

  it('frames planted spike and remaining retake players in POST_PLANT, and honors toggle OFF & manual POV lock priority', () => {
    const director = new CameraDirector();
    const spikePos = { x: 240, y: 300 };
    const ppPlayers = [
      makePlayer('a1', 'A', { x: 200, y: 240 }, { aiState: 'POST_PLANT' }),
      makePlayer('b1', 'B', { x: 380, y: 290 }, { aiState: 'RETAKE_EXEC' }),
      makePlayer('b2', 'B', { x: 820, y: 800 }, { aiState: 'SAVE' }),
    ];

    let ppFrame = director.update({
      enabled: true,
      phase: 'POST_PLANT',
      roundNumber: 4,
      roundElapsedSec: 35,
      attackingSide: 'A',
      players: ppPlayers,
      spikePlanted: true,
      spikePosition: spikePos,
      viewportWidth: 640,
      viewportHeight: 640,
      dtSec: 1 / 60,
    });
    for (let i = 0; i < 90; i += 1) {
      ppFrame = director.update({
        enabled: true,
        phase: 'POST_PLANT',
        roundNumber: 4,
        roundElapsedSec: 35 + i / 60,
        attackingSide: 'A',
        players: ppPlayers,
        spikePlanted: true,
        spikePosition: spikePos,
        viewportWidth: 640,
        viewportHeight: 640,
        dtSec: 1 / 60,
      });
    }
    expect(ppFrame.mode).toBe('POST_PLANT');
    expect(ppFrame.zoom).toBeGreaterThan(1.15);
    expect(spikePos.x).toBeGreaterThanOrEqual(ppFrame.visibleMinX + 20);
    expect(ppPlayers[0]!.position.x).toBeGreaterThanOrEqual(ppFrame.visibleMinX + 20);
    expect(ppPlayers[1]!.position.x).toBeLessThanOrEqual(ppFrame.visibleMaxX - 20);

    // Manual POV lock onto far player b2 moves camera away from B-site fight to b2 without director stealing back
    let povFrame = ppFrame;
    for (let i = 0; i < 90; i += 1) {
      povFrame = director.update({
        enabled: true,
        phase: 'POST_PLANT',
        roundNumber: 4,
        roundElapsedSec: 37 + i / 60,
        attackingSide: 'A',
        players: ppPlayers,
        spikePlanted: true,
        spikePosition: spikePos,
        manualPovLocked: true,
        povPlayerId: 'b2',
        viewportWidth: 640,
        viewportHeight: 640,
        dtSec: 1 / 60,
      });
    }
    expect(povFrame.mode).toBe('POV_LOCK');
    expect(povFrame.centerX).toBeGreaterThan(600);
    expect(povFrame.centerY).toBeGreaterThan(600);

    // Unlock POV -> resumes POST_PLANT framing around spike
    let resumedFrame = povFrame;
    for (let i = 0; i < 90; i += 1) {
      resumedFrame = director.update({
        enabled: true,
        phase: 'POST_PLANT',
        roundNumber: 4,
        roundElapsedSec: 39 + i / 60,
        attackingSide: 'A',
        players: ppPlayers,
        spikePlanted: true,
        spikePosition: spikePos,
        manualPovLocked: false,
        povPlayerId: 'b2',
        viewportWidth: 640,
        viewportHeight: 640,
        dtSec: 1 / 60,
      });
    }
    expect(resumedFrame.mode).toBe('POST_PLANT');
    expect(resumedFrame.centerX).toBeLessThan(400);

    // Toggle Camera Director OFF -> smoothly resets to 1.0x full overview
    let offFrame = resumedFrame;
    for (let i = 0; i < 90; i += 1) {
      offFrame = director.update({
        enabled: false,
        phase: 'POST_PLANT',
        roundNumber: 4,
        roundElapsedSec: 41 + i / 60,
        attackingSide: 'A',
        players: ppPlayers,
        spikePlanted: true,
        spikePosition: spikePos,
        viewportWidth: 640,
        viewportHeight: 640,
        dtSec: 1 / 60,
      });
    }
    expect(offFrame.mode).toBe('DISABLED');
    expect(offFrame.zoom).toBeCloseTo(1.0, 2);
    expect(offFrame.centerX).toBeCloseTo(500, 0);
    expect(offFrame.centerY).toBeCloseTo(500, 0);
  });

  it('keeps manual POV lock active in MatchSimulator until explicitly unlocked', () => {
    const xlg = TEAMS_BY_ID.xlg!;
    const edg = TEAMS_BY_ID.edg!;
    const sim = new MatchSimulator({
      matchId: 'test-pov-lock',
      teamA: xlg,
      teamB: edg,
      bestOf: 3,
      mapOrder: ['ascent'],
    });

    const targetId = edg.roster[2]!.id;
    sim.setPovPlayer(targetId, true);
    expect(sim.getSnapshot().manualPovOverride).toBe(true);
    expect(sim.getSnapshot().povPlayerId).toBe(targetId);

    // Advance 15 seconds of simulated match time (past old 7.5s window)
    sim.skipBuyPhase();
    for (let i = 0; i < 60 * 15; i += 1) {
      sim.stepFixedTick(FIXED_DT);
    }
    expect(sim.getSnapshot().manualPovOverride).toBe(true);
    expect(sim.getSnapshot().povPlayerId).toBe(targetId);

    sim.setPovPlayer(targetId, false);
    expect(sim.getSnapshot().manualPovOverride).toBe(false);
  });

  it('computes safe bounding box zoom keeping widely spaced points inside viewport', () => {
    const pts = [
      { x: 180, y: 200 },
      { x: 640, y: 540 },
    ];
    const fitted = computeBoundingBoxZoom(pts, { x: 410, y: 370 }, 640, 640, {
      minZoom: 1.0,
      maxZoom: 2.0,
      marginWorld: 100,
    });
    const tf = computeClampedCameraTransform(
      fitted.centerX,
      fitted.centerY,
      fitted.zoom,
      640,
      640,
    );
    for (const p of pts) {
      expect(p.x).toBeGreaterThanOrEqual(tf.visibleMinX + 30);
      expect(p.x).toBeLessThanOrEqual(tf.visibleMaxX - 30);
      expect(p.y).toBeGreaterThanOrEqual(tf.visibleMinY + 30);
      expect(p.y).toBeLessThanOrEqual(tf.visibleMaxY - 30);
    }
  });
});
