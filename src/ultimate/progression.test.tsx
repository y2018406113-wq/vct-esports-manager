import {expect,it} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import {Academy} from './Academy'
import {commit,initial,place,read,type Club} from './club'
import {enter} from './cup'
import {cardCap,certify,develop,fuse,MAX_XP,milestones,peaks,preview,specialize,trained} from './development'
import {cards,pool,type Card} from './pool'
import {ultimateRating} from './ratings'

const fields=['aim','gameSense','clutch','utility','composure'] as const
const vector=(p:Card)=>fields.map(k=>p[k])
const paths=['strike','support'] as const
const save=(id:string,xp:number,path?:typeof paths[number]):Club=>({
  ...initial(),
  owned:{[id]:1},
  training:{[id]:{xp,path}},
  played:60,wins:35,awayWins:20,laPlusWins:15,shards:180,
})
const render=(c:Club)=>renderToStaticMarkup(<Academy c={c} save={()=>true} notify={()=>{}} team={()=>{}} cup={()=>{}}/>)
function storage(c:Club){
  let raw=JSON.stringify(c)
  return {getItem:()=>raw,setItem:(_:string,v:string)=>{raw=v}} as unknown as Storage
}

it('全卡逐级、延迟选专精不回落，且受分稀有度封顶约束（含 Alfajer/Leo 保护）',()=>{
  const drops:string[]=[]
  for(const {id} of pool)for(const path of [...paths,undefined]){
    let last=cards[id]!
    const cap=cardCap(cards[id]!)
    for(const xp of milestones){
      const plain=trained(id,{[id]:{xp}})
      const p=trained(id,{[id]:{xp,path:xp>=milestones[1]!?path:undefined}})
      expect(p.ovr).toBe(ultimateRating(p))
      if(p.ovr>cap||p.ovr<last.ovr||p.ovr<plain.ovr||fields.some(k=>p[k]>99||p[k]<last[k]||p[k]<plain[k]))
        drops.push(id+' '+path+' '+xp)
      last=p
    }
  }
  expect(drops).toEqual([])
})

it('60 张卡两条路线在二至四级立即有增益且互异，含原无效协防与 Alfajer/Leo 特殊高分 SSR',()=>{
  const bad:string[]=[]
  for(const {id} of pool)for(const xp of milestones.slice(1)){
    const c=save(id,xp),variants=new Set([vector(trained(id,c.training)).join()])
    for(const path of paths){
      const n=specialize(c,id,path)
      const projection=preview(id,c.training![id]!,path)
      expect(projection.after).toEqual(trained(id,n.training))
      expect(projection.max).toEqual(trained(id,{[id]:{xp:MAX_XP,path}}))
      variants.add(vector(trained(id,n.training)).join())
      expect(specialize(n,id,path==='strike'?'support':'strike')).toBe(n)
    }
    if(variants.size!==3)bad.push(id+' '+xp)
  }
  expect(bad).toEqual([])
})

it('实际选择预览与锁定后面板一致，未满级按当前值对照',()=>{
  const c=save('Life',milestones[1]!)
  const next=specialize(c,'Life','strike')
  const before=trained('Life',c.training),after=trained('Life',next.training)
  expect(render(c)).toContain('枪法 '+before.aim+'→'+after.aim+' (+'+(after.aim-before.aim)+')')
  expect(render(next)).toContain('下一级')
  expect(render(save('23洛杉矶Demon1',MAX_XP))).toContain('总评已达本稀有度上限')
})

