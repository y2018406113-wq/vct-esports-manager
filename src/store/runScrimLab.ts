import { draftMapLineup } from '../engine/BPEngine';
import { decodeReview } from '../engine/MatchReviewTelemetry';
import { MatchSimulator } from '../engine/SimulationLoop';
import type { SiteId } from '../types';
import type { LabReport, LabRequest, LabScore, planLab } from './scrimLab';

type Prepared=NonNullable<ReturnType<typeof planLab>>;
const breathe=()=>new Promise<void>(yes=>setTimeout(yes,0));

export async function runScrimLab(job:Prepared,request:LabRequest, cancelled:()=>boolean=()=>false,
    progress?:(arm:number)=>void,yieldToUi:()=>Promise<void>=breathe):Promise<LabReport|undefined>{
  const results:LabScore[]=[];
  const rivalAgents=draftMapLineup(job.foe,request.map);
  for(const [i,arm] of request.arms.entries()){
    if(cancelled())return;
    progress?.(i);
    const own=job.teams[i];
    if(!own)return;
    // Both arms receive fresh independent cursors at the identical seed.
    const sim=new MatchSimulator({matchId:job.header.key,seed:job.seed,teamA:own,teamB:job.foe,
      controlledSide:'A',bestOf:3,mapOrder:[request.map],buyPhaseDurationSec:0,roundEndDurationSec:.1,
      mapDrafts:[{mapId:request.map,startingAttackSide:request.start==='attack'?'A':'B',
        teamAAgents:arm.agents,teamBAgents:rivalAgents}]});
    if(arm.call!=='DEFAULT')sim.setTeamTactic('A',arm.call);
    const plants=new Map<SiteId,number>(),seen=new Set<number>();
    for(let n=0;n<8000;n++){
      if(cancelled())return;
      sim.stepFastForwardSlice(8);
      sim.consumeAudioCues();
      const sample=sim.scrimPlantObservation();
      if(sample&&!seen.has(sample.round)){
        seen.add(sample.round);
        plants.set(sample.site,(plants.get(sample.site)??0)+1);
      }
      const result=sim.getSeriesMapResults()[0];
      if(result){
        const rounds=decodeReview(result.review);
        const home=result.playerTotals?.filter(p=>p.teamSide==='A');
        const away=result.playerTotals?.filter(p=>p.teamSide==='B');
        if(!rounds.length||home?.length!==5||away?.length!==5)return;
        const atk=rounds.filter(r=>r.attack==='A'),eco=rounds.filter(r=>r.tiers[0]===2);
        const first=rounds.flatMap(r=>r.kills.filter(k=>k.first));
        results.push({score:[result.teamAScore,result.teamBScore],
          attack:[atk.filter(r=>r.winner==='A').length,atk.length],
          openings:[first.filter(k=>k.killer[1]==='A').length,first.length],
          eco:[eco.filter(r=>r.winner==='A').length,eco.length],
          plants:[...plants.entries()].sort((a,b)=>b[1]-a[1]).map(p=>p[0]),
          enemy:away.map(p=>p.agentId),
          players:home.map(p=>[p.playerId,p.handle,p.agentId,Math.round(10*p.damageDealt/Math.max(1,p.roundsPlayed))/10,p.firstKills,p.kills,p.deaths])});
        break;
      }
      await yieldToUi();
    }
    if(results.length!==i+1)return;
  }
  return {...job.header,results};
}
