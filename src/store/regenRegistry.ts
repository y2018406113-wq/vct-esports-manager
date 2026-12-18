import { reservedProIds } from '../data/proRegenIds';
import type { Player, Team } from '../types';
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

export function careerRegenIds(s:Partial<CareerState>={}, extra:readonly Player[]=[]){
  const pool=reservedProIds();
  for(const id of s.regenIds??[])add(pool,id);
  currentNames(s,pool);
  for(const p of extra)add(pool,p.handle);
  // Old snapshots predate the registry. Recorded names are still reservations.
  for(const r of Object.values(s.matchReports??{}))for(const row of r.players)add(pool,row[1]);
  for(const r of Object.values(s.challengers?.regions??{}))
    for(const report of Object.values(r.reports))for(const row of report.players)add(pool,row[1]);
  for(const p of s.seasonReview?.players??[])add(pool,p.handle);
  return pool;
}

export const readRegenIds=(raw:unknown):string[]=>
  Array.isArray(raw)?[...new Set(raw.filter((x):x is string=>typeof x==='string'&&/^[a-z][a-z0-9-]{2,9}$/i.test(x))
    .map(x=>x.toLowerCase()))].sort():[];

// Save reservations for released prospects and staff even when no match or honor was recorded.
export function rememberRegenIds(before:Partial<CareerState>,after:Partial<CareerState>){
  const old=readRegenIds(after.regenIds);
  const pool=new Set(old);
  currentNames(before,pool);
  currentNames(after,pool);
  const baseline=reservedProIds();
  const next=readRegenIds([...pool]).filter(id=>!baseline.has(id));
  return next.length===old.length&&next.every((id,i)=>id===old[i])?after.regenIds:next;
}
