import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AGENTS_BY_ID } from '../data/agents';
import { historicalEdition } from '../data/eras/historicalSeasons';
import { publishedBirth, restorePublishedIdentity } from '../data/playerBiographies';
import audited from '../data/playerBirthAuditV341.json';
import { CONTRACTED_PLAYERS_2026, FREE_AGENTS_2026, TEAMS_BY_ID } from '../data/teams2026';
import type { Player } from '../types';
import { ageStage, profile, settleDevelopment } from './playerDevelopment';
import { playerKey, playerRegion } from './playerRegions';
import { loadCareerSnapshot, saveCareerSnapshot } from './storage';
import { useCareerStore } from './useCareerStore';

const AGE_AUDIT = {
  examples: [
    ['xlg-zeus', 18], ['varrel-raxcal', 18], ['sen-canezerra', 18], ['m8-kozzy', 16],
    ['m8-boaster', 31], ['9z-melser', 31], ['t1-crashies', 29], ['gen-ray', 18],
  ],
  unknown: [
    'aq-yanggg', 'bbl-oroni', 'drg-verse', 'fpx-77even', 'fpx-ye', 'kru-raised',
    'mibr-kring', 'mmm-ip0tt', 'mmm-neptunee', 'srb-smoke', 'tyl-sharks', 'tyl-xihe',
  ],
} as const;
const get = useCareerStore.getState;
const zeusId = 'xlg-zeus';
const zeus = TEAMS_BY_ID.xlg!.roster.find(p => p.id === zeusId)!;
const beforeZeus = {
  name: 'Zhang Hao', nationality: 'CN', role: 'Controller' as const,
  agentPool: ['omen', 'viper', 'brimstone', 'astra'],
};

describe('public 2026 roster identity and age audit', () => {
  it('accepts each unmocked source row once and verifies the historical and classic alias routing', () => {
    const rows = audited as Array<{vlr:string;handle:string;year:number;birthSource:string;date?:string;ids?:string[];aliases?:string[]}>;
    expect(new Set(rows.map(row=>row.vlr)).size).toBe(rows.length);
    for (const row of rows) {
      for (const handle of [row.handle,...row.aliases??[]]) {
        expect(publishedBirth({...zeus,id:'hist-2028:fut:p:'+row.vlr,handle}),row.vlr)
          .toMatchObject({year:row.year,birthSource:row.birthSource,...(row.date?{date:row.date}:{})});
      }
      for (const id of row.ids??[]) {
        expect(publishedBirth({...zeus,id:'free-agent:p:'+id,handle:row.handle}),id).toMatchObject({year:row.year});
      }
    }
  });

  it('keeps one unique identity per registration and at least the 233 previously documented birth years', () => {
    const pool = CONTRACTED_PLAYERS_2026.concat(FREE_AGENTS_2026);
    expect(pool).toHaveLength(245);
    expect(new Set(pool.map(playerKey)).size).toBe(pool.length);
    const byYear = new Map(pool.map(p => [p.id, profile(p, 2026)]));
    const unresolved = pool.filter(p => profile(p, 2026).simulatedAge).map(p => p.id);
    expect([...byYear.values()].filter(p => !p.simulatedAge).length).toBeGreaterThanOrEqual(233);
    expect(AGE_AUDIT.unknown).toEqual(expect.arrayContaining(unresolved));
    for (const handle of ['Jamelinho213', 'Kachoww', 'kozzy'])
      expect(pool.filter(p => profile(p, 2026).age <= 17).some(p => p.handle === handle), handle).toBe(true);
    expect(pool.every(p => p.agentPool.every(a => !!AGENTS_BY_ID[a]))).toBe(true);
    for (const [id, age] of AGE_AUDIT.examples) expect(byYear.get(id)?.age, id).toBe(age);
  });

  it('anchors XLG Zeus to VLR 46135 and a real Duelist pool without replacing IDs or registration', () => {
    expect(zeus).toMatchObject({
      id: zeusId, teamId: 'xlg', handle: 'Zeus', name: 'Jhian Zeus Dela Vega', nationality: 'PH', role: 'Duelist',
    });
    expect(zeus.agentPool).toEqual(['neon', 'jett', 'raze', 'yoru', 'waylay']);
    expect(playerRegion(zeus)).toBe('CN'); // Simulation registration is not nationality.
    expect(publishedBirth(zeus)).toMatchObject({ year: 2008, date: '2008-04-19' });
    expect(profile(zeus, 2026)).toMatchObject({ age: 18, simulatedAge: false });
    const annual = historicalEdition(2026).playableTeams.find(t => t.id === 'hist-2026:ts')!.roster;
    const historic = annual.find(p => playerKey(p) === 'vlr-46135')!;
    expect(historic.nationality).toBe('PH');
    expect(profile(historic, 2026)).toMatchObject({ age: 18, simulatedAge: false });
    expect(profile(historic, 2027).age).toBe(19);
  });

  it('leaves unrelated namesakes, fictional custom players and user-drafted pools alone', () => {
    const custom = { ...zeus, ...beforeZeus, customProfile: { birthYear: 2002 } };
    expect(restorePublishedIdentity(custom)).toBe(custom);
    expect(publishedBirth(custom)).toBeUndefined();
    expect(profile(custom, 2026)).toMatchObject({ age: 24, simulatedAge: false });
    const namesake = { ...zeus, id: 'other-zeus', ...beforeZeus };
    expect(restorePublishedIdentity(namesake)).toBe(namesake);
    expect(publishedBirth(namesake)).toBeUndefined();
    const edited: Player = { ...zeus, ...beforeZeus, name: '我改的名字', role: 'Initiator', agentPool: ['sova'] };
    expect(restorePublishedIdentity(edited)).toMatchObject({ name: edited.name, role: 'Initiator', agentPool: ['sova'] });
  });
});

