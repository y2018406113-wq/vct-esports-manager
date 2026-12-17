import { describe, expect,it } from 'vitest';
import { AGENTS, AGENTS_BY_ID, TEAMS_BY_ID } from '../data';
import { ALL_MAP_IDS } from '../data/maps';
import { VCT_MAP_META, vctComposition,vctTeamUtility } from '../data/vctMapMeta';
import { simulateSingleMapScore } from '../store/tournamentEngine';
import { adaptVctLineup,draftMapLineup } from './BPEngine';
import { MatchSimulator,FIXED_DT,selectTeamAgents } from './SimulationLoop';
import { createSeededRng } from './SeededRng';
import { UtilitySystem } from './UtilitySystem';
import type { Team } from '../types';

const base=TEAMS_BY_ID.edg!, rival=TEAMS_BY_ID.xlg!;
const lineup=(t:Team,ids:readonly string[])=>Object.fromEntries(t.roster.map((p,i)=>[p.id,ids[i]!]));
const strong=VCT_MAP_META.ascent.setups[0].agents;
const weak=['neon','yoru','raze','reyna','phoenix'];
const sim=()=>new MatchSimulator({matchId:'v4-hud',teamA:base,teamB:rival,mapOrder:['ascent','bind','lotus'],
  bestOf:3,buyPhaseDurationSec:0,roundEndDurationSec:0,seed:'v4-hud'});

describe('VCT professional map archetypes',()=>{
  it('publishes distinct, usable archetypes for all thirteen live layouts',()=>{
    expect(Object.keys(VCT_MAP_META).sort()).toEqual([...ALL_MAP_IDS].sort());
    const signatures=new Set<string>();
    for(const map of ALL_MAP_IDS){
      const p=VCT_MAP_META[map];
      expect(p.tip.length).toBeGreaterThan(15);
      for(const {agents} of p.setups){
        expect(new Set(agents).size).toBe(5);
        expect(agents.every(id=>Boolean(AGENTS_BY_ID[id])),map).toBe(true);
      }
      signatures.add(p.setups[0].agents.join(','));
    }
    expect(signatures.size).toBe(13);
    expect(vctComposition(strong,'ascent').score).toBeGreaterThan(vctComposition(strong,'breeze').score);
    expect(vctComposition(strong,'ascent').missing).toEqual([]);
    expect(vctTeamUtility(strong,'ascent')).toBeGreaterThan(vctTeamUtility(weak,'ascent')+5);
  });
  it('changes legal trained picks across maps in both the tactical engine and BP',()=>{
    const roles=[['jett','yoru','raze','neon'],['omen','astra','viper','brimstone'],['sova','fade','breach','kayo'],
      ['killjoy','cypher','sage','vyse'],['kayo','viper','skye','fade','raze']];
    const club={...base,roster:base.roster.map((p,i)=>({...p,agentPool:roles[i]!}))};
    const original=JSON.stringify(club);
    const all=ALL_MAP_IDS.map(map=>{
      const draft=selectTeamAgents(club,map);
      expect(draft).toEqual(selectTeamAgents(club,map));
      const picks=draftMapLineup(club,map);
      for(const chosen of [draft,picks,adaptVctLineup(club,map,picks,true)]){
        expect(new Set(Object.values(chosen)).size).toBe(5);
        for(const p of club.roster) expect(p.agentPool).toContain(chosen[p.id]);
      }
      return JSON.stringify(draft);
    });
    expect(new Set(all).size).toBeGreaterThanOrEqual(3);
    expect(JSON.stringify(club)).toBe(original);
  });
  it('quick simulation consumes explicit per-map picks and separates equal skill lineups at fixed seeds',()=>{
    const same={...rival,attackRating:base.attackRating,defenseRating:base.defenseRating,mapMastery:base.mapMastery,
      roster:base.roster.map((p,i)=>({...p,id:'mirror-'+i,teamId:rival.id}))};
    let good=0, bad=0;
    for(let seed=0;seed<160;seed++){
      const both={teamBAgents:lineup(same,strong),forceStartingAttackSide:'A' as const};
      const run=(ids:readonly string[])=>simulateSingleMapScore(base,same,'ascent',createSeededRng(seed),false,
        {...both,teamAAgents:lineup(base,ids)});
      if(run(strong).winnerId===base.id) good++;
      if(run(weak).winnerId===base.id) bad++;
    }
    expect(good-bad).toBeGreaterThan(25);
    if(process.env.VCT_META_QA) console.log('[vct-meta-quick]',JSON.stringify({games:160,good,bad}));
  });
});

describe('V4 ultimate presentation and live clock recovery',()=>{
  it('signals every successful ultimate, including equip-only kits, never denied casts',()=>{
    const sample=sim().getSnapshot().players[0]!;
    const seen:string[]=[];
    const util=new UtilitySystem(undefined,undefined,(_,name)=>seen.push(name));
    for(const a of AGENTS){
      const x=a.abilities.find(a=>a.slot==='X')!;
      const p={...sample,agentId:a.id,alive:a.id!=='clove',ultPoints:100,maxUltPoints:8,silencedTimer:0};
      expect(util.queueAbilityCast({caster:p,slot:'X',targetPos:p.position}),a.id).toBe(true);
      expect(seen.at(-1),a.id).toBe(x.nameZh);
      expect(util.queueAbilityCast({caster:p,slot:'X',targetPos:p.position}),a.id).toBe(false);
    }
    expect(seen).toHaveLength(AGENTS.length);
  });
  it('projects the accepted cast at the caster coordinates, freezes on pause, and expires by 3s',()=>{
    const match=sim(), p=match['players'][0]!;
    p.ultPoints=p.maxUltPoints;
    const spot={...p.position};
    expect(match['utilitySystem'].queueAbilityCast({caster:p,slot:'X',targetPos:p.position})).toBe(true);
    expect(match.getSnapshot().ultimateCasts?.[0]).toMatchObject({playerId:p.playerId,position:spot,remainingSec:2.8});
    for(let t=0;t<100;t++) match.stepFixedTick(0);
    expect(match.getSnapshot().ultimateCasts?.[0]?.remainingSec).toBe(2.8);
    for(let t=0;t<175;t++) match.stepFixedTick(FIXED_DT);
    expect(match.getSnapshot().ultimateCasts??[]).toHaveLength(0);
  });
  it('resolves invalid round clocks through ordinary settlement rather than trapping the match',()=>{
    const match=sim();
    match['spikePlanted']=true;
    match['spikeTimerSec']=Number.NaN;
    match.stepFixedTick(Number.POSITIVE_INFINITY);
    expect(match.getSnapshot().round.roundHistory).toHaveLength(0);
    match.stepFixedTick();
    expect(match.getSnapshot().round.roundHistory[0]?.reason).toBe('SPIKE_DETONATED');
    match.stepFixedTick();
    expect(match.getSnapshot().round.roundNumber).toBe(2);
  });
});
