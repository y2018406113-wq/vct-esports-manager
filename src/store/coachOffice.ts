import type { Player, Team } from '../types';
import { COACH_DUTIES, COACH_MARKET, coachFor, normalizeHeadCoach, retiredCoach, type CoachDuty, type HeadCoach } from '../engine/HeadCoach';
import { normalizeLockerState, type LockerPromiseState } from './lockerPromises';
import type { CareerState, CareerStore } from './useCareerStore';

export interface CoachOffice {
 enabled:Record<CoachDuty,boolean>;
 retired:HeadCoach[];
 guide:0|1|2|3;
 inlineGuide?:true;
 hidden:boolean;
 log:string[];
 lastTraining?:string;
 decisions?:import('./managerDecisions').Decisions;
 locker?:LockerPromiseState;
}
export const coachOfficeDefaults=(guide:CoachOffice['guide']=3):CoachOffice=>({
 enabled:{bp:false,training:false,academy:false,timeout:false},retired:[],guide,...(guide===0?{inlineGuide:true as const}:{}),hidden:false,log:[],
});
export function normalizeCoachOffice(raw:unknown):CoachOffice{
 if(!raw||typeof raw!=='object')return coachOfficeDefaults();
 const s=raw as Partial<CoachOffice>, result=coachOfficeDefaults();
 for(const k of COACH_DUTIES)result.enabled[k]=s.enabled?.[k]===true;
 result.guide=s.guide===0||s.guide===1||s.guide===2?s.guide:3;
 if(s.inlineGuide===true)result.inlineGuide=true;
 result.hidden=s.hidden===true;
 const d=s.decisions;
 if(d&&typeof d.stage==='string'&&d.stage.length<80&&Number.isInteger(d.done)&&d.done>=0&&d.done<=2&&typeof d.summary==='string')
   result.decisions={auto:d.auto===true,stage:d.stage,done:d.done,summary:d.summary.slice(0,250)};
 const locker=normalizeLockerState(s.locker);
 if(locker)result.locker=locker;
 result.retired=Array.isArray(s.retired)?s.retired.slice(0,72).flatMap(c=>{
  const row=normalizeHeadCoach(c);return row?.source==='retired'?[row]:[];
 }):[];
 result.log=Array.isArray(s.log)?s.log.filter((n):n is string=>typeof n==='string'&&n.length<=250).slice(0,12):[];
 if(typeof s.lastTraining==='string'&&s.lastTraining.length<200)result.lastTraining=s.lastTraining;
 return result;
}
export function addRetiredCoaches(state:CoachOffice, players:readonly Player[]):CoachOffice {
 if(!players.length)return state;
 const all=new Map([...players.map(retiredCoach),...state.retired].map(c=>[c.id,c]));
 return {...state,retired:[...all.values()].slice(0,72)};
}
export function availableCoaches(s:CareerState):HeadCoach[]{
 const current=new Set(Object.values(s.teams).map(t=>t.headCoach?.id));
 const old=Object.values(s.playerHonors?.players??{}).filter(p=>p.retirement).flatMap((p,i)=>{
  const id='coach-retired:'+p.id.split(':p:').at(-1)?.replace(/[^\w.:-]/g,'').slice(0,85);
  return p.handle?[{id,name:p.handle.slice(0,60),source:'retired' as const,fee:5800,style:'团结' as const,
    skills:{bp:72+i%6,timeout:75+i%6,training:75,locker:81}}]:[];
 });
 return [...new Map([...COACH_MARKET,...old,...s.coachOffice.retired].map(c=>[c.id,c])).values()].filter(c=>!current.has(c.id));
}
export function officeLog(s:CoachOffice,message:string):CoachOffice {
 return {...s,log:[message,...s.log].slice(0,12)};
}
export function staffEligible(s:CareerState,team?:Team){
 return !!s.activeSlotId&&!!team&&team.id===s.userTeamId&&!s.activeLiveMatch&&!s.activeChallengersMatch&&!s.preparation;
}
export function staffBlockReason(s:CareerState,team?:Team):string|undefined {
 if(!s.activeSlotId||!team||team.id!==s.userTeamId)return '当前没有可管理的俱乐部，请先读取生涯存档。';
 if(s.activeLiveMatch||s.activeChallengersMatch)return '比赛尚未结束，请先结算当前比赛再更换教练。';
 if(s.preparation)return '已进入赛前备战，请先完成或退出当前备战再更换教练。';
}
export function coachHireBlock(s:CareerState,team:Team|undefined,coach:HeadCoach|undefined):string|undefined {
 const blocked=staffBlockReason(s,team);if(blocked)return blocked;
 if(!coach)return '该教练已被签约或不在当前市场，请重新选择。';
 const balance=s.clubFinance.balance;
 if(!Number.isFinite(coach.fee)||coach.fee<0)return '该教练的签约费用异常，暂无法签约。';
 if(!Number.isFinite(balance)||balance<=0||balance<coach.fee)return '预算不足，无法签约。';
}
export type CoachAction={kind:'hire'|'fire';id:string;name:string;fee:number;slot:string;teamId:string;oldId:string|null;oldName?:string};
/** Revalidate the exact quote and current career when the in-game modal is accepted. */
export function confirmCoachAction(current:CareerStore,action:CoachAction):{ok:boolean;message:string}{
 const own=current.userTeamId?current.teams[current.userTeamId]:undefined;
 if(!own||current.activeSlotId!==action.slot||own.id!==action.teamId||(coachFor(own)?.id??null)!==action.oldId)return {ok:false,message:'当前存档或主教练已变化，请重新确认。'};
 if(action.kind==='hire'){
  const candidate=availableCoaches(current).find(c=>c.id===action.id);
  if(candidate&&candidate.fee!==action.fee)return {ok:false,message:'签约费用已变化，请重新确认。'};
 }
 return action.kind==='hire'?current.hireHeadCoach(action.id):current.fireHeadCoach();
}
export function managedByCoach(s:CareerState,duty:CoachDuty) {
 const team=s.userTeamId?s.teams[s.userTeamId]:undefined;
 return s.coachOffice?.enabled?.[duty]===true && !!team && team.headCoach!==null;
}
