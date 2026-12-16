import { legacyScoreFixture } from './legacyScoreFixture';
// Live layout gate for the five added 2D maps, including both authored diagrams.
// Fast vitest coverage only: layout completeness, spawn non-visibility, path
// reachability, BO3 entry into the live simulator, all 30 workshop agents entering
// BP and the 2D sim per map, and career_saves old-slot + workshop-override retention.
// The 100-rounds-per-map tick-by-tick audit lives in scripts/verify-2d-rounds.mjs
// (offline, not part of the default suite).
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AGENTS, AGENTS_BY_ID, MAPS_BY_ID, TEAMS_BY_ID } from '../data';
import { AGENT_CATALOG } from '../data/agentCatalog';
import { hasTacticalLayout } from '../data/maps';
import type { MapId, Point2D, TacticalMapData } from '../types';
import {
  MatchSimulator,
  applyBPVetoAction,
  checkLineOfSight,
  createInitialBPVetoState,
  draftAgentsForMap,
  findPath,
  getNavEdges,
  isPointWalkable,
  isSegmentWalkable,
  pointInPolygon,
  routeThrough,
} from './index';
import { editOf, projectTeam } from '../store/playerEditor';
import { quickMapRating, simulateSingleMapScore } from '../store/tournamentEngine';
import { listCareerSaveSlots, loadCareerSnapshot, saveCareerSnapshot } from '../store/storage';
import { useCareerStore } from '../store/useCareerStore';

const NEW_MAPS: MapId[] = ['fracture', 'pearl', 'split', 'breeze', 'icebox'];
const EXISTING_MAPS: MapId[] = ['abyss', 'bind', 'haven', 'lotus'];
const AUDIT_FILLERS: MapId[] = ['abyss', 'haven', 'lotus'];

function seededRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Independent floor-bit decode (LSB-first, row-major) — mirrors no engine code path. */
function decodeFloorGrid(map: TacticalMapData): { res: number; bitAt(x: number, y: number): number } {
  const wg = map.walkableGrid;
  if (!wg) throw new Error(`${map.id}: walkableGrid missing`);
  const bytes = Buffer.from(wg.floorBitsBase64, 'base64');
  const res = wg.resolution;
  expect(bytes.length * 8, `${map.id}: floor bits too short for resolution`).toBeGreaterThanOrEqual(res * res);
  return {
    res,
    bitAt(x: number, y: number): number {
      const gx = Math.floor((x / map.coordinateSpace) * res);
      const gy = Math.floor((y / map.coordinateSpace) * res);
      if (gx < 0 || gx >= res || gy < 0 || gy >= res) return 0;
      const i = gy * res + gx;
      return (bytes[i >> 3]! >> (i & 7)) & 1;
    },
  };
}

