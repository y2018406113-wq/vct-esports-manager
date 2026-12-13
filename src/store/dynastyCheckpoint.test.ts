import { afterEach, describe, expect, it, vi } from 'vitest';
import { MatchSimulator } from '../engine';
import { loadCareerSnapshot, saveCareerSnapshot } from './storage';
import { broadcastPool, liveMatchScope, useCareerStore } from './useCareerStore';
import { allowRecentDamage } from '../engine/DamageAssists';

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
  it('首次直播与续播均按核实的历史比赛版本记助攻，表演赛不继承', () => {
    career().startNewCareer('hist-2026:edg', 'hist-2026:edg:career:assist-isolation');
    career().simulateCurrentStage();
    career().simulateCurrentStage();
    const state = career();
    const fixture = state.getNextUserMatch()!;
    const binding = broadcastPool(state, fixture.id, true);
    expect(binding?.official?.competitionPatch).toBe('12.05');
    expect(allowRecentDamage(fixture.id, binding)).toBe(false);
    expect(broadcastPool(state, fixture.id, false)).toBeUndefined();
    const sim = new MatchSimulator({matchId:fixture.id, teamA:state.teams[fixture.teamAId!]!,
      teamB:state.teams[fixture.teamBId!]!, bestOf:fixture.bestOf,
      historicalMapPool:binding, mapOrder:['ascent','haven','lotus']});
    const saved = sim.exportSessionState(true)!;
    expect(saved.historicalMapPool).toEqual(binding);
    const resumed = MatchSimulator.restore(JSON.parse(JSON.stringify(saved)));
    for (const game of [sim,resumed]) {
      const players = game['players'];
      const ledger = game['combatResolver'].damageAssists;
      ledger.record(players[0]!, players[5]!, 49, 1);
      ledger.settle(players[5]!, players[1], players, 2);
      expect(players[0]!.assists).toBe(0);
    }
  });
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
