import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MatchSimulator } from '../engine';
import { loadCareerSnapshot, saveCareerSnapshot } from './storage';
import { liveMatchScope, useCareerStore } from './useCareerStore';

const career = useCareerStore.getState;
const localKey = 'vct2026_active_live_match_v1';
const entries = new Map<string, string>();

function start(slot: string) {
  career().startNewCareer('xlg', slot);
  career().simulateCurrentRound(() => 0.5);
  return career().getNextUserMatch()!;
}

function checkpoint() {
  const { teams } = career();
  const match = career().getNextUserMatch()!;
  const sim = new MatchSimulator({ matchId: match.id, bestOf: match.bestOf,
    teamA: teams[match.teamAId!]!, teamB: teams[match.teamBId!]!,
    controlledSide: match.teamBId === 'xlg' ? 'B' : 'A' });
  sim.fastForwardRound();
  const live = sim.exportResumeState(true)!;
  expect(live.roundNumber).toBe(2);
  return live;
}

describe('classic live checkpoint ownership', () => {
  beforeEach(() => {
    entries.clear();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => entries.get(key) ?? null,
      setItem: (key: string, value: string) => entries.set(key, value),
      removeItem: (key: string) => entries.delete(key),
    });
    career().resetStore();
  });

  afterEach(() => vi.unstubAllGlobals());

  it('resumes a newer checkpoint for the same career and never uses it in a different slot with the same pending match', async () => {
    const other = start('checkpoint-other');
    await career().saveCurrentCareer();
    const fixture = start('checkpoint-source');
    expect(fixture).toEqual(other);
    await career().saveCurrentCareer();
    const saved = (await loadCareerSnapshot('checkpoint-source'))!;
    const live = { ...checkpoint(), scope: liveMatchScope(career()),
      updatedAt: new Date(Date.parse(saved.updatedAt) + 1000).toISOString() };
    entries.set(localKey, JSON.stringify(live));

    career().returnToLobby();
    expect(career().hydrateActiveLiveMatch()).toBeNull();
    expect(await career().loadCareerFromSlot('checkpoint-other')).toBe(true);
    expect(career().getNextUserMatch()).toEqual(fixture);
    expect(career().activeLiveMatch).toBeNull();
    expect(await career().loadCareerFromSlot('checkpoint-source')).toBe(true);
    expect(career().activeLiveMatch).toEqual(live);
  });

  it('isolates a replacement career in the same slot and ignores late callbacks from the previous view', async () => {
    const slot = 'checkpoint-replaced';
    const original = start(slot);
    const scope = liveMatchScope(career());
    const live = checkpoint();
    career().saveActiveLiveMatch(live, scope);
    await career().saveCurrentCareer();

    expect(start(slot)).toEqual(original);
    expect(liveMatchScope(career())).not.toBe(scope);
    career().saveActiveLiveMatch(live, scope);
    expect(career().hydrateActiveLiveMatch()).toBeNull();
    career().saveActiveLiveMatch(live, liveMatchScope(career()));
    career().clearActiveLiveMatch(live.matchId, scope);
    expect(career().activeLiveMatch?.roundNumber).toBe(2);
    await career().saveCurrentCareer();
  });

  it('drops both copies of a checkpoint when the pending fixture changes opponents under the same ID', async () => {
    const slot = 'checkpoint-pairing';
    const match = start(slot);
    career().saveActiveLiveMatch(checkpoint(), liveMatchScope(career()));
    await career().saveCurrentCareer();
    const saved = (await loadCareerSnapshot(slot))!;
    const changeOpponent = (m: typeof match) => m.id === match.id
      ? { ...m, ...(m.teamAId === 'xlg' ? { teamBId: 'blg' } : { teamAId: 'blg' }) } : m;
    expect([match.teamAId, match.teamBId]).not.toContain('blg');
    saved.kickoffBrackets = { ...saved.kickoffBrackets!, CN: saved.kickoffBrackets!.CN.map(changeOpponent) };
    saved.playoffsBracket = saved.playoffsBracket.map(changeOpponent);
    await saveCareerSnapshot(saved);

    expect(await career().loadCareerFromSlot(slot)).toBe(true);
    expect(career().getNextUserMatch()?.id).toBe(match.id);
    expect(career().activeLiveMatch).toBeNull();
    expect(career().kickoffBrackets).toEqual(saved.kickoffBrackets);
  });

  it('isolates the same fixture across seasons in a continuous career', async () => {
    const match = start('checkpoint-season');
    career().saveActiveLiveMatch(checkpoint(), liveMatchScope(career()));
    const lastYear = career().seasonYear;
    const careerId = career().careerId;
    await career().saveCurrentCareer();

    career().startNextSeason();
    career().simulateCurrentRound(() => 0.5);
    expect(career().seasonYear).toBe(lastYear + 1);
    expect(career().careerId).toBe(careerId);
    expect(career().getNextUserMatch()).toEqual(match);
    expect(career().hydrateActiveLiveMatch()).toBeNull();
  });

  it('accepts a matching archived legacy checkpoint and rejects an unowned global career checkpoint', async () => {
    start('checkpoint-legacy');
    const live = checkpoint();
    await career().saveCurrentCareer();
    const saved = (await loadCareerSnapshot('checkpoint-legacy'))!;
    const unowned = { ...live, updatedAt: new Date(Date.parse(saved.updatedAt) + 1000).toISOString() };
    entries.set(localKey, JSON.stringify(unowned));

    const legacy = { ...saved, careerId: undefined };
    await saveCareerSnapshot(legacy);
    expect(await career().loadCareerFromSlot(legacy.slotId)).toBe(true);
    expect(career().activeLiveMatch).toBeNull();

    await saveCareerSnapshot({ ...legacy, activeLiveMatch: live });
    expect(await career().loadCareerFromSlot(legacy.slotId)).toBe(true);
    expect(career().activeLiveMatch).toEqual({ ...live, scope: liveMatchScope(career()) });
    expect(career().kickoffBrackets).toEqual(saved.kickoffBrackets);
  });

  it('resumes an independently identifiable preview without embedding it in a career archive', async () => {
    const { teams } = career();
    const sim = new MatchSimulator({ matchId: 'exhibition-xlg-edg-test', bestOf: 3, teamA: teams.xlg!, teamB: teams.edg! });
    sim.fastForwardRound();
    entries.set(localKey, JSON.stringify(sim.exportResumeState(false)));
    expect(career().hydrateActiveLiveMatch()).toMatchObject({ scope: 'preview', isCareerMatch: false, roundNumber: 2 });

    start('checkpoint-preview');
    expect(career().hydrateActiveLiveMatch()).toBeNull();
    career().saveActiveLiveMatch(sim.exportResumeState(false)!, liveMatchScope(career()));
    await career().saveCurrentCareer();
    expect((await loadCareerSnapshot('checkpoint-preview'))?.activeLiveMatch).toBeNull();
  });
});
