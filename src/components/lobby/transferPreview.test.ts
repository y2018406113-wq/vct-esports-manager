import { describe, expect, it } from 'vitest';
import { REGION_IDS } from '../../data';
import { useCareerStore } from '../../store';
import { isCurrentTrade, previewTrade, tradeCandidates, tradePartners } from './transferPreview';

const get = useCareerStore.getState;
function setup() {
  get().startNewCareer('xlg', 'trade-preview-test');
  const s = get();
  const team = s.teams[s.userTeamId!]!;
  const outgoing = team.roster.find(p => p.handle === 'WsLeo')!;
  const edg = Object.values(s.teams).find(t => t.shortName === 'EDG')!;
  const stew = edg.roster.find(p => p.handle === 'stew')!;
  return { s, team, outgoing, edg, stew };
}

describe('transfer preview', () => {
  it('reproduces WsLeo -> stew losses without mutating state', () => {
    const { s, outgoing, edg, stew } = setup();
    const before = JSON.stringify({ teams: s.teams, balance: s.clubFinance.balance });
    const o = previewTrade(s, outgoing.id, edg.id, stew.id)!;
    expect(o).not.toBeNull();
    console.log('WSLEO->STEW', { fee: o.fee, balance: o.balance, remaining: o.remaining, avg: [o.home.average, o.home.nextAverage], igl: [o.home.igl.iglPlayer?.handle ?? null, o.home.igl.reading, o.home.igl.calling, o.home.nextIgl.iglPlayer?.handle ?? null, o.home.nextIgl.reading, o.home.nextIgl.calling], lostRole: o.home.lostRole, chem: [o.morale?.chemistry, o.nextMorale.chemistry], lineup: [o.morale?.lineupMatches, o.nextMorale.lineupMatches], roster: o.home.after.roster.map(p => p.handle) });
    expect(o.fee).toBeGreaterThan(0);
    expect(o.home.nextIgl.iglPlayer).toBeNull();
    expect(o.home.lostRole).toBe(outgoing.role);
    expect(JSON.stringify({ teams: s.teams, balance: s.clubFinance.balance })).toBe(before);
    expect(o.limitError).toContain('3 名外援');
    expect(isCurrentTrade(s, o)).toBe(false);
  });

  it('offers budget candidates across all four leagues and filters clubs and cards together', () => {
    const { s, outgoing } = setup();
    const c = tradeCandidates(s, outgoing.id);
    expect(c.length).toBeGreaterThan(0);
    expect(c.every(o => o.remaining >= 0 && o.away.team.id !== s.userTeamId)).toBe(true);
    expect(new Set(c.map(o => o.away.team.region))).toEqual(new Set(REGION_IDS));
    expect(tradePartners(s, 'ALL')).toHaveLength(47);
    for (const region of REGION_IDS) {
      const clubs = tradePartners(s, region);
      expect(clubs).toHaveLength(region === 'CN' ? 11 : 12);
      const filtered = tradeCandidates(s, outgoing.id, region);
      expect(new Set(filtered.map(o => o.away.team.id))).toEqual(new Set(clubs.map(t => t.id)));
      expect(filtered.every(o => o.away.team.region === region)).toBe(true);
    }
    const preserving = c.find(o => o.home.nextIgl.iglPlayer && o.target.id !== 'edg-stew');
    console.log('PRESERVE', preserving && { handle: preserving.target.handle, fee: preserving.fee, igl: preserving.home.nextIgl.iglPlayer?.handle, chem: preserving.nextMorale.chemistry, roster: preserving.home.after.roster.map(p => p.handle) });
    expect(preserving).toBeTruthy();
  });

  it('accepts an affordable cross-league quote but rejects same team, overspend and live games', () => {
    const { s, team } = setup();
    const outgoing = team.roster.find(p => p.id === 'xlg-d4v41')!;
    expect(previewTrade(s, outgoing.id, s.userTeamId!, outgoing.id)).toBeNull();
    const partner = s.teams.prx!, target = partner.roster[0]!;
    const cross = previewTrade(s, outgoing.id, partner.id, target.id)!;
    expect(isCurrentTrade(s, cross)).toBe(true);
    expect([cross.home.nextImports, cross.away.nextImports]).toEqual([2, 0]);
    const broke = { ...s, clubFinance: { ...s.clubFinance, balance: cross.fee - 1 } };
    expect(previewTrade(broke, outgoing.id, partner.id, target.id)!.remaining).toBeLessThan(0);
    expect(isCurrentTrade(broke, cross)).toBe(false);
    expect(tradeCandidates(broke, outgoing.id).some(candidate => candidate.target.id === target.id)).toBe(false);
    const live = { ...s, activeLiveMatch: { matchId: 'x' } as unknown as typeof s.activeLiveMatch };
    expect(previewTrade(live, outgoing.id, partner.id, target.id)).toBeNull();
  });

  it('flags sole-IGL outgoing: stew leaves IGL vacant, Rossy covers it', () => {
    const { s, outgoing, edg, stew } = setup();
    const toStew = previewTrade(s, outgoing.id, edg.id, stew.id)!;
    // WsLeo is the only IGL in home roster; stew is not IGL.
    expect(s.teams[s.userTeamId!]!.roster.filter(p => p.isIgl).map(p => p.handle)).toEqual(['WsLeo']);
    expect(toStew.home.nextIgl.iglPlayer).toBeNull();
    const c = tradeCandidates(s, outgoing.id);
    const rossy = c.find(o => o.target.handle === 'Rossy')!;
    expect(rossy.home.nextIgl.iglPlayer?.handle).toBe('Rossy');
    expect(rossy.home.lostRole).toBeNull();
  });

  it('candidate enumeration and stale checks are side-effect free; stale after lineup change', () => {
    const { s, team, edg, stew } = setup();
    const outgoing = team.roster.find(p => p.id === 'xlg-d4v41')!;
    const before = JSON.stringify({ teams: s.teams, balance: s.clubFinance.balance, clubhouse: s.clubhouse });
    const o = previewTrade(s, outgoing.id, edg.id, stew.id)!;
    expect(isCurrentTrade(s, o)).toBe(true);
    tradeCandidates(s, outgoing.id);
    expect(JSON.stringify({ teams: s.teams, balance: s.clubFinance.balance, clubhouse: s.clubhouse })).toBe(before);
    // Simulate an intervening roster change: partner team object replaced, quote must expire.
    const partnerChanged = { ...s, teams: { ...s.teams, [edg.id]: { ...edg, roster: edg.roster.map(p => p.id === stew.id ? { ...p, rating: p.rating + 1 } : p) } } };
    expect(isCurrentTrade(partnerChanged as typeof s, o)).toBe(false);
  });

  it('preview works after save/reload of a temporary isolated slot', async () => {
    const { s, outgoing, edg, stew } = setup();
    const slot = s.activeSlotId!;
    const before = previewTrade(s, outgoing.id, edg.id, stew.id)!;
    await get().saveCurrentCareer();
    get().returnToLobby();
    expect(await get().loadCareerFromSlot(slot)).toBe(true);
    const reloaded = get();
    const after = previewTrade(reloaded, outgoing.id, edg.id, stew.id);
    expect(after).not.toBeNull();
    expect(after!.fee).toBe(before.fee);
    expect(after!.home.after.roster.map(p => p.handle)).toEqual(before.home.after.roster.map(p => p.handle));
    expect(after!.home.nextIgl.iglPlayer).toBeNull();
  });

  it('preview matches actual trade settlement', () => {
    const { s, team, edg, stew } = setup();
    const outgoing = team.roster.find(p => p.id === 'xlg-d4v41')!;
    const o = previewTrade(s, outgoing.id, edg.id, stew.id)!;
    const balBefore = s.clubFinance.balance;
    expect(get().tradeDynastyStarter(outgoing.id, edg.id, stew.id)).toBe(true);
    const after = get();
    expect(after.clubFinance.balance).toBe(balBefore - o.fee);
    expect(after.teams[after.userTeamId!]!.roster.map(p => p.handle)).toEqual(o.home.after.roster.map(p => p.handle));
    expect(after.clubhouse.teams[after.userTeamId!]!.chemistry).toBe(o.nextMorale.chemistry);
    expect(after.clubhouse.teams[after.userTeamId!]!.lineupMatches).toBe(o.nextMorale.lineupMatches);
  });
});
