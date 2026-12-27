import { describe,expect,it } from 'vitest'
import { byGrade,cards,draw,packKeys,packs,pool,regions } from './pool'
import { darkMatter,edition,pinnacle } from './development'
import { activeBonds, atRisk, bonds,buildUltimateTeamMatchPayload,canPick, challenges, choices,commit,initial,key,openPack,place,read,solve,stageOf,submit } from './club'

function seeded(seed:number){
  return ()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
}
const full=(copies=1):ReturnType<typeof initial>=>({...initial(),played:45,owned:Object.fromEntries(pool.map(p=>[p.id,copies]))})
describe('传奇典藏',()=>{
  it('四区、分档、卡面与实拍清单',()=>{
    expect(Object.keys(cards)).toHaveLength(96)
    expect(regions.map(r=>pool.filter(p=>p.region===r).length)).toEqual([24,24,24,24])
    expect(Object.values(byGrade).map(a=>a.length)).toEqual([32,24,22,18])
    expect(byGrade.S.every(p=>p.image && p.event)).toBe(true)
    expect(pool.every(p=>p.trait.length>=4 && p.trait.length<=6)).toBe(true)
  })
  it.each(packKeys)('%s 整包概率、巅峰直出统计、三卡保底、最高分先出、主题加权、专属锁定',pack=>{
    const p=packs[pack],rand=seeded(1234)
    const N=100000
    let dm=0,pk=0,s=0,gold=0,theme=0
    for(let i=0;i<N;i++){
      const ids=draw(pack,rand)
      const a=ids.map(id=>edition(id)!)
      const hero=a[0]!
      if(a.length!==3 || a.slice(1).some(c=>c.grade!=='R'&&c.grade!=='SR') || hero.ovr<(p.gold>=0.5?88:80) ||
        ('target' in p && p.target!==hero.id)) throw Error(pack)
      if(darkMatter(hero.id)){
        dm++
      }else if(pinnacle(hero.id)){
        pk++
      }else if(hero.grade==='S'){
        s++
        if('event' in p && p.event===hero.event)theme++
      }else if(hero.grade==='SSR')gold++
    }
    if(p.dark===0)expect(dm).toBe(0)
    else expect(Math.abs(dm/N-p.dark)).toBeLessThan(.0015)
    if(p.peak===0)expect(pk).toBe(0)
    else expect(Math.abs(pk/N-p.peak)).toBeLessThan(.0009)
    expect(Math.abs(s/N-p.s)).toBeLessThan(.006)
    expect(Math.abs(gold/N-p.gold)).toBeLessThan(.006)
    if('event' in p)expect(theme/s).toBeGreaterThan(.79)
  })
  it('开包一次落盘，刷新恢复，过期写入拒绝',()=>{
    const data=new Map<string,string>()
    const store={getItem:(k:string)=>data.get(k),setItem:(k:string,v:string)=>data.set(k,v)} as unknown as Storage
    const c=read(store)
    expect(c.stock).toEqual({basic:3,league:2})
    c.stock.gold=1
    const n=commit(store,c,openPack(c,'gold',()=>0.05))
    expect(n.result!.duplicates).toEqual([false,false,true])
    expect(read(store)).toEqual(n)
    expect(openPack(n,'gold')).toBe(n)
    expect(()=>commit(store,c,n)).toThrow()
    expect([...data.keys()]).toEqual([key])
  })
  it('循环只吃多余份数，锁卡和首发在填入及提交都受保护',()=>{
    const c=full(), id='Life', ids=Array(5).fill(id)
    const s=stageOf(c,'cycle')!
    c.owned[id]=5
    expect(submit(c,'cycle',0,ids)).toBe(c)
    c.owned[id]=6
    for(const k of ['squad','locked'] as const){
      const safe={...c,[k]:[id]}
      expect(solve(safe,s)).toEqual([])
      expect(canPick(safe,s,[],id)).toBe(false)
      expect(submit(safe,'cycle',0,ids)).toBe(safe)
    }
    const n=submit(c,'cycle',0,solve(c,s))
    expect(n.owned[id]).toBe(1)
    expect(n.stock.gold).toBe(1)
    expect(submit(n,'cycle',0,ids)).toBe(n)
  })
  it('三阶段条件、唯一金卡禁止消耗与一次性专属发奖',()=>{
    for(const q of ['demon','king'] as const){
      let c:ReturnType<typeof initial>=full(2)
      for(let i=0;i<3;i++){
        const s=stageOf(c,q)!
        const ids=solve(c,s)
        expect(ids).toHaveLength(5)
        expect(submit(c,q,i,['Life','Jinggg','Boo','Laz','Zest'])).toBe(c)
        if(i===2){
          const one={...c,owned:full().owned}
          expect(atRisk(one,ids).length).toBeGreaterThan(0)
          expect(submit(one,q,i,ids,undefined,true)).toBe(one)
        }
        c=submit(c,q,i,ids,undefined,true)
        expect(c.progress[q]).toBe(i+1)
        expect(submit(c,q,i,ids,undefined,true)).toBe(c)
        expect(c.owned[ids[0]!]).toBe(1)
      }
      expect(c.stock[q]).toBe(1)
      expect(openPack(c,q).result!.ids[0]).toBe(packs[q].target)
    }
  })
  it('首发互斥及六组可组建，激活记录永久保留',()=>{
    const c=place(full(),0,'24首尔ZmjjKK')
    expect(place(c,1,'23东京ZmjjKK')).toBe(c)
    for(const b of bonds.slice(0,6)){
      const ids=b.ids.length?b.ids.slice(0,b.ids.length===3?2:5):['Life','whzy','aspas','FengF','Dep'].map(name=>pool.find(p=>p.name===name)!.id)
      const n=ids.reduce((a,id,i)=>place(a,i,id),full())
      expect(n.earned).toContain(b.name)
      expect(place(n,0,'').earned).toContain(b.name)
      if(ids.length===5)expect(buildUltimateTeamMatchPayload(n)!.lineup).toHaveLength(5)
    }
    expect(activeBonds(['23东京ZmjjKK','22雷克雅未克yay'])).toContain('中路禁行区')
  })
  it('智能填充回溯补足队数，优先重复，保护最后一张和手动锁卡',()=>{
    const c=full()
    const cheap=['mada','bang','leaf','trent','Less']
    cheap.forEach(id=>c.owned[id]=2)
    expect(solve(c,stageOf(c,'demon')!).sort()).toEqual(cheap.sort())
    Object.assign(c.owned,full(2).owned)
    c.progress.demon=1
    const guns=stageOf(c,'demon')!
    const picked=solve(c,guns)
    expect(new Set(picked.map(id=>cards[id]!.team)).size).toBeGreaterThanOrEqual(3)
    c.locked.push(picked[0]!)
    expect(submit(c,'demon',1,picked,undefined,true)).toBe(c)
    expect(solve(c,guns)).not.toContain(picked[0])
    c.progress.demon=2
    const gold=solve(c,stageOf(c,'demon')!)
    expect(gold.some(id=>cards[id]!.grade==='S')).toBe(false)
  })
  it('拒绝错误二选一和重复发奖，首发同版本副本也受保护',()=>{
    const c=full(2)
    c.progress.clutch=1
    const s=stageOf(c,'clutch')!
    const ids=solve(c,s)
    expect(submit(c,'clutch',1,ids,'Life',true)).toBe(c)
    const n=submit(c,'clutch',1,ids,choices[1],true)
    expect(n.owned[choices[1]!]).toBe(3)
    expect(submit(n,'clutch',1,ids,choices[0],true)).toBe(n)
    expect(canPick(place(n,0,choices[1]!),s,[],choices[1]!)).toBe(false)
  })
  it('旧档首赠 6 包和追加 2 包均不能跳过完赛条件兑换二选一',()=>{
    const rand=seeded(711)
    let six=0,eight=0,safeSix=0,safeEight=0
    for(let i=0;i<5000;i++){
      const c=initial()
      const tryClutch=(protect=false)=>{
        let n=protect ? {...c,locked:Object.keys(c.owned).filter(id=>cards[id]!.ovr>=88)} : c
        for(const s of challenges.clutch.stages){
          const ids=solve(n,s)
          if(!ids.length)return false
          n=submit(n,'clutch',n.progress.clutch,ids,choices[i%2],true)
        }
        return n.progress.clutch===2
      }
      for(const pack of ['league','league','league','gold','gold','seoul','league','league'] as const){
        for(const id of draw(pack,rand))if(cards[id])c.owned[id]=(c.owned[id]||0)+1
        if(pack==='seoul' && tryClutch())six++
        if(pack==='seoul' && tryClutch(true))safeSix++
      }
      if(tryClutch())eight++
      if(tryClutch(true))safeEight++
    }
    console.log('6/8 包',six,eight,'/5000','锁定所有金卡',safeSix,safeEight)
    expect([six,eight,safeSix,safeEight]).toEqual([0,0,0,0])
  },30000)
})