function assertCompleteLayout(map: TacticalMapData): void {
  const issues: string[] = [];
  const fail = (msg: string) => issues.push(msg);

  if (map.scoreOnly) fail(`${map.id}: still scoreOnly placeholder (layout not wired)`);
  if (map.coordinateSpace !== 1000) fail(`${map.id}: coordinateSpace ${map.coordinateSpace} !== 1000`);
  if (!map.assetPath.endsWith(`/${map.id}.png`)) fail(`${map.id}: assetPath "${map.assetPath}" must end with /${map.id}.png`);
  if (map.sites.length < 2) fail(`${map.id}: sites ${JSON.stringify(map.sites)} < 2`);
  if (Math.abs(map.attackWinBias + map.defenseWinBias - 1) > 1e-6) {
    fail(`${map.id}: biases attackWinBias+defenseWinBias must sum to 1, got ${map.attackWinBias}+${map.defenseWinBias}`);
  }
  if (!map.walkableGrid) fail(`${map.id}: walkableGrid missing`);
  if (map.navNodes.length < 20) fail(`${map.id}: navNodes ${map.navNodes.length} < 20`);
  if (map.navEdges.length < 20) fail(`${map.id}: navEdges ${map.navEdges.length} < 20`);
  if (map.collisionPolygons.length < 12) fail(`${map.id}: collisionPolygons ${map.collisionPolygons.length} < 12`);
  if (!map.collisionPolygons.some((p) => (p.blocksSight ?? p.blocksVision) === true)) fail(`${map.id}: no sight-blocking polygon`);
  if (!map.collisionPolygons.some((p) => (p.blocksSight ?? p.blocksVision) === false)) fail(`${map.id}: no non-sight-blocking polygon`);
  if (map.smokeSpots.length < 6) fail(`${map.id}: smokeSpots ${map.smokeSpots.length} < 6`);
  if (map.retakeNodes.length < map.sites.length) fail(`${map.id}: retakeNodes < sites`);
  if (map.postPlantSpots.length < map.sites.length) fail(`${map.id}: postPlantSpots < sites`);
  if (map.spawnZones.attack.defaultPositions.length !== 5) fail(`${map.id}: attack spawn positions !== 5`);
  if (map.spawnZones.defense.defaultPositions.length !== 5) fail(`${map.id}: defense spawn positions !== 5`);
  if (map.buyBarriers.attack.length < 2 || map.buyBarriers.defense.length < 2) fail(`${map.id}: buy barriers < 2 per side`);
  if (map.buyBarriers.attackPrepSpots.length < 5 || map.buyBarriers.defensePrepSpots.length < 5) {
    fail(`${map.id}: buy prep spots < 5 per side`);
  }

  const siteIds = new Set(map.sites);
  if (map.siteZones.length !== map.sites.length || map.siteZones.some((z) => !siteIds.has(z.site))) {
    fail(`${map.id}: siteZones do not match sites ${JSON.stringify(map.sites)}`);
  }

  const grid = map.walkableGrid ? decodeFloorGrid(map) : null;
  const checkPt = (label: string, p: Point2D, margin: number) => {
    if (!isPointWalkable(map, p, margin)) fail(`${map.id}: ${label} (${p.x},${p.y}) not walkable @margin${margin}`);
    if (grid && grid.bitAt(p.x, p.y) !== 1) fail(`${map.id}: ${label} (${p.x},${p.y}) grid bit 0 (independent decode)`);
  };

  checkPt('attackerSpawn', map.attackerSpawn, 4);
  checkPt('defenderSpawn', map.defenderSpawn, 4);
  map.spawnZones.attack.defaultPositions.forEach((p, i) => checkPt(`attackSpawn[${i}]`, p, 4));
  map.spawnZones.defense.defaultPositions.forEach((p, i) => checkPt(`defenseSpawn[${i}]`, p, 4));
  for (const zone of map.siteZones) {
    checkPt(`site ${zone.site} plantPoint`, zone.plantPoint, 4);
    checkPt(`site ${zone.site} center`, zone.center, 0);
    if (!pointInPolygon(zone.plantPoint, zone.plantPolygon)) fail(`${map.id}: site ${zone.site} plantPoint outside plantPolygon`);
    for (const { position, watch } of zone.defenseHoldPositions ?? []) {
      checkPt('defender position', position, 4);
      checkPt('defender line', watch, 2);
      if (checkLineOfSight(map, position, watch) !== 'clear') fail(map.id + ': invalid defensive sightline');
    }
    zone.defaultPostPlantPositions.forEach((p, i) => checkPt(`site ${zone.site} postPlant[${i}]`, p, 2));
  }
  for (const node of map.navNodes) checkPt(`nav ${node.id}`, node.position, 2);
  // Smoke spots are airborne effect centers: the center may sit over a wall edge,
  // but the smoke disc must still cover walkable floor.
  for (const spot of map.smokeSpots) {
    const p = spot.position;
    if (p.x < 0 || p.x > map.coordinateSpace || p.y < 0 || p.y > map.coordinateSpace) {
      fail(`${map.id}: smoke ${spot.id} (${p.x},${p.y}) out of bounds`);
      continue;
    }
    let touchesFloor = isPointWalkable(map, p, 0) || (grid !== null && grid.bitAt(p.x, p.y) === 1);
    if (!touchesFloor) {
      for (let k = 0; k < 16 && !touchesFloor; k++) {
        const a = (k / 16) * Math.PI * 2;
        for (const rr of [spot.radius * 0.5, spot.radius]) {
          const q = { x: p.x + Math.cos(a) * rr, y: p.y + Math.sin(a) * rr };
          if (isPointWalkable(map, q, 0) || (grid !== null && grid.bitAt(q.x, q.y) === 1)) {
            touchesFloor = true;
            break;
          }
        }
      }
    }
    if (!touchesFloor) fail(`${map.id}: smoke ${spot.id} (${p.x},${p.y}) disc touches no walkable floor`);
  }
  for (const r of map.retakeNodes) {
    checkPt(`retake ${r.id} staging`, r.stagingPosition, 2);
    checkPt(`retake ${r.id} entry`, r.entryPosition, 2);
  }
  for (const pp of map.postPlantSpots) {
    checkPt(`postPlant ${pp.id}`, pp.position, 2);
    checkPt(`postPlant ${pp.id} watch`, pp.watchPoint, 0);
  }
  map.buyBarriers.attackPrepSpots.forEach((s) => checkPt(`atkPrep ${s.id}`, s.position, 2));
  map.buyBarriers.defensePrepSpots.forEach((s) => checkPt(`defPrep ${s.id}`, s.position, 2));
  map.buyBarriers.attackPrepPositions.forEach((p, i) => checkPt(`atkPrepPos[${i}]`, p, 2));
  map.buyBarriers.defensePrepPositions.forEach((p, i) => checkPt(`defPrepPos[${i}]`, p, 2));

  // Official void walls must sit on grid-void cells (independent decode).
  if (grid) {
    for (const poly of map.collisionPolygons) {
      if (!poly.id.includes('-void-')) continue;
      const cx = poly.points.reduce((a, p) => a + p.x, 0) / poly.points.length;
      const cy = poly.points.reduce((a, p) => a + p.y, 0) / poly.points.length;
      if (grid.bitAt(cx, cy) !== 0) fail(`${map.id}: void wall ${poly.id} centroid (${cx.toFixed(1)},${cy.toFixed(1)}) grid bit 1`);
      if (isPointWalkable(map, { x: cx, y: cy }, 0)) fail(`${map.id}: void wall ${poly.id} centroid reported walkable`);
    }
  }

  expect(issues, `${map.id} layout issues:\n${issues.join('\n')}`).toEqual([]);
}

