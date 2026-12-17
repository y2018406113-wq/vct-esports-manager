import type { Player, Team } from '../types';
import { seedWord } from './SeededRng';

export const COACH_DUTIES=['bp','training','academy','timeout'] as const;
export type CoachDuty=typeof COACH_DUTIES[number];
export const COACH_SKILLS=['bp','timeout','training','locker'] as const;
export type CoachSkill=typeof COACH_SKILLS[number];
export type CoachStyle='体系'|'应变'|'培养'|'团结';
export interface HeadCoach {
  id:string; name:string; style:CoachStyle; source:'default'|'market'|'retired';
  skills:Record<CoachSkill,number>; fee:number;
}
const style=['体系','应变','培养','团结'] as const;
const packs=[[86,73,67,75],[73,88,70,74],[70,67,89,77],[73,75,73,87]];
const names=['方知远','林闻舟','许青山','周见星'];
const skills=(v:number[])=>({bp:v[0]!,timeout:v[1]!,training:v[2]!,locker:v[3]!});
export const COACH_MARKET:HeadCoach[]=names.map((name,i)=>({
  id:'coach-market-'+i,name,style:style[i]!,source:'market',skills:skills(packs[i]!),fee:[8400,8600,8000,7900][i]!,
}));
export const canonicalCoachClub=(id:string)=>id.replace(/^hist-\d{4}:/,'');
export function defaultHeadCoach(team:Pick<Team,'id'|'shortName'>):HeadCoach {
 const key=canonicalCoachClub(team.id), n=seedWord(key);
 return {id:'coach-default:'+key,name:team.shortName+' 教练组',style:style[n%4]!,source:'default',fee:0,
  skills:skills([70+n%6,70+(n>>>6)%6,70+(n>>>12)%6,70+(n>>>18)%6])};
}
export function normalizeHeadCoach(raw:unknown):HeadCoach|undefined {
 if(!raw||typeof raw!=='object')return;
 const c=raw as Partial<HeadCoach>;
 const v=c.skills;
 if(typeof c.id!=='string'||!/^[\w.:-]{1,120}$/.test(c.id)||typeof c.name!=='string'||!c.name.trim()||c.name.length>60||
  !style.includes(c.style!)||!['default','market','retired'].includes(c.source!)||!Number.isInteger(c.fee)||c.fee!<0||c.fee!>30000||
  !v||!COACH_SKILLS.every(k=>Number.isInteger(v[k])&&v[k]>=50&&v[k]<=95))return;
 return {id:c.id,name:c.name,style:c.style!,source:c.source!,fee:c.fee!,
  skills:{bp:v.bp,timeout:v.timeout,training:v.training,locker:v.locker}};
}
export function coachFor(team:Team):HeadCoach|null {
 return team.headCoach===null?null:team.headCoach??defaultHeadCoach(team);
}
export function coachSkill(team:Team,skill:CoachSkill){
 // Existing/AI-club staff preserve the established competitive baseline until a negotiated upgrade.
 const coach=coachFor(team);
 return !coach||coach.source==='default'?72:coach.skills[skill];
}
export function coachVctUtility(team:Team,edge:number){
 const skill=coachSkill(team,'bp');
 return edge + (skill-72)*.032*(edge>=0?1:.45);
}
export function retiredCoach(p:Player):HeadCoach {
 const key=p.id.split(':p:').at(-1)!.replace(/[^\w.:-]/g,'').slice(0,85), cap=(n:number)=>Math.min(93,Math.max(56,Math.round(n)));
 return {id:'coach-retired:'+key,name:p.handle,style:p.isIgl?'应变':'培养',source:'retired',fee:5800,
   skills:{bp:cap((p.gameSense+p.utility)*.51),timeout:cap((p.composure+p.clutch)*.51+Number(!!p.isIgl)*5),
     training:cap((p.utility+p.gameSense)*.49+3),locker:cap(p.composure*.95+7)}};
}