it('旧档（v1/v2）保留已选专精、等级、重复权益、收藏、出战快照与巅峰无损迁移',()=>{
  const id='24首尔Smoggy',squad=[id,'Biank','Karon','Less','leaf']
  const baseV1={...save(id,420,'strike'),squad,unlocked:1,owned:Object.fromEntries(squad.map(k=>[k,2]))}
  const c=enter(baseV1,'m1',()=>0,'tokyo')
  c.training![id]!.boost=80
  const store=storage({...c,trainingVersion:undefined})
  const old=read(store)
  expect(old.trainingVersion).toBe(3)
  expect(old.cup).toEqual(c.cup)
  expect(old.owned).toEqual(c.owned)
  expect(old.training![id]).toMatchObject({xp:1200,path:'strike',boost:80})
  const floor=[97,99,99,96,96]
  for(const xp of [1200,MAX_XP]){
    const p=trained(id,{[id]:{...old.training![id]!,xp}})
    expect(vector(p).every((v,i)=>v>=floor[i]!)).toBe(true)
  }
  expect(specialize(old,id,'support')).toBe(old)
  expect(commit(store,old,old)).toEqual(read(store))

  // Legacy peak migrates to peaksOwned & keeps same-player exclusion
  const hero=peaks[0]!
  const withMother={...old,cup:undefined,owned:{...old.owned,'23洛杉矶Demon1':1,Life:1},
    training:{...old.training,'23洛杉矶Demon1':{xp:MAX_XP,path:'strike' as const},Life:{xp:MAX_XP,path:'strike' as const},Biank:{xp:MAX_XP,path:'strike' as const}}}
  const club=place(fuse(withMother,hero.id),0,hero.id)
  const reload=read(storage(club))
  expect(place(reload,1,'23洛杉矶Demon1')).toBe(reload)
  expect(reload.peaksOwned).toEqual([hero.id])
})

it('旧版四张已选协防卡迁移到 v3 后仍生效且不倒扣属性',()=>{
  for(const id of ['23洛杉矶Ethan','23东京Chronicle','23东京Boaster','23东京Leo']){
    const store=storage({...save(id,600,'support'),trainingVersion:undefined})
    const c=read(store),p=trained(id,c.training),base=trained(id,{[id]:{xp:MAX_XP}})
    expect(p.ovr).toBeGreaterThanOrEqual(base.ovr)
    expect(c.training![id]).toMatchObject({path:'support',xp:MAX_XP})
    commit(store,c,c)
    expect(trained(id,read(store).training)).toEqual(p)
    expect(specialize(c,id,'strike')).toBe(c)
  }
})

it('旧满级未专精且没有加点空间时仅主动结业，不扣属性也不绕过融合门槛',()=>{
  for(const id of ['25曼谷CHICHOO','24马德里TenZ']){
    const store=storage({...save(id,600),trainingVersion:undefined})
    const c=read(store),p=trained(id,c.training)
    expect(p.aim).toBe(98)
    expect(render(c)).toContain('确认封顶结业')
    for(const path of paths)expect(specialize(c,id,path)).toBe(c)
    const finished=certify(c,id)
    expect(certify(finished,id)).toBe(finished)
    expect(finished.training![id]!.path).toBeUndefined()
    commit(store,c,finished)
    const reloaded=read(store)
    expect(trained(id,reloaded.training)).toEqual(p)
    const fresh=save(id,MAX_XP)
    expect(certify(fresh,id)).toBe(fresh)
  }
})

it('迁移后每条旧路线从任一级继续出战和迟选，属性均不倒退',()=>{
  const oldSteps=[100,240,420,600]
  for(const {id} of pool)for(const start of oldSteps)for(const path of [undefined,...paths]){
    if(path&&start<240)continue
    const old=read(storage({...save(id,start,path),trainingVersion:undefined}))
    let c=old
    while(true){
      const current=trained(id,c.training)
      const t=c.training![id]!
      if(!path&&t.xp>=milestones[1]!){
        let anyPath=false
        for(const choice of paths){
          const n=specialize(c,id,choice)
          if(n!==c){
            anyPath=true
            expect(fields.every(k=>trained(id,n.training)[k]>=current[k])).toBe(true)
          }
        }
        if(!anyPath&&t.xp>=MAX_XP)expect(certify(c,id)).not.toBe(c)
      }
      if(t.xp>=MAX_XP)break
      c={...c,...develop(c,[id],true,'world',false)}
      const p=trained(id,c.training)
      expect(p.ovr).toBeGreaterThanOrEqual(current.ovr)
      expect(fields.every(k=>p[k]>=current[k])).toBe(true)
    }
  }
})
