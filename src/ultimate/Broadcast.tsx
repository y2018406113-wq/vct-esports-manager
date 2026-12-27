import { useEffect, useState } from 'react'
import type { ReplayObservation } from '../engine/HighlightRecorder'
import { Portrait } from './Collectibles'
import { darkMatter, edition, pinnacle } from './development'
import { morale, type Spotlight, type spotlightFeed } from './events'
import { play, silence } from './sound'

export type Bulletin=Spotlight | {key:'morale',message:string,expires:number}

// 记账成功后才显示。只保存本系列的最高已播层级，续播回滚不会重播相同片段。
export function createRelay(feed:ReturnType<typeof spotlightFeed>,bestOf:1|3|5,seoul:boolean,
  muted:boolean,restored:Record<string,number>={},display:(b?:Bulletin)=>void,
  save:(next:Record<string,number>)=>boolean){
  let aired=restored,visible:Bulletin|undefined,timer=0,lastSound=-Infinity
  function clear(){
    window.clearTimeout(timer)
    if(visible){visible=undefined;display(undefined);silence()}
  }
  function observe(frame:ReplayObservation,source:'live'|'skip'){
    const now=performance.now()
    if(source==='skip'||document.hidden){
      feed(frame,now,'skip')
      clear()
      return
    }
    const hit=feed(frame,now,'live')
    if(visible && !('message' in visible) && !hit)clear()
    const point=seoul && !aired.morale && morale(frame,bestOf)
    const item:Bulletin|undefined=hit || (point?{key:'morale',message:point,expires:now+2000}:undefined)
    if(!item || item.expires<=now)return
    const rank='rank' in item?item.rank:1
    if((aired[item.key]||0)>=rank)return
    const next={...aired,[item.key]:rank}
    if(!save(next))return
    const upgrade=!!aired[item.key]
    aired=next
    visible=item
    display(item)
    window.clearTimeout(timer)
    timer=window.setTimeout(clear,item.expires-now)
    if(!upgrade && !muted && now-lastSound>=850){
      lastSound=now
      play('message' in item?'bond':'spotlight')
    }
  }
  return {observe,clear,mute:(value:boolean)=>{muted=value;if(value)silence()},dispose:()=>window.clearTimeout(timer)}
}

export function Broadcast({badge,active,bulletin:b,star}:{badge:string,active:string[],bulletin?:Bulletin,star?:ReturnType<typeof pinnacle>|ReturnType<typeof darkMatter>}){
  const [intro,setIntro]=useState(!!star)
  useEffect(()=>{
    if(!star)return
    const timer=window.setTimeout(()=>setIntro(false),3500)
    return ()=>window.clearTimeout(timer)
  },[star])
  const card=b && 'card' in b?edition(b.card):undefined
  return <div className="ut-air">
    <div className="ut-insignia"><b>VCT　//　{badge}</b>
      {active.map(name=><span key={name}>◆ {name}</span>)}
    </div>
    {intro&&star&&!b&&<div className="ut-moment ut-entrance" role="status">
      <Portrait image={star.image} name={star.name}/>
      <strong>{star.name}<small>{star.trait}　·　{star.ovr}</small></strong>
      <em>{darkMatter(star.id)?'暗物质降临':'巅峰登场'}</em>
    </div>}
    {b && <div role="status" key={b.key} className="ut-moment" data-event={b.key}>
      {card && <Portrait key={card.id} image={card.image} name={card.name}/>}
      {'message' in b?<><strong>首尔之巅</strong><em>{b.message} · 全员集结</em></>:<>
        <strong>{card?.name}<small>{card&&pinnacle(card.id)?'巅峰':card?.event}　{card?.trait}</small></strong>
        <em>{['','首杀','2K','3K+','残局逆转'][b.rank]}</em>
      </>}
    </div>}
  </div>
}
