import type {
  ActiveUtilityInstance,
  KillFeedEvent,
  LivePlayerState,
  MatchPhase,
  Point2D,
  SiteId,
  SimSpeed,
  TeamSide,
} from '../types';

export const CAMERA_MIN_ZOOM = 1.0;
export const CAMERA_MAX_ZOOM = 2.0;
export const CAMERA_WORLD_SIZE = 1000;
export const CAMERA_BASE_PAD_PX = 12;

export type CameraDirectorMode =
  | 'OVERVIEW'
  | 'COMBAT_FOCUS'
  | 'COMBAT_LINGER'
  | 'POST_PLANT'
  | 'ROUND_END_PULLBACK'
  | 'POV_LOCK'
  | 'DISABLED';

export interface CameraTracerInput {
  id: string;
  from: Point2D;
  to: Point2D;
  headshot?: boolean;
}

export interface CameraDamageInput {
  id: string;
  position: Point2D;
  amount: number;
  headshot?: boolean;
}

export interface CameraDirectorInput {
  enabled: boolean;
  phase: MatchPhase;
  simSpeed?: SimSpeed;
  paused?: boolean;
  roundNumber: number;
  roundElapsedSec?: number;
  attackingSide: TeamSide;
  players: LivePlayerState[];
  spikePlanted: boolean;
  spikePosition: Point2D | null;
  spikeSite?: SiteId | null;
  activeUtilities?: ActiveUtilityInstance[];
  tracers?: CameraTracerInput[];
  damagePopups?: CameraDamageInput[];
  killFeed?: KillFeedEvent[];
  manualPovLocked?: boolean;
  povPlayerId?: string | null;
  viewportWidth: number;
  viewportHeight: number;
  dtSec: number;
}

export interface CameraViewportTransform {
  centerX: number;
  centerY: number;
  zoom: number;
  baseScale: number;
  effectiveScale: number;
  offsetX: number;
  offsetY: number;
  visibleMinX: number;
  visibleMaxX: number;
  visibleMinY: number;
  visibleMaxY: number;
}

export interface CameraDirectorFrame extends CameraViewportTransform {
  mode: CameraDirectorMode;
  targetCenterX: number;
  targetCenterY: number;
  targetZoom: number;
  framedPointCount: number;
}

interface CameraEventImpulse {
  x: number;
  y: number;
  extraPoints: Point2D[];
  weight: number;
  tauSec: number;
  createdAtSec: number;
}

const COMBAT_UTILITY_TYPES = new Set([
  'flash',
  'lockdown',
  'hunters_fury',
  'beam',
  'suppress',
  'recon',
  'molly',
]);

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function dist(a: Point2D, b: Point2D): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/**
 * Computes world->screen PixiJS transform for a given camera center and zoom,
 * clamping strictly so the viewport never exposes out-of-bounds black borders
 * beyond the [0, 1000] map coordinate space once zoomed past the base frame.
 */
export function computeClampedCameraTransform(
  centerX: number,
  centerY: number,
  zoom: number,
  viewportWidth: number,
  viewportHeight: number,
): CameraViewportTransform {
  const w = Math.max(100, viewportWidth);
  const h = Math.max(100, viewportHeight);
  const size = Math.min(w, h);
  const baseScale = Math.max(0.1, (size - CAMERA_BASE_PAD_PX * 2) / CAMERA_WORLD_SIZE);
  const clampedZoom = clamp(zoom, CAMERA_MIN_ZOOM, CAMERA_MAX_ZOOM);
  const effectiveScale = baseScale * clampedZoom;

  const halfVisWorldW = w / (2 * effectiveScale);
  const halfVisWorldH = h / (2 * effectiveScale);
  const maxDevX = Math.max(0, 500 - halfVisWorldW);
  const maxDevY = Math.max(0, 500 - halfVisWorldH);

  const clampedCx = clamp(centerX, 500 - maxDevX, 500 + maxDevX);
  const clampedCy = clamp(centerY, 500 - maxDevY, 500 + maxDevY);

  const offsetX = w / 2 - clampedCx * effectiveScale;
  const offsetY = h / 2 - clampedCy * effectiveScale;

  const visibleMinX = clamp((0 - offsetX) / effectiveScale, 0, CAMERA_WORLD_SIZE);
  const visibleMaxX = clamp((w - offsetX) / effectiveScale, 0, CAMERA_WORLD_SIZE);
  const visibleMinY = clamp((0 - offsetY) / effectiveScale, 0, CAMERA_WORLD_SIZE);
  const visibleMaxY = clamp((h - offsetY) / effectiveScale, 0, CAMERA_WORLD_SIZE);

  return {
    centerX: clampedCx,
    centerY: clampedCy,
    zoom: clampedZoom,
    baseScale,
    effectiveScale,
    offsetX,
    offsetY,
    visibleMinX,
    visibleMaxX,
    visibleMinY,
    visibleMaxY,
  };
}

