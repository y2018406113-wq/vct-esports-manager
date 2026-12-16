import { describe, expect, it } from 'vitest';
import { TEAMS_BY_ID } from '../data';
import type { LivePlayerState, Player } from '../types';
import { createSeededRng } from './SeededRng';
import { executeTeamBuyPhase, getWeaponCost, KILL_CREDIT_REWARD, type ExecuteBuyPhaseParams } from './EconomyManager';
import { MatchSimulator } from './SimulationLoop';

const roster = TEAMS_BY_ID.xlg!.roster;
const player = (p:Player,i:number,credits:number,extra:Partial<LivePlayerState>={}):LivePlayerState => ({
  playerId:p.id,handle:p.handle,teamSide:'A',agentId:i<2?'jett':'sova',credits,weaponId:'classic',
  hasSpike:false,alive:true,hp:100,armor:0,ultPoints:0,maxUltPoints:8,kills:0,deaths:0,assists:0,
  position:{x:400,y:800},facingRad:0,microCommand:'AUTO',...extra,
});
const economy = (credits=2300,roundNumber=2,opts:Partial<ExecuteBuyPhaseParams>={}):ExecuteBuyPhaseParams => ({
  players:roster.map((p,i)=>player(p,i,credits)),
  rosterById:Object.fromEntries(roster.map((p,i)=>[p.id,{...p,aim:i===0?96:i===1?94:78,
    traits:i<2?['operator_ace']:[]} as Player])),
  side:'A',roundNumber,wonPreviousRound:true,ownScore:1,oppScore:0,lossStreak:0,mapId:'haven',
  publicOpponentOpening:{averageCredits:2100,wonPistolAndConversion:false,roll:.10},rng:()=>.40,
  ...opts,
});

function conserved(players:LivePlayerState[]) {
  expect(KILL_CREDIT_REWARD).toBe(200);
  for(const p of players) {
    const b=p.buyDetail!;
    expect(b.creditsRemaining).toBe(p.credits);
    expect(b.creditsSpent).toBe(b.weaponSpent+b.armorSpent+b.utilitySpent);
    expect(b.startingCredits).toBe(b.creditsSpent+b.creditsRemaining);
    expect(b.creditsRemaining).toBeGreaterThanOrEqual(0);
  }
}

describe('professional counter-buys from public opening information only',()=>{
  it.each([2,14])('assigns a single affordable Marshal after the current half’s pistol win in round %i',(round)=>{
    const params=economy(2300,round);
    const result=executeTeamBuyPhase(params), choice=result.players.filter(p=>p.weaponId==='marshal');
    expect(choice).toHaveLength(1);
    expect(choice[0]?.buyDetail).toMatchObject({counterBuy:'pistol',weaponSpent:getWeaponCost('marshal')});
    expect(choice[0]!.armor).toBeGreaterThanOrEqual(25);
    expect(result.economy.counterBuy).toEqual({window:'pistol',weaponId:'marshal',purchased:choice[0]!.playerId});
    expect(executeTeamBuyPhase({...params,wonPreviousRound:false}).economy.counterBuy).toBeUndefined();
    conserved(result.players);
  });

  it('leaves the opportunity observable when the draw misses, and does not add a second saved Marshal',()=>{
    const params=economy();
    const missed=executeTeamBuyPhase({...params,publicOpponentOpening:{...params.publicOpponentOpening!,roll:.99}});
    expect(missed.economy.counterBuy).toMatchObject({window:'pistol',weaponId:'marshal'});
    expect(missed.economy.counterBuy?.purchased).toBeUndefined();
    expect(missed.players.some(p=>p.weaponId==='marshal')).toBe(false);
    const stock=params.players.map((p,i)=>i===1?{...p,weaponId:'marshal',credits:0}:p);
    const carried=executeTeamBuyPhase({...params,players:stock});
    expect(carried.players.filter(p=>p.weaponId==='marshal').map(p=>p.playerId)).toEqual([stock[1]!.playerId]);
    expect(carried.economy.counterBuy).toBeUndefined();
    expect(carried.players[1]?.buyDetail?.weaponSpent).toBe(0);
    const broke=executeTeamBuyPhase(economy(1000));
    expect(broke.economy.counterBuy).toBeUndefined();
    expect(broke.players.some(p=>p.weaponId==='marshal')).toBe(false);
    conserved(missed.players);
    conserved(carried.players);
  });

  it('offers an Outlaw only in a public light-armor/bonus window and respects Operator, manual and reserve priorities',()=>{
    const base=economy(4500,5,{ownScore:2,oppScore:2});
    const publicBuy = {averageCredits:3000,wonPistolAndConversion:false,roll:.10};
    const pick=executeTeamBuyPhase({...base,publicOpponentOpening:publicBuy});
    expect(pick.economy.counterBuy).toMatchObject({window:'light-armor',weaponId:'outlaw',purchased:expect.any(String)});
    expect(pick.players.filter(p=>p.weaponId==='outlaw')).toHaveLength(1);
    const bonus=executeTeamBuyPhase({...base,roundNumber:3,wonPreviousRound:false,
      publicOpponentOpening:{...publicBuy,averageCredits:3850,wonPistolAndConversion:true}});
    expect(bonus.economy.counterBuy).toMatchObject({window:'bonus',weaponId:'outlaw',purchased:expect.any(String)});
    const cases=[
      executeTeamBuyPhase({...base,publicOpponentOpening:{...publicBuy,averageCredits:5700}}),
      executeTeamBuyPhase({...base,publicOpponentOpening:publicBuy,overrideOrder:'FULL_BUY'}),
      executeTeamBuyPhase({...base,publicOpponentOpening:publicBuy,ownScore:12}),
      executeTeamBuyPhase(economy(3100,9,{wonPreviousRound:false,lossStreak:2,publicOpponentOpening:publicBuy})),
      executeTeamBuyPhase({...base,publicOpponentOpening:publicBuy,players:base.players.map((p,i)=>i? p : {...p,weaponId:'operator'})}),
    ];
    for(const r of cases) {
      expect(r.economy.counterBuy).toBeUndefined();
      expect(r.players.some(p=>p.buyDetail?.counterBuy)).toBe(false);
      conserved(r.players);
    }
    expect(cases.at(-1)?.players.filter(p=>p.weaponId==='operator')).toHaveLength(1);
    conserved(pick.players);
    conserved(bonus.players);
  });

  it('uses separate seed draws with measured opportunities, not an unconditional sniper quota',()=>{
    const counts = Object.fromEntries(['marshal','outlaw'].map(id=>[id,{eligible:0,bought:0}]));
    for(let seed=0;seed<320;seed++){
      const r=createSeededRng('counter-audit:'+seed);
      for(const [id,params] of [['marshal', economy()], ['outlaw',economy(4500,5)]] as const){
        const buy=executeTeamBuyPhase({...params,publicOpponentOpening:{...params.publicOpponentOpening!,roll:r()}});
        if(buy.economy.counterBuy?.weaponId===id) counts[id]!.eligible++;
        if(buy.economy.counterBuy?.purchased) counts[id]!.bought++;
      }
    }
    expect(Object.values(counts).map(c=>c.eligible)).toEqual([320,320]);
    expect(counts.marshal!.bought/320).toBeGreaterThan(.30);
    expect(counts.marshal!.bought/320).toBeLessThan(.46);
    expect(counts.outlaw!.bought/320).toBeGreaterThan(.10);
    expect(counts.outlaw!.bought/320).toBeLessThan(.25);
    console.log('Economy-opportunity fixtures:',JSON.stringify(counts));
  });
});