function assertSpawnNonVisibility(map: TacticalMapData): void {
  const atk = map.spawnZones.attack.defaultPositions;
  const def = map.spawnZones.defense.defaultPositions;
  const seen: string[] = [];
  for (const a of atk) {
    for (const d of def) {
      const r = checkLineOfSight(map, a, d);
      if (r === 'clear') seen.push(`atk(${a.x},${a.y}) -> def(${d.x},${d.y}) CLEAR`);
    }
  }
  const head = checkLineOfSight(map, map.attackerSpawn, map.defenderSpawn);
  if (head === 'clear') seen.push(`attackerSpawn -> defenderSpawn CLEAR`);
  expect(seen, `${map.id}: opposing spawns must never see each other:\n${seen.join('\n')}`).toEqual([]);
}

function assertReachability(map: TacticalMapData): void {
  const lines: string[] = [];
  const route = (label: string, from: Point2D, to: Point2D) => {
    const pathPts = findPath(map, from, to, { margin: 0 });
    if (pathPts.length < 2) {
      lines.push(`${label}: findPath returned ${pathPts.length} points`);
      return;
    }
    for (let i = 1; i < pathPts.length; i++) {
      if (!isSegmentWalkable(map, pathPts[i - 1]!, pathPts[i]!, 0)) {
        lines.push(`${label}: segment ${i - 1}->${i} not walkable`);
      }
    }
  };
  route('atkSpawn->defSpawn', map.attackerSpawn, map.defenderSpawn);
  for (const zone of map.siteZones) {
    route(`atkSpawn->site${zone.site}`, map.attackerSpawn, zone.plantPoint);
    route(`defSpawn->site${zone.site}`, map.defenderSpawn, zone.plantPoint);
  }
  expect(lines, `${map.id} reachability issues:\n${lines.join('\n')}`).toEqual([]);

  // Topological connectivity of the authored nav graph.
  const edges = getNavEdges(map);
  const adj = new Map<string, Set<string>>();
  for (const e of edges) {
    if (!adj.has(e.from)) adj.set(e.from, new Set());
    if (!adj.has(e.to)) adj.set(e.to, new Set());
    adj.get(e.from)!.add(e.to);
    adj.get(e.to)!.add(e.from);
  }
  const starts = map.navNodes.filter((n) => n.zone === 'AttackerSpawn').map((n) => n.id);
  expect(starts.length, `${map.id}: AttackerSpawn nav nodes`).toBeGreaterThan(0);
  const visited = new Set<string>(starts);
  const queue = [...starts];
  while (queue.length) {
    const cur = queue.pop()!;
    for (const nb of adj.get(cur) ?? []) {
      if (!visited.has(nb)) {
        visited.add(nb);
        queue.push(nb);
      }
    }
  }
  const nodeById = new Map(map.navNodes.map((n) => [n.id, n]));
  for (const site of map.sites) {
    const reached = [...visited].some((id) => nodeById.get(id)?.zone === site);
    expect(reached, `${map.id}: nav graph from AttackerSpawn cannot reach zone ${site}`).toBe(true);
  }
  expect([...visited].some((id) => nodeById.get(id)?.zone === 'DefenderSpawn'), `${map.id}: nav graph cannot reach DefenderSpawn`).toBe(true);
}

