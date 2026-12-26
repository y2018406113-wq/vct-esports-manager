import type { Team, ScheduleMatch } from '../types';
import { coachSkill } from '../engine/HeadCoach';
import { playerKey } from '../utils/playerKey';

const clamp=(n:number,min:number,max:number)=>Math.min(max,Math.max(min,n));

// Club system development is independent from the starting five's OVR. The yearly
// normal allowance is based on awarded growth (not attempted training points).
export function growTactics(team:Team,year:number,attack:number,defense:number,title=0,titleFloor=0):Team {
  const old=team.tacticalGrowth;
  const record=old?.year===year&&[old.attack,old.defense,old.title].every(n=>Number.isFinite(n)&&n>=0)?old:{year,attack:0,defense:0,title:0};
  // A legacy title floor is recognition only: do not grant old growth or award it twice.
  const earned=Math.max(record.title,titleFloor),award=Math.max(0,title-earned);
  const settledTitle=Math.max(title,earned);
  const gain=(rating:number,requested:number,spent:number)=>{
    const rate=rating>=90?.1:rating>=85?.25:1,room=Math.max(0,92-rating);
    const normal=clamp(Math.min(2.5-spent,requested)*rate,0,room);
    return {normal,total:normal+Math.min(room-normal,award*rate)};
  };
  const a=gain(team.attackRating,attack,record.attack),d=gain(team.defenseRating,defense,record.defense);
  if(!a.total&&!d.total&&settledTitle===record.title)return team;
  return {...team,attackRating:team.attackRating+a.total,defenseRating:team.defenseRating+d.total,
    tacticalGrowth:{...(old?.roster?{roster:old.roster}:{}),year,attack:record.attack+a.normal,defense:record.defense+d.normal,title:settledTitle}};
}

export function practiceTactics(team:Team,year:number,count:number,side:'attack'|'defense'|'both') {
  const multiplier=clamp(1+(coachSkill(team,'training')-72)*.006,.85,1.15)*count;
  return growTactics(team,year,multiplier*(side==='both'?.06:side==='attack'?.1:.04),multiplier*(side==='both'?.06:side==='defense'?.1:.04));
}

// Only newly committed official matches call this. Never infer a half from overall
// map score or from old results with no side evidence; unknown sides get base .03.
export function officialTactics(team:Team,year:number,match:ScheduleMatch,ai=false,title=0,titleFloor=0):Team {
  if(match.status!=='COMPLETED'||!match.mapResults.length)return team;
  const a=match.teamAId===team.id;
  if(!a&&match.teamBId!==team.id)return team;
  const totals=[[0,0],[0,0]];
  for(const map of match.mapResults){
    const start=map.startingAttackTeamId;
    if(!start||(start!==match.teamAId&&start!==match.teamBId))continue;
    const h1=map.half1Score,h2=map.half2Score,ot=map.overtimeScore;
    if(!h1||!h2||h1.teamA+h2.teamA+(ot?.teamA??0)!==map.teamAScore||h1.teamB+h2.teamB+(ot?.teamB??0)!==map.teamBScore)continue;
    for(const [i,half] of [h1,h2].entries()){
      if(![half.teamA,half.teamB].every(n=>Number.isInteger(n)&&n>=0)||half.teamA+half.teamB>12)continue;
      const t=totals[(start===team.id)===(i===0)?0:1]!;
      t[0]!+=a?half.teamA:half.teamB;t[1]!+=half.teamA+half.teamB;
    }
  }
  const rate=([wins,rounds]:number[])=>.03+.07*(rounds?clamp((wins!/rounds-.5)/.2,0,1):0);
  // The first completed match after the transfer window sees the actual new five.
  // Record canonical IDs only, once per official game; never charge a mid-season transfer.
  const ids=team.roster.map(playerKey),prior=team.tacticalGrowth?.roster;
  const departed=prior?.year===year-1&&Array.isArray(prior.ids)&&prior.ids.length===5&&ids.length===5
    ?prior.ids.filter(id=>!ids.includes(id)).length:0;
  if(departed>=3){
    const setback=(rating:number)=>rating>=85&&rating<=92?Math.max(85,rating-(.25+.15*(departed-3))):rating;
    team={...team,attackRating:setback(team.attackRating),defenseRating:setback(team.defenseRating)};
  }
  let trained=growTactics(team,year,rate(totals[0]!),rate(totals[1]!),title,titleFloor);
  if(ai)trained=practiceTactics(trained,year,2/3,'both');
  return trained.tacticalGrowth&&ids.length===5?{...trained,tacticalGrowth:{...trained.tacticalGrowth,roster:{year,ids}}}:trained;
}
