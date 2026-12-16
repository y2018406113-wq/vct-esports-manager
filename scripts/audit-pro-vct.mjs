#!/usr/bin/env node
/**
 * Opt-in V3.6 audit of real 60 Hz rounds. Does not import test-only hooks,
 * alter the rules, or ship in the application bundle.
 *
 *   node scripts/audit-pro-vct.mjs --report ../v360-qa/pro-vct.json
 *   node scripts/audit-pro-vct.mjs --checkout ../v360-pro-vct-realism --report ../v360-qa/candidate.json
 *   node scripts/audit-pro-vct.mjs --maps abyss,bind --games 1
 *   node scripts/audit-pro-vct.mjs --checkout ../v360-pro-vct-realism --profile pro --report ../v360-qa/pro-contact.json
 *
 * Each match uses the tracked first-map balance fixture and no coach actions.
 * The 3 incumbent seeds are retained; the next 2 use the same fixed formula.
 * Partial runs cannot stand in for the default 13-map, >=1,000-round audit.
 * The separate pro sample mirrors unchanged Team Liquid lineups (nAts and
 * his actual lurker trait) on predeclared Ascent, Bind, Haven and Split,
 * twice each, with a separate seed namespace. No spawns or events are set up.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { createServer } from 'vite';

const { values } = parseArgs({options: {
  maps: { type: 'string' }, games: { type: 'string' }, matches: { type: 'string' }, report: { type: 'string' },
  checkout: { type: 'string' }, profile: { type: 'string', default: 'balance' },
  'skip-international': { type: 'boolean', default: false },
}});
const root = values.checkout
  ? resolve(values.checkout)
  : resolve(dirname(fileURLToPath(import.meta.url)), '..');
if (!existsSync(resolve(root, 'src/engine/SimulationLoop.ts'))) throw new Error('--checkout must point to this game repo');
function sourceState() {
  const git = (args) => {
    const result = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
    if (result.status !== 0) throw new Error('Run the audit from a readable Git checkout.');
    return result.stdout.trim();
  };
  return { commit: git(['rev-parse', 'HEAD']), worktree: git(['status', '--porcelain']) || null };
}
const source = sourceState();
if (values.matches !== undefined && values.games !== undefined) throw new Error('Use --games or --matches, not both.');
if (values.profile !== 'balance' && values.profile !== 'pro') throw new Error('--profile must be balance or pro');
const proProfile = values.profile === 'pro';
const numMatches = Number(values.games ?? values.matches ?? (proProfile ? '2' : '5'));
if (!Number.isSafeInteger(numMatches) || numMatches < 1 || numMatches > 30) {
  throw new Error('--games must be 1–30');
}

const vite = await createServer({
  root, configFile: false, server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  optimizeDeps: { noDiscovery: true },
});
let TEAMS_BY_ID, ALL_MAP_IDS, MAPS_BY_ID, FIXED_DT, MatchSimulator, specials;
try {
  ({ TEAMS_BY_ID } = await vite.ssrLoadModule('/src/data/index.ts'));
  ({ ALL_MAP_IDS, MAPS_BY_ID } = await vite.ssrLoadModule('/src/data/maps/index.ts'));
  ({ FIXED_DT, MatchSimulator } = await vite.ssrLoadModule('/src/engine/SimulationLoop.ts'));
  if (existsSync(resolve(root, 'src/engine/RoundSpecials.ts'))) {
    specials = await vite.ssrLoadModule('/src/engine/RoundSpecials.ts');
  }
} finally {
  await vite.close();
}
// Published compact/site-split, two-lane/no-mid, 3-site and narrow-connector
// layouts, respectively. This schedule is fixed before any match is played.
const proSchedule = ['ascent','bind','haven','split'];
const maps = values.maps ? values.maps.split(',').map(s => s.trim()) : proProfile ? proSchedule : [...ALL_MAP_IDS];
if (!maps.length || new Set(maps).size !== maps.length ||
    maps.some(id => !ALL_MAP_IDS.includes(id) || MAPS_BY_ID[id].scoreOnly)) {
  throw new Error('Select unique registered live layouts; no score-only fallbacks.');
}
if (FIXED_DT !== 1 / 60) throw new Error('Expected the live engine to step at 60 Hz.');

// Intentionally matches src/engine/assertBalancedMaps.ts, including the
// original match/roster IDs and order of the symmetric team's input.
function fixture(mapId, m, profile = 'balance') {
  if (profile === 'pro') return proFixture(mapId, m);
  const base = TEAMS_BY_ID.xlg;
  const team = tag => ({
    ...base, id: `${base.id}-${tag}`, shortName: `${base.shortName}${tag}`,
    attackRating: 82, defenseRating: 82,
    mapMastery: { abyss: 82, bind: 82, corrode: 82, haven: 82, lotus: 82, summit: 82, sunset: 82, ascent: 82, [mapId]: 82 },
    roster: base.roster.map((p, i) => ({
      ...p, id: `${p.id}-${tag}-${i}`, aim: 82, gameSense: 82, clutch: 82, composure: 82, utility: 82, isIgl: false,
      traits: ['refrag_specialist'],
    })),
  });
  const seed = 1000 + m * 97 + mapId.charCodeAt(0) * 13;
  return {
    seed, options: {
      matchId: `bal-${mapId}-${m}`, teamA: team(`${mapId}-m${m}A`), teamB: team(`${mapId}-m${m}B`),
      bestOf: 3, mapOrder: [mapId, mapId, mapId], buyPhaseDurationSec: 0, roundEndDurationSec: 0.1,
      rng: seeded(seed),
    },
  };
}

function proFixture(mapId, m) {
  const base = TEAMS_BY_ID.tl;
  if (!base?.roster.some(p => p.id.split(':p:').at(-1) === 'tl-nats' && p.traits.includes('lurker'))) {
    throw new Error('Expected the real Team Liquid roster with nAts registered as a lurker.');
  }
  const team = side => {
    const copy = structuredClone(base);
    copy.id = 'audit-pro-tl-' + side;
    copy.shortName = base.shortName + '-' + side;
    const registered = [...copy.roster, ...(copy.reserves ?? [])];
    const ids = new Map(registered.map(p => [p.id, copy.id + ':p:' + p.id.split(':p:').at(-1)]));
    if (copy.designatedIglId) copy.designatedIglId = ids.get(copy.designatedIglId);
    for (const preset of Object.values(copy.mapAgentPresets ?? {})) {
      for (const [previous, agent] of Object.entries(preset)) {
        if (!ids.has(previous)) continue;
        preset[ids.get(previous)] = agent;
        delete preset[previous];
      }
    }
    // Distinct runtime IDs; canonical suffix keeps real identity and its
    // style priors. Team/player ratings, traits, roles, agents and IGL are unchanged.
    for (const p of registered) {
      p.id = ids.get(p.id);
      p.teamId = copy.id;
    }
    return copy;
  };
  const seed = 20261217 + ALL_MAP_IDS.indexOf(mapId) * 1009 + m * 131;
  return { seed, options: {
    matchId: `pro-tl-${mapId}-${m}`, teamA: team('A'), teamB: team('B'),
    bestOf: 3, mapOrder: [mapId, mapId, mapId], buyPhaseDurationSec: 0, roundEndDurationSec: 0.1,
    rng: seeded(seed),
  }};
}

function seeded(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const maxTicks = 200_000; // same whole-first-map guard as the incumbent gate
const noOverrides = Object.freeze({}); // separate international run below
const num = x => Number.isFinite(x) ? x : null;
const copy = x => x == null ? null : structuredClone(x);
const count = (rows, accept) => rows.filter(accept).length;
const eventFields = ['attempts', 'setups', 'scanned', 'cleared', 'passes', 'shots', 'hits', 'kills', 'multiKills', 'counterKills'];

function buyFrame(snap) {
  return ['A', 'B'].map(side => {
    const economy = side === 'A' ? snap.round.teamAEconomy : snap.round.teamBEconomy;
    return {
      side, tier: economy?.buyTier ?? null, strategy: economy?.buyStrategy ?? null,
      totalSpent: num(economy?.totalSpent), counterBuy: copy(economy?.counterBuy),
      loadouts: snap.players.filter(p => p.teamSide === side).map(p => ({
        playerId: p.playerId, weaponId: p.weaponId, primaryWeaponId: p.buyDetail?.primaryWeaponId ?? null,
        startingCredits: num(p.buyDetail?.startingCredits), weaponSpent: num(p.buyDetail?.weaponSpent),
        armorTier: p.buyDetail?.armorTier ?? null, counterBuy: copy(p.buyDetail?.counterBuy),
      })),
    };
  });
}

function runFirstMap(mapId, trialIndex, overrides = noOverrides, endAfterRounds = null, profile = 'balance') {
  const { seed, options } = fixture(mapId, trialIndex, profile);
  const sim = new MatchSimulator({ ...options, ...overrides });
  const rounds = new Map();
  let phase = 'BUY_PHASE', ticks = 0, firstMapComplete = false, finished = 0;
  let offAngleStats = null, terminalScore = null, commentaryWindowMisses = 0;
  // Per-trial dedupe. Event IDs are local to a match, and a revival can produce
  // another kill with the same victim ID (do not dedupe by player pair).
  const seenLogs = new Set();
  let lastLog = null;

  function getRound(n) {
    let round = rounds.get(n);
    if (!round) {
      round = { n, history: null, startBuy: null, plant: null,
        endSpike: null, halftime: null, firstDeath: null, defuseStarts: [], openingPressure: null,
        kills: [], killIds: new Set(), commentary: [], currentDefuser: null,
      };
      rounds.set(n, round);
    }
    return round;
  }

  function observe(s) {
    // This is the production fixed-step replay observer. Unlike the HUD
    // snapshot it exposes the unrounded clock, including the terminal frame.
    if (s.bo3.currentMapIndex !== 0) return;
    phase = s.phase;
    const r = s.round;
    const record = getRound(r.roundNumber);
    record.halftime ??= r.half;
    if (!record.firstDeath) {
      const dead = s.players.find(p => !p.alive);
      if (dead) record.firstDeath = { playerId: dead.playerId, atSec: r.roundElapsedSec };
    }
    for (const k of s.killFeed) {
      if (k.roundNumber !== record.n || record.killIds.has(k.id)) continue;
      record.killIds.add(k.id);
      record.kills.push({id: k.id, atSec: k.timestampSec, killerId: k.killerId, victimId: k.victimId,
        side: k.killerSide, weaponId: k.weaponId, headshot: k.headshot, firstBlood: k.isFirstBlood ?? false});
    }
    if (r.spikePlanted && !record.plant) {
      record.plant = { site: r.spikeSite ?? null, atSec: r.roundElapsedSec, timerSec: r.spikeTimerSec, position: copy(r.spikePosition) };
    }
    const defuser = r.defusingPlayerId;
    if (defuser && defuser !== record.currentDefuser) {
      record.defuseStarts.push({ playerId: defuser, atSec: r.roundElapsedSec,
        timerSec: r.spikeTimerSec, isFake: r.isFakeDefuse ?? false, progress: r.defuseProgress ?? null });
    }
    record.currentDefuser = defuser;
    if (s.phase === 'ROUND_END' && !record.endSpike) {
      record.endSpike = { observed: true, planted: r.spikePlanted, timerSec: r.spikeTimerSec,
        roundSec: r.roundElapsedSec, aliveA: count(s.players, p => p.alive && p.teamSide === 'A'),
        aliveB: count(s.players, p => p.alive && p.teamSide === 'B') };
    }
  }

  function inspect(s) {
    phase = s.phase;
    if (s.bo3.currentMapIndex !== 0 || s.phase === 'MATCH_END') {
      firstMapComplete = true;
      return;
    }
    if (s.map.id !== mapId || s.map.scoreOnly) throw new Error(`${mapId} fell back to another layout`);
    const r = s.round;
    for (const entry of r.roundHistory.slice(Math.max(0, finished - 1))) {
      const record = getRound(entry.roundNumber);
      if (!record.history) finished++;
      // A recovery performed *during* ROUND_END can amend this history row.
      record.history = copy(entry);
    }
    const record = getRound(r.roundNumber);
    if (s.phase === 'LIVE_ROUND') {
      // BUY may be followed by a final marker reconciliation at barrier drop.
      record.startBuy ??= buyFrame(s);
      record.openingPressure ??= copy(s.internationalPressure);
    }
    if (record.plant && r.spikeSite) record.plant.site = r.spikeSite;
    if (s.phase === 'ROUND_END') {
      offAngleStats = typeof sim.getOffAngleStats === 'function' ? copy(sim.getOffAngleStats()) : null;
      terminalScore = [s.teamARounds, s.teamBRounds];
    }
    // Commentary is a capped UI stream; merge read-only snapshots so one
    // busy round is not truncated. If the previous cursor has already fallen
    // out of the full buffer, disclose that as a non-zero gap.
    if (s.commentaryFeed.length >= 40 && lastLog && !s.commentaryFeed.some(e => e.id === lastLog)) {
      commentaryWindowMisses++;
    }
    for (const e of s.commentaryFeed) {
      if (!seenLogs.has(e.id)) {
        seenLogs.add(e.id);
        rounds.get(e.roundNumber)?.commentary.push({ id: e.id, atSec: e.timestampSec, category: e.category, text: e.text });
      }
    }
    if (s.commentaryFeed[0]) lastLog = s.commentaryFeed[0].id;
  }

  inspect(sim.getSnapshot());
  while (!firstMapComplete && ticks < maxTicks && (endAfterRounds == null || finished < endAfterRounds)) {
    const prev = phase;
    sim.step(FIXED_DT, observe);
    ticks++;
    if (phase !== prev || phase !== 'LIVE_ROUND' && phase !== 'POST_PLANT' || ticks % 60 === 0) inspect(sim.getSnapshot());
  }
  const rows = [...rounds.values()].filter(r => r.history).map(({killIds, currentDefuser, ...record}) => record);
  return { matchId: overrides.matchId ?? options.matchId, seed, trialIndex, ticks, firstMapComplete, terminalScore,
    offAngleStats, commentaryWindowMisses, rounds: rows };
}

const isPlant = r => r.plant !== null;
const exactZero = r => r.endSpike?.observed && r.endSpike.timerSec === 0;
const withSpecial = (r, key) => typeof specials?.[key] === 'string' &&
  r.commentary.some(e => e.text.includes(specials[key]));
const actualCounters = r => (r.startBuy ?? []).filter(b => b.counterBuy !== null).map(b => {
  const marker = b.counterBuy;
  const claimed = typeof marker.purchased === 'string';
  const player = claimed ? b.loadouts.find(p => p.playerId === marker.purchased) : null;
  return { side: b.side, window: marker.window, weaponId: marker.weaponId,
    bought: !!player && player.counterBuy === marker.window && player.weaponId === marker.weaponId,
    claimed,
  };
});

function ecoStackDenominator(trials) {
  let eligible = 0;
  for (const trial of trials) {
    for (const row of trial.rounds) {
      if (row.n !== 2 && row.n !== 14) continue;
      const h = row.history;
      const defendTier = h.attackingSide === 'A' ? h.teamBBuyTier : h.teamABuyTier;
      const pistol = trial.rounds.find(r => r.n === row.n - 1);
      if (pistol?.history.winnerSide === h.attackingSide && defendTier === 'Eco') eligible++;
    }
  }
  return eligible;
}

function summarize(trials) {
  const rows = trials.flatMap(t => t.rounds);
  const anyDetonation = rows.filter(r => r.history.reason === 'SPIKE_DETONATED');
  const defused = rows.filter(r => r.history.reason === 'SPIKE_DEFUSED');
  const attacks = count(rows, r => r.history.winnerSide === r.history.attackingSide);
  const planted = count(rows, isPlant);
  const timeouts = count(rows, r => r.history.reason === 'TIME_EXPIRED');
  const earlyDeaths = count(rows, r => r.firstDeath && r.firstDeath.atSec <= 2 + 1e-9);
  const counter = rows.flatMap(actualCounters);
  const offAngles = trials.filter(t => t.offAngleStats !== null);
  return {
    matches: trials.length, finishedMatches: count(trials, t => t.firstMapComplete), rounds: rows.length, attacks,
    attackRate: rows.length ? attacks / rows.length : null, planted, plantRate: rows.length ? planted / rows.length : null,
    detonationReason: anyDetonation.length, naturalDetonations: count(anyDetonation, exactZero),
    positiveTimeDetonations: count(anyDetonation, r => r.endSpike?.timerSec > 0),
    missingTerminalDetonationClock: count(anyDetonation, r => !r.endSpike?.observed),
    defused: defused.length, positiveTimeDefuses: count(defused, r => r.endSpike?.timerSec > 0),
    missingTerminalDefuseClock: count(defused, r => !r.endSpike?.observed),
    timeouts, earlyDeaths,
    aceBadges: count(rows, r => r.history.badge === 'ACE'),
    teamAceBadges: count(rows, r => r.history.badge === 'TEAM_ACE'),
    specials: specials ? {
      aceSupportRounds: count(rows, r => withSpecial(r, 'ACE_SUPPORT_START')),
      aceSupportFlashRounds: count(rows, r => withSpecial(r, 'ACE_SUPPORT_FLASH')),
      aceAfterSupportRounds: count(rows, r => withSpecial(r, 'ACE_SUPPORT_START') && r.history.badge === 'ACE'),
      ecoStackEligible: ecoStackDenominator(trials),
      ecoStackCalled: count(rows, r => withSpecial(r, 'PISTOL_ECO_STACK_START')),
      ecoStackAssembled: count(rows, r => withSpecial(r, 'PISTOL_ECO_STACK_READY')),
      abyssEdgeRoute: count(rows, r => withSpecial(r, 'ABYSS_EDGE_ROUTE')),
      abyssFalls: count(rows, r => withSpecial(r, 'ABYSS_FALL')),
    } : null,
    calls: {
      stack: count(rows, r => r.history.strategy?.defense === 'stack'),
      split: count(rows, r => r.history.splitMainCount != null),
    },
    postRoundPickups: rows.reduce((n, r) => n + new Set(
      r.history.postRoundPickups?.map(p => p.dropId) ?? []).size, 0),
    counterBuy: Object.fromEntries(['pistol', 'light-armor', 'bonus'].map(window => {
      const matches = counter.filter(m => m.window === window);
      return [window, { eligible: matches.length, purchased: count(matches, m => m.bought),
        purchaseMarkerMismatch: count(matches, m => m.claimed && !m.bought) }];
    })),
    counterBuyMarkerRows: counter.length,
    offAngleStats: offAngles.length ? Object.fromEntries(eventFields.map(key => [
      key, offAngles.reduce((n, t) => n + (t.offAngleStats[key] ?? 0), 0),
    ])) : null,
    commentaryWindowMisses: trials.reduce((n, t) => n + t.commentaryWindowMisses, 0),
  };
}

function legacyBalance(s) {
  return {
    enoughRounds: s.rounds >= 45, attack: s.attackRate >= 0.35 && s.attackRate <= 0.65,
    plants: s.plantRate >= 0.30, timeouts: s.rounds > 0 && s.timeouts / s.rounds <= 0.25,
    firstTwoSeconds: s.earlyDeaths === 0, complete: s.finishedMatches === s.matches,
  };
}

function auditInternational() {
  // The symmetric sample stays unmodified. These two independent A/B opening
  // probes share map, clock, fixture ID, seed, rosters and appearance counts;
  // only supplying the public event context differs against their control.
  const mapId = 'ascent', trialIndex = 100;
  const { options } = fixture(mapId, trialIndex);
  const teamA = { ...options.teamA, roster: options.teamA.roster.map((p, i) => ({
    ...p, composure: [56, 91, 60, 54, 82][i], ...(i === 2 && { traits: ['big_game'] }),
  }))};
  const teamB = options.teamB;
  const teams = { teamA, teamB };
  const appearances = Object.fromEntries([...teamA.roster, ...teamB.roster]
    .map(p => [p.id, p.id === teamA.roster[3].id ? 3 : 0]));
  const compact = trial => ({ ticks: trial.ticks, seed: trial.seed, rounds: trial.rounds.map(r => ({
    round: r.n, result: r.history.winnerSide, reason: r.history.reason,
    pressure: r.openingPressure, firstDeath: r.firstDeath,
  }))});
  return Object.fromEntries(['masters', 'champions'].map(event => {
    const neutral = runFirstMap(mapId, trialIndex, { ...teams, matchId: 'international-audit-' + event }, 5);
    const lan = runFirstMap(mapId, trialIndex, { ...teams, matchId: 'international-audit-' + event,
      internationalExperience: {event, appearances} }, 5);
    return [event, { appearances, comparedRounds: 5, neutral: compact(neutral), international: compact(lan) }];
  }));
}

const started = performance.now();
const allTrials = [];
const perMap = {};
for (const mapId of maps) {
  const trials = [];
  for (let m = 0; m < numMatches; m++) trials.push(runFirstMap(mapId, m, noOverrides, null, values.profile));
  const stats = summarize(trials);
  const incumbentWindow = !proProfile && trials.length >= 3 ? summarize(trials.slice(0, 3)) : null;
  perMap[mapId] = { stats, incumbentWindow, sampleGates: proProfile ? null : legacyBalance(stats),
    legacyGates: incumbentWindow ? legacyBalance(incumbentWindow) : null, trials };
  allTrials.push(...trials);
  console.log(`[pro-audit] ${mapId}: ATK ${stats.attacks}/${stats.rounds} (${(stats.attackRate * 100).toFixed(2)}%) | ` +
    `plants ${stats.planted}, natural explosions ${stats.naturalDetonations}, defuses ${stats.defused}, ` +
    `other explosions ${stats.positiveTimeDetonations}, timeouts ${stats.timeouts}, early deaths ${stats.earlyDeaths}`);
}

const total = summarize(allTrials);
const fullSample = !proProfile && maps.length === ALL_MAP_IDS.length && numMatches >= 5;
const fullProSchedule = proProfile && values.maps === undefined && numMatches === 2;
const international = proProfile || values['skip-international'] ? null : auditInternational();
const incumbentGates = proProfile ? null
  : Object.values(perMap).every(x => x.legacyGates && Object.values(x.legacyGates).every(Boolean));
const auditGates = proProfile ? null
  : Object.values(perMap).every(x => Object.values(x.sampleGates).every(Boolean));
const audit = {
  schemaVersion: 1,
  source,
  config: { profile: values.profile, maps, numMatches, hz: 1 / FIXED_DT, fullSample, maxTicks,
    fixture: proProfile ? 'Team Liquid mirror, canonical player identities and real roster skills/traits intact' : 'assertBalancedMaps/XLG mirror',
    ...(proProfile && { sourceRoster: TEAMS_BY_ID.tl.roster.map(p => ({
      id: p.id, handle: p.handle, role: p.role, agentPool: p.agentPool, traits: p.traits,
      rating: p.rating, aim: p.aim, gameSense: p.gameSense, clutch: p.clutch, composure: p.composure, utility: p.utility,
    })) }),
    seedFormula: proProfile ? '20261217 + ALL_MAP_IDS.indexOf(mapId) * 1009 + trialIndex * 131'
      : '1000 + trialIndex * 97 + firstMapLetterCodePoint * 13' },
  wallSeconds: (performance.now() - started) / 1000,
  total,
  releaseChecks: { fullSample, atLeastThousandRounds: total.rounds >= 1000, incumbentGates, auditGates },
  proContactSample: proProfile ? { completeSchedule: fullProSchedule, within120To260Rounds: total.rounds >= 120 && total.rounds <= 260 } : null,
  mapResults: perMap,
  international,
};
console.log(`[pro-audit] completed ${total.finishedMatches}/${total.matches} first maps; rounds ${total.rounds}; ` +
  `plants ${total.planted}; real zero-clock explosions ${total.naturalDetonations}; defuses ${total.defused}.`);
if (proProfile) console.log('[pro-audit] pro off-angle ' + (total.offAngleStats === null
  ? 'telemetry unavailable on this checkout' : JSON.stringify(total.offAngleStats)));
if (values.report) {
  const file = resolve(process.cwd(), values.report);
  writeFileSync(file, JSON.stringify(audit, null, 2) + '\n', { flag: 'wx' });
  console.log(`[pro-audit] raw JSON: ${file}`);
}
const endSource = sourceState();
if (endSource.commit !== source.commit || endSource.worktree !== source.worktree) {
  console.error('[pro-audit] Checkout changed while the audit was running. Discard these results.');
  process.exitCode = 2;
} else if (total.finishedMatches !== total.matches ||
    (fullSample && (source.worktree !== null || total.rounds < 1000 || !incumbentGates || !auditGates)) ||
    (fullProSchedule && !audit.proContactSample.within120To260Rounds)) process.exitCode = 1;
