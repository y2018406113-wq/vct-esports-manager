import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ALL_MAPS, MAPS, MAPS_BY_ID } from '../data/maps';
import type { Point2D } from '../types';
import {
  checkLineOfSight,
  computeVisionConePolygon,
  findPath,
  getNavEdges,
  hasLineOfSight,
  isPointWalkable,
  isSegmentWalkable,
  pointInPolygon,
  pointToSegmentDistance,
  segmentIntersectsCircle,
  segmentIntersectsPolygon,
} from './Navigation';

describe('Navigation Geometry Primitives', () => {
  it('computes pointInPolygon, segmentIntersectsPolygon, and segmentIntersectsCircle accurately', () => {
    const square: Point2D[] = [
      { x: 100, y: 100 },
      { x: 200, y: 100 },
      { x: 200, y: 200 },
      { x: 100, y: 200 },
    ];

    expect(pointInPolygon({ x: 150, y: 150 }, square)).toBe(true);
    expect(pointInPolygon({ x: 100, y: 150 }, square)).toBe(true);
    expect(pointInPolygon({ x: 50, y: 150 }, square)).toBe(false);

    expect(segmentIntersectsPolygon({ x: 50, y: 150 }, { x: 250, y: 150 }, square)).toBe(true);
    expect(segmentIntersectsPolygon({ x: 50, y: 50 }, { x: 250, y: 50 }, square)).toBe(false);

    expect(
      segmentIntersectsCircle({ x: 0, y: 100 }, { x: 200, y: 100 }, { x: 100, y: 130 }, 40),
    ).toBe(true);
    expect(
      segmentIntersectsCircle({ x: 0, y: 100 }, { x: 200, y: 100 }, { x: 100, y: 160 }, 40),
    ).toBe(false);

    expect(pointToSegmentDistance({ x: 100, y: 130 }, { x: 0, y: 100 }, { x: 200, y: 100 })).toBe(30);
  });

  it('distinguishes clear, smoke, and wall in checkLineOfSight and hasLineOfSight', () => {
    const ascent = MAPS_BY_ID.ascent;

    // 1. Clear open corridor in Attacker Spawn
    expect(checkLineOfSight(ascent, { x: 815, y: 565 }, { x: 895, y: 565 })).toBe('clear');
    expect(hasLineOfSight(ascent, { x: 815, y: 565 }, { x: 895, y: 565 })).toBe(true);

    // 2. Blocked by smoke sphere placed on the open corridor
    const activeSmokes = [
      {
        id: 'smoke-1',
        ownerPlayerId: 'p1',
        agentId: 'omen',
        utilityType: 'smoke',
        position: { x: 855, y: 565 },
        radius: 30,
        remainingSec: 12,
        totalSec: 15,
      },
    ];
    expect(checkLineOfSight(ascent, { x: 805, y: 565 }, { x: 905, y: 565 }, activeSmokes)).toBe(
      'smoke',
    );
    expect(hasLineOfSight(ascent, { x: 805, y: 565 }, { x: 905, y: 565 }, activeSmokes)).toBe(
      false,
    );

    // Expired smoke should no longer block LOS
    expect(
      checkLineOfSight(ascent, { x: 805, y: 565 }, { x: 905, y: 565 }, [
        { ...activeSmokes[0]!, remainingSec: 0 },
      ]),
    ).toBe('clear');

    // 3. Blocked by solid wall (Mid Courtyard Box at x:517..533, y:488..505)
    expect(checkLineOfSight(ascent, { x: 500, y: 496 }, { x: 550, y: 496 })).toBe('wall');
    expect(hasLineOfSight(ascent, { x: 500, y: 496 }, { x: 550, y: 496 })).toBe(false);

    // Wall still takes priority over smoke when both obstruct
    expect(
      checkLineOfSight(ascent, { x: 500, y: 496 }, { x: 550, y: 496 }, [
        { position: { x: 508, y: 496 }, radius: 15 },
      ]),
    ).toBe('wall');

    // 4. Low/half cover box blocks movement, NOT standing line of sight (Ascent A Dice x:304..322, y:113..141)
    expect(isPointWalkable(ascent, { x: 313, y: 127 })).toBe(false);
    expect(checkLineOfSight(ascent, { x: 290, y: 127 }, { x: 336, y: 127 })).toBe('clear');
  });

  it('computes wall-clipped vision cone polygons within map bounds', () => {
    const ascent = MAPS_BY_ID.ascent;
    const cone = computeVisionConePolygon(ascent, { x: 500, y: 650 }, -Math.PI / 2, Math.PI * 0.4, 220, 16);
    expect(cone.length).toBe(18);
    for (const pt of cone) {
      expect(pt.x).toBeGreaterThanOrEqual(0);
      expect(pt.x).toBeLessThanOrEqual(1000);
      expect(pt.y).toBeGreaterThanOrEqual(0);
      expect(pt.y).toBeLessThanOrEqual(1000);
    }
  });
});

