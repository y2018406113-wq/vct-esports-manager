#!/usr/bin/env node
/**
 * Task-3 offline strict audit: 7 maps x >=100 completed rounds each.
 *
 *   node scripts/verify-2d-rounds.mjs [--maps abyss,bind,haven,lotus,fracture,pearl,split]
 *                                     [--rounds 100] [--seed 20261213] [--buy-sec 10]
 *                                     [--max-matches 12] [--snapshot-every 1]
 *                                     [--report verify-2d-rounds-report.json | --no-report]
 *                                     [--static-only]
 *
 * Per map, with no silent skips (a failed map fails the run, exit code 1):
 *  - registry/layout completeness, manifest + asset wiring, side biases sum to 1;
 *  - independent base64 floor-grid decode + independent PNG decode (RGBA8):
 *    every grid-floor cell must land on an opaque PNG pixel; void-wall centroids
 *    must be grid-void; key points (spawns, plants, nav, prep, retake, post-plant)
 *    must be grid-floor and engine-walkable;
 *  - opposing spawns mutually invisible (engine LOS + independent sampling);
 *  - paths: engine findPath for spawn<->site routes, every segment re-sampled
 *    against the independent grid+polygon walkability model; nav BFS reachability
 *    over geometrically valid edges only;
 *  - live: MatchSimulator driven tick-by-tick (stepFixedTick, real FIXED_DT) for
 *    enough seeded BO3 matches to reach --rounds completed rounds on the target
 *    map. Every snapshot (default every tick) audits all 10 players — alive or
 *    dead, BUY_PHASE included — position finiteness/bounds/independent walkability,
 *    consecutive-tick movement segments, playersById mirroring, and the
 *    TacticalMap world->screen fit transform round-trip;
 *  - TacticalMap source audit: player roots pinned to world positions, container
 *    scale/offset fit, base sprite spans the 1000-unit world.
 *
 * Load project sources via Vite SSR in middleware mode.
 * No new dependencies, no browser, no network.
 */

import { createServer } from 'vite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateSync } from 'node:zlib';

// ---------------------------------------------------------------------------
// CLI + paths
// ---------------------------------------------------------------------------
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const opt = (name, fallback) => {
  const hit = argv.find((a) => a.startsWith(`--${name}=`));
  if (hit) return hit.slice(name.length + 3);
  const idx = argv.indexOf(`--${name}`);
  if (idx >= 0 && idx + 1 < argv.length && !argv[idx + 1].startsWith('--')) return argv[idx + 1];
  return fallback;
};
const AUDIT_MAPS = ['abyss', 'bind', 'haven', 'lotus', 'fracture', 'pearl', 'split'];
const mapsArg = String(opt('maps', AUDIT_MAPS.join(','))).split(',').map((s) => s.trim()).filter(Boolean);
const TARGET_ROUNDS = Number(opt('rounds', 100));
const BASE_SEED = Number(opt('seed', 20261213)) >>> 0;
const BUY_SEC = Number(opt('buy-sec', 10));
const MAX_MATCHES = Number(opt('max-matches', 12));
const SNAPSHOT_EVERY = Math.max(1, Number(opt('snapshot-every', 1)));
const STATIC_ONLY = argv.includes('--static-only');
const reportArg = opt('report', 'verify-2d-rounds-report.json');
const REPORT_PATH = argv.includes('--no-report') ? null : path.resolve(root, String(reportArg));

function failFast(msg) {
  console.error(`[verify-2d] FATAL: ${msg}`);
  process.exit(2);
}
if (!Number.isInteger(TARGET_ROUNDS) || TARGET_ROUNDS <= 0) failFast('--rounds must be a positive integer');
if (mapsArg.length === 0) failFast('--maps is empty');

// ---------------------------------------------------------------------------
const server = await createServer({
  root, configFile: false, server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true },
});
const [simLoop, nav, dataIndex] = await Promise.all([
  server.ssrLoadModule('/src/engine/SimulationLoop.ts'),
  server.ssrLoadModule('/src/engine/Navigation.ts'),
  server.ssrLoadModule('/src/data/index.ts'),
]).finally(() => server.close());
const { MatchSimulator } = simLoop;
const { MAPS_BY_ID, TEAMS_2026 } = dataIndex;
const {
  checkLineOfSight,
  findPath,
  getNavEdges,
  isPointWalkable,
  isSegmentWalkable,
} = nav;

