import { reconcileCohesion } from './lineupCohesion';
import { AGENTS_BY_ID } from '../data/agents';
import { APP_VERSION } from '../data/changelog';
import { parseHistoricalYear } from '../data/eras/historicalSeasons';
import { MAPS_BY_ID } from '../data/maps';
import { legalMapLineup, resolveMapTeam, validDraftAgents } from '../engine/MapLineups';
import { playerKey } from '../utils/playerKey';
import type { CareerPhase, MapId, Player, SiteId, Team, TeamTacticCommand } from '../types';
import type { ScrimPlan } from './scrims';
import type { CareerState } from './useCareerStore';

export const LAB_KEEP=6;
export const LAB_CALLS = {DEFAULT:'默认控图',AGGRO_INFO:'主动拿信息',FAKE_ROTATE:'假打后转点',
  EXECUTE_A:'快打 A 点',EXECUTE_B:'快打 B 点',EXECUTE_C:'快打 C 点'} as const;
export type LabCall=keyof typeof LAB_CALLS & TeamTacticCommand;
export type LabArm={ids:string[];agents:Record<string,string>;call:LabCall};
export type LabRequest={token:string;partnerId:string;map:MapId;start:'attack'|'defense';arms:LabArm[]};
export type LabPlayer=[id:string,handle:string,agent:string,adr:number,fk:number,kills:number,deaths:number];
export type LabScore={score:[number,number];attack:[wins:number,rounds:number];openings:[wins:number,rounds:number];
  eco:[wins:number,rounds:number];players:LabPlayer[];enemy:string[];plants:SiteId[]};
export interface LabReport {
  key:string; patch:string; year:number; phase:CareerPhase; week:number; club:string; foe:string; foeName:string;
  fixture:string; map:MapId; foeSignature:string; start:LabRequest['start']; arms:LabArm[]; results:LabScore[];
}

const exists=(o:object,k:string)=>Object.prototype.hasOwnProperty.call(o,k);
const playerString=(v:unknown):v is string=>typeof v==='string'&&v.length>0&&v.length<=500;
const integer=(v:unknown,min:number,max:number):v is number=>typeof v==='number'&&Number.isInteger(v)&&v>=min&&v<=max;
const plain=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const values=(v:unknown,n:number,p:(x:unknown)=>boolean):v is unknown[]=>Array.isArray(v)&&v.length===n&&v.every(p);
const agent=(v:unknown)=>typeof v==='string'&&exists(AGENTS_BY_ID,v);
const knownCall=(v:unknown):v is LabCall=>typeof v==='string'&&exists(LAB_CALLS,v);
const pair=(v:unknown):v is [number,number]=>values(v,2,x=>integer(x,0,70));

export function savedLabReports(value:unknown):LabReport[] {
  if(!Array.isArray(value))return [];
  return value.slice(-LAB_KEEP).filter((r):r is LabReport=>{
    if(!plain(r)||!['key','patch','phase','club','foe','foeName','fixture','map','foeSignature'].every(k=>playerString(r[k]))||
        !exists(MAPS_BY_ID,r.map as string)||!integer(r.year,2024,9999)||!integer(r.week,0,10000)||
        !['attack','defense'].includes(r.start as string)||!Array.isArray(r.arms)||!Array.isArray(r.results)||
        !integer(r.arms.length,1,2)||r.results.length!==r.arms.length)return false;
    return r.arms.every(a=>plain(a)&&values(a.ids,5,playerString)&&new Set(a.ids).size===5&&plain(a.agents)&&
        Object.keys(a.agents).length===5&&a.ids.every(id=>agent((a.agents as Record<string,unknown>)[id as string]))&&
        new Set(Object.values(a.agents)).size===5&&knownCall(a.call)) &&
      r.results.every(s=>plain(s)&&pair(s.score)&&s.score[0]!==s.score[1]&&pair(s.attack)&&s.attack[0]<=s.attack[1]&&
        pair(s.eco)&&s.eco[0]<=s.eco[1]&&pair(s.openings)&&s.openings[0]<=s.openings[1]&&
        values(s.enemy,5,agent)&&Array.isArray(s.plants)&&s.plants.length<=3&&s.plants.every(x=>x==='A'||x==='B'||x==='C')&&
        values(s.players,5,p=>Array.isArray(p)&&p.length===7&&playerString(p[0])&&playerString(p[1])&&agent(p[2])&&
          typeof p[3]==='number'&&Number.isFinite(p[3])&&p[3]>=0&&p[3]<=1200&&p.slice(4).every(x=>integer(x,0,400))));
  });
}

