import { describe, expect, it } from 'vitest';
import { MAPS_BY_ID, PLAYERS_2026, resolvePlayerTraits, TEAMS_BY_ID } from '../data';
import { getTeamIglStats, getIglModifiersSummary } from './IglModifiers';
import { executeTeamBuyPhase, KILL_CREDIT_REWARD } from './EconomyManager';
import { MatchSimulator } from './SimulationLoop';
import { TacticalAI } from './TacticalAI';
import type { Player } from '../types';
import { quickMapRating } from '../store/tournamentEngine';
import { extendedQuickFit } from '../data/extendedAgents';
import { draftAgentsForMap } from './BPEngine';

const player = (id: string) => PLAYERS_2026.find(p => p.id === id)!;
const lev = TEAMS_BY_ID.lev!;
const xlg = TEAMS_BY_ID.xlg!;

describe('same engine hooks with V2.3 inputs', () => {
  it('generates traits from the V2.3 five dimensions; signature overrides stay explicit', () => {
    const starter = player('mmm-tr0ma');
    expect(starter.aim).toBe(87); // formerly 82
    expect(starter.traits[0]).toBe('entry_aggro');
    expect(resolvePlayerTraits({ ...starter, aim: 86 })[0]).not.toBe('entry_aggro');
    expect(starter.traits).toEqual(resolvePlayerTraits(starter));
    expect(player('xlg-zmjjkk').traits).toEqual(['operator_ace', 'big_game']);
    expect(player('edg-stew')).toMatchObject({ aim: 84, traits: ['operator_ace', 'slow_starter'] });
  });

  it('changes the high-aim duelist purchase only when aim crosses the existing threshold; not via display OVR', () => {
    const p = player('lev-neon');
    const sim = new MatchSimulator({ matchId: 'v23-economy', teamA: lev, teamB: xlg, bestOf: 3 });
    expect(sim.getSnapshot().teamA.roster.find(member => member.id === p.id)).toMatchObject({ aim: 91, rating: 96 });
    const live = sim.getSnapshot().players.find(member => member.playerId === p.id)!;
    const buy = (profile: Player, roundNumber = 3, agentId = 'raze') => executeTeamBuyPhase({
      players: [{ ...live, agentId, credits: 6000, weaponId: 'classic', sidearmId: 'classic', armor: 0 }],
      rosterById: { [p.id]: { ...profile, traits: [] } }, side: 'A', roundNumber,
      ownScore: 1, oppScore: 1, lossStreak: 0, wonPreviousRound: true,
      overrideOrder: roundNumber === 1 ? 'AUTO' : 'FULL_BUY', attacking:false, rng: () => 0.5,
    }).players[0]!;
    expect(buy(p).weaponId).toBe('operator');
    expect(buy({ ...p, aim: 89 }).weaponId).toBe('vandal'); // same 96 OVR
    expect(buy({ ...p, rating: 72 }).weaponId).toBe('operator'); // same aim
    expect(buy(p, 1, 'chamber')).toMatchObject({ sidearmId: 'classic', armor: 25, utilityCharges: { Q: 4 } });
    expect(KILL_CREDIT_REWARD).toBe(200);
  });

  it('uses aim for entry, keeps explicit leadership independent, and uses verified OVR in quick play', () => {
    const p = player('lev-neon');
    const sim = new MatchSimulator({ matchId: 'v23-entry', teamA: lev, teamB: xlg, bestOf: 3 });
    const one = { ...sim.getSnapshot().players.find(member => member.playerId === p.id)!, agentId: 'raze' };
    const two = { ...one, playerId: 'comparison-duelist' };
    const choose = (aim: number) => new TacticalAI().initRound({
      map: MAPS_BY_ID.haven, players: [{ ...one }, { ...two }], attackingSide: one.teamSide, roundNumber: 1,
      rosterById: {
        [p.id]: { ...p, aim, traits: [] },
        [two.playerId]: { ...p, id: two.playerId, aim: 90, rating: 72, traits: [] },
      },
      rng: () => 0.5,
    }).attackerRoles;
    expect(choose(91).get(p.id)).toBe('ENTRY');
    expect(choose(89).get(two.playerId)).toBe('ENTRY');

    const igl = getTeamIglStats(xlg);
    expect(igl).toMatchObject({ reading: 86, calling: 85, iglPlayer: { id: 'xlg-wsleo', gameSense: 84 } });
    const withoutOverride = { ...igl.iglPlayer!, iglReading: undefined, iglCalling: undefined };
    expect(getTeamIglStats({ ...xlg, roster: [withoutOverride] })).toMatchObject({ reading: 84, calling: 84 });
    expect(getIglModifiersSummary(igl).refragBonus).toBeCloseTo(0.015);
    const simFastRating = quickMapRating(lev, 'haven');
    // LEV now fields spike on Hush. That published agent has map utility in addition to OVR.
    const spike = player('lev-spikezin');
    expect(draftAgentsForMap(lev, 'haven')[spike.id]).toBe('hush');
    const base = Number((lev.roster.reduce((sum, q) => sum + q.rating, 0) / 5).toFixed(1));
    expect(base).toBe(88.2);
    expect(simFastRating).toBe(base + spike.rating * extendedQuickFit('hush', 'haven', spike.utility) / 5);
    expect(quickMapRating({ ...lev, roster: lev.roster.map(q => q.id === p.id ? { ...q, rating: q.rating - 5 } : q) }, 'haven'))
      .toBeCloseTo(simFastRating - 1);
  });
});
