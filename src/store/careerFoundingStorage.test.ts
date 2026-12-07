import { afterEach, describe, expect, it, vi } from 'vitest';
import { CAREER_FOUNDING_CONFIG as config } from '../data/careerModeConfig';
import type { CareerSaveSnapshot } from '../types';
import { deleteCareerSaveSlot, listCareerSaveSlots, loadCareerSnapshot, saveCareerSnapshot } from './storage';
import { deleteFoundingDraft, listFoundingDrafts, saveFoundingDraft, validateFoundingPlan, type FoundingPlan } from './careerFoundingStorage';

function createTestStorage(): Storage {
  const values = new Map<string, string>();
  return {
    get length() { return values.size; },
    key: (index) => Array.from(values.keys())[index] ?? null,
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => { values.set(key, value); },
    removeItem: (key) => { values.delete(key); },
    clear: () => { values.clear(); },
  };
}

const plan: FoundingPlan = {
  name: '  Nova Coast  ',
  shortName: 'nova',
  primaryColor: '#2244FF',
  playerIds: config.previewCandidates.slice(0, config.rosterSize).map((p) => p.id),
};

function seasonFixture(slotId: string): CareerSaveSnapshot {
  return {
    version: 1, slotId, seasonYear: 2026, phase: 'KICKOFF', currentWeek: 1,
    userTeamId: null, teams: {}, regularSchedule: [], playoffsBracket: [], championTeamId: null,
    clubFinance: { balance: 0, prizeMoneyEarned: 0, weeklyUpkeep: 0, ledger: [] },
    scrimQuota: { remainingThisWeek: 0, maxPerWeek: 0, history: [] },
    freeAgents: [], customPlaybooks: [], matchHeatmaps: {}, updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

afterEach(() => vi.unstubAllGlobals());

describe('career mode founding drafts', () => {
  it('stores separate slots, can reopen after reloading, updates the same slot, and deletes one slot only', () => {
    const storage = createTestStorage();
    const first = saveFoundingDraft(plan, undefined, storage);
    const second = saveFoundingDraft({ ...plan, name: 'New Coast' }, undefined, storage);
    expect(first).toMatchObject({ mode: 'career', name: 'Nova Coast', shortName: 'nova', primaryColor: '#2244ff' });
    expect(first.slotId).not.toBe(second.slotId);
    expect(listFoundingDrafts(storage).map((draft) => draft.slotId)).toEqual(expect.arrayContaining([first.slotId, second.slotId]));

    saveFoundingDraft({ ...plan, name: 'Revised' }, first.slotId, storage);
    expect(listFoundingDrafts(storage).find((draft) => draft.slotId === first.slotId)?.name).toBe('Revised');
    expect(listFoundingDrafts(storage)).toHaveLength(2);

    deleteFoundingDraft(first.slotId, storage);
    expect(listFoundingDrafts(storage)).toEqual([second]);
  });

  it('isolates same-ID season and career saves and deletes in either order', async () => {
    const storage = createTestStorage();
    vi.stubGlobal('localStorage', storage);
    const slotId = 'identical-id';
    const legacy = seasonFixture(slotId);
    await saveCareerSnapshot(legacy);
    const draft = saveFoundingDraft(plan, slotId);
    expect(await loadCareerSnapshot(slotId)).toEqual(legacy);
    expect(await listCareerSaveSlots()).toEqual([expect.objectContaining({ slotId, mode: 'season' })]);
    expect(listFoundingDrafts()).toEqual([draft]);

    await deleteCareerSaveSlot(slotId);
    expect(listFoundingDrafts()).toEqual([draft]);
    await saveCareerSnapshot({ ...legacy, mode: 'season' });
    deleteFoundingDraft(slotId);
    expect(await loadCareerSnapshot(slotId)).toEqual({ ...legacy, mode: 'season' });
  });

  it('labels an existing localStorage index without writing over the legacy index or its saved game', async () => {
    const storage = createTestStorage();
    vi.stubGlobal('localStorage', storage);
    const legacy = seasonFixture('pre-mode');
    const oldIndex = JSON.stringify([{
      slotId: legacy.slotId, teamId: '', teamShortName: 'N/A', seasonYear: 2026, phase: legacy.phase,
      updatedAt: legacy.updatedAt, championTeamId: null, summaryLabel: '赛区启点赛 Kickoff',
    }]);
    storage.setItem('vct2026_save_meta_index', oldIndex);
    storage.setItem('vct2026_save_pre-mode', JSON.stringify(legacy));
    expect(await listCareerSaveSlots()).toEqual([expect.objectContaining({ mode: 'season', slotId: 'pre-mode' })]);
    expect(await loadCareerSnapshot('pre-mode')).toEqual(legacy);
    expect(storage.getItem('vct2026_save_meta_index')).toBe(oldIndex);
  });

  it('rejects incomplete, invalid, repeated and unknown selections', () => {
    const storage = createTestStorage();
    const candidates = plan.playerIds;
    for (const playerIds of [candidates.slice(1), [...candidates.slice(1), candidates[1]!], [...candidates.slice(1), 'made-up']]) {
      expect(() => saveFoundingDraft({ ...plan, playerIds }, undefined, storage)).toThrow('候选选手');
    }
    expect(validateFoundingPlan({ ...plan, name: ' ' })).toContain('队名');
    expect(validateFoundingPlan({ ...plan, shortName: ' ' })).toContain('简称');
    expect(validateFoundingPlan({ ...plan, primaryColor: 'blue' })).toContain('主色');
    expect(storage.length).toBe(0);
  });

  it('ignores malformed or incorrectly tagged drafts without hiding valid ones', () => {
    const storage = createTestStorage();
    const draft = saveFoundingDraft(plan, 'kept', storage);
    storage.setItem('vct_career_founding_v1:bad-json', '{');
    storage.setItem('vct_career_founding_v1:wrong-mode', JSON.stringify({ ...draft, mode: 'season', slotId: 'wrong-mode' }));
    storage.setItem('vct_career_founding_v1:wrong-id', JSON.stringify(draft));
    expect(listFoundingDrafts(storage)).toEqual([draft]);
  });
});
