import { afterEach, expect, it } from 'vitest';
import { proRegenId, reservedProIds, validRegenId } from '../data/proRegenIds';
import { REGION_IDS } from '../data/regions';
import { defaultHeadCoach } from '../engine/HeadCoach';
import { careerRegenIds, rememberRegenIds } from './regenRegistry';
import { createChallengers } from './challengers';
import { draftMarketRookies, rookie } from './playerDevelopment';
import { useCareerStore } from './useCareerStore';
import { saveCareerSnapshot, loadCareerSnapshot } from './storage';
import type { MatchReport } from '../types';

const get=useCareerStore.getState;
afterEach(()=>get().resetStore());

it('generates 200 clean and varied IDs across the four leagues, exactly replayable',()=>{
  const base=reservedProIds();
  expect(base.size).toBeGreaterThan(400);
  expect(base.has('f0rsaken')).toBe(true);
  expect(base.has('muggle')).toBe(true);
  const sample=()=>{
    const used=new Set<string>();
    return Array.from({length:200},(_,i)=>{
      const region=REGION_IDS[i%REGION_IDS.length]!;
      return {region,...proRegenId(region,'v421-acceptance/20261218/'+i,used)};
    });
  };
  const rows=sample(), labels=rows.map(r=>r.handle.toLowerCase());
  expect(sample()).toEqual(rows);
  expect(new Set(labels).size).toBe(200);
  for(const label of labels){
    expect(validRegenId(label)).toBe(true);
    expect(label).not.toMatch(/0[0-9]$/);
    expect(base.has(label)).toBe(false);
  }
  const digits=labels.filter(label=>/\d/.test(label)).length;
  const counts=Object.fromEntries(['leet','short','regional'].map(k=>[k,rows.filter(row=>row.style===k).length]));
  expect(digits).toBeGreaterThanOrEqual(52);
  expect(digits).toBeLessThanOrEqual(80);
  expect(counts.leet).toBeGreaterThanOrEqual(48);
  expect(counts.short).toBeGreaterThanOrEqual(60);
  expect(counts.regional).toBeGreaterThanOrEqual(38);
  expect(rows.some(r=>r.region==='Americas'&&r.style==='regional'&&r.handle.includes('-'))).toBe(true);
  expect(rows.some(r=>r.region==='EMEA'&&r.style==='regional'&&r.handle.includes('-'))).toBe(true);
  expect(rows.some(({handle})=>/^[A-Z]+$/.test(handle))).toBe(true);
  expect(rows.some(({handle})=>/^[a-z0-9-]+$/.test(handle))).toBe(true);
  expect(rows.some(({handle})=>/[A-Z]/.test(handle)&&/[a-z]/.test(handle))).toBe(true);
  console.log('REGEN_ACCEPTANCE '+JSON.stringify({total:rows.length,reserved:base.size,digits,counts,
    examples:REGION_IDS.map(region=>({region,ids:['leet','short','regional'].flatMap((style,index)=>rows.filter(r=>r.region===region&&r.style===style).slice(0,index===0?2:index===1?3:(region==='CN'||region==='Pacific'?3:2)).map(x=>x.handle))}))}));
});

it('skips a case-insensitive collision and rejects inappropriate literals and disguised variants',()=>{
  const original=proRegenId('CN','force-collision',new Set()).handle;
  const used=careerRegenIds({regenIds:[original.toUpperCase()]});
  const next=proRegenId('CN','force-collision',used);
  expect(next.handle.toLowerCase()).not.toBe(original.toLowerCase());
  for(const label of ['Echo02','N4zi','P0rn','B17ch','nMSL','xx','reallylongID','az-','xyz--ab'])
    expect(validRegenId(label),label).toBe(false);
});

it('uses one reserved namespace for actual market rookies, all tiers, archived IDs and coaches',()=>{
  get().startNewCareer('edg','test-v421');
  const s=get(), home=s.teams.edg!;
  const report:MatchReport={id:'archived',year:2024,teamA:home,teamB:home,score:[1,0],maps:[],players:[['archived','HallRegen','A',10]]};
  const used=careerRegenIds({...s,matchReports:{archived:report},regenIds:['formerPros']});
  expect(used.has('hallregen')).toBe(true);
  expect(used.has('formerpros')).toBe(true);
  const sample=[rookie(home,'Controller',2030,1,used),...draftMarketRookies(s.teams,2030,used)];
  const league=createChallengers(2030,[],undefined,used);
  const lower=Object.values(league.regions).flatMap(r=>Object.values(r.entries)).flatMap(e=>e.team.roster);
  const coachA=defaultHeadCoach(home,2030,used), coachB=defaultHeadCoach(s.teams.prx!,2030,used);
  const names=[...sample,...lower].map(p=>p.handle).concat(coachA.name,coachB.name);
  expect(names.length).toBeGreaterThan(160);
  expect(names.every(validRegenId)).toBe(true);
  expect(new Set(names.map(n=>n.toLowerCase())).size).toBe(names.length);
  expect(defaultHeadCoach(home,2024,used).name).toBe('Muggle');
});

it('scouts through the real action, preserves old stored names on reload and keeps removed IDs reserved',async()=>{
  const slot='v421-regen-legacy';
  get().startNewCareer('edg',slot);
  const before=get();
  const oldCover=Object.values(before.challengers!.regions.CN.entries)[0]!.team.roster[0]!;
  expect(validRegenId(oldCover.handle)).toBe(true);
  await get().saveCurrentCareer();
  const old=(await loadCareerSnapshot(slot))!;
  const cover=Object.values(old.challengers!.regions.CN.entries)[0]!.team.roster[0]!;
  cover.handle='Nyx01'; cover.name='Nyx01';
  delete old.regenIds;
  await saveCareerSnapshot(old);
  get().returnToLobby();
  expect(await get().loadCareerFromSlot(slot)).toBe(true);
  const state=get();
  expect(Object.values(state.challengers!.regions.CN.entries)[0]!.team.roster[0]!).toMatchObject({id:cover.id,handle:'Nyx01'});
  expect(get().academyAction({kind:'scout',region:'CN'}).ok).toBe(true);
  const p=get().youthAcademy.players[0]!;
  expect(p).toBeTruthy();
  expect(validRegenId(p.handle)).toBe(true);
  expect(get().regenIds).toContain(p.handle.toLowerCase());
  expect(rememberRegenIds(get(),{...get(),youthAcademy:{...get().youthAcademy,players:[]}}))
    .toContain(p.handle.toLowerCase());
});