describe('legacy slots, transfers and historical ages', () => {
  const values = new Map<string, string>();
  beforeEach(() => {
    values.clear();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => values.get(k) ?? null,
      setItem: (k: string, v: string) => values.set(k, v),
      removeItem: (k: string) => values.delete(k),
    });
    get().resetStore();
  });
  afterEach(() => { get().resetStore(); vi.unstubAllGlobals(); });

  it('repairs an old profile at its transferred stable ID, keeps earned POT and has no premature decline', async () => {
    const slot = 'pre-age-audit-v27';
    get().startNewCareer('xlg', slot);
    await get().saveCurrentCareer();
    const old = structuredClone((await loadCareerSnapshot(slot))!);
    const i = old.teams.xlg!.roster.findIndex(p => p.id === zeusId);
    const original = old.teams.xlg!.roster[i]!;
    const oldData = { birthYear: 1995, simulatedAge: true, potential: 97 };
    const who = { ...original, ...beforeZeus, id: 'xlg:p:' + zeusId, development: oldData };
    old.teams.xlg!.roster[i] = who;
    await saveCareerSnapshot(old);
    expect(await get().loadCareerFromSlot(slot)).toBe(true);
    const loaded = get().teams.xlg!.roster[i]!;
    expect(loaded).toMatchObject({ id: who.id, nationality: 'PH', role: 'Duelist', rating: who.rating });
    expect(get().transferMarket.contracts).toEqual(old.transferMarket!.contracts);
    expect(get().currentWeek).toBe(old.currentWeek);
    expect(await loadCareerSnapshot(slot)).toEqual(old);
    expect(profile(loaded, 2026)).toMatchObject({ age: 18, simulatedAge: false });
    expect(profile(loaded, 2026).potential).toBeGreaterThanOrEqual(oldData.potential);
    const season = settleDevelopment(get());
    const settled = season.teams.xlg!.roster.find(p => p.id === who.id);
    expect(settled?.development?.birthYear).toBe(2008);
    expect(season.seasonReview.players.find(r => r.id === who.id)).toMatchObject({ age: 19, retired: false });
    expect(ageStage(profile(loaded, 2026).age)).toBe('成长期');
    expect(settled?.aim).toBe(who.aim);
  });

  it('uses the archived season year and preserves a 2024 EDG save, ID, score and contract ledger', async () => {
    const slot = 'hist-2024:edg:career:age-audit';
    get().startNewCareer('hist-2024:edg', slot);
    await get().saveCurrentCareer();
    const old = (await loadCareerSnapshot(slot))!;
    get().returnToLobby();
    expect(await get().loadCareerFromSlot(slot)).toBe(true);
    const roster = get().teams['hist-2024:edg']!.roster;
    const player = roster.find(p => p.handle === 'ZmjjKK')!;
    expect(player.rating).toBe(94);
    expect(profile(player, get().seasonYear)).toMatchObject({ age: 20, simulatedAge: false });
    expect(roster.map(p => p.id)).toEqual(old.teams['hist-2024:edg']!.roster.map(p => p.id));
    expect(get().transferMarket.contracts).toEqual(old.transferMarket!.contracts);
    expect(await loadCareerSnapshot(slot)).toEqual(old);
    expect(get().simulateCurrentRound()).toBeDefined();
  });
});
