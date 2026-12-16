import { describe, expect, it } from 'vitest';
import { MAPS_BY_ID, TEAMS_BY_ID } from '../data';
import type { InternationalExperience, LivePlayerState, Player, Team, TeamSide } from '../types';
import { CombatResolver, type CombatStepContext } from './CombatResolver';
import { internationalPressureForRound, validInternationalExperience, type OpeningPressure } from './InternationalPressure';
import { FIXED_DT, MatchSimulator } from './SimulationLoop';

const base = TEAMS_BY_ID.edg!.roster;
const profile = (p:Player, composure:number, bigGame = false):Player => ({
  ...p, composure, traits:bigGame ? ['big_game'] : ['refrag_specialist'],
});
const newbie = profile(base[0]!,56), composed = profile(base[1]!,91);
const trait = profile(base[2]!,60,true), usedToIt=profile(base[3]!,54), unaffected=profile(base[4]!,82);
const teamA: Team = {...TEAMS_BY_ID.edg!,roster:[newbie,composed,trait,usedToIt,unaffected]};
const teamB: Team = {...TEAMS_BY_ID.xlg!,roster: TEAMS_BY_ID.xlg!.roster.map(p=>profile(p,82))};
const lineup = [...teamA.roster,...teamB.roster];
const careerSnapshot: InternationalExperience = {event:'champions',appearances:Object.fromEntries(
  lineup.map(p=>[p.id,p.id===usedToIt.id ? 3 : 0]),
)};
const start = (internationalExperience?:InternationalExperience) => new MatchSimulator({
  matchId:'intl-proof', seed:'intl-proof', teamA, teamB, bestOf:3, mapOrder:['ascent','bind','lotus'],
  buyPhaseDurationSec:.1, roundEndDurationSec:.1, internationalExperience,
});

