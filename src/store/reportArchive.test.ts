import { afterEach, expect, it } from 'vitest';
import type { MatchReport } from '../types';
import { appendReport, careerRegenIds } from './regenRegistry';
import { inflateBounded, joinSave, splitSave } from './reportArchive';
import { exportSaveJson, parseSaveTransfer } from './saveTransfer';
import { createSnapshotFromState, useCareerStore } from './useCareerStore';

const get=useCareerStore.getState;
afterEach(()=>get().resetStore());

function fixture(id:string,handle:string):MatchReport {
  const team={id:'edg',name:'EDG',shortName:'EDG'};
  return {id,year:2025,score:[2,0],teamA:team,teamB:{...team,id:'te'},
    maps:[['bind',13,2,'quick'],['haven',13,0,'live']],
    players:[['p',handle,'A',28,10,null]],awardRoles:[['p','Flex',false]]};
}

it('isolates report reservations across old pointers, replacement, and the same reused slot',()=>{
  const first={x:fixture('x','AlphaZ9')};
  const names=(matchReports:Record<string,MatchReport>)=>careerRegenIds({activeSlotId:'reuse',matchReports});
  expect(names(first).has('alphaz9')).toBe(true);
  const second=appendReport(first,'y',fixture('y','OtherZ9'));
  expect(names(second).has('otherz9')).toBe(true);
  expect(names(first).has('otherz9')).toBe(false);
  expect(names(appendReport(second,'x',fixture('x','GammaZ9'))).has('alphaz9')).toBe(false);
  expect(names({}).has('alphaz9')).toBe(false);
});

it('reuses sealed blocks, preserves report order and all metrics, and rejects corrupt or missing data',()=>{
  get().startNewCareer('edg','archive-test');
  const snapshot=createSnapshotFromState(get())!;
  snapshot.matchReports=Object.fromEntries(Array.from({length:513},(_,i)=>['2025:'+i,fixture(String(i),'AlphaZ9')]));
  const {body,blocks}=splitSave(snapshot);
  expect(blocks).toHaveLength(1);
  expect(Object.keys(body.matchReports!)).toHaveLength(1);
  const restored=joinSave(body,blocks);
  expect(careerRegenIds({matchReports:restored.matchReports}).has('alphaz9')).toBe(true);
  expect(JSON.stringify(restored)).toEqual(JSON.stringify(snapshot));
  expect(splitSave(restored).blocks[0]).toBe(blocks[0]);
  expect(()=>joinSave(body,[])).toThrow();
  const first=blocks[0]!;
  expect(()=>joinSave(body,[{...first,headers:first.headers+' '}])).toThrow();
  expect(()=>inflateBounded(first.details,first.size-1,first.size)).toThrow();
});

it('checks both the expanded limit and SHA-256 on portable long histories',async()=>{
  get().startNewCareer('edg','large-transfer');
  const save={...createSnapshotFromState(get())!,extension:'x'.repeat(8*1024*1024)};
  const wire=await exportSaveJson(save), packed=JSON.parse(wire);
  expect(packed.version).toBe(2);
  expect(JSON.stringify(await parseSaveTransfer(wire))===JSON.stringify(save)).toBe(true);
  await expect(parseSaveTransfer(JSON.stringify({...packed,size:200_000_000}))).rejects.toThrow();
  await expect(parseSaveTransfer(JSON.stringify({...packed,sha256:'0'.repeat(64)}))).rejects.toThrow();
});
