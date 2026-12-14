import { describe, expect, it } from 'vitest';
import { REGION_IDS } from '../data';
import { loadCareerSnapshot, saveCareerSnapshot } from './storage';
import { cumulativeStandings2024 } from './format2024';
import { extractBracketTopPlacements } from './tournamentEngine';
import { useCareerStore } from './useCareerStore';

const career = useCareerStore.getState;
const seeded = () => {
  let seed = 73;
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
};

describe('historical calendar', () => {
  it('counts 2024 cross-group results once, including when reviewing a saved playoff', async () => {
    const slot = 'hist-2024:cross-group-standings';
    const rng = seeded();
    career().startNewCareer('hist-2024:edg', slot);
    career().simulateCurrentStage(rng);
    career().simulateCurrentStage(rng);
    expect(career().phase).toBe('STAGE_1_REGULAR');

    const match = career().simulateNextUserRegularMatch(rng)!;
    const standings = (region: typeof REGION_IDS[number], stage: 'STAGE_1' | 'STAGE_2' = 'STAGE_1') =>
      (['Alpha', 'Omega'] as const).flatMap(group => career().getGroupStandings(region, group, stage));
    const firstTable = standings('CN');
    expect(firstTable.filter(row => row.group === 'Alpha')).toHaveLength(5);
    expect(firstTable.filter(row => row.group === 'Omega')).toHaveLength(6);
    const firstRows = standings('CN').filter(row => row.played > 0);
    expect(firstRows).toHaveLength(2);
    expect(new Set(firstRows.map(row => row.group)).size).toBe(2);
    const mapDiff = match.teamAMapsWon - match.teamBMapsWon;
    const roundDiff = match.mapResults.reduce((diff, map) => diff + map.teamAScore - map.teamBScore, 0);
    const winner = match.winnerId === match.teamAId;
    expect(firstRows.find(row => row.teamId === match.teamAId)).toMatchObject({ played: 1, wins: Number(winner), losses: Number(!winner), mapDiff, roundDiff });
    expect(firstRows.find(row => row.teamId === match.teamBId)).toMatchObject({ played: 1, wins: Number(!winner), losses: Number(winner), mapDiff: -mapDiff || 0, roundDiff: -roundDiff || 0 });
    expect(firstRows.find(row => row.wins === 1)?.rank).toBe(1);
    expect(standings('Pacific').every(row => row.played === 0)).toBe(true);
    expect(standings('CN', 'STAGE_2').every(row => row.played === 0)).toBe(true);
    expect(career().simulateMatch(match.id, rng)).toBeNull();

    career().simulateAllRegularSeason(rng);
    expect(career().phase).toBe('STAGE_1_PLAYOFFS');
    expect(career().stage1Regular.filter(m => m.status === 'COMPLETED')).toHaveLength(120);
    for (const region of REGION_IDS) {
      const rows = standings(region);
      expect(rows.reduce((total, row) => total + row.wins, 0)).toBe(30);
      expect(rows.reduce((total, row) => total + row.losses, 0)).toBe(30);
      expect(rows.reduce((total, row) => total + row.mapDiff, 0)).toBe(0);
      expect(rows.reduce((total, row) => total + row.roundDiff, 0)).toBe(0);
      const entrants = new Set(career().stage1Playoffs![region].flatMap(m => [m.teamAId, m.teamBId]).filter(Boolean));
      expect(entrants.size).toBe(6);
      expect(new Set(rows.filter(row => row.qualified).map(row => row.teamId))).toEqual(entrants);
    }
    career().simulateCurrentRound(rng);
    const results = structuredClone(career().stage1Regular);
    const bracket = structuredClone(career().stage1Playoffs);
    const points = career().getChampionshipPointsBoard('CN');
    expect(points.reduce((total, row) => total + row.stage1Regular, 0)).toBe(30);
    const rows = standings('CN');
    await career().saveCurrentCareer();
    for (let reload = 0; reload < 2; reload++) {
      career().returnToLobby();
      expect(await career().loadCareerFromSlot(slot)).toBe(true);
      expect(standings('CN')).toEqual(rows);
      expect(career().getChampionshipPointsBoard('CN')).toEqual(points);
      expect(career().stage1Regular).toEqual(results);
      expect(career().stage1Playoffs).toEqual(bracket);
    }
    career().simulateCurrentStage(rng);
    career().simulateCurrentStage(rng);
    expect(career().phase).toBe('STAGE_2_REGULAR');
    expect(standings('CN')).toEqual(rows);
    expect(standings('CN', 'STAGE_2').every(row => row.played === 0)).toBe(true);
  });

  it('ranks the 2024 Stage 2 field across both regular seasons and uses the actual bracket for qualification', async () => {
    const rng = seeded();
    const slot = 'hist-2024:stage2-qualification';
    career().startNewCareer('hist-2024:edg', slot);
    for (let i = 0; i < 5; i += 1) career().simulateCurrentStage(rng);
    expect(career().phase).toBe('STAGE_2_REGULAR');

    const cumulative = (region: typeof REGION_IDS[number]) => {
      const { teams, stage1Regular, stage2Regular, stage2Playoffs } = career();
      return cumulativeStandings2024(teams, region, stage1Regular, stage2Regular, stage2Playoffs?.[region]);
    };
    expect(cumulative('CN').filter(row => row.qualified)).toHaveLength(6);
    expect(cumulative('CN').reduce((count, row) => count + row.played, 0)).toBe(60);
    expect(career().getRegionStandings('CN', 'STAGE_2').every(row => row.played === 0)).toBe(true);

    career().simulateAllRegularSeason(rng);
    expect(career().phase).toBe('STAGE_2_PLAYOFFS');
    for (const region of REGION_IDS) {
      const ranks = cumulative(region);
      expect(ranks).toHaveLength(11);
      expect(ranks.every(row => row.played === 10)).toBe(true);
      const bracket = career().stage2Playoffs![region];
      const match = (slot: string) => bracket.find(m => m.bracketSlot === slot)!;
      expect(ranks.filter(row => row.qualified).map(row => row.teamId)).toEqual([
        match('UB_SF1').teamAId, match('UB_SF2').teamAId, match('UB_QF2').teamAId,
        match('UB_QF1').teamAId, match('UB_QF1').teamBId, match('UB_QF2').teamBId,
      ]);
    }

    const ranks = cumulative('CN');
    expect(career().getRegionStandings('CN', 'STAGE_2').every(row => row.played === 4 || row.played === 5)).toBe(true);
    // Load an imported bracket with a different sixth seed already in play.
    const bracket = career().stage2Playoffs!.CN.map(match => match.bracketSlot === 'UB_QF2'
      ? { ...match, teamBId: ranks[6]!.teamId } : match);
    useCareerStore.setState({ stage2Playoffs: { ...career().stage2Playoffs!, CN: bracket }, playoffsBracket: bracket });
    career().simulateCurrentRound(rng);
    const playedBracket = structuredClone(career().stage2Playoffs);
    const points = career().getChampionshipPointsBoard('CN');
    expect(playedBracket?.CN.some(m => m.status === 'COMPLETED')).toBe(true);
    await career().saveCurrentCareer();
    career().returnToLobby();
    expect(await career().loadCareerFromSlot(slot)).toBe(true);
    expect(career().stage2Playoffs).toEqual(playedBracket);
    expect(career().getChampionshipPointsBoard('CN')).toEqual(points);
    expect(cumulative('CN')).toEqual(ranks.map((row, index) => ({ ...row, qualified: index < 5 || index === 6 })));
  });

  it.each([2025, 2026] as const)('opens %i with the regional Kickoff and keeps the earned seeds on reload', async (year) => {
    const slot = `hist-${year}:kickoff-save`;
    career().startNewCareer(`hist-${year}:edg`, slot);
    const rng = seeded();
    expect(career().phase).toBe('KICKOFF');
    expect(career().getNextUserMatch()).toBeNull(); // EDG holds a sourced bye in both fresh seasons.
    career().simulateCurrentRound(rng);
    const next = career().getNextUserMatch();
    expect(next?.tournamentId).toBe('KICKOFF');
    const opens = structuredClone(career().kickoffBrackets);
    await career().saveCurrentCareer();
    career().returnToLobby();
    expect(await career().loadCareerFromSlot(slot)).toBe(true);
    expect(career().getNextUserMatch()).toEqual(next);
    expect(career().kickoffBrackets).toEqual(opens);
    career().simulateCurrentStage(rng);
    expect(career().phase).toBe('MASTERS_SANTIAGO');
    const masters = career().mastersSantiago!;
    expect(masters.nameZh).toContain(year === 2025 ? '曼谷' : '圣地亚哥');
    expect(masters.topSeeds).toHaveLength(year === 2025 ? 0 : 4);
    expect(Object.keys(masters.swissRecords)).toHaveLength(8);
    const seeds = [...masters.topSeeds, ...Object.values(masters.swissRecords)];
    for (const region of REGION_IDS) {
      const result = extractBracketTopPlacements(career().kickoffBrackets![region]);
      const expected = [result.first, result.second, result.third].slice(0, year === 2025 ? 2 : 3);
      expect(seeds.filter(s => s.region === region).map(s => s.teamId).sort()).toEqual(expected.sort());
    }
    career().simulateCurrentStage(rng);
    expect(career().phase).toBe('STAGE_1_REGULAR');
    expect(career().mastersSantiago?.swissMatches).toHaveLength(10);
    expect(career().mastersSantiago?.playoffMatches).toHaveLength(year === 2025 ? 6 : 14);
    expect(career().mastersSantiago?.championTeamId).toBeTruthy();
    expect(career().getNextUserMatch()?.originalFixture?.sourceId).toBeDefined();
    for (const region of REGION_IDS) {
      const matches = career().kickoffBrackets![region];
      expect(matches).toHaveLength(year === 2025 ? 22 : region === 'EMEA' ? 27 : 30);
      expect(matches.every(m => m.status === 'COMPLETED' && m.winnerId && m.teamAId !== m.teamBId)).toBe(true);
      const { first, second, third, fourth } = extractBracketTopPlacements(matches);
      expect(new Set([first, second, third, fourth]).size).toBe(4);
      expect(matches.filter(m => m.bestOf === 5)).toHaveLength(year === 2025 ? 2 : 3);
      if (year === 2026) {
        expect([first, second, third]).toEqual(['UB_F', 'MB_F', 'LB_F'].map(s => matches.find(m => m.bracketSlot === s)?.winnerId));
        const field = new Set(matches.flatMap(m => [m.teamAId, m.teamBId]));
        expect(field.size).toBe(region === 'EMEA' ? 11 : 12);
        expect(field.has('hist-2026:ef')).toBe(false);
        for (const id of field) {
          const losses = matches.filter(m => m.loserId === id).length;
          expect(losses).toBe(id === first ? 0 : id === second ? 1 : id === third ? 2 : 3);
        }
      }
    }
  });

  it('seeds all four 2025 Stage 1 playoffs from played groups and persists final scores and honors once', async () => {
    const slot = 'hist-2025:playoffs-test';
    career().startNewCareer('hist-2025:edg', slot);
    const rng = seeded();
    career().simulateCurrentStage(rng);
    career().simulateCurrentStage(rng);
    career().simulateCurrentStage(rng);
    const state = career();
    expect(state.phase).toBe('STAGE_1_PLAYOFFS');
    expect(state.stage1Regular.filter(m => m.status === 'COMPLETED')).toHaveLength(120);
    for (const region of REGION_IDS) {
      const bracket = state.stage1Playoffs![region];
      const alpha = state.getGroupStandings(region, 'Alpha');
      const omega = state.getGroupStandings(region, 'Omega');
      const bySlot = (slotId: string) => bracket.find(m => m.bracketSlot === slotId);
      expect(bracket).toHaveLength(12);
      expect(bracket.every(m => m.status === 'PENDING' && m.id.startsWith('hist-2025:') && !m.originalFixture)).toBe(true);
      expect(bySlot('UB_QF1')).toMatchObject({ teamAId: alpha[1]!.teamId, teamBId: omega[2]!.teamId });
      expect(bySlot('UB_QF3')).toMatchObject({ teamAId: omega[1]!.teamId, teamBId: alpha[2]!.teamId });
      expect(bySlot('UB_SF1')?.teamBId).toBe(omega[0]!.teamId);
      expect(bySlot('UB_SF2')?.teamBId).toBe(alpha[0]!.teamId);
      expect(bySlot('LB_R1_1')?.teamBId).toBe(alpha[3]!.teamId);
      expect(bySlot('LB_R1_2')?.teamBId).toBe(omega[3]!.teamId);
    }
    career().simulateCurrentStage(rng);
    expect(career().phase).toBe('MASTERS_LONDON');
    const finished = career().stage1Playoffs!;
    const toronto = career().mastersLondon!;
    expect(toronto.nameZh).toContain('多伦多');
    const honors = career().historical?.playoffHonors;
    expect(honors).toHaveLength(4);
    for (const region of REGION_IDS) {
      const final = finished[region].find(m => m.bracketSlot === 'GF')!;
      expect(final).toMatchObject({ status: 'COMPLETED', bestOf: 5 });
      expect(honors?.find(h => h.region === region)).toMatchObject({ year: 2025, stage: 1, teamId: final.winnerId });
      expect(career().simulateMatch(final.id, rng)).toBeNull();
      const seed = toronto.topSeeds.find(s => s.region === region);
      const { second, third } = extractBracketTopPlacements(finished[region]);
      expect(seed?.teamId).toBe(final.winnerId);
      expect(Object.values(toronto.swissRecords).filter(r => r.region === region).map(r => r.teamId)).toEqual([second, third]);
    }
    await career().saveCurrentCareer();
    career().returnToLobby();
    expect(await career().loadCareerFromSlot(slot)).toBe(true);
    expect(career().stage1Playoffs).toEqual(finished);
    expect(career().historical?.playoffHonors).toEqual(honors);
    expect(career().mastersLondon).toEqual(toronto);
    career().simulateCurrentStage(rng);
    expect(career().phase).toBe('STAGE_2_REGULAR');
    const playedToronto = career().mastersLondon!;
    expect(playedToronto.championTeamId).toBeTruthy();
    expect(playedToronto.playoffMatches).toHaveLength(14);
    expect(playedToronto.swissMatches).toHaveLength(10);
    await career().saveCurrentCareer();
    career().returnToLobby();
    expect(await career().loadCareerFromSlot(slot)).toBe(true);
    expect(career().mastersLondon).toEqual(playedToronto);
    expect(career().getNextUserMatch()?.originalFixture?.sourceId).toBeDefined();
  });

  it('restores a cloned 2025 V4 Stage 2 save without playoff fields and keeps its existing results', async () => {
    const slot = 'hist-2025:pre-playoffs-v4';
    career().startNewCareer('hist-2025:edg', slot);
    const rng = seeded();
    career().simulateCurrentStage(rng);
    career().simulateCurrentStage(rng);
    career().simulateCurrentStage(rng);
    career().simulateCurrentStage(rng);
    career().simulateCurrentStage(rng);
    expect(career().phase).toBe('STAGE_2_REGULAR');
    const played = career().simulateNextUserMatch(rng)!;
    await career().saveCurrentCareer();
    const old = structuredClone((await loadCareerSnapshot(slot))!);
    delete old.historical!.playoffHonors;
    delete old.kickoffBrackets;
    delete old.mastersSantiago;
    delete old.mastersLondon;
    delete old.stage1Playoffs;
    delete old.stage2Playoffs;
    await saveCareerSnapshot(old);

    career().returnToLobby();
    expect(await career().loadCareerFromSlot(slot)).toBe(true);
    expect(career()).toMatchObject({ activeSlotId: slot, phase: 'STAGE_2_REGULAR', stage1Playoffs: null });
    expect(career().stage1Regular).toEqual(old.stage1Regular);
    expect(career().stage2Regular.find(m => m.id === played.id)).toEqual(played);
    career().simulateCurrentStage(rng);
    expect(career().phase).toBe('STAGE_2_PLAYOFFS');
    expect(career().stage2Regular.find(m => m.id === played.id)).toEqual(played);
    expect(career().stage2Playoffs?.CN).toHaveLength(12);
    career().simulateCurrentStage(rng);
    expect(career().phase).toBe('CHAMPIONS_SHANGHAI');
    expect(career().getChampionshipPointsBoard().every(row => row.kickoff === 0 && row.mastersSantiago === 0 && row.mastersLondon === 0)).toBe(true);
    expect(career().stage2Regular.find(m => m.id === played.id)).toEqual(played);
    expect(career().championsShanghai?.qualifiers).toHaveLength(16);
  });

  it('upgrades unopened 2+2 legacy slots, preserving the draw, and keeps played 2+2 results', async () => {
    const slot = 'hist-2026:legacy-2plus2';
    const rng = seeded();
    career().startNewCareer('hist-2026:edg', slot);
    for (let stage = 0; stage < 7; stage++) career().simulateCurrentStage(rng);
    const current = structuredClone(career().championsShanghai!);
    const previous = structuredClone(current);
    for (const entry of previous.qualifiers) {
      if (entry.seed === 3) entry.method = 'CHAMPIONSHIP_POINTS';
    }
    useCareerStore.setState({ championsShanghai: previous });
    await career().saveCurrentCareer();
    career().returnToLobby();
    expect(await career().loadCareerFromSlot(slot)).toBe(true);
    expect(career().championsShanghai).toEqual(current);
    expect((await loadCareerSnapshot(slot))!.championsShanghai).toEqual(previous);
    useCareerStore.setState({ championsShanghai: previous });
    career().simulateCurrentRound(rng);
    const started = structuredClone(career().championsShanghai!);
    await career().saveCurrentCareer();
    career().returnToLobby();
    expect(await career().loadCareerFromSlot(slot)).toBe(true);
    expect(career().championsShanghai).toEqual(started);
    expect(career().getChampionshipPointsBoard('CN').filter(r => r.qualificationStatus === 'POINTS_QUALIFIED')).toHaveLength(2);
  });

  it.each([2025, 2026] as const)('uses %i points and completing the world championship archives them once', async (year) => {
    const slot = `hist-${year}:champions-save`;
    const rng = seeded();
    career().startNewCareer(`hist-${year}:edg`, slot);
    for (let stage = 0; stage < 7; stage++) career().simulateCurrentStage(rng);
    expect(career().phase).toBe('CHAMPIONS_SHANGHAI');
    const state = career();
    const worlds = state.championsShanghai!;
    const board = state.getChampionshipPointsBoard();
    expect(worlds.qualifiers).toHaveLength(16);
    expect(new Set(worlds.qualifiers.map(q => q.teamId)).size).toBe(16);
    expect(worlds.gslMatches).toHaveLength(20);
    expect(worlds.gslMatches.every(m => m.bestOf === 3 && m.status === 'PENDING')).toBe(true);
    for (const region of REGION_IDS) {
      const rows = board.filter(row => row.region === region);
      const qualifiers = worlds.qualifiers.filter(q => q.region === region);
      const {first, second, third, fourth} = extractBracketTopPlacements(state.stage2Playoffs![region]);
      const finalFour = [first, second, third, fourth];
      expect(qualifiers.map(q => q.teamId)).toEqual([
        first, second, third, rows.find(row => ![first, second, third].includes(row.teamId))?.teamId,
      ]);
      expect(qualifiers.map(q => q.seed)).toEqual([1, 2, 3, 4]);
      expect(qualifiers.map(q => q.method)).toEqual(['STAGE_2_DIRECT', 'STAGE_2_DIRECT', 'STAGE_2_DIRECT', 'CHAMPIONSHIP_POINTS']);
      expect(qualifiers.map(q => rows.find(r => r.teamId === q.teamId)?.qualificationStatus))
        .toEqual(['STAGE_2_DIRECT', 'STAGE_2_DIRECT', 'STAGE_2_DIRECT', 'POINTS_QUALIFIED']);
      expect(qualifiers.map(q => q.totalPoints)).toEqual(qualifiers.map(q => rows.find(row => row.teamId === q.teamId)?.totalPoints));
      expect(finalFour.map(id => rows.find(row => row.teamId === id)?.stage2Playoffs)).toEqual(year === 2025 ? [7, 5, 4, 3] : [8, 6, 5, 4]);
      const kickoff = extractBracketTopPlacements(state.kickoffBrackets![region]);
      expect([kickoff.first, kickoff.second, kickoff.third, kickoff.fourth].map(id => rows.find(row => row.teamId === id)?.kickoff))
        .toEqual(year === 2025 ? [3, 2, 1, 1] : [4, 3, 2, 1]);
      const playoffs = extractBracketTopPlacements(state.stage1Playoffs![region]);
      expect([playoffs.first, playoffs.second, playoffs.third, playoffs.fourth].map(id => rows.find(row => row.teamId === id)?.stage1Playoffs))
        .toEqual(year === 2025 ? [5, 3, 2, 1] : [6, 4, 3, 2]);
      for (const row of rows) {
        expect(row.stage1Regular).toBe(state.stage1Regular.filter(m => m.winnerId === row.teamId).length);
        expect(row.stage2Regular).toBe(state.stage2Regular.filter(m => m.winnerId === row.teamId).length);
        expect(row.totalPoints).toBe(row.kickoff + row.mastersSantiago + row.stage1Regular + row.stage1Playoffs + row.mastersLondon + row.stage2Regular + row.stage2Playoffs);
      }
    }
    const firstMasters = extractBracketTopPlacements(state.mastersSantiago!.playoffMatches);
    expect([firstMasters.first, firstMasters.second, firstMasters.third, firstMasters.fourth, ...firstMasters.fifthSixth]
      .map(id => board.find(row => row.teamId === id)?.mastersSantiago)).toEqual(year === 2025 ? [5, 3, 2, 1] : [6, 4, 3, 2, 1, 1]);
    const secondMasters = extractBracketTopPlacements(state.mastersLondon!.playoffMatches);
    expect([secondMasters.first, secondMasters.second, secondMasters.third, secondMasters.fourth, ...secondMasters.fifthSixth]
      .map(id => board.find(row => row.teamId === id)?.mastersLondon)).toEqual(year === 2025 ? [7, 5, 4, 3, 2, 2] : [8, 6, 5, 4, 3, 3]);

    career().simulateCurrentRound(rng);
    const mid = career().championsShanghai;
    expect(mid?.gslMatches.filter(m => m.status === 'COMPLETED')).toHaveLength(8);
    await career().saveCurrentCareer();
    career().returnToLobby();
    expect(await career().loadCareerFromSlot(slot)).toBe(true);
    expect(career().championsShanghai).toEqual(mid);
    expect(career().getChampionshipPointsBoard()).toEqual(board);
    career().simulateCurrentStage(rng);
    expect(career().phase).toBe('COMPLETED');
    const results = career().championsShanghai!;
    expect(results.playoffMatches).toHaveLength(14);
    expect(results.playoffMatches.filter(m => m.bestOf === 5).map(m => m.bracketSlot)).toEqual(['LB_F', 'GF']);
    expect(results.playoffMatches.every(m => m.status === 'COMPLETED')).toBe(true);
    expect(career().championshipHistory).toHaveLength(1);
    const record = career().championshipHistory[0]!;
    expect(record.championTeamId).toBe(results.playoffMatches.find(m => m.bracketSlot === 'GF')?.winnerId);
    expect(record.finalPoints).toEqual(board.map(row => ({...row, teamName: state.teams[row.teamId]!.name, shortName: state.teams[row.teamId]!.shortName})));
    career().simulateCurrentStage(rng);
    await career().saveCurrentCareer();
    career().returnToLobby();
    expect(await career().loadCareerFromSlot(slot)).toBe(true);
    expect(career().championshipHistory).toEqual([record]);
    expect(career().championsShanghai).toEqual(results);
  });
});