describe('first international rounds',()=>{
  it('has a mild contact effect for inexperienced low composure, protection for big game and full acclimation by three appearances',()=>{
    const first = internationalPressureForRound(careerSnapshot,lineup,0,1);
    expect(first.map(p=>[p.playerId,p.kind])).toEqual([
      [newbie.id,'nerves'],[composed.id,'composed'],[trait.id,'composed'],
    ]);
    expect(first[0]).toMatchObject({ reactionSec:.026, accuracyScale:.964 });
    expect(first[1]).toMatchObject({ reactionSec:-.008, accuracyScale:1.012 });
    const fourth = internationalPressureForRound(careerSnapshot,lineup,0,4);
    const oneMore = {...careerSnapshot,appearances:{...careerSnapshot.appearances,[newbie.id]:1}};
    const twoMore = {...careerSnapshot,appearances:{...careerSnapshot.appearances,[newbie.id]:2}};
    const shot = (e:InternationalExperience)=>internationalPressureForRound(e,lineup,0,1)[0]!;
    expect(fourth[0]!.accuracyScale).toBeGreaterThan(first[0]!.accuracyScale);
    expect(shot(twoMore).accuracyScale).toBeGreaterThan(shot(oneMore).accuracyScale);
    expect(shot(oneMore).accuracyScale).toBeGreaterThan(first[0]!.accuracyScale);
    expect(internationalPressureForRound(careerSnapshot,lineup,0,5)).toEqual([]);
    expect(internationalPressureForRound(careerSnapshot,lineup,1,1)).toEqual([]);
  });

  it('proves the combat frame uses the effects: first reaction is a tick later and a formerly connecting shot misses',()=>{
    const state = (side:TeamSide,id:string,x:number):LivePlayerState => ({
      playerId:id,handle:id,agentId:'omen',teamSide:side,position:{x,y:565},
      weaponId:'vandal',hp:100,armor:50,credits:1000,alive:true,hasSpike:false,
      kills:0,deaths:0,assists:0,ultPoints:0,maxUltPoints:8,facingRad:side==='A'?0:Math.PI,
      microCommand:'AUTO',utilityCharges:{},
    });
    const effect = internationalPressureForRound(careerSnapshot,lineup,0,1)[0]!;
    function firstShot(roll:number, pressure?:OpeningPressure) {
      const a=state('A',newbie.id,843), b=state('B','training-target',867);
      const ctx:CombatStepContext={map:MAPS_BY_ID.ascent,players:[a,b],activeUtilities:[],droppedWeapons:[],
        rosterById:{[newbie.id]:newbie},firstBloodTaken:false,roundNumber:1,roundTimeSec:0,rng:()=>roll,
        internationalPressure:pressure ? new Map([[newbie.id,pressure]]) : undefined,
        isPlayerMoving:()=>false,isPlayerPlantingOrDefusing:id=>id===b.playerId};
      const combat=new CombatResolver();
      for(let tick=0;tick<30;tick++){
        ctx.roundTimeSec=tick*FIXED_DT;
        const shot=combat.step(FIXED_DT,ctx).shots.find(s=>s.shooterId===newbie.id);
        if (shot) return {hit:shot.hit,tick};
      }
      throw new Error('No opening contact in the known clear lane');
    }
    expect(firstShot(0,effect).tick).toBeGreaterThan(firstShot(0).tick);
    const samples=Array.from({length:199},(_,i)=>(i+1)/200);
    expect(samples.some(roll=>firstShot(roll).hit && !firstShot(roll,effect).hit)).toBe(true);
  });

  it('announces genuine modifiers, preserves a fixed snapshot through old/new resume, and does not add RNG draws',()=>{
    const ordinary=start(), active=start(careerSnapshot);
    expect(ordinary.exportResumeState()!.prngState).toBe(active.exportResumeState()!.prngState);
    expect(ordinary.getSnapshot().internationalPressure).toBeUndefined();
    expect(ordinary.exportResumeState()!.internationalExperience).toBeUndefined();
    expect(ordinary.getSnapshot().commentaryFeed.some(e=>e.text.includes('新人紧张'))).toBe(false);
    expect(active.getSnapshot().internationalPressure?.some(e=>e.playerId===newbie.id)).toBe(true);
    expect(active.getSnapshot().commentaryFeed.some(e=>e.text.includes('全球冠军赛新人紧张') && e.text.includes(newbie.handle))).toBe(true);
    expect(active.getSnapshot().commentaryFeed.some(e=>e.text.includes('全球冠军赛大场面稳住') && e.text.includes(trait.handle))).toBe(true);

    active.fastForwardRound();
    active.skipBuyPhase();
    for(let n=0;n<120;n++) active.stepFixedTick();
    const raw=JSON.parse(JSON.stringify(active.exportSessionState(true)!));
    const resumed=MatchSimulator.restore(raw);
    expect(resumed.exportResumeState()!.internationalExperience).toEqual(careerSnapshot);
    active.fastForwardRound();
    resumed.fastForwardRound();
    expect(resumed.exportResumeState()!.prngState).toBe(active.exportResumeState()!.prngState);
    expect(resumed.getSnapshot().round.roundHistory).toEqual(active.getSnapshot().round.roundHistory);
    expect(resumed.getSnapshot().seriesTotals).toEqual(active.getSnapshot().seriesTotals);
    expect(resumed.getSnapshot().internationalPressure).toEqual(active.getSnapshot().internationalPressure);
    resumed.fastForwardRound();resumed.fastForwardRound();
    expect(resumed.getSnapshot().round.roundNumber).toBe(5);
    expect(resumed.getSnapshot().internationalPressure).toBeUndefined();
    delete raw.internationalExperience;
    expect(MatchSimulator.restore(raw).getSnapshot().internationalPressure).toBeUndefined();
    expect(validInternationalExperience({...careerSnapshot,appearances:{bad:-1}})).toBe(false);
    expect(validInternationalExperience({...careerSnapshot,appearances:{bad:0}},lineup)).toBe(false);
  });
});
