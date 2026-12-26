import {expect,it} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import {Academy} from './Academy'
import {commit,initial,place,read,type Club} from './club'
import {enter} from './cup'
import {certify,develop,fuse,milestones,peaks,preview,specialize,trained} from './development'
import {cards,pool,type Card} from './pool'
import {ultimateRating} from './ratings'

const fields=['aim','gameSense','clutch','utility','composure'] as const
const vector=(p:Card)=>fields.map(k=>p[k])
const paths=['strike','support'] as const
const save=(id:string,xp:number,path?:typeof paths[number]):Club=>({
  ...initial(),owned:{[id]:1},training:{[id]:{xp,path}},played:24,wins:8,awayWins:3,shards:72,
})
const render=(c:Club)=>renderToStaticMarkup(<Academy c={c} save={()=>true} notify={()=>{}} team={()=>{}} cup={()=>{}}/>)
function storage(c:Club){
  let raw=JSON.stringify(c)
  return {getItem:()=>raw,setItem:(_:string,v:string)=>{raw=v}} as unknown as Storage
}

it('全卡逐级、延迟选专精不回落，含补验的 7 卡 11 次升级',()=>{
  const drops:string[]=[]
  for(const {id} of pool)for(const path of [...paths,undefined]){
    let last=cards[id]!
    for(const xp of milestones){
      const plain=trained(id,{[id]:{xp}})
      const p=trained(id,{[id]:{xp,path:xp>=240?path:undefined}})
      expect(p.ovr).toBe(ultimateRating(p))
      if(p.ovr>97||p.ovr<last.ovr||p.ovr<plain.ovr||fields.some(k=>p[k]>99||p[k]<last[k]||p[k]<plain[k]))
        drops.push(id+' '+path+' '+xp)
      last=p
    }
  }
  expect(drops).toEqual([])
})
it('60 张卡两条路线在二至四级立即有增益且互异，含原无效协防',()=>{
  const bad:string[]=[]
  for(const {id} of pool)for(const xp of [240,420,600]){
    const c=save(id,xp),variants=new Set([vector(trained(id,c.training)).join()])
    for(const path of paths){
      const n=specialize(c,id,path)
      const projection=preview(id,c.training![id]!,path)
      expect(projection.after).toEqual(trained(id,n.training))
      expect(projection.max).toEqual(trained(id,{[id]:{xp:600,path}}))
      variants.add(vector(trained(id,n.training)).join())
      expect(specialize(n,id,path==='strike'?'support':'strike')).toBe(n)
      if(xp===600)expect(fuse(n,peaks[0]!.id).peak).toBe(peaks[0]!.id)
    }
    if(variants.size!==3)bad.push(id+' '+xp)
  }
  expect(bad).toEqual([])
})
it('实际选择预览与锁定后面板一致，未满级按当前值对照',()=>{
  const c=save('Life',240)
  const next=specialize(c,'Life','strike')
  const before=trained('Life',c.training),after=trained('Life',next.training)
  expect(render(c)).toContain('枪法 '+before.aim+'→'+after.aim+' (+'+(after.aim-before.aim)+')')
  expect(render(next)).toContain('下一级')
  expect(render(save('23洛杉矶Demon1',600))).toContain('总评已达上限')
})
it('旧档保留已选专精、等级、重复权益、收藏、出战快照与融合互斥',()=>{
  const id='24首尔Smoggy',squad=[id,'Biank','Karon','Less','leaf']
  const c=enter({...save(id,420,'strike'),squad,unlocked:1,owned:Object.fromEntries(squad.map(k=>[k,2]))},'m1',()=>0,'tokyo')
  c.training![id]!.boost=80
  const store=storage({...c,trainingVersion:undefined})
  const old=read(store)
  expect(old.cup).toEqual(c.cup)
  expect(old.owned).toEqual(c.owned)
  expect(old.training![id]).toMatchObject({xp:420,path:'strike',boost:80})
  const floor=[97,99,99,96,96]
  for(const xp of [420,600]){
    const p=trained(id,{[id]:{...old.training![id]!,xp}})
    expect(vector(p).every((v,i)=>v>=floor[i]!)).toBe(true)
  }
  expect(specialize(old,id,'support')).toBe(old)
  expect(commit(store,old,old)).toEqual(read(store))
  const hero=peaks[0]!
  const club=place(fuse({...old,cup:undefined,training:{[id]:{...old.training![id]!,xp:600}}},hero.id),0,hero.id)
  const reload=read(storage({...club,owned:{...club.owned,'23洛杉矶Demon1':1}}))
  expect(place(reload,1,'23洛杉矶Demon1')).toBe(reload)
  expect(fuse(reload,peaks[1]!.id)).toBe(reload)
  expect(reload.peak).toBe(hero.id)
})
it('旧版四张已选协防卡自动生效，保留进度且重载不叠加',()=>{
  for(const id of ['23洛杉矶Ethan','23东京Chronicle','23东京Boaster','23东京Leo']){
    const store=storage({...save(id,600,'support'),trainingVersion:undefined})
    const c=read(store),p=trained(id,c.training),base=trained(id,{[id]:{xp:600}})
    expect(p.clutch>base.clutch||p.composure>base.composure).toBe(true)
    expect(c.training![id]).toMatchObject({path:'support',xp:600})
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
    const peak=peaks[2]!.id
    expect(fuse(c,peak)).toBe(c)
    const finished=certify(c,id)
    expect(certify(finished,id)).toBe(finished)
    expect(finished.training![id]!.path).toBeUndefined()
    commit(store,c,finished)
    const reloaded=read(store)
    expect(trained(id,reloaded.training)).toEqual(p)
    expect(fuse({...reloaded,shards:71},peak).peak).toBeUndefined()
    expect(fuse(reloaded,peak)).toMatchObject({peak,shards:0})
    const fresh=save(id,600)
    expect(certify(fresh,id)).toBe(fresh)
  }
})
it('迁移后每条旧路线从任一级继续出战和迟选，属性均不倒退',()=>{
  for(const {id} of pool)for(const start of milestones)for(const path of [undefined,...paths]){
    if(path&&start<240)continue
    const old=read(storage({...save(id,start,path),trainingVersion:undefined}))
    let c=old
    while(true){
      const current=trained(id,c.training)
      const t=c.training![id]!
      if(!path&&t.xp>=240)for(const choice of paths){
        const n=specialize(c,id,choice)
        if(n===c)expect(certify(c,id)).not.toBe(c)
        else expect(fields.every(k=>trained(id,n.training)[k]>=current[k])).toBe(true)
      }
      if(t.xp>=600)break
      c={...c,...develop(c,[id],false,false,false)}
      const p=trained(id,c.training)
      expect(p.ovr).toBeGreaterThanOrEqual(current.ovr)
      expect(fields.every(k=>p[k]>=current[k])).toBe(true)
    }
  }
})
