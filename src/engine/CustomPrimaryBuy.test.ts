import { describe, expect, it } from 'vitest';
import { TEAMS_BY_ID } from '../data';
import type { CoachBuyOrder, MapId, Player } from '../types';
import { executeTeamBuyPhase } from './EconomyManager';
import { MatchSimulator } from './SimulationLoop';

const team = TEAMS_BY_ID.edg!;
const original = team.roster[0]!;
const legacyCustom: Player = {...original, aim:90, gameSense:92, traits:[], customProfile:{birthYear:2007}};
const sim = new MatchSimulator({ matchId:'custom-buy',teamA:team,teamB:TEAMS_BY_ID.xlg!,mapOrder:['haven'],bestOf:3 });
const live = sim.getSnapshot().players[0]!;
function loadout(agentId:string, credits:number, profile:Player, order:CoachBuyOrder='FULL_BUY',
  opts:{attacking?:boolean;mapId?:MapId;roll?:number;round?:number}={}) {
  const p = {...live,agentId,credits,alive:false,weaponId:'classic',armor:0,ultPoints:0};
  return executeTeamBuyPhase({side:'A',players:[p],rosterById:{[p.playerId]:profile},roundNumber:opts.round??5,
    ownScore:2,oppScore:2,wonPreviousRound:false,lossStreak:1,rng:()=>opts.roll??.80,
    mapId:opts.mapId,attacking:opts.attacking,overrideOrder:order}).players[0]!;
}

describe('custom starters purchase real full-buy loadouts', () => {
  it('migrated customs and roster pros use the same policy, with no new preference fields', () => {
    const regular = {...legacyCustom,customProfile:undefined};
    expect(loadout('sova',4650,regular)).toMatchObject({weaponId:'vandal'});
    expect(loadout('sova',4650,legacyCustom)).toMatchObject({weaponId:'vandal',armor:50,buyDetail:{weaponSpent:2900}});
    expect(loadout('sova',4650,legacyCustom,'FORCE_BUY').weaponId).toBe('vandal');
    expect(loadout('omen',4650,legacyCustom,'FULL_BUY',{mapId:'bind',roll:.60})).toMatchObject({weaponId:'phantom',armor:50});
  });
  it('a sniper specialist buys Operator when the budget permits and falls back to a primary rifle otherwise', () => {
    const sniper: Player = {...legacyCustom,aim:95,traits:['operator_ace']};
    expect(loadout('cypher',6000,sniper,'FULL_BUY',{attacking:false,roll:.35})).toMatchObject({weaponId:'operator',armor:50});
    expect(loadout('cypher',6000,sniper,'FULL_BUY',{attacking:true,roll:.35}).weaponId).not.toBe('operator');
    expect(loadout('jett',4400,sniper).weaponId).toBe('vandal');
    expect(loadout('jett',2850,sniper,'FORCE_BUY',{roll:.50}).weaponId).toBe('outlaw');
  });
  it('only defense uses rare Warden and wallbang Odin, and never from the entry role', () => {
    const long = {attacking:false,mapId:'abyss',roll:.003} as const;
    expect(loadout('sova',4650,legacyCustom,'FULL_BUY',long).weaponId).toBe('warden');
    expect(loadout('sova',4650,legacyCustom,'FULL_BUY',{...long,attacking:true}).weaponId).toBe('phantom');
    expect(loadout('raze',5050,legacyCustom,'FULL_BUY',long).weaponId).not.toBe('warden');
    expect(loadout('sova',4650,legacyCustom,'FULL_BUY',{...long,mapId:'ascent'}).weaponId).toBe('odin');
    expect(loadout('sova',4650,legacyCustom,'FULL_BUY',{...long,mapId:'ascent',attacking:true}).weaponId).not.toBe('odin');
  });
  it.each([['odin','FULL_BUY','ascent',4650],['marshal','FORCE_BUY','abyss',1800]] as const)
    ('does not charge a second time for a retained %s with the same auto-buy roll',(weaponId,overrideOrder,mapId,credits) => {
      const p = {...live,agentId:'sova',credits,alive:true,weaponId,armor:0,ultPoints:0};
      const profile:Player = weaponId === 'marshal' ? {...legacyCustom,traits:['operator_ace']} : legacyCustom;
      const after = executeTeamBuyPhase({side:'A',players:[p],rosterById:{[p.playerId]:profile},roundNumber:5,
        ownScore:2,oppScore:2,wonPreviousRound:true,lossStreak:0,rng:()=>.002,mapId,attacking:false,overrideOrder}).players[0]!;
      expect(after).toMatchObject({weaponId,buyDetail:{weaponSpent:0}});
    });
  it.each([['ghost',.1],['classic',.63],['sheriff',.87],['bandit',.93],['frenzy',.98]] as const)
    ('opens with correctly budgeted %s from seeded pistol choices',(weapon,roll) => {
      const p=loadout('sova',800,legacyCustom,'AUTO',{roll,round:1});
      expect(p.weaponId).toBe(weapon);
      expect(p.credits).toBeGreaterThanOrEqual(0);
      expect(p.buyDetail!.creditsSpent).toBeLessThanOrEqual(800);
    });
});
