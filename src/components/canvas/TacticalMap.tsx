// Use Pixi's precompiled fallback when CSP forbids dynamic code generation.
import 'pixi.js/unsafe-eval';
import type { UltimateCastEvent } from '../../types';
import { useEffect, useRef, useState } from 'react';
import {
  Application,
  getMaxFragmentPrecision,
  Container,
  Graphics,
  Sprite,
  Text,
  Texture,
} from 'pixi.js';
import { isHandheldTactics, surfacePoint, tacticalCanvasSize, useMapPointer } from './mapPointer';
import { AGENTS_BY_ID } from '../../data';
import { ABYSS_DANGER_FLOOR } from '../../data/maps/abyssDanger';
import { blendPose, canBlendPose, effectAgeMs } from '../../engine/BroadcastPresentation';
import { drawBlindBadge, drawFlash, drawHazard, drawPowerEdge, drawSmoke, drawTracer, durationRatio } from './BroadcastEffects';
import {
  CameraDirector,
  computeVisionConePolygon,
  getNavEdges,
  getWeaponDisplayShort,
  type LineOfSightResult,
} from '../../engine';
import type {
  ActiveUtilityInstance,
  DroppedWeapon,
  KillFeedEvent,
  LivePlayerState,
  MatchPhase,
  Point2D,
  SimSpeed,
  TacticalMapData,
  TacticalMarker,
  TeamSide,
  TelestratorRoute,
} from '../../types';

export type { TelestratorRoute };

export interface WeaponTracerEvent {
  id: string;
  from: Point2D;
  to: Point2D;
  color?: string;
  weaponId?: string;
  hit?: boolean;
  headshot?: boolean;
  createdAtMs: number;
  createdAtRoundSec?: number;
  durationMs?: number;
}

export interface DamagePopupEvent {
  id: string;
  position: Point2D;
  amount: number;
  headshot?: boolean;
  label?: string;
  createdAtMs: number;
  createdAtRoundSec?: number;
  durationMs?: number;
}

export interface DebugLosRay {
  from: Point2D;
  to: Point2D;
  result: LineOfSightResult;
}

export interface TacticalMapProps {
  map: TacticalMapData;
  forceCanvas2D?: boolean;
  players: LivePlayerState[];
  activeUtilities?: ActiveUtilityInstance[];
  droppedWeapons?: DroppedWeapon[];
  tacticalMarkers?: TacticalMarker[];
  tracers?: WeaponTracerEvent[];
  damagePopups?: DamagePopupEvent[];
  ultimateCasts?: readonly UltimateCastEvent[];
  povPlayerId?: string | null;
  attackingSide?: TeamSide;
  teamAColor?: string;
  teamBColor?: string;
  spikePlanted?: boolean;
  spikePosition?: Point2D | null;
  defuseProgress?: number;
  isFakeDefuse?: boolean;
  isBuyPhase?: boolean;
  showCallouts?: boolean;
  showTelestrator?: boolean;
  telestratorRoutes?: TelestratorRoute[];
  showNavGraph?: boolean;
  showSmokeSpots?: boolean;
  showTacticalSpots?: boolean;
  debugPath?: Point2D[];
  debugLosRay?: DebugLosRay | null;
  cameraDirectorEnabled?: boolean;
  cameraManualPovLocked?: boolean;
  roundPhase?: MatchPhase;
  roundNumber?: number;
  roundElapsedSec?: number;
  coachFocus?: string;
  killFeed?: KillFeedEvent[];
  simSpeed?: SimSpeed | 0.25;
  paused?: boolean;
  renderSuspended?: boolean;
  positionCuts?: Readonly<Record<string, number>>;
  replayClockSec?: number;
  replayRevision?: number;
  pingModeEnabled?: boolean;
  pingTargetLabel?: string;
  renderMode?: 'auto' | 'blueprint' | 'hd';
  onMapClick?: (point: Point2D) => void;
  onMapDrag?: (start: Point2D, end: Point2D) => void;
  onPlayerClick?: (playerId: string) => void;
  className?: string;
}

interface LocalClickPulse {
  x: number;
  y: number;
  createdAtMs: number;
}

interface PlayerDisplayNode {
  root: Container;
  coneGfx: Graphics;
  bodyGfx: Graphics;
  agentText: Text;
  handleText: Text;
}

function hexToPixi(hex: string | undefined, fallback: number): number {
  if (!hex) return fallback;
  const cleaned = hex.replace('#', '');
  const parsed = Number.parseInt(cleaned, 16);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function getAgentShortCode(agentId: string): string {
  const known: Record<string, string> = {
    jett: 'JET',
    raze: 'RAZ',
    neon: 'NEO',
    iso: 'ISO',
    yoru: 'YOR',
    omen: 'OMN',
    viper: 'VIP',
    brimstone: 'BRM',
    astra: 'AST',
    clove: 'CLV',
    sova: 'SOV',
    fade: 'FAD',
    skye: 'SKY',
    kayo: 'KYO',
    breach: 'BRC',
    gekko: 'GEK',
    killjoy: 'KJ',
    cypher: 'CYP',
    vyse: 'VYS',
    sage: 'SAG',
    chamber: 'CHM',
    deadlock: 'DLK',
  };
  return known[agentId] ?? agentId.slice(0, 3).toUpperCase();
}

function drawDashedLine(
  gfx: Graphics,
  a: Point2D,
  b: Point2D,
  dashLen: number,
  gapLen: number,
  offset = 0,
): void {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  const period = dashLen + gapLen;
  if (!Number.isFinite(len) || !Number.isFinite(period) || !Number.isFinite(offset) || len <= .5 || period <= 0) return;
  const ux = dx / len;
  const uy = dy / len;
  let dist = (offset % period) - period;

  while (dist < len) {
    const start = Math.max(0, dist);
    const end = Math.min(len, dist + dashLen);
    if (end > start) {
      gfx.moveTo(a.x + ux * start, a.y + uy * start);
      gfx.lineTo(a.x + ux * end, a.y + uy * end);
    }
    dist += period;
  }
}

function drawArrowHead(
  gfx: Graphics,
  tip: Point2D,
  angleRad: number,
  size: number,
  color: number,
  alpha = 0.95,
): void {
  const backAngle1 = angleRad + Math.PI * 0.82;
  const backAngle2 = angleRad - Math.PI * 0.82;
  gfx.poly([
    { x: tip.x, y: tip.y },
    { x: tip.x + Math.cos(backAngle1) * size, y: tip.y + Math.sin(backAngle1) * size },
    { x: tip.x + Math.cos(backAngle2) * size, y: tip.y + Math.sin(backAngle2) * size },
  ]);
  gfx.fill({ color, alpha });
}

function clipDiagonalStripesInPolygon(
  poly: Point2D[],
  spacing: number,
): Array<[Point2D, Point2D]> {
  if (poly.length < 3) return [];
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const pt of poly) {
    if (pt.x < minX) minX = pt.x;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.y < minY) minY = pt.y;
    if (pt.y > maxY) maxY = pt.y;
  }

  // Lines of form x - y = c
  const minC = minX - maxY;
  const maxC = maxX - minY;
  const segments: Array<[Point2D, Point2D]> = [];

  for (let c = Math.ceil(minC / spacing) * spacing; c <= maxC; c += spacing) {
    const intersections: number[] = [];
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const p1 = poly[j]!;
      const p2 = poly[i]!;
      const f1 = p1.x - p1.y - c;
      const f2 = p2.x - p2.y - c;
      if ((f1 <= 0 && f2 > 0) || (f2 <= 0 && f1 > 0)) {
        const t = f1 / (f1 - f2);
        const ix = p1.x + t * (p2.x - p1.x);
        intersections.push(ix);
      }
    }
    intersections.sort((a, b) => a - b);
    for (let k = 0; k + 1 < intersections.length; k += 2) {
      const x1 = intersections[k]!;
      const x2 = intersections[k + 1]!;
      segments.push([
        { x: x1, y: x1 - c },
        { x: x2, y: x2 - c },
      ]);
    }
  }
  return segments;
}

