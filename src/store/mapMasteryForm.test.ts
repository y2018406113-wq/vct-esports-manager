import { describe, expect, it } from 'vitest';
import { TEAMS_BY_ID } from '../data';
import { advanceMapMastery, recordMapUse, masteryCondition, seasonMapMasteryTeams, trainedMasteryGain } from './mapMasteryForm';

const team = {...TEAMS_BY_ID.xlg!, mapMastery:{...TEAMS_BY_ID.xlg!.mapMastery,bind:92,haven:79,lotus:86}};
const practice = new Map([['haven',1]] as const);

describe('career map form',()=>{
  it.each([['relaxed',92,92],['standard',90,55],['hardcore',88,45]] as const)
    ('leaves the first unused cycle alone, then applies the %s rate and floor',(level,second,floor)=>{
    const first=advanceMapMastery(team,practice,level);
    expect(first.mapMastery.bind).toBe(92);
    expect(first.mapMastery.haven).toBe(80);
    let next=advanceMapMastery(first,practice,level);
    expect(next.mapMastery.bind).toBe(second);
    expect(next.mapMasteryIdle?.haven).toBe(0);
    for(let i=0;i<40;i++) next=advanceMapMastery(next,practice,level);
    expect(next.mapMastery.bind).toBe(floor);
  });

  it('diminishes at 80 and 90, and reactivates a practiced map without subtracting decay',()=>{
    expect(trainedMasteryGain(team,'haven',1)).toBe(1);
    expect(trainedMasteryGain(team,'lotus',1)).toBe(.5);
    expect(trainedMasteryGain(team,'bind',1)).toBe(.25);
    const stale={...team,mapMasteryIdle:{bind:2}};
    expect(trainedMasteryGain(stale,'bind',1)).toBe(.1);
    expect(masteryCondition(stale,'bind')).toBe('STALE_DECAY');
    const focused=advanceMapMastery(stale,new Map([['bind',.1]]));
    expect(focused.mapMastery.bind).toBe(92.1);
    expect(masteryCondition(focused,'bind')).toBe('HOT');
  });

  it.each([['relaxed',92,50],['standard',89,53.3],['hardcore',87,55.5]] as const)
    ('regresses both clubs toward baseline on %s rollover',(level,strong,weak)=>{
    const rival={...team,id:'rival',mapMastery:{...team.mapMastery,bind:50}};
    const next=seasonMapMasteryTeams({[team.id]:team,rival},level);
    expect(next[team.id]?.mapMastery.bind).toBe(strong);
    expect(next.rival?.mapMastery.bind).toBe(weak);
    expect(next[team.id]?.mapMasteryIdle).toEqual({});
    expect(team.mapMastery.bind).toBe(92);
  });
});
it('repeatedly maintaining four maps leaves the rest behind rather than maxing the entire pool',()=>{
  let current = {...team,mapMastery:{...team.mapMastery,bind:87,haven:87,lotus:87,ascent:87}};
  const priorities=[['bind','haven'],['lotus','ascent']] as const;
  for(let n=0;n<20;n++){
    const selection=priorities[n%2]!;
    current=recordMapUse(current,new Map(selection.map(id=>[id,trainedMasteryGain(current,id,1)])),false);
    current=recordMapUse(current,new Map(),true);
  }
  expect(['bind','haven','lotus','ascent'].map(id=>current.mapMastery[id as 'bind'])).toEqual([91,91,91,91]);
  expect(Object.values(current.mapMastery).filter(x=>x>=85)).toHaveLength(4);
});
it.each([['relaxed',92],['standard',90],['hardcore',88]] as const)('ages only on complete %s maintenance blocks',(level,stale)=>{
  let current=recordMapUse(team,practice,false,level);
  current=recordMapUse(current,practice,false,level);
  expect(current.mapMasteryIdle?.bind).toBeUndefined();
  for(let i=0;i<3;i++) current=recordMapUse(current,practice,true,level);
  expect(current.mapMastery.bind).toBe(92);
  expect(current.mapMasteryIdle?.bind).toBe(1);
  current=recordMapUse(current,practice,true,level);
  expect(current.mapMastery.bind).toBe(stale);
  expect(current.mapMastery.haven).toBe(85);
});
