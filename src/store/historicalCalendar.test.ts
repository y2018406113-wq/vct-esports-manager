import { describe, expect, it } from 'vitest';
import { REGION_IDS } from '../data';
import { loadCareerSnapshot, saveCareerSnapshot } from './storage';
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
  it('seeds all four 2025 Stage 1 playoffs from played groups and persists final scores and honors once', async () => {
    const slot = 'hist-2025:playoffs-test';
    career().startNewCareer('hist-2025:edg', slot);
    const rng = seeded();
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
    const finished = career().stage1Playoffs!;
    const honors = career().historical?.playoffHonors;
    expect(honors).toHaveLength(4);
    for (const region of REGION_IDS) {
      const final = finished[region].find(m => m.bracketSlot === 'GF')!;
      expect(final).toMatchObject({ status: 'COMPLETED', bestOf: 5 });
      expect(honors?.find(h => h.region === region)).toMatchObject({ year: 2025, stage: 1, teamId: final.winnerId });
      expect(career().simulateMatch(final.id, rng)).toBeNull();
    }
    await career().saveCurrentCareer();
    career().returnToLobby();
    expect(await career().loadCareerFromSlot(slot)).toBe(true);
    expect(career().stage1Playoffs).toEqual(finished);
    expect(career().historical?.playoffHonors).toEqual(honors);
    expect(career().proceedHistoricalStage2()).toBe(true);
    expect(career().getNextUserMatch()?.originalFixture?.sourceId).toBeDefined();
  });

  it('restores a cloned 2025 V4 Stage 2 save without playoff fields and keeps its existing results', async () => {
    const slot = 'hist-2025:pre-playoffs-v4';
    career().startNewCareer('hist-2025:edg', slot);
    const rng = seeded();
    career().simulateCurrentStage(rng);
    career().simulateCurrentStage(rng);
    expect(career().proceedHistoricalStage2()).toBe(true);
    const played = career().simulateNextUserMatch(rng)!;
    await career().saveCurrentCareer();
    const old = structuredClone((await loadCareerSnapshot(slot))!);
    delete old.historical!.playoffHonors;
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
