import { expect,it,vi } from 'vitest'
import { MatchSimulator } from '../engine/SimulationLoop'
import { createRelay } from './Broadcast'
import { fixture } from './cup'
import { bonds } from './club'
import { play } from './sound'

vi.mock('./sound',()=>({play:vi.fn(),silence:vi.fn()}))
it('4 倍及 2 倍固定步共用一个位置，升级不叠音、静音、快算清空、恢复不重播，士气只一次',()=>{
  vi.stubGlobal('window',globalThis)
  vi.stubGlobal('document',{hidden:false})
  vi.useFakeTimers()
  try{
    const m=fixture('test',2,bonds[0]!.ids,'seoul')
    const f=new MatchSimulator({matchId:m.id,teamA:m.teamA,teamB:m.teamB,bestOf:3}).getSnapshot()
    const display=vi.fn()
    let record:Record<string,number>={}
    let item={key:'round-1',card:'24首尔ZmjjKK',player:'id',rank:1 as 1|2|3,expires:2000}
    const make=()=>createRelay(()=>item,3,true,false,record,display,r=>{record=r;return true})
    const relay=make()
    for(const rank of [1,2,3] as const){
      item={...item,rank}
      for(let i=0;i<40;i++)relay.observe(f,'live')
    }
    expect(display).toHaveBeenCalledTimes(3)
    expect(play).toHaveBeenCalledTimes(1)
    relay.observe(f,'skip')
    expect(display).toHaveBeenLastCalledWith(undefined)
    const resumed=make()
    resumed.observe(f,'live')
    expect(display).toHaveBeenCalledTimes(4)
    resumed.mute(true)
    vi.advanceTimersByTime(1200)
    item={...item,key:'round-2'}
    resumed.observe(f,'live')
    expect(play).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(801)
    expect(display).toHaveBeenLastCalledWith(undefined)
    f.bo3.currentMapIndex=2
    for(let i=0;i<2;i++){
      const morale=createRelay(()=>undefined,3,true,false,record,display,r=>{record=r;return true})
      morale.observe(f,'live')
      morale.dispose()
    }
    expect(play).toHaveBeenCalledTimes(2)
    expect(record.morale).toBe(1)
  }finally{vi.useRealTimers();vi.unstubAllGlobals()}
})
