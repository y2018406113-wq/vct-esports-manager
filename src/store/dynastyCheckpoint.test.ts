import { afterEach, describe, expect, it, vi } from 'vitest';
import { MatchSimulator } from '../engine';
import { loadCareerSnapshot, saveCareerSnapshot } from './storage';
import { liveMatchScope, useCareerStore } from './useCareerStore';

const career = useCareerStore.getState;

async function interruptionFixture(suffix: string, archiveHasCheckpoint: boolean) {
  const entries = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => entries.set(key, value),
    removeItem: (key: string) => entries.delete(key),
  });
  const slot = `hist-2025:edg:career:checkpoint-${suffix}`;
  career().startNewCareer('hist-2025:edg', slot);
  career().simulateCurrentStage();
  career().simulateCurrentStage();
  expect(career().phase).toBe('STAGE_1_REGULAR');
  const match = career().getNextUserMatch()!;
  const sim = new MatchSimulator({
    matchId: match.id,
    teamA: career().teams[match.teamAId!]!,
    teamB: career().teams[match.teamBId!]!,
    bestOf: match.bestOf,
    mapOrder: ['ascent', 'haven', 'lotus'],
    buyPhaseDurationSec: 10,
    roundEndDurationSec: 0,
  });
  sim.setCareerMatchFlag(true);
  if (archiveHasCheckpoint) {
    career().saveActiveLiveMatch(sim.exportResumeState(true)!, liveMatchScope(career()));
  }
  await career().saveCurrentCareer();
  const archived = (await loadCareerSnapshot(slot))!;

  sim.fastForwardRound();
  const latest = sim.exportResumeState(true)!;
  latest.scope = liveMatchScope(career());
  expect(latest.roundNumber).toBe(2);
  // The unload handler writes this checkpoint synchronously. Emulate closing
  // the tab before its queued full-career autosave reaches durable storage.
  return { slot, archived, latest, entries, key: `vct_history_v4_live_${slot}` };
}

describe('historical live checkpoint after reload', () => {
  afterEach(() => {
    career().resetStore();
    vi.unstubAllGlobals();
  });

  it.each([true, false])('resumes the newer pending match (archive had prior checkpoint: %s)', async (archiveHasCheckpoint) => {
    const { slot, archived, latest, key, entries } = await interruptionFixture(String(archiveHasCheckpoint), archiveHasCheckpoint);
    latest.updatedAt = new Date(Date.parse(archived.updatedAt) + 1000).toISOString();
    entries.set(key, JSON.stringify(latest));
    career().returnToLobby();

    expect(await career().loadCareerFromSlot(slot)).toBe(true);
    expect(career().activeLiveMatch?.matchId).toBe(latest.matchId);
    expect(career().activeLiveMatch?.roundNumber).toBe(2);
  });

  it('does not revive an older local checkpoint after a later archive clears it', async () => {
    const { slot, archived, latest, key, entries } = await interruptionFixture('cleared', false);
    latest.updatedAt = new Date(Date.parse(archived.updatedAt) - 1000).toISOString();
    entries.set(key, JSON.stringify(latest));
    career().returnToLobby();

    expect(await career().loadCareerFromSlot(slot)).toBe(true);
    expect(career().hydrateActiveLiveMatch()?.matchId).toBeUndefined();
  });

  it('recovers a legacy sidecar identified by its historical slot, year and fixture', async () => {
    const { slot, archived, latest, key, entries } = await interruptionFixture('legacy', false);
    await saveCareerSnapshot({ ...archived, careerId: undefined });
    entries.set(key, JSON.stringify({ ...latest, scope: undefined,
      updatedAt: new Date(Date.parse(archived.updatedAt) + 1000).toISOString() }));
    career().returnToLobby();

    expect(await career().loadCareerFromSlot(slot)).toBe(true);
    expect(career().activeLiveMatch).toMatchObject({ matchId: latest.matchId, roundNumber: 2, scope: liveMatchScope(career()) });
  });
});