describe('CompleteMaps gate — existing-map harness self-check (must pass today)', () => {
  it.each(EXISTING_MAPS)('%s: complete layout + spawn non-visibility + reachability', (id) => {
    const map = MAPS_BY_ID[id];
    assertCompleteLayout(map);
    assertSpawnNonVisibility(map);
    assertReachability(map);
  });
});

describe('CompleteMaps gate — new maps fracture / pearl / split', () => {
  it.each(NEW_MAPS)('%s 备战位互不可见，回防和进点引导线逐段可走', (id) => {
    const map = MAPS_BY_ID[id];
    const { attackPrepPositions: attack, defensePrepPositions: defense } = map.buyBarriers;
    for (const a of attack) for (const d of defense) {
      expect(checkLineOfSight(map, a, d)).toBe('wall');
      expect(checkLineOfSight(map, d, a)).toBe('wall');
    }
    function verify(...stops: Point2D[]) {
      const path = routeThrough(map, ...stops);
      expect(path.length, JSON.stringify(stops)).toBeGreaterThan(1);
      for (let i = 1; i < path.length; i++) {
        expect(isSegmentWalkable(map, path[i - 1]!, path[i]!, 2)).toBe(true);
      }
    }
    for (const site of map.siteZones) {
      for (const start of [...attack, ...defense]) verify(start, site.plantPoint);
      for (const route of site.attackApproaches ?? []) verify(route.lobby, route.choke, site.plantPoint);
      for (const route of map.retakeNodes.filter(r => r.targetSite === site.site)) {
        verify(map.defenderSpawn, route.stagingPosition, route.entryPosition, site.plantPoint);
      }
    }
  });

  it('裂变峡谷实况按双侧备战，南北两条路线均可独立进点', () => {
    const sim = new MatchSimulator({
      matchId: 'fracture-pinch', teamA: TEAMS_BY_ID.xlg!, teamB: TEAMS_BY_ID.edg!,
      bestOf: 3, mapOrder: ['fracture', 'pearl', 'split'], rng: seededRng(127),
    });
    const snap = sim.getSnapshot();
    const atk = snap.players.filter(p => p.teamSide === snap.round.attackingSide);
    expect(atk.filter(p => p.position.y < 250)).toHaveLength(2);
    expect(atk.filter(p => p.position.y > 700)).toHaveLength(3);
    const { map } = snap;
    const north = map.spawnZones.attack.secondSpawn!.center;
    expect(isPointWalkable(map, {x:500,y:280})).toBe(false);
    for (const zone of map.siteZones) {
      const [top, bottom] = zone.attackApproaches!;
      const fromNorth = routeThrough(map, north, top!.lobby, top!.choke, zone.plantPoint);
      const fromSouth = routeThrough(map, map.attackerSpawn, bottom!.lobby, bottom!.choke, zone.plantPoint);
      expect(fromNorth.length).toBeGreaterThan(3);
      expect(fromSouth.length).toBeGreaterThan(3);
      expect(fromNorth.every(p => p.y < 600)).toBe(true);
      expect(fromSouth.every(p => p.y > 400)).toBe(true);
    }
  });

  it.each(NEW_MAPS)('%s: registered as a full tactical layout (not scoreOnly)', (id) => {
    const map = MAPS_BY_ID[id];
    expect(map, `${id}: MAPS_BY_ID entry`).toBeDefined();
    expect(map.scoreOnly, `${id}: still scoreOnly placeholder — layout wiring pending`).toBeUndefined();
    expect(hasTacticalLayout(id), `${id}: hasTacticalLayout`).toBe(true);
    assertCompleteLayout(map);
  });

  it.each(NEW_MAPS)('%s: opposing spawns cannot see each other; all sites reachable by path', (id) => {
    const map = MAPS_BY_ID[id];
    assertSpawnNonVisibility(map);
    assertReachability(map);
  });

  it.each(NEW_MAPS)('%s: BO3 live series plays this map first and records a real score', (id) => {
    const fillers = AUDIT_FILLERS.filter((f) => f !== id).slice(0, 2);
    const sim = new MatchSimulator({
      matchId: `complete-bo3-${id}`,
      teamA: TEAMS_BY_ID.xlg!,
      teamB: TEAMS_BY_ID.edg!,
      bestOf: 3,
      mapDrafts: [
        { mapId: id, startingAttackSide: 'A' },
        { mapId: fillers[0]!, startingAttackSide: 'B' },
        { mapId: fillers[1]!, startingAttackSide: 'A' },
      ],
      buyPhaseDurationSec: 0,
      roundEndDurationSec: 0.5,
      rng: seededRng(0xc0ffee),
    });
    const before = sim.getSnapshot();
    expect(before.map.id).toBe(id);
    expect(before.bo3.bestOf).toBe(3);
    expect(before.bo3.mapOrder[0]).toBe(id);
    expect(before.players).toHaveLength(10);

    sim.fastForwardMap();
    const after = sim.getSnapshot();
    const record = after.mapScoreRecords.find((r) => r.mapId === id);
    expect(record, `${id}: mapScoreRecords must contain the played map`).toBeDefined();
    expect(record!.teamAScore + record!.teamBScore).toBeGreaterThanOrEqual(13);
    expect(Math.max(record!.teamAScore, record!.teamBScore)).toBeGreaterThanOrEqual(13);
    expect(record!.winnerId, `${id}: a winner must be recorded`).toBeTruthy();
  }, 180_000);

  it('BP veto accepts a 7-map pool containing all three new maps and completes a BO3 draft', () => {
    const pool: MapId[] = ['abyss', 'bind', 'haven', 'lotus', 'fracture', 'pearl', 'split'];
    let state = createInitialBPVetoState({
      bestOf: 3,
      teamA: TEAMS_BY_ID.xlg!,
      teamB: TEAMS_BY_ID.edg!,
      mapPool: pool,
    });
    expect(state.availableMaps).toEqual(pool);
    // Drive the full BO3 veto with legal actions via the engine's own step API.
    let guard = 0;
    while (!state.completed && guard++ < 40) {
      const step = state.steps[state.currentStepIndex]!;
      if (step.kind === 'BAN' || step.kind === 'PICK') {
        state = applyBPVetoAction(state, { mapId: state.availableMaps[0]! });
      } else {
        state = applyBPVetoAction(state, { stance: 'ATTACK' });
      }
    }
    expect(state.completed, 'BO3 veto must complete').toBe(true);
    expect(state.pickedMaps).toHaveLength(3);
    expect(new Set(state.pickedMaps.map((p) => p.mapId)).size).toBe(3);
  });
});

