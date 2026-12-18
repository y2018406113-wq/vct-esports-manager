import { reservedProIds } from '../data/proRegenIds';
import type { MatchReport, Player, Team } from '../types';
import type { CareerState } from './useCareerStore';

const add=(pool:Set<string>,s:unknown)=>{if(typeof s==='string'&&s.trim())pool.add(s.trim().toLowerCase());};

function clubNames(t:Team,pool:Set<string>){
  for(const p of [...t.roster,...(t.reserves??[])])add(pool,p.handle);
  add(pool,t.headCoach?.name);
}

function currentNames(s:Partial<CareerState>,pool:Set<string>){
  for(const t of Object.values(s.teams??{}))clubNames(t,pool);
  for(const p of s.freeAgents??[])add(pool,p.handle);
  for(const p of s.youthAcademy?.players??[])add(pool,p.handle);
  for(const r of s.youthAcademy?.reserves??[])add(pool,r.player.handle);
  for(const r of Object.values(s.challengers?.regions??{}))
    for(const entry of Object.values(r.entries))clubNames(entry.team,pool);
  for(const p of Object.values(s.playerHonors?.players??{}))add(pool,p?.handle);
  for(const c of Object.values(s.coachOffice?.retired??{}))add(pool,c.name);
}

// Each immutable report table owns its reservations. Never key by a reusable slot ID.
type Reports = Record<string, MatchReport>;
const reportNames = new WeakMap<Reports, ReadonlySet<string>>();
export function indexReportNames(reports:Reports, names:ReadonlySet<string>){
  reportNames.set(reports,names);
}

// allMatchReports copies the table at rollover and may recover legacy fixtures.
export function inheritReportNames(source:Reports,target:Reports,added:MatchReport[]){
  const names=reportNames.get(source);
  if(!names)return;
  if(!added.length){indexReportNames(target,names);return;}
  const next=new Set(names);
  for(const report of added)for(const row of report.players)add(next,row[1]);
  indexReportNames(target,next);
}

function recordedNames(reports:Reports){
  const existing=reportNames.get(reports);
  if(existing)return existing;
  const names=new Set<string>();
  for(const r of Object.values(reports))for(const row of r.players)add(names,row[1]);
  indexReportNames(reports,names);
  return names;
}

export function appendReport(reports:Reports,key:string,report:MatchReport){
  const next={...reports,[key]:report};
  const old=reportNames.get(reports);
  // A replacement with different players must rebuild; honors only adds awardRoles.
  if(old && (!reports[key] || reports[key].players===report.players)){
    let updated:Set<string>|undefined;
    for(const row of report.players){
      const name=row[1].trim().toLowerCase();
      if(name&&!old.has(name))(updated??=new Set(old)).add(name);
    }
    indexReportNames(next,updated??old);
  }
  return next;
}

export function careerRegenIds(s:Partial<CareerState>={}, extra:readonly Player[]=[]){
  const pool=reservedProIds();
  for(const id of s.regenIds??[])add(pool,id);
  currentNames(s,pool);
  for(const p of extra)add(pool,p.handle);
  // Old snapshots predate the registry. Recorded names are still reservations.
  if(s.matchReports)for(const name of recordedNames(s.matchReports))pool.add(name);
  for(const r of Object.values(s.challengers?.regions??{}))
    for(const name of recordedNames(r.reports))pool.add(name);
  for(const p of s.seasonReview?.players??[])add(pool,p.handle);
  return pool;
}

export const readRegenIds=(raw:unknown):string[]=>
  Array.isArray(raw)?[...new Set(raw.filter((x):x is string=>typeof x==='string'&&/^[a-z][a-z0-9-]{2,9}$/i.test(x))
    .map(x=>x.toLowerCase()))].sort():[];

const registry = new WeakMap<string[],Set<string>>();
let reserved:Set<string>|undefined;

// Save reservations for released prospects and staff even when no match or honor was recorded.
export function rememberRegenIds(before:Partial<CareerState>,after:Partial<CareerState>){
  const ids=after.regenIds;
  const baseline=reserved??=reservedProIds();
  const known=ids && registry.get(ids);
  const old=known??new Set(readRegenIds(ids));
  const pool=new Set<string>();
  currentNames(before,pool);
  currentNames(after,pool);
  const added=[...pool].filter(id=>!old.has(id)&&!baseline.has(id)&&/^[a-z][a-z0-9-]{2,9}$/.test(id));
  if(known&&!added.length)return ids;
  const next=[...old,...added].filter(id=>!baseline.has(id)).sort();
  if(next.length===old.size&&!added.length){
    if(ids)registry.set(ids,old);
    return ids;
  }
  registry.set(next,new Set(next));
  return next;
}