// ---------------------------------------------------------------------------
// Independent PNG decode (8-bit RGB/RGBA, non-interlaced)
// ---------------------------------------------------------------------------
function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}
function decodePng(buf, mapId) {
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  for (let i = 0; i < 8; i++) if (buf[i] !== sig[i]) throw new Error(`${mapId}: bad PNG signature`);
  let off = 8;
  let w = 0, h = 0, bitDepth = 0, colorType = 0, interlace = 0;
  const idat = [];
  while (off + 8 <= buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString('ascii', off + 4, off + 8);
    if (type === 'IHDR') {
      w = buf.readUInt32BE(off + 8);
      h = buf.readUInt32BE(off + 12);
      bitDepth = buf[off + 16];
      colorType = buf[off + 17];
      interlace = buf[off + 20];
    } else if (type === 'IDAT') {
      idat.push(buf.subarray(off + 8, off + 8 + len));
    } else if (type === 'IEND') break;
    off += 12 + len;
  }
  if (bitDepth !== 8 || (colorType !== 2 && colorType !== 6) || interlace !== 0) {
    throw new Error(`${mapId}: unsupported PNG bitDepth=${bitDepth} colorType=${colorType} interlace=${interlace} (need 8-bit non-interlaced RGB/RGBA)`);
  }
  const bpp = colorType === 6 ? 4 : 3;
  const stride = w * bpp;
  const inflated = inflateSync(Buffer.concat(idat));
  const rgba = new Uint8Array(w * h * 4);
  const prev = new Uint8Array(stride);
  const curr = new Uint8Array(stride);
  let pos = 0;
  for (let y = 0; y < h; y++) {
    const filter = inflated[pos++];
    for (let x = 0; x < stride; x++) {
      const raw = inflated[pos++];
      const left = x >= bpp ? curr[x - bpp] : 0;
      const up = prev[x];
      const upLeft = x >= bpp ? prev[x - bpp] : 0;
      let v = raw;
      if (filter === 1) v = (raw + left) & 0xff;
      else if (filter === 2) v = (raw + up) & 0xff;
      else if (filter === 3) v = (raw + ((left + up) >> 1)) & 0xff;
      else if (filter === 4) v = (raw + paeth(left, up, upLeft)) & 0xff;
      curr[x] = v;
    }
    for (let px = 0; px < w; px++) {
      const s = px * bpp;
      const d = (y * w + px) * 4;
      rgba[d] = curr[s];
      rgba[d + 1] = curr[s + 1];
      rgba[d + 2] = curr[s + 2];
      rgba[d + 3] = bpp === 4 ? curr[s + 3] : 255;
    }
    prev.set(curr);
  }
  return { width: w, height: h, rgba };
}

