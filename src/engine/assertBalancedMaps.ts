import { expect } from 'vitest';
import { TEAMS_BY_ID } from '../data';
import type { MapId, Team } from '../types';
import { FIXED_DT, MatchSimulator } from './index';
import { DEFUSE_RADIUS } from './PostPlant';

function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Identical roster, seeds, 60 Hz stepping and thresholds for the legacy and extended pools.
export function assertBalancedMaps(ids: MapId[]) {
  const baseTeam = TEAMS_BY_ID.xlg!;
  const makeBalanced = (tag: string): Team => ({
    ...baseTeam,
    id: `${baseTeam.id}-${tag}`,
    shortName: `${baseTeam.shortName}${tag}`,
    attackRating: 82,
    defenseRating: 82,
    mapMastery: {
      abyss: 82,
      bind: 82,
      corrode: 82,
      haven: 82,
      lotus: 82,
      summit: 82,
      sunset: 82,
      ascent: 82,
      ...Object.fromEntries(ids.map(id => [id, 82])),
    },
    roster: baseTeam.roster.map((p, idx) => ({
      ...p,
      id: `${p.id}-${tag}-${idx}`,
      aim: 82,
      gameSense: 82,
      clutch: 82,
      composure: 82,
      utility: 82,
      isIgl: false,
      traits: ['refrag_specialist'],
    })),
  });

  const results: Record<MapId, { rounds: number; atkWinRate: number; plantRate: number; timeoutRate: number }> =
    {} as Record<MapId, { rounds: number; atkWinRate: number; plantRate: number; timeoutRate: number }>;

  for (const mapId of ids) {
    let rounds = 0;
    let atkWins = 0;
    let plants = 0;
    let timeouts = 0;
    let detonations = 0;
    let defuses = 0;
    const arrival: number[] = [], firstTap: number[] = [], completed: number[] = [];

    for (let m = 0; m < 3; m++) {
      const tA = makeBalanced(`${mapId}-m${m}A`);
      const tB = makeBalanced(`${mapId}-m${m}B`);
      const sim = new MatchSimulator({
        matchId: `bal-${mapId}-${m}`,
        teamA: tA,
        teamB: tB,
        bestOf: 3,
        mapOrder: [mapId, mapId, mapId],
        buyPhaseDurationSec: 0,
        roundEndDurationSec: 0.1,
        rng: createSeededRng(1000 + m * 97 + mapId.charCodeAt(0) * 13),
      });

      let seenRounds = 0;
      let ticks = 0;
      let plantedThisRound = false;
      let plantAt = 0;
      let reached = false, tapped = false;
      while (
        ticks < 200000 &&
        sim.getSnapshot().bo3.currentMapIndex === 0 &&
        sim.getSnapshot().phase !== 'MATCH_END'
      ) {
        const snap = sim.getSnapshot();
        if ((snap.phase === 'LIVE_ROUND' || snap.phase === 'POST_PLANT') && snap.round.spikePlanted) {
          const now = snap.round.roundElapsedSec ?? 0;
          if (!plantedThisRound) { plantedThisRound = true; plantAt = now; }
          const point = snap.round.spikePosition;
          if (!reached && point && snap.players.some(p => p.alive && p.teamSide !== snap.round.attackingSide &&
              (p.position.x - point.x) ** 2 + (p.position.y - point.y) ** 2 <= DEFUSE_RADIUS ** 2)) {
            arrival.push(now - plantAt);
            reached = true;
          }
          if (!tapped && snap.round.defusingPlayerId) {
            firstTap.push(now - plantAt);
            tapped = true;
          }
        }
        if (snap.phase === 'LIVE_ROUND' && (snap.round.roundElapsedSec ?? 0) <= 2.0) {
          const firstDead = snap.players.find((p) => !p.alive);
          const k = snap.killFeed[0];
          expect(
            snap.players.every((p) => p.alive),
            `${mapId} r${snap.round.roundNumber} t=${(snap.round.roundElapsedSec ?? 0).toFixed(2)}s dead=${firstDead?.handle}@(${Math.round(firstDead?.position.x ?? 0)},${Math.round(firstDead?.position.y ?? 0)}) by ${k?.killerHandle}@(${Math.round(k?.killPosition?.x ?? 0)},${Math.round(k?.killPosition?.y ?? 0)})`,
          ).toBe(true);
        }
        if (snap.round.roundHistory.length > seenRounds) {
          for (let r = seenRounds; r < snap.round.roundHistory.length; r++) {
            const rec = snap.round.roundHistory[r]!;
            rounds++;
            if (rec.winnerSide === rec.attackingSide) atkWins++;
            if (
              plantedThisRound ||
              rec.reason === 'SPIKE_DETONATED' ||
              rec.reason === 'SPIKE_DEFUSED'
            ) {
              plants++;
            }
            if (rec.reason === 'TIME_EXPIRED') timeouts++;
            if (rec.reason === 'SPIKE_DETONATED' && snap.round.spikeTimerSec === 0) detonations++;
            if (rec.reason === 'SPIKE_DEFUSED') {
              defuses++;
              completed.push((snap.round.roundElapsedSec ?? plantAt) - plantAt);
            }
            reached = false;
            tapped = false;
            plantedThisRound = false;
          }
          seenRounds = snap.round.roundHistory.length;
        }
        sim.stepFixedTick(FIXED_DT);
        ticks++;
      }
    }

    const atkWinRate = atkWins / Math.max(1, rounds);
    const plantRate = plants / Math.max(1, rounds);
    const timeoutRate = timeouts / Math.max(1, rounds);
    results[mapId] = { rounds, atkWinRate, plantRate, timeoutRate };

    console.info(`[balance] ${mapId}: ${atkWins}/${rounds} (${(100 * atkWinRate).toFixed(2)}%); plants ${plants}, timeouts ${timeouts}`);
    console.info('[postplant] ' + JSON.stringify({ mapId, rounds, atkWins, plants, detonations, defuses, arrival, firstTap, completed }));
    expect(rounds, `${mapId} simulated rounds`).toBeGreaterThanOrEqual(45);
    expect(
      atkWinRate,
      `${mapId} atkWinRate=${(atkWinRate * 100).toFixed(1)}% plantRate=${(plantRate * 100).toFixed(1)}% timeoutRate=${(timeoutRate * 100).toFixed(1)}% rounds=${rounds}`,
    ).toBeGreaterThanOrEqual(0.35);
    expect(atkWinRate, `${mapId} atkWinRate=${(atkWinRate * 100).toFixed(1)}%`).toBeLessThanOrEqual(0.65);
    expect(plantRate, `${mapId} plantRate`).toBeGreaterThanOrEqual(0.3);
    expect(timeoutRate, `${mapId} timeoutRate`).toBeLessThanOrEqual(0.25);
  }

  return results;
}