/**
 * Computes the highest zoom in [minZoom, maxZoom] that keeps all required points
 * safely inside the visible viewport with generous margin (and verifies post-clamp).
 */
export function computeBoundingBoxZoom(
  points: Point2D[],
  desiredCenter: Point2D,
  viewportWidth: number,
  viewportHeight: number,
  options?: {
    minZoom?: number;
    maxZoom?: number;
    marginWorld?: number;
  },
): { centerX: number; centerY: number; zoom: number } {
  const minZoom = options?.minZoom ?? CAMERA_MIN_ZOOM;
  const maxZoom = options?.maxZoom ?? 1.95;
  const marginWorld = options?.marginWorld ?? 100;

  if (points.length === 0) {
    return { centerX: 500, centerY: 500, zoom: minZoom };
  }

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const pt of points) {
    if (pt.x < minX) minX = pt.x;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.y < minY) minY = pt.y;
    if (pt.y > maxY) maxY = pt.y;
  }

  const boxCx = (minX + maxX) / 2;
  const boxCy = (minY + maxY) / 2;
  const boxW = maxX - minX;
  const boxH = maxY - minY;

  // Balance weighted event focus with bounding-box center so no side hugs viewport edge
  const targetCx = desiredCenter.x * 0.55 + boxCx * 0.45;
  const targetCy = desiredCenter.y * 0.55 + boxCy * 0.45;

  const w = Math.max(100, viewportWidth);
  const h = Math.max(100, viewportHeight);
  const size = Math.min(w, h);
  const baseScale = Math.max(0.1, (size - CAMERA_BASE_PAD_PX * 2) / CAMERA_WORLD_SIZE);

  // Account for any shift between desiredCenter and boxCenter
  const shiftX = Math.abs(targetCx - boxCx) * 2;
  const shiftY = Math.abs(targetCy - boxCy) * 2;
  const reqSpanX = Math.max(250, boxW * 1.24 + marginWorld * 2 + shiftX);
  const reqSpanY = Math.max(250, boxH * 1.24 + marginWorld * 2 + shiftY);

  const fitZoomX = w / (baseScale * reqSpanX);
  const fitZoomY = h / (baseScale * reqSpanY);
  let zoom = clamp(Math.min(fitZoomX, fitZoomY), minZoom, maxZoom);

  // Post-clamp verification loop: ensure every required point sits inside viewport with safety padding
  const safetyPad = 42;
  for (let iter = 0; iter < 8 && zoom > minZoom + 0.01; iter += 1) {
    const tf = computeClampedCameraTransform(targetCx, targetCy, zoom, w, h);
    const allInside = points.every(
      (pt) =>
        pt.x >= tf.visibleMinX + safetyPad &&
        pt.x <= tf.visibleMaxX - safetyPad &&
        pt.y >= tf.visibleMinY + safetyPad &&
        pt.y <= tf.visibleMaxY - safetyPad,
    );
    if (allInside) break;
    zoom = Math.max(minZoom, zoom - 0.08);
  }

  return { centerX: targetCx, centerY: targetCy, zoom };
}