// ---------------------------------------------------------------------------
// Independent grid + geometry (no engine calls)
// ---------------------------------------------------------------------------
function decodeFloorGrid(map) {
  const wg = map.walkableGrid;
  if (!wg) return null;
  const bytes = Buffer.from(wg.floorBitsBase64, 'base64');
  const res = wg.resolution;
  const data = new Uint8Array(res * res);
  for (let i = 0; i < res * res; i++) data[i] = (bytes[i >> 3] >> (i & 7)) & 1;
  return { res, data };
}
function gridBitAt(grid, coordSpace, x, y) {
  const gx = Math.floor((x / coordSpace) * grid.res);
  const gy = Math.floor((y / coordSpace) * grid.res);
  if (gx < 0 || gx >= grid.res || gy < 0 || gy >= grid.res) return 0;
  return grid.data[gy * grid.res + gx];
}
function pointOnSegmentIndep(p, a, b, tol = 1e-6) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  const t = lenSq <= 1e-18 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy)) <= tol;
}
function pointInPolygonIndep(point, polygon) {
  if (polygon.length < 3) return false;
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const pi = polygon[i], pj = polygon[j];
    if (pointOnSegmentIndep(point, pj, pi)) return true;
    if ((pi.y > point.y) !== (pj.y > point.y) && point.x < ((pj.x - pi.x) * (point.y - pi.y)) / (pj.y - pi.y) + pi.x) {
      inside = !inside;
    }
  }
  return inside;
}
function segmentsCross(a1, a2, b1, b2) {
  const orient = (p, q, r) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  const o1 = orient(a1, a2, b1), o2 = orient(a1, a2, b2), o3 = orient(b1, b2, a1), o4 = orient(b1, b2, a2);
  if (((o1 > 0 && o2 < 0) || (o1 < 0 && o2 > 0)) && ((o3 > 0 && o4 < 0) || (o3 < 0 && o4 > 0))) return true;
  if (Math.abs(o1) <= 1e-9 && pointOnSegmentIndep(b1, a1, a2)) return true;
  if (Math.abs(o2) <= 1e-9 && pointOnSegmentIndep(b2, a1, a2)) return true;
  if (Math.abs(o3) <= 1e-9 && pointOnSegmentIndep(a1, b1, b2)) return true;
  if (Math.abs(o4) <= 1e-9 && pointOnSegmentIndep(a2, b1, b2)) return true;
  return false;
}
function segmentHitsPolygon(a, b, polygon) {
  if (polygon.length < 3) return false;
  if (pointInPolygonIndep(a, polygon) || pointInPolygonIndep(b, polygon)) return true;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    if (segmentsCross(a, b, polygon[j], polygon[i])) return true;
  }
  return false;
}
class WalkModel {
  constructor(map, grid) {
    this.map = map;
    this.grid = grid;
    this.movers = [];
    this.sightBlockers = [];
    const boundsOf = (pts) => {
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const p of pts) {
        if (p.x < minX) minX = p.x;
        if (p.x > maxX) maxX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.y > maxY) maxY = p.y;
      }
      return { minX, minY, maxX, maxY };
    };
    for (const poly of map.collisionPolygons) {
      const entry = { poly, bounds: boundsOf(poly.points) };
      if (poly.blocksMovement !== false) this.movers.push(entry);
      if ((poly.blocksSight ?? poly.blocksVision) === true) this.sightBlockers.push(entry);
    }
  }
  pointWalkable(p) {
    const cs = this.map.coordinateSpace;
    if (p.x < 0 || p.x > cs || p.y < 0 || p.y > cs) return false;
    if (this.grid && gridBitAt(this.grid, cs, p.x, p.y) !== 1) return false;
    for (const e of this.movers) {
      const b = e.bounds;
      if (p.x < b.minX || p.x > b.maxX || p.y < b.minY || p.y > b.maxY) continue;
      if (pointInPolygonIndep(p, e.poly.points)) return false;
    }
    return true;
  }
  segmentWalkable(a, b, step = 2.2) {
    const dist = Math.hypot(b.x - a.x, b.y - a.y);
    const steps = Math.max(1, Math.ceil(dist / step));
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      if (!this.pointWalkable({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t })) return false;
    }
    return true;
  }
  losBlockedByWall(a, b) {
    // Independent wall test: grid-void sample or sight-blocker intersection.
    const dist = Math.hypot(b.x - a.x, b.y - a.y);
    const steps = Math.max(1, Math.ceil(dist / 2.5));
    if (this.grid) {
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        if (gridBitAt(this.grid, this.map.coordinateSpace, a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t) !== 1) return true;
      }
    }
    for (const e of this.sightBlockers) {
      const bb = e.bounds;
      if (Math.max(a.x, b.x) < bb.minX || Math.min(a.x, b.x) > bb.maxX || Math.max(a.y, b.y) < bb.minY || Math.min(a.y, b.y) > bb.maxY) continue;
      if (segmentHitsPolygon(a, b, e.poly.points)) return true;
    }
    return false;
  }
}
function centroidOf(points) {
  return {
    x: points.reduce((acc, p) => acc + p.x, 0) / points.length,
    y: points.reduce((acc, p) => acc + p.y, 0) / points.length,
  };
}
function seededRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hashStr(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
// Mirror of SimulationLoop.computeAttackingSideForRound (12 / 12 / OT alternate).
function attackingSideForRound(roundNumber, initial) {
  const opp = initial === 'A' ? 'B' : 'A';
  if (roundNumber <= 12) return initial;
  if (roundNumber <= 24) return opp;
  return (roundNumber - 25) % 2 === 0 ? initial : opp;
}

// TacticalMap fit transform (fitWorldToScreen, cameraDirector off): replicated
// exactly for the round-trip audit; source patterns are asserted separately.
const FIT = (() => {
  const vw = 800, vh = 800, pad = 12;
  const scale = Math.max(0.1, (Math.min(vw, vh) - pad * 2) / 1000);
  return { vw, vh, scale, offsetX: (vw - 1000 * scale) / 2, offsetY: (vh - 1000 * scale) / 2 };
})();

// ---------------------------------------------------------------------------
// TacticalMap source audit (render-center semantics)
// ---------------------------------------------------------------------------
function auditTacticalMapSource() {
  const failures = [];
  const file = path.join(root, 'src', 'components', 'canvas', 'TacticalMap.tsx');
  const src = fs.readFileSync(file, 'utf8');
  const need = [
    [/node\.root\.position\.set\(p\.position\.x,\s*p\.position\.y\)/, 'player root pinned to p.position (no offset)'],
    [/worldContainer\.scale\.set\(scale\)/, 'container uniform scale'],
    [/worldContainer\.position\.set\(offsetX,\s*offsetY\)/, 'container fit offset'],
    [/\(size - pad \* 2\) \/ 1000/, 'fit scale (size-2*pad)/1000'],
    [/\(width - 1000 \* scale\) \/ 2/, 'horizontal centering'],
    [/\(height - 1000 \* scale\) \/ 2/, 'vertical centering'],
    [/sprite\.width = 1000/, 'base sprite width 1000'],
    [/sprite\.height = 1000/, 'base sprite height 1000'],
    [/worldContainer\.position\.set\(camFrame\.offsetX,\s*camFrame\.offsetY\)/, 'camera-director offset path present'],
  ];
  for (const [re, label] of need) if (!re.test(src)) failures.push(`TacticalMap: missing ${label} (${re})`);
  // Player text anchors are centered: agent/handle texts must anchor 0.5 near creation.
  if (!src.includes('agentText.anchor.set(0.5)') || !src.includes('handleText.anchor.set(0.5)')) {
    failures.push('TacticalMap: player agent/handle text anchors must be 0.5 (centered)');
  }
  return failures;
}

// ---------------------------------------------------------------------------
// Static per-map audit
// ---------------------------------------------------------------------------
function auditMapStatic(mapId, manifest) {
  const failures = [];
  const stats = { notes: [] };
  const fail = (code, msg) => failures.push({ code, msg });
  const map = MAPS_BY_ID[mapId];
  if (!map) {
    fail('REGISTER', `${mapId}: missing from MAPS_BY_ID`);
    return { map: null, failures, stats, grid: null, model: null, png: null };
  }
  if (map.scoreOnly) fail('REGISTER', `${mapId}: still scoreOnly placeholder (no tactical layout wired)`);
  if (map.coordinateSpace !== 1000) fail('LAYOUT', `${mapId}: coordinateSpace ${map.coordinateSpace} !== 1000`);
  if (!map.assetPath || !map.assetPath.endsWith(`/${mapId}.png`)) fail('ASSET', `${mapId}: assetPath "${map.assetPath}" must end with /${mapId}.png`);
  const manifestPath = manifest[mapId];
  if (!manifestPath) fail('ASSET', `${mapId}: missing from public/assets/maps/manifest.json`);
  else if (manifestPath !== map.assetPath) fail('ASSET', `${mapId}: manifest "${manifestPath}" !== assetPath "${map.assetPath}"`);
  if (Math.abs(map.attackWinBias + map.defenseWinBias - 1) > 1e-6) {
    fail('LAYOUT', `${mapId}: biases must sum to 1 (${map.attackWinBias}+${map.defenseWinBias})`);
  }
  if (map.sites.length < 2) fail('LAYOUT', `${mapId}: sites ${JSON.stringify(map.sites)}`);
  const siteSet = new Set(map.sites);
  if (map.siteZones.length !== map.sites.length || map.siteZones.some((z) => !siteSet.has(z.site))) {
    fail('LAYOUT', `${mapId}: siteZones mismatch sites`);
  }
  if (map.navNodes.length < 20) fail('LAYOUT', `${mapId}: navNodes ${map.navNodes.length} < 20`);
  if (map.navEdges.length < 20) fail('LAYOUT', `${mapId}: navEdges ${map.navEdges.length} < 20`);
  if (map.collisionPolygons.length < 12) fail('LAYOUT', `${mapId}: collisionPolygons ${map.collisionPolygons.length} < 12`);
  if (!map.collisionPolygons.some((p) => (p.blocksSight ?? p.blocksVision) === true)) fail('LAYOUT', `${mapId}: no sight-blocking polygon`);
  if (!map.collisionPolygons.some((p) => (p.blocksSight ?? p.blocksVision) === false)) fail('LAYOUT', `${mapId}: no non-sight-blocking polygon`);
  if (map.smokeSpots.length < 6) fail('LAYOUT', `${mapId}: smokeSpots ${map.smokeSpots.length} < 6`);
  if (map.spawnZones.attack.defaultPositions.length !== 5) fail('LAYOUT', `${mapId}: attack spawn positions !== 5`);
  if (map.spawnZones.defense.defaultPositions.length !== 5) fail('LAYOUT', `${mapId}: defense spawn positions !== 5`);
  if (map.buyBarriers.attack.length < 2 || map.buyBarriers.defense.length < 2) fail('LAYOUT', `${mapId}: buy barriers < 2 per side`);
  if (map.buyBarriers.attackPrepSpots.length < 5 || map.buyBarriers.defensePrepSpots.length < 5) fail('LAYOUT', `${mapId}: buy prep spots < 5 per side`);

  // PNG file + independent decode.
  let png = null;
  const pngFile = path.join(root, 'public', 'assets', 'maps', `${mapId}.png`);
  if (!fs.existsSync(pngFile)) {
    fail('BITMAP', `${mapId}: PNG missing at public/assets/maps/${mapId}.png`);
  } else {
    try {
      png = decodePng(fs.readFileSync(pngFile), mapId);
      stats.png = { width: png.width, height: png.height, bytes: fs.statSync(pngFile).size };
      if (png.width !== png.height) fail('BITMAP', `${mapId}: PNG not square ${png.width}x${png.height}`);
    } catch (err) {
      fail('BITMAP', `${mapId}: PNG decode failed: ${err.message}`);
    }
  }

  // Grid decode + key points + void walls.
  const grid = decodeFloorGrid(map);
  if (!grid) fail('GRID', `${mapId}: walkableGrid missing`);
  const model = grid ? new WalkModel(map, grid) : null;
  if (grid && model) {
    const cs = map.coordinateSpace;
    const checkPt = (label, p, engineMargin) => {
      if (gridBitAt(grid, cs, p.x, p.y) !== 1) fail('GRID', `${mapId}: ${label} (${p.x},${p.y}) grid bit 0`);
      if (!model.pointWalkable(p)) fail('GRID', `${mapId}: ${label} (${p.x},${p.y}) independently unwalkable`);
      if (engineMargin !== null && !isPointWalkable(map, p, engineMargin)) {
        fail('GRID', `${mapId}: ${label} (${p.x},${p.y}) engine-unwalkable @margin${engineMargin}`);
      }
    };
    checkPt('attackerSpawn', map.attackerSpawn, 4);
    checkPt('defenderSpawn', map.defenderSpawn, 4);
    map.spawnZones.attack.defaultPositions.forEach((p, i) => checkPt(`attackSpawn[${i}]`, p, 4));
    map.spawnZones.defense.defaultPositions.forEach((p, i) => checkPt(`defenseSpawn[${i}]`, p, 4));
    for (const zone of map.siteZones) {
      checkPt(`site${zone.site}.plantPoint`, zone.plantPoint, 4);
      checkPt(`site${zone.site}.center`, zone.center, 0);
      zone.defaultPostPlantPositions.forEach((p, i) => checkPt(`site${zone.site}.postPlant[${i}]`, p, 2));
    }
    for (const node of map.navNodes) checkPt(`nav:${node.id}`, node.position, 2);
    for (const r of map.retakeNodes) {
      checkPt(`retake:${r.id}.staging`, r.stagingPosition, 2);
      checkPt(`retake:${r.id}.entry`, r.entryPosition, 2);
    }
    for (const pp of map.postPlantSpots) {
      checkPt(`postPlant:${pp.id}`, pp.position, 2);
      checkPt(`postPlant:${pp.id}.watch`, pp.watchPoint, 0);
    }
    map.buyBarriers.attackPrepSpots.forEach((s) => checkPt(`atkPrep:${s.id}`, s.position, 2));
    map.buyBarriers.defensePrepSpots.forEach((s) => checkPt(`defPrep:${s.id}`, s.position, 2));
    map.buyBarriers.attackPrepPositions.forEach((p, i) => checkPt(`atkPrepPos[${i}]`, p, 2));
    map.buyBarriers.defensePrepPositions.forEach((p, i) => checkPt(`defPrepPos[${i}]`, p, 2));
    // Smoke discs must touch walkable floor somewhere on the disc.
    for (const spot of map.smokeSpots) {
      let touches = model.pointWalkable(spot.position);
      for (let k = 0; k < 16 && !touches; k++) {
        const a = (k / 16) * Math.PI * 2;
        for (const rr of [spot.radius * 0.5, spot.radius]) {
          if (model.pointWalkable({ x: spot.position.x + Math.cos(a) * rr, y: spot.position.y + Math.sin(a) * rr })) {
            touches = true;
            break;
          }
        }
      }
      if (!touches) fail('GRID', `${mapId}: smoke ${spot.id} disc touches no walkable floor`);
    }
    // Void walls sit on grid-void cells.
    let voidCount = 0;
    for (const poly of map.collisionPolygons) {
      if (!poly.id.includes('-void-')) continue;
      voidCount++;
      const c = centroidOf(poly.points);
      if (gridBitAt(grid, cs, c.x, c.y) !== 0) fail('COLLISION', `${mapId}: void wall ${poly.id} centroid grid bit 1`);
      if (model.pointWalkable(c)) fail('COLLISION', `${mapId}: void wall ${poly.id} centroid independently walkable`);
    }
    // Every movement-blocking polygon centroid must be unwalkable overall.
    for (const poly of map.collisionPolygons) {
      if (poly.blocksMovement === false) continue;
      const c = centroidOf(poly.points);
      if (model.pointWalkable(c)) fail('COLLISION', `${mapId}: blocker ${poly.id} centroid independently walkable`);
    }
    stats.voidWalls = voidCount;
    // Bitmap superset rule: every grid-floor cell center must be opaque in the PNG.
    if (png) {
      let floorCells = 0;
      let missing = 0;
      const examples = [];
      const { res, data } = grid;
      for (let gy = 0; gy < res; gy++) {
        for (let gx = 0; gx < res; gx++) {
          if (data[gy * res + gx] !== 1) continue;
          floorCells++;
          const wx = ((gx + 0.5) / res) * cs;
          const wy = ((gy + 0.5) / res) * cs;
          const px = Math.min(png.width - 1, Math.floor((wx / cs) * png.width));
          const py = Math.min(png.height - 1, Math.floor((wy / cs) * png.height));
          if (png.rgba[(py * png.width + px) * 4 + 3] === 0) {
            missing++;
            if (examples.length < 5) examples.push(`cell(${gx},${gy}) world(${wx.toFixed(1)},${wy.toFixed(1)})`);
          }
        }
      }
      stats.gridFloorCells = floorCells;
      stats.pngTransparentOnFloor = missing;
      if (missing > 0) fail('BITMAP', `${mapId}: ${missing}/${floorCells} grid-floor cells transparent in PNG, first: ${examples.join('; ')}`);
      jsonSafe(stats);
    }

    // Spawn mutual invisibility: engine + independent must agree it is blocked.
    const atkPts = [...map.spawnZones.attack.defaultPositions, map.attackerSpawn];
    const defPts = [...map.spawnZones.defense.defaultPositions, map.defenderSpawn];
    let clearPairs = 0;
    const clearExamples = [];
    for (const a of atkPts) {
      for (const d of defPts) {
        const engineClear = checkLineOfSight(map, a, d) === 'clear';
        const indepClear = !model.losBlockedByWall(a, d);
        if (engineClear || indepClear) {
          clearPairs++;
          if (clearExamples.length < 5) {
            clearExamples.push(`atk(${a.x},${a.y})->def(${d.x},${d.y}) engine=${engineClear ? 'CLEAR' : 'blocked'} indep=${indepClear ? 'CLEAR' : 'blocked'}`);
          }
        }
        if (engineClear !== indepClear) {
          fail('LOS', `${mapId}: LOS disagreement atk(${a.x},${a.y})->def(${d.x},${d.y}) engineClear=${engineClear} indepClear=${indepClear}`);
        }
      }
    }
    if (clearPairs > 0) fail('LOS', `${mapId}: ${clearPairs} spawn pairs can see each other: ${clearExamples.join('; ')}`);

    // Paths: engine routes re-sampled independently; valid-edge BFS reachability.
    const routePairs = [
      ['atkSpawn->defSpawn', map.attackerSpawn, map.defenderSpawn],
      ...map.siteZones.map((z) => [`atkSpawn->site${z.site}`, map.attackerSpawn, z.plantPoint]),
      ...map.siteZones.map((z) => [`defSpawn->site${z.site}`, map.defenderSpawn, z.plantPoint]),
    ];
    for (const [label, from, to] of routePairs) {
      const pts = findPath(map, from, to, { margin: 0 });
      if (pts.length < 2) {
        fail('PATH', `${mapId}: ${label} findPath returned ${pts.length} points`);
        continue;
      }
      for (let i = 1; i < pts.length; i++) {
        if (!isSegmentWalkable(map, pts[i - 1], pts[i], 0)) {
          fail('PATH', `${mapId}: ${label} segment ${i - 1}->${i} engine-unwalkable`);
        }
        if (!model.segmentWalkable(pts[i - 1], pts[i])) {
          fail('PATH', `${mapId}: ${label} segment ${i - 1}->${i} independently unwalkable`);
        }
      }
    }
    const edges = getNavEdges(map);
    let validEdges = 0;
    const nodeById = new Map(map.navNodes.map((n) => [n.id, n]));
    const adj = new Map();
    for (const e of edges) {
      const a = nodeById.get(e.from);
      const b = nodeById.get(e.to);
      if (!a || !b) {
        fail('PATH', `${mapId}: navEdge references unknown node ${e.from}->${e.to}`);
        continue;
      }
      if (model.segmentWalkable(a.position, b.position)) {
        validEdges++;
        if (!adj.has(e.from)) adj.set(e.from, new Set());
        if (!adj.has(e.to)) adj.set(e.to, new Set());
        adj.get(e.from).add(e.to);
        adj.get(e.to).add(e.from);
      }
    }
    stats.navEdgesTotal = edges.length;
    stats.navEdgesValid = validEdges;
    const starts = map.navNodes.filter((n) => n.zone === 'AttackerSpawn').map((n) => n.id);
    const seen = new Set(starts);
    const queue = [...starts];
    while (queue.length) {
      const cur = queue.pop();
      for (const nb of adj.get(cur) ?? []) {
        if (!seen.has(nb)) {
          seen.add(nb);
          queue.push(nb);
        }
      }
    }
    for (const site of map.sites) {
      if (![...seen].some((id) => nodeById.get(id)?.zone === site)) {
        fail('PATH', `${mapId}: valid-edge BFS from AttackerSpawn cannot reach zone ${site}`);
      }
    }
    if (![...seen].some((id) => nodeById.get(id)?.zone === 'DefenderSpawn')) {
      fail('PATH', `${mapId}: valid-edge BFS cannot reach DefenderSpawn`);
    }
  }
  return { map, failures, stats, grid, model, png };
}
function jsonSafe(obj) {
  return obj;
}

// ---------------------------------------------------------------------------
// Live per-map audit
// ---------------------------------------------------------------------------
function auditMapLive(mapId, model, teams) {
  const map = MAPS_BY_ID[mapId];
  const started = Date.now();
  const failures = [];
  const fail = (code, msg, ctx) => {
    if (failures.length < 25) failures.push({ code, msg, ...ctx });
  };
  let totalViolations = 0;
  const countFail = (code, msg, ctx) => {
    totalViolations++;
    fail(code, msg, ctx);
  };

  const fillers = AUDIT_MAPS.filter((f) => f !== mapId && !MAPS_BY_ID[f]?.scoreOnly).slice(0, 2);
  let roundsDone = 0;
  let atkRoundsWon = 0;
  let defRoundsWon = 0;
  let matches = 0;
  let ticks = 0;
  let samples = 0;
  let pointsChecked = 0;
  let segmentsChecked = 0;
  let deathsObserved = 0;
  let engineAgreements = 0;
  let engineDisagreements = 0;
  const teamsUsed = [];

  for (let mi = 0; mi < MAX_MATCHES && roundsDone < TARGET_ROUNDS; mi++) {
    const teamA = teams[(mi * 2) % teams.length];
    const teamB = teams[(mi * 2 + 1) % teams.length];
    teamsUsed.push(`${teamA.id} vs ${teamB.id}`);
    const seed = (BASE_SEED + mi * 1000003 + hashStr(mapId)) >>> 0;
    const startingSide = mi % 2 === 0 ? 'A' : 'B';
    const sim = new MatchSimulator({
      matchId: `verify2d-${mapId}-${mi}-${seed}`,
      teamA,
      teamB,
      bestOf: 3,
      mapOrder: [mapId, fillers[0], fillers[1]],
      mapDrafts: [
        { mapId, startingAttackSide: startingSide },
        { mapId: fillers[0], startingAttackSide: 'A' },
        { mapId: fillers[1], startingAttackSide: 'B' },
      ],
      buyPhaseDurationSec: BUY_SEC,
      roundEndDurationSec: 0.5,
      rng: seededRng(seed),
    });
    matches++;
    const prevById = new Map();
    let prevRound = -1;
    let countedHistory = 0;
    let guard = 0;
    const MAX_TICKS_PER_MATCH = 2_000_000;
    while (guard++ < MAX_TICKS_PER_MATCH) {
      sim.stepFixedTick();
      ticks++;
      const snap = sim.getSnapshot();
      // The tick that crosses into the next map (or MATCH_END teardown) belongs to
      // the successor map; stop before auditing it against this map's collision.
      if (snap.map.id !== mapId || snap.bo3.currentMapIndex > 0 || snap.phase === 'MATCH_END') break;
      if (ticks % SNAPSHOT_EVERY !== 0) continue;
      samples++;
      if (snap.round.roundNumber !== prevRound) {
        prevById.clear();
        countedHistory = snap.round.roundHistory.length;
        prevRound = snap.round.roundNumber;
      }
      // Newly recorded rounds on this map: split attack/defense wins.
      const hist = snap.round.roundHistory;
      // roundHistory only grows within a map; count entries not yet accounted.
      // (Entries from earlier maps would also appear, so gate on mapScoreRecords timing:
      // we stop at map end, and history before this map is empty because target is map 1.)
      for (let hi = countedHistory; hi < hist.length; hi++) {
        const entry = hist[hi];
        const atkSide = entry.attackingSide ?? attackingSideForRound(entry.roundNumber, snap.initialAttackingSide);
        if (entry.winnerSide === atkSide) atkRoundsWon++;
        else defRoundsWon++;
      }
      countedHistory = hist.length;

      if (snap.players.length !== 10) {
        countFail('SIM', `${mapId}: expected 10 players got ${snap.players.length}`, {
          match: mi, round: snap.round.roundNumber, tick: ticks, phase: snap.phase,
        });
        continue;
      }
      for (const p of snap.players) {
        pointsChecked++;
        const ctxBase = { match: mi, seed, round: snap.round.roundNumber, tick: ticks, phase: snap.phase, playerId: p.playerId, agentId: p.agentId, alive: p.alive };
        if (!Number.isFinite(p.position.x) || !Number.isFinite(p.position.y)) {
          countFail('POSITION', `${mapId}: non-finite position`, { ...ctxBase, pos: p.position });
          continue;
        }
        if (p.position.x < 0 || p.position.x > 1000 || p.position.y < 0 || p.position.y > 1000) {
          countFail('POSITION', `${mapId}: out-of-bounds position (${p.position.x},${p.position.y})`, { ...ctxBase, pos: { ...p.position } });
        }
        if (!model.pointWalkable(p.position)) {
          countFail('POSITION', `${mapId}: unwalkable position (${p.position.x.toFixed(2)},${p.position.y.toFixed(2)})`, { ...ctxBase, pos: { ...p.position } });
        }
        // Engine agreement spot-check (independent model is authoritative every tick).
        if ((ticks + pointsChecked) % 10 === 0) {
          const engineWalk = isPointWalkable(map, p.position, 0);
          const indepWalk = model.pointWalkable(p.position);
          if (engineWalk === indepWalk) engineAgreements++;
          else {
            engineDisagreements++;
            countFail('POSITION', `${mapId}: engine/independent walkability disagree`, { ...ctxBase, pos: { ...p.position }, engineWalk, indepWalk });
          }
        }
        // playersById mirror + render round-trip.
        const mirrored = snap.playersById[p.playerId];
        if (!mirrored || mirrored.position.x !== p.position.x || mirrored.position.y !== p.position.y) {
          countFail('RENDER', `${mapId}: playersById does not mirror players`, ctxBase);
        }
        const sx = FIT.offsetX + p.position.x * FIT.scale;
        const sy = FIT.offsetY + p.position.y * FIT.scale;
        if (sx < 0 || sx > FIT.vw || sy < 0 || sy > FIT.vh) {
          countFail('RENDER', `${mapId}: screen center outside viewport (${sx.toFixed(1)},${sy.toFixed(1)})`, { ...ctxBase, pos: { ...p.position } });
        }
        const backX = (sx - FIT.offsetX) / FIT.scale;
        const backY = (sy - FIT.offsetY) / FIT.scale;
        if (Math.abs(backX - p.position.x) > 1e-9 || Math.abs(backY - p.position.y) > 1e-9) {
          countFail('RENDER', `${mapId}: fit round-trip error`, { ...ctxBase, pos: { ...p.position }, back: { x: backX, y: backY } });
        }
        // Consecutive movement segment.
        const prev = prevById.get(p.playerId);
        if (prev && prev.round === snap.round.roundNumber) {
          segmentsChecked++;
          if (!model.segmentWalkable(prev.pos, p.position)) {
            countFail('SEGMENT', `${mapId}: movement segment blocked`, {
              ...ctxBase,
              from: { ...prev.pos },
              to: { ...p.position },
              prevPhase: prev.phase,
              prevAlive: prev.alive,
            });
          }
        }
        if (prev && prev.alive && !p.alive && prev.round === snap.round.roundNumber) deathsObserved++;
        prevById.set(p.playerId, { pos: { x: p.position.x, y: p.position.y }, round: snap.round.roundNumber, phase: snap.phase, alive: p.alive });
      }
      if (snap.phase === 'MATCH_END') break;
    }
    const endSnap = sim.getSnapshot();
    const record = endSnap.mapScoreRecords.find((r) => r.mapId === mapId);
    if (!record) {
      countFail('SIM', `${mapId}: match ${mi} ended without a score record for the target map`, { match: mi, seed });
    } else {
      roundsDone += record.teamAScore + record.teamBScore;
    }
    if (guard >= MAX_TICKS_PER_MATCH) {
      countFail('SIM', `${mapId}: match ${mi} exceeded tick guard`, { match: mi, seed });
    }
  }

  if (roundsDone < TARGET_ROUNDS) {
    countFail('SIM', `${mapId}: only ${roundsDone}/${TARGET_ROUNDS} rounds after ${matches} matches (max ${MAX_MATCHES})`, {});
  }
  const elapsedMs = Date.now() - started;
  return {
    mapId,
    rounds: roundsDone,
    targetRounds: TARGET_ROUNDS,
    atkRoundsWon,
    defRoundsWon,
    matches,
    teamsUsed,
    ticks,
    samples,
    snapshotEvery: SNAPSHOT_EVERY,
    pointsChecked,
    segmentsChecked,
    deathsObserved,
    engineAgreements,
    engineDisagreements,
    totalViolations,
    elapsedMs,
    failures,
  };
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------
function main() {
  const runStarted = Date.now();
  console.log(`[verify-2d] maps=${mapsArg.join(',')} rounds>=${TARGET_ROUNDS} seed=${BASE_SEED} buySec=${BUY_SEC} snapshotEvery=${SNAPSHOT_EVERY}`);
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'public', 'assets', 'maps', 'manifest.json'), 'utf8'));
  const teams = TEAMS_2026.filter((t) => Array.isArray(t.roster) && t.roster.length >= 5);
  if (teams.length < 2) failFast('need at least 2 teams with 5-player rosters');

  const tacticalFailures = auditTacticalMapSource();
  const results = [];
  let anyFail = tacticalFailures.length > 0;
  if (tacticalFailures.length) {
    console.log(`[verify-2d] TacticalMap source: FAIL (${tacticalFailures.length})`);
    for (const f of tacticalFailures) console.log(`  - ${f}`);
  } else {
    console.log('[verify-2d] TacticalMap source: PASS (root=world pos, fit scale/offset, sprite 1000x1000)');
  }

  for (const mapId of mapsArg) {
    const t0 = Date.now();
    const { failures: staticFailures, stats, model } = auditMapStatic(mapId, manifest);
    let live = null;
    let liveFailures = [];
    if (!STATIC_ONLY && model && staticFailures.filter((f) => f.code === 'REGISTER' || f.code === 'BITMAP').length === 0) {
      live = auditMapLive(mapId, model, teams);
      liveFailures = live.failures.map((f) => ({ code: f.code, msg: f.msg }));
      if (live.totalViolations > 0) {
        // Keep full first-examples from live in the report; console shows head.
      }
    } else if (!STATIC_ONLY) {
      liveFailures = [{ code: 'SIM', msg: `${mapId}: live audit skipped because static registration/bitmap gates failed (not counted as pass)` }];
    }
    const mapFailures = [...staticFailures, ...liveFailures];
    const passed = mapFailures.length === 0 && (STATIC_ONLY || (live !== null && live.rounds >= TARGET_ROUNDS));
    if (!passed) anyFail = true;
    const row = {
      mapId,
      passed,
      staticFailures,
      liveFailures,
      stats,
      live: live
        ? {
            rounds: live.rounds,
            targetRounds: live.targetRounds,
            atkRoundsWon: live.atkRoundsWon,
            defRoundsWon: live.defRoundsWon,
            matches: live.matches,
            teamsUsed: live.teamsUsed,
            ticks: live.ticks,
            samples: live.samples,
            snapshotEvery: live.snapshotEvery,
            pointsChecked: live.pointsChecked,
            segmentsChecked: live.segmentsChecked,
            deathsObserved: live.deathsObserved,
            engineAgreements: live.engineAgreements,
            engineDisagreements: live.engineDisagreements,
            totalViolations: live.totalViolations,
            elapsedMs: live.elapsedMs,
            firstFailures: live.failures.slice(0, 10),
          }
        : null,
      elapsedMs: Date.now() - t0,
    };
    results.push(row);
    const liveSummary = live
      ? `rounds=${live.rounds}/${TARGET_ROUNDS} atkWins=${live.atkRoundsWon} defWins=${live.defRoundsWon} matches=${live.matches} ticks=${live.ticks} samples=${live.samples} points=${live.pointsChecked} segs=${live.segmentsChecked} deaths=${live.deathsObserved} viol=${live.totalViolations} ${live.elapsedMs}ms`
      : STATIC_ONLY
        ? 'static-only'
        : 'live=blocked-by-static';
    console.log(
      `[verify-2d] ${passed ? 'PASS' : 'FAIL'} ${mapId.padEnd(9)} staticFailures=${staticFailures.length} liveFailures=${liveFailures.length} | ${liveSummary} | png=${stats.png ? `${stats.png.width}x${stats.png.height}` : 'n/a'} gridFloor=${stats.gridFloorCells ?? 'n/a'} pngTransparentOnFloor=${stats.pngTransparentOnFloor ?? 'n/a'} navValid=${stats.navEdgesValid ?? 'n/a'}/${stats.navEdgesTotal ?? 'n/a'}`,
    );
    for (const f of mapFailures.slice(0, 12)) console.log(`  - [${f.code}] ${f.msg}`);
    if (mapFailures.length > 12) console.log(`  - ... +${mapFailures.length - 12} more (see report JSON)`);
    if (live && live.failures.length) {
      console.log(`  first live examples: ${JSON.stringify(live.failures.slice(0, 3))}`);
    }
  }

  const report = {
    generatedAt: new Date().toISOString(),
    maps: mapsArg,
    targetRounds: TARGET_ROUNDS,
    baseSeed: BASE_SEED,
    buySec: BUY_SEC,
    snapshotEvery: SNAPSHOT_EVERY,
    staticOnly: STATIC_ONLY,
    tacticalMapSourceFailures: tacticalFailures,
    results,
    totalMs: Date.now() - runStarted,
    verdict: anyFail ? 'FAIL' : 'PASS',
  };
  if (REPORT_PATH) {
    fs.writeFileSync(REPORT_PATH, JSON.stringify(report, null, 2), 'utf8');
    console.log(`[verify-2d] report written: ${REPORT_PATH}`);
  }
  console.log(`[verify-2d] VERDICT: ${anyFail ? 'FAIL' : 'PASS'} (${((Date.now() - runStarted) / 1000).toFixed(1)}s)`);
  process.exit(anyFail ? 1 : 0);
}

try {
  main();
} catch (err) {
  console.error('[verify-2d] crashed:', err);
  process.exit(2);
}
