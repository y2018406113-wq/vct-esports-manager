import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CONTRACTED_PLAYERS_2026, FREE_AGENTS_2026, TEAMS_2026 } from '../data';
import { historicalEdition } from '../data/eras/historicalSeasons';
import { nationalityResidency, playerResidency, withPlayerResidency } from '../data/residency';
import type { Player } from '../types';
import { awardCustomAcademy } from './customAcademyProgress';
import { customDraftOf, planCustomEdit, templates, type CustomDraft } from './customPlayer';
import { profile, settleDevelopment } from './playerDevelopment';
import { importCount, residencyError } from './playerRegions';
import { loadCareerSnapshot, saveCareerSnapshot } from './storage';
import { getScrimPlan, useCareerStore } from './useCareerStore';

const get = useCareerStore.getState;
const home = () => get().teams[get().userTeamId!]!;
const starter = (outgoingId: string) => ({ kind: 'starter', outgoingId } as const);
const youth = (change: Partial<CustomDraft> = {}): CustomDraft => ({
  ...templates.academy, handle: 'YouthVerify', nationality: '中国澳门', originRegion: 'EMEA', age: 17,
  role: 'Duelist', agentPool: ['jett','neon'], traits: ['entry_aggro'], developmentMode: 'academy', potential: 91, ...change,
});
function fixturePlayer(nationality: string, id: string): Player {
  return withPlayerResidency({ ...home().roster[0]!, id, nationality, originRegion: home().region });
}
const memory = new Map<string, string>();
beforeEach(() => {
  memory.clear();
  vi.stubGlobal('localStorage', { getItem: (k: string) => memory.get(k) ?? null,
    setItem: (k: string, v: string) => memory.set(k, v), removeItem: (k: string) => memory.delete(k) });
  get().resetStore();
});
afterEach(() => { get().resetStore(); vi.unstubAllGlobals(); });

describe('citizenship, not the current league, determines registration', () => {
  it('resolves 245 current registrations including Less and four free agents without misclassifying XLG', () => {
    const players = [...CONTRACTED_PLAYERS_2026,...FREE_AGENTS_2026];
    expect(players).toHaveLength(245);
    expect(players.every(p => p.residencyRegion && p.residencyRegion === playerResidency(p))).toBe(true);
    expect(players.find(p => p.handle === 'Less')?.residencyRegion).toBe('Americas');
    expect(players.find(p => p.handle === 'Zeus')?.residencyRegion).toBe('Pacific');
    expect(players.find(p => p.handle === 'vo0kashu')?.residencyRegion).toBe('EMEA');
    expect(TEAMS_2026.every(t => importCount(t) <= 2)).toBe(true);
    expect(importCount(TEAMS_2026.find(t => t.id === 'xlg')!)).toBe(2);
    const archives = [2024,2025,2026] as const;
    for (const year of archives) for (const t of historicalEdition(year).playableTeams) {
      expect(t.roster.every(p => !!p.residencyRegion)).toBe(true);
      for (const p of t.roster.filter(p => p.nationality === 'UN')) expect(p.residencyRegion).toBe('EMEA');
    }
  });
  it('accepts mainland/HK/MO/TW as CN; unknowns and unresolved dual citizenship never default to today’s club', () => {
    for (const n of ['CN','HK','MO','TW','中国大陆','中国香港','中国澳门','中国台湾','HK/TW']) expect(nationalityResidency(n), n).toBe('CN');
    for (const n of ['KR','JP','PH','SG','ID','MY','JP/KR']) expect(nationalityResidency(n)).toBe('Pacific');
    expect(nationalityResidency('USA/CA')).toBe('Americas');
    for (const n of ['RU','TR','EG','KZ']) expect(nationalityResidency(n)).toBe('EMEA');
    for (const n of ['CN/US','tw/unknown','—','UN','']) expect(nationalityResidency(n)).toBeNull();
  });
  it('blocks third foreign signature and foreign nationality edits despite a CN registration label', async () => {
    get().startNewCareer('xlg','nationality-signing');
    const before = get();
    expect(importCount(home())).toBe(2);
    expect(get().negotiateTransfer({ type:'start', kind:'free', sellerId:null, targetId:'fa-vo0kashu' })).toMatchObject({ ok:false, message:expect.stringContaining('3 名外援') });
    expect(get()).toBe(before);
    const leaving = home().roster.find(p => p.handle === 'ZmjjKK')!;
    expect(get().registerCustomPlayer({ draft:youth({nationality:'JP',originRegion:'CN'}) },starter(leaving.id)))
      .toMatchObject({ ok:false, reason:expect.stringContaining('3 名外援') });
    const registered = get().registerCustomPlayer({ draft:youth() },starter(leaving.id));
    if (!registered.ok) throw Error(registered.reason);
    expect(registered.player).toMatchObject({ nationality:'中国澳门', originRegion:'EMEA', residencyRegion:'CN' });
    expect(importCount(home())).toBe(2);
    expect(await get().editCustomPlayer(registered.player.id, { ...customDraftOf(registered.player,2026), nationality:'JP' }))
      .toMatchObject({ ok:false, reason:expect.stringContaining('3 名外援') });
    expect(importCount(home())).toBe(2);
  });
  it('counts both kinds of bench players, and rejects an overseas scout promotion even if a local sits out', () => {
    get().startNewCareer('xlg','nationality-bench');
    const team = home();
    const someOnBench = [fixturePlayer('SG','academy-bench-foreign')];
    const desk = { ...team, reserves:[fixturePlayer('TR','market-bench-foreign')] };
    expect(importCount(desk,someOnBench)).toBe(4);
    expect(residencyError(desk,{ ...desk, reserves:[] },someOnBench)).toBeUndefined();
    expect(residencyError(desk,desk,someOnBench)).toContain('4 名外援');
    expect(get().academyAction({kind:'scout',region:'Pacific'}).ok).toBe(true);
    const player = get().youthAcademy.players[0]!;
    expect(player.residencyRegion).toBe('Pacific');
    const leaving = team.roster.find(p => p.handle === 'ZmjjKK')!;
    expect(get().academyAction({kind:'promote',id:player.id,outgoing:leaving.id})).toMatchObject({
      ok:false, message:expect.stringContaining('3 名外援'),
    });
    expect(home().roster).toEqual(team.roster);
  });
  it('reads an over-quota slot without evicting a player and allows a clear reduction, plus 2024 EDG', async () => {
    get().startNewCareer('xlg','pre-residency-copy');
    await get().saveCurrentCareer();
    const old = structuredClone((await loadCareerSnapshot('pre-residency-copy'))!);
    old.teams.xlg!.reserves = [fixturePlayer('RU','retained-old-foreign')];
    for (const p of [...old.teams.xlg!.roster,...old.teams.xlg!.reserves]) {
      p.residencyRegion = 'CN';
      p.originRegion = 'CN';
    }
    await saveCareerSnapshot(old);
    expect(await get().loadCareerFromSlot(old.slotId)).toBe(true);
    expect(home().roster.map(p => p.id)).toEqual(old.teams.xlg!.roster.map(p => p.id));
    expect(home().reserves?.[0]?.residencyRegion).toBe('EMEA');
    expect(importCount(home())).toBe(3);
    const foreign = home().roster.find(p => p.handle === 'Zeus')!;
    expect(get().registerCustomPlayer({draft:youth()},starter(foreign.id)).ok).toBe(true);
    expect(importCount(home())).toBe(2);
    const legacy = 'hist-2024:edg:career:nationality-proof';
    get().startNewCareer('hist-2024:edg',legacy);
    await get().saveCurrentCareer();
    const archive = structuredClone((await loadCareerSnapshot(legacy))!);
    for (const p of archive.teams['hist-2024:edg']!.roster) delete p.residencyRegion;
    await saveCareerSnapshot(archive);
    expect(await get().loadCareerFromSlot(legacy)).toBe(true);
    expect(home().roster.find(p => p.handle === 'ZmjjKK')).toMatchObject({ rating:94,residencyRegion:'CN' });
    expect(await loadCareerSnapshot(legacy)).toEqual(archive); // Reading alone writes nothing.
  });
});

