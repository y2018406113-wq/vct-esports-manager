import { expect,it } from 'vitest'
import { initial,read,commit,key,openPack } from './club'
import { BETA_KEY,BETA_HONORS_KEY,BETA_RESUME_KEY,POOL_VERSION,ECONOMY_VERSION,BETA_SCHEMA } from './version'
it('beta data has its own version, fresh starter packs and no writes to career or old UT',()=>{
  const legacy='{"legacy":"unchanged"}',career='{"career":"unchanged"}'
  const map=new Map([['vct_ut_club_v1',legacy],['vct_ut_duel_honors_v1',legacy],['vct_ut_duel_resume_v1',legacy],['esports-manager-save',career]])
  const store={getItem:(k:string)=>map.get(k)??null,setItem:(k:string,v:string)=>map.set(k,v)} as unknown as Storage
  const fresh=read(store)
  expect(key).toBe(BETA_KEY)
  expect(fresh.poolVersion).toBe(POOL_VERSION)
  expect(fresh.schemaVersion).toBe(BETA_SCHEMA)
  expect(fresh.economyVersion).toBe(ECONOMY_VERSION)
  const next=commit(store,fresh,openPack(fresh,'basic',()=>0.25))
  expect(read(store)).toEqual(next)
  expect(next.stock.basic).toBe(2)
  expect(map.get('vct_ut_club_v1')).toBe(legacy)
  expect(map.get('esports-manager-save')).toBe(career)
  expect(map.has(BETA_HONORS_KEY)).toBe(false)
  expect(map.has(BETA_RESUME_KEY)).toBe(false)
  const bad=JSON.stringify({...initial(),poolVersion:'old'})
  map.set(key,bad)
  expect(()=>read(store)).toThrow('Unsupported beta save version')
  expect(map.get(key)).toBe(bad)
})
