import { edition } from './development'
import type { Club } from './club'
import { cards, pool, roles } from './pool'

export function rating(ids:string[]){
  return ids.reduce((sum,id)=>sum+(edition(id)?.ovr||0),0)/5
}
export function cnIssue(ids:string[]){
  const stars=ids.filter(id=>edition(id)?.grade==='S').length
  const mean=rating(ids)
  return mean>84 || stars>1?'首发均评 '+mean.toFixed(1)+' / 84　·　S 卡 '+stars+' / 1，超出报名上限':''
}

// 每个选手按人分组，只能从其各版本中选一张。保留评分、位置覆盖和 S 名额的可达状态。
export function fitCN(c:Club){
  const minimum=Math.min(...pool.map(p=>p.ovr))
  const versions=new Map<string,string[]>()
  for(const p of pool)if(c.owned[p.id])versions.set(p.name,[...(versions.get(p.name)||[]),p.id])
  const states=[new Map([[0,[] as string[]]]),...Array.from({length:5},()=>new Map<number,string[]>())]
  const bits=Object.keys(roles)
  for(const group of versions.values()){
    for(let size=4;size>=0;size--){
      for(const [key,ids] of states[size]!)for(const id of group){
        const p=cards[id]!
        const total=(key>>5)+p.ovr
        if(total+(4-size)*minimum>420 || (key&16)&&p.grade==='S')continue
        const next=(total<<5)|(key&31)|(p.grade==='S'?16:0)|(1<<bits.indexOf(p.role))
        if(!states[size+1]!.has(next))states[size+1]!.set(next,[...ids,id])
      }
    }
  }
  return [...states[5]!.values()].sort((a,b)=>rating(b)-rating(a) ||
    new Set(b.map(id=>cards[id]!.role)).size-new Set(a.map(id=>cards[id]!.role)).size)[0]
}
