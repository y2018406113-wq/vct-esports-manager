import { beforeEach, describe, expect, it } from 'vitest';
import { REGION_IDS, TEAMS_2026 } from '../data';
import type { CareerSaveSnapshot } from '../types';
import {
  computeGroupStandings,
  computeRegionStandings,
  saveCareerSnapshot,
  useCareerStore,
  useMatchStore,
} from './index';

function createSeededRng(seed = 2026): () => number {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

describe('useCareerStore Full Season Flow', () => {
  beforeEach(() => {
    useCareerStore.getState().resetStore();
    useMatchStore.getState().resetMatchSession();
  });

  it('completes full VCT season: 48 teams -> 120 Alpha/Omega matches -> 14-match double elim -> champion -> Season + 1', async () => {
    const rng = createSeededRng(42);
    const store = useCareerStore.getState();

    // 1. Select XLG and start career
    store.startNewCareer('xlg', 'test-slot-xlg-v2');

    let state = useCareerStore.getState();
    expect(state.seasonYear).toBe(2026);
    expect(state.phase).toBe('REGULAR_SEASON');
    expect(state.userTeamId).toBe('xlg');
    expect(Object.keys(state.teams)).toHaveLength(48);
    expect(state.regularSchedule).toHaveLength(120);
    expect(state.playoffsBracket).toHaveLength(0);
    expect(state.championTeamId).toBeNull();
    expect(state.championshipHistory).toHaveLength(0);

    // Verify each region has 30 BO3 matches (15 Alpha + 15 Omega across 5 weeks)
    for (const region of REGION_IDS) {
      const regionMatches = state.regularSchedule.filter((m) => m.region === region);
      expect(regionMatches).toHaveLength(30);
      expect(regionMatches.filter((m) => m.group === 'Alpha')).toHaveLength(15);
      expect(regionMatches.filter((m) => m.group === 'Omega')).toHaveLength(15);
    }

    // Verify user next match simulation targets user's team
    const firstUserMatch = store.simulateNextUserRegularMatch(rng);
    expect(firstUserMatch).not.toBeNull();
    expect(
      firstUserMatch?.teamAId === 'xlg' || firstUserMatch?.teamBId === 'xlg',
    ).toBe(true);

    // 2. Simulate remaining Week 1 matches (23 remaining out of 24)
    const week1Results = store.simulateRegularRound(1, rng);
    expect(week1Results).toHaveLength(23);
    expect(
      useCareerStore
        .getState()
        .regularSchedule.filter((m) => m.status === 'COMPLETED'),
    ).toHaveLength(24);
    expect(useCareerStore.getState().currentWeek).toBe(2);

    // Simulate remaining regular season (Weeks 2..5)
    store.simulateAllRegularSeason(rng);

    // 3. Verify all 120 regular matches completed & Top 8 Double Elimination (14 matches) auto-generated
    state = useCareerStore.getState();
    expect(
      state.regularSchedule.every((m) => m.status === 'COMPLETED'),
    ).toBe(true);
    expect(state.phase).toBe('INTERNATIONAL_PLAYOFFS');
    expect(state.playoffsBracket).toHaveLength(14);

    // Verify Alpha #1 and Omega #1 from each region qualified into UB_QF1..UB_QF4
    const expectedQualifiers = new Set<string>();
    for (const region of REGION_IDS) {
      const alphaStandings = state.getGroupStandings(region, 'Alpha');
      const omegaStandings = state.getGroupStandings(region, 'Omega');
      expect(alphaStandings).toHaveLength(6);
      expect(omegaStandings).toHaveLength(6);
      expect(alphaStandings[0]?.qualified).toBe(true);
      expect(omegaStandings[0]?.qualified).toBe(true);
      expect(alphaStandings.slice(1).every((r) => !r.qualified)).toBe(true);
      expect(omegaStandings.slice(1).every((r) => !r.qualified)).toBe(true);

      expectedQualifiers.add(alphaStandings[0]!.teamId);
      expectedQualifiers.add(omegaStandings[0]!.teamId);
    }
    expect(expectedQualifiers.size).toBe(8);

    const ubQfMatches = state.playoffsBracket.filter((m) =>
      m.bracketSlot?.startsWith('UB_QF'),
    );
    expect(ubQfMatches).toHaveLength(4);
    const ubQfTeams = new Set<string>();
    for (const qf of ubQfMatches) {
      expect(qf.teamAId).toBeTruthy();
      expect(qf.teamBId).toBeTruthy();
      expect(qf.bestOf).toBe(3);
      ubQfTeams.add(qf.teamAId!);
      ubQfTeams.add(qf.teamBId!);
      // Cross-region UB QF pairing
      expect(state.teams[qf.teamAId!]?.region).not.toBe(
        state.teams[qf.teamBId!]?.region,
      );
    }
    expect(ubQfTeams).toEqual(expectedQualifiers);

    // 4. Advance playoffs round-by-round to verify UB -> LB drop, cross-drop, BO5 LB_F & GF
    const r1 = useCareerStore.getState().simulateCurrentPlayoffRound(rng);
    expect(r1).toHaveLength(4); // UB_QF1..4

    state = useCareerStore.getState();
    const bySlot = new Map(state.playoffsBracket.map((m) => [m.bracketSlot, m]));
    // Verify UB QF losers dropped into LB_R1_1 and LB_R1_2
    expect(bySlot.get('LB_R1_1')?.teamAId).toBe(bySlot.get('UB_QF1')?.loserId);
    expect(bySlot.get('LB_R1_1')?.teamBId).toBe(bySlot.get('UB_QF2')?.loserId);
    expect(bySlot.get('LB_R1_2')?.teamAId).toBe(bySlot.get('UB_QF3')?.loserId);
    expect(bySlot.get('LB_R1_2')?.teamBId).toBe(bySlot.get('UB_QF4')?.loserId);

    // Round 2: UB_SF1..2 + LB_R1_1..2
    const r2 = useCareerStore.getState().simulateCurrentPlayoffRound(rng);
    expect(r2).toHaveLength(4);

    state = useCareerStore.getState();
    const r2BySlot = new Map(state.playoffsBracket.map((m) => [m.bracketSlot, m]));
    // Verify UB SF losers cross-dropped into LB_QF1 (LB_R1_1 winner vs UB_SF2 loser)
    // and LB_QF2 (LB_R1_2 winner vs UB_SF1 loser)
    expect(r2BySlot.get('LB_QF1')?.teamAId).toBe(r2BySlot.get('LB_R1_1')?.winnerId);
    expect(r2BySlot.get('LB_QF1')?.teamBId).toBe(r2BySlot.get('UB_SF2')?.loserId);
    expect(r2BySlot.get('LB_QF2')?.teamAId).toBe(r2BySlot.get('LB_R1_2')?.winnerId);
    expect(r2BySlot.get('LB_QF2')?.teamBId).toBe(r2BySlot.get('UB_SF1')?.loserId);

    // Round 3: UB_F + LB_QF1..2
    const r3 = useCareerStore.getState().simulateCurrentPlayoffRound(rng);
    expect(r3).toHaveLength(3);

    // Round 4: LB_SF
    const r4 = useCareerStore.getState().simulateCurrentPlayoffRound(rng);
    expect(r4).toHaveLength(1);
    expect(r4[0]?.bracketSlot).toBe('LB_SF');

    // Round 5: LB_F (BO5: UB_F loser vs LB_SF winner)
    const lbFBefore = useCareerStore
      .getState()
      .playoffsBracket.find((m) => m.bracketSlot === 'LB_F');
    expect(lbFBefore?.bestOf).toBe(5);
    const r5 = useCareerStore.getState().simulateCurrentPlayoffRound(rng);
    expect(r5).toHaveLength(1);
    expect(r5[0]?.bracketSlot).toBe('LB_F');

    // Round 6: GF (BO5 with Upper Bracket advantage)
    const gfBefore = useCareerStore
      .getState()
      .playoffsBracket.find((m) => m.bracketSlot === 'GF');
    expect(gfBefore?.bestOf).toBe(5);
    expect(gfBefore?.upperBracketAdvantage).toBe(true);
    const r6 = useCareerStore.getState().simulateCurrentPlayoffRound(rng);
    expect(r6).toHaveLength(1);
    expect(r6[0]?.bracketSlot).toBe('GF');

    // 5. Verify champion is crowned & recorded in championshipHistory
    state = useCareerStore.getState();
    expect(state.phase).toBe('COMPLETED');
    expect(state.championTeamId).toBeTruthy();
    expect(state.teams[state.championTeamId!]).toBeDefined();
    expect(state.championshipHistory).toHaveLength(1);
    expect(state.championshipHistory[0]?.seasonYear).toBe(2026);
    expect(state.championshipHistory[0]?.championTeamId).toBe(state.championTeamId);

    const grandFinal = state.playoffsBracket.find((m) => m.bracketSlot === 'GF');
    expect(grandFinal?.status).toBe('COMPLETED');
    expect(grandFinal?.winnerId).toBe(state.championTeamId);

    // 6. Verify save/load roundtrip preserves 48-team & double-elim history
    await store.saveCurrentCareer();
    const slots = await store.refreshSaveSlots();
    expect(slots.some((s) => s.slotId === 'test-slot-xlg-v2')).toBe(true);

    store.resetStore();
    expect(useCareerStore.getState().phase).toBe('LOBBY');

    const loaded = await useCareerStore
      .getState()
      .loadCareerFromSlot('test-slot-xlg-v2');
    expect(loaded).toBe(true);
    expect(useCareerStore.getState().championTeamId).toBe(state.championTeamId);
    expect(useCareerStore.getState().championshipHistory).toHaveLength(1);

    // 7. Start Next Season (2027) and verify smooth reset with preserved championshipHistory
    useCareerStore.getState().startNextSeason();
    const s2027 = useCareerStore.getState();
    expect(s2027.seasonYear).toBe(2027);
    expect(s2027.phase).toBe('REGULAR_SEASON');
    expect(s2027.currentWeek).toBe(1);
    expect(s2027.regularSchedule).toHaveLength(120);
    expect(s2027.playoffsBracket).toHaveLength(0);
    expect(s2027.championTeamId).toBeNull();
    expect(s2027.championshipHistory).toHaveLength(1);

    await useCareerStore.getState().deleteSaveSlot('test-slot-xlg-v2');
  });

  it('supports simulateNextPlayoffMatch and simulateAllPlayoffs across all 14 matches', () => {
    const rng = createSeededRng(777);
    const store = useCareerStore.getState();
    store.startNewCareer('edg');
    store.simulateAllRegularSeason(rng);

    const firstPlayoff = store.simulateNextPlayoffMatch(rng);
    expect(firstPlayoff).not.toBeNull();

    store.simulateAllPlayoffs(rng);
    const state = useCareerStore.getState();
    expect(state.phase).toBe('COMPLETED');
    expect(state.playoffsBracket.every((m) => m.status === 'COMPLETED')).toBe(true);
    expect(state.championTeamId).toBeTruthy();
  });

  it('sorts group & region standings strictly by wins -> mapDiff -> roundDiff and supports manual score recording', () => {
    const store = useCareerStore.getState();
    store.startNewCareer('xlg');

    const cnAlphaMatches = useCareerStore
      .getState()
      .regularSchedule.filter((m) => m.region === 'CN' && m.group === 'Alpha');
    const firstMatch = cnAlphaMatches[0]!;
    expect(firstMatch.teamAId).toBeTruthy();
    expect(firstMatch.teamBId).toBeTruthy();

    const recorded = store.recordManualMatchResult(firstMatch.id, [
      {
        mapId: 'ascent',
        teamAScore: 13,
        teamBScore: 5,
        winnerId: firstMatch.teamAId!,
        mvpPlayerId: 'mvp-1',
      },
      {
        mapId: 'lotus',
        teamAScore: 13,
        teamBScore: 7,
        winnerId: firstMatch.teamAId!,
        mvpPlayerId: 'mvp-2',
      },
    ]);

    expect(recorded?.status).toBe('COMPLETED');
    expect(recorded?.teamAMapsWon).toBe(2);
    expect(recorded?.teamBMapsWon).toBe(0);

    const groupStandings = computeGroupStandings(
      'CN',
      'Alpha',
      useCareerStore.getState().teams,
      useCareerStore.getState().regularSchedule,
    );
    expect(groupStandings).toHaveLength(6);
    expect(groupStandings[0]?.teamId).toBe(firstMatch.teamAId);
    expect(groupStandings[0]?.wins).toBe(1);
    expect(groupStandings[0]?.mapDiff).toBe(2);
    expect(groupStandings[0]?.roundDiff).toBe(14);
    expect(groupStandings[0]?.qualified).toBe(true);

    const regionStandings = computeRegionStandings(
      'CN',
      useCareerStore.getState().teams,
      useCareerStore.getState().regularSchedule,
    );
    expect(regionStandings).toHaveLength(12);
    expect(regionStandings[0]?.teamId).toBe(firstMatch.teamAId);
  });

  it('safely migrates legacy v1 16-team / single-elim snapshots without crashing', async () => {
    const legacyTeamsSubset = Object.fromEntries(
      TEAMS_2026.slice(0, 16).map((t) => [t.id, t]),
    );

    const legacySnapshot: CareerSaveSnapshot = {
      version: 1,
      slotId: 'legacy-v1-slot',
      seasonYear: 2026,
      phase: 'COMPLETED',
      userTeamId: 'xlg',
      currentWeek: 3,
      teams: legacyTeamsSubset,
      regularSchedule: [],
      playoffsBracket: [
        {
          id: 'po-f1',
          stage: 'PLAYOFFS',
          round: 3,
          bestOf: 5,
          teamAId: 'xlg',
          teamBId: 'fnc',
          status: 'COMPLETED',
          teamAMapsWon: 3,
          teamBMapsWon: 2,
          winnerId: 'xlg',
          mapResults: [],
        },
      ],
      championTeamId: 'xlg',
      clubFinance: {
        balance: 900000,
        prizeMoneyEarned: 150000,
        weeklyUpkeep: 28000,
        ledger: [],
      },
      scrimQuota: {
        remainingThisWeek: 3,
        maxPerWeek: 3,
        history: [],
      },
      freeAgents: [],
      customPlaybooks: [],
      matchHeatmaps: {},
      updatedAt: new Date().toISOString(),
    };

    await saveCareerSnapshot(legacySnapshot);
    const loaded = await useCareerStore
      .getState()
      .loadCareerFromSlot('legacy-v1-slot');
    expect(loaded).toBe(true);

    const state = useCareerStore.getState();
    expect(Object.keys(state.teams)).toHaveLength(48);
    expect(state.regularSchedule).toHaveLength(120);
    expect(state.phase).toBe('REGULAR_SEASON');
    expect(state.seasonYear).toBe(2027);
    expect(state.championshipHistory).toHaveLength(1);
    expect(state.championshipHistory[0]?.championTeamId).toBe('xlg');
    expect(state.migrationNotice).toBeTruthy();

    await useCareerStore.getState().deleteSaveSlot('legacy-v1-slot');
  });

  it('initializes and updates useMatchStore 60fps skeleton cleanly', () => {
    const matchStore = useMatchStore.getState();
    matchStore.initMatchSession({
      matchId: 'test-series-1',
      teamAId: 'xlg',
      teamBId: 'edg',
      bestOf: 3,
      mapOrder: ['ascent', 'bind', 'lotus'],
      initialPlayers: [
        {
          playerId: 'xlg-zmjjkk',
          handle: 'ZmjjKK',
          teamSide: 'A',
          agentId: 'jett',
          hp: 100,
          armor: 50,
          credits: 800,
          alive: true,
          kills: 0,
          deaths: 0,
          assists: 0,
          weaponId: 'classic',
          hasSpike: false,
          ultPoints: 0,
          maxUltPoints: 8,
          position: { x: 500, y: 880 },
          facingRad: -Math.PI / 2,
          microCommand: 'AUTO',
        },
      ],
    });

    matchStore.setPlayerMicroCommand('xlg-zmjjkk', 'AGGRESSIVE_PEEK');
    const pausedOk = matchStore.triggerTacticalTimeout('A', 'CLUTCH_COMPOSURE');
    expect(pausedOk).toBe(true);

    const updated = useMatchStore.getState();
    expect(updated.phase).toBe('TACTICAL_TIMEOUT');
    expect(updated.timeout.teamATimeoutsLeft).toBe(1);
    expect(updated.players['xlg-zmjjkk']?.microCommand).toBe('AGGRESSIVE_PEEK');
  });
});
