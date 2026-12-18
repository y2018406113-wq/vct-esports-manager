import { proRegenId, reservedProIds } from '../data/proRegenIds';
import catalog from '../data/vct-head-coaches.json';
import { normalizeCountryRegion } from '../data/residency';
import type { Player, Team } from '../types';
import { seedWord } from './SeededRng';

export const COACH_DUTIES=['bp','training','academy','timeout'] as const;
export type CoachDuty=typeof COACH_DUTIES[number];
export const COACH_SKILLS=['bp','timeout','training','locker'] as const;
export type CoachSkill=typeof COACH_SKILLS[number];
export type CoachStyle='体系'|'应变'|'培养'|'团结';
export interface HeadCoach {
  id:string; name:string; nationality?:string; style:CoachStyle; source:'default'|'market'|'retired'|'verified'; profileId?:number; snapshotYear?:number;
  skills:Record<CoachSkill,number>; fee:number;
}
const style=['体系','应变','培养','团结'] as const;
const packs=[[86,73,67,75],[73,88,70,74],[70,67,89,77],[73,75,73,87]];
const names=['方知远','林闻舟','许青山','周见星'];
const skills=(v:number[])=>({bp:v[0]!,timeout:v[1]!,training:v[2]!,locker:v[3]!});
const GENERATED_MARKET:HeadCoach[]=names.map((name,i)=>({
  id:'coach-market-'+i,name,style:style[i]!,source:'market',skills:skills(packs[i]!),fee:[8400,8600,8000,7900][i]!,
}));
export const canonicalCoachClub=(id:string)=>id.replace(/^hist-\d{4}:/,'');
type Profile = { name:string;country:string };
type Binding = { profile:number;asOf:string;source:string };
const profiles:Record<string,Profile> = catalog.profiles;
const seasons:Record<string,Record<string,Binding>> = catalog.seasons;
const archetypes:Record<string,number>={muggle:0,alecks:1,termi:0,solo:2,neilzinho:1,joshrt:0,kaplan:3,potter:1,mini:0,milan:3,engh:0,after:2};
function verifiedCoach(profileId:number, snapshotYear?:number):HeadCoach {
 const p=profiles[String(profileId)]!;
 const n=seedWord(String(profileId));
 const i=archetypes[p.name.toLowerCase()]??n%4;
 // Staff style and ratings are explicitly game tuning, not rankings asserted by the source.
 const ratings=packs[i]!.map(score=>snapshotYear?72+Math.round((score-72)*.45):score);
 return {id:'coach-vct:'+profileId,name:p.name,nationality:normalizeCountryRegion(p.country),profileId,
  ...(snapshotYear?{snapshotYear}:{}),style:style[i]!,skills:skills(ratings),source:'verified',fee:9400+n%1700};
}
export const COACH_MARKET:HeadCoach[]=[...GENERATED_MARKET,...catalog.market.map(id=>verifiedCoach(id))];

export function defaultHeadCoach(team:Pick<Team,'id'|'shortName'>&Partial<Pick<Team,'region'>>,year?:number,used?:Set<string>):HeadCoach {
 const snapshotYear=year??Number(/^hist-(20[0-9]{2}):/.exec(team.id)?.[1]??2026);
 const binding=seasons[String(snapshotYear)]?.[canonicalCoachClub(team.id)];
 if(binding)return verifiedCoach(binding.profile,snapshotYear);
 const key=canonicalCoachClub(team.id), n=seedWord(key);
 const name=proRegenId(team.region??'Pacific','coach/'+snapshotYear+'/'+key,used??reservedProIds()).handle;
 return {id:'coach-default:'+key,name,style:style[n%4]!,source:'default',fee:0,
  skills:skills([72,72,72,72])};
}
export function normalizeHeadCoach(raw:unknown):HeadCoach|undefined {
 if(!raw||typeof raw!=='object')return;
 const c=raw as Partial<HeadCoach>;
 const v=c.skills;
 if(typeof c.id!=='string'||!/^[\w.:-]{1,120}$/.test(c.id)||typeof c.name!=='string'||!c.name.trim()||c.name.length>60||
  !style.includes(c.style!)||!['default','market','retired','verified'].includes(c.source!)||!Number.isInteger(c.fee)||c.fee!<0||c.fee!>30000||
  !v||!COACH_SKILLS.every(k=>Number.isInteger(v[k])&&v[k]>=50&&v[k]<=95))return;
 return {id:c.id,name:c.name,style:c.style!,source:c.source!,fee:c.fee!,
  skills:{bp:v.bp,timeout:v.timeout,training:v.training,locker:v.locker},
  ...(Number.isInteger(c.profileId)&&c.profileId!>0&&c.profileId!<1000000?{profileId:c.profileId}:{}),
  ...(Number.isInteger(c.snapshotYear)&&c.snapshotYear!>=2024&&c.snapshotYear!<=2026?{snapshotYear:c.snapshotYear}:{}),
  ...(typeof c.nationality==='string'&&c.nationality.trim()&&c.nationality.length<=60?{nationality:normalizeCountryRegion(c.nationality)}:{})};
}
export function coachFor(team:Team):HeadCoach|null {
 return team.headCoach===null?null:team.headCoach??defaultHeadCoach(team);
}
export function coachSkill(team:Team,skill:CoachSkill){
 // Existing/AI-club staff preserve the established competitive baseline until a negotiated upgrade.
 return team.headCoach?.skills[skill]??72;
}
export function coachVctUtility(team:Team,edge:number){
 const skill=coachSkill(team,'bp');
 return edge + (skill-72)*.032*(edge>=0?1:.45);
}
export function retiredCoach(p:Player):HeadCoach {
 const key=p.id.split(':p:').at(-1)!.replace(/[^\w.:-]/g,'').slice(0,85), cap=(n:number)=>Math.min(93,Math.max(56,Math.round(n)));
 return {id:'coach-retired:'+key,name:p.handle,nationality:normalizeCountryRegion(p.nationality),style:p.isIgl?'应变':'培养',source:'retired',fee:5800,
   skills:{bp:cap((p.gameSense+p.utility)*.51),timeout:cap((p.composure+p.clutch)*.51+Number(!!p.isIgl)*5),
     training:cap((p.utility+p.gameSense)*.49+3),locker:cap(p.composure*.95+7)}};
}
