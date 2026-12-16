// node scripts/check-buy-mix.mjs [--live] [--assert-mix]
// One match here is one complete map. This is not a measurement of real VCT.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));
const trace = Symbol.for('buy-mix:round');
const virtual = '\0buy-mix-trace';
// Observe the real fast-sim round sequence and estimated casualties, without
// altering either the score RNG or report output. No source-file rewrite.
const observer = {
  name: 'buy-mix-trace',
  enforce: 'pre',
  resolveId(id, importer) {
    if (id === '../engine/reportTelemetry' &&
        importer?.replaceAll('\\', '/').endsWith('/store/tournamentEngine.ts')) return virtual;
  },
  load(id) {
    if (id !== virtual) return;
    return `
      import { quickReport as real } from '/src/engine/reportTelemetry.ts';
      export function quickReport(...args) {
        const report = real(...args);
        return { ...report, round(winner) {
          report.round(winner);
          globalThis[Symbol.for('buy-mix:round')]?.(winner, report.finish().players);
        } };
      }
    `;
  },
};
const vite = await createServer({
  root, configFile: false, server: { middlewareMode: true, ws: false, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true, include: [] }, appType: 'custom', logLevel: 'error', plugins: [observer],
});
const mod = id => vite.ssrLoadModule('/src/' + id + '.ts');
const pct = (n, d) => d ? +(100 * n / d).toFixed(3) : null;
function count(obj, id) { obj[id] = (obj[id] ?? 0) + 1; }
const opposite = side => side === 'A' ? 'B' : 'A';
const full = strategy => strategy === 'FULL_BUY' || strategy === 'OVERTIME';
const hash = () => createHash('sha256');
const isReset = r => r === 1 || r === 13 || r >= 25;
const book = () => ({
  groups: new Map(), teamRounds: 0, maxHeldOperators: 0, maxNewOperators: 0,
  newOperatorCapFailures: 0, odinOffPolicy: 0, wardenOnDuelist: 0,
});
function group(stats, key) {
  if (!stats.groups.has(key)) stats.groups.set(key, {
    seats: 0, newWeapons: {}, equipped: {}, retained: {}, fundedByTeammate: {},
    operatorOpportunity: 0, odinOpportunity: 0, classicWithGear: 0,
  });
  return stats.groups.get(key);
}