describe('career-created academy prospect', () => {
  it('enforces eligibility and holds the same fixed ceiling after practice, game results, seasons and manual edits', async () => {
    get().startNewCareer('xlg','selectable-academy');
    const leaving = home().roster.find(p => p.handle === 'ZmjjKK')!;
    const create = get().registerCustomPlayer;
    for (const d of [youth({age:19}), youth({potential:100}), youth({potential:85}), youth(templates.star)])
      expect(create({draft:d},starter(leaving.id)).ok).toBe(false);
    const r = create({draft:youth()},starter(leaving.id));
    if (!r.ok) throw Error(r.reason);
    const id = r.player.id, current = () => home().roster.find(p => p.id === id)!;
    expect(current().rating).toBe(68);
    expect(profile(current(),2026).potential).toBe(91);
    const plan = getScrimPlan(get());
    if ('reason' in plan) throw Error(plan.reason);
    expect(get().trainMaps({ teamId:home().id,token:plan.token,partnerId:plan.partners[0]!.id,mapIds:['haven'],start:'attack' })).toHaveLength(1);
    expect(current().customProfile?.academy?.points).toBe(25);
    for(let i=0;i<3&&current().customProfile?.academy?.points===25;i++)get().simulateCurrentRound();
    expect(current().customProfile?.academy?.points).not.toBe(25);
    expect(planCustomEdit(get(),id,{...customDraftOf(current(),2026),aim:99}).ok).toBe(false);
    let p = current();
    for(let year=2026; year<2042; year++) {
      for(let i=0;i<7;i++) p=awardCustomAcademy(p,year,100);
      p=awardCustomAcademy(p,year,9999,true);
      expect(p.rating).toBeLessThanOrEqual(91);
    }
    expect(p.rating).toBe(91);
    expect(settleDevelopment(get()).teams.xlg!.roster.find(q=>q.id===id)?.customProfile?.academy?.potential).toBe(91);
    await get().saveCurrentCareer();
    expect(await get().loadCareerFromSlot('selectable-academy')).toBe(true);
    expect(profile(current(),2026).potential).toBe(91);
  });
});
