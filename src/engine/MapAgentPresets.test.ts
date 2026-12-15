import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ACTIVE_MAP_IDS, AGENTS_BY_ID, TEAMS_BY_ID } from '../data';
import { makeMapAgentPreset, mapPresetLocks, presetPoolConflicts } from '../data/mapAgentPresets';
import { loadCareerSnapshot } from '../store/storage';
import { liveMatchScope, useCareerStore } from '../store/useCareerStore';
import { carryDynastyRosters } from '../store/dynasty';
import { playerKey } from '../utils/playerKey';
import type { MapId, Team } from '../types';
import { autoCompleteBPVeto, buildAutoMatchDrafts, createInitialBPVetoState, draftAgentsForMap, draftMapLineup, recommendMapAgents } from './BPEngine';
import { MatchSimulator } from './SimulationLoop';

const xlg = TEAMS_BY_ID.xlg!, edg = TEAMS_BY_ID.edg!;
const playerByKey = (team: Team) => Object.fromEntries(team.roster.map(p => [playerKey(p), p.id]));
const example = (team: Team, map: MapId) => {
  const picks = recommendMapAgents(team, map);
  return { ...team, mapAgentPresets: { ...team.mapAgentPresets, [map]: makeMapAgentPreset(team, picks)! } };
};
const picksInGame = (team: Team, mapId: MapId, teamAAgents?: Record<string, string>) => {
  const sim = new MatchSimulator({ matchId: 'preset-verification', teamA: team, teamB: edg,
    mapOrder: [mapId], bestOf: 3, seed: 21, mapDrafts: teamAAgents ? [{ mapId, startingAttackSide: 'A', teamAAgents }] : undefined });
  const snap = sim.getSnapshot();
  return { picks: Object.fromEntries(snap.players.filter(p => p.teamSide === 'A').map(p => [p.playerId, p.agentId])),
    commentary: snap.commentaryFeed };
};

