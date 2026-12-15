import { describe, expect, it } from 'vitest';
import { ACTIVE_MAP_IDS, AGENTS_BY_ID, TEAMS_BY_ID } from '../data';
import { historicalEdition } from '../data/eras/historicalSeasons';
import { draftAgentsForMap } from './BPEngine';
import { MatchSimulator, selectTeamAgents } from './SimulationLoop';
import type { Team } from '../types';

const xlg = TEAMS_BY_ID.xlg!;
const edg = TEAMS_BY_ID.edg!;
const needed = ['Duelist', 'Controller', 'Initiator', 'Sentinel'];
const legacyKey = (id: string) => id.split(':p:').at(-1);
function rekey(team: Team, nextId: string): Team {
  return { ...team, id: nextId, roster: team.roster.map(p => ({
    ...p, teamId: nextId, id: nextId + ':p:' + legacyKey(p.id),
  })) };
}

describe('automatic agent role coverage is independent of storage registration IDs', () => {
  it('gives real two-duelist XLG a practiced controller in renamed/serialized drafts without editing Zeus', () => {
    const transferArchive = JSON.parse(JSON.stringify(rekey(xlg, 'career-alliance'))) as Team;
    for (const map of ACTIVE_MAP_IDS) {
      const base = draftAgentsForMap(xlg, map);
      const clone = draftAgentsForMap(transferArchive, map);
      expect(transferArchive.roster.map(p => clone[p.id])).toEqual(xlg.roster.map(p => base[p.id]));
      const cover = transferArchive.roster.find(p => AGENTS_BY_ID[clone[p.id]!]?.role === 'Controller')!;
      expect(cover.handle).toBe('d4v41');
      expect(cover.agentPool).toContain(clone[cover.id]);
      const autoLive = selectTeamAgents(transferArchive);
      expect(autoLive[cover.id]).toBe('viper');
      const sim = new MatchSimulator({ matchId: 'career-role-coverage-' + map, teamA: transferArchive,
        teamB: edg, bestOf: 3, mapOrder: [map] });
      const selectedForMap = selectTeamAgents(transferArchive, map);
      expect(cover.agentPool).toContain(selectedForMap[cover.id]);
      expect(AGENTS_BY_ID[selectedForMap[cover.id]!]!.role).toBe('Controller');
      expect(sim.getSnapshot().players.find(p => p.playerId === cover.id)?.agentId).toBe(selectedForMap[cover.id]);
      const zeus = transferArchive.roster.find(p => p.handle === 'Zeus')!;
      expect(zeus.role).toBe('Duelist');
      expect(AGENTS_BY_ID[clone[zeus.id]!]?.role).toBe('Duelist');
    }
  });

  it('checks all nine calibrated players’ clubs, for every active map, after save/load and club/ID rewrites', () => {
    const handles = ['Zeus', 'Sharks', 'TenZ', 'CLZ', 'KEN', 'Aace', 'oroni', 'Smoke', 'Ray'];
    const clubs = Object.values(TEAMS_BY_ID)
      .filter(team => team.roster.some(p => handles.includes(p.handle)));
    expect(new Set(clubs.flatMap(t => t.roster.map(p => p.handle)).filter(h => handles.includes(h))).size)
      .toBe(handles.length);
    for (const club of clubs) {
      const archived = JSON.parse(JSON.stringify(rekey(club, 'slot:' + club.id))) as Team;
      const saved = JSON.stringify(archived);
      for (const map of ACTIVE_MAP_IDS) {
        const canonical = draftAgentsForMap(club, map);
        const afterLoad = draftAgentsForMap(archived, map);
        const agents = archived.roster.map(p => afterLoad[p.id]!);
        const roles = new Set(agents.map(a => AGENTS_BY_ID[a]?.role));
        expect(agents, club.id + ': ' + map).toEqual(club.roster.map(p => canonical[p.id]));
        expect(new Set(agents).size, club.id + ': no duplicate agents').toBe(5);
        expect([...roles], club.id + ': ' + map).toEqual(expect.arrayContaining(needed));
        expect(archived.roster.some(p => p.agentPool.includes(afterLoad[p.id]!) &&
          AGENTS_BY_ID[afterLoad[p.id]!]!.role === 'Controller')).toBe(true);
      }
      expect(JSON.stringify(archived)).toBe(saved);
    }
  });

  it('honors the available choices in a historical lineup without pulling in a current captain or agent', () => {
    const old = historicalEdition(2024).playableTeams.find(t => t.id === 'hist-2024:edg')!;
    const lineup = rekey(old, 'hist-2024:played-away');
    const draft = draftAgentsForMap(lineup, 'bind');
    expect(lineup.roster.map(p => draft[p.id])).toEqual(old.roster.map(p => draftAgentsForMap(old, 'bind')[p.id]));
    expect(lineup.roster.find(p => p.handle === 'ZmjjKK')?.rating).toBe(94);
  });

  it('keeps explicit manual selections authoritative in live setup and does not pretend untrained players are smokers', () => {
    const transferred = rekey(xlg, 'saved-club');
    const hero = transferred.roster.find(p => p.handle === 'Zeus')!;
    const d4v41 = transferred.roster.find(p => p.handle === 'd4v41')!;
    const manuallySelected = {
      ...draftAgentsForMap(transferred, 'bind'), [hero.id]: 'yoru', [d4v41.id]: 'chamber',
    };
    const sim = new MatchSimulator({
      matchId: 'explicit-bp-preserved', teamA: transferred, teamB: edg, bestOf: 3,
      mapDrafts: [{ mapId: 'bind', teamAAgents: manuallySelected, startingAttackSide: 'A' }],
    });
    expect(sim.getSnapshot().players.find(p => p.playerId === hero.id)?.agentId).toBe('yoru');
    expect(sim.getSnapshot().players.find(p => p.playerId === d4v41.id)?.agentId).toBe('chamber');
    const noTrainedController = { ...transferred, roster: transferred.roster.map(p => ({
      ...p, agentPool: p.agentPool.filter(a => AGENTS_BY_ID[a]?.role !== 'Controller'),
    })) };
    expect(Object.values(draftAgentsForMap(noTrainedController, 'bind'))
      .every(a => AGENTS_BY_ID[a]?.role !== 'Controller')).toBe(true);
  });
});