function drawStaticBlueprint(
  layer: Container,
  calloutsLayer: Container,
  map: TacticalMapData,
  hasBaseImage: boolean,
): void {
  layer.removeChildren().forEach((child) => child.destroy({ children: true }));
  calloutsLayer.removeChildren().forEach((child) => child.destroy({ children: true }));

  const bg = new Graphics();
  const grid = new Graphics();
  const zonesGfx = new Graphics();
  const wallsGfx = new Graphics();
  const featuresGfx = new Graphics();

  // 1. Dark architectural base & coordinate grid
  if (!hasBaseImage) {
    bg.rect(0, 0, 1000, 1000).fill({ color: 0x070b11, alpha: 1 });
    // Playable tactical floor base (clean dark navy-charcoal distinct from slate-blue solid buildings)
    bg.rect(45, 45, 910, 910).fill({ color: 0x0d1520, alpha: 1 });
  }

  for (let i = 50; i < 1000; i += 50) {
    const isMajor = i % 200 === 0;
    grid.moveTo(i, 0).lineTo(i, 1000);
    grid.moveTo(0, i).lineTo(1000, i);
    grid.stroke({
      width: isMajor ? 1.2 : 0.7,
      color: isMajor ? 0x1d2d42 : 0x132030,
      alpha: hasBaseImage ? (isMajor ? 0.12 : 0.04) : isMajor ? 0.78 : 0.45,
    });
  }

  // Outer blueprint frame
  grid
    .rect(1, 1, 998, 998)
    .stroke({ width: 2, color: 0x26384f, alpha: hasBaseImage ? 0.55 : 0.85 });

  // 2. Spawn Zones (subtle broadcast overlay over official PNG)
  const attack = map.spawnZones.attack;
  for (const atkPoly of [attack.boundsPolygon, attack.secondSpawn?.boundsPolygon]) {
    if (!atkPoly) continue;
    zonesGfx.poly(atkPoly).fill({ color: 0xff4655, alpha: hasBaseImage ? 0.04 : 0.1 });
    for (let i = 0, j = atkPoly.length - 1; i < atkPoly.length; j = i++) {
      drawDashedLine(zonesGfx, atkPoly[j]!, atkPoly[i]!, 10, 6);
    }
    zonesGfx.stroke({ width: 1.4, color: 0xff4655, alpha: hasBaseImage ? 0.35 : 0.5 });
  }

  const defPoly = map.spawnZones.defense.boundsPolygon;
  zonesGfx.poly(defPoly).fill({ color: 0x00e5cc, alpha: hasBaseImage ? 0.04 : 0.1 });
  for (let i = 0, j = defPoly.length - 1; i < defPoly.length; j = i++) {
    drawDashedLine(zonesGfx, defPoly[j]!, defPoly[i]!, 10, 6);
  }
  zonesGfx.stroke({ width: 1.4, color: 0x00e5cc, alpha: hasBaseImage ? 0.35 : 0.5 });

  if (!hasBaseImage) {
    for (const pos of map.spawnZones.attack.defaultPositions) {
      zonesGfx.circle(pos.x, pos.y, 4).fill({ color: 0xff4655, alpha: 0.35 });
    }
    for (const pos of map.spawnZones.defense.defaultPositions) {
      zonesGfx.circle(pos.x, pos.y, 4).fill({ color: 0x00e5cc, alpha: 0.35 });
    }
  }

  // 3. Site Zones + Diagonal Neon Plant Stripes
  for (const site of map.siteZones) {
    zonesGfx
      .poly(site.boundsPolygon)
      .fill({ color: 0xf59e0b, alpha: hasBaseImage ? 0.03 : 0.07 });
    for (let i = 0, j = site.boundsPolygon.length - 1; i < site.boundsPolygon.length; j = i++) {
      drawDashedLine(zonesGfx, site.boundsPolygon[j]!, site.boundsPolygon[i]!, 12, 8);
    }
    zonesGfx.stroke({ width: 1.3, color: 0xf59e0b, alpha: hasBaseImage ? 0.35 : 0.45 });

    // Plant Polygon
    zonesGfx
      .poly(site.plantPolygon)
      .fill({ color: 0xff4655, alpha: hasBaseImage ? 0.06 : 0.12 });
    const stripes = clipDiagonalStripesInPolygon(site.plantPolygon, 14);
    for (const [s1, s2] of stripes) {
      zonesGfx.moveTo(s1.x, s1.y).lineTo(s2.x, s2.y);
    }
    zonesGfx.stroke({ width: 1.3, color: 0xfacc15, alpha: hasBaseImage ? 0.24 : 0.32 });
    zonesGfx
      .poly(site.plantPolygon)
      .stroke({ width: 1.6, color: 0xff4655, alpha: hasBaseImage ? 0.55 : 0.65 });

    // Plant point diamond crosshair
    const pp = site.plantPoint;
    zonesGfx
      .poly([
        { x: pp.x, y: pp.y - 7 },
        { x: pp.x + 7, y: pp.y },
        { x: pp.x, y: pp.y + 7 },
        { x: pp.x - 7, y: pp.y },
      ])
      .fill({ color: 0xfacc15, alpha: 0.35 })
      .stroke({ width: 1.5, color: 0xfacc15, alpha: 0.9 });
  }

  // 4. Blueprint fallback walls: ONLY drawn when official PNG base image is absent!
  if (!hasBaseImage) {
    for (const poly of map.collisionPolygons) {
      const blocksSight = poly.blocksSight ?? poly.blocksVision;
      const shadowOffset = poly.points.map((p) => ({ x: p.x + 4, y: p.y + 5 }));
      wallsGfx.poly(shadowOffset).fill({ color: 0x030509, alpha: 0.68 });

      if (blocksSight) {
        const isHighCover = poly.kind === 'high_wall';
        const fillColor = isHighCover ? 0x2b4159 : 0x1f3044;
        const strokeColor = isHighCover ? 0x7aa3cc : 0x567799;
        wallsGfx
          .poly(poly.points)
          .fill({ color: fillColor, alpha: 0.98 })
          .stroke({ width: isHighCover ? 2 : 1.8, color: strokeColor, alpha: 0.96 });

        if (!isHighCover) {
          const hatches = clipDiagonalStripesInPolygon(poly.points, 24);
          for (const [h1, h2] of hatches) {
            wallsGfx.moveTo(h1.x, h1.y).lineTo(h2.x, h2.y);
          }
          wallsGfx.stroke({ width: 0.9, color: 0x2c435c, alpha: 0.55 });
        }

        if (isHighCover && poly.points.length === 4) {
          const [p0, p1, p2, p3] = poly.points;
          wallsGfx
            .moveTo(p0!.x, p0!.y)
            .lineTo(p2!.x, p2!.y)
            .moveTo(p1!.x, p1!.y)
            .lineTo(p3!.x, p3!.y)
            .stroke({ width: 1.2, color: 0x9ec0e0, alpha: 0.58 });
        }
      } else {
        wallsGfx
          .poly(poly.points)
          .fill({ color: 0x263547, alpha: 0.92 })
          .stroke({ width: 1.8, color: 0xf59e0b, alpha: 0.88 });

        if (poly.points.length === 4) {
          const cx = (poly.points[0]!.x + poly.points[2]!.x) / 2;
          const cy = (poly.points[0]!.y + poly.points[2]!.y) / 2;
          wallsGfx
            .rect(cx - 5, cy - 5, 10, 10)
            .stroke({ width: 1.2, color: 0xfbbf24, alpha: 0.78 });
        }
      }
    }
  }

  // 5. Special Map Features (Teleporters, Revolving Doors, Breakable Doors)
  for (const feat of map.mapFeatures ?? []) {
    if (feat.kind === 'teleporter') {
      const r = feat.radius ?? 20;
      featuresGfx
        .circle(feat.position.x, feat.position.y, r)
        .fill({ color: 0xa855f7, alpha: 0.16 })
        .stroke({ width: 2, color: 0xc084fc, alpha: 0.9 });
      featuresGfx
        .circle(feat.position.x, feat.position.y, r * 0.52)
        .stroke({ width: 1.5, color: 0x38bdf8, alpha: 0.85 });

      if (feat.targetPosition) {
        drawDashedLine(featuresGfx, feat.position, feat.targetPosition, 8, 6);
        featuresGfx.stroke({ width: 1.5, color: 0xc084fc, alpha: 0.45 });
        const angle = Math.atan2(
          feat.targetPosition.y - feat.position.y,
          feat.targetPosition.x - feat.position.x,
        );
        drawArrowHead(featuresGfx, feat.targetPosition, angle, 9, 0xc084fc, 0.75);
        featuresGfx
          .circle(feat.targetPosition.x, feat.targetPosition.y, 10)
          .stroke({ width: 1.5, color: 0x38bdf8, alpha: 0.7 });
      }
    } else if (feat.kind === 'revolving_door') {
      const r = feat.radius ?? 24;
      featuresGfx
        .circle(feat.position.x, feat.position.y, r)
        .fill({ color: 0xf59e0b, alpha: 0.1 })
        .stroke({ width: 1.6, color: 0xf59e0b, alpha: 0.75 });
      featuresGfx
        .moveTo(feat.position.x - r * 0.65, feat.position.y)
        .lineTo(feat.position.x + r * 0.65, feat.position.y)
        .moveTo(feat.position.x, feat.position.y - r * 0.65)
        .lineTo(feat.position.x, feat.position.y + r * 0.65)
        .stroke({ width: 1.4, color: 0xfacc15, alpha: 0.75 });
    } else if (feat.kind === 'breakable_door') {
      featuresGfx
        .rect(feat.position.x - 4, feat.position.y - 24, 8, 48)
        .fill({ color: 0x38bdf8, alpha: 0.25 })
        .stroke({ width: 1.5, color: 0x38bdf8, alpha: 0.8 });
    }
  }

  if (map.id === 'abyss' && map.ledgeJumps) {
    for (const [x0, y0, x1, y1] of ABYSS_DANGER_FLOOR) {
      featuresGfx.rect(x0, y0, x1 - x0, y1 - y0)
        .fill({ color: 0x47596a }).stroke({ width: 1.4, color: 0xa5b6c5 });
    }
    for (const { from, to } of map.ledgeJumps) {
      drawDashedLine(featuresGfx, from, to, 3, 4);
      featuresGfx.stroke({ width: 1.7, color: 0xf4c776 });
      for (const p of [from, to]) {
        featuresGfx.circle(p.x, p.y, 2.4).fill({ color: 0xffd889 });
      }
    }
  }

  layer.addChild(bg, grid, zonesGfx, wallsGfx, featuresGfx);

  // 6. Site Watermarks & Key Callout Labels
  for (const site of map.siteZones) {
    const watermark = new Text({
      text: site.site,
      style: {
        fontFamily: 'Inter, system-ui, sans-serif',
        fontSize: 54,
        fontWeight: '900',
        fill: 0xfacc15,
      },
    });
    watermark.alpha = 0.22;
    watermark.anchor.set(0.5);
    watermark.position.set(site.center.x, site.center.y);
    layer.addChild(watermark);
  }

  const spawnTags: Array<{ text: string; pos: Point2D; color: number }> = [
    {
      text: map.spawnZones.attack.secondSpawn ? 'ATK SOUTH' : 'ATK SPAWN',
      pos: {
        x: Math.max(70, Math.min(930, map.attackerSpawn.x)),
        y: Math.min(972, map.attackerSpawn.y + 34),
      },
      color: 0xff7a85,
    },
    {
      text: 'DEF SPAWN',
      pos: {
        x: Math.max(70, Math.min(930, map.defenderSpawn.x)),
        y: Math.max(28, map.defenderSpawn.y - 34),
      },
      color: 0x5eead4,
    },
  ];
  for (const tag of spawnTags) {
    const label = new Text({
      text: tag.text,
      style: {
        fontFamily: 'JetBrains Mono, monospace',
        fontSize: 11,
        fontWeight: '700',
        fill: tag.color,
        letterSpacing: 1.5,
        stroke: { color: 0x05080d, width: 3 },
      },
    });
    label.anchor.set(0.5);
    label.position.set(tag.pos.x, tag.pos.y);
    layer.addChild(label);
  }

  // Callout labels inside calloutsLayer (toggleable in broadcast controls)
  if (map.calloutLabels && map.calloutLabels.length > 0) {
    for (const lbl of map.calloutLabels) {
      const enText = new Text({
        text: lbl.text,
        style: {
          fontFamily: 'JetBrains Mono, Inter, sans-serif',
          fontSize: 10.5,
          fontWeight: '800',
          fill: 0xcbd5e1,
          letterSpacing: 0.8,
          stroke: { color: 0x05080d, width: 3.5 },
        },
      });
      enText.anchor.set(0.5);
      enText.alpha = 0.84;
      enText.position.set(lbl.position.x, lbl.position.y);
      calloutsLayer.addChild(enText);

      if (lbl.textZh) {
        const zhText = new Text({
          text: lbl.textZh,
          style: {
            fontFamily: 'Inter, Microsoft YaHei, sans-serif',
            fontSize: 8.5,
            fontWeight: '600',
            fill: 0x94a3b8,
            stroke: { color: 0x05080d, width: 2.8 },
          },
        });
        zhText.anchor.set(0.5);
        zhText.alpha = 0.78;
        zhText.position.set(lbl.position.x, lbl.position.y + 11);
        calloutsLayer.addChild(zhText);
      }
    }
  } else {
    const skipPrefixes = ['atk-spawn', 'def-spawn'];
    const placed: Point2D[] = [];
    for (const node of map.navNodes) {
      if (skipPrefixes.includes(node.id)) continue;
      if (node.id.endsWith('-north') || node.id.endsWith('-south') || node.id.endsWith('-east') || node.id.endsWith('-west') || node.id.endsWith('-front') || node.id.endsWith('-entry') || node.id.endsWith('-start') || node.id.endsWith('-ne') || node.id.endsWith('-link')) {
        continue;
      }
      const tooClose = placed.some(
        (p) => Math.hypot(p.x - node.position.x, p.y - node.position.y) < 62,
      );
      if (tooClose) continue;
      placed.push(node.position);

      const calloutLabel = new Text({
        text: node.callout.toUpperCase(),
        style: {
          fontFamily: 'JetBrains Mono, Inter, sans-serif',
          fontSize: 10,
          fontWeight: '700',
          fill: 0xcbd5e1,
          stroke: { color: 0x06090e, width: 3 },
        },
      });
      calloutLabel.anchor.set(0.5);
      calloutLabel.alpha = 0.8;
      calloutLabel.position.set(node.position.x, node.position.y + 14);
      calloutsLayer.addChild(calloutLabel);
    }
  }

  // Feature labels (TP, Revolving Doors)
  for (const feat of map.mapFeatures ?? []) {
    if (feat.kind === 'teleporter' || feat.kind === 'revolving_door') {
      const fLabel = new Text({
        text: feat.kind === 'teleporter' ? feat.label : '↻ 石门',
        style: {
          fontFamily: 'JetBrains Mono, Microsoft YaHei, sans-serif',
          fontSize: 10,
          fontWeight: '700',
          fill: feat.kind === 'teleporter' ? 0xd8b4fe : 0xfde047,
          stroke: { color: 0x06090e, width: 3 },
        },
      });
      fLabel.anchor.set(0.5);
      fLabel.position.set(feat.position.x, feat.position.y - (feat.radius ?? 20) - 10);
      layer.addChild(fLabel);
    }
  }
}