describe('map-specific preset drafts', () => {
  it('leaves all unconfigured default AI drafts identical and applies only the selected map', () => {
    for (const team of [xlg, edg]) for (const map of ACTIVE_MAP_IDS) {
      expect(draftMapLineup(team, map)).toEqual(draftAgentsForMap(team, map));
    }
    const team = example(example(xlg, 'bind'), 'haven');
    expect(Object.values(recommendMapAgents(xlg,'bind')).some(id => AGENTS_BY_ID[id]?.role === 'Controller')).toBe(true);
    expect(draftMapLineup(team, 'bind')).toEqual(mapPresetLocks(team, 'bind'));
    expect(draftMapLineup(team, 'haven')).toEqual(mapPresetLocks(team, 'haven'));
    expect(draftMapLineup(team, 'lotus')).toEqual(draftAgentsForMap(xlg, 'lotus'));
    expect(picksInGame(team, 'bind').picks).toEqual(draftMapLineup(team, 'bind'));
    expect(picksInGame(team, 'haven').picks).toEqual(draftMapLineup(team, 'haven'));
  });

  it('supplies the automatic BP path without moving either team or displacing a legitimate manual change', () => {
    const order = autoCompleteBPVeto(createInitialBPVetoState({ bestOf: 3, teamA: edg, teamB: xlg, userSide: 'B' }));
    const map = order.pickedMaps[0]!.mapId;
    const team = example(xlg, map);
    const automatic = buildAutoMatchDrafts({ ...order, teamB: team });
    expect(automatic[0]!.teamBAgents).toEqual(draftMapLineup(team, map));
    expect(automatic[0]!.teamAAgents).toEqual(draftAgentsForMap(edg, map));
    const [first, second] = team.roster;
    const blocked = automatic[0]!.teamBAgents![second!.id]!;
    const changed = picksInGame(team, map, { [first!.id]: blocked }).picks;
    expect(changed[first!.id]).toBe(blocked);
    expect(changed[second!.id]).not.toBe(blocked);
    expect(new Set(Object.values(changed)).size).toBe(5);
    for (const p of team.roster.slice(2)) expect(changed[p.id]).toBe(automatic[0]!.teamBAgents![p.id]);
  });

  it('matches reordered/renamed starters by identity and only fills the vacant place from the new pool', () => {
    const saved = example(example(xlg, 'bind'), 'haven');
    const moved = { ...saved, roster: [...saved.roster.slice(1)].reverse().map(p => ({ ...p, id: 'club-renamed:p:' + playerKey(p) })) };
    const entering = { ...saved.roster[0]!, id: 'academy-new', agentPool: ['miks', 'hush'] };
    moved.roster.splice(1, 0, entering);
    for (const map of ['bind', 'haven'] as const) {
      const inherited = mapPresetLocks(moved, map)!;
      expect(Object.keys(inherited)).toHaveLength(4);
      const result = draftMapLineup(moved, map);
      for (const [key, oldId] of Object.entries(playerByKey(saved))) {
        const newId = playerByKey(moved)[key];
        if (newId) expect(result[newId]).toBe(mapPresetLocks(saved, map)![oldId]);
      }
      expect(entering.agentPool).toContain(result[entering.id]);
      expect(new Set(Object.values(result)).size).toBe(5);
      expect(saved.mapAgentPresets[map]![entering.id]).toBeUndefined();
    }
  });

  it('checks uniqueness and completes a pool matching even when an initially favored agent must move', () => {
    const team = { ...xlg, roster: xlg.roster.map((p, i) => ({ ...p,
      agentPool: [['jett', 'raze'], ['raze', 'neon'], ['jett', 'raze'], ['breach'], ['cypher']][i]!,
    })) };
    const picks = recommendMapAgents(team, 'bind');
    expect(new Set(Object.values(picks)).size).toBe(5);
    for (const p of team.roster) expect(p.agentPool).toContain(picks[p.id]);
    expect(makeMapAgentPreset(team, { ...picks, [team.roster[0]!.id]: picks[team.roster[1]!.id]! })).toBeUndefined();
    expect(makeMapAgentPreset(team, { ...picks, [team.roster[0]!.id]: 'constructor' })).toBeUndefined();
    expect(makeMapAgentPreset(team, { ...picks, extra: 'omen' })).toBeUndefined();
  });

  it('signals an impossible pool, keeps the four retained picks and never persists a temporary choice', () => {
    const saved = example(xlg, 'bind');
    const locks = mapPresetLocks(saved, 'bind')!;
    const occupied = locks[saved.roster[1]!.id]!;
    const newcomer = { ...saved.roster[0]!, id: 'new-only-one-agent', agentPool: [occupied] };
    const team = { ...saved, roster: [newcomer, ...saved.roster.slice(1)] };
    const before = JSON.stringify(team.mapAgentPresets);
    const { picks, commentary } = picksInGame(team, 'bind');
    for (const p of team.roster.slice(1)) expect(picks[p.id]).toBe(locks[p.id]);
    expect(new Set(Object.values(picks)).size).toBe(5);
    expect(picks[newcomer.id]).not.toBe(occupied);
    expect(presetPoolConflicts(team, 'bind', picks).map(p => p.id)).toEqual([newcomer.id]);
    expect(commentary.some(c => c.text.includes('本场临时补位'))).toBe(true);
    expect(JSON.stringify(team.mapAgentPresets)).toBe(before);
  });

  it('carries a dynasty club’s preset into the new edition without retaining a retired seat', () => {
    const earlier = example({ ...edg, id: 'hist-2024:edg' }, 'bind');
    const later = { ...edg, id: 'hist-2025:edg', roster: edg.roster.map(p => ({ ...p })) };
    const removed = earlier.roster[0]!;
    const promoted = { ...edg.roster[0]!, id: 'new-edg-dynasty', teamId: later.id, agentPool: ['hush', 'miks'] };
    later.roster[0] = promoted;
    const retired = { ...earlier, roster: earlier.roster.filter(p => p.id !== removed.id) };
    const next = carryDynastyRosters({ [earlier.id]: retired }, { [later.id]: later }, later.id, new Set([playerKey(removed)]))[later.id]!;
    expect(next.mapAgentPresets).toEqual(earlier.mapAgentPresets);
    const locks = mapPresetLocks(next, 'bind')!;
    expect(Object.keys(locks)).toHaveLength(4);
    const p = next.roster.find(row => playerKey(row) === promoted.id)!;
    expect(p.agentPool).toContain(draftMapLineup(next, 'bind')[p.id]);
  });
});