describe('CompleteMaps gate — all 30 workshop agents enter BP and 2D on every new map', () => {
  it.each(NEW_MAPS)('%s 工坊数值与特工带入决胜图、快模和续播', (id) => {
    const base = TEAMS_BY_ID.xlg!;
    const other = TEAMS_BY_ID.edg!;
    const target = base.roster[0]!;
    const edit = { ...editOf(target), aim: 50, role: 'Controller' as const, agentPool: ['omen'] };
    const team = projectTeam(base, { [target.id]: edit });
    const side = draftAgentsForMap(team, id);
    expect(side[target.id]).toBe('omen');
    expect(quickMapRating(team, id)).not.toBe(quickMapRating(base, id));
    const scores = (t: typeof base) => Array.from({ length: 12 }, (_, i) => {
      const score = simulateSingleMapScore(t, other, id, seededRng(800 + i));
      return [score.teamAScore, score.teamBScore];
    });
    expect(scores(team)).not.toEqual(scores(base));
    const [first, second] = (['icebox','breeze','pearl'] as MapId[]).filter(m => m !== id);
    const restore = legacyScoreFixture(first!, second!);
    const sim = new MatchSimulator({
      matchId: 'workshop-decider-' + id, teamA: team, teamB: other, bestOf: 3,
      mapDrafts: [
        {mapId:first!, startingAttackSide:'A'}, {mapId:second!, startingAttackSide:'B'},
        {mapId:id, startingAttackSide:'A', teamAAgents:side},
      ],
      scoreOnlyMap: (mapId, startingAttackSide, rng) => ({
        ...simulateSingleMapScore(team, other, mapId, rng, false, {forceStartingAttackSide:startingAttackSide}),
        teamAScore: mapId === first ? 13 : 9, teamBScore: mapId === first ? 9 : 13,
        winnerId: mapId === first ? team.id : other.id,
      }),
    });
    restore();
    const restored = MatchSimulator.restore(JSON.parse(JSON.stringify(sim.exportResumeState(true)!)), () => {
      throw new Error('决胜图续播不应重算已结束的比分图');
    });
    for (const snap of [sim.getSnapshot(), restored.getSnapshot()]) {
      expect(snap.bo3.currentMapIndex).toBe(2);
      expect(snap.map.id).toBe(id);
      expect(snap.players).toHaveLength(10);
      expect(snap.players.find(p => p.playerId === target.id)?.agentId).toBe('omen');
      expect(snap.teamA.roster[0]!.aim).toBe(50);
    }
  });

  it('catalog holds exactly 30 agents and every one exists in the playable AGENTS table', () => {
    expect(AGENT_CATALOG).toHaveLength(30);
    for (const meta of AGENT_CATALOG) {
      expect(AGENTS_BY_ID[meta.id], `AGENTS_BY_ID[${meta.id}]`).toBeDefined();
    }
    expect(AGENTS.length).toBeGreaterThanOrEqual(30);
  });

  it('BP picker (draftAgentsForMap) honors a workshop single-agent pool on each new map', () => {
    const failures: string[] = [];
    for (const mapId of NEW_MAPS) {
      for (const meta of AGENT_CATALOG) {
        const base = TEAMS_BY_ID.xlg!;
        const target = base.roster[0]!;
        const edited = projectTeam(base, {
          [target.id]: { ...editOf(target), role: meta.role, agentPool: [meta.id] },
        });
        const drafted = draftAgentsForMap(edited, mapId);
        const agents = Object.values(drafted);
        if (drafted[target.id] !== meta.id) failures.push(`${mapId}/${meta.id}: BP drafted ${drafted[target.id] ?? 'none'} for ${target.id}`);
        if (new Set(agents).size !== agents.length) failures.push(`${mapId}/${meta.id}: duplicate agents in one draft`);
      }
    }
    expect(failures, failures.join('\n')).toEqual([]);
  }, 60_000);

  it('each agent enters the 2D sim (mapDrafts -> LivePlayerState) and survives live ticks on each new map', () => {
    const teamA = TEAMS_BY_ID.xlg!;
    const teamB = TEAMS_BY_ID.edg!;
    const failures: string[] = [];
    let combatEvidence = 0;
    let liveTicksTotal = 0;

    for (const mapId of NEW_MAPS) {
      const fillers = AUDIT_FILLERS.filter((f) => f !== mapId).slice(0, 2);
      const order: MapId[] = [mapId, fillers[0]!, fillers[1]!];
      for (const meta of AGENT_CATALOG) {
        const mine = teamA.roster[0]!;
        const other = teamB.roster[0]!;
        const sim = new MatchSimulator({
          matchId: `complete-agent-${mapId}-${meta.id}`,
          teamA,
          teamB,
          bestOf: 3,
          mapOrder: order,
          mapDrafts: [
            {
              mapId,
              startingAttackSide: 'A',
              teamAAgents: { [mine.id]: meta.id },
              teamBAgents: { [other.id]: 'jett' },
            },
          ],
          buyPhaseDurationSec: 0,
          roundEndDurationSec: 0.5,
          rng: seededRng(0xabcdef + meta.id.length * 7919 + mapId.length),
        });
        const map = MAPS_BY_ID[mapId];
        let seenAgent = false;
        let agentAliveTicks = 0;
        let moved = false;
        let startPos: Point2D | null = null;
        for (let tick = 0; tick < 900; tick++) {
          sim.stepFixedTick();
          const snap = sim.getSnapshot();
          if (snap.phase !== 'LIVE_ROUND' && snap.phase !== 'POST_PLANT') continue;
          liveTicksTotal++;
          combatEvidence += snap.killFeed.length + snap.activeUtilities.length;
          const me = snap.players.find((p) => p.playerId === mine.id);
          if (!me) {
            failures.push(`${mapId}/${meta.id}: player vanished from snapshot at tick ${tick}`);
            break;
          }
          if (me.agentId === meta.id) seenAgent = true;
          if (me.alive) agentAliveTicks++;
          if (!startPos) startPos = { ...me.position };
          if (Math.hypot(me.position.x - startPos.x, me.position.y - startPos.y) > 1) moved = true;
          if (!isPointWalkable(map, me.position, 0)) {
            failures.push(`${mapId}/${meta.id}: unwalkable position (${me.position.x.toFixed(1)},${me.position.y.toFixed(1)}) tick ${tick}`);
            break;
          }
          if (!Number.isFinite(me.position.x) || !Number.isFinite(me.position.y)) {
            failures.push(`${mapId}/${meta.id}: non-finite position tick ${tick}`);
            break;
          }
        }
        if (!seenAgent) failures.push(`${mapId}/${meta.id}: agent never appeared in 2D snapshot`);
        if (agentAliveTicks === 0) failures.push(`${mapId}/${meta.id}: agent never alive during live ticks`);
        if (!moved) failures.push(`${mapId}/${meta.id}: agent never moved during 900 live ticks`);
      }
    }
    expect(failures, failures.join('\n')).toEqual([]);
    expect(liveTicksTotal).toBeGreaterThan(0);
    expect(combatEvidence, 'expected utility/kill activity across the agent matrix').toBeGreaterThan(0);
  }, 300_000);
});

