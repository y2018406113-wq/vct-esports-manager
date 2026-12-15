import { afterEach, describe, expect, it } from 'vitest';
import { computeLegacyPlayerRating } from '../data';
import { getTeamIgl } from '../engine/IglModifiers';
import { MatchSimulator } from '../engine/SimulationLoop';
import { createdPlayers, customDraftOf, templates, type CustomDraft } from './customPlayer';
import { reportKey, seasonLeaderboard } from './matchReports';
import { playerKey } from './playerRegions';
import { loadCareerSnapshot } from './storage';
import { contractOf } from './transferEngine';
import { liveMatchScope, useCareerStore } from './useCareerStore';
import { academyPlayers } from './youthAcademy';

const get = useCareerStore.getState;
const own = () => get().teams[get().userTeamId!]!;
const list = () => createdPlayers(get());
const draft = (handle: string): CustomDraft => ({
  ...templates.rookie, handle, age: 19, role: 'Duelist', originRegion: 'CN', nationality: '中国香港',
  agentPool: ['jett'], traits: ['entry_aggro'],
});
const revised: CustomDraft = {
  ...draft('Aurora_02'), ...templates.star, age: 24, nationality: '中国', role: 'Controller',
  agentPool: ['幽影', 'Viper'], traits: ['big_game', 'clutch_master'],
};
const rng = (n: number) => () => ((n = (Math.imul(n, 1664525) + 1013904223) >>> 0) / 4294967296);
const starter = () => {
  const result = get().registerCustomPlayer({ draft: draft('Aurora_01') },
    { kind: 'starter', outgoingId: own().roster.find(p => !p.isIgl)!.id });
  if (!result.ok) throw Error(result.reason);
  return result.player;
};
async function reload() {
  const slot = get().activeSlotId!;
  get().returnToLobby();
  expect(await get().loadCareerFromSlot(slot)).toBe(true);
}
afterEach(() => get().resetStore());

