import { describe, expect, it } from 'vitest';
import { useCareerStore } from '../../store';
import { isCurrentTrade, previewTrade, tradeCandidates } from './transferPreview';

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
    expect(isCurrentTrade(s, o)).toBe(true);
  });

  it('offers an IGL-preserving candidate and only same-region budget offers', () => {
    const { s, outgoing } = setup();
    const c = tradeCandidates(s, outgoing.id);
    expect(c.length).toBeGreaterThan(0);
    expect(c.every(o => o.remaining >= 0 && o.away.team.region === s.teams[s.userTeamId!]!.region && o.away.team.id !== s.userTeamId)).toBe(true);
    const preserving = c.find(o => o.home.nextIgl.iglPlayer && o.target.id !== 'edg-stew');
    console.log('PRESERVE', preserving && { handle: preserving.target.handle, fee: preserving.fee, igl: preserving.home.nextIgl.iglPlayer?.handle, chem: preserving.nextMorale.chemistry, roster: preserving.home.after.roster.map(p => p.handle) });
    expect(preserving).toBeTruthy();
  });

  it('rejects same team, cross-region, over-budget confirmation and stale quotes', () => {
    const { s, outgoing, edg, stew } = setup();
    expect(previewTrade(s, outgoing.id, s.userTeamId!, outgoing.id)).toBeNull();
    const otherRegion = Object.values(s.teams).find(t => t.region !== s.teams[s.userTeamId!]!.region && t.roster.length)!;
    expect(previewTrade(s, outgoing.id, otherRegion.id, otherRegion.roster[0]!.id)).toBeNull();
    const o = previewTrade(s, outgoing.id, edg.id, stew.id)!;
    const broke = { ...s, clubFinance: { ...s.clubFinance, balance: o.fee - 1 } };
    expect(previewTrade(broke as typeof s, outgoing.id, edg.id, stew.id)!.remaining).toBeLessThan(0);
    expect(isCurrentTrade(broke as typeof s, o)).toBe(false);
    expect(tradeCandidates(broke as typeof s, outgoing.id)).not.toContain(o);
    const live = { ...s, activeLiveMatch: { matchId: 'x' } as unknown as typeof s.activeLiveMatch };
    expect(previewTrade(live as typeof s, outgoing.id, edg.id, stew.id)).toBeNull();
  });

  it('preview matches actual trade settlement', () => {
    const { s, outgoing, edg, stew } = setup();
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