describe('CompleteMaps gate — render center has no offset drift (TacticalMap + snapshot)', () => {
  it('TacticalMap pins player roots to world positions and centers the world container', () => {
    const src = fs.readFileSync(
      path.join(process.cwd(), 'src/components/canvas/TacticalMap.tsx'),
      'utf8',
    );
    expect(/node\.root\.position\.set\(p\.position\.x,\s*p\.position\.y\)/.test(src), 'player root must be placed at p.position').toBe(true);
    expect(/worldContainer\.scale\.set\(scale\)/.test(src), 'world container must apply uniform scale').toBe(true);
    expect(/worldContainer\.position\.set\(offsetX,\s*offsetY\)/.test(src), 'world container must apply fit offset').toBe(true);
    expect(/\(size - pad \* 2\) \/ 1000/.test(src), 'fit scale formula (size-2*pad)/1000').toBe(true);
    expect(/\(width - 1000 \* scale\) \/ 2/.test(src), 'horizontal centering offset').toBe(true);
    expect(/\(height - 1000 \* scale\) \/ 2/.test(src), 'vertical centering offset').toBe(true);
    expect(/sprite\.width = 1000/.test(src) && /sprite\.height = 1000/.test(src), 'base sprite must span the 1000-unit world').toBe(true);
  });

  it('snapshot playersById mirrors players and world->screen round-trips exactly', () => {
    const sim = new MatchSimulator({
      matchId: 'complete-render-center',
      teamA: TEAMS_BY_ID.xlg!,
      teamB: TEAMS_BY_ID.edg!,
      bestOf: 3,
      mapOrder: ['abyss', 'bind', 'haven'],
      buyPhaseDurationSec: 10,
      rng: seededRng(42),
    });
    const snap = sim.getSnapshot();
    expect(snap.players).toHaveLength(10);
    for (const p of snap.players) {
      expect(snap.playersById[p.playerId]?.position).toEqual(p.position);
    }
    // Replicate TacticalMap fitWorldToScreen for an 800x800 viewport (cameraDirector off):
    // scale=(min-2*pad)/1000, offset=(dim-1000*scale)/2, screen=offset+world*scale.
    const vw = 800;
    const vh = 800;
    const pad = 12;
    const scale = Math.max(0.1, (Math.min(vw, vh) - pad * 2) / 1000);
    const offsetX = (vw - 1000 * scale) / 2;
    const offsetY = (vh - 1000 * scale) / 2;
    for (const p of snap.players) {
      const sx = offsetX + p.position.x * scale;
      const sy = offsetY + p.position.y * scale;
      expect(sx).toBeGreaterThanOrEqual(0);
      expect(sx).toBeLessThanOrEqual(vw);
      expect(sy).toBeGreaterThanOrEqual(0);
      expect(sy).toBeLessThanOrEqual(vh);
      expect(Math.abs((sx - offsetX) / scale - p.position.x)).toBeLessThan(1e-9);
      expect(Math.abs((sy - offsetY) / scale - p.position.y)).toBeLessThan(1e-9);
    }
  });
});

