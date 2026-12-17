#!/usr/bin/env node
/**
 * Observe production live rounds at 60 Hz without changing positions, routes or
 * the random stream. Default: first map of 3 seeded matches per live layout.
 *   node scripts/audit-movement-stability.mjs --report ../v370-qa/movement.json
 *   node scripts/audit-movement-stability.mjs --checkout ../v370-base --games 1 --maps haven,bind
 */
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { createServer } from 'vite';

const { values } = parseArgs({ options: {
  checkout: { type: 'string' }, report: { type: 'string' }, maps: { type: 'string' }, games: { type: 'string' }, captains: { type:'boolean' },
} });
const root = values.checkout ? resolve(values.checkout) : resolve(dirname(fileURLToPath(import.meta.url)), '..');
const games = Number(values.games ?? 3);
if (!Number.isInteger(games) || games < 1 || games > 30) throw new Error('--games must be 1–30');
const git = (args) => {
  const result = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
  if (result.status !== 0) throw new Error(result.stderr);
  return result.stdout.trim();
};
const source = { commit: git(['rev-parse', 'HEAD']), worktree: git(['status', '--porcelain']) || null };
const vite = await createServer({
  root, configFile: false, server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  optimizeDeps: { noDiscovery: true },
});
let TEAMS_BY_ID, ALL_MAP_IDS, MAPS_BY_ID, MatchSimulator, FIXED_DT, seeded;
try {
  ({ TEAMS_BY_ID } = await vite.ssrLoadModule('/src/data/index.ts'));
  ({ ALL_MAP_IDS, MAPS_BY_ID } = await vite.ssrLoadModule('/src/data/maps/index.ts'));
  ({ MatchSimulator, FIXED_DT } = await vite.ssrLoadModule('/src/engine/SimulationLoop.ts'));
  ({ createSeededRng: seeded } = await vite.ssrLoadModule('/src/engine/SeededRng.ts'));
} finally {
  await vite.close();
}
const maps = values.maps ? values.maps.split(',').map(s => s.trim()) : ALL_MAP_IDS;
if (!maps.length || new Set(maps).size !== maps.length || maps.some(id => !ALL_MAP_IDS.includes(id) || MAPS_BY_ID[id].scoreOnly)) {
  throw new Error('Select unique registered live layouts; no quick-score fallbacks.');
}
if (FIXED_DT !== 1 / 60) throw new Error('Expected the production 60 Hz fixed step');

const WINDOW = 90; // 1.5 seconds at 60 Hz
const MIN_STEP_SQ = 0.2 ** 2; // exclude float noise and facing-only jitter
const NET_SQ = 25 ** 2;
const stats = () => ({
  rounds: 0, attackWins: 0, raw: 0, directed: 0, displaced: 0, settled: 0, ended: 0, sustained: 0, timeouts: 0,
});
const totals = stats(), result = {}, samples = [], rotations=[], sustainedSamples=[];
const base = TEAMS_BY_ID.xlg;
const team = (tag, map, grade) => ({
  ...base, id: base.id + '-' + tag, shortName: base.shortName + tag, attackRating: 82, defenseRating: 82,
  mapMastery: { abyss: 82, bind: 82, corrode: 82, haven: 82, lotus: 82, summit: 82, sunset: 82, ascent: 82, [map]: 82 },
  roster: base.roster.map((p, i) => ({
    ...p, id: p.id + '-' + tag + '-' + i, aim: 82, gameSense: 82, clutch: 82, composure: 82, utility: 82, isIgl: grade!==undefined && i===0,
    ...(grade!==undefined && i===0 ? {iglCalling:grade,iglReading:grade} : {}),
    traits: ['refrag_specialist'],
  })),
});

function startTrack({ x, y }, tick) {
  const px = new Float64Array(WINDOW + 1), py = new Float64Array(WINDOW + 1);
  px[0] = x;
  py[0] = y;
  return { x, y, dx: 0, dy: 0, n: 0, turns: [], slot: 0, start: tick, px, py, incident: undefined };
}
function settle(track, key, metric) {
  if (!track?.incident) return;
  metric[key]++;
  track.incident.resolution = key;
  track.incident = undefined;
}

