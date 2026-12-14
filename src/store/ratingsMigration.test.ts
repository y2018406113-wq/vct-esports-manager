import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TEAMS_BY_ID } from '../data';
import { CLASSIC_RATINGS_VERSION } from '../data/playerRatingsV23';
import { MatchSimulator } from '../engine';
import type { CareerSaveSnapshot, Player } from '../types';
import { editOf, ratingForEdit } from './playerEditor';
import { loadCareerSnapshot, saveCareerSnapshot } from './storage';
import { liveMatchScope, useCareerStore } from './useCareerStore';

const store = useCareerStore.getState;
const star = TEAMS_BY_ID.xlg!.roster.find(p => p.id === 'xlg-zmjjkk')!;
const original = { aim: 94, gameSense: 80, clutch: 68, utility: 82, composure: 76, rating: 82, marketValue: 147600 };
const rawSaveKey = (slot: string) => 'vct2026_save_' + slot;

function oldSnapshot(current: CareerSaveSnapshot): CareerSaveSnapshot {
  const old = structuredClone(current);
  delete old.classicRatingsVersion;
  const base = old.teams.xlg!.roster.find(p => p.id === star.id)!;
  Object.assign(base, original);
  return old;
}

describe('classic rating upgrade on isolated save clones', () => {
  const storage = new Map<string, string>();
  beforeEach(() => {
    storage.clear();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    });
    store().resetStore();
  });
  afterEach(() => vi.unstubAllGlobals());

  async function cloneLegacy(slot: string) {
    store().startNewCareer('xlg', slot);
    store().simulateCurrentRound(() => 0.35);
    await store().saveCurrentCareer();
    return oldSnapshot((await loadCareerSnapshot(slot))!);
  }

  it('migrates only the opened base in memory; keeps slot and slate, and an explicit save is idempotent', async () => {
    const untouched = await cloneLegacy('v23-untouched');
    const legacy = await cloneLegacy('v23-opened');
    await saveCareerSnapshot(untouched);
    await saveCareerSnapshot(legacy);
    const rawUntouched = storage.get(rawSaveKey(untouched.slotId));
    const rawOld = storage.get(rawSaveKey(legacy.slotId));

    await expect(store().loadCareerFromSlot(legacy.slotId)).resolves.toBe(true);
    expect(store().teams.xlg!.roster.find(p => p.id === star.id)).toEqual(star);
    expect(store().getNextUserMatch()?.id).toBe(legacy.playoffsBracket.find(m =>
      m.status === 'PENDING' && [m.teamAId,m.teamBId].includes('xlg'))?.id);
    expect(store()).toMatchObject({
      activeSlotId: legacy.slotId, careerId: legacy.careerId, currentWeek: legacy.currentWeek,
      kickoffBrackets: legacy.kickoffBrackets, clubFinance: legacy.clubFinance,
    });
    expect(storage.get(rawSaveKey(legacy.slotId))).toBe(rawOld);
    expect(storage.get(rawSaveKey(untouched.slotId))).toBe(rawUntouched);

    await store().saveCurrentCareer();
    const persisted = (await loadCareerSnapshot(legacy.slotId))!;
    expect(persisted).toMatchObject({ version: 3, classicRatingsVersion: CLASSIC_RATINGS_VERSION });
    expect(persisted.teams.xlg!.roster.find(p => p.id === star.id)).toEqual(star);
    store().returnToLobby();
    await expect(store().loadCareerFromSlot(legacy.slotId)).resolves.toBe(true);
    expect(store().teams).toEqual(persisted.teams);
    expect(store().saveSlots.map(s => s.slotId)).toEqual(expect.arrayContaining([untouched.slotId, legacy.slotId]));
  });

  it('rebinds a traded player by stable ID, preserves the contract and reapplies the exact saved edit', async () => {
    const saved = await cloneLegacy('v23-transfer');
    const src = saved.teams.xlg!;
    const dst = saved.teams.edg!;
    const source = src.roster[0]!;
    expect(source.id).toBe(star.id);
    const counter = dst.roster[0]!;
    const acquired: Player = { ...source, teamId: 'edg', id: 'edg:p:xlg-zmjjkk', marketValue: 203000 };
    src.roster[0] = { ...counter, teamId: 'xlg', id: 'xlg:p:' + counter.id };
    dst.roster[0] = acquired;
    const custom = { ...editOf(acquired), aim: 70 };
    saved.playerPatches = { version: 1, players: [{ id: acquired.id, ...custom }] };
    await saveCareerSnapshot(saved);
    expect(await store().loadCareerFromSlot(saved.slotId)).toBe(true);
    const migrated = store().teams.edg!.roster[0]!;
    expect(migrated).toMatchObject({ ...custom, id: acquired.id, teamId: 'edg', marketValue: 203000,
      rating: ratingForEdit(star, custom) });
    expect(store().teams.xlg!.roster[0]?.id).toBe('xlg:p:' + counter.id);
    expect(store().playerPatches[acquired.id]).toEqual(custom);
    await store().saveCurrentCareer();
    expect((await loadCareerSnapshot(saved.slotId))?.teams.edg!.roster[0]).toMatchObject({
      id: acquired.id, aim: star.aim, rating: star.rating, marketValue: 203000,
    });
    expect(await store().loadCareerFromSlot(saved.slotId)).toBe(true);
    expect(store().teams.edg!.roster[0]).toEqual(migrated);
  });

  it('preserves a changed inline base and the frozen roster of an in-progress legacy match', async () => {
    const saved = await cloneLegacy('v23-resume');
    const fixture = store().getNextUserMatch()!;
    const teamA = saved.teams[fixture.teamAId!]!;
    const teamB = saved.teams[fixture.teamBId!]!;
    expect([teamA.id, teamB.id]).toContain('xlg');
    const withManualScore = saved.teams.xlg!.roster.find(p => p.handle === 'happywei')!;
    withManualScore.aim = 74;
    withManualScore.rating = 75;
    const sim = new MatchSimulator({
      matchId: fixture.id, bestOf: fixture.bestOf, teamA, teamB,
      controlledSide: teamB.id === 'xlg' ? 'B' : 'A', rng: () => 0.42,
    });
    sim.fastForwardRound();
    saved.activeLiveMatch = { ...sim.exportResumeState(true)!, scope: liveMatchScope(store()) };
    await saveCareerSnapshot(saved);
    expect(await store().loadCareerFromSlot(saved.slotId)).toBe(true);
    expect(store().teams.xlg!.roster.find(p => p.handle === 'happywei')).toMatchObject({ aim: 74, rating: 75 });
    expect(store().teams.xlg!.roster.find(p => p.id === star.id)?.rating).toBe(87);
    const resumed = store().activeLiveMatch;
    expect(resumed?.roundNumber).toBe(2);
    expect([resumed?.teamA, resumed?.teamB].find(t => t?.id === 'xlg')?.roster
      .find(p => p.id === star.id)).toMatchObject({ aim: 94, rating: 82 });
    const continued = MatchSimulator.restore(resumed!);
    const restoredTeam = [continued.getSnapshot().teamA, continued.getSnapshot().teamB].find(t => t.id === 'xlg')!;
    expect(restoredTeam.roster.find(p => p.id === star.id)?.rating).toBe(82);
    continued.fastForwardRound();
    expect(continued.exportResumeState(true)?.roundNumber).toBe(3);
  });

  it.each([1, 2] as const)('opens a legacy version %i via the existing schedule upgrade without replacing the slot', async (version) => {
    const saved = await cloneLegacy('v23-schema-' + version);
    saved.version = version;
    delete saved.kickoffBrackets;
    await saveCareerSnapshot(saved);
    const raw = storage.get(rawSaveKey(saved.slotId));
    expect(await store().loadCareerFromSlot(saved.slotId)).toBe(true);
    expect(store()).toMatchObject({
      activeSlotId: saved.slotId, userTeamId: 'xlg', clubFinance: saved.clubFinance,
    });
    expect(store().teams.xlg!.roster.find(p => p.id === star.id)).toEqual(star);
    expect(storage.get(rawSaveKey(saved.slotId))).toBe(raw);
  });

  it('leaves an archived historical slot and its actual edition ratings unchanged', async () => {
    store().startNewCareer('hist-2024:edg', 'hist-2024:v23-old-archive');
    await store().saveCurrentCareer();
    const legacy = structuredClone(await loadCareerSnapshot('hist-2024:v23-old-archive'))!;
    await expect(store().loadCareerFromSlot(legacy.slotId)).resolves.toBe(true);
    const old = legacy.teams['hist-2024:edg']!.roster.find(p => p.handle === 'ZmjjKK')!;
    expect(store().teams['hist-2024:edg']!.roster.find(p => p.id === old.id)?.rating).toBe(old.rating);
    expect(await loadCareerSnapshot(legacy.slotId)).toEqual(legacy);
    await store().saveCurrentCareer();
    expect((await loadCareerSnapshot(legacy.slotId))?.classicRatingsVersion).toBeUndefined();
  });
});
