import { expect,it } from 'vitest'
import { initial,read,commit,strongestSquad,place,buildUltimateTeamMatchPayload,type Club } from './club'
import { restoreTrialSquad,startThemeTrial,isValidLineup } from './challenges'
import { peaks,MAX_XP,fuse,fusionTier,peakFusionTiers,trained } from './development'
import { pool } from './pool'

function storage(c:Club){
  let raw=JSON.stringify(c)
  return {getItem:()=>raw,setItem:(_:string,s:string)=>{raw=s}} as unknown as Storage
}
const full:Club={...initial(),owned:Object.fromEntries(pool.map(p=>[p.id,2])),peaksOwned:peaks.map(p=>p.id),
  training:Object.fromEntries(pool.map(p=>[p.id,{xp:MAX_XP,path:'strike' as const}]))}

it('空阵、手选、全满自动编队、试阵、还原和旧档均遵守单人多巅峰放开与严格同名互斥',()=>{
  const empty=initial()
  expect(strongestSquad(empty)).toBe(empty)
  const first=place(full,0,'巅峰Demon1')
  expect(place(first,1,'23洛杉矶Demon1')).toBe(first)
  expect(place(first,1,'巅峰aspas').squad.slice(0,2)).toEqual(['巅峰Demon1','巅峰aspas'])
  const best=strongestSquad(full)
  expect(buildUltimateTeamMatchPayload(best)).not.toBeNull()
  expect(best.squad.filter(id=>id.startsWith('巅峰'))).toHaveLength(3)
  expect(startThemeTrial(best,'youth_storm','tokyo')).toBe(best)
  const trial=startThemeTrial(best,'youth_storm','cn')
  expect(trial.trialBackup?.squad).toEqual(best.squad)
  expect(isValidLineup(trial.squad,'cn')).toBe(true)
  expect(strongestSquad(trial)).toBe(trial)
  expect(restoreTrialSquad(read(storage(trial))).squad).toEqual(best.squad)
  const squad=['巅峰Demon1','巅峰aspas','23洛杉矶Demon1','Life','Life','Less']
  const dirty={...trial,squad,trialBackup:{...trial.trialBackup!,squad}}
  const clean=['巅峰Demon1','巅峰aspas','','Life','']
  expect(read(storage(dirty)).squad).toEqual(clean)
  expect(restoreTrialSquad(dirty).squad).toEqual(clean)
  expect(read(storage(dirty)).trialBackup?.squad).toEqual(clean)
})

it('按培养后总评选择最强不同选手，放开多巅峰后优先上阵高分巅峰且严格同名互斥',()=>{
  const owned=Object.fromEntries(['23洛杉矶Demon1','Life','Less','Biank','leaf'].map(id=>[id,1]))
  const c={...full,owned,peaksOwned:['巅峰Demon1','巅峰aspas']}
  const picked=strongestSquad(c).squad
  expect(picked).toContain('巅峰aspas')
  expect(picked).toContain('巅峰Demon1')
  expect(picked).not.toContain('23洛杉矶Demon1')
})

it('直出不得重复融合，下一张仍从首档递进',()=>{
  const c={...full,peak:'巅峰Demon1',peaksOwned:['巅峰Demon1'],played:60,wins:35,laPlusWins:15,shards:180}
  expect(fuse(c,'巅峰Demon1')).toBe(c)
  expect(fusionTier(c)).toEqual(peakFusionTiers[0])
  const n=fuse(c,'巅峰aspas')
  expect(n.peaksFused).toEqual(['巅峰aspas'])
  expect(n.shards).toBe(0)
  expect(fusionTier(n)).toEqual(peakFusionTiers[1])
})

it.each(['1','2','2.1','2.2','2.3'])('Beta %s 合成档升级、二次读写保持有效权益',version=>{
  const v1=version==='1',v23=version==='2.3'
  const c:Club={...initial(),revision:17,titles:2,unlocked:2,earned:['首尔之巅'],owned:{Life:3},
    locked:['Life'],squad:['Life','','','',''],progress:{cycle:2,clutch:1,demon:1,king:0},
    trainingVersion:v23?3:version==='2'||v1?undefined:2,
    peaksOwned:v23?['巅峰Demon1']:undefined,peaksFused:v23?[]:undefined,
    ...(v1?{poolVersion:'ut-beta-20261227-v1',economyVersion:1}:
      {played:62,wins:36,shards:81,peak:'巅峰Demon1',training:{Life:{xp:v23?MAX_XP:600,path:'strike',boost:30}}})}
  const store=storage(c),next=read(store)
  for(const k of ['owned','stock','locked','squad','progress','earned','titles','unlocked'] as const)expect(next[k]).toEqual(c[k])
  if(!v1){
    expect(next).toMatchObject({played:62,wins:36,shards:81,training:{Life:{xp:MAX_XP,path:'strike',boost:30}},peaksOwned:['巅峰Demon1'],peaksFused:v23?[]:['巅峰Demon1']})
    expect(trained('Life',next.training).ovr).toBeGreaterThanOrEqual(trained('Life').ovr)
  }
  expect(commit(store,next,next)).toEqual(read(store))
})
