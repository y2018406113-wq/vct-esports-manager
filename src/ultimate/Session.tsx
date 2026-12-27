import { useEffect, useState } from 'react'
import { LiveMatchView, type IndependentSession } from '../components/broadcast/LiveMatchView'
import { AudioEngine } from '../engine/AudioEngine'
import { createMatchStore } from '../store/useMatchStore'
import type { Club } from './club'
import { cupShards, cupXp, pinnacle } from './development'
import { Foil } from './Collectibles'
import { packs, type Pack } from './pool'
import { scouting, tactics } from './pressure'
import { activeBonds } from './club'
import { Broadcast, createRelay, type Bulletin } from './Broadcast'
import { silence, unlock } from './sound'
import { spotlightFeed } from './events'
import { format, settle, stages, tours } from './cup'

export type Update=(change:(current:Club)=>Club)=>boolean

export default function Session({club,update,exit,open}:{club:Club,update:Update,exit:()=>void,open:(pack:Pack)=>void}){
  // 断点更新不能改变会话引用，否则 React 会重建模拟器。
  const [notice,announce]=useState('')
  const [bulletin,display]=useState<Bulletin>()
  const [badge]=useState(()=>tours[club.cup!.tour??'cn'].name+' · '+stages[club.cup!.results.length])
  const [active]=useState(()=>activeBonds(club.cup!.lineup))
  const [session]=useState<IndependentSession & {relay:ReturnType<typeof createRelay>}>(()=>{
    const {match,preparation,live}=club.cup!
    const {id:matchId,teamA,teamB,firstBan}=match
    const bestOf=format(club.cup!.tour??'cn',club.cup!.results.length)
    if(live && (live.matchId!==matchId || live.teamAId!==teamA.id || live.teamBId!==teamB.id ||
      live.isCareerMatch || live.bestOf!==bestOf || live.bo3.mapOrder.length!==bestOf))throw Error('续播记录不匹配')
    const tour=club.cup!.tour??'cn'
    let pending=''
    const feed=spotlightFeed(match)
    const current=(c:Club)=>c.cup?.match.id===matchId && c.cup.status==='active'
    const relay=createRelay(feed,bestOf,active.includes('首尔之巅'),club.muted,club.cup!.aired,display,
      aired=>update(c=>current(c)?{...c,cup:{...c.cup!,aired}}:c))
    return {
      relay,
      rules:tactics(tour,club.cup!.results.length,text=>{pending=text},match),
      scout:scouting(tour,club.picks),
      config:{matchId,teamA,teamB,bestOf,isCareerMatch:false,userSide:'A',upperBracketAdvantageTeamA:false,
        bpCompleted:!!live,restoreState:live,mapOrder:live?.bo3.mapOrder,mapDrafts:live?.mapDrafts,coachNotes:live?.coachNotes},
      firstBan,preparation,matchStore:createMatchStore(),audio:new AudioEngine({initialMuted:club.muted}),
      observe:(frame,source)=>{
        relay.observe(frame,source)
        if(pending){
          if(source==='live' && !document.hidden)announce(pending)
          pending=''
        }
      },
      mute:muted=>{relay.mute(muted);update(c=>({...c,muted}))},
      saveDraft:async(scope,draft)=>scope===matchId && update(c=>current(c)&&!c.cup?.live?
        {...c,cup:{...c.cup!,preparation:draft}}:c),
      checkpoint:state=>{
        if(!update(c=>current(c)?{...c,cup:{...c.cup!,live:state,preparation:undefined}}:c))
          throw Error('无法保存比赛，请检查可用空间')
      },
      finish:snapshot=>{
        if(!update(c=>settle(c,snapshot)))throw Error('未能保存赛果')
      },
    }
  })
  useEffect(()=>{
    if(!notice)return
    const timer=window.setTimeout(()=>announce(''),3200)
    return ()=>window.clearTimeout(timer)
  },[notice])
  useEffect(()=>{
    const clear=()=>{if(document.hidden)session.relay.clear()}
    document.addEventListener('visibilitychange',clear)
    return ()=>{
      document.removeEventListener('visibilitychange',clear)
      session.relay.dispose()
      session.audio.dispose()
      silence()
    }
  },[session])
  const [debut]=useState(!club.cup!.live)
  const tour=club.cup!.tour??'cn'
  const star=club.cup!.lineup.map(pinnacle).find(Boolean)
  const result=club.cup!.results.find(r=>r.id===session.config.matchId)
  const rewards=result?.receipts.flatMap(r=>r.packs)??[]
  const first=rewards[rewards.length-1]
  const won=result?.winner==='A'
  const champion=won && club.cup!.status==='won'
  const gainedXp=won?cupXp[tour].win:cupXp[tour].loss
  const gainedShards=(won?cupShards[tour].win:cupShards[tour].loss)+(champion?cupShards[tour].title:0)
  return <div className="ut-match" onPointerDownCapture={()=>{if(!club.muted)unlock()}} onKeyDownCapture={()=>{if(!club.muted)unlock()}}>
    <LiveMatchView session={session} broadcastSlot={<Broadcast star={debut?star:undefined} badge={notice||(star?'巅峰 · '+star.name+'　':'')+badge} active={active} bulletin={bulletin}/>} onExitToCareer={exit}
    resultFooter={<div className="ut-drops">
      <div className="ut-bundle">{rewards.map((p,i)=><Foil key={i} pack={p}/>)}</div>
      {result&&<strong>{won?'胜利 · +'+gainedXp+' 经验':'惜败 · +'+gainedXp+' 经验'}　+{gainedShards} 碎片　{rewards.length} 包入仓</strong>}
      <button type="button" className="circuit-link px-3" onClick={exit}>返回杯赛</button>
      {first && <button type="button" className="circuit-cta px-4" onClick={()=>open(first)}>拆{packs[first].name} →</button>}
    </div>}/></div>
}