try {
  const { ACTIVE_MAP_IDS, AGENTS_BY_ID, TEAMS_2026, TEAMS_BY_ID, WEAPONS, WEAPONS_BY_ID } = await mod('data/index');
  const { MatchSimulator, selectTeamAgents } = await mod('engine/SimulationLoop');
  const { iglBuyOrder } = await mod('engine/IglCalls');
  const { getTeamIglStats } = await mod('engine/IglModifiers');
  const {
    KILL_CREDIT_REWARD, HEAVY_ARMOR_COST, ODIN_BUY_MAPS, OP_BUY_CHANCE, WEAPON_TIER_ORDER, SIDEARM_WEAPON_IDS,
    calculatePostRoundCredits, executeTeamBuyPhase, getWeaponCost, openingInventory,
    selectAutomaticOperator, shareSavedPrimaries,
  } = await mod('engine/EconomyManager');
  const { readyWeaponUlt, ultFor } = await mod('engine/ProAbilities');
  const { fixtureSeed, roundBuyRng, seedWord, createSeededRng } = await mod('engine/SeededRng');
  const { simulateSingleMapScore } = await mod('store/tournamentEngine');
  const rifles = Object.values(WEAPONS_BY_ID).filter(w => w.category === 'Rifle').map(w => w.id);
  const pricePeers = ['vandal', 'phantom', 'warden'];
  const kang = TEAMS_BY_ID.xlg.roster.find(p => p.handle === 'ZmjjKK');
  assert(kang && TEAMS_2026.length === 48 && TEAMS_2026.every(t => t.roster.length === 5));
  assert.equal(KILL_CREDIT_REWARD, 200);
  assert(WEAPONS.every(w => w.killReward === 200));
  // Paired, statistically identical AWPer clone with the legacy custom marker,
  // not an actual player save. All game inputs remain local to this process.
  const custom = { ...kang, id: 'created-buy-mix-audit', name: 'QA_CustomOP',
    handle: 'QA_CustomOP', customProfile: { birthYear: 2004 } };
  const customXlg = { ...TEAMS_BY_ID.xlg, roster: TEAMS_BY_ID.xlg.roster.map(p => p.id === kang.id ? custom : p),
    ...(TEAMS_BY_ID.xlg.designatedIglId === kang.id ? { designatedIglId: custom.id } : {}) };

  // Take gifts out of the payer's spend, then attribute the choice to the
  // recipient. Free swaps / retained gear don't count as new purchases.
  function receiptRows(before, after, round, roster) {
    const stock = before.map(p => ({ ...p, ...openingInventory(p, round), alive: true,
      ultPoints: isReset(round) ? 0 : p.ultPoints }));
    shareSavedPrimaries(stock, roster);
    const funded = new Map(), gifts = new Map();
    for (const p of after) {
      const { primaryPayerId: payer, primaryWeaponId: id } = p.buyDetail;
      if (!payer) continue;
      assert(id && payer !== p.playerId && stock.some(q => q.playerId === payer));
      funded.set(payer, (funded.get(payer) ?? 0) + getWeaponCost(id));
      gifts.set(p.playerId, id);
    }
    return after.map(p => {
      const s = stock.find(q => q.playerId === p.playerId);
      const d = p.buyDetail, gift = gifts.get(p.playerId), newWeapons = gift ? [gift] : [];
      const selfPaid = d.weaponSpent - (funded.get(p.playerId) ?? 0);
      let charged = 0;
      if (d.primaryWeaponId && !gift && d.primaryWeaponId !== s.weaponId) {
        charged += getWeaponCost(d.primaryWeaponId);
        newWeapons.push(d.primaryWeaponId);
      }
      if (d.sidearmId !== s.sidearmId && getWeaponCost(d.sidearmId) > 0) {
        charged += getWeaponCost(d.sidearmId);
        newWeapons.push(d.sidearmId);
      }
      assert.equal(selfPaid, charged, `unattributed receipt ${p.playerId} r${round} ${p.weaponId}`);
      assert.equal(d.creditsSpent, d.weaponSpent + d.armorSpent + d.utilitySpent);
      assert.equal(d.creditsRemaining + d.creditsSpent, d.startingCredits);
      return { p, s, gift, newWeapons };
    });
  }

  function observe(stats, ai, pre, roster, mapId, round, sideLabel, filteredId) {
    const strategy = ai.economy.buyStrategy;
    const all = receiptRows(pre, ai.players, round, roster);
    const op = full(strategy) && selectAutomaticOperator(all.map(row => row.s), roster);
    if (!filteredId) {
      const countNew = all.filter(row => row.newWeapons.includes('operator')).length;
      const countOpening = all.filter(row => row.s.weaponId === 'operator').length;
      const countFinal = ai.players.filter(p => p.weaponId === 'operator').length;
      stats.teamRounds++;
      stats.maxHeldOperators = Math.max(stats.maxHeldOperators, countFinal);
      stats.maxNewOperators = Math.max(stats.maxNewOperators, countNew);
      if (countNew > 1 || (countOpening && countNew) || (countFinal > 1 && countOpening <= 1)) stats.newOperatorCapFailures++;
    }
    for (const { p, s, gift, newWeapons } of all) {
      if (filteredId && p.playerId !== filteredId) continue;
      const role = AGENTS_BY_ID[p.agentId]?.role ?? roster[p.playerId].role;
      const odinAvailable = full(strategy) && sideLabel === 'DEF' && ODIN_BUY_MAPS.has(mapId) &&
        (role === 'Initiator' || role === 'Sentinel') && (WEAPON_TIER_ORDER[s.weaponId] ?? 0) < 8 &&
        !readyWeaponUlt(s) && s.credits >= getWeaponCost('odin') + HEAVY_ARMOR_COST && !newWeapons.includes('operator');
      if (newWeapons.includes('odin') && !odinAvailable) stats.odinOffPolicy++;
      if (newWeapons.includes('warden') && role === 'Duelist') stats.wardenOnDuelist++;
      for (const key of [strategy, strategy + '/' + sideLabel, strategy + '/role/' + role,
        strategy + '/' + sideLabel + '/' + mapId, strategy + '/' + sideLabel + '/' + mapId + '/' + role]) {
        const row = group(stats, key);
        row.seats++;
        count(row.equipped, p.weaponId);
        for (const id of newWeapons) count(row.newWeapons, id);
        if (gift) count(row.fundedByTeammate, gift);
        if (p.weaponId !== 'classic' && !newWeapons.includes(p.weaponId)) count(row.retained, p.weaponId);
        if (op === p.playerId) row.operatorOpportunity++;
        if (odinAvailable) row.odinOpportunity++;
        if (strategy === 'PISTOL' && p.weaponId === 'classic' && (p.buyDetail.armorSpent + p.buyDetail.utilitySpent) > 0) {
          row.classicWithGear++;
        }
      }
    }
  }

  function estimateTape(a, b, mapId, seed) {
    const tape = [];
    globalThis[trace] = (winner, players) => tape.push({ winner, players });
    try {
      const fromScore = simulateSingleMapScore(a, b, mapId, createSeededRng(seed), false,
        { forceStartingAttackSide: 'A', reportSeed: seed });
      assert.equal(tape.length, fromScore.teamAScore + fromScore.teamBScore);
      assert.equal(tape.filter(r => r.winner === 'A').length, fromScore.teamAScore);
      assert.equal(tape.filter(r => r.winner === 'B').length, fromScore.teamBScore);
      return { tape, score: [fromScore.teamAScore, fromScore.teamBScore] };
    } finally { delete globalThis[trace]; }
  }

  function replay(a, b, mapId, seed, tape, stats, selected, digest) {
    const teams = { A: a, B: b };
    const roster = Object.fromEntries([a, b].flatMap(t => t.roster.map(p => [p.id, p])));
    const totals = { A: 0, B: 0 }, streak = { A: 0, B: 0 };
    const captains = { A: getTeamIglStats(a), B: getTeamIglStats(b) };
    const slots = Object.fromEntries(Object.entries(teams).map(([side, team]) => {
      const draft = selectTeamAgents(team, mapId);
      return [side, team.roster.map(p => {
        const agentId = draft[p.id] ?? 'jett';
        return { playerId: p.id, handle: p.handle, teamSide: side, agentId, hp: 100, alive: true, armor: 0,
          credits: 800, kills: 0, deaths: 0, assists: 0, weaponId: 'classic', hasSpike: false,
          ultPoints: 0, maxUltPoints: ultFor(agentId)?.ultPoints ?? 8, position: { x: 0, y: 0 }, facingRad: 0 };
      })];
    }));
    // Separate estimated objective & armor wear: no positions or dropped guns
    // are available in a quick report. Official economy still runs each round.
    const exposure = createSeededRng(seed + ':buy-audit-exposure');
    let previous = null;
    for (const [i, event] of tape.entries()) {
      const round = i + 1, atk = round <= 12 || (round >= 25 && round % 2 === 1) ? 'A' : 'B';
      if (isReset(round)) streak.A = streak.B = 0;
      if (round === 13) previous = null;
      const made = {};
      for (const side of ['A','B']) {
        const attacking = side === atk;
        const params = {
          players: slots[side], rosterById: roster, side, mapId, roundNumber: round, attacking,
          ownScore: totals[side], oppScore: totals[opposite(side)], lossStreak: streak[side],
          wonPreviousRound: previous === side, overrideOrder: 'AUTO',
          rng: roundBuyRng(seedWord(seed + ':buy-audit:' + teams[side].id), round),
        };
        const order = iglBuyOrder(captains[side], params);
        const result = executeTeamBuyPhase({ ...params, overrideOrder: order });
        observe(stats, result, slots[side], roster, mapId, round, attacking ? 'ATK' : 'DEF');
        if (selected && roster[selected.id]?.teamId === teams[side].id) {
          observe(selected.book, result, slots[side], roster, mapId, round, attacking ? 'ATK' : 'DEF', selected.id);
        }
        made[side] = result.players;
        digest.update(JSON.stringify([seed, side, round, result.economy.buyStrategy,
          result.players.map(p => [p.agentId, p.weaponId, p.sidearmId, p.buyDetail])]));
      }
      const delta = event.players.map((p,j) => ({
        killed: p.deaths - (tape[i-1]?.players[j].deaths ?? 0),
        kills: p.kills - (tape[i-1]?.players[j].kills ?? 0),
      }));
      const defenderStart = atk === 'A' ? 5 : 0;
      const defenseDeaths = delta.slice(defenderStart, defenderStart + 5).reduce((n, p) => n + p.killed, 0);
      const spikePlanted = event.winner === atk && defenseDeaths < 5 || exposure() < (event.winner === atk ? 0.44 : 0.30);
      const planter = spikePlanted ? Math.floor(exposure() * 5) : -1;
      for (const side of ['A','B']) {
        const wonRound = event.winner === side;
        streak[side] = wonRound ? 0 : Math.min(3, streak[side] + 1);
        slots[side] = made[side].map((p,j) => {
          const { killed, kills } = delta[j + (side === 'A' ? 0 : 5)];
          const survived = killed === 0;
          assert(killed === 0 || killed === 1);
          return { ...p, alive: survived,
            armor: survived ? Math.max(0, p.armor - (exposure() < 0.40 ? 5 + Math.floor(exposure()*25) : 0)) : 0,
            ultPoints: Math.min(p.maxUltPoints, (readyWeaponUlt(p) ? 0 : p.ultPoints) + kills + killed + Number(side === atk && j === planter)),
            credits: calculatePostRoundCredits({ currentCredits: p.credits, wonRound, survived, killsInRound: kills,
              lossStreakAfterRound: streak[side], spikePlanted, isAttacking: side === atk }),
          };
        });
      }
      totals[event.winner]++;
      previous = event.winner;
    }
  }

  function details(stats) {
    return { ...stats, groups: Object.fromEntries([...stats.groups].sort().map(([key, g]) => {
      const { newWeapons: bought, equipped } = g;
      const rifle = rifles.reduce((n,id) => n+(bought[id]??0),0);
      const peers = pricePeers.reduce((n,id) => n+(bought[id]??0),0);
      const allPrimary = Object.entries(bought).reduce((n,[id,num]) => n+(SIDEARM_WEAPON_IDS.has(id) ? 0 : num),0);
      const core = (bought.vandal??0)+(bought.phantom??0);
      return [key, { ...g, denominators: { rifle, pricePeers: peers, allPrimary, pistolSeats: key.startsWith('PISTOL') ? g.seats : 0 },
        vandalPhantomPctAllRifles: pct(core,rifle), vandalPhantomPctAt2900: pct(core,peers),
        vandalPhantomPctAllPrimaries: pct(core,allPrimary),
        phantomPctAmongCore: pct(bought.phantom??0,core),
        wardenPctAllRifles: pct(bought.warden??0,rifle), wardenPctAt2900: pct(bought.warden??0,peers),
        operatorBuyPctAllSeats: pct(bought.operator??0,g.seats), operatorBuyPctEligible: pct(bought.operator??0,g.operatorOpportunity),
        odinBuyPctEligible: pct(bought.odin??0,g.odinOpportunity),
        pistolMixPct: key.startsWith('PISTOL') ? Object.fromEntries(Object.entries(equipped).map(([id,num]) => [id,pct(num,g.seats)])) : null,
      }];
    })) };
  }
  const league = book(), kangKang = book(), customRun = book(), customPlayer = book(), mixHash = hash(), matchHash = hash();
  const byMap = {}, opponents = new Set();
  let pairs = 0, matches = 0, rounds = 0, customMatches = 0;
  for (const [i, home] of TEAMS_2026.entries()) for (const away of TEAMS_2026.slice(i+1)) {
    if (home.region !== away.region) continue;
    const mapId = ACTIVE_MAP_IDS[pairs++ % ACTIVE_MAP_IDS.length];
    const seed = fixtureSeed(2026, 'buy-mix-v320/' + mapId, home.id, away.id);
    for (const [a, b] of [[home, away], [away, home]]) {
      const { tape, score } = estimateTape(a,b,mapId,seed);
      const auditSeed = seed + ':' + a.id;
      replay(a,b,mapId,auditSeed,tape,league,{ id: kang.id, book: kangKang },mixHash);
      matches++; rounds += tape.length; count(byMap,mapId); matchHash.update(JSON.stringify([a.id,b.id,mapId,score]));
      if (a.id === 'xlg' || b.id === 'xlg') {
        replay(a.id === 'xlg' ? customXlg : a,b.id === 'xlg' ? customXlg : b,mapId,auditSeed,tape,customRun,
          { id: custom.id, book: customPlayer },mixHash);
        customMatches++;
        opponents.add(a.id === 'xlg' ? b.id : a.id);
      }
    }
  }
  assert(matches >= 200 && customMatches === 2 * opponents.size);
  assert.equal(Object.keys(byMap).length, ACTIVE_MAP_IDS.length);
  const cfg = { matchId: 'buy-mix-live', teamA: TEAMS_BY_ID.xlg, teamB: TEAMS_BY_ID.edg, bestOf: 3,
    mapOrder: ['haven','bind','lotus'], buyPhaseDurationSec: .04, roundEndDurationSec: .06, seed: 'buy-mix-live-v320' };
  function coachSmoke() {
    const sim = new MatchSimulator(cfg);
    const before = sim.getSnapshot().players.map(p => p.buyDetail);
    const board = sim.getCoachBoard();
    assert(board && board.roundNumber === 1);
    const auto = sim.getSnapshot().players.find(p => p.teamSide === 'A' && p.sidearmId !== 'bandit');
    const plan = { mapId: board.mapId, roundNumber: board.roundNumber, attacking: board.attacking };
    assert(sim.setCoachPlan({ ...plan, orders: [{ playerId: auto.playerId, agentId: auto.agentId,
      buy: { primaryWeaponId: null, sidearmId: 'bandit', armorTier: 'NONE', utilityPurchased: { C: 0, Q: 0, E: 0 } },
    }] }));
    const customBuy = sim.getSnapshot().playersById[auto.playerId].buyDetail;
    assert.equal(customBuy.sidearmId, 'bandit');
    assert.equal(customBuy.weaponSpent, getWeaponCost('bandit'));
    assert(sim.setCoachPlan({ ...plan, orders: [] }));
    assert(sim.setCoachBuyOrder('A','FORCE_BUY'));
    const forced = sim.getSnapshot().players.filter(p => p.teamSide === 'A').map(p => p.sidearmId);
    assert(sim.setCoachBuyOrder('A','AUTO'));
    assert.deepEqual(sim.getSnapshot().players.map(p => p.buyDetail), before);
    return { manualReceipt: { id: auto.playerId, automaticSidearm: auto.sidearmId, selected: customBuy.sidearmId,
      paid: customBuy.weaponSpent }, coachedForceBuySidearms: forced, restoreAutoIdentical: true, excludedFromLeagueMix: true };
  }
  // A small full-combat witness with the real pre-buy baselines, lost/picked-up
  // weapons, armor and ultimate states. Run separately from the large audit.
  function liveSmoke() {
    const sim = new MatchSimulator(cfg), live = book();
    const roster = Object.fromEntries([cfg.teamA, cfg.teamB].flatMap(t => t.roster.map(p => [p.id,p])));
    let n = 0, last;
    while (n < 61) {
      const snap = sim.getSnapshot();
      if (snap.bo3.currentMapIndex !== 0 || snap.phase === 'MATCH_END') break;
      assert.equal(snap.phase,'BUY_PHASE');
      const cp = sim.exportResumeState();
      const round = snap.round.roundNumber;
      for (const side of ['A','B']) {
        const attacking = snap.round.attackingSide === side;
        const args = { players: cp['preBuyBaseline'+side], rosterById: roster, side, mapId: snap.map.id, roundNumber: round,
          ownScore: side === 'A' ? cp.teamARounds : cp.teamBRounds, oppScore: side === 'A' ? cp.teamBRounds : cp.teamARounds,
          attacking, lossStreak: cp['lossStreak'+side], wonPreviousRound: cp.lastRoundWinner === side,
          overrideOrder: 'AUTO', rng: roundBuyRng(cp['pistolSeed'+side], round) };
        const result = executeTeamBuyPhase({ ...args, overrideOrder: iglBuyOrder(getTeamIglStats(side === 'A' ? cp.teamA : cp.teamB),args) });
        const actual = snap.players.filter(p => p.teamSide === side);
        assert.deepEqual(actual.map(p => p.buyDetail),result.players.map(p => p.buyDetail));
        assert.equal(snap.round['team'+side+'Economy'].buyStrategy,result.economy.buyStrategy);
        observe(live, { economy: result.economy, players: actual }, args.players, roster, snap.map.id, round, attacking ? 'ATK' : 'DEF');
      }
      sim.fastForwardRound();
      last = sim.getSeriesMapResults()[0];
      n++;
    }
    assert(last && last.teamAScore + last.teamBScore === n && n > 12);
    return { map: last.mapId, rounds: n, score: [last.teamAScore,last.teamBScore],
      checkedRealBuyReceipts: n*10, ...details(live) };
  }
  const leagueReport = details(league), kangReport = details(kangKang), customReport = details(customPlayer);
  function readout(report) {
    const rows = report.groups, f = rows.FULL_BUY, attack = rows['FULL_BUY/ATK'], defense = rows['FULL_BUY/DEF'];
    const ratio = (n,d) => n != null && d > 0 ? +(n/d).toFixed(3) : null;
    const op = row => [row.newWeapons.operator ?? 0, row.operatorOpportunity, row.operatorBuyPctEligible,
      row.seats, row.operatorBuyPctAllSeats];
    return {
      fullBuy: f,
      operator: { attack: op(attack), defense: op(defense),
        eligibleDefenseToAttack: ratio(pct(defense.newWeapons.operator ?? 0,defense.operatorOpportunity),
          pct(attack.newWeapons.operator ?? 0,attack.operatorOpportunity)),
        allSeatDefenseToAttack: ratio(defense.operatorBuyPctAllSeats,attack.operatorBuyPctAllSeats) },
      pistol: rows.PISTOL,
      force: rows.FORCE_BUY,
      half: rows.HALF_BUY,
      eco: rows.ECO,
      bonus: rows.BONUS,
      overtime: rows.OVERTIME,
    };
  }
  const focus = { league: readout(leagueReport), ZmjjKK: readout(kangReport), CustomOP: readout(customReport) };
  const f = focus.league.fullBuy, pist = focus.league.pistol.pistolMixPct;
  const odinDefense = leagueReport.groups['FULL_BUY/DEF'];
  // The requested Odin range is approximate; preserve the point observation
  // and count non-qualifying purchases as an independent hard failure.
  const odinPolicy = /\bODIN_BUY_MAPS\.has\(mapId\)[^?;]*\?\s*(0?\.\d+)\s*:\s*0\b/
    .exec(readFileSync(new URL('../src/engine/EconomyManager.ts', import.meta.url), 'utf8'));
  assert(odinPolicy, 'Could not verify the configured Odin probability');
  const configuredPct = 100 * Number(odinPolicy[1]);
  const trials = odinDefense.odinOpportunity, purchases = odinDefense.newWeapons.odin ?? 0;
  assert(trials > 0 && purchases <= trials);
  const rate = purchases / trials, z = 1.959963984540054, z2 = z * z;
  const scale = 1 + z2 / trials, midpoint = (rate + z2 / (2 * trials)) / scale;
  const half = z * Math.sqrt(rate * (1 - rate) / trials + z2 / (4 * trials * trials)) / scale;
  const [lower, upper] = [100 * (midpoint - half), 100 * (midpoint + half)];
  const odinObservation = {
    purchases, eligible: trials, configuredPct, observedPct: pct(purchases, trials),
    observedAtOrBelow2: purchases * 100 <= 2 * trials,
    wilson95Pct: [lower, upper].map(x => +x.toFixed(3)),
    compatibleWithRequestedBand: lower <= 2 && upper >= 1,
  };
  const ops = focus.league.operator.eligibleDefenseToAttack;
  const gates = {
    coreAt2900Ge96: f.vandalPhantomPctAt2900 >= 96,
    coreAmongAllBoughtRiflesGe96: f.vandalPhantomPctAllRifles >= 96,
    wardenAt2900Le1_5: f.wardenPctAt2900 <= 1.5,
    wardenDuelistZero: league.wardenOnDuelist === 0 && customRun.wardenOnDuelist === 0,
    odinDefMapRoleOnly: league.odinOffPolicy === 0 && customRun.odinOffPolicy === 0,
    odinApproximateMixCompatible: configuredPct >= 1 && configuredPct <= 2 && odinObservation.compatibleWithRequestedBand,
    operatorCap: [league, customRun].every(book => book.newOperatorCapFailures === 0 && book.maxHeldOperators <= 1 && book.maxNewOperators <= 1),
    operatorDefToAttackEligible2to2_5: ops >= 2 && ops <= 2.5,
    phantomSlightlyFavored: f.phantomPctAmongCore >= 50 && f.phantomPctAmongCore <= 56,
    pistolVsTargetsBroad: Math.abs(pist.ghost - 42) <= 3 && Math.abs(pist.classic - 41) <= 3 &&
      Math.abs(pist.sheriff - 7) <= 2 && Math.abs(pist.bandit - 7) <= 2 && Math.abs(pist.frenzy - 2) <= 1,
  };
  const live = process.argv.includes('--live') ? liveSmoke() : null;
  const manual = coachSmoke();
  const result = {
    scope: 'Game purchase AI only. Main run uses complete fast-score maps and estimated event outcomes to replay original buy/credit engines. Not full-combat balance or observed VCT frequencies.',
    estimateLimits: 'Survivors/kill credits from fast-report events. Plant/armor wear/ult use estimated; no field pickups, pathing or combat in main lane. Optional live witness uses real gameplay, separately.',
    schedule: { clubs: TEAMS_2026.length, pairs, matches, rounds, byMap, customMatches, customOpponents: [...opponents] },
    denominator: { newWeapons: 'paid within that buy phase, including new teammate drops, attributed to recipient',
      equipped: 'opening weapon after purchase (includes saved items, not a purchase)', retained: 'equipped non-default weapon without new purchase (includes free swap)',
      league: 'only automatic games with AI/IGL', 'FULL_BUY': 'no OVERTIME; grouped separately', 'pricePeers': 'Vandal/Phantom/Warden',
      'allRifles': 'includes low-budget fallback Bulldog and Guardian',
      'operatorOpportunity': 'engine-selected eligible funded candidate with no saved Operator and no weapon ultimate',
      'operatorTuple': '[new buys, eligible attempts, % within eligible, player rounds, % all seats]',
      'odinOpportunity': 'non-OP buying slot with full-economy budget, qualifying defensive map + active role, no retained tier-eight rifle or ready weapon ult',
      'pistolMix': 'all PISTOL slots; Classic starts free, including Chamber with utility/light armor' },
    constants: { killReward: KILL_CREDIT_REWARD, opBuyChance: OP_BUY_CHANCE, odinMaps: [...ODIN_BUY_MAPS] },
    fingerprints: { scoreboard: matchHash.digest('hex'), buyReceipts: mixHash.digest('hex') },
    gates, odinObservation, focus, manual, live,
    ...(!process.argv.includes('--summary') && { league: leagueReport, ZmjjKK: kangReport, CustomOP: customReport }),
  };
  console.log(JSON.stringify(result,null,2));
  if (process.argv.includes('--assert-mix') && Object.values(gates).some(x => !x)) process.exitCode = 1;
} finally {
  await vite.close();
}