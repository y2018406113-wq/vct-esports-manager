import { afterEach, describe, expect, it } from 'vitest';
import { TEAMS_BY_ID, computeLegacyPlayerRating } from '../data';
import { getTeamIglStats } from '../engine/IglModifiers';
import { MatchSimulator } from '../engine/SimulationLoop';
import { customSuitors, settleCustomMarket, templates, type CustomDraft } from './customPlayer';
import { metric, reportCombatAwards, reportKey, seasonLeaderboard } from './matchReports';
import { editOf } from './playerEditor';
import { importCount, playerKey } from './playerRegions';
import { domesticTestRoster } from './residency.fixture';
import { loadCareerSnapshot } from './storage';
import { liveMatchScope, useCareerStore } from './useCareerStore';

const career = useCareerStore.getState;
const own = () => career().teams[career().userTeamId!]!;
const draft = (changes: Partial<CustomDraft> = {}): CustomDraft => ({
  handle: 'Nebula_99', age: 19, role: 'Flex', originRegion: 'CN', nationality: '中国香港',
  agentPool: ['捷风', 'K/O', 'Omen'], traits: ['big_game', 'clutch_master'], ...templates.star, ...changes,
});
const rng = (n: number) => () => ((n = (Math.imul(n, 1664525) + 1013904223) >>> 0) / 4294967296);
const market = { kind: 'market' } as const;
const starter = (outgoingId: string) => ({ kind: 'starter', outgoingId } as const);
const starters = () => Object.values(career().teams).flatMap(t => t.roster);
const all = () => starters().concat(career().freeAgents);

afterEach(() => career().resetStore());