it('records the same counter opening, charges and real BO3 scoreboard across repeat play', {timeout:45_000},()=>{
  function play() {
    const match=new MatchSimulator({matchId:'counter-buy-live',teamA:TEAMS_BY_ID.xlg!,teamB:TEAMS_BY_ID.edg!,
      bestOf:3,mapOrder:['haven','icebox','ascent'],buyPhaseDurationSec:0,roundEndDurationSec:.1,seed:'counter-buy-live-v360'});
    let snap=match.getSnapshot(), total=0;
    const rounds=[];
    for(let step=0;step<180 && snap.phase!=='MATCH_END';step++){
      expect(snap.phase).toBe('LIVE_ROUND');
      total++;
      for(const econ of [snap.round.teamAEconomy!,snap.round.teamBEconomy!]){
        const c=econ.counterBuy;
        if(!c) continue;
        const picked=snap.players.filter(p=>p.teamSide===econ.side&&p.buyDetail?.counterBuy===c.window);
        expect(picked.map(p=>p.playerId)).toEqual(c.purchased?[c.purchased]:[]);
        if(c.purchased) {
          expect(picked[0]?.weaponId).toBe(c.weaponId);
          expect(snap.commentaryFeed.some(e=>e.roundNumber===snap.round.roundNumber&&
            e.text.includes('[经济反制] '+picked[0]!.handle))).toBe(true);
          conserved(picked);
        }
        rounds.push([snap.bo3.currentMapIndex,snap.round.roundNumber,econ.side,c]);
      }
      match.fastForwardRound();
      snap=match.getSnapshot();
    }
    expect(snap.phase).toBe('MATCH_END');
    const scores=match.getSeriesMapResults().map(({mapId,teamAScore,teamBScore})=>[mapId,teamAScore,teamBScore]);
    return {scores,rounds,total,combat:snap.seriesTotals};
  }
  const a=play();
  expect(a.rounds.length).toBeGreaterThan(0);
  expect(play()).toEqual(a);
  console.log('Actual BO3 buys:',JSON.stringify({scores:a.scores,rounds:a.total,
    pistol:a.rounds.filter(row=>typeof row[3]==='object'&&row[3].window==='pistol').length,
    marshal:a.rounds.filter(row=>typeof row[3]==='object'&&row[3].weaponId==='marshal'&&row[3].purchased).length,
    light:a.rounds.filter(row=>typeof row[3]==='object'&&row[3].weaponId==='outlaw').length,
    outlaw:a.rounds.filter(row=>typeof row[3]==='object'&&row[3].weaponId==='outlaw'&&row[3].purchased).length}));
});
