import { writeFileSync } from 'node:fs';
import { afterEach,expect,it } from 'vitest';
import { draftMapLineup } from '../engine/BPEngine';
import { createSeededRng } from '../engine/SeededRng';
import { createSnapshotFromState, getScrimPlan, useCareerStore } from './useCareerStore';
import { labIntel, labPartners, labRoster, legalLabAdoption, planLab, savedLabReports, type LabRequest } from './scrimLab';
import { runScrimLab } from './runScrimLab';
import { exportSaveJson, parseSaveTransfer } from './saveTransfer';

const get=useCareerStore.getState;
afterEach(()=>get().resetStore());

it('runs a real A/B map on the same seed with an academy trial and leaves official score, cash and lineup unchanged', {timeout:65000},async()=>{
  get().startNewCareer('edg','scrim-lab-evidence');
  get().simulateCurrentRound(createSeededRng(3));
  expect(get().academyAction({kind:'scout',region:'CN',role:'Controller'}).ok).toBe(true);
  const before=get(), prep=getScrimPlan(before);
  if('reason' in prep)throw Error(prep.reason);
  const foe=prep.opponent??prep.partners[0]!;
  expect(labPartners(before,prep).some(p=>p.region!==prep.team.region)).toBe(true);
  const map=prep.maps[0]!, ids=prep.team.roster.map(p=>p.id), trial=before.youthAcademy.players.find(p=>p.teamId===prep.team.id)!;
  expect(trial.youth.homegrownClub).toBe(prep.team.id);
  const b=labRoster(prep.team,[trial],[trial.id,...ids.slice(1)])!;
  const req:LabRequest={token:prep.token,partnerId:foe.id,map,start:'attack',
    arms:[{ids,agents:draftMapLineup(prep.team,map),call:'DEFAULT'},
      {ids:b.roster.map(p=>p.id),agents:draftMapLineup(b,map),call:'AGGRO_INFO'}]};
  const job=planLab(before,prep,req)!; expect(job).toBeDefined();
  if(process.env.V460_FIXTURE)writeFileSync(process.env.V460_FIXTURE,await exportSaveJson(createSnapshotFromState(before)!),'utf8');
  const compare=await runScrimLab(job,req,()=>false,undefined,()=>Promise.resolve());
  expect(compare?.results).toHaveLength(2);
  expect(compare?.results[1]!.players.some(p=>p[0]===trial.id&&p[3]>=0)).toBe(true);
  expect(compare?.results[0]!.players.every(p=>p[0]!==trial.id)).toBe(true);
  expect(compare?.results[0]!.enemy).toEqual(compare?.results[1]!.enemy);
  expect(compare?.results.every(r=>r.openings[1]>0 && r.attack[1]>0)).toBe(true);
  expect(await runScrimLab(job,req,()=>true)).toBeUndefined();
  const repeat=await runScrimLab(job,{...req,arms:req.arms.slice(0,1)},()=>false,undefined,()=>Promise.resolve());
  expect(repeat?.results[0]).toEqual(compare?.results[0]);
  expect(get().commitScrimLab(req,compare!)).toBe(true);
  const after=get();
  expect(after.scrimQuota.remainingThisWeek).toBe(before.scrimQuota.remainingThisWeek-2);
  expect(after.scrimQuota.history).toBe(before.scrimQuota.history);
  for(const k of ['teams','clubFinance','matchReports','regularSchedule','stage1Regular','kickoffBrackets','youthAcademy','leagueNews','currentWeek','phase'] as const)
    expect(after[k]).toBe(before[k]);
  expect(get().commitScrimLab(req,compare!)).toBe(false);
  expect(legalLabAdoption(prep.team,req.arms[0]!)).toBeDefined();
  expect(legalLabAdoption(prep.team,req.arms[1]!)).toBeUndefined();
  expect(labIntel(after.scrimQuota.lab!,after,prep.team,foe,prep.fixture.id,map)).toBe(compare);
  expect(labIntel(after.scrimQuota.lab!,{...after,currentWeek:after.currentWeek+3},prep.team,foe,prep.fixture.id,map)).toBeUndefined();
  expect(labIntel(after.scrimQuota.lab!,after,prep.team,{...foe,roster:foe.roster.map((p,i)=>i?p:{...p,id:'changed'})},prep.fixture.id,map)).toBeUndefined();
  expect(labIntel([{...compare!,patch:'v4.3.3'}],after,prep.team,foe,prep.fixture.id,map)).toBeUndefined();
  const loaded=await parseSaveTransfer(await exportSaveJson(createSnapshotFromState(after)!));
  expect(loaded.scrimQuota.lab).toEqual([compare]);
  expect(JSON.stringify(compare).length).toBeLessThan(8000);
  expect(savedLabReports(Array.from({length:50},()=>compare))).toHaveLength(6);
  expect(savedLabReports([{...compare,results:[]}])).toEqual([]);
  if(process.env.V460_RESULT)writeFileSync(process.env.V460_RESULT,JSON.stringify(compare,null,2),'utf8');
  const advanced1=get().simulateMatch(prep.fixture.id,createSeededRng(700));
  useCareerStore.setState(before);
  const advanced2=get().simulateMatch(prep.fixture.id,createSeededRng(700));
  expect(advanced1).not.toBeNull();expect(advanced2).not.toBeNull();
  expect(advanced1?.mapResults).toEqual(advanced2?.mapResults);
  expect(advanced1?.winnerId).toEqual(advanced2?.winnerId);
});