function foeSignature(t:Team){
  const text=t.roster.map(p=>p.id+':'+p.agentPool.join(',')).sort().join('|');
  let hash=2166136261;
  for(let i=0;i<text.length;i++)hash=Math.imul(hash^text.charCodeAt(i),16777619);
  return (hash>>>0).toString(16);
}

export function labRoster(team:Team,youth:readonly Player[],ids:readonly string[]):Team|undefined {
  if(ids.length!==5 || new Set(ids.map(id=>playerKey({id}))).size!==5)return;
  const all=[...team.roster,...(team.reserves??[]),...youth.filter(p=>p.teamId===team.id)];
  const roster=ids.map(id=>all.find(p=>p.id===id));
  if(!roster.every((p):p is Player=>!!p&&p.teamId===team.id))return;
  return reconcileCohesion(team,{...team,roster,reserves:[]});
}

/** Tier-two teams can still invite eligible VCT first teams from the same season. */
export function labPartners(state:CareerState,plan:ScrimPlan) {
  const all=new Map(plan.partners.map(t=>[t.id,t]));
  const era=parseHistoricalYear(plan.team.id);
  for(const t of Object.values(state.teams)){
    if(t.id!==plan.team.id&&parseHistoricalYear(t.id)===era&&t.roster.length===5&&
       t.roster.every(p=>Number.isFinite(p.rating))&&t.mapMastery)all.set(t.id,t);
  }
  return [...all.values()];
}

export function planLab(state:CareerState,plan:ScrimPlan,r:LabRequest) {
  const foe=labPartners(state,plan).find(t=>t.id===r.partnerId),map=MAPS_BY_ID[r.map];
  if(!foe||!map||map.scoreOnly||!plan.maps.includes(r.map)||r.token!==plan.token||
     !Array.isArray(r.arms)||!integer(r.arms.length,1,2)||state.scrimQuota.remainingThisWeek<r.arms.length||
     (r.start!=='attack'&&r.start!=='defense'))return;
  if(r.arms.length===2){
    const [a,b]=r.arms;
    if(a&&b&&a.ids.join('|')===b.ids.join('|')&&a.call===b.call&&a.ids.every(id=>a.agents[id]===b.agents[id]))return;
  }
  const teams=r.arms.map(a=>labRoster(plan.team,state.youthAcademy.players,a.ids));
  if(teams.some((t,i)=>!t||!validDraftAgents(t,r.arms[i]?.agents)||!knownCall(r.arms[i]?.call)||
      (r.arms[i]?.call==='EXECUTE_C'&&!map.sites.includes('C'))||
      (r.start==='defense'&&r.arms[i]?.call!=='DEFAULT'&&r.arms[i]?.call!=='AGGRO_INFO')))return;
  const seed=JSON.stringify(['scrim-lab',plan.token,r.partnerId,r.map,r.start,foeSignature(foe)]);
  const header={key:['lab',state.seasonYear,state.phase,state.currentWeek,state.scrimQuota.remainingThisWeek,plan.fixture.id].join(':'),
    patch:APP_VERSION,year:state.seasonYear,phase:state.phase,week:state.currentWeek,foe:foe.id,foeName:foe.shortName,
    club:plan.team.id,fixture:plan.fixture.id,map:r.map,foeSignature:foeSignature(foe),start:r.start,arms:r.arms};
  return {seed,foe,teams:teams as Team[],header};
}

export function labIntel(history:readonly LabReport[],s:Pick<CareerState,'seasonYear'|'phase'|'currentWeek'>,club:Team,foe:Team,
    fixture:string|undefined,map:MapId|undefined):LabReport|undefined {
  if(!Array.isArray(history))return;
  const rows:readonly LabReport[]=history;
  const sig=foeSignature(foe);
  return rows.slice(-LAB_KEEP).reverse().find(r=>r.year===s.seasonYear&&r.phase===s.phase&&r.patch===APP_VERSION&&
    r.club===club.id&&r.foe===foe.id&&r.foeSignature===sig&&(!map||r.map===map)&&
    r.fixture===fixture&&s.currentWeek>=r.week&&s.currentWeek-r.week<=2);
}

export function legalLabAdoption(team:Team,arm:LabArm){
  const same=team.roster.every((p,i)=>p.id===arm.ids[i]);
  if(!same&&!legalMapLineup(team,arm.ids))return;
  const selected=resolveMapTeam(team,same?undefined:arm.ids);
  if(!validDraftAgents(selected,arm.agents))return;
  return { ids:same?undefined:[...arm.ids], agents:{...arm.agents}, call:arm.call };
}