export class CameraDirector {
  private currentX = 500;
  private currentY = 500;
  private currentZoom = 1.0;

  private committedX = 500;
  private committedY = 500;
  private committedZoom = 1.0;
  private lastMode: CameraDirectorMode = 'OVERVIEW';

  private directorClockSec = 0;
  private lastRoundNumber = -1;
  private lastEngageClockSec = -999;

  private impulses = new Map<string, CameraEventImpulse>();
  private seenIds = new Set<string>();

  public reset(): void {
    this.currentX = 500;
    this.currentY = 500;
    this.currentZoom = 1.0;
    this.committedX = 500;
    this.committedY = 500;
    this.committedZoom = 1.0;
    this.lastMode = 'OVERVIEW';
    this.directorClockSec = 0;
    this.lastRoundNumber = -1;
    this.lastEngageClockSec = -999;
    this.impulses.clear();
    this.seenIds.clear();
  }

  private ingestEvents(input: CameraDirectorInput): void {
    const roundElapsed = input.roundElapsedSec ?? 0;

    if (input.killFeed) {
      for (const k of input.killFeed) {
        if (k.roundNumber !== input.roundNumber) continue;
        if (roundElapsed - k.timestampSec > 4.0) continue;
        const key = `k:${k.id}`;
        if (this.seenIds.has(key)) continue;
        this.seenIds.add(key);

        const pKill = k.killPosition ?? k.victimPosition;
        const pVic = k.victimPosition ?? k.killPosition;
        if (!pKill || !pVic) continue;
        const mid = { x: (pKill.x + pVic.x) / 2, y: (pKill.y + pVic.y) / 2 };
        this.impulses.set(key, {
          x: mid.x,
          y: mid.y,
          extraPoints: [pKill, pVic],
          weight: k.isFirstBlood ? 7.2 : 6.0,
          tauSec: 1.9,
          createdAtSec: this.directorClockSec,
        });
      }
    }

    if (input.damagePopups) {
      for (const d of input.damagePopups) {
        const key = `d:${d.id}`;
        if (this.seenIds.has(key)) continue;
        this.seenIds.add(key);
        this.impulses.set(key, {
          x: d.position.x,
          y: d.position.y,
          extraPoints: [d.position],
          weight: d.headshot ? 4.4 : 3.2,
          tauSec: 1.4,
          createdAtSec: this.directorClockSec,
        });
      }
    }

    if (input.tracers) {
      for (const t of input.tracers) {
        const key = `t:${t.id}`;
        if (this.seenIds.has(key)) continue;
        this.seenIds.add(key);
        const mid = {
          x: (t.from.x + t.to.x) / 2,
          y: (t.from.y + t.to.y) / 2,
        };
        this.impulses.set(key, {
          x: mid.x,
          y: mid.y,
          extraPoints: [t.from, t.to],
          weight: t.headshot ? 3.2 : 2.1,
          tauSec: 1.25,
          createdAtSec: this.directorClockSec,
        });
      }
    }

    if (input.activeUtilities) {
      for (const u of input.activeUtilities) {
        if (!COMBAT_UTILITY_TYPES.has(u.utilityType)) continue;
        const key = `u:${u.id}`;
        if (this.seenIds.has(key)) continue;
        this.seenIds.add(key);
        const isHighImpact =
          u.utilityType === 'lockdown' ||
          u.utilityType === 'hunters_fury' ||
          u.utilityType === 'suppress';
        this.impulses.set(key, {
          x: u.position.x,
          y: u.position.y,
          extraPoints: [u.position],
          weight: isHighImpact ? 3.2 : 1.7,
          tauSec: 1.5,
          createdAtSec: this.directorClockSec,
        });
      }
    }

    for (const [key, imp] of this.impulses.entries()) {
      if (this.directorClockSec - imp.createdAtSec > 4.0) {
        this.impulses.delete(key);
      }
    }
  }