for (const map of maps) {
  const metric = stats();
  for (let m = 0; m < games; m++) {
    const seed = 1000 + m * 97 + map.charCodeAt(0) * 13;
    const grades=values.captains ? (m%2 ? [58,98] : [98,58]) : [];
    const sim = new MatchSimulator({
      matchId: 'bal-' + map + '-' + m, teamA: team(map + '-m' + m + 'A', map, grades[0]), teamB: team(map + '-m' + m + 'B', map, grades[1]),
      bestOf: 3, mapOrder: [map, map, map], buyPhaseDurationSec: 0, roundEndDurationSec: 0.1, rng: seeded(seed),
    });
    // TypeScript's private fields are read-only diagnostics here. Direct references
    // avoid constructing or rounding an entire HUD/replay snapshot on every tick.
    const actors = new Map();
    let ticks = 0, seen = 0, round = 0;
    const pivots = new Map();
    while (sim.bo3.currentMapIndex === 0 && sim.phase !== 'MATCH_END') {
      if (++ticks >= 200_000) throw new Error(map + '/' + m + ' exceeded first-map bound');
      sim.stepFixedTick(FIXED_DT);
      if (sim.currentMap.id !== map) throw new Error(map + ' fell back to another map');
      const action=sim.tacticalAI.midRotate;
      if(action && !pivots.has(sim.roundNumber)){
        const report={map,m,seed,round:sim.roundNumber,from:action.from,to:action.to,reason:action.reason,at:+action.at.toFixed(3),
          grade:grades[sim.attackingSide==='A'?0:1],guard:Boolean(action.guard),
          carrierReached:false,plantSite:null,won:null};
        pivots.set(sim.roundNumber,report);
        rotations.push(report);
      }
      const changed=pivots.get(sim.roundNumber);
      if(changed){
        if(sim.spikeSite) changed.plantSite=sim.spikeSite;
        const dest=sim.currentMap.siteZones.find(z=>z.site===changed.to)?.plantPoint;
        const carrier=sim.players.find(p=>p.alive&&p.hasSpike);
        if(dest && carrier && Math.hypot(carrier.position.x-dest.x,carrier.position.y-dest.y)<92)
          changed.carrierReached=true;
      }
      for (; seen < sim.roundHistory.length; seen++) {
        const played = sim.roundHistory[seen];
        const event=pivots.get(played.roundNumber);
        if(event) event.won=played.winnerSide===played.attackingSide;
        metric.rounds++;
        if (played.winnerSide === played.attackingSide) metric.attackWins++;
        if (played.reason === 'TIME_EXPIRED') metric.timeouts++;
      }
      if (round !== sim.roundNumber || (sim.phase !== 'POST_PLANT' && sim.phase !== 'LIVE_ROUND')) {
        for (const state of actors.values()) settle(state, 'ended', metric);
        actors.clear();
        round = sim.roundNumber;
        continue;
      }
      for (const p of sim.players) {
        const track = actors.get(p.playerId);
        if (!p.alive) {
          settle(track, 'ended', metric);
          actors.delete(p.playerId);
          continue;
        }
        if (!track) {
          actors.set(p.playerId, startTrack(p.position, ticks));
          continue;
        }
        const move = sim.tacticalAI.movements.get(p.playerId);
        const { x, y } = p.position;
        const dx = x - track.x, dy = y - track.y, n = dx * dx + dy * dy;
        const exempt = sim.tacticalAI.isPlayerBusyWithSpike(p.playerId) ||
          (p.holdingAngle && n < MIN_STEP_SQ && (p.microCommand === 'HOLD_ANGLE' ||
            move?.speedMultiplier === 0 || (move && move.waypointIndex >= move.waypoints.length)));
        if (n > 10 ** 2 || exempt) {
          settle(track, n > 10 ** 2 ? 'ended' : 'settled', metric);
          track.turns.length = track.n = track.slot = track.dx = track.dy = 0;
          track.start = ticks;
          track.px[0] = track.x = x;
          track.py[0] = track.y = y;
          continue;
        }
        if (track.incident && (x - track.incident.x) ** 2 + (y - track.incident.y) ** 2 >= NET_SQ) {
          settle(track, 'displaced', metric);
        }
        if (track.incident && (p.intentLabel ?? '').startsWith('脱离往返 · ') && !track.incident.directed) {
          track.incident.directed = true;
          metric.directed++;
        }
        if (n >= MIN_STEP_SQ) {
          const dot = dx * track.dx + dy * track.dy;
          if (dot < 0 && dot * dot >= 0.25 * n * track.n) {
            track.turns.push({
              at: ticks, dx: +dx.toFixed(2), dy: +dy.toFixed(2), label: p.intentLabel,
              raw: move?.rawGoal, waypoint: move?.waypoints[move.waypointIndex],
              pos: { x: +x.toFixed(1), y: +y.toFixed(1) },
            });
          }
          track.dx = dx;
          track.dy = dy;
          track.n = n;
        }
        while (track.turns[0]?.at <= ticks - WINDOW) track.turns.shift();
        track.slot = (track.slot + 1) % (WINDOW + 1);
        track.px[track.slot] = track.x = x;
        track.py[track.slot] = track.y = y;
        const tail = ticks - track.start < WINDOW ? 0 : (track.slot + 1) % (WINDOW + 1);
        const net = (x - track.px[tail]) ** 2 + (y - track.py[tail]) ** 2;
        const raw = track.turns.length >= 3 && net < NET_SQ;
        if (!track.incident && raw) {
          metric.raw++;
          track.incident = {
            map, m, seed, round, at: +sim.roundElapsedSec.toFixed(3), tick: ticks, x, y, player: p.playerId,
            side: p.teamSide === sim.attackingSide ? 'attack' : 'defense', planted: sim.spikePlanted, aiState: p.aiState,
            remaining: +sim.phaseTimeRemainingSec.toFixed(2), turns: track.turns.slice(-3),
          };
          if (samples.length < 250) samples.push(track.incident);
        } else if (track.incident && !raw && !track.turns.length) {
          settle(track, 'settled', metric);
        } else if (track.incident && raw && ticks - track.incident.tick >= WINDOW && !track.incident.sustained) {
          track.incident.sustained = true;
          metric.sustained++;
          sustainedSamples.push(track.incident);
        }
      }
    }
    for (const state of actors.values()) settle(state, 'ended', metric);
  }
  result[map] = metric;
  for (const key of Object.keys(metric)) totals[key] += metric[key];
  console.log(map, (100 * metric.attackWins / metric.rounds).toFixed(2) + '% attack', JSON.stringify(metric));
}
if (maps.length === 13 && games >= 3 && totals.rounds < 500) throw new Error('Full sample did not reach 500 rounds');
console.log('TOTAL', JSON.stringify(totals));
console.log('ROTATIONS',JSON.stringify({total:rotations.length,reach:rotations.filter(r=>r.carrierReached).length,
  plantedThere:rotations.filter(r=>r.plantSite===r.to).length,strong:rotations.filter(r=>r.grade===98).length,
  weak:rotations.filter(r=>r.grade===58).length}));
if (values.report) writeFileSync(values.report, JSON.stringify({ source,games,captains:!!values.captains,result,totals,rotations,sustainedSamples,samples }, null, 2));
