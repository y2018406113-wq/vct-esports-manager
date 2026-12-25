import { useEffect, useState } from 'react'
import { LiveMatchView, type IndependentSession } from '../components/broadcast/LiveMatchView'
import { AudioEngine } from '../engine/AudioEngine'
import { createMatchStore } from '../store/useMatchStore'
import type { Club } from './club'
import { Foil } from './Collectibles'
import { packs, type Pack } from './pool'
import { spotlightFeed } from './events'
import { format, settle } from './cup'

export type Update=(change:(current:Club)=>Club)=>boolean

export default function Session({club,update,exit,open}:{club:Club,update:Update,exit:()=>void,open:(pack:Pack)=>void}){
  // 断点更新不能改变会话引用，否则 React 会重建模拟器。
  const [session]=useState<IndependentSession>(()=>{
    const {match,preparation,live}=club.cup!
    const {id:matchId,teamA,teamB,firstBan}=match
    const bestOf=format(club.cup!.tour??'cn',club.cup!.results.length)
    if(live && (live.matchId!==matchId || live.teamAId!==teamA.id || live.teamBId!==teamB.id ||
      live.isCareerMatch || live.bestOf!==bestOf || live.bo3.mapOrder.length!==bestOf))throw Error('续播记录不匹配')
    const feed=spotlightFeed(match)
    const current=(c:Club)=>c.cup?.match.id===matchId && c.cup.status==='active'
    return {
      config:{matchId,teamA,teamB,bestOf,isCareerMatch:false,userSide:'A',upperBracketAdvantageTeamA:false,
        bpCompleted:!!live,restoreState:live,mapOrder:live?.bo3.mapOrder,mapDrafts:live?.mapDrafts,coachNotes:live?.coachNotes},
      firstBan,preparation,matchStore:createMatchStore(),audio:new AudioEngine({initialMuted:club.muted}),
      observe:(frame,source)=>{feed(frame,performance.now(),source)},
      mute:muted=>update(c=>({...c,muted})),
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
  useEffect(()=>()=>session.audio.dispose(),[session])
  const result=club.cup!.results.find(r=>r.id===session.config.matchId)
  const rewards=result?.receipts.flatMap(r=>r.packs)??[]
  const first=rewards[rewards.length-1]
  return <div className="ut-match"><LiveMatchView session={session} onExitToCareer={exit}
    resultFooter={<div className="ut-drops">
      <div className="ut-bundle">{rewards.map((p,i)=><Foil key={i} pack={p}/>)}</div>
      <strong>{first?(rewards.length>1?'冠军加奖 · ':'胜利 · ')+rewards.length+' 包已入仓':'本届结束 · 保留已获卡包'}</strong>
      <button type="button" className="circuit-link px-3" onClick={exit}>返回杯赛</button>
      {first && <button type="button" className="circuit-cta px-4" onClick={()=>open(first)}>拆{packs[first].name} →</button>}
    </div>}/></div>
}
