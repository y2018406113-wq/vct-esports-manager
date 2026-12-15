import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AGENTS_BY_ID } from '../data/agents';
import { historicalEdition } from '../data/eras/historicalSeasons';
import { PRIOR_CLASSIC_DRAFTS } from '../data/roleCalibration';
import { restorePublishedIdentity } from '../data/playerBiographies';
import {
  CONTRACTED_PLAYERS_2026, TEAMS_BY_ID, contractedPlayers, migrateClassicPlayerV27,
} from '../data/teams2026';
import type { Player } from '../types';
import { getIglStats } from '../engine/IglModifiers';
import { draftIssues } from './customPlayer';
import { editOf } from './playerEditor';
import { playerRegion } from './playerRegions';
import { loadCareerSnapshot, saveCareerSnapshot } from './storage';
import { useCareerStore } from './useCareerStore';

const get = useCareerStore.getState;
const club = () => get().teams.kru!;
const less = TEAMS_BY_ID.kru!.reserves![0]!;
const find = (players: Player[], handle: string) => players.find(p => p.handle === handle)!;
const edition = historicalEdition(2026).playableTeams.flatMap(t => t.roster);

describe('2026 active positions and flex picks', () => {
  it.each([
    ['Less', 'Sentinel', ['cypher', 'viper', 'omen']],
    ['Smoggy', 'Controller', ['omen', 'raze', 'iso']],
    ['AAAAY', 'Initiator', ['sova', 'fade']],
    ['Sayonara', 'Initiator', ['sova', 'fade']],
    ['blowz', 'Initiator', ['fade', 'sova']],
    ['erde', 'Controller', ['omen', 'astra', 'sage']],
    ['Dambi', 'Duelist', ['neon', 'raze', 'waylay']],
    ['f4ngeer', 'Duelist', ['jett', 'neon', 'waylay']],
  ] as const)('%s has matching active and annual roles without swapping clubs', (handle, role, pool) => {
    for (const all of [CONTRACTED_PLAYERS_2026, edition]) {
      expect(all.filter(p => p.handle === handle)).toHaveLength(1);
      expect(find(all, handle)).toMatchObject({ role, agentPool: expect.arrayContaining([...pool]) });
    }
  });

  it('keeps five starters, exactly one registered Less, national origins, ratings and IGL', () => {
    expect(CONTRACTED_PLAYERS_2026).toHaveLength(241);
    expect(new Set(CONTRACTED_PLAYERS_2026.map(p => p.id)).size).toBe(241);
    expect(less).toMatchObject({ teamId: 'kru', nationality: 'BR', rating: 86 });
    expect(find(edition, 'Less').teamId).toBe('hist-2026:kru');
    for (const key of ['aim','gameSense','utility','clutch','composure','rating','marketValue'] as const)
      expect(less[key]).toBe(find(edition, 'Less')[key]);
    expect(playerRegion(less)).toBe('Americas');
    expect(getIglStats(less)).toMatchObject({ reading: 81, calling: 81 });
    expect(find(CONTRACTED_PLAYERS_2026, 'erde')).toMatchObject({ isIgl: true, iglReading: 91, iglCalling: 89 });
    for (const p of CONTRACTED_PLAYERS_2026) {
      const roles = p.agentPool.map(id => AGENTS_BY_ID[id]?.role);
      expect(roles, p.id).not.toContain(undefined);
      expect(new Set(p.agentPool).size).toBe(roles.length);
      if (p.role === 'Flex') expect(new Set(roles).size, p.id).toBeGreaterThanOrEqual(2);
      else expect(roles, p.id).toContain(p.role);
    }
  });

  it('upgrades exact published drafts even after transfers; preserves edits, progression and identity', () => {
    for (const [id, prior] of Object.entries(PRIOR_CLASSIC_DRAFTS)) {
      const current = CONTRACTED_PLAYERS_2026.find(p => p.id === id)!;
      const moved = { ...current, ...prior, id: 'sen:p:' + id, teamId: 'sen', aim: 72, marketValue: 555000 };
      const expected = { ...current, id: moved.id, teamId: 'sen', aim: 72, marketValue: 555000 };
      expect(restorePublishedIdentity(migrateClassicPlayerV27(moved))).toEqual(expected);
      const edited = { ...moved, agentPool: ['omen'] };
      expect(migrateClassicPlayerV27(edited)).toBe(edited);
      const custom = { ...moved, customProfile: { birthYear: 2002 } };
      expect(migrateClassicPlayerV27(custom)).toBe(custom);
    }
  });
});

