import { describe, expect, it } from 'vitest';
import { REGION_IDS } from '../data';
import { loadCareerSnapshot, saveCareerSnapshot } from './storage';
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
  });
});
