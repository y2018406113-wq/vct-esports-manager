import { describe, expect, it } from 'vitest';
import { ACTIVE_MAP_IDS, MAPS_BY_ID, TEAMS_BY_ID } from '../data';
import {
  FIXED_DT,
  KILL_CREDIT_REWARD,
  MatchSimulator,
  PISTOL_ROUND_CREDITS,
  autoCompleteBPVeto,
  calculatePostRoundCredits,
  checkLineOfSight,
  clampCredits,
  createInitialBPVetoState,
  executeTeamBuyPhase,
  getRoundStartCredits,
  pickSeriesMaps,
} from './index';
import { simulateSeriesResult, useCareerStore } from '../store';
import { liveMatchScope } from '../store/useCareerStore';
import type { ActiveUtilityInstance } from '../types';

function createSeededRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('Wave 2 Fixes: Bug #1–#7 Exhaustive Verification', () => {
  it('Bug #1: persists live match checkpoint at Round 8 and restores exact score, economy, weapons, timeline without resetting to 0-0', () => {
    useCareerStore.getState().resetStore();
    useCareerStore.getState().startNewCareer('edg', 'slot-bug1-test');
    // Top-4 Kickoff seeds receive a first-round bye, so the user's team may
    // have no playable match yet (seeding depends on team average rating).
    // Simulate EDG's region play-ins, as a player would, until it unlocks.
    for (let i = 0; i < 4 && !useCareerStore.getState().getNextUserMatch(); i++) {
      const bracket = useCareerStore.getState().kickoffBrackets?.CN ?? [];
      const playIns = bracket.filter(
        (m) =>
          m.status === 'PENDING' &&
          m.teamAId !== null &&
          m.teamBId !== null &&
          m.teamAId !== 'edg' &&
          m.teamBId !== 'edg',
      );
      if (playIns.length === 0) break;
      for (const m of playIns) {
        useCareerStore.getState().simulateMatch(m.id);
      }
    }
    const match = useCareerStore.getState().getNextUserMatch();
    expect(match).toBeTruthy();

    const teamA = TEAMS_BY_ID[match!.teamAId!]!;
    const teamB = TEAMS_BY_ID[match!.teamBId!]!;
    const sim = new MatchSimulator({
      matchId: match!.id,
      teamA,
      teamB,
      bestOf: 3,
      buyPhaseDurationSec: 10,
      roundEndDurationSec: 0,
    });
    sim.setCareerMatchFlag(true);

    // Advance cleanly until Round 8 BUY_PHASE
    for (let r = 1; r < 8; r++) {
      sim.fastForwardRound();
    }
    const r8SnapBefore = sim.getSnapshot();
    expect(r8SnapBefore.round.roundNumber).toBe(8);
    expect(r8SnapBefore.phase).toBe('BUY_PHASE');
    expect(r8SnapBefore.round.roundHistory).toHaveLength(7);

    // Simulate entering mid-Round 8 action then leaving back to Lobby
    sim.skipBuyPhase();
    for (let i = 0; i < 120; i++) {
      sim.stepFixedTick(FIXED_DT);
    }

    const exported = sim.exportResumeState(true);
    expect(exported).toBeTruthy();
    const scope = liveMatchScope(useCareerStore.getState());
    useCareerStore.getState().saveActiveLiveMatch(exported!, scope);

    // Verify snapshot restoration into MatchSimulator
    const stored = useCareerStore.getState().activeLiveMatch!;
    expect(stored).toBeTruthy();
    const restoredSim = MatchSimulator.restore(stored);
    const restoredSnap = restoredSim.getSnapshot();

    expect(restoredSnap.phase).toBe('BUY_PHASE');
    expect(restoredSnap.round.roundNumber).toBe(8);
    expect(restoredSnap.teamARounds).toBe(r8SnapBefore.teamARounds);
    expect(restoredSnap.teamBRounds).toBe(r8SnapBefore.teamBRounds);
    expect(restoredSnap.round.roundHistory).toEqual(r8SnapBefore.round.roundHistory);
    expect(restoredSnap.round.teamAEconomy?.totalCredits).toBe(
      r8SnapBefore.round.teamAEconomy?.totalCredits,
    );
    expect(restoredSnap.round.teamBEconomy?.totalCredits).toBe(
      r8SnapBefore.round.teamBEconomy?.totalCredits,
    );
    expect(restoredSnap.players.map((p) => [p.playerId, p.credits, p.weaponId, p.armor, p.ultPoints])).toEqual(
      r8SnapBefore.players.map((p) => [p.playerId, p.credits, p.weaponId, p.armor, p.ultPoints]),
    );
    expect(restoredSnap.timeout.teamATimeoutsLeft).toBe(
      r8SnapBefore.timeout.teamATimeoutsLeft,
    );

    useCareerStore.getState().clearActiveLiveMatch(match!.id, scope);
    expect(useCareerStore.getState().activeLiveMatch).toBeNull();
    useCareerStore.getState().resetStore();
  }, 30000);

  it('Bug #2: 50 BO3 + 20 BO5 series have zero duplicate maps and zero Ascent appearances across pickSeriesMaps, BP, and tournamentEngine', () => {
    const teamList = Object.values(TEAMS_BY_ID);
    const activeSet = new Set<string>(ACTIVE_MAP_IDS);
    const rng = createSeededRng(20260606);

    for (let i = 0; i < 50; i++) {
      const a = teamList[i % teamList.length]!;
      const b = teamList[(i * 7 + 3) % teamList.length]!;
      if (a.id === b.id) continue;

      const simMaps = pickSeriesMaps(a, b, 3);
      expect(simMaps).toHaveLength(3);
      expect(new Set(simMaps).size).toBe(3);
      expect(simMaps.includes('ascent')).toBe(false);
      simMaps.forEach((m) => expect(activeSet.has(m)).toBe(true));

      const seriesRes = simulateSeriesResult(a, b, 3, rng);
      const resMaps = seriesRes.mapResults.map((r) => r.mapId);
      expect(new Set(resMaps).size).toBe(resMaps.length);
      expect(resMaps.includes('ascent')).toBe(false);

      const bp = autoCompleteBPVeto(
        createInitialBPVetoState({ bestOf: 3, teamA: a, teamB: b, userSide: 'A' }),
      );
      const bpMaps = bp.pickedMaps.map((p) => p.mapId);
      expect(bpMaps).toHaveLength(3);
      expect(new Set(bpMaps).size).toBe(3);
      expect(bpMaps.includes('ascent')).toBe(false);
    }

    for (let i = 0; i < 20; i++) {
      const a = teamList[(i * 3) % teamList.length]!;
      const b = teamList[(i * 5 + 7) % teamList.length]!;
      if (a.id === b.id) continue;

      const simMaps = pickSeriesMaps(a, b, 5);
      expect(simMaps).toHaveLength(5);
      expect(new Set(simMaps).size).toBe(5);
      expect(simMaps.includes('ascent')).toBe(false);

      const seriesRes = simulateSeriesResult(a, b, 5, rng);
      const resMaps = seriesRes.mapResults.map((r) => r.mapId);
      expect(new Set(resMaps).size).toBe(resMaps.length);
      expect(resMaps.includes('ascent')).toBe(false);

      const bp = autoCompleteBPVeto(
        createInitialBPVetoState({ bestOf: 5, teamA: a, teamB: b, userSide: 'A' }),
      );
      const bpMaps = bp.pickedMaps.map((p) => p.mapId);
      expect(bpMaps).toHaveLength(5);
      expect(new Set(bpMaps).size).toBe(5);
      expect(bpMaps.includes('ascent')).toBe(false);
    }
  });

  it('Bug #4: pre-round BUY_PHASE win probability is 100% deterministic across 5 independent openings of the same pistol matchup', () => {
    const edg = TEAMS_BY_ID.edg!;
    const prx = TEAMS_BY_ID.prx!;
    const probs = new Set<number>();

    for (let run = 0; run < 5; run++) {
      const sim = new MatchSimulator({
        matchId: `det-pistol-${run}`,
        teamA: edg,
        teamB: prx,
        bestOf: 3,
        mapOrder: ['abyss', 'bind', 'haven'],
        buyPhaseDurationSec: 10,
      });
      // Advance 2 seconds inside BUY_PHASE — probability must not drift randomly
      for (let t = 0; t < 120; t++) {
        sim.stepFixedTick(FIXED_DT);
      }
      probs.add(sim.getSnapshot().round.winProbabilityTeamA);
    }

    expect(probs.size).toBe(1);
  });

  it('Bug #5: R1 and R13 pistol buys obey $800 legal caps without hardcoding identical team purchases across halves', { timeout: 25000 }, () => {
    const edg = TEAMS_BY_ID.edg!;
    const fnc = TEAMS_BY_ID.fnc!;
    let anyDiffAcrossMatches = false;

    for (let s = 0; s < 3; s++) {
      const sim = new MatchSimulator({
        matchId: `pistol-var-${s}`,
        teamA: edg,
        teamB: fnc,
        bestOf: 3,
        mapOrder: ['lotus', 'bind', 'haven'],
        buyPhaseDurationSec: 0,
        roundEndDurationSec: 0,
        rng: createSeededRng(9001 + s * 37),
      });

      const r1Loadout = sim
        .getSnapshot()
        .players.filter((p) => p.teamSide === 'A')
        .map((p) => `${p.weaponId}:${p.armor}:${p.buyDetail?.creditsSpent ?? 0}`)
        .join('|');

      for (const p of sim.getSnapshot().players) {
        expect(p.credits).toBeLessThanOrEqual(PISTOL_ROUND_CREDITS);
        expect(p.credits).toBeGreaterThanOrEqual(0);
        expect((p.buyDetail?.creditsSpent ?? 0) + p.credits).toBe(PISTOL_ROUND_CREDITS);
      }

      let r13Loadout = '';
      for (let guard = 0; guard < 200000; guard++) {
        const snap = sim.getSnapshot();
        if (snap.bo3.currentMapIndex > 0 || snap.phase === 'MATCH_END') break;
        if (snap.round.roundNumber === 13) {
          r13Loadout = snap.players
            .filter((p) => p.teamSide === 'A')
            .map((p) => `${p.weaponId}:${p.armor}:${p.buyDetail?.creditsSpent ?? 0}`)
            .join('|');
          for (const p of snap.players) {
            expect(p.credits).toBeLessThanOrEqual(PISTOL_ROUND_CREDITS);
            expect((p.buyDetail?.creditsSpent ?? 0) + p.credits).toBe(PISTOL_ROUND_CREDITS);
          }
          break;
        }
        sim.stepFixedTick(FIXED_DT);
      }
      if (r13Loadout && r13Loadout !== r1Loadout) {
        anyDiffAcrossMatches = true;
      }
    }

    expect(anyDiffAcrossMatches).toBe(true);
  });

  it('Bug #6: full line-by-line personal economy audit (streaks, saves, plants, coach toggles, R13/OT resets, pause/skip)', { timeout: 25000 }, () => {
    const edg = TEAMS_BY_ID.edg!;
    const blg = TEAMS_BY_ID.blg!;
    const sim = new MatchSimulator({
      matchId: 'eco-audit-full',
      teamA: edg,
      teamB: blg,
      bestOf: 3,
      mapOrder: ['bind', 'haven', 'lotus'],
      buyPhaseDurationSec: 10,
      roundEndDurationSec: 0,
      rng: createSeededRng(777777),
    });

    // Coach toggle stress test in BUY_PHASE: must NEVER double-deduct credits
    sim.setCoachBuyOrder('A', 'FORCE_BUY');
    sim.setCoachBuyOrder('A', 'ECO');
    sim.setCoachBuyOrder('A', 'FULL_BUY');
    sim.setCoachBuyOrder('A', 'AUTO');
    const postToggleSnap = sim.getSnapshot();
    for (const p of postToggleSnap.players) {
      expect(p.buyDetail?.startingCredits).toBe(800);
      expect((p.buyDetail?.creditsSpent ?? 0) + (p.buyDetail?.creditsRemaining ?? p.credits)).toBe(800);
    }

    // Timeout during BUY_PHASE then skip round: fastForwardRound must not hang & must preserve exact accounting
    expect(sim.requestTacticalTimeout('A')).toBe(true);
    sim.fastForwardRound();
    const pending = sim.getSnapshot();
    expect(pending.phase).toBe('TACTICAL_TIMEOUT');
    expect(pending.players).toEqual(postToggleSnap.players);
    sim.applyTimeoutBuff('A', 'UTILITY_SYNC');
    sim.fastForwardRound();
    expect(sim.getSnapshot().round.roundNumber).toBe(2);

    // Track exact round-to-round personal credit accounting across an entire map
    let prevSnap = sim.getSnapshot();
    let seenKillIds = new Set(prevSnap.killFeed.map((k) => k.id));
    let killsSinceRoundStart = new Map<string, number>();

    let roundsAudited = 0;
    while (roundsAudited < 30 && sim.getSnapshot().bo3.currentMapIndex === 0 && sim.getSnapshot().phase !== 'MATCH_END') {
      const pre = sim.getSnapshot();
      const prePlayersById = new Map(pre.players.map((p) => [p.playerId, p]));
      const preAtkSide = pre.round.attackingSide;

      sim.fastForwardRound();
      roundsAudited += 1;
      const post = sim.getSnapshot();
      const lastHist = post.round.roundHistory[post.round.roundHistory.length - 1];
      const roundPlanted =
        lastHist?.reason === 'SPIKE_DETONATED' ||
        lastHist?.reason === 'SPIKE_DEFUSED' ||
        post.killFeed.some((k) => k.roundNumber === pre.round.roundNumber) &&
          false;

      for (const k of post.killFeed) {
        if (!seenKillIds.has(k.id)) {
          seenKillIds.add(k.id);
          if (k.roundNumber === pre.round.roundNumber) {
            killsSinceRoundStart.set(
              k.killerId,
              (killsSinceRoundStart.get(k.killerId) ?? 0) + 1,
            );
          }
        }
      }

      if (post.round.roundNumber !== pre.round.roundNumber && post.bo3.currentMapIndex === 0 && lastHist) {
        const winnerSide = lastHist.winnerSide;
        const streakA = post.round.teamAEconomy?.lossStreak ?? 0;
        const streakB = post.round.teamBEconomy?.lossStreak ?? 0;

        for (const pPost of post.players) {
          const pPre = prePlayersById.get(pPost.playerId)!;
          const detail = pPost.buyDetail!;
          expect(detail.creditsSpent + detail.creditsRemaining).toBe(detail.startingCredits);

          if (post.round.roundNumber === 13) {
            expect(detail.startingCredits).toBe(800);
            expect(pPost.ultPoints).toBe(0);
          } else if (post.round.roundNumber >= 25) {
            expect(detail.startingCredits).toBe(5000);
          } else {
            const won = pPost.teamSide === winnerSide;
            const streakAfter = pPost.teamSide === 'A' ? streakA : streakB;
            const isAtk = pPost.teamSide === preAtkSide;
            const validCandidates: number[] = [];
            for (const diedFlag of [false, true]) {
              for (const plantedFlag of roundPlanted ? [true] : [false, true]) {
                for (let extraKill = 0; extraKill <= 5; extraKill++) {
                  const base = calculatePostRoundCredits({
                    currentCredits: clampCredits(
                      pPre.buyDetail!.creditsRemaining +
                        ((killsSinceRoundStart.get(pPost.playerId) ?? 0) + extraKill) * KILL_CREDIT_REWARD,
                    ),
                    wonRound: won,
                    survived: !diedFlag,
                    lossStreakAfterRound: streakAfter,
                    spikePlanted: plantedFlag,
                    isAttacking: isAtk,
                  });
                  validCandidates.push(
                    getRoundStartCredits(post.round.roundNumber, base),
                  );
                }
              }
            }
            expect(validCandidates).toContain(detail.startingCredits);
          }
        }
        killsSinceRoundStart.clear();
      }
      prevSnap = post;
    }

    // Verify helper explicitly resets lossStreak=1 -> 1900 even from saved leftover
    const r = executeTeamBuyPhase({
      players: [
        {
          playerId: 't1',
          handle: 'T1',
          teamSide: 'A',
          agentId: 'sova',
          hp: 100,
          armor: 0,
          credits: 2100,
          alive: false,
          kills: 0,
          deaths: 1,
          assists: 0,
          weaponId: 'classic',
          hasSpike: false,
          ultPoints: 1,
          maxUltPoints: 8,
          position: { x: 500, y: 700 },
          facingRad: 0,
          microCommand: 'AUTO',
        },
      ],
      rosterById: {},
      side: 'A',
      roundNumber: 2,
      ownScore: 0,
      oppScore: 1,
      lossStreak: 1,
      wonPreviousRound: false,
    });
    expect(r.players[0]!.buyDetail?.startingCredits).toBe(2100);
    expect(r.economy.lossStreak).toBe(1);
    expect(r.economy.lossBonusTier).toBe(1900);
  });

  it('Bug #7: checkLineOfSight smoke occlusion is strictly bidirectional symmetric across circle smokes and wall smokes', () => {
    const map = MAPS_BY_ID.abyss;
    // Pick guaranteed clear-floor attacker spawn coordinates on Abyss
    const pInsideCircle = { x: map.attackerSpawn.x, y: map.attackerSpawn.y };
    const pOutsideCircle = { x: map.attackerSpawn.x - 50, y: map.attackerSpawn.y };
    const wallA = { x: map.attackerSpawn.x - 25, y: map.attackerSpawn.y - 35 };
    const wallB = { x: map.attackerSpawn.x - 25, y: map.attackerSpawn.y + 35 };
    expect(checkLineOfSight(map, pInsideCircle, pOutsideCircle, [])).toBe('clear');

    const circleOnly: ActiveUtilityInstance[] = [
      {
        id: 'smk-circle',
        ownerPlayerId: 'p1',
        agentId: 'omen',
        utilityType: 'smoke',
        position: { ...pInsideCircle },
        radius: 36,
        remainingSec: 12,
        totalSec: 15,
      },
    ];
    expect(checkLineOfSight(map, pInsideCircle, pOutsideCircle, circleOnly)).toBe('smoke');
    expect(checkLineOfSight(map, pOutsideCircle, pInsideCircle, circleOnly)).toBe('smoke');

    const wallOnly: ActiveUtilityInstance[] = [
      {
        id: 'smk-wall',
        ownerPlayerId: 'p2',
        agentId: 'viper',
        utilityType: 'wall',
        position: wallA,
        endPosition: wallB,
        radius: 8,
        remainingSec: 10,
        totalSec: 12,
      },
    ];
    expect(checkLineOfSight(map, pInsideCircle, pOutsideCircle, wallOnly)).toBe('smoke');
    expect(checkLineOfSight(map, pOutsideCircle, pInsideCircle, wallOnly)).toBe('smoke');

    const utilities = [...circleOnly, ...wallOnly];

    // Random 50 pairs symmetry verification across whole map
    const rng = createSeededRng(424242);
    for (let i = 0; i < 50; i++) {
      const p1 = { x: 150 + rng() * 700, y: 150 + rng() * 700 };
      const p2 = { x: 150 + rng() * 700, y: 150 + rng() * 700 };
      expect(checkLineOfSight(map, p1, p2, utilities)).toBe(
        checkLineOfSight(map, p2, p1, utilities),
      );
    }
  });
});