describe('career-local custom players', () => {
  it('registers a real, unique starter; calling is a native IGL skill, not an extra aim/OVR boost', async () => {
    career().startNewCareer('edg', 'created-edit');
    const outgoing = own().roster.find(p => p.isIgl)!;
    await career().savePlayerEdit('slot', outgoing.id, { ...editOf(outgoing), aim: 54 });
    const fields = draft({ leadership: 99 });
    const result = career().registerCustomPlayer({ draft: fields }, starter(outgoing.id));
    if (!result.ok) throw Error(result.reason);
    const p = result.player;
    expect(p).toMatchObject({
      teamId: 'edg', originRegion: 'CN', nationality: '中国香港', agentPool: ['jett', 'kayo', 'omen'],
      customProfile: { birthYear: 2007 }, isIgl: true, rating: computeLegacyPlayerRating(fields),
      iglReading: 99, iglCalling: 99, aim: templates.star.aim, gameSense: templates.star.gameSense,
    });
    expect(p.id).toMatch(/^edg:p:created-/);
    expect(getTeamIglStats(own())).toMatchObject({ reading: 99, calling: 99, iglPlayer: p });
    expect(own().roster).toHaveLength(5);
    expect(importCount(own())).toBe(1);
    fields.traits.length = 0;
    expect(p.traits).toEqual(['big_game', 'clutch_master']);
    expect(career().freeAgents.find(x => x.id === outgoing.id)).toMatchObject({ aim: 54, teamId: 'free-agent' });
    expect(career().registerCustomPlayer({ freeAgentId: outgoing.id }, starter(p.id)).ok).toBe(true);
    const restored = own().roster.find(row => playerKey(row) === playerKey(outgoing))!;
    expect(restored.aim).toBe(54);
    expect(career().playerPatches[restored.id]?.aim).toBe(54);
    expect(TEAMS_BY_ID.edg!.roster).toContainEqual(outgoing);
    expect(career().registerCustomPlayer({ freeAgentId: outgoing.id }, starter(p.id)).ok).toBe(false);
  });

  it('recalls a former captain into a different slot without leaving two active callers', () => {
    career().startNewCareer('edg', 'created-caller');
    const captain = own().roster.find(p => p.isIgl)!;
    const other = own().roster.find(p => !p.isIgl)!;
    const joined = career().registerCustomPlayer({ draft: draft() }, starter(captain.id));
    if (!joined.ok) throw Error(joined.reason);
    expect(career().registerCustomPlayer({ freeAgentId: captain.id }, starter(other.id)).ok).toBe(true);
    expect(own().roster.filter(p => p.isIgl)).toEqual([joined.player]);
  });

  it('validates at settlement and rejects duplicates, malformed fields, live prep and a third import atomically', () => {
    career().startNewCareer('edg', 'created-blocks');
    useCareerStore.setState({ teams: { ...career().teams, edg: domesticTestRoster(own()) } });
    const register = career().registerCustomPlayer;
    for (const handle of ['Onyx', 'Aria22']) {
      const outgoing = own().roster.find(p => !p.customProfile)!;
      expect(register({ draft: draft({ handle, originRegion: 'Pacific', nationality: 'KR' }) }, starter(outgoing.id)).ok).toBe(true);
    }
    expect(importCount(own())).toBe(2);
    const before = career();
    const outgoing = own().roster.find(p => !p.customProfile)!;
    expect(register({ draft: draft({ originRegion: 'EMEA', nationality: 'GB' }) }, starter(outgoing.id))).toMatchObject({
      ok: false, reason: expect.stringContaining('最多 2 名'),
    });
    for (const invalid of [
      draft({ handle: 'Ｏｎｙｘ' }), draft({ handle: outgoing.handle }), draft({ handle: ' OnYX ' }), draft({ handle: 'x:p:bad' }),
      draft({ handle: '' }), draft({ nationality: '' }), draft({ age: 15 }), draft({ age: 30.5 }),
      draft({ aim: 100 }), draft({ leadership: NaN }), draft({ traits: [] }),
      draft({ traits: ['entry_aggro', 'entry_aggro'] }), draft({ agentPool: ['jett', '捷风'] }),
      draft({ agentPool: ['missing'] }), draft({ originRegion: 'bad' as 'CN' }),
    ]) expect(register({ draft: invalid }, market).ok).toBe(false);
    expect(register({ draft: draft() }, starter('unknown')).ok).toBe(false);
    expect(career()).toBe(before);
    const first = own().roster.find(p => p.customProfile)!;
    expect(register({ draft: draft({ originRegion: 'EMEA', nationality: 'GB' }) }, starter(first.id)).ok).toBe(true);
    expect(importCount(own())).toBe(2);
    useCareerStore.setState({ preparation: {
      scope: liveMatchScope(career()), matchId: 'pending', activeMap: 0, signature: '', actions: [], undoSteps: [], drafts: {}, openings: {},
    } });
    expect(register({ draft: draft({ handle: 'Other' }) }, market).ok).toBe(false);
  });

  it('runs a league-wide contest after the coach match and keeps prior reports and low offers intact', async () => {
    const slot = 'created-auction';
    career().startNewCareer('xlg', slot);
    career().simulateCurrentRound(rng(3));
    const fixture = career().getNextUserMatch()!;
    const join = career().registerCustomPlayer({ draft: draft({ originRegion: 'Americas', nationality: 'CA' }) }, market);
    if (!join.ok) throw Error(join.reason);
    const bids = customSuitors(career(), join.player);
    expect(new Set(bids.map(b => b.team.region)).size).toBe(4);
    expect(bids.every(b => b.team.id !== own().id)).toBe(true);
    const low = draft({ handle: 'Raw', aim: 50, gameSense: 50, utility: 50, clutch: 50, composure: 50 });
    expect(career().registerCustomPlayer({ draft: low }, market).ok).toBe(true);
    await career().saveCurrentCareer();
    career().returnToLobby();
    expect(await career().loadCareerFromSlot(slot)).toBe(true);
    expect(career().freeAgents).toContainEqual(join.player);
    const count = all().length;
    expect(career().simulateMatch(fixture.id, rng(2))).not.toBeNull();
    expect(career().matchReports[reportKey(2026, fixture.id)]!.players.some(p => p[1] === join.player.handle)).toBe(false);
    expect(career().freeAgents.some(p=>playerKey(p)===playerKey(join.player))).toBe(true);
    career().simulateCurrentStage(rng(4));
    expect(career().closeTransferWindow().ok).toBe(true);
    const signed = starters().filter(p => playerKey(p) === playerKey(join.player));
    expect(signed).toHaveLength(1);
    expect(bids.map(b=>b.team.id)).toContain(signed[0]!.teamId);
    expect(importCount(career().teams[signed[0]!.teamId]!)).toBeLessThanOrEqual(2);
    expect(all().length).toBe(count);
    expect(career().freeAgents.some(p => p.handle === low.handle)).toBe(true);
    expect(career().freeAgents.some(p => p.handle === join.player.handle)).toBe(false);
    expect(career().registerCustomPlayer({freeAgentId: join.player.id}, starter(own().roster[0]!.id)).ok).toBe(false);
    await career().saveCurrentCareer();
    await career().loadCareerFromSlot(slot);
    expect(starters()).toContainEqual(signed[0]!);
  });

  it('will not overbook a club or trade away a domestic player to exceed the import limit', () => {
    career().startNewCareer('xlg', 'created-contested');
    for (const handle of ['Scout_01', 'Scout_02']) {
      const request = draft({ handle, originRegion: 'EMEA', nationality: 'GB' });
      expect(career().registerCustomPlayer({ draft: request }, market).ok).toBe(true);
    }
    const team = structuredClone(career().teams.edg!);
    team.roster.forEach((p, i) => {
      p.nationality = i < 2 ? 'KR' : 'CN';
      p.rating = i < 2 ? 99 : 60;
    });
    const state = { ...career(), teams: { xlg: own(), edg: team } };
    expect(settleCustomMarket(state)).toEqual({});
    const vacancy = team.roster[0]!;
    vacancy.rating = 64;
    const settled = settleCustomMarket(state);
    const buyer = settled.teams!.edg!;
    expect(importCount(buyer)).toBe(2);
    expect(buyer.roster.filter(p => p.customProfile)).toHaveLength(1);
    expect(settled.freeAgents!.filter(p => p.customProfile)).toHaveLength(1);
    expect(settled.freeAgents!.some(p => p.id === vacancy.id)).toBe(true);
    expect(state.teams.edg.roster.some(p => p.customProfile)).toBe(false);
  });

  it('isolates old and historical slots, including released starters and pending entrants at rollover', async () => {
    career().startNewCareer('edg', 'created-legacy');
    await career().saveCurrentCareer();
    const legacy = await loadCareerSnapshot('created-legacy');
    career().startNewCareer('hist-2024:edg');
    const slot = career().activeSlotId!;
    const outgoing = own().roster[0]!;
    const active = career().registerCustomPlayer({ draft: draft() }, starter(outgoing.id));
    if (!active.ok) throw Error(active.reason);
    for (let i = 0; i < 12 && career().phase !== 'COMPLETED'; ++i) career().simulateCurrentStage(rng(i));
    const listing = career().registerCustomPlayer({ draft: draft({handle:'Wing'}) }, market);
    if (!listing.ok) throw Error(listing.reason);
    await career().saveCurrentCareer();
    career().returnToLobby();
    expect(await career().loadCareerFromSlot(slot)).toBe(true);
    expect(career().freeAgents).toContainEqual(listing.player);
    expect(career().freeAgents.some(p => p.id === outgoing.id)).toBe(true);
    expect(career().openDynastyOffseason()).toBe(true);
    const kept = own().roster.find(p => playerKey(p) === playerKey(active.player))!;
    expect(kept.id.startsWith('hist-2025:edg:p:created-')).toBe(true);
    expect(career().seasonYear - kept.customProfile!.birthYear).toBe(20);
    expect(career().freeAgents).toContainEqual(listing.player);
    expect(all().filter(p => playerKey(p) === playerKey(outgoing))).toHaveLength(1);
    expect(await career().loadCareerFromSlot('created-legacy')).toBe(true);
    expect(all().some(p => p.customProfile)).toBe(false);
    expect(await loadCareerSnapshot('created-legacy')).toEqual(legacy);
  });

  it('plays, resumes, finalizes real ACS and follows stable identity into the board after a trade', {timeout: 40_000}, async () => {
    const slot = 'created-live';
    career().startNewCareer('xlg', slot);
    const start = career().registerCustomPlayer({draft: draft()}, starter(own().roster[0]!.id));
    if (!start.ok) throw Error(start.reason);
    career().simulateCurrentRound(rng(3));
    const p = start.player, state = career(), game = state.getNextUserMatch()!;
    const sim = new MatchSimulator({
      matchId: game.id, teamA: state.teams[game.teamAId!]!, teamB: state.teams[game.teamBId!]!,
      bestOf: game.bestOf, buyPhaseDurationSec: 0, roundEndDurationSec: 0.1, rng: rng(918),
    });
    const scope = liveMatchScope(state);
    sim.fastForwardRound();
    const mid = sim.exportResumeState(true)!;
    career().saveActiveLiveMatch(mid, scope);
    expect(career().registerCustomPlayer({ draft: draft({ handle: 'Other' }) }, market).ok).toBe(false);
    await career().saveCurrentCareer();
    career().returnToLobby();
    expect(await career().loadCareerFromSlot(slot)).toBe(true);
    expect(own().roster).toContainEqual(p);
    const resumed = MatchSimulator.restore(JSON.parse(JSON.stringify(career().activeLiveMatch!)));
    resumed.fastForwardMatch();
    const end = resumed.exportSessionState(true)!;
    career().saveActiveLiveMatch(end, scope);
    expect(career().recordManualMatchResult(game.id, end.mapScoreRecords)?.status).toBe('COMPLETED');
    const report = career().matchReports[reportKey(state.seasonYear, game.id)]!;
    const row = report.players.find(r => r[0] === p.id)!;
    expect(row[1]).toBe(p.handle);
    expect(report.maps.every(m => m[3] === 'live')).toBe(true);
    const totals = resumed.getSnapshot().seriesTotals.find(t => t.playerId === p.id)!;
    expect(metric(row, 'acsPoints')).toBe(totals.acsPoints);
    expect(career().tradeDynastyStarter(p.id,'edg',career().teams.edg!.roster[0]!.id)).toBe(false);
    career().simulateCurrentStage(rng(13));
    const partner = career().teams.edg!;
    expect(career().tradeDynastyStarter(p.id, partner.id, partner.roster[1]!.id)).toBe(true);
    await career().saveCurrentCareer();
    expect(await career().loadCareerFromSlot(slot)).toBe(true);
    const original = career().matchReports[reportKey(state.seasonYear, game.id)]!;
    expect(original.players).toContainEqual(row);
    const board = seasonLeaderboard([original], state.seasonYear, career().teams);
    const record = board.find(x => x.id === playerKey(p))!;
    expect(record.team.id).toBe(partner.id);
    expect(record.acs).toBeCloseTo(totals.acsPoints! / totals.roundsPlayed, 8);
    expect(record.mvp).toBe(Number(reportCombatAwards(original)?.mvpPlayerId === p.id));
  });
});