describe('presets persist through career storage', () => {
  const state = useCareerStore.getState;
  const rows = new Map<string, string>();
  beforeEach(() => {
    rows.clear();
    vi.stubGlobal('localStorage', { getItem: (k: string) => rows.get(k) ?? null,
      setItem: (k: string, v: string) => rows.set(k, v), removeItem: (k: string) => rows.delete(k) });
    state().resetStore();
  });
  afterEach(() => { state().resetStore(); vi.unstubAllGlobals(); });

  it('saves two charts independently, rejects stale/duplicate writes, reloads and clears only the requested map', async () => {
    const slot = 'v29-preset-check';
    state().startNewCareer('xlg', slot);
    const home = () => state().teams.xlg!;
    const scope = liveMatchScope(state());
    const bind = recommendMapAgents(home(), 'bind'), haven = recommendMapAgents(home(), 'haven');
    expect(await state().saveMapAgentPreset(scope, home().id, 'bind', bind)).toBe(true);
    expect(await state().saveMapAgentPreset(scope, home().id, 'haven', haven)).toBe(true);
    expect(await state().saveMapAgentPreset('another-slot', home().id, 'bind', null)).toBe(false);
    const key = Object.keys(bind)[0]!, dup = { ...bind, [key]: Object.values(bind)[1]! };
    expect(await state().saveMapAgentPreset(scope, home().id, 'bind', dup)).toBe(false);
    expect((await loadCareerSnapshot(slot))!.teams.xlg!.mapAgentPresets?.bind).toEqual(makeMapAgentPreset(home(), bind));
    state().returnToLobby();
    expect(await state().loadCareerFromSlot(slot)).toBe(true);
    expect(draftMapLineup(home(), 'bind')).toEqual(bind);
    expect(draftMapLineup(home(), 'haven')).toEqual(haven);
    expect(await state().saveMapAgentPreset(liveMatchScope(state()), home().id, 'bind', null)).toBe(true);
    expect(mapPresetLocks(home(), 'bind')).toBeUndefined();
    expect(mapPresetLocks(home(), 'haven')).toEqual(haven);
  });

  it('loads a field-free 2024 EDG slot unchanged, then allows a new per-map save', async () => {
    const teamId = 'hist-2024:edg', slot = teamId + ':career:legacy-v29';
    state().startNewCareer(teamId, slot);
    await state().saveCurrentCareer();
    const before = (await loadCareerSnapshot(slot))!;
    expect(before.teams[teamId]!.mapAgentPresets).toBeUndefined();
    state().returnToLobby();
    expect(await state().loadCareerFromSlot(slot)).toBe(true);
    const after = state().teams[teamId]!;
    expect(after.roster.find(p => p.handle === 'ZmjjKK')?.rating).toBe(94);
    expect(after.roster.map(p => p.id)).toEqual(before.teams[teamId]!.roster.map(p => p.id));
    expect(await loadCareerSnapshot(slot)).toEqual(before);
    expect(await state().saveMapAgentPreset(liveMatchScope(state()), teamId, 'haven', recommendMapAgents(after, 'haven'))).toBe(true);
    expect(await state().loadCareerFromSlot(slot)).toBe(true);
    expect(mapPresetLocks(state().teams[teamId]!, 'haven')).toBeDefined();
  });
});
