import { useEffect, useState } from 'react'
import { LiveMatchView, type IndependentSession } from '../components/broadcast/LiveMatchView'
import { AudioEngine } from '../engine/AudioEngine'
import { createMatchStore } from '../store/useMatchStore'
import type { Club } from './club'
import { settle } from './cup'

export type Update=(change:(current:Club)=>Club)=>boolean

export default function Session({club,update,exit}:{club:Club,update:Update,exit:()=>void}){
  // 断点更新不能改变会话引用，否则 React 会重建模拟器。
  const [session]=useState<IndependentSession>(()=>{
    const {match,preparation,live}=club.cup!
    const {id:matchId,teamA,teamB,firstBan}=match
    if(live && (live.matchId!==matchId || live.teamAId!==teamA.id || live.teamBId!==teamB.id ||
      live.isCareerMatch || live.bestOf!==1 || live.bo3.mapOrder.length!==1))throw Error('续播记录不匹配')
    const current=(c:Club)=>c.cup?.match.id===matchId && c.cup.status==='active'
    return {
      config:{matchId,teamA,teamB,bestOf:1,isCareerMatch:false,userSide:'A',upperBracketAdvantageTeamA:false,
        bpCompleted:!!live,restoreState:live,mapOrder:live?.bo3.mapOrder,mapDrafts:live?.mapDrafts,coachNotes:live?.coachNotes},
      firstBan,preparation,matchStore:createMatchStore(),audio:new AudioEngine({initialMuted:club.muted}),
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
  return <LiveMatchView session={session} onExitToCareer={exit}
    resultFooter={<button type="button" className="circuit-cta p-3" onClick={exit}>返回杯赛</button>}/>
}
