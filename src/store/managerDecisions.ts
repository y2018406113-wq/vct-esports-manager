import { createSeededRng } from '../engine/SeededRng';
import { getPlayerMorale, recomputeTeamChemistry } from './moraleSystem';
import { contractOf } from './transferEngine';
import { officeLog } from './coachOffice';
import type { CareerState } from './useCareerStore';

export type DecisionChoice='focus'|'team'|'sponsor';
export type Decisions={auto:boolean; stage:string; done:number; summary:string};

export function pendingDecision(s:CareerState){
  const team=s.userTeamId && s.teams[s.userTeamId];
  if(!team||!s.activeSlotId||s.phase==='LOBBY'||s.phase==='COMPLETED'||team.roster.length!==5)return;
  const stage=s.seasonYear+'-'+s.phase;
  const prior=s.coachOffice.decisions;
  const done=prior?.stage===stage?prior.done:0;
  const rng=createSeededRng([s.careerId??s.activeSlotId,stage,'office'].join('/'));
  const total=1+Number(rng()<.5);
  if(done>=total)return;
  const focus=team.roster[(Math.floor(rng()*5)+done)%5]!;
  const contract=contractOf(s.transferMarket,focus);
  const sponsor=s.clubFinance.ledger.find(row=>row.seasonYear===s.seasonYear&&row.kind==='sponsorBase');
  const scrim=s.scrimQuota.history.slice().reverse().find(r=>r.report?.teamId===team.id&&r.report.seasonYear===s.seasonYear&&r.report.lineup.includes(focus.id));
  const fee=done===0&&sponsor&&!scrim?1200:0;
  const fact=done===0&&scrim?'约练复盘 · '+focus.handle+' 对阵 '+(s.teams[scrim.opponentTeamId]?.shortName??scrim.opponentTeamId)+' 出场':
    done===0&&sponsor?'赞助活动 · 本季签约金 '+sponsor.amount.toLocaleString('zh-CN'):
    '合同沟通 · '+focus.handle+' 年薪 '+contract.salary.toLocaleString('zh-CN');
  const key=JSON.stringify([s.activeSlotId,s.careerId,stage,done,focus.id,fact,team.roster.map(p=>p.id)]);
  return {stage,done,total,key,team,focus,fact,fee};
}

export function decide(s:CareerState,choice:DecisionChoice,auto:boolean){
  const item=pendingDecision(s);
  if(!item)return;
  const {stage,done,team,focus,fact}=item;
  if(choice==='sponsor'){
    const id='office:'+stage+':'+done;
    if(!item.fee||s.clubFinance.ledger.some(row=>row.id===id))return;
    const summary=fact+' · 出席品牌活动，资金 +'+item.fee;
    const row={id,category:'SPONSOR' as const,amount:item.fee,note:summary,seasonYear:s.seasonYear,date:new Date().toISOString()};
    return {clubFinance:{...s.clubFinance,balance:s.clubFinance.balance+item.fee,ledger:[...s.clubFinance.ledger,row]},
      coachOffice:officeLog({...s.coachOffice,decisions:{stage,auto,done:done+1,summary}},summary)};
  }
  if(choice!=='focus'&&choice!=='team')return;
  const players={...s.clubhouse.players};
  let gain=0;
  for(const p of choice==='focus'?[focus]:team.roster){
    const prev=getPlayerMorale(s.clubhouse,p.id);
    const morale=Math.min(100,prev.morale+(choice==='focus'?4:1));
    gain+=morale-prev.morale;
    players[p.id]={...prev,morale};
  }
  const summary=(auto?'秘书托管':'亲自决定')+' · '+fact+' · '+(choice==='focus'?focus.handle+' 单谈':'首发团建')+'，士气合计 +'+gain;
  const decisions={auto,stage,done:done+1,summary};
  return {clubhouse:recomputeTeamChemistry({...s.clubhouse,players},team.id),coachOffice:officeLog({...s.coachOffice,decisions},summary)};
}