describe('Phase 2 Map Physics & NavGraph Integrity (All 4 Maps)', () => {
  it.each(ALL_MAPS)('$name ($id) has complete walls, half-cover, >=6 smoke spots, spawns, retake & post-plant data', (map) => {
    expect(map.collisionPolygons.length).toBeGreaterThanOrEqual(12);
    expect(map.collisionPolygons.some((p) => (p.blocksSight ?? p.blocksVision) === true)).toBe(true);
    expect(map.collisionPolygons.some((p) => (p.blocksSight ?? p.blocksVision) === false)).toBe(true);

    expect(map.smokeSpots.length).toBeGreaterThanOrEqual(6);
    expect(map.retakeNodes.length).toBeGreaterThanOrEqual(map.sites.length);
    expect(map.postPlantSpots.length).toBeGreaterThanOrEqual(map.sites.length);

    expect(map.spawnZones.attack.defaultPositions).toHaveLength(5);
    expect(map.spawnZones.defense.defaultPositions).toHaveLength(5);

    const issues: string[] = [];

    for (const pos of [
      map.attackerSpawn,
      map.defenderSpawn,
      ...map.spawnZones.attack.defaultPositions,
      ...map.spawnZones.defense.defaultPositions,
    ]) {
      if (!isPointWalkable(map, pos, 4)) {
        issues.push(`spawn point (${pos.x}, ${pos.y}) not walkable`);
      }
    }

    for (const siteZone of map.siteZones) {
      if (!isPointWalkable(map, siteZone.plantPoint, 4)) {
        issues.push(`site ${siteZone.site} plantPoint (${siteZone.plantPoint.x}, ${siteZone.plantPoint.y}) not walkable`);
      }
      if (!pointInPolygon(siteZone.plantPoint, siteZone.plantPolygon)) {
        issues.push(`site ${siteZone.site} plantPoint outside plantPolygon`);
      }
    }

    for (const retake of map.retakeNodes) {
      if (!isPointWalkable(map, retake.stagingPosition, 4)) {
        issues.push(`retake ${retake.id} stagingPosition (${retake.stagingPosition.x}, ${retake.stagingPosition.y}) not walkable`);
      }
      if (!isPointWalkable(map, retake.entryPosition, 4)) {
        issues.push(`retake ${retake.id} entryPosition (${retake.entryPosition.x}, ${retake.entryPosition.y}) not walkable`);
      }
    }

    for (const pp of map.postPlantSpots) {
      if (!isPointWalkable(map, pp.position, 4)) {
        issues.push(`postPlant ${pp.id} (${pp.position.x}, ${pp.position.y}) not walkable`);
      }
    }

    expect(issues).toEqual([]);
  });

  it.each(ALL_MAPS)('$name ($id) has every navNode walkable and zero navEdges crossing walls', (map) => {
    const nodeById = new Map(map.navNodes.map((n) => [n.id, n]));
    const edges = getNavEdges(map);
    expect(edges.length).toBeGreaterThan(map.navNodes.length - 1);

    const issues: string[] = [];
    for (const node of map.navNodes) {
      if (!isPointWalkable(map, node.position, 4)) {
        issues.push(`navNode ${node.id} (${node.position.x}, ${node.position.y}) not walkable`);
      }
    }

    for (const edge of edges) {
      const a = nodeById.get(edge.from);
      const b = nodeById.get(edge.to);
      if (!a || !b) {
        issues.push(`edge ${edge.from}->${edge.to} missing endpoint`);
        continue;
      }
      if (!isSegmentWalkable(map, a.position, b.position, 2)) {
        issues.push(`navEdge ${edge.from} (${a.position.x},${a.position.y}) -> ${edge.to} (${b.position.x},${b.position.y}) crosses wall`);
      }
    }

    expect(issues).toEqual([]);
  });

  it.each(ALL_MAPS)('$name ($id) connects attackerSpawn and defenderSpawn to every site via wall-free findPath', (map) => {
    for (const siteZone of map.siteZones) {
      const atkPath = findPath(map, map.attackerSpawn, siteZone.plantPoint);
      expect(
        atkPath.length,
        `${map.id} attacker -> site ${siteZone.site} must find a path`,
      ).toBeGreaterThanOrEqual(2);
      expect(atkPath[0]).toEqual(map.attackerSpawn);
      expect(atkPath[atkPath.length - 1]).toEqual(siteZone.plantPoint);

      for (let i = 1; i < atkPath.length; i++) {
        expect(
          isSegmentWalkable(map, atkPath[i - 1]!, atkPath[i]!, 0),
          `${map.id} atk->${siteZone.site} segment ${i - 1}->${i} crossed wall`,
        ).toBe(true);
      }

      const defPath = findPath(map, map.defenderSpawn, siteZone.plantPoint);
      expect(
        defPath.length,
        `${map.id} defender -> site ${siteZone.site} must find a path`,
      ).toBeGreaterThanOrEqual(2);
      expect(defPath[0]).toEqual(map.defenderSpawn);
      expect(defPath[defPath.length - 1]).toEqual(siteZone.plantPoint);

      for (let i = 1; i < defPath.length; i++) {
        expect(
          isSegmentWalkable(map, defPath[i - 1]!, defPath[i]!, 0),
          `${map.id} def->${siteZone.site} segment ${i - 1}->${i} crossed wall`,
        ).toBe(true);
      }
    }
  });

  it.each(ALL_MAPS)('$name ($id) achieves full graph reachability across all navNodes and handles unwalkable goals safely', (map) => {
    for (const node of map.navNodes) {
      const fromAtk = findPath(map, map.attackerSpawn, node.position);
      expect(
        fromAtk.length,
        `${map.id} attackerSpawn -> ${node.id} must be connected`,
      ).toBeGreaterThanOrEqual(1);

      const fromDef = findPath(map, map.defenderSpawn, node.position);
      expect(
        fromDef.length,
        `${map.id} defenderSpawn -> ${node.id} must be connected`,
      ).toBeGreaterThanOrEqual(1);
    }

    // Verify smoothing never exceeds unsmoothed segment count and remains wall-free
    const siteA = map.siteZones[0]!;
    const rawPath = findPath(map, map.attackerSpawn, siteA.plantPoint, { smooth: false });
    const smoothedPath = findPath(map, map.attackerSpawn, siteA.plantPoint, { smooth: true });
    expect(smoothedPath.length).toBeLessThanOrEqual(rawPath.length);
    for (let i = 1; i < smoothedPath.length; i++) {
      expect(isSegmentWalkable(map, smoothedPath[i - 1]!, smoothedPath[i]!, 0)).toBe(true);
    }

    // Pick center of first wall polygon and ensure unwalkable goal is rejected unless snapToWalkable is set
    const firstWall = map.collisionPolygons.find((p) => p.points.length === 4)!;
    const wallCenter = {
      x: (firstWall.points[0]!.x + firstWall.points[2]!.x) / 2,
      y: (firstWall.points[0]!.y + firstWall.points[2]!.y) / 2,
    };
    expect(isPointWalkable(map, wallCenter)).toBe(false);
    expect(findPath(map, map.attackerSpawn, wallCenter)).toEqual([]);
  });

  it.each(ALL_MAPS)('$name ($id) enforces buy barriers, walkable prep spots, and 100% zero spawn/prep direct LOS', (map) => {
    expect(map.buyBarriers.attack.length).toBeGreaterThanOrEqual(2);
    expect(map.buyBarriers.defense.length).toBeGreaterThanOrEqual(2);
    expect(map.buyBarriers.attackPrepPositions).toHaveLength(5);
    expect(map.buyBarriers.defensePrepPositions).toHaveLength(5);
    expect(map.buyBarriers.attackPrepSpots.length).toBeGreaterThanOrEqual(5);
    expect(map.buyBarriers.defensePrepSpots.length).toBeGreaterThanOrEqual(5);

    const issues: string[] = [];

    const allAtkPoints = [
      map.attackerSpawn,
      ...map.spawnZones.attack.defaultPositions,
      ...map.buyBarriers.attackPrepPositions,
      ...map.buyBarriers.attackPrepSpots.map((s) => s.position),
    ];
    const allDefPoints = [
      map.defenderSpawn,
      ...map.spawnZones.defense.defaultPositions,
      ...map.buyBarriers.defensePrepPositions,
      ...map.buyBarriers.defensePrepSpots.map((s) => s.position),
    ];

    for (const pt of [...allAtkPoints, ...allDefPoints]) {
      if (!isPointWalkable(map, pt, 4)) {
        issues.push(`prep/spawn point (${pt.x}, ${pt.y}) not walkable`);
      }
    }

    for (const atk of allAtkPoints) {
      for (const def of allDefPoints) {
        const los = checkLineOfSight(map, atk, def);
        if (los !== 'wall') {
          issues.push(
            `direct LOS (${los}) between atk(${atk.x},${atk.y}) and def(${def.x},${def.y})`,
          );
        }
      }
    }

    expect(issues).toEqual([]);
  });

  it('has official Riot minimap PNG assets and manifest entries for every map', () => {
    const publicDir = path.resolve(process.cwd(), 'public');
    const manifestPath = path.join(publicDir, 'assets', 'maps', 'manifest.json');
    expect(fs.existsSync(manifestPath)).toBe(true);

    expect(MAPS).toHaveLength(7);
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf-8')) as Record<string, string>;
    for (const id of ['ascent', 'bind', 'haven', 'lotus'] as const) {
      const relUrl = manifest[id];
      expect(relUrl, `manifest entry missing for ${id}`).toBeTruthy();
      const pngPath = path.join(publicDir, relUrl!.replace(/^\/+/, ''));
      expect(fs.existsSync(pngPath), `official PNG missing for ${id}: ${pngPath}`).toBe(true);
      expect(fs.statSync(pngPath).size).toBeGreaterThan(10000);
    }
    for (const id of ['abyss', 'corrode', 'summit', 'sunset'] as const) {
      expect(MAPS_BY_ID[id].assetPath).toBe('');
      expect(MAPS_BY_ID[id].activeInPool).toBe(true);
    }
    expect(MAPS_BY_ID.ascent.activeInPool).toBe(false);
  });
});