function drawDebugOverlays(
  layer: Graphics,
  map: TacticalMapData,
  showNavGraph: boolean,
  showSmokeSpots: boolean,
  showTacticalSpots: boolean,
  debugPath: Point2D[],
  debugLosRay: DebugLosRay | null,
): void {
  layer.clear();

  if (showNavGraph) {
    const nodeMap = new Map(map.navNodes.map((n) => [n.id, n]));
    for (const edge of getNavEdges(map)) {
      const a = nodeMap.get(edge.from);
      const b = nodeMap.get(edge.to);
      if (!a || !b) continue;
      layer.moveTo(a.position.x, a.position.y).lineTo(b.position.x, b.position.y);
    }
    layer.stroke({ width: 1.5, color: 0x38bdf8, alpha: 0.42 });

    for (const node of map.navNodes) {
      layer
        .circle(node.position.x, node.position.y, 4.5)
        .fill({ color: 0x00e5cc, alpha: 0.85 })
        .stroke({ width: 1, color: 0x0b0f14, alpha: 1 });
    }
  }

  if (showSmokeSpots) {
    for (const spot of map.smokeSpots) {
      const color = spot.side === 'Attack' ? 0x38bdf8 : 0xa855f7;
      layer
        .circle(spot.position.x, spot.position.y, spot.radius)
        .fill({ color, alpha: 0.08 })
        .stroke({ width: 1.5, color, alpha: 0.55 });
      layer.circle(spot.position.x, spot.position.y, 3.5).fill({ color, alpha: 0.9 });
    }
  }

  if (showTacticalSpots) {
    for (const retake of map.retakeNodes) {
      layer
        .circle(retake.stagingPosition.x, retake.stagingPosition.y, 8)
        .stroke({ width: 1.8, color: 0x22d3ee, alpha: 0.85 });
      drawDashedLine(layer, retake.stagingPosition, retake.entryPosition, 5, 4);
      layer.stroke({ width: 1.6, color: 0x22d3ee, alpha: 0.75 });
      const ang = Math.atan2(
        retake.entryPosition.y - retake.stagingPosition.y,
        retake.entryPosition.x - retake.stagingPosition.x,
      );
      drawArrowHead(layer, retake.entryPosition, ang, 8, 0x22d3ee, 0.85);
    }

    for (const pp of map.postPlantSpots) {
      drawDashedLine(layer, pp.position, pp.watchPoint, 4, 6);
      layer.stroke({ width: 1.2, color: 0xf97316, alpha: 0.5 });
      layer
        .circle(pp.position.x, pp.position.y, 6)
        .fill({ color: 0xf97316, alpha: 0.8 })
        .stroke({ width: 1.2, color: 0xffffff, alpha: 0.7 });
    }
  }

  if (debugPath.length >= 2) {
    layer.moveTo(debugPath[0]!.x, debugPath[0]!.y);
    for (let i = 1; i < debugPath.length; i++) {
      layer.lineTo(debugPath[i]!.x, debugPath[i]!.y);
    }
    layer.stroke({ width: 3.5, color: 0x00e5cc, alpha: 0.92 });
    for (let i = 0; i < debugPath.length; i++) {
      const pt = debugPath[i]!;
      const isEnd = i === 0 || i === debugPath.length - 1;
      layer
        .circle(pt.x, pt.y, isEnd ? 7 : 4)
        .fill({ color: i === 0 ? 0x22c55e : i === debugPath.length - 1 ? 0xff4655 : 0xfacc15, alpha: 0.95 })
        .stroke({ width: 1.5, color: 0x0b0f14, alpha: 1 });
    }
  }

  if (debugLosRay) {
    const color =
      debugLosRay.result === 'clear'
        ? 0x22c55e
        : debugLosRay.result === 'smoke'
          ? 0xf59e0b
          : 0xef4444;
    if (debugLosRay.result === 'clear') {
      layer
        .moveTo(debugLosRay.from.x, debugLosRay.from.y)
        .lineTo(debugLosRay.to.x, debugLosRay.to.y)
        .stroke({ width: 2.8, color, alpha: 0.95 });
    } else {
      drawDashedLine(layer, debugLosRay.from, debugLosRay.to, 8, 5);
      layer.stroke({ width: 2.6, color, alpha: 0.95 });
    }
    layer
      .circle(debugLosRay.from.x, debugLosRay.from.y, 6)
      .fill({ color: 0xffffff, alpha: 0.95 })
      .stroke({ width: 2, color, alpha: 1 });
    layer
      .circle(debugLosRay.to.x, debugLosRay.to.y, 6)
      .fill({ color, alpha: 0.95 })
      .stroke({ width: 2, color: 0xffffff, alpha: 1 });
  }
}

