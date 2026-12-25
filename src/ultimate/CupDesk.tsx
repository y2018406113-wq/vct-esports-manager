import { lazy, Suspense, useState } from 'react'
import { MatchErrorBoundary } from '../components/broadcast/MatchErrorBoundary'
import { buildUltimateTeamMatchPayload, type Club } from './club'
import { enter } from './cup'
import type { Update } from './Session'

const Session=lazy(()=>import('./Session'))

export default function CupDesk({club,update,exit,team}:{club:Club,update:Update,exit:()=>void,team:()=>void}){
  const [watch,setWatch]=useState(false)
  const cup=club.cup
  function start(){
    if(cup?.status!=='active'){
      const id='ut-'+Array.from(crypto.getRandomValues(new Uint32Array(3)),n=>n.toString(16)).join('-')
      if(!update(c=>enter(c,id)))return
    }
    setWatch(true)
  }
  if(watch && cup)return <MatchErrorBoundary mode="CN 挑战杯" onExit={()=>setWatch(false)}>
    <Suspense fallback={<p role="status">准备转播间…</p>}>
      <Session club={club} update={update} exit={()=>setWatch(false)}/>
    </Suspense>
  </MatchErrorBoundary>
  const ready=cup?.status==='active'||buildUltimateTeamMatchPayload(club)
  return <main className="ut"><div className="ut-body">
    <button onClick={exit}>← 卡包仓库</button>
    <h1>CN 挑战杯</h1>
    <button className="ut-main" onClick={ready?start:team}>{ready?'进入比赛':'前往编队'}</button>
  </div></main>
}