describe('v2.7 migration on isolated save slots', () => {
  const storage = new Map<string, string>();
  beforeEach(() => {
    storage.clear();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, v: string) => storage.set(k, v),
      removeItem: (k: string) => storage.delete(k),
    });
    get().resetStore();
  });
  afterEach(() => { get().resetStore(); vi.unstubAllGlobals(); });

  async function beforeUpdate(slot: string, team = 'kru') {
    get().startNewCareer(team, slot);
    await get().saveCurrentCareer();
    const old = structuredClone((await loadCareerSnapshot(slot))!);
    delete old.rosterVersion;
    if (old.teams.kru) delete old.teams.kru.reserves;
    return old;
  }

  it('migrates in memory, allows promotion, and preserves edited reserves and starters on reload', async () => {
    const old = await beforeUpdate('v27-career');
    const erde = find(old.teams.lev!.roster, 'erde');
    Object.assign(erde, PRIOR_CLASSIC_DRAFTS['lev-erde']);
    await saveCareerSnapshot(old);
    expect(await get().loadCareerFromSlot(old.slotId)).toBe(true);
    expect((await loadCareerSnapshot(old.slotId))!.rosterVersion).toBeUndefined();
    expect(find(get().teams.lev!.roster, 'erde').role).toBe('Controller');
    expect(club().reserves).toEqual([less]);
    expect(get().transferMarket.contracts[less.id]?.value).toBe(less.marketValue);
    expect(draftIssues(get(), { handle: 'less', age: 24, nationality: 'BR' }).handle).toBeTruthy();
    await get().savePlayerEdit('slot', less.id, { ...editOf(less), aim: 95 });
    expect(get().academyAction({ kind: 'restore', id: less.id, outgoing: 'kru-shyy' }).ok).toBe(true);
    await get().saveCurrentCareer();
    expect(await get().loadCareerFromSlot(old.slotId)).toBe(true);
    expect(club().roster).toHaveLength(5);
    expect(find(club().roster, 'Less').aim).toBe(95);
    expect(club().reserves!.map(p => p.handle)).toEqual(['Shyy']);
    expect(get().academyAction({ kind: 'restore', id: 'kru-shyy', outgoing: less.id }).ok).toBe(true);
    await get().saveCurrentCareer();
    expect(await get().loadCareerFromSlot(old.slotId)).toBe(true);
    expect(club().reserves![0]?.aim).toBe(95);
    expect(less.aim).toBe(90);
    expect(get().youthAcademy.reserves).toHaveLength(0);
  });

  it('does not clone a previously signed or custom Less or overwrite an active slot patch', async () => {
    const old = await beforeUpdate('v27-moved');
    old.teams.sen!.roster[0] = { ...less, id: 'sen:p:fa-less', teamId: 'sen' };
    const p = find(old.teams.lev!.roster, 'blowz');
    Object.assign(p, PRIOR_CLASSIC_DRAFTS['lev-blowz']);
    old.playerPatches = { version: 1, players: [{ id: p.id, ...editOf(p), agentPool: ['astra'] }] };
    await saveCareerSnapshot(old);
    for (let n = 0; n < 2; n++) {
      expect(await get().loadCareerFromSlot(old.slotId)).toBe(true);
      expect(Object.values(get().teams).flatMap(contractedPlayers).filter(p => p.handle === 'Less')).toEqual([old.teams.sen!.roster[0]]);
      expect(find(get().teams.lev!.roster, 'blowz')).toMatchObject({ role: 'Controller', agentPool: ['astra'] });
      await get().saveCurrentCareer();
    }
  });

  it('does not reissue a signed reserve after a post-update transfer', async () => {
    get().startNewCareer('kru', 'v27-sold');
    await get().saveCurrentCareer();
    const slot = structuredClone((await loadCareerSnapshot('v27-sold'))!);
    delete slot.teams.kru!.reserves;
    slot.teams.sen!.reserves = [{ ...less, teamId: 'sen', id: 'sen:p:kru-less' }];
    await saveCareerSnapshot(slot);
    expect(await get().loadCareerFromSlot(slot.slotId)).toBe(true);
    expect(club().reserves).toBeUndefined();
    expect(get().teams.sen!.reserves).toEqual(slot.teams.sen!.reserves);
    expect(playerRegion(get().teams.sen!.reserves![0]!)).toBe('Americas');
  });

  it.each([2024, 2025, 2026])('preserves %i historical identities, numbers and fixtures', async year => {
    const team = 'hist-' + year + ':edg';
    const old = await beforeUpdate(team + ':career:v27', team);
    const league = Object.values(old.teams).flatMap(t => t.roster);
    if (year === 2026) Object.assign(find(league, 'AAAAY'), {
      role: 'Flex', agentPool: ['viper', 'cypher', 'killjoy', 'sage', 'brimstone', 'clove'],
    });
    await saveCareerSnapshot(old);
    expect(await get().loadCareerFromSlot(old.slotId)).toBe(true);
    const loaded = Object.values(get().teams).flatMap(t => t.roster);
    expect(loaded.map(p => [p.id, p.teamId, p.rating])).toEqual(league.map(p => [p.id, p.teamId, p.rating]));
    if (year === 2026) expect(find(loaded, 'AAAAY').role).toBe('Initiator');
    else expect(loaded).toEqual(league.map(p => ({ ...p, originRegion: playerRegion(p) })));
    expect(get().userTeamId).toBe(team);
    expect(get().currentWeek).toBe(old.currentWeek);
  });
});