export function TacticalMap({
  map,
  forceCanvas2D=false,
  players,
  activeUtilities = [],
  droppedWeapons = [],
  tacticalMarkers = [],
  tracers = [],
  damagePopups = [],
  ultimateCasts,
  povPlayerId = null,
  attackingSide = 'A',
  teamAColor = '#FF4655',
  teamBColor = '#00E5CC',
  spikePlanted = false,
  spikePosition = null,
  defuseProgress = 0,
  isFakeDefuse = false,
  isBuyPhase = false,
  showCallouts = true,
  showTelestrator = false,
  telestratorRoutes = [],
  showNavGraph = false,
  showSmokeSpots = false,
  showTacticalSpots = false,
  debugPath = [],
  debugLosRay = null,
  cameraDirectorEnabled,
  cameraManualPovLocked = false,
  roundPhase = 'LIVE_ROUND',
  roundNumber = 1,
  roundElapsedSec = 0,
  killFeed = [],
  simSpeed = 1,
  paused = false,
  renderSuspended = false,
  positionCuts,
  replayClockSec,
  replayRevision,
  pingModeEnabled = false,
  pingTargetLabel,
  renderMode = 'auto',
  onMapClick,
  onMapDrag,
  onPlayerClick,
  className = '',
}: TacticalMapProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const cameraBadgeRef = useRef<HTMLSpanElement | null>(null);
  const [assetStatus, setAssetStatus] = useState<'blueprint' | 'image' | 'unavailable'>('blueprint');

  const latestPropsRef = useRef({
    map,
    players,
    activeUtilities,
    droppedWeapons,
    tacticalMarkers,
    tracers,
    damagePopups,ultimateCasts,
    povPlayerId,
    attackingSide,
    teamAColor,
    teamBColor,
    spikePlanted,
    spikePosition,
    defuseProgress,
    isFakeDefuse,
    isBuyPhase,
    showCallouts,
    showTelestrator,
    telestratorRoutes,
    showNavGraph,
    showSmokeSpots,
    showTacticalSpots,
    debugPath,
    debugLosRay,
    cameraDirectorEnabled,
    cameraManualPovLocked,
    roundPhase,
    roundNumber,
    roundElapsedSec,
    killFeed,
    simSpeed,
    paused,
    renderSuspended,
    positionCuts,
    replayClockSec,
    replayRevision,
    pingModeEnabled,
    renderMode,
    onMapClick,
    onPlayerClick,
  });
  latestPropsRef.current = {
    map,
    players,
    activeUtilities,
    droppedWeapons,
    tacticalMarkers,
    tracers,
    damagePopups,ultimateCasts,
    povPlayerId,
    attackingSide,
    teamAColor,
    teamBColor,
    spikePlanted,
    spikePosition,
    defuseProgress,
    isFakeDefuse,
    isBuyPhase,
    showCallouts,
    showTelestrator,
    telestratorRoutes,
    showNavGraph,
    showSmokeSpots,
    showTacticalSpots,
    debugPath,
    debugLosRay,
    cameraDirectorEnabled,
    cameraManualPovLocked,
    roundPhase,
    roundNumber,
    roundElapsedSec,
    killFeed,
    simSpeed,
    paused,
    renderSuspended,
    positionCuts,
    replayClockSec,
    replayRevision,
    pingModeEnabled,
    renderMode,
    onMapClick,
    onPlayerClick,
  };

  const transformRef = useRef({ offsetX: 0, offsetY: 0, scale: 1 });
  const viewportRef = useRef({ width: 640, height: 640 });
  const cameraDirectorRef = useRef<CameraDirector | null>(null);
  const localPulsesRef = useRef<LocalClickPulse[]>([]);
  const blueprintRebuildRef = useRef<((m: TacticalMapData) => void) | null>(null);
  const debugOverlayRebuildRef = useRef<(() => void) | null>(null);
  const calloutVisibilityRef = useRef<((visible: boolean) => void) | null>(null);
  const refreshMap = useRef<(() => void) | null>(null);
  useEffect(() => { refreshMap.current?.(); });

  useEffect(() => {
    cameraDirectorRef.current?.reset();
    blueprintRebuildRef.current?.(map);
  }, [map, renderMode]);

  useEffect(() => {
    calloutVisibilityRef.current?.(showCallouts);
  }, [showCallouts]);

  useEffect(() => {
    debugOverlayRebuildRef.current?.();
  }, [map, showNavGraph, showSmokeSpots, showTacticalSpots, debugPath, debugLosRay]);

  const [recoverInCanvas,setRecoverInCanvas]=useState(false);
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    let cancelled = false;
    let initialized = false;
    let resizeObserver: ResizeObserver | null = null;
    let visibilityObserver: IntersectionObserver | null = null;
    let loadedBaseTexture: Texture | null = null;
    let loadedBitmap: ImageBitmap | null = null;
    let drawFrame: ((deltaMs: number) => void) | undefined;
    let paintRaf: number | null = null;
    let onScreen = false, contextHealthy = true;
    const handheld = isHandheldTactics() || /MicroMessenger/i.test(navigator.userAgent);
    let mapAssetRequestId = 0;
    let assetAbort: AbortController | undefined;
    let manifestAbort: AbortController | undefined;
    let app = new Application();
    let canvasOnly = forceCanvas2D || recoverInCanvas || handheld;
    let backend = 'pending';
    const fallbackListeners: Array<()=>void> = [];
    const canPaint = () => !!drawFrame && !cancelled && contextHealthy && onScreen &&
      !document.hidden && !latestPropsRef.current.renderSuspended;
    const animate = () => {
      const state = latestPropsRef.current;
      if (!state.paused) return true;
      const now = Date.now();
      return localPulsesRef.current.some(event => now < event.createdAtMs + 1400) ||
        [...state.tracers, ...state.damagePopups].some(event =>
          event.createdAtRoundSec === undefined && now < event.createdAtMs + (event.durationMs ?? 1100));
    };
    function renderFailure() {
      if(cancelled)return;
      cancelPaint();
      app.ticker?.stop();
      if(!canvasOnly){setRecoverInCanvas(true);return;}
      onScreen=false;
      if(host)host.textContent='';
      setAssetStatus('unavailable');
    }
    function cancelPaint() {
      if (paintRaf !== null) cancelAnimationFrame(paintRaf);
      paintRaf = null;
    }
    function refresh() {
      if (!initialized) return;
      if (!canPaint()) { cancelPaint(); app.ticker.stop(); return; }
      if (animate()) { cancelPaint(); app.ticker.start(); return; }
      app.ticker.stop();
      if (paintRaf !== null) return;
      paintRaf = requestAnimationFrame(() => {
        paintRaf = null;
        try { if (canPaint()) { drawFrame?.(0); app.render(); } }
        catch { renderFailure(); }
      });
    }
    function clearBase() {
      baseImageLayer.removeChildren().forEach(child => child.destroy());
      loadedBaseTexture?.destroy(true);
      loadedBitmap?.close();
      loadedBaseTexture = null;
      loadedBitmap = null;
    }

    const worldContainer = new Container();
    const baseImageLayer = new Container();
    const blueprintLayer = new Container();
    const calloutsLayer = new Container();
    const barrierLayer = new Graphics();
    const debugLayer = new Graphics();
    const telestratorLayer = new Graphics();
    const intentLayer = new Container();
    const captions: Text[] = [];
    let used = 0;
    function caption(label:string, pos:Point2D, color:number) {
      let text = captions[used++];
      if (!text) {
        text = new Text({text:label,style:{fontSize:17,fontWeight:'bold',fontFamily:'Microsoft YaHei, sans-serif',
          stroke:{color:0x060f1c,width:4}}});
        text.anchor.set(.5);
        captions.push(text);
        intentLayer.addChild(text);
      }
      text.visible = true;
      text.text = label;
      text.style.fill = color;
      const x = Math.min(map.coordinateSpace-text.width/2-6,Math.max(text.width/2+6,pos.x));
      let y = pos.y < 62 ? pos.y+45 : pos.y-44;
      // Offset crowded utility cues without moving their actual waypoints.
      const dy = y < map.coordinateSpace / 2 ? 30 : -30;
      for (let i = 0; i < used - 1; i++) {
        const previous = captions[i]!;
        if (Math.abs(previous.y-y)<29 && Math.abs(previous.x-x)<(previous.width+text.width)/2+12) {
          y += dy;
          i = -1;
        }
      }
      text.position.set(x,y);
      telestratorLayer.roundRect(x-text.width/2-6,y-13,text.width+12,26,12).fill({color:0x04121c,alpha:.9})
        .stroke({width:1.2,color,alpha:.8});
    }
    const utilityLayer = new Graphics();
    const utilityLabelsLayer = new Container();
    const combatLayer = new Graphics();
    const playersLayer = new Container();
    const markersLayer = new Graphics();
    const popupLayer = new Container();

    const playerNodes = new Map<string, PlayerDisplayNode>();
    const utilityLabelNodes = new Map<string, Text>();
    const popupNodes = new Map<string, Text>();

    const cameraDirector = new CameraDirector();
    cameraDirectorRef.current = cameraDirector;

    const fitWorldToScreen = (width: number, height: number) => {
      viewportRef.current = { width, height };
      if (latestPropsRef.current.cameraDirectorEnabled !== undefined) {
        return;
      }
      const size = Math.max(100, Math.min(width, height));
      const pad = 12;
      const scale = Math.max(0.1, (size - pad * 2) / 1000);
      const offsetX = (width - 1000 * scale) / 2;
      const offsetY = (height - 1000 * scale) / 2;
      worldContainer.scale.set(scale);
      worldContainer.position.set(offsetX, offsetY);
      transformRef.current = { offsetX, offsetY, scale };
    };

    let availableMapAssetsPromise: Promise<Record<string, string>> | null = null;
    const getAvailableMapAssets = () => {
      if (!availableMapAssetsPromise) {
        manifestAbort = new AbortController();
        const timeout=window.setTimeout(()=>manifestAbort?.abort(),3500);
        availableMapAssetsPromise = fetch(`${import.meta.env.BASE_URL}assets/maps/manifest.json`, {signal:manifestAbort.signal})
          .then((r) => (r.ok ? (r.json() as Promise<Record<string, string>>) : {}))
          .catch(() => ({})).finally(()=>window.clearTimeout(timeout));
      }
      return availableMapAssetsPromise;
    };

    const loadMapBaseAndBlueprint = async (targetMap: TacticalMapData) => {
      const reqId = ++mapAssetRequestId;
      let hasImage = false;
      const requestedMode = latestPropsRef.current.renderMode;
      assetAbort?.abort();
      const abort = new AbortController();
      assetAbort=abort;

      clearBase();
      // Draw the authored vectors immediately. A pending image decoder or slow
      // WebView cache must not withhold geometry from the first painted frame.
      drawStaticBlueprint(blueprintLayer, calloutsLayer, targetMap, false);
      calloutsLayer.visible = latestPropsRef.current.showCallouts;
      setAssetStatus('blueprint');
      refresh();

      if (requestedMode !== 'blueprint') {
        try {
          const manifest = await getAvailableMapAssets();
          if(cancelled || abort.signal.aborted || reqId!==mapAssetRequestId)return;
          const rawUrl = manifest[targetMap.id];
          const customUrl = rawUrl && rawUrl.startsWith('/') ? `${import.meta.env.BASE_URL}${rawUrl.slice(1)}` : rawUrl;
          if (customUrl) {
            const res = await fetch(customUrl,{signal:abort.signal});
            const contentType = res.headers.get('content-type') ?? '';
            if (res.ok && contentType.startsWith('image/')) {
              const blob = await res.blob();
              if (typeof createImageBitmap !== 'function') return;
              const bitmap = await createImageBitmap(blob);
              if (cancelled || abort.signal.aborted || reqId !== mapAssetRequestId) {
                bitmap.close();
                return;
              }
              loadedBitmap = bitmap;
              loadedBaseTexture = Texture.from(bitmap);
              const sprite = new Sprite(loadedBaseTexture);
              sprite.width = 1000;
              sprite.height = 1000;
              sprite.alpha = 0.96;
              baseImageLayer.addChild(sprite);
              hasImage = true;
            }
          }
        } catch {
          hasImage = false;
        }
      }

      if (cancelled || abort.signal.aborted || reqId !== mapAssetRequestId) return;
      setAssetStatus(hasImage ? 'image' : 'blueprint');
      drawStaticBlueprint(blueprintLayer, calloutsLayer, targetMap, hasImage);
      calloutsLayer.visible = latestPropsRef.current.showCallouts;
      refresh();
    };

    const rebuildDebugOverlay = () => {
      const state = latestPropsRef.current;
      drawDebugOverlays(
        debugLayer,
        state.map,
        state.showNavGraph,
        state.showSmokeSpots,
        state.showTacticalSpots,
        state.debugPath,
        state.debugLosRay,
      );
      refresh();
    };

    const handleContextLost = (event: Event) => {
      event.preventDefault();
      contextHealthy = false;
      refresh();
      if (!canvasOnly && !cancelled) setRecoverInCanvas(true);
    };
    const handleContextRestored = () => {
      if (cancelled || !initialized) return;
      contextHealthy = true;
      void loadMapBaseAndBlueprint(latestPropsRef.current.map).then(() => {
        if (!cancelled) {
          rebuildDebugOverlay();
        }
      });
    };

    const initApp = async () => {
      const initialW=host.clientWidth||320, initialH=host.clientHeight||initialW;
      const initial=tacticalCanvasSize(initialW,initialH,window.devicePixelRatio,handheld)
        ?? {width:320,height:320,dpr:1};

      // Handheld/WeChat never tries GL for this 2D view. On desktop an
      // unsuccessful GL Application and its canvas are never retried as 2D.
      const commonInitOptions = {
        width: initial.width,
        height: initial.height,
        backgroundColor: 0x080c12,
        backgroundAlpha: 1,
        antialias: !handheld,
        preserveDrawingBuffer: true,
        webgl: { preserveDrawingBuffer: true },
        resolution:initial.dpr,
        autoStart: false,
        autoDensity: true,
      };

      // Pixi 8 also probes shader precision on the first Canvas batch. It caches
      // mediump before probing; a WebView may throw instead of returning null.
      try { getMaxFragmentPrecision(); } catch { /* no GL precision needed */ }
      let surface=document.createElement('canvas');
      try {
        await app.init({...commonInitOptions,canvas:surface,preference:[canvasOnly?'canvas':'webgl']});
      } catch(err) {
        if (cancelled) {
          try {if(app.renderer)app.destroy({removeView:true},{children:true,texture:true});} catch { /* already disposed */ }
          return;
        }
        if (canvasOnly) throw err;
        if(app.renderer)app.destroy({removeView:true},{children:true});
        surface.remove();
        app=new Application();
        surface=document.createElement('canvas');
        canvasOnly=true;
        await app.init({...commonInitOptions,canvas:surface,preference:['canvas']});
      }
      backend=canvasOnly?'canvas2d':'webgl';

      if (cancelled) {
        app.destroy({ removeView: true }, { children: true, texture: true });
        return;
      }

      initialized = true;
      app.ticker.maxFPS = handheld ? 45 : 60;
      app.canvas.style.width = '100%';
      app.canvas.style.height = '100%';
      app.canvas.style.display = 'block';
      app.canvas.addEventListener('webglcontextlost', handleContextLost, false);
      app.canvas.addEventListener('webglcontextrestored', handleContextRestored, false);
      (app.canvas as HTMLCanvasElement).dataset.mapBackend=backend;
      host.textContent='';
      host.append(app.canvas);
      host.dataset.mapBackend=backend;

      worldContainer.addChild(
        baseImageLayer,
        blueprintLayer,
        calloutsLayer,
        barrierLayer,
        debugLayer,
        telestratorLayer,
        intentLayer,
        utilityLayer,
        utilityLabelsLayer,
        combatLayer,
        playersLayer,
        markersLayer,
        popupLayer,
      );
      app.stage.addChild(worldContainer);

      blueprintRebuildRef.current = (m) => {
        void loadMapBaseAndBlueprint(m);
      };
      debugOverlayRebuildRef.current = rebuildDebugOverlay;
      calloutVisibilityRef.current = (visible: boolean) => {
        calloutsLayer.visible = visible;
        refresh();
      };

      fitWorldToScreen(initial.width,initial.height);
      void loadMapBaseAndBlueprint(latestPropsRef.current.map);
      rebuildDebugOverlay();

      let lastWidth=initial.width,lastHeight=initial.height,lastDpr=initial.dpr;
      let nativeDpr=window.devicePixelRatio;
      const size=(w:number,h:number)=>{
        if(cancelled)return;
        nativeDpr=window.devicePixelRatio;
        const measured=tacticalCanvasSize(w,h,nativeDpr,handheld);
        if(!measured)return;
        if(measured.width===lastWidth&&measured.height===lastHeight&&measured.dpr===lastDpr)return;
        app.renderer.resize(measured.width,measured.height,measured.dpr);
        lastWidth=measured.width;lastHeight=measured.height;lastDpr=measured.dpr;
        app.canvas.style.width='100%';app.canvas.style.height='100%';
        fitWorldToScreen(measured.width,measured.height);
        refresh();
      };
      if(typeof ResizeObserver==='function'){
        resizeObserver = new ResizeObserver(([entry]) => {
          if(entry)size(entry.contentRect.width,entry.contentRect.height);
        });
        resizeObserver.observe(host);
      }
      const resize=()=>size(host.clientWidth,host.clientHeight);
      window.addEventListener('resize',resize,{passive:true});
      fallbackListeners.push(()=>window.removeEventListener('resize',resize));
      resize();

      let visualClockSec = 0;
      let lastBadgeText = '';
      let lastScene: typeof latestPropsRef.current | undefined;
      let blendStartMs = 0;
      let blendDurationMs = 0;
      const fromPoses = new Map<string, LivePlayerState>();
      const setDrawProbe = (key: string, value: string) => {
        if (host.dataset[key] !== value) host.dataset[key] = value;
      };

      drawFrame = deltaMs => {
        if(nativeDpr!==window.devicePixelRatio)resize();
        const dtSec = Math.min(0.05, deltaMs / 1000);
        const nowMs = Date.now();
        const renderMs = performance.now();
        const state = latestPropsRef.current;
        if (!state.paused) visualClockSec += dtSec;
        const elapsedSec = state.replayClockSec ?? visualClockSec;

        if (state !== lastScene) {
          const prev = lastScene;
          if (prev && state.replayRevision !== prev.replayRevision) {
            // 拖动至任意时刻重新建立画面，不从旧视角飞过去。
            cameraDirector.reset();
            localPulsesRef.current = [];
          }
          lastScene = state;
          fromPoses.clear();
          const span = state.roundElapsedSec - (prev?.roundElapsedSec ?? 0);
          if (prev && !state.paused && state.replayClockSec === undefined && !state.isBuyPhase &&
              !prev.isBuyPhase && state.map === prev.map && state.roundNumber === prev.roundNumber &&
              (state.roundPhase === prev.roundPhase ||
                (prev.roundPhase === 'LIVE_ROUND' && state.roundPhase === 'POST_PLANT'))) {
            for (const p of state.players) {
              const source = prev.players.find(other => other.playerId === p.playerId);
              if (source && canBlendPose(source, p, span, state.map,
                prev.positionCuts?.[p.playerId], state.positionCuts?.[p.playerId])) fromPoses.set(p.playerId, source);
            }
          }
          blendStartMs = renderMs;
          blendDurationMs = Math.min(42, span * 1000 / state.simSpeed);
        }

        const blend = blendDurationMs > 0 ? Math.min(1, (renderMs - blendStartMs + dtSec * 500) / blendDurationMs) : 1;
        const drawnPlayers = fromPoses.size && blend < 1
          ? state.players.map(p => {
              const source = fromPoses.get(p.playerId);
              return source ? { ...p, ...blendPose(source, p, blend) } : p;
            })
          : state.players;

        // 0. Camera Director Smooth Viewport Transform & Clamping
        if (state.cameraDirectorEnabled !== undefined) {
          const vp = viewportRef.current;
          const camFrame = cameraDirector.update({
            enabled: state.cameraDirectorEnabled,
            phase: state.isBuyPhase ? 'BUY_PHASE' : state.roundPhase,
            simSpeed: state.simSpeed === 0.25 ? 0.5 : state.simSpeed,
            paused: state.paused,
            roundNumber: state.roundNumber,
            roundElapsedSec: state.roundElapsedSec,
            attackingSide: state.attackingSide,
            players: drawnPlayers,
            spikePlanted: state.spikePlanted,
            spikePosition: state.spikePosition,
            activeUtilities: state.activeUtilities,
            tracers: state.tracers,
            damagePopups: state.damagePopups,
            killFeed: state.killFeed,
            manualPovLocked: state.cameraManualPovLocked,
            povPlayerId: state.povPlayerId,
            viewportWidth: vp.width,
            viewportHeight: vp.height,
            dtSec,
          });
          worldContainer.scale.set(camFrame.effectiveScale);
          worldContainer.position.set(camFrame.offsetX, camFrame.offsetY);
          transformRef.current = {
            offsetX: camFrame.offsetX,
            offsetY: camFrame.offsetY,
            scale: camFrame.effectiveScale,
          };

          host.dataset.cameraZoom = camFrame.zoom.toFixed(3);
          host.dataset.cameraCenterX = camFrame.centerX.toFixed(1);
          host.dataset.cameraCenterY = camFrame.centerY.toFixed(1);
          host.dataset.cameraMode = camFrame.mode;
          host.dataset.cameraOffsetX = camFrame.offsetX.toFixed(1);
          host.dataset.cameraOffsetY = camFrame.offsetY.toFixed(1);
          host.dataset.cameraScale = camFrame.effectiveScale.toFixed(4);
          host.dataset.cameraVisMinX = camFrame.visibleMinX.toFixed(1);
          host.dataset.cameraVisMaxX = camFrame.visibleMaxX.toFixed(1);
          host.dataset.cameraVisMinY = camFrame.visibleMinY.toFixed(1);
          host.dataset.cameraVisMaxY = camFrame.visibleMaxY.toFixed(1);

          if (cameraBadgeRef.current) {
            const nextText =
              camFrame.mode === 'DISABLED'
                ? 'CAM 1.0x OFF'
                : camFrame.mode === 'POV_LOCK'
                  ? `POV LOCK · ${camFrame.zoom.toFixed(2)}x`
                  : camFrame.zoom > 1.03
                    ? `CAM ${camFrame.zoom.toFixed(2)}x`
                    : 'CAM 1.0x';
            if (nextText !== lastBadgeText) {
              lastBadgeText = nextText;
              cameraBadgeRef.current.textContent = nextText;
            }
          }
        }

        // 0.5 Glowing Cyan Buy Phase Barriers
        barrierLayer.clear();
        if (state.isBuyPhase && state.map.buyBarriers) {
          const pulse = 0.72 + 0.28 * Math.sin(elapsedSec * 5.8);
          const allBarriers = [
            ...state.map.buyBarriers.attack,
            ...state.map.buyBarriers.defense,
          ];
          for (const seg of allBarriers) {
            // Outer cyan aura
            barrierLayer
              .moveTo(seg.from.x, seg.from.y)
              .lineTo(seg.to.x, seg.to.y)
              .stroke({ width: 11, color: 0x00e5cc, alpha: 0.2 * pulse });
            // Mid glowing cyan beam
            barrierLayer
              .moveTo(seg.from.x, seg.from.y)
              .lineTo(seg.to.x, seg.to.y)
              .stroke({ width: 5, color: 0x22d3ee, alpha: 0.62 * pulse });
            // Crisp bright energy core
            barrierLayer
              .moveTo(seg.from.x, seg.from.y)
              .lineTo(seg.to.x, seg.to.y)
              .stroke({ width: 2.1, color: 0xcffafe, alpha: 0.96 });
            // Anchor pylons
            barrierLayer
              .circle(seg.from.x, seg.from.y, 4)
              .fill({ color: 0x67e8f9, alpha: 0.95 })
              .stroke({ width: 1.2, color: 0x083344, alpha: 1 });
            barrierLayer
              .circle(seg.to.x, seg.to.y, 4)
              .fill({ color: 0x67e8f9, alpha: 0.95 })
              .stroke({ width: 1.2, color: 0x083344, alpha: 1 });
          }
        }

        // 1. Telestrator Layer (animated marching tactical lines + smoke arcs)
        telestratorLayer.clear();
        for (const label of captions) label.visible = false;
        used = 0;
        let a=0, b=0;
        for (const p of state.players) if (p.alive) p.teamSide==='A'?a++:b++;
        const clutch=Math.min(a,b)===1;
        telestratorLayer.alpha=clutch?.23:.8;
        if (state.showTelestrator) {
          const dashOffset = elapsedSec * 28;
          for (const route of state.telestratorRoutes) {
            if (route.points.length < 2) continue;
            const color = hexToPixi(
              route.color,
              route.kind === 'smoke_arc'
                ? 0x38bdf8
                : route.kind === 'retake'
                  ? 0x00e5cc
                  : 0xfacc15,
            );

            if (route.kind === 'decoy' || route.kind === 'rally') {
              const pin = route.kind === 'rally' ? route.points[0]! : route.points.at(-1)!;
              telestratorLayer.circle(pin.x,pin.y,27+8*Math.sin(elapsedSec*5))
                .fill({color,alpha:.11}).stroke({width:3,color,alpha:.9});
              caption(route.label ?? '',pin,color);
              if (route.kind === 'rally' && route.label !== '同步拉出') continue;
            }
            if (route.kind === 'beats') {
              route.points.forEach((p,i) => caption(['①烟','②闪','③突'][i]!,p,color));
            }
            if (route.kind === 'smoke_arc' && route.points.length >= 2) {
              const p0 = route.points[0]!;
              const p1 = route.points[route.points.length - 1]!;
              const mid = {
                x: (p0.x + p1.x) / 2,
                y: (p0.y + p1.y) / 2 - 48,
              };
              const segments = 14;
              for (let i = 0; i < segments; i += 2) {
                const t1 = i / segments;
                const t2 = Math.min(1, (i + 1.2) / segments);
                const q1 = {
                  x: (1 - t1) * (1 - t1) * p0.x + 2 * (1 - t1) * t1 * mid.x + t1 * t1 * p1.x,
                  y: (1 - t1) * (1 - t1) * p0.y + 2 * (1 - t1) * t1 * mid.y + t1 * t1 * p1.y,
                };
                const q2 = {
                  x: (1 - t2) * (1 - t2) * p0.x + 2 * (1 - t2) * t2 * mid.x + t2 * t2 * p1.x,
                  y: (1 - t2) * (1 - t2) * p0.y + 2 * (1 - t2) * t2 * mid.y + t2 * t2 * p1.y,
                };
                telestratorLayer.moveTo(q1.x, q1.y).lineTo(q2.x, q2.y);
              }
              telestratorLayer.stroke({ width: 2.2, color, alpha: 0.85 });
              telestratorLayer
                .circle(p1.x, p1.y, 12)
                .stroke({ width: 1.8, color, alpha: 0.85 });
            } else {
              for (let i = 1; i < route.points.length; i++) {
                if (route.kind==='push' || route.kind==='beats' || route.kind==='rally') {
                  const a=route.points[i-1]!, b=route.points[i]!;
                  telestratorLayer.moveTo(a.x,a.y).lineTo(b.x,b.y);
                  continue;
                }
                drawDashedLine(
                  telestratorLayer,
                  route.points[i - 1]!,
                  route.points[i]!,
                  11,
                  7,
                  dashOffset,
                );
              }
              telestratorLayer.stroke({ width: 2.8, color, alpha: 0.88 });
              const last = route.points[route.points.length - 1]!;
              const prev = route.points[route.points.length - 2]!;
              const ang = Math.atan2(last.y - prev.y, last.x - prev.x);
              drawArrowHead(telestratorLayer, last, ang, 11, color, 0.95);
              for (const pt of route.points.slice(0, -1)) {
                telestratorLayer
                  .circle(pt.x, pt.y, 4)
                  .fill({ color, alpha: 0.9 });
              }
            }
          }
        }

        // 2. Utility Layer (Smokes w/ Duration Ring, Flash Starburst, Recon Wave, KJ Lockdown, Sova Fury)
        utilityLayer.clear();
        const activeLabelIds = new Set<string>();
        const primedBlasts = new Set<string>();
        const smokeLabels: string[] = [];

        for (const util of state.activeUtilities) {
          if (util.remainingSec <= 0) continue;
          const ratio = durationRatio(util);
          const progress = 1 - ratio;
          const pos = util.position;

          if (util.utilityType === 'smoke'||util.utilityType==='last-known') {
            if(util.utilityType==='smoke')drawSmoke(utilityLayer, util, elapsedSec, clutch);
            else utilityLayer.circle(pos.x,pos.y,util.radius).stroke({width:2,color:0xfacc15,alpha:0.8});
            const timeLabel = util.utilityType==='last-known'?'最后已知': `${(Math.ceil(util.remainingSec * 10) / 10).toFixed(1)}s`;
            if(util.utilityType==='smoke')smokeLabels.push(timeLabel);

            activeLabelIds.add(util.id);
            let label = utilityLabelNodes.get(util.id);
            if (!label) {
              label = new Text({
                text: timeLabel,
                style: {
                  fontFamily: 'JetBrains Mono, monospace',
                  fontSize: 15,
                  fontWeight: '800',
                  fill: 0xdcf6ff,
                  stroke: { color: 0x06090e, width: 3.5 },
                },
              });
              label.anchor.set(0.5);
              utilityLabelNodes.set(util.id, label);
              utilityLabelsLayer.addChild(label);
            }
            label.text = timeLabel;
            label.position.set(pos.x, pos.y);
          } else if (util.utilityType === 'flash') {
            drawFlash(utilityLayer, pos, util.radius, ratio);
          } else if (util.utilityType === 'recon') {
            const color = util.agentId === 'fade' ? 0xa78bfa : 0x38bdf8;
            const wave1 = ((progress * 2.2) % 1) * util.radius;
            const wave2 = (((progress * 2.2) + 0.5) % 1) * util.radius;
            const a1 = Math.max(0.1, 1 - wave1 / util.radius) * 0.85;
            const a2 = Math.max(0.1, 1 - wave2 / util.radius) * 0.85;

            utilityLayer
              .circle(pos.x, pos.y, util.radius)
              .fill({ color, alpha: 0.06 })
              .stroke({ width: 1.2, color, alpha: 0.35 });
            utilityLayer
              .circle(pos.x, pos.y, wave1)
              .stroke({ width: 2.4, color, alpha: a1 });
            utilityLayer
              .circle(pos.x, pos.y, wave2)
              .stroke({ width: 2, color, alpha: a2 });

            const sweep = elapsedSec * 4.5;
            utilityLayer
              .moveTo(pos.x, pos.y)
              .lineTo(pos.x + Math.cos(sweep) * util.radius, pos.y + Math.sin(sweep) * util.radius)
              .stroke({ width: 1.8, color, alpha: 0.65 });
            utilityLayer.circle(pos.x, pos.y, 5).fill({ color: 0xffffff, alpha: 0.95 });
          } else if (util.utilityType === 'lockdown') {
            const pulse = 0.5 + 0.5 * Math.sin(elapsedSec * 5);
            const r = util.radius;
            utilityLayer
              .circle(pos.x, pos.y, r)
              .fill({ color: 0xfacc15, alpha: 0.09 + 0.04 * pulse })
              .stroke({ width: 2.6, color: 0xfacc15, alpha: 0.85 });

            // Expanding internal lockdown wave
            const innerWave = ((elapsedSec * 0.65) % 1) * r;
            utilityLayer
              .circle(pos.x, pos.y, innerWave)
              .stroke({ width: 2, color: 0xfde047, alpha: (1 - innerWave / r) * 0.65 });

            // Rotating outer warning ticks
            for (let t = 0; t < 12; t++) {
              const ang = (t / 12) * Math.PI * 2 + elapsedSec * 0.6;
              utilityLayer
                .moveTo(pos.x + Math.cos(ang) * (r - 8), pos.y + Math.sin(ang) * (r - 8))
                .lineTo(pos.x + Math.cos(ang) * (r + 5), pos.y + Math.sin(ang) * (r + 5));
            }
            utilityLayer.stroke({ width: 2.2, color: 0xfacc15, alpha: 0.9 });

            // Central device + countdown arc
            utilityLayer
              .circle(pos.x, pos.y, 16)
              .fill({ color: 0x0f172a, alpha: 0.9 })
              .stroke({ width: 2, color: 0xfacc15, alpha: 1 });
            const startAng = -Math.PI / 2;
            const endAng = startAng + Math.PI * 2 * ratio;
            utilityLayer
              .moveTo(pos.x + Math.cos(startAng) * 20, pos.y + Math.sin(startAng) * 20)
              .arc(pos.x, pos.y, 20, startAng, endAng)
              .stroke({ width: 3.2, color: 0xfef08a, alpha: 0.95 });

            activeLabelIds.add(util.id);
            let label = utilityLabelNodes.get(util.id);
            if (!label) {
              label = new Text({
                text: `KJ ULT ${util.remainingSec.toFixed(1)}s`,
                style: {
                  fontFamily: 'JetBrains Mono, monospace',
                  fontSize: 10,
                  fontWeight: '800',
                  fill: 0xfef08a,
                  stroke: { color: 0x06090e, width: 3 },
                },
              });
              label.anchor.set(0.5);
              utilityLabelNodes.set(util.id, label);
              utilityLabelsLayer.addChild(label);
            }
            label.text = `LOCKDOWN ${util.remainingSec.toFixed(1)}s`;
            label.position.set(pos.x, pos.y - 28);
          } else if (
            util.utilityType === 'hunters_fury' ||
            util.utilityType === 'beam' ||
            util.utilityType === 'projectile'
          ) {
            const angle = util.angleRad ?? -Math.PI / 2;
            const end = util.endPosition ?? {
              x: pos.x + Math.cos(angle) * 900,
              y: pos.y + Math.sin(angle) * 900,
            };
            const fadeAlpha = Math.max(0.15, ratio);
            const widthPulse = 1 + 0.25 * Math.sin(elapsedSec * 28);

            // Outer energy corridor
            utilityLayer
              .moveTo(pos.x, pos.y)
              .lineTo(end.x, end.y)
              .stroke({ width: 30 * widthPulse, color: 0x0284c7, alpha: 0.28 * fadeAlpha });
            utilityLayer
              .moveTo(pos.x, pos.y)
              .lineTo(end.x, end.y)
              .stroke({ width: 14 * widthPulse, color: 0x38bdf8, alpha: 0.65 * fadeAlpha });
            utilityLayer
              .moveTo(pos.x, pos.y)
              .lineTo(end.x, end.y)
              .stroke({ width: 4.5, color: 0xe0f2fe, alpha: 0.96 * fadeAlpha });
            utilityLayer
              .circle(pos.x, pos.y, 14)
              .fill({ color: 0x38bdf8, alpha: 0.75 * fadeAlpha });
          } else if (util.utilityType === 'molly' || util.utilityType === 'blast-warning' ||
                     util.utilityType === 'blast') {
            drawHazard(utilityLayer, util, elapsedSec);
            if (util.utilityType === 'blast-warning' && (!util.abilityId || util.abilityId === 'raze-showstopper')) {
              primedBlasts.add(util.ownerPlayerId);
            }
          } else if (util.utilityType === 'wall' && util.endPosition) {
            utilityLayer
              .moveTo(pos.x, pos.y)
              .lineTo(util.endPosition.x, util.endPosition.y)
              .stroke({ width: 7, color: 0x10b981, alpha: 0.75 });
          } else if (util.utilityType === 'suppress') {
            const waveR = Math.max(18, util.radius * (0.25 + progress * 0.75));
            utilityLayer
              .circle(pos.x, pos.y, util.radius)
              .fill({ color: 0x6366f1, alpha: 0.08 * ratio })
              .stroke({ width: 1.5, color: 0x818cf8, alpha: 0.45 * ratio });
            utilityLayer
              .circle(pos.x, pos.y, waveR)
              .stroke({ width: 3, color: 0xa5b4fc, alpha: 0.85 * ratio });
            utilityLayer
              .circle(pos.x, pos.y, 6)
              .fill({ color: 0x818cf8, alpha: 0.9 * ratio });
          } else if (util.utilityType === 'slow' || util.utilityType === 'heal') {
            const heal = util.utilityType === 'heal';
            const color = heal ? 0x6df4b1 : 0x7adbea;
            utilityLayer.circle(pos.x, pos.y, util.radius)
              .fill({ color, alpha: 0.12 * ratio }).stroke({ color, width: 1.4, alpha: 0.8 * ratio })
              .circle(pos.x, pos.y, util.radius * ((progress * 3) % 1))
              .stroke({ color, width: 1.2, alpha: 0.55 * ratio });
            if (heal) utilityLayer.moveTo(pos.x - 6, pos.y).lineTo(pos.x + 6, pos.y)
              .moveTo(pos.x, pos.y - 6).lineTo(pos.x, pos.y + 6).stroke({ color, width: 3, alpha: ratio });
          } else if (util.utilityType === 'trap') {
            utilityLayer
              .poly([
                { x: pos.x, y: pos.y - 7 },
                { x: pos.x + 7, y: pos.y },
                { x: pos.x, y: pos.y + 7 },
                { x: pos.x - 7, y: pos.y },
              ])
              .fill({ color: 0xeab308, alpha: 0.35 })
              .stroke({ width: 1.5, color: 0xfacc15, alpha: 0.85 });
          } else {
            utilityLayer
              .circle(pos.x, pos.y, util.radius)
              .fill({ color: 0x38bdf8, alpha: 0.16 })
              .stroke({ width: 1.5, color: 0x38bdf8, alpha: 0.65 });
          }
        }

        // 2.5 Dropped High-Value Weapons
        for (const drop of state.droppedWeapons) {
          const dp = drop.position;
          utilityLayer
            .roundRect(dp.x - 10, dp.y - 5, 20, 10, 3)
            .fill({ color: 0x0f172a, alpha: 0.9 })
            .stroke({ width: 1.4, color: 0xf59e0b, alpha: 0.9 });
          activeLabelIds.add(drop.id);
          let lbl = utilityLabelNodes.get(drop.id);
          if (!lbl) {
            lbl = new Text({
              text: getWeaponDisplayShort(drop.weaponId),
              style: {
                fontFamily: 'JetBrains Mono, monospace',
                fontSize: 7.5,
                fontWeight: '800',
                fill: 0xfcd34d,
              },
            });
            lbl.anchor.set(0.5);
            utilityLabelNodes.set(drop.id, lbl);
            utilityLabelsLayer.addChild(lbl);
          }
          lbl.text = getWeaponDisplayShort(drop.weaponId);
          lbl.position.set(dp.x, dp.y);
        }

        // Cleanup expired utility & dropped weapon labels
        for (const [id, lbl] of utilityLabelNodes.entries()) {
          if (!activeLabelIds.has(id)) {
            lbl.destroy();
            utilityLabelNodes.delete(id);
          }
        }

        let ultPulses=0;
        for(const e of state.ultimateCasts ?? []){
          const age=2.8-e?.remainingSec;
          if(!Number.isFinite(age)||age < -.001||age >= .78||
            !Number.isFinite(e?.position?.x)||!Number.isFinite(e?.position?.y))continue;
          ultPulses++;
          const k=Math.max(0,age/.78), {x,y}=e.position;
          utilityLayer.circle(x,y,17+47*k).stroke({width:2.5,color:e.side===state.attackingSide?0xfacc65:0x65e4d3,alpha:(1-k)*.9});
        }
        setDrawProbe('ultimatePulses',String(ultPulses));
        // 3. Spike Planted Pulse & Defuse Ring
        if (state.spikePlanted && state.spikePosition) {
          const sp = state.spikePosition;
          const ring = ((elapsedSec * 1.4) % 1) * 44;
          utilityLayer
            .circle(sp.x, sp.y, ring)
            .stroke({ width: 2.2, color: 0xff4655, alpha: (1 - ring / 44) * 0.9 });
          utilityLayer
            .poly([
              { x: sp.x, y: sp.y - 10 },
              { x: sp.x + 9, y: sp.y + 8 },
              { x: sp.x - 9, y: sp.y + 8 },
            ])
            .fill({ color: 0xff4655, alpha: 0.95 })
            .stroke({ width: 1.5, color: 0xfef08a, alpha: 1 });

          if (state.defuseProgress > 0.01) {
            const startAng = -Math.PI / 2;
            const endAng = startAng + Math.PI * 2 * Math.min(1, state.defuseProgress);
            utilityLayer
              .moveTo(sp.x + Math.cos(startAng) * 20, sp.y + Math.sin(startAng) * 20)
              .arc(sp.x, sp.y, 20, startAng, endAng)
              .stroke({
                width: 3.5,
                color: state.isFakeDefuse ? 0xfacc15 : 0x00e5cc,
                alpha: 0.95,
              });
          }
        }

        // 4. 由真实射击事件生成曳光和命中特效；回放每次拖动都可重建。
        combatLayer.clear();
        const marks:string[]=[];
        for (const [index,e] of state.killFeed.entries()) {
          const from=e.killPosition, to=e.victimPosition;
          const age=(state.roundElapsedSec-e.timestampSec)/Math.max(1,state.simSpeed);
          if (e.roundNumber!==state.roundNumber || age<-.06 || age>1.25 || !to) continue;
          const alpha=Math.max(.1,1-Math.max(0,age)*.75);
          if (from && (e.isFirstBlood || e.isRefrag)) {
            const color=e.isFirstBlood?0xffce69:0x78dcff;
            combatLayer.moveTo(from.x,from.y).lineTo(to.x,to.y).stroke({width:3.4,color,alpha});
            drawArrowHead(combatLayer,to,Math.atan2(to.y-from.y,to.x-from.x),17,color,alpha);
            marks.push(e.isFirstBlood?'first':'trade');
            const prior=e.isRefrag && state.killFeed.slice(index+1).find(k=>k.roundNumber===e.roundNumber &&
              k.killerId===e.victimId && k.victimSide===e.killerSide)?.victimPosition;
            if (prior) combatLayer.moveTo(prior.x,prior.y).lineTo(from.x,from.y).stroke({width:2,color,alpha:alpha*.65});
          }
          if(e.headshot && age<.68) {
            marks.push('head');
            combatLayer.circle(to.x,to.y,17+Math.max(0,age)*55).stroke({width:3.5,color:0xffd37a,alpha});
          }
        }
        setDrawProbe('directorMarks',marks.join(','));
        setDrawProbe('clutchFocus',String(clutch));
        let visibleTracers = 0;
        let visibleHeadshots = 0;
        for (const tracer of state.tracers) {
          if (clutch && !tracer.hit && visibleTracers>=2) continue;
          if (!drawTracer(combatLayer, tracer, effectAgeMs(tracer, state.replayClockSec ?? state.roundElapsedSec, nowMs))) continue;
          visibleTracers++;
          if (tracer.hit === true && tracer.headshot === true) visibleHeadshots++;
        }
        setDrawProbe('smokeRings', String(smokeLabels.length));
        setDrawProbe('smokeCountdowns', smokeLabels.join(','));
        setDrawProbe('shotTracers', String(visibleTracers));
        setDrawProbe('headshotRings', String(visibleHeadshots));
        setDrawProbe('tacticalLayers', state.showTelestrator ? state.telestratorRoutes.map(r=>r.kind).join(',') : '');
        setDrawProbe('visualRoundSec', state.roundElapsedSec.toFixed(3));

        // 5. Players & Dynamic Wall-Clipped Vision Cones
        const activePlayerIds = new Set<string>();
        const atkColor = hexToPixi(state.teamAColor, 0xff4655);
        const defColor = hexToPixi(state.teamBColor, 0x00e5cc);

        for (const p of drawnPlayers) {
          if (
            !Number.isFinite(p.position.x) ||
            !Number.isFinite(p.position.y) ||
            !Number.isFinite(p.facingRad)
          ) {
            continue;
          }
          activePlayerIds.add(p.playerId);
          let node = playerNodes.get(p.playerId);
          if (!node) {
            const root = new Container();
            const coneGfx = new Graphics();
            const bodyGfx = new Graphics();
            const agentText = new Text({
              text: getAgentShortCode(p.agentId),
              style: {
                fontFamily: 'JetBrains Mono, monospace',
                fontSize: 9,
                fontWeight: '800',
                fill: 0xf8fafc,
              },
            });
            agentText.anchor.set(0.5);

            const handleText = new Text({
              text: p.handle,
              style: {
                fontFamily: 'Inter, sans-serif',
                fontSize: 10.5,
                fontWeight: '700',
                fill: 0xf1f5f9,
                stroke: { color: 0x06090e, width: 3.5 },
              },
            });
            handleText.anchor.set(0.5);
            handleText.position.set(0, 22);

            root.addChild(coneGfx, bodyGfx, agentText, handleText);
            playersLayer.addChild(root);
            node = { root, coneGfx, bodyGfx, agentText, handleText };
            playerNodes.set(p.playerId, node);
          }

          const isAttacking = p.teamSide === state.attackingSide;
          const teamColor = isAttacking ? atkColor : defColor;
          const isPov = state.povPlayerId === p.playerId;

          node.root.position.set(p.position.x, p.position.y);
          node.coneGfx.clear();
          node.bodyGfx.clear();

          if (p.alive) {
            // Vision cone clipped by sight-blocking walls
            const isBlind = (p.blindTimer ?? 0) > 0;
            const conePts = isBlind ? [] : computeVisionConePolygon(
              state.map,
              p.position,
              p.facingRad,
              Math.PI * 0.4,
              isPov ? 195 : 165,
              18,
            );
            const localCone = conePts.map((pt) => ({
              x: pt.x - p.position.x,
              y: pt.y - p.position.y,
            }));
            if (localCone.length > 2) node.coneGfx
              .poly(localCone)
              .fill({ color: teamColor, alpha: isPov ? 0.22 : 0.12 })
              .stroke({ width: 1, color: teamColor, alpha: isPov ? 0.45 : 0.22 });

            // POV breathing highlight ring
            if (isPov) {
              const breath = 21 + Math.sin(elapsedSec * 5.2) * 3.5;
              node.bodyGfx
                .circle(0, 0, breath)
                .stroke({ width: 2.4, color: 0xfacc15, alpha: 0.85 });
            }

            // Directional barrel/nose cone
            const tip = {
              x: Math.cos(p.facingRad) * 19,
              y: Math.sin(p.facingRad) * 19,
            };
            const left = {
              x: Math.cos(p.facingRad + 0.55) * 12,
              y: Math.sin(p.facingRad + 0.55) * 12,
            };
            const right = {
              x: Math.cos(p.facingRad - 0.55) * 12,
              y: Math.sin(p.facingRad - 0.55) * 12,
            };
            node.bodyGfx.poly([tip, left, right]).fill({ color: 0xffffff, alpha: 0.92 });

            // Main token body + agent accent ring
            const agentColor = hexToPixi(AGENTS_BY_ID[p.agentId]?.color, teamColor);
            node.bodyGfx
              .circle(0, 0, 13)
              .fill({ color: 0x0b0f14, alpha: 0.95 })
              .stroke({ width: 2.6, color: teamColor, alpha: 1 });
            node.bodyGfx
              .circle(0, 0, 10)
              .stroke({ width: 1.2, color: agentColor, alpha: 0.65 });

            // HP Ring
            const hpRatio = Math.max(0, Math.min(1, p.hp / 100));
            const hpColor =
              p.hp > 60 ? 0x22c55e : p.hp > 30 ? 0xf59e0b : 0xef4444;
            const hpStart = -Math.PI / 2;
            const hpEnd = hpStart + Math.PI * 2 * hpRatio;
            if (hpRatio > 0.01) {
              node.bodyGfx
                .moveTo(Math.cos(hpStart) * 16.5, Math.sin(hpStart) * 16.5)
                .arc(0, 0, 16.5, hpStart, hpEnd)
                .stroke({ width: 2.2, color: hpColor, alpha: 0.95 });
            }

            // Spike carrier diamond badge
            if (p.hasSpike && !state.spikePlanted) {
              node.bodyGfx
                .poly([
                  { x: 12, y: -14 },
                  { x: 16, y: -10 },
                  { x: 12, y: -6 },
                  { x: 8, y: -10 },
                ])
                .fill({ color: 0xfacc15, alpha: 1 });
            }

            // Status rings: Blind / Silenced / Revealed
            drawPowerEdge(node.bodyGfx, p, elapsedSec, primedBlasts.has(p.playerId));
            if (isBlind) drawBlindBadge(node.bodyGfx);
            if ((p.silencedTimer ?? 0) > 0) {
              node.bodyGfx
                .circle(0, 0, 18)
                .stroke({ width: 2, color: 0xa855f7, alpha: 0.9 });
            }
            if ((p.revealedTimer ?? 0) > 0) {
              const revR = 20 + Math.sin(elapsedSec * 9) * 2.5;
              node.bodyGfx
                .circle(0, 0, revR)
                .stroke({ width: 1.8, color: 0xf43f5e, alpha: 0.85 });
            }

            node.agentText.visible = true;
            node.agentText.text = getAgentShortCode(p.agentId);
            node.handleText.alpha = 1;
            node.handleText.text = p.handle;
            if (state.showTelestrator && !p.duelAgainst) {
              const intent = p.intentLabel ?? '';
              const tag = p.aiState==='SAVE' ? '保枪撤退' : p.aiState==='FLANK_CLEAR' ? '断后架枪' :
                intent.includes('同步等待') ? '同步等待' : intent.includes('假拆') ? '假拆' :
                intent.includes('单摸') ? '单摸' : state.spikePlanted && p.aiState==='RETAKE_STAGING' ? '回防集结' : '';
              if (tag) caption(tag,p.position,0xd2fdf4);
            }
          } else {
            // Dead player grey X marker
            node.bodyGfx
              .circle(0, 0, 10)
              .fill({ color: 0x0f172a, alpha: 0.65 })
              .stroke({ width: 1.5, color: 0x475569, alpha: 0.7 });
            node.bodyGfx
              .moveTo(-6, -6)
              .lineTo(6, 6)
              .moveTo(6, -6)
              .lineTo(-6, 6)
              .stroke({ width: 2.4, color: 0x94a3b8, alpha: 0.85 });
            node.agentText.visible = false;
            node.handleText.alpha = 0.45;
            node.handleText.text = p.handle;
          }
        }

        for (const [id, node] of playerNodes.entries()) {
          if (!activePlayerIds.has(id)) {
            node.root.destroy({ children: true });
            playerNodes.delete(id);
          }
        }

        // 6. Click Pulses & Tactical Markers
        markersLayer.clear();
        localPulsesRef.current = localPulsesRef.current.filter(
          (pulse) => nowMs - pulse.createdAtMs < 1400,
        );
        for (const pulse of localPulsesRef.current) {
          const t = (nowMs - pulse.createdAtMs) / 1400;
          const r = 8 + t * 34;
          const alpha = (1 - t) * 0.95;
          markersLayer
            .circle(pulse.x, pulse.y, r)
            .stroke({ width: 2.4, color: 0xfacc15, alpha });
          markersLayer
            .circle(pulse.x, pulse.y, 4)
            .fill({ color: 0xfacc15, alpha });
        }

        for (const marker of state.tacticalMarkers) {
          const pulseR = 14 + Math.sin(elapsedSec * 6) * 4;
          const markerColor =
            marker.targetPlayerId === 'TEAM' ? 0x00e5cc : 0xfacc15;

          // Draw dashed guide lines from targeted player(s) to marker
          if (marker.targetPlayerId === 'TEAM') {
            const side = marker.teamSide ?? 'A';
            const aliveTeam = state.players.filter(
              (pl) => pl.alive && pl.teamSide === side,
            );
            if (aliveTeam.length > 0) {
              const avgX =
                aliveTeam.reduce((s, pl) => s + pl.position.x, 0) / aliveTeam.length;
              const avgY =
                aliveTeam.reduce((s, pl) => s + pl.position.y, 0) / aliveTeam.length;
              drawDashedLine(
                markersLayer,
                { x: avgX, y: avgY },
                marker.position,
                9,
                6,
                elapsedSec * 24,
              );
              markersLayer.stroke({ width: 2.2, color: markerColor, alpha: 0.72 });
            }
          } else {
            const targetP = state.players.find(
              (pl) => pl.alive && pl.playerId === marker.targetPlayerId,
            );
            if (targetP) {
              drawDashedLine(
                markersLayer,
                targetP.position,
                marker.position,
                8,
                5,
                elapsedSec * 26,
              );
              markersLayer.stroke({ width: 2.4, color: markerColor, alpha: 0.85 });
            }
          }

          markersLayer
            .circle(marker.position.x, marker.position.y, pulseR + 5)
            .stroke({ width: 1.4, color: markerColor, alpha: 0.35 });
          markersLayer
            .circle(marker.position.x, marker.position.y, pulseR)
            .stroke({ width: 2.2, color: markerColor, alpha: 0.9 });
          markersLayer
            .moveTo(marker.position.x - 8, marker.position.y)
            .lineTo(marker.position.x + 8, marker.position.y)
            .moveTo(marker.position.x, marker.position.y - 8)
            .lineTo(marker.position.x, marker.position.y + 8)
            .stroke({ width: 2, color: 0xfacc15, alpha: 0.95 });
        }

        // 7. 伤害弹字只跟随核实的伤害事件。不按杀人画面补造爆头/伤害。
        const activePopups = new Set<string>();
        for (const popup of state.damagePopups) {
          const age = effectAgeMs(popup, state.replayClockSec ?? state.roundElapsedSec, nowMs);
          const duration = popup.durationMs ?? 1100;
          if (age < 0 || age >= duration) continue;
          activePopups.add(popup.id);
          let label = popupNodes.get(popup.id);
          if (!label) {
            label = new Text({
              text: popup.label ?? (popup.headshot ? `爆头 -${popup.amount}` : `-${popup.amount}`),
              style: {
                fontFamily: 'Inter, Microsoft YaHei, sans-serif',
                fontSize: popup.headshot ? 15 : 13,
                fontWeight: '900',
                fill: popup.headshot ? 0xffe3a0 : 0xf8fafc,
                stroke: { color: 0x10151d, width: 3.8 },
              },
            });
            label.anchor.set(0.5);
            popupLayer.addChild(label);
            popupNodes.set(popup.id, label);
          }
          const progress = age / duration;
          label.position.set(popup.position.x, popup.position.y - 18 - progress * 27);
          label.alpha = Math.min(1, (1 - progress) / 0.32);
          label.scale.set(1 + Math.max(0, 0.18 - progress));
        }

        for (const [id, label] of popupNodes) {
          if (!activePopups.has(id)) {
            label.destroy();
            popupNodes.delete(id);
          }
        }
      };
      // Pixi normally schedules a second unguarded render in its Application plugin.
      app.ticker.remove(app.render,app);
      app.ticker.add(ticker => {
        if (!canPaint()) { app.ticker.stop(); return; }
        try {drawFrame?.(ticker.deltaMS);app.render();} catch {renderFailure();return;}
        if (!animate()) app.ticker.stop();
      });
      refreshMap.current = refresh;
      const visibleNow=()=>{
        const r=host.getBoundingClientRect();
        return r.width>0&&r.height>0&&r.top<window.innerHeight&&r.bottom>0&&r.left<window.innerWidth&&r.right>0;
      };
      onScreen=visibleNow();
      const visibility=()=>{onScreen=visibleNow();if(!document.hidden)resize();refresh();};
      if(typeof IntersectionObserver==='function'){
        visibilityObserver=new IntersectionObserver(entries=>{
          onScreen=entries[entries.length-1]?.isIntersecting===true;
          refresh();
        });
        visibilityObserver.observe(host);
      }else{
        window.addEventListener('scroll',visibility,{capture:true,passive:true});
        fallbackListeners.push(()=>window.removeEventListener('scroll',visibility,true));
      }
      document.addEventListener('visibilitychange', visibility);
      fallbackListeners.push(()=>document.removeEventListener('visibilitychange',visibility));
      refresh();
    };

    void initApp().catch(()=>{
      if(cancelled)return;
      onScreen=false;
      if(app.renderer){
        try {app.destroy({removeView:true},{children:true});} catch { /* still show the vector fallback */ }
      }
      initialized=false;
      host.textContent='';
      viewportRef.current={width:1000,height:1000};
      transformRef.current={offsetX:0,offsetY:0,scale:1};
      setAssetStatus('unavailable');
    });

    return () => {
      cancelled = true;
      resizeObserver?.disconnect();
      visibilityObserver?.disconnect();
      assetAbort?.abort();
      manifestAbort?.abort();
      fallbackListeners.splice(0).forEach(remove=>remove());
      cancelPaint();
      refreshMap.current = null;
      cameraDirectorRef.current = null;
      blueprintRebuildRef.current = null;
      debugOverlayRebuildRef.current = null;
      calloutVisibilityRef.current = null;
      clearBase();
      if (initialized) {
        app.canvas.removeEventListener('webglcontextlost', handleContextLost);
        app.canvas.removeEventListener('webglcontextrestored', handleContextRestored);
        app.destroy({ removeView: true }, { children: true, texture: true });
      }
    };
  }, [forceCanvas2D,recoverInCanvas]);

  function mapSample(rect: DOMRect | Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>) {
    const vp = viewportRef.current;
    const { offsetX, offsetY, scale } = transformRef.current;
    const clamp = (n: number) => Math.max(0, Math.min(1000, Math.round(n)));
    return (x: number, y: number): Point2D | null => {
      const pt = surfacePoint(rect, x, y, 10000);
      if (!pt || !(scale > 0) || ![offsetX, offsetY, vp.width, vp.height, scale].every(Number.isFinite)) return null;
      return { x: clamp((pt.x * vp.width / 10000 - offsetX) / scale),
        y: clamp((pt.y * vp.height / 10000 - offsetY) / scale) };
    };
  }
  const gesture = useMapPointer<HTMLDivElement>({
    scope: map.id + ':' + !!onMapDrag,
    project: mapSample,
    commit: (point, start, moved) => {
      if (moved) onMapDrag?.(start, point);
      else clickWorld(point);
    },
  });
  function clickWorld(pt: Point2D) {
    const host = hostRef.current;
    if (!host) return;
    const { x: worldX, y: worldY } = pt;
    host.dataset.lastClickWorldX = String(worldX);
    host.dataset.lastClickWorldY = String(worldY);

    localPulsesRef.current.push({
      x: worldX,
      y: worldY,
      createdAtMs: Date.now(),
    });

    if (!latestPropsRef.current.pingModeEnabled && latestPropsRef.current.onPlayerClick) {
      let closestId: string | null = null;
      let closestDist = 20;
      for (const p of latestPropsRef.current.players) {
        const d = Math.hypot(p.position.x - worldX, p.position.y - worldY);
        if (d < closestDist) {
          closestDist = d;
          closestId = p.playerId;
        }
      }
      if (closestId) {
        latestPropsRef.current.onPlayerClick(closestId);
      }
    }

    latestPropsRef.current.onMapClick?.(pt);
    refreshMap.current?.();
  }

  return (
    <div
      className={`relative aspect-square w-full overflow-hidden rounded-xl border border-white/10 bg-[#080C12] shadow-2xl ${className}`}
    >
      {/* Top Broadcast Radar Tag */}
      <div className="pointer-events-none absolute top-3 left-3 z-10 flex items-center gap-2 rounded-md border border-white/10 bg-[#0B0F14]/85 px-2.5 py-1 text-[11px] backdrop-blur-sm">
        <span className="h-2 w-2 rounded-full bg-[#00E5CC]" />
        <span className="font-mono font-bold tracking-wider text-white uppercase">
          {map.name}
        </span>
        <span className="text-slate-400">{map.nameZh}</span>
        <span
          data-testid="map-asset-status"
          className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[9px] text-slate-300 uppercase"
        >
          {assetStatus === 'image' ? 'HD MAP' : 'BLUEPRINT'}
        </span>
        {cameraDirectorEnabled !== undefined && (
          <span
            ref={cameraBadgeRef}
            data-testid="camera-director-hud-badge"
            className={`rounded border px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase ${
              cameraDirectorEnabled
                ? 'border-[#00E5CC]/45 bg-[#00E5CC]/15 text-[#00E5CC]'
                : 'border-white/15 bg-white/5 text-slate-400'
            }`}
          >
            {cameraDirectorEnabled ? 'CAM 1.0x' : 'CAM 1.0x OFF'}
          </span>
        )}
        {isBuyPhase && (
          <span
            data-testid="buy-barriers-badge"
            className="animate-pulse rounded border border-cyan-400/60 bg-cyan-400/20 px-1.5 py-0.5 font-mono text-[9px] font-black text-cyan-200 uppercase"
          >
            BUY BARRIERS
          </span>
        )}
        {pingModeEnabled && (
          <span
            data-testid="ping-mode-hud-badge"
            className="rounded border border-amber-400/70 bg-amber-400/20 px-1.5 py-0.5 font-mono text-[9px] font-black text-amber-200"
          >
            打标指挥: {pingTargetLabel ?? '全队'}
          </span>
        )}
      </div>

      {/* PixiJS Host */}
      <div
        ref={hostRef}
        {...(onMapDrag ? gesture : { onClick: (event: React.MouseEvent<HTMLDivElement>) => {
          const pt = mapSample(event.currentTarget.getBoundingClientRect())(event.clientX, event.clientY);
          if (pt) clickWorld(pt);
        } })}
        className="h-full w-full cursor-crosshair"
        style={onMapDrag ? { touchAction: 'none', userSelect: 'none' } : undefined}
        data-testid="tactical-map-canvas"
        data-map-id={map.id}
        data-asset-status={assetStatus}
      >
        {assetStatus==='unavailable'&&<svg viewBox="0 0 1000 1000" preserveAspectRatio="none" className="size-full"
          role="img" aria-label={map.nameZh+' · 兼容战术图'}>
          <rect width="1000" height="1000" fill="#132337"/>
          {map.collisionPolygons.map(poly=><polygon key={poly.id} points={poly.points.map(p=>p.x+','+p.y).join(' ')}
            fill="#344d61" stroke="#608296" strokeWidth={2}/>)}
          {map.siteZones.map(zone=><g key={zone.site}>
            <circle cx={zone.center.x} cy={zone.center.y} r={29} fill="#183e43" stroke="#81efde" strokeWidth={3}/>
            <text x={zone.center.x} y={zone.center.y+9} textAnchor="middle" fontSize={28} fill="#ddf6ed">{zone.site}</text>
          </g>)}
          {players.filter(player=>player.alive).map(player=><circle key={player.playerId} cx={player.position.x} cy={player.position.y}
            r={9} fill={player.teamSide==='A'?'#67f1d2':'#ff777e'} stroke="#0b1322" strokeWidth={3}/>)}
        </svg>}
      </div>
    </div>
  );
}
