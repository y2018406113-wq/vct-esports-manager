import { beforeEach, describe, expect, it } from 'vitest';
import { REGION_IDS } from '../data';
import { computeRegionStandings, useCareerStore, useMatchStore } from './index';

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

  it('completes full season: select XLG -> 24 regular matches -> Top 8 bracket -> 7 playoffs -> champion', async () => {
    const rng = createSeededRng(42);
    const store = useCareerStore.getState();

    // 1. Select XLG and start career
    store.startNewCareer('xlg', 'test-slot-xlg');

    let state = useCareerStore.getState();
    expect(state.phase).toBe('REGULAR_SEASON');
    expect(state.userTeamId).toBe('xlg');
    expect(state.regularSchedule).toHaveLength(24);
    expect(state.playoffsBracket).toHaveLength(0);
    expect(state.championTeamId).toBeNull();

    // Verify each region has exactly 6 BO3 matches (3 rounds x 2 matches)
    for (const region of REGION_IDS) {
      const regionMatches = state.regularSchedule.filter((m) => m.region === region);
      expect(regionMatches).toHaveLength(6);
    }

    // 2. Simulate Round 1 (8 matches), then remaining regular season (16 matches)
    const round1Results = store.simulateRegularRound(1, rng);
    expect(round1Results).toHaveLength(8);
    expect(
      useCareerStore
        .getState()
        .regularSchedule.filter((m) => m.status === 'COMPLETED'),
    ).toHaveLength(8);

    store.simulateAllRegularSeason(rng);

    // 3. Verify all 24 regular matches completed & Top 8 bracket auto-generated
    state = useCareerStore.getState();
    expect(
      state.regularSchedule.every((m) => m.status === 'COMPLETED'),
    ).toBe(true);
    expect(state.phase).toBe('INTERNATIONAL_PLAYOFFS');
    expect(state.playoffsBracket).toHaveLength(7);

    // Verify Top 2 from each region entered QF1..QF4
    const expectedQualifiers = new Set<string>();
    for (const region of REGION_IDS) {
      const standings = state.getRegionStandings(region);
      expect(standings).toHaveLength(4);
      expect(standings[0]?.qualified).toBe(true);
      expect(standings[1]?.qualified).toBe(true);
      expect(standings[2]?.qualified).toBe(false);
      expect(standings[3]?.qualified).toBe(false);
      expectedQualifiers.add(standings[0]!.teamId);
      expectedQualifiers.add(standings[1]!.teamId);
    }
    expect(expectedQualifiers.size).toBe(8);

    const qfMatches = state.playoffsBracket.filter((m) => m.round === 1);
    expect(qfMatches).toHaveLength(4);
    const qfTeams = new Set<string>();
    for (const qf of qfMatches) {
      expect(qf.teamAId).toBeTruthy();
      expect(qf.teamBId).toBeTruthy();
      qfTeams.add(qf.teamAId!);
      qfTeams.add(qf.teamBId!);
      // Ensure cross-region QF pairing
      expect(state.teams[qf.teamAId!]?.region).not.toBe(
        state.teams[qf.teamBId!]?.region,
      );
    }
    expect(qfTeams).toEqual(expectedQualifiers);

    // 4. Simulate all 7 knockout matches one by one via simulateNextPlayoffMatch
    let simulatedPlayoffCount = 0;
    while (true) {
      const completed = useCareerStore.getState().simulateNextPlayoffMatch(rng);
      if (!completed) break;
      simulatedPlayoffCount += 1;
    }
    expect(simulatedPlayoffCount).toBe(7);

    // 5. Verify champion is crowned
    state = useCareerStore.getState();
    expect(state.phase).toBe('COMPLETED');
    expect(state.championTeamId).toBeTruthy();
    expect(state.teams[state.championTeamId!]).toBeDefined();

    const grandFinal = state.playoffsBracket.find((m) => m.bracketSlot === 'F1');
    expect(grandFinal?.status).toBe('COMPLETED');
    expect(grandFinal?.winnerId).toBe(state.championTeamId);

    // 6. Verify save/load fallback persistence roundtrip
    await store.saveCurrentCareer();
    const slots = await store.refreshSaveSlots();
    expect(slots.some((s) => s.slotId === 'test-slot-xlg')).toBe(true);

    store.resetStore();
    expect(useCareerStore.getState().phase).toBe('LOBBY');

    const loaded = await useCareerStore
      .getState()
      .loadCareerFromSlot('test-slot-xlg');
    expect(loaded).toBe(true);
    expect(useCareerStore.getState().championTeamId).toBe(state.championTeamId);

    await useCareerStore.getState().deleteSaveSlot('test-slot-xlg');
  });

  it('sorts standings strictly by wins -> mapDiff -> roundDiff and supports manual score recording', () => {
    const store = useCareerStore.getState();
    store.startNewCareer('xlg');

    const cnMatches = useCareerStore
      .getState()
      .regularSchedule.filter((m) => m.region === 'CN');
    const firstMatch = cnMatches[0]!;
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

    const standings = computeRegionStandings(
      'CN',
      useCareerStore.getState().teams,
      useCareerStore.getState().regularSchedule,
    );
    expect(standings[0]?.teamId).toBe(firstMatch.teamAId);
    expect(standings[0]?.wins).toBe(1);
    expect(standings[0]?.mapDiff).toBe(2);
    expect(standings[0]?.roundDiff).toBe(14);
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
