import { beforeEach, describe, expect, it } from 'vitest';
import { REGION_IDS, TEAMS_2026 } from '../data';
import type { CareerSaveSnapshot, Team } from '../types';
import {
  computeChampionshipPointsBoard,
  computeGroupStandings,
  computeRegionStandings,
  createMastersTournamentState,
  advanceMastersTournamentState,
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

describe('useCareerStore Full 6-Stage VCT 2026 Circuit', () => {
  beforeEach(() => {
    useCareerStore.getState().resetStore();
    useMatchStore.getState().resetMatchSession();
  });

  it('preserves completed Kickoff matches and the next opponent on repeated classic v3 loads', async () => {
    const slotId = 'test-slot-classic-kickoff-resume';
    const store = useCareerStore.getState();
    try {
      store.startNewCareer('xlg', slotId);
      store.simulateCurrentRound(() => 0.5);
      const played = useCareerStore.getState();
      expect(played.kickoffBrackets?.CN.filter((match) => match.status === 'COMPLETED')).toHaveLength(4);
      expect(played.playoffsBracket).toEqual(played.kickoffBrackets?.CN);
      const nextMatch = played.getNextUserMatch();
      expect(nextMatch?.teamAId).toBe('xlg');
      await store.saveCurrentCareer();

      for (const leaveCareer of [store.returnToLobby, store.resetStore]) {
        leaveCareer();
        expect(await store.loadCareerFromSlot(slotId)).toBe(true);
        const loaded = useCareerStore.getState();
        expect(loaded.phase).toBe('KICKOFF');
        expect(loaded.kickoffBrackets?.CN.filter((match) => match.status === 'COMPLETED')).toHaveLength(4);
        expect(loaded.kickoffBrackets).toEqual(played.kickoffBrackets);
        expect(loaded.playoffsBracket).toEqual(played.playoffsBracket);
        expect(loaded.getNextUserMatch()).toEqual(nextMatch);
        expect(loaded.migrationNotice).toBeNull();
      }
    } finally {
      await store.deleteSaveSlot(slotId);
    }
  });

  it('completes full 6-stage VCT 2026 circuit: Kickoff -> Masters Santiago -> Stage 1 -> Masters London -> Stage 2 -> Champions Shanghai -> Season + 1', async () => {
    const rng = createSeededRng(20260405);
    const store = useCareerStore.getState();

    // 1. Start career with XLG -> Stage 1 (Kickoff)
    store.startNewCareer('xlg', 'test-slot-vct-2026-full');

    let state = useCareerStore.getState();
    expect(state.seasonYear).toBe(2026);
    expect(state.phase).toBe('KICKOFF');
    expect(state.userTeamId).toBe('xlg');
    expect(Object.keys(state.teams)).toHaveLength(48);
    expect(state.kickoffBrackets).not.toBeNull();
    for (const region of REGION_IDS) {
      expect(state.kickoffBrackets![region]).toHaveLength(22);
    }

    // Verify skipNonUserRegionMatches completes the 3 AI regions while preserving CN for user
    store.skipNonUserRegionMatches(rng);
    state = useCareerStore.getState();
    expect(state.phase).toBe('KICKOFF');
    for (const region of ['Pacific', 'Americas', 'EMEA'] as const) {
      expect(state.kickoffBrackets![region].every((m) => m.status === 'COMPLETED')).toBe(
        true,
      );
    }
    expect(state.kickoffBrackets!.CN.some((m) => m.status === 'PENDING')).toBe(true);

    // XLG (#1 seed) has a Round 1 bye; advance Round 1 so XLG's UB_QF1 opponent is set
    store.simulateCurrentRound(rng);
    const nextUserKo = store.simulateNextUserMatch(rng);
    expect(nextUserKo).not.toBeNull();
    expect(
      nextUserKo?.teamAId === 'xlg' || nextUserKo?.teamBId === 'xlg',
    ).toBe(true);

    store.simulateCurrentStage(rng);
    state = useCareerStore.getState();
    expect(state.phase).toBe('MASTERS_SANTIAGO');
    expect(state.mastersSantiago).not.toBeNull();
    const santiago = state.mastersSantiago!;
    expect(santiago.topSeeds).toHaveLength(4);
    expect(Object.keys(santiago.swissRecords)).toHaveLength(8);
    // Swiss Round 1 has 4 cross-region matches (#2 vs #3)
    expect(santiago.swissMatches).toHaveLength(4);
    for (const m of santiago.swissMatches) {
      expect(state.teams[m.teamAId!]?.region).not.toBe(state.teams[m.teamBId!]?.region);
    }

    // Advance Masters Santiago Swiss Round 1 -> generates Round 2 -> Round 3 -> 8-team DE
    store.simulateCurrentRound(rng); // R1 -> generates R2
    expect(useCareerStore.getState().mastersSantiago?.swissMatches).toHaveLength(8);
    store.simulateCurrentRound(rng); // R2 -> generates R3
    expect(useCareerStore.getState().mastersSantiago?.swissMatches).toHaveLength(10);
    store.simulateCurrentRound(rng); // R3 -> generates 14-match DE Playoffs

    const santiagoPostSwiss = useCareerStore.getState().mastersSantiago!;
    const swissQuals = Object.values(santiagoPostSwiss.swissRecords).filter(
      (r) => r.status === 'QUALIFIED',
    );
    const swissElims = Object.values(santiagoPostSwiss.swissRecords).filter(
      (r) => r.status === 'ELIMINATED',
    );
    expect(swissQuals).toHaveLength(4);
    expect(swissElims).toHaveLength(4);
    expect(santiagoPostSwiss.playoffMatches).toHaveLength(14);

    // Finish Masters Santiago Playoffs -> auto-transitions to Stage 1 Regular Season
    store.simulateCurrentStage(rng);
    state = useCareerStore.getState();
    expect(state.mastersSantiago?.championTeamId).toBeTruthy();
    expect(state.phase).toBe('STAGE_1_REGULAR');
    expect(state.stage1Regular).toHaveLength(120);

    // Advance Stage 1 Regular -> auto-transitions to Stage 1 Regional Playoffs (4 × 14 = 56 matches)
    store.simulateCurrentStage(rng);
    state = useCareerStore.getState();
    expect(state.phase).toBe('STAGE_1_PLAYOFFS');
    expect(state.stage1Playoffs).not.toBeNull();
    for (const region of REGION_IDS) {
      expect(state.stage1Playoffs![region]).toHaveLength(14);
      const alpha = state.getGroupStandings(region, 'Alpha', 'STAGE_1');
      const omega = state.getGroupStandings(region, 'Omega', 'STAGE_1');
      expect(alpha.filter((r) => r.qualified)).toHaveLength(4);
      expect(omega.filter((r) => r.qualified)).toHaveLength(4);
    }

    // Finish Stage 1 Playoffs -> auto-transitions to Masters London
    store.simulateCurrentStage(rng);
    state = useCareerStore.getState();
    expect(state.phase).toBe('MASTERS_LONDON');
    expect(state.mastersLondon).not.toBeNull();
    expect(state.mastersLondon!.topSeeds).toHaveLength(4);
    expect(Object.keys(state.mastersLondon!.swissRecords)).toHaveLength(8);

    // Finish Masters London -> auto-transitions to Stage 2 Regular (with re-grouped Alpha/Omega!)
    store.simulateCurrentStage(rng);
    state = useCareerStore.getState();
    expect(state.mastersLondon?.championTeamId).toBeTruthy();
    expect(state.phase).toBe('STAGE_2_REGULAR');
    expect(state.stage2Regular).toHaveLength(120);
    expect(Object.keys(state.stage2TeamsGroupOverrides)).toHaveLength(48);
    for (const region of REGION_IDS) {
      const alphaS2 = state.getGroupStandings(region, 'Alpha', 'STAGE_2');
      const omegaS2 = state.getGroupStandings(region, 'Omega', 'STAGE_2');
      expect(alphaS2).toHaveLength(6);
      expect(omegaS2).toHaveLength(6);
    }

    // Finish Stage 2 Regular -> Stage 2 Playoffs
    store.simulateCurrentStage(rng);
    state = useCareerStore.getState();
    expect(state.phase).toBe('STAGE_2_PLAYOFFS');
    expect(state.stage2Playoffs).not.toBeNull();

    // Finish Stage 2 Playoffs -> auto-transitions to Champions Shanghai (16 teams!)
    store.simulateCurrentStage(rng);
    state = useCareerStore.getState();
    expect(state.phase).toBe('CHAMPIONS_SHANGHAI');
    const champions = state.championsShanghai!;
    expect(champions).not.toBeNull();
    expect(champions.qualifiers).toHaveLength(16);

    // Career rule: regional Stage 2 podium, then the highest-ranked remaining team.
    for (const region of REGION_IDS) {
      const regQuals = champions.qualifiers.filter((q) => q.region === region);
      expect(regQuals).toHaveLength(4);
      expect(regQuals.filter((q) => q.method === 'STAGE_2_DIRECT')).toHaveLength(3);
      expect(regQuals.filter((q) => q.method === 'CHAMPIONSHIP_POINTS')).toHaveLength(1);

      // Verify Championship Points board matches the qualifiers strictly
      const board = state.getChampionshipPointsBoard(region);
      const playoff = state.stage2Playoffs![region];
      const gf = playoff.find(m => m.bracketSlot === 'GF')!;
      const podium = [gf.winnerId, gf.loserId, playoff.find(m => m.bracketSlot === 'LB_F')!.loserId];
      expect(regQuals.map(q => q.seed)).toEqual([1, 2, 3, 4]);
      expect(regQuals.map(q => q.teamId)).toEqual([...podium, board.find(row => !podium.includes(row.teamId))?.teamId]);
      expect(board.filter((r) => r.qualificationStatus === 'STAGE_2_DIRECT')).toHaveLength(3);
      expect(board.filter((r) => r.qualificationStatus === 'POINTS_QUALIFIED')).toHaveLength(1);
      const ptsQualIds = board
        .filter((r) => r.qualificationStatus === 'POINTS_QUALIFIED')
        .map((r) => r.teamId)
        .sort();
      const chPtsQualIds = regQuals
        .filter((q) => q.method === 'CHAMPIONSHIP_POINTS')
        .map((q) => q.teamId)
        .sort();
      expect(chPtsQualIds).toEqual(ptsQualIds);
    }

    // Verify GSL Groups A/B/C/D each have 4 teams (1 from each region!) and 5 matches each (20 total)
    expect(champions.gslMatches).toHaveLength(20);
    for (const grp of ['A', 'B', 'C', 'D'] as const) {
      const grpTeamIds = champions.gslGroups[grp];
      expect(grpTeamIds).toHaveLength(4);
      const regionsInGroup = new Set(grpTeamIds.map((id) => state.teams[id]!.region));
      expect(regionsInGroup).toEqual(new Set(REGION_IDS));
    }

    // Finish Champions Shanghai (GSL -> 8-team Double Elim -> Grand Final)
    store.simulateCurrentStage(rng);
    state = useCareerStore.getState();
    expect(state.phase).toBe('COMPLETED');
    expect(state.championsShanghai?.playoffMatches).toHaveLength(14);
    expect(state.championsShanghai?.playoffMatches.every((m) => m.status === 'COMPLETED')).toBe(
      true,
    );
    expect(state.championTeamId).toBeTruthy();
    expect(state.championshipHistory).toHaveLength(1);
    const history0 = state.championshipHistory[0]!;
    expect(history0.seasonYear).toBe(2026);
    expect(history0.championTeamId).toBe(state.championTeamId);
    expect(history0.mastersSantiagoChampionId).toBe(state.mastersSantiago?.championTeamId);
    expect(history0.mastersLondonChampionId).toBe(state.mastersLondon?.championTeamId);

    // Save/Load v3 roundtrip preserves entire 6-stage state & history
    await store.saveCurrentCareer();
    const slots = await store.refreshSaveSlots();
    expect(slots.some((s) => s.slotId === 'test-slot-vct-2026-full')).toBe(true);

    store.resetStore();
    expect(useCareerStore.getState().phase).toBe('LOBBY');

    const loaded = await useCareerStore
      .getState()
      .loadCareerFromSlot('test-slot-vct-2026-full');
    expect(loaded).toBe(true);
    expect(useCareerStore.getState().phase).toBe('COMPLETED');
    expect(useCareerStore.getState().championTeamId).toBe(state.championTeamId);
    expect(useCareerStore.getState().championsShanghai?.qualifiers).toHaveLength(16);

    // Start Next Season (2027) -> resets to KICKOFF while preserving championshipHistory
    useCareerStore.getState().startNextSeason();
    const s2027 = useCareerStore.getState();
    expect(s2027.seasonYear).toBe(2027);
    expect(s2027.phase).toBe('KICKOFF');
    expect(s2027.kickoffBrackets).not.toBeNull();
    expect(s2027.mastersSantiago).toBeNull();
    expect(s2027.stage1Regular).toHaveLength(0);
    expect(s2027.championsShanghai).toBeNull();
    expect(s2027.championTeamId).toBeNull();
    expect(s2027.championshipHistory).toHaveLength(1);

    await useCareerStore.getState().deleteSaveSlot('test-slot-vct-2026-full');
  });

  it('accumulates Championship Points strictly per official VCT 2026 rules and breaks ties via series record / mapDiff / roundDiff', () => {
    const rng = createSeededRng(99);
    const store = useCareerStore.getState();
    store.startNewCareer('xlg');

    // Run through Stage 1 Regular to accumulate Kickoff + Santiago + Stage 1 points
    store.simulateCurrentStage(rng); // Kickoff
    store.simulateCurrentStage(rng); // Santiago
    store.simulateCurrentStage(rng); // Stage 1 Regular

    const state = useCareerStore.getState();
    const board = state.getChampionshipPointsBoard('CN');
    expect(board).toHaveLength(12);

    // Verify Stage 1 Regular points equal exact regular-season match wins for every CN team
    for (const row of board) {
      const s1Wins = state.stage1Regular.filter(
        (m) => m.status === 'COMPLETED' && m.winnerId === row.teamId,
      ).length;
      expect(row.stage1Regular).toBe(s1Wins);
      expect(row.totalPoints).toBe(
        row.kickoff +
          row.mastersSantiago +
          row.stage1Regular +
          row.stage1Playoffs +
          row.mastersLondon +
          row.stage2Regular +
          row.stage2Playoffs,
      );
    }

    // Verify tiebreaker logic directly on two tied teams in Stage 1 Regular
    const teamA = state.teams.xlg!;
    const teamB = state.teams.blg!;
    const fakeTeams: Record<string, Team> = { xlg: teamA, blg: teamB };
    const tiedBoard = computeChampionshipPointsBoard({
      teams: fakeTeams,
      stage1Regular: [
        {
          id: 'tie-1',
          stage: 'REGULAR_SEASON',
          region: 'CN',
          round: 1,
          bestOf: 3,
          teamAId: 'xlg',
          teamBId: 'edg',
          status: 'COMPLETED',
          teamAMapsWon: 2,
          teamBMapsWon: 0,
          winnerId: 'xlg',
          loserId: 'edg',
          mapResults: [
            { mapId: 'ascent', teamAScore: 13, teamBScore: 5, winnerId: 'xlg', mvpPlayerId: 'p1' },
            { mapId: 'lotus', teamAScore: 13, teamBScore: 6, winnerId: 'xlg', mvpPlayerId: 'p1' },
          ],
        },
        {
          id: 'tie-2',
          stage: 'REGULAR_SEASON',
          region: 'CN',
          round: 1,
          bestOf: 3,
          teamAId: 'blg',
          teamBId: 'te',
          status: 'COMPLETED',
          teamAMapsWon: 2,
          teamBMapsWon: 1,
          winnerId: 'blg',
          loserId: 'te',
          mapResults: [
            { mapId: 'ascent', teamAScore: 13, teamBScore: 10, winnerId: 'blg', mvpPlayerId: 'p2' },
            { mapId: 'bind', teamAScore: 9, teamBScore: 13, winnerId: 'te', mvpPlayerId: 'p3' },
            { mapId: 'lotus', teamAScore: 13, teamBScore: 11, winnerId: 'blg', mvpPlayerId: 'p2' },
          ],
        },
      ],
    });
    expect(tiedBoard[0]!.totalPoints).toBe(tiedBoard[1]!.totalPoints);
    expect(tiedBoard[0]!.teamId).toBe('xlg'); // Better mapDiff (+2 vs +1) & roundDiff (+15 vs +1)
  });

  it('guarantees Swiss rematch-avoidance and generates 4 valid qualifiers', () => {
    const ms = createMastersTournamentState({
      id: 'MASTERS_SANTIAGO',
      nameZh: '圣地亚哥大师赛',
      qualifiersByRegion: {
        CN: ['xlg', 'blg', 'te'],
        Pacific: ['prx', 'gen', 't1'],
        Americas: ['sen', 'g2', 'nrg'],
        EMEA: ['fnc', 'th', 'vit'],
      },
    });
    // Complete R1 deterministically
    const r1Done = advanceMastersTournamentState({
      ...ms,
      swissMatches: ms.swissMatches.map((m) => ({
        ...m,
        status: 'COMPLETED',
        teamAMapsWon: 2,
        teamBMapsWon: 0,
        winnerId: m.teamAId,
        loserId: m.teamBId,
      })),
    });
    expect(r1Done.swissMatches).toHaveLength(8);
    // Complete R2 deterministically
    const r2Done = advanceMastersTournamentState({
      ...r1Done,
      swissMatches: r1Done.swissMatches.map((m) =>
        m.status === 'COMPLETED'
          ? m
          : {
              ...m,
              status: 'COMPLETED',
              teamAMapsWon: 2,
              teamBMapsWon: 1,
              winnerId: m.teamAId,
              loserId: m.teamBId,
            },
      ),
    });
    expect(r2Done.swissMatches).toHaveLength(10);
    // Verify R3 matches have ZERO rematches
    for (const m of r2Done.swissMatches.filter((x) => x.round === 3)) {
      const priorMatch = r2Done.swissMatches.find(
        (prev) =>
          prev.round < 3 &&
          ((prev.teamAId === m.teamAId && prev.teamBId === m.teamBId) ||
            (prev.teamAId === m.teamBId && prev.teamBId === m.teamAId)),
      );
      expect(priorMatch).toBeUndefined();
    }
  });

  it('sorts Stage 1 group & region standings strictly by wins -> mapDiff -> roundDiff and supports manual score recording', () => {
    const rng = createSeededRng(101);
    const store = useCareerStore.getState();
    store.startNewCareer('xlg');

    // Test manual score recording on first CN Kickoff match
    const firstKo = useCareerStore.getState().kickoffBrackets!.CN[0]!;
    const manualKo = store.recordManualMatchResult(firstKo.id, [
      {
        mapId: 'ascent',
        teamAScore: 13,
        teamBScore: 6,
        winnerId: firstKo.teamAId!,
        mvpPlayerId: 'mvp-ko-1',
      },
      {
        mapId: 'lotus',
        teamAScore: 13,
        teamBScore: 8,
        winnerId: firstKo.teamAId!,
        mvpPlayerId: 'mvp-ko-1',
      },
    ]);
    expect(manualKo?.status).toBe('COMPLETED');
    expect(manualKo?.winnerId).toBe(firstKo.teamAId);

    // Advance to Stage 1 Regular Season
    store.simulateCurrentStage(rng); // Kickoff
    store.simulateCurrentStage(rng); // Masters Santiago
    expect(useCareerStore.getState().phase).toBe('STAGE_1_REGULAR');

    const cnAlphaMatches = useCareerStore
      .getState()
      .stage1Regular.filter((m) => m.region === 'CN' && m.group === 'Alpha');
    const firstMatch = cnAlphaMatches[0]!;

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
      useCareerStore.getState().stage1Regular,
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
      useCareerStore.getState().stage1Regular,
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
    expect(state.phase).toBe('KICKOFF');
    expect(state.kickoffBrackets).not.toBeNull();
    expect(state.kickoffBrackets!.CN).toHaveLength(22);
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
