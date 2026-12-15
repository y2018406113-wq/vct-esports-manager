import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { historicalEdition, SEASON_YEARS } from '../data/eras/historicalSeasons';
import { FREE_AGENTS_2026, getTeamAverageRating, CONTRACTED_PLAYERS_2026, TEAMS_2026 } from '../data/teams2026';
import { extendedQuickFit } from '../data/extendedAgents';
import { draftAgentsForMap } from '../engine/BPEngine';
import { editOf, MAX_PATCH_BYTES, officialPlayer, originalDraft, projectTeam, ratingForEdit, readLibrary } from './playerEditor';
import { loadCareerSnapshot, saveCareerSnapshot } from './storage';
import { quickMapRating } from './tournamentEngine';
import { useCareerStore } from './useCareerStore';

const get = useCareerStore.getState;
const team = TEAMS_2026.find(t => t.id === 'edg')!;
const starter = team.roster[0]!;
const update = { ...editOf(starter), clutch: 50, aim: 99, agentPool: ['omen', 'astra'], role: 'Controller' as const };
const globalKey = 'vct_player_editor_v1';

describe('player edit overlay', () => {
  const storage = new Map<string, string>();
  beforeEach(() => {
    storage.clear();
    vi.stubGlobal('localStorage', {
      setItem: (key: string, value: string) => storage.set(key, value),
      getItem: (key: string) => storage.get(key) ?? null,
      removeItem: (key: string) => storage.delete(key),
    });
    get().resetStore();
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  it('can edit every published roster, including each season and free agents, without mutating the sources', () => {
    const players = [
      ...CONTRACTED_PLAYERS_2026, ...FREE_AGENTS_2026,
      ...SEASON_YEARS.flatMap(year => historicalEdition(year).playableTeams.flatMap(t => t.roster)),
    ];
    expect(players).toHaveLength(945); // Classic 240 + 1 reserve + 4 free agents, historical 220 + 240 + 240.
    const patch = { version: 1, players: players.map(p => ({
      id: p.id, ...editOf(p), aim: p.aim === 99 ? 50 : 99,
    })) };
    expect(Object.keys(readLibrary(JSON.stringify(patch)))).toHaveLength(players.length);
    const copy = officialPlayer(starter.id)!;
    copy.agentPool.length = 0;
    expect(starter.agentPool.length).toBeGreaterThan(0);
    expect(officialPlayer(starter.id)).toEqual(starter);
  });

  it('inherits defaults exactly once; two slots and a global reset remain independent', async () => {
    get().startNewCareer('edg', 'old');
    await get().saveCurrentCareer();
    await get().savePlayerEdit('global', starter.id, update);
    expect(get().teams.edg!.roster[0]).toEqual(starter);
    get().resetStore();
    get().startNewCareer('edg', 'new');
    expect(get().teams.edg!.roster[0]).toMatchObject({ ...update, rating: ratingForEdit(starter, update) });
    await get().savePlayerEdit('slot', starter.id, { ...update, gameSense: 50 });
    await get().resetPlayerLibrary('global');
    const snapshot = await loadCareerSnapshot('new');
    expect(snapshot?.teams.edg!.roster[0]).toEqual(starter);
    expect(snapshot?.playerPatches?.players[0]?.gameSense).toBe(50);
    expect(await get().loadCareerFromSlot('old')).toBe(true);
    expect(get().teams.edg!.roster[0]).toEqual(starter);
    expect(get().playerPatches).toEqual({});
    expect(await get().loadCareerFromSlot('new')).toBe(true);
    expect(get().teams.edg!.roster[0]?.gameSense).toBe(50);
    const json = get().exportPlayerLibrary('slot');
    await get().resetPlayerEdit('slot', starter.id);
    expect(get().teams.edg!.roster[0]).toEqual(starter);
    expect((await loadCareerSnapshot('new'))?.playerPatches).toBeUndefined();
    await get().importPlayerLibrary('slot', json);
    expect(get().exportPlayerLibrary('slot')).toBe(json);
    expect(get().globalPlayerPatches).toEqual({});
  });

  it('uses the original BP draft and 2D modifiers for quick maps; unedited lineups have exactly zero drift', () => {
    for (const club of TEAMS_2026) {
      // The official pools now include post-launch agents (e.g. Waylay). Their active map
      // utility is part of the unedited baseline; there must still be zero editor delta.
      expect(originalDraft(club)).toBeUndefined();
      const picks = draftAgentsForMap(club, 'ascent');
      const utility = club.roster.reduce((sum, p) => {
        const agent = picks[p.id]!;
        return p.agentPool.includes(agent) ? sum + p.rating * extendedQuickFit(agent, 'ascent', p.utility) : sum;
      }, 0);
      expect(quickMapRating(club, 'ascent')).toBe(getTeamAverageRating(club) + utility / 5);
    }
    const poolOnly = Object.fromEntries(team.roster.map(p => [p.id, { ...editOf(p), agentPool: ['jett'] }]));
    const custom = projectTeam(team, poolOnly);
    expect(custom.roster.map(p => p.rating)).toEqual(team.roster.map(p => p.rating));
    expect(quickMapRating(custom, 'ascent')).toBeLessThan(quickMapRating(team, 'ascent'));
    const selected = Object.values(draftAgentsForMap(custom, 'ascent'));
    expect(new Set(selected).size).toBe(5);
    expect(selected.filter(id => id === 'jett')).toHaveLength(1);
    expect(projectTeam(team, {})).toBe(team);
  });

  it('rebinds edits on trades in both modes and resets by identity, not by the new club', async () => {
    for (const club of ['edg', 'hist-2024:edg']) {
      get().startNewCareer(club);
      const slot = get().activeSlotId!;
      const own = get().teams[club]!;
      const partner = Object.values(get().teams).find(t => t.id !== club && t.region === own.region)!;
      const target = (club === 'edg' ? partner.roster.find(p => p.id === 'xlg-zeus') : partner.roster[0])!;
      const outgoing = own.roster[0]!;
      if (club === 'edg') {
        const prior = get();
        expect(get().tradeDynastyStarter(outgoing.id, partner.id, partner.roster[0]!.id)).toBe(false);
        expect(get()).toBe(prior);
      }
      await get().savePlayerEdit('slot', target.id, { ...editOf(target), aim: 50 });
      expect(get().tradeDynastyStarter(outgoing.id, partner.id, target.id)).toBe(true);
      const incoming = get().teams[club]!.roster[0]!;
      expect(incoming.aim).toBe(50);
      expect(get().playerPatches[incoming.id]?.aim).toBe(50);
      expect(get().playerPatches[target.id]).toBeUndefined();
      await get().saveCurrentCareer();
      get().returnToLobby();
      expect(await get().loadCareerFromSlot(slot)).toBe(true);
      expect(get().teams[club]!.roster[0]?.aim).toBe(50);
      await get().resetPlayerEdit('slot', incoming.id);
      expect(get().teams[club]!.roster[0]).toMatchObject({ ...editOf(target), rating: target.rating, id: incoming.id, teamId: club });
    }
  });

  it('keeps a user edit through a dynasty year, and restores that year’s official data on reset', async () => {
    get().startNewCareer('hist-2024:edg');
    const star = get().teams['hist-2024:edg']!.roster.find(p => p.handle === 'ZmjjKK')!;
    await get().savePlayerEdit('slot', star.id, { ...editOf(star), aim: 50 });
    for (let stage = 0; stage < 12 && get().phase !== 'COMPLETED'; stage++) get().simulateCurrentStage();
    expect(get().openDynastyOffseason()).toBe(true);
    const now = () => get().teams['hist-2025:edg']!.roster.find(p => p.handle === star.handle)!;
    expect(now().aim).toBe(50);
    const expected = officialPlayer(now().id)!;
    await get().resetPlayerLibrary('slot');
    expect(now()).toMatchObject({ ...editOf(expected), rating: expected.rating });
  });

  it('rejects corrupt or out-of-scope input atomically, including mixed good and bad rows', async () => {
    get().startNewCareer('edg');
    await get().savePlayerEdit('slot', starter.id, update);
    const before = get().exportPlayerLibrary('slot');
    const other = team.roster[1]!;
    const ok = { ...editOf(other), id: other.id, clutch: 50 };
    const row = { ...update, id: starter.id };
    const bad = [
      { ...row, aim: '50' }, { ...row, aim: 49 }, { ...row, composure: 100 }, { ...row, utility: 80.5 },
      { ...row, role: 'Captain' }, { ...row, rating: 99 }, { ...row, agentPool: ['jett', 'jett'] },
      { ...row, agentPool: ['constructor'] }, { ...row, agentPool: [] }, { ...row, id: '__proto__' },
      { ...row, id: 'hist-2024:edg:p:vlr-3049' }, { ...row, ['__proto__']: { polluted: true } }, ok, null,
    ];
    for (const item of bad) {
      const text = JSON.stringify({ version: 1, players: [ok, item] });
      await expect(get().importPlayerLibrary('slot', text)).rejects.toThrow();
      expect(get().exportPlayerLibrary('slot')).toBe(before);
    }
    await expect(get().importPlayerLibrary('slot', '{}')).rejects.toThrow();
    await expect(get().importPlayerLibrary('slot', '中'.repeat(MAX_PATCH_BYTES / 2))).rejects.toThrow(/512/);
    expect(get().exportPlayerLibrary('slot')).toBe(before);
    expect(Object.hasOwn(Object.prototype, 'polluted')).toBe(false);
  });

  it('opens a save even if the optional overlay or default library was damaged', async () => {
    get().startNewCareer('edg', 'corrupt-patch');
    await get().savePlayerEdit('slot', starter.id, update);
    const snapshot = (await loadCareerSnapshot('corrupt-patch'))!;
    snapshot.playerPatches!.players[0]!.aim = 500;
    await saveCareerSnapshot(snapshot);
    storage.set(globalKey, 'malformed');
    get().resetStore();
    expect(await get().loadCareerFromSlot('corrupt-patch')).toBe(true);
    expect(get().teams.edg!.roster[0]).toEqual(starter);
    expect(get().playerPatches).toEqual({});
  });

  it('prevents in-progress drafts from being invalidated by a save or a reset', async () => {
    get().startNewCareer('edg');
    const preparation = { matchId: 'test' } as NonNullable<ReturnType<typeof get>['preparation']>;
    useCareerStore.setState({ preparation });
    await expect(get().savePlayerEdit('slot', starter.id, update)).rejects.toThrow(/备战/);
    await expect(get().resetPlayerLibrary('slot')).rejects.toThrow(/备战/);
    expect(get().teams.edg!.roster[0]).toEqual(starter);
    await get().savePlayerEdit('global', starter.id, update);
    expect(get().teams.edg!.roster[0]).toEqual(starter);
  });
});