describe('CompleteMaps gate — career_saves old slots and workshop overrides survive', () => {
  const ls = new Map<string, string>();
  beforeEach(() => {
    ls.clear();
    vi.stubGlobal('localStorage', {
      setItem: (k: string, v: string) => void ls.set(k, v),
      getItem: (k: string) => ls.get(k) ?? null,
      removeItem: (k: string) => void ls.delete(k),
    });
    useCareerStore.getState().resetStore();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('two old slots coexist; slot-scoped workshop override is retained per slot and isolated', async () => {
    const store = useCareerStore.getState;
    const slotA = 'complete-old-a';
    const slotB = 'complete-old-b';
    try {
      store().startNewCareer('edg', slotA);
      const starterA = store().teams['edg']!.roster[0]!;
      const flippedAim = starterA.aim === 50 ? 99 : 50;
      await store().savePlayerEdit('slot', starterA.id, { ...editOf(starterA), aim: flippedAim });
      await store().saveCurrentCareer();

      store().startNewCareer('xlg', slotB);
      await store().saveCurrentCareer();

      for (const slot of [slotA, slotB]) {
        const legacy = (await loadCareerSnapshot(slot))!;
        for (const team of Object.values(legacy.teams)) {
          for (const id of NEW_MAPS) delete team.mapMastery[id];
        }
        await saveCareerSnapshot(legacy);
        expect((await loadCareerSnapshot(slot))!.teams.edg!.mapMastery.fracture).toBeUndefined();
      }

      const slots = await listCareerSaveSlots();
      const ids = slots.map((s) => s.slotId);
      expect(ids, 'both old slots must be listed (no clobber)').toContain(slotA);
      expect(ids, 'both old slots must be listed (no clobber)').toContain(slotB);

      expect(await store().loadCareerFromSlot(slotA)).toBe(true);
      expect(store().playerPatches[starterA.id]?.aim).toBe(flippedAim);
      expect(store().teams['edg']!.roster[0]!.aim).toBe(flippedAim);
      for (const id of NEW_MAPS) {
        expect(store().teams.edg!.mapMastery[id]).toBe(TEAMS_BY_ID.edg!.mapMastery[id]);
      }

      const rawA = await loadCareerSnapshot(slotA);
      expect(rawA?.playerPatches?.players.find((p) => p.id === starterA.id)?.aim).toBe(flippedAim);

      expect(await store().loadCareerFromSlot(slotB)).toBe(true);
      expect(store().playerPatches).toEqual({});
      expect(store().userTeamId).toBe('xlg');

      // Global library writes must not mutate the persisted slot override.
      await store().savePlayerEdit('global', starterA.id, { ...editOf(starterA), aim: starterA.aim === 99 ? 50 : 99 });
      expect((await loadCareerSnapshot(slotA))?.playerPatches?.players.find((p) => p.id === starterA.id)?.aim).toBe(flippedAim);
      await store().resetPlayerLibrary('global');
    } finally {
      await store().deleteSaveSlot(slotA).catch(() => undefined);
      await store().deleteSaveSlot(slotB).catch(() => undefined);
      store().resetStore();
    }
  }, 60_000);
});
