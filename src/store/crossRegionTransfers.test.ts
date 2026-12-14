import { describe, expect, it } from 'vitest';
import { isCurrentTrade, previewTrade, tradeCandidates } from '../components/lobby/transferPreview';
import { FREE_AGENTS_2026, TEAMS_2026 } from '../data';
import { historicalEdition, SEASON_YEARS } from '../data/eras/historicalSeasons';
import { planStarterTrade } from './dynasty';
import { editOf } from './playerEditor';
import { importCount, playerKey, playerRegion } from './playerRegions';
import { loadCareerSnapshot, saveCareerSnapshot } from './storage';
import { useCareerStore } from './useCareerStore';

const get = useCareerStore.getState;
const own = () => get().teams[get().userTeamId!]!;
function quote(index: number, partner: string, target = 0) {
  return previewTrade(get(), own().roster[index]!.id, partner, get().teams[partner]!.roster[target]!.id)!;
}
function sign(index: number, partner: string, target = 0) {
  return get().tradeDynastyStarter(own().roster[index]!.id, partner, get().teams[partner]!.roster[target]!.id);
}

describe('cross-region transfers', () => {
  it('uses registration, not nationality; unregistered free agents cannot be passed off as locals', () => {
    for (const team of [...TEAMS_2026, ...SEASON_YEARS.flatMap(y => historicalEdition(y).playableTeams)]) {
      expect(team.roster.every(p => playerRegion(p) === team.region)).toBe(true);
    }
    get().startNewCareer('xlg', 'p2-registration');
    const team = own();
    expect(team.roster.find(p => p.handle === 'd4v41')?.nationality).toBe('MY');
    expect(importCount(team)).toBe(0);
    const free = FREE_AGENTS_2026[0]!;
    expect(playerRegion(free)).toBeUndefined();
    const partner = { ...get().teams.prx!, roster: [free] };
    expect(planStarterTrade(team, team.roster[0]!.id, partner, free.id)?.limitError).toContain('无法核实');
  });

  it('signs two, blocks a third before any mutations, and allows foreign-for-foreign', () => {
    get().startNewCareer('xlg', 'p2-home-cap');
    const first = quote(0, 'prx');
    expect(sign(0, 'prx')).toBe(true);
    expect(own().roster).toEqual(first.home.after.roster);
    expect(get().teams.prx?.roster).toEqual(first.away.after.roster);
    expect(get().clubFinance.balance).toBe(first.remaining);
    expect(isCurrentTrade(get(), first)).toBe(false);
    expect(sign(1, 'sen')).toBe(true);
    const before = get();
    const third = quote(2, 'fnc');
    expect(third.limitError).toMatch(/XLG.*3 名外援.*最多 2 名/);
    expect(isCurrentTrade(before, third)).toBe(false);
    expect(sign(2, 'fnc')).toBe(false);
    expect(get()).toBe(before);
    expect(sign(0, 'fnc')).toBe(true);
    expect(importCount(own())).toBe(2);
    expect(playerRegion(get().teams.fnc!.roster[0]!)).toBe('Pacific');
    expect(playerRegion(own().roster[0]!)).toBe('EMEA');
    expect(get().clubFinance.ledger.filter(e => e.category === 'TRANSFER')).toHaveLength(3);
  });

  it('checks the counterparty and recognizes a returning local listed abroad', () => {
    get().startNewCareer('xlg', 'p2-away-cap');
    expect(sign(0, 'prx', 0)).toBe(true);
    expect(sign(1, 'prx', 1)).toBe(true);
    expect(sign(0, 'edg')).toBe(true);
    expect([importCount(own()), importCount(get().teams.edg!), importCount(get().teams.prx!)]).toEqual([1, 1, 2]);
    const before = get();
    const bad = quote(2, 'prx', 2);
    expect(bad.home.limitError).toBeNull();
    expect(bad.limitError).toMatch(/PRX.*3 名外援/);
    expect(sign(2, 'prx', 2)).toBe(false);
    expect(get()).toBe(before);
    const local = tradeCandidates(before, own().roster[2]!.id, 'Pacific').find(o => o.target.handle === 'ZmjjKK')!;
    expect(local.home.nextImports).toBe(1);
    expect(local.away.nextImports).toBe(2);
    expect(sign(2, 'prx', 0)).toBe(true);
    expect(own().roster[2]?.originRegion).toBe('CN');
  });

  it('derives moved players from a cloned pre-field save, preserving edits, IDs and balance', async () => {
    get().startNewCareer('xlg', 'p2-legacy-source');
    const p = get().teams.prx!.roster[0]!;
    await get().savePlayerEdit('slot', p.id, { ...editOf(p), aim: 50 });
    expect(sign(0, 'prx')).toBe(true);
    await get().saveCurrentCareer();
    const old = structuredClone((await loadCareerSnapshot('p2-legacy-source'))!);
    old.slotId = 'p2-legacy-copy';
    for (const t of Object.values(old.teams)) for (const player of t.roster) delete player.originRegion;
    await saveCareerSnapshot(old);
    expect(await get().loadCareerFromSlot(old.slotId)).toBe(true);
    expect(own().roster[0]).toMatchObject({ id: old.teams.xlg!.roster[0]!.id, originRegion: 'Pacific', aim: 50 });
    expect(get().clubFinance).toEqual(old.clubFinance);
    expect(importCount(get().teams.prx!)).toBe(1);
    expect(old.teams.xlg!.roster[0]?.originRegion).toBeUndefined();
    expect(sign(0, 'prx')).toBe(true);
    expect([importCount(own()), importCount(get().teams.prx!)]).toEqual([0, 0]);
  });

  it('opens a legacy over-quota lineup unchanged and permits only moves that lower the excess', async () => {
    get().startNewCareer('xlg', 'p2-legacy-over-source');
    await get().saveCurrentCareer();
    const old = structuredClone((await loadCareerSnapshot('p2-legacy-over-source'))!);
    old.slotId = 'p2-legacy-over-copy';
    for (const [i, club] of ['prx', 'sen', 'fnc', 'g2'].entries()) {
      const team = old.teams.xlg!, partner = old.teams[club]!;
      const plan = planStarterTrade(team, team.roster[i]!.id, partner, partner.roster[0]!.id)!;
      old.teams.xlg = plan.home.after;
      old.teams[club] = plan.away.after;
    }
    await saveCareerSnapshot(old);
    expect(await get().loadCareerFromSlot(old.slotId)).toBe(true);
    expect(own().roster.map(p => p.id)).toEqual(old.teams.xlg!.roster.map(p => p.id));
    expect(importCount(own())).toBe(4);
    expect(sign(4, 'prx', 1)).toBe(false);
    expect(sign(0, 'edg', 0)).toBe(true);
    expect(importCount(own())).toBe(3);
    expect(sign(1, 'edg', 1)).toBe(true);
    expect(importCount(own())).toBe(2);
  });

  it('keeps a 2024 registration across a real 2025 league change, autosignings and legacy reload', async () => {
    const slot = 'hist-2024:prx:career:p2-origin';
    get().startNewCareer('hist-2024:prx', slot);
    const tec = get().teams['hist-2024:tec']!;
    const rb = tec.roster.findIndex(p => playerKey(p) === 'vlr-488');
    expect(sign(0, tec.id, rb)).toBe(true);
    for (let part = 0; part < 12 && get().phase !== 'COMPLETED'; part++) get().simulateCurrentStage();
    expect(get().openDynastyOffseason()).toBe(true);
    expect(own().roster[0]).toMatchObject({ handle: 'Rb', originRegion: 'CN' });
    expect(Object.values(get().teams).every(t => t.roster.length === 5 && importCount(t) <= 2)).toBe(true);
    await get().saveCurrentCareer();
    const old = structuredClone((await loadCareerSnapshot(slot))!);
    old.slotId = slot + '-copy';
    for (const t of Object.values(old.teams)) for (const player of t.roster) delete player.originRegion;
    await saveCareerSnapshot(old);
    expect(await get().loadCareerFromSlot(old.slotId)).toBe(true);
    expect(own().roster[0]).toMatchObject({ handle: 'Rb', originRegion: 'CN' });
    expect(importCount(own())).toBe(1);
  });
});