describe('editing a custom career player in place', () => {
  it('allows a retained veteran to age past the creation limit without resetting age to edit the role', async () => {
    get().startNewCareer('xlg', 'veteran');
    const result = get().registerCustomPlayer({draft: {...draft('Veteran'),age:45}}, {kind: 'market'});
    if (!result.ok) throw Error(result.reason);
    useCareerStore.setState({seasonYear: get().seasonYear + 1});
    const current = customDraftOf(result.player, get().seasonYear);
    expect(current.age).toBe(46);
    expect((await get().editCustomPlayer(result.player.id, {...current,age:47})).ok).toBe(false);
    expect((await get().editCustomPlayer(result.player.id, {...current,role:'Initiator'})).ok).toBe(true);
    expect(list()[0]!.player.customProfile).toEqual(result.player.customProfile);
  });

  it('changes a free agent without admitting clones, official edits, duplicate handles or cross-save data', async () => {
    get().startNewCareer('edg', 'unedited');
    await get().saveCurrentCareer();
    const legacy = await loadCareerSnapshot('unedited');
    get().startNewCareer('hist-2024:edg');
    const result = get().registerCustomPlayer({draft: draft('Fa99')}, {kind: 'market'});
    if (!result.ok) throw Error(result.reason);
    const { id } = result.player;
    const p = starter();
    for (const change of [{handle: 'ＦＡ９９'}, {handle: own().roster[2]!.handle}, {agentPool: []},
      {leadership: 100}, {originRegion: 'EMEA'}] as Partial<CustomDraft>[]) {
      expect((await get().editCustomPlayer(p.id, {...revised, ...change})).ok).toBe(false);
    }
    expect((await get().editCustomPlayer(own().roster.find(x => !x.customProfile)!.id, revised)).ok).toBe(false);
    expect((await get().editCustomPlayer(id, {...revised, handle: 'Fa99'})).ok).toBe(true);
    await reload();
    expect(list()).toHaveLength(2);
    expect(get().freeAgents.find(x => x.id === id)).toMatchObject({
      handle: 'Fa99', agentPool: ['omen','viper'], customProfile: {birthYear: 2000}, teamId: 'free-agent',
    });
    expect(await get().loadCareerFromSlot('unedited')).toBe(true);
    expect(list()).toEqual([]);
    expect((await get().editCustomPlayer(id, revised)).ok).toBe(false);
    expect(await loadCareerSnapshot('unedited')).toEqual(legacy);
  });

  it('retains reserve assignment, including a starter replaced by an academy call-up', async () => {
    get().startNewCareer('xlg', 'bench');
    const p = starter();
    const contract = contractOf(get().transferMarket, p);
    expect(get().academyAction({kind:'scout',region:'CN'}).ok).toBe(true);
    const young = academyPlayers(get().youthAcademy, 'xlg')[0]!;
    expect(get().academyAction({kind:'promote',id:young.id,outgoing:p.id}).ok).toBe(true);
    expect((await get().editCustomPlayer(p.id, revised)).ok).toBe(true);
    await reload();
    expect(list()).toHaveLength(1);
    expect(list()[0]).toMatchObject({source: 'academy', player: {id: p.id, handle: revised.handle}});
    expect(contractOf(get().transferMarket, list()[0]!.player)).toEqual(contract);
    expect(own().roster.some(x => x.id === p.id)).toBe(false);
    expect(own().roster).toHaveLength(5);
  });

  it('persists the role, full profile and pinned captain; preserves the live snapshot, contract and ACS across trades',
    {timeout: 40_000}, async () => {
      get().startNewCareer('xlg', 'edit-live');
      const player = starter(), id = player.id;
      get().simulateCurrentRound(rng(3));
      expect(get().designateIgl(id)).toBe(true);
      const contract = contractOf(get().transferMarket, player);
      const before = customDraftOf(player, get().seasonYear);
      expect(before).toEqual(draft('Aurora_01'));
      before.agentPool.length = 0;
      expect(player.agentPool).toEqual(['jett']);
      expect((await get().editCustomPlayer(id, revised)).ok).toBe(true);
      await reload();
      const active = own().roster.find(p => p.id === id)!;
      expect(own().designatedIglId).toBe(id);
      expect(getTeamIgl(own())).toBe(active);
      expect(active).toMatchObject({teamId: 'xlg', name: revised.handle, isIgl: player.isIgl,
        rating: computeLegacyPlayerRating(revised), marketValue: player.marketValue, iglCalling: revised.leadership});
      expect(customDraftOf(active, get().seasonYear)).toEqual({...revised, agentPool: ['omen','viper']});
      expect(contractOf(get().transferMarket, active)).toEqual(contract);
      const state = get(), game = state.getNextUserMatch()!;
      const sim = new MatchSimulator({
        matchId: game.id, teamA: state.teams[game.teamAId!]!, teamB: state.teams[game.teamBId!]!,
        bestOf: game.bestOf, buyPhaseDurationSec: 0, roundEndDurationSec: 0.1, rng: rng(918),
      });
      const scope = liveMatchScope(state);
      sim.fastForwardRound();
      get().saveActiveLiveMatch(sim.exportResumeState(true)!, scope);
      const checkpoint = JSON.stringify(get().activeLiveMatch);
      expect((await get().editCustomPlayer(id, {...revised, handle: 'NewAlias'})).ok).toBe(true);
      expect(JSON.stringify(get().activeLiveMatch)).toBe(checkpoint);
      await reload();
      const resumed = MatchSimulator.restore(JSON.parse(JSON.stringify(get().activeLiveMatch!)));
      resumed.fastForwardMatch();
      const end = resumed.exportSessionState(true)!;
      get().saveActiveLiveMatch(end, scope);
      expect(get().recordManualMatchResult(game.id, end.mapScoreRecords)?.status).toBe('COMPLETED');
      const key = reportKey(state.seasonYear, game.id);
      const report = get().matchReports[key]!;
      expect(report.players.find(r => r[0] === id)![1]).toBe(revised.handle);
      expect(get().tradeDynastyStarter(id,'edg',get().teams.edg!.roster[0]!.id)).toBe(false);
      get().simulateCurrentStage();
      const partner = get().teams.edg!;
      expect(get().tradeDynastyStarter(id, partner.id, partner.roster[1]!.id)).toBe(true);
      const moved = list()[0]!.player;
      const signed = contractOf(get().transferMarket, moved);
      expect(moved.teamId).toBe('edg');
      expect((await get().editCustomPlayer(id, revised)).ok).toBe(false);
      expect((await get().editCustomPlayer(moved.id, draft('CurrentIGN'))).ok).toBe(true);
      await reload();
      expect(list()).toHaveLength(1);
      expect(list()[0]!.player).toMatchObject({id: moved.id, teamId: 'edg', handle: 'CurrentIGN'});
      expect(contractOf(get().transferMarket, list()[0]!.player)).toEqual(signed);
      expect(get().matchReports[key]).toEqual(report);
      const rows = seasonLeaderboard([get().matchReports[key]!], state.seasonYear, get().teams)
        .filter(x => x.id === playerKey(player));
      const totals = resumed.getSnapshot().seriesTotals.find(t => t.playerId === id)!;
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({handle: 'CurrentIGN', team: {id: 'edg'}});
      expect(rows[0]!.acs).toBeCloseTo(totals.acsPoints! / totals.roundsPlayed, 8);
    });
});