  public update(input: CameraDirectorInput): CameraDirectorFrame {
    const dtSec = clamp(input.dtSec, 0, 0.1);
    const speedBoost = clamp(Math.sqrt(input.simSpeed ?? 1), 0.8, 2.1);

    if (input.roundNumber !== this.lastRoundNumber) {
      this.lastRoundNumber = input.roundNumber;
      this.impulses.clear();
      this.seenIds.clear();
      this.lastEngageClockSec = -999;
    }

    if (!input.paused) {
      this.directorClockSec += dtSec * (input.simSpeed ?? 1);
      if (input.phase === 'LIVE_ROUND' || input.phase === 'POST_PLANT') {
        this.ingestEvents(input);
      }
    }

    let rawTargetX = 500;
    let rawTargetY = 500;
    let rawTargetZoom = 1.0;
    let mode: CameraDirectorMode = 'OVERVIEW';
    let posRate = 3.2 * speedBoost;
    let zoomRate = 2.8 * speedBoost;
    let applyDeadzone = false;
    let framedPointCount = 0;

    if (!input.enabled) {
      mode = 'DISABLED';
      rawTargetX = 500;
      rawTargetY = 500;
      rawTargetZoom = 1.0;
      posRate = 4.2;
      zoomRate = 4.2;
    } else if (input.manualPovLocked) {
      mode = 'POV_LOCK';
      const povPlayer = input.players.find((p) => p.playerId === input.povPlayerId);
      if (povPlayer && povPlayer.alive) {
        rawTargetX = povPlayer.position.x;
        rawTargetY = povPlayer.position.y;
        rawTargetZoom = 1.48;
        framedPointCount = 1;
        applyDeadzone = true;
      } else {
        // Selected POV player died or missing: stay calm & steady without chasing combat
        rawTargetX = this.committedX;
        rawTargetY = this.committedY;
        rawTargetZoom = Math.min(this.committedZoom, 1.15);
      }
      posRate = 3.0;
      zoomRate = 2.6;
    } else if (
      input.phase === 'BUY_PHASE' ||
      input.phase === 'PRE_MATCH_BP' ||
      input.phase === 'TACTICAL_TIMEOUT' ||
      input.phase === 'MATCH_END'
    ) {
      mode = 'OVERVIEW';
      rawTargetX = 500;
      rawTargetY = 500;
      rawTargetZoom = 1.0;
      posRate = 3.6;
      zoomRate = 3.6;
    } else if (input.phase === 'ROUND_END') {
      mode = 'ROUND_END_PULLBACK';
      rawTargetX = 500;
      rawTargetY = 500;
      rawTargetZoom = 1.0;
      const pullSpeed = Math.max(1.0, (input.simSpeed ?? 1) * 0.65);
      posRate = 3.9 * pullSpeed;
      zoomRate = 3.9 * pullSpeed;
    } else {
      // LIVE_ROUND or POST_PLANT
      const alivePlayers = input.players.filter((p) => p.alive);
      if (alivePlayers.length === 0) {
        mode = 'OVERVIEW';
        rawTargetX = 500;
        rawTargetY = 500;
        rawTargetZoom = 1.0;
      } else if (input.spikePlanted && input.spikePosition) {
        mode = 'POST_PLANT';
        const sp = input.spikePosition;
        const nonSaving = alivePlayers.filter((p) => p.aiState !== 'SAVE');
        const retakeCohort =
          nonSaving.length <= 4
            ? nonSaving
            : nonSaving.filter((p) => dist(p.position, sp) <= 520);

        const mustFrame: Point2D[] = [sp];
        for (const p of retakeCohort) {
          mustFrame.push(p.position);
        }

        // Weighted focus around spike + active defusers + recent combat impulses near site
        let sumW = 4.5;
        let sumX = sp.x * 4.5;
        let sumY = sp.y * 4.5;

        for (const p of retakeCohort) {
          const isDefuser =
            p.aiState === 'DEFUSING' || p.aiState === 'FAKE_DEFUSE';
          const w = isDefuser ? 3.4 : 1.5;
          sumW += w;
          sumX += p.position.x * w;
          sumY += p.position.y * w;
        }

        for (const imp of this.impulses.values()) {
          const age = this.directorClockSec - imp.createdAtSec;
          if (age > 2.8) continue;
          const w = imp.weight * Math.exp(-age / imp.tauSec);
          sumW += w;
          sumX += imp.x * w;
          sumY += imp.y * w;
          if (dist(imp, sp) <= 440 && age <= 1.8) {
            mustFrame.push(...imp.extraPoints);
          }
        }

        const focus = { x: sumX / sumW, y: sumY / sumW };
        const fitted = computeBoundingBoxZoom(
          mustFrame,
          focus,
          input.viewportWidth,
          input.viewportHeight,
          { minZoom: 1.12, maxZoom: 1.88, marginWorld: 95 },
        );
        rawTargetX = fitted.centerX;
        rawTargetY = fitted.centerY;
        rawTargetZoom = fitted.zoom;
        framedPointCount = mustFrame.length;
        applyDeadzone = true;
        posRate = 3.1 * speedBoost;
        zoomRate = (fitted.zoom < this.currentZoom ? 3.4 : 2.5) * speedBoost;
      } else {
        // Pre-plant LIVE_ROUND
        const aliveA = alivePlayers.filter((p) => p.teamSide === 'A');
        const aliveB = alivePlayers.filter((p) => p.teamSide === 'B');

        const engagedIds = new Set<string>();
        let closestPairDist = Infinity;
        let closestPair: [LivePlayerState, LivePlayerState] | null = null;

        for (const a of aliveA) {
          for (const b of aliveB) {
            const d = dist(a.position, b.position);
            if (d < closestPairDist) {
              closestPairDist = d;
              closestPair = [a, b];
            }
            if (d <= 270) {
              engagedIds.add(a.playerId);
              engagedIds.add(b.playerId);
            }
          }
        }

        const recentImpulses: Array<{ imp: CameraEventImpulse; age: number }> = [];
        for (const imp of this.impulses.values()) {
          const age = this.directorClockSec - imp.createdAtSec;
          if (age <= 2.4) {
            recentImpulses.push({ imp, age });
            for (const p of alivePlayers) {
              if (dist(p.position, imp) <= 255) {
                engagedIds.add(p.playerId);
              }
            }
          }
        }

        const roundElapsed = input.roundElapsedSec ?? 0;
        const hasActiveEngagement =
          engagedIds.size >= 2 ||
          (recentImpulses.length > 0 && alivePlayers.length > 0);

        if (!hasActiveEngagement || (roundElapsed < 2.0 && recentImpulses.length === 0 && closestPairDist > 260)) {
          const timeSinceEngage = this.directorClockSec - this.lastEngageClockSec;
          if (timeSinceEngage <= 1.25 && this.currentZoom > 1.1) {
            mode = 'COMBAT_LINGER';
            rawTargetX = this.committedX;
            rawTargetY = this.committedY;
            rawTargetZoom = this.committedZoom;
          } else {
            mode = 'OVERVIEW';
            rawTargetX = 500;
            rawTargetY = 500;
            rawTargetZoom = 1.0;
            posRate = 2.4 * speedBoost;
            zoomRate = 2.2 * speedBoost;
          }
        } else {
          mode = 'COMBAT_FOCUS';
          this.lastEngageClockSec = this.directorClockSec;

          let sumW = 0;
          let sumX = 0;
          let sumY = 0;

          for (const p of alivePlayers) {
            const isEng = engagedIds.has(p.playerId);
            const roleBoost =
              p.aiState === 'ENTRY' || p.aiState === 'PLANTING' || p.aiState === 'TRADE'
                ? 0.9
                : 0;
            const w = (isEng ? 2.4 : 0.3) + roleBoost;
            sumW += w;
            sumX += p.position.x * w;
            sumY += p.position.y * w;
          }

          for (const { imp, age } of recentImpulses) {
            const w = imp.weight * Math.exp(-age / imp.tauSec);
            sumW += w;
            sumX += imp.x * w;
            sumY += imp.y * w;
          }

          const focus =
            sumW > 0
              ? { x: sumX / sumW, y: sumY / sumW }
              : { x: 500, y: 500 };

          // Select must-frame points so ALL engaging combatants remain visible inside frame
          const mustFrame: Point2D[] = [];
          const clusterPlayers = alivePlayers.filter(
            (p) => engagedIds.has(p.playerId) && dist(p.position, focus) <= 450,
          );

          if (clusterPlayers.length >= 2) {
            for (const p of clusterPlayers) mustFrame.push(p.position);
          } else {
            for (const id of engagedIds) {
              const p = alivePlayers.find((ap) => ap.playerId === id);
              if (p) mustFrame.push(p.position);
            }
          }

          // Guarantee both opposing sides are represented if closest pair is engaged
          if (closestPair && closestPairDist <= 340) {
            mustFrame.push(closestPair[0].position, closestPair[1].position);
          }

          // Ensure recent kill/shot endpoints near focus stay in frame too
          for (const { imp, age } of recentImpulses) {
            if (age <= 1.8 && dist(imp, focus) <= 420) {
              mustFrame.push(...imp.extraPoints);
            }
          }

          // Ensure at least one player from each side near the fight is framed
          const nearA = aliveA
            .filter((p) => dist(p.position, focus) <= 450)
            .sort((x, y) => dist(x.position, focus) - dist(y.position, focus))[0];
          const nearB = aliveB
            .filter((p) => dist(p.position, focus) <= 450)
            .sort((x, y) => dist(x.position, focus) - dist(y.position, focus))[0];
          if (nearA) mustFrame.push(nearA.position);
          if (nearB) mustFrame.push(nearB.position);

          const fitted = computeBoundingBoxZoom(
            mustFrame,
            focus,
            input.viewportWidth,
            input.viewportHeight,
            { minZoom: 1.12, maxZoom: 1.95, marginWorld: 100 },
          );
          rawTargetX = fitted.centerX;
          rawTargetY = fitted.centerY;
          rawTargetZoom = fitted.zoom;
          framedPointCount = mustFrame.length;
          applyDeadzone = true;
          posRate = 3.3 * speedBoost;
          zoomRate = (fitted.zoom < this.currentZoom ? 3.4 : 2.5) * speedBoost;
        }
      }
    }

    // Hysteresis deadzone to avoid micro-jitter during steady standoffs
    if (
      !applyDeadzone ||
      mode !== this.lastMode ||
      Math.hypot(rawTargetX - this.committedX, rawTargetY - this.committedY) >= 14 ||
      Math.abs(rawTargetZoom - this.committedZoom) >= 0.05
    ) {
      this.committedX = rawTargetX;
      this.committedY = rawTargetY;
      this.committedZoom = rawTargetZoom;
    }
    this.lastMode = mode;

    // Frame-rate-independent exponential lerp
    const alphaPos = 1 - Math.exp(-posRate * dtSec);
    const alphaZoom = 1 - Math.exp(-zoomRate * dtSec);

    this.currentX += (this.committedX - this.currentX) * alphaPos;
    this.currentY += (this.committedY - this.currentY) * alphaPos;
    this.currentZoom += (this.committedZoom - this.currentZoom) * alphaZoom;

    const clamped = computeClampedCameraTransform(
      this.currentX,
      this.currentY,
      this.currentZoom,
      input.viewportWidth,
      input.viewportHeight,
    );

    // Keep internal position clamped to prevent wind-up at map borders
    this.currentX = clamped.centerX;
    this.currentY = clamped.centerY;
    this.currentZoom = clamped.zoom;

    return {
      ...clamped,
      mode,
      targetCenterX: this.committedX,
      targetCenterY: this.committedY,
      targetZoom: this.committedZoom,
      framedPointCount,
    };
  }
}
