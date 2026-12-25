import { lazy, Suspense, useState } from 'react'
import { ArrowLeft, Trophy, Check } from 'lucide-react'
import { MatchErrorBoundary } from '../components/broadcast/MatchErrorBoundary'
import { buildUltimateTeamMatchPayload, type Club } from './club'
import { enter, format, order, tours, unlocked } from './cup'
import { cards, packs, type Pack } from './pool'
import { Player, Foil } from './Collectibles'
import type { Update } from './Session'
import './cup.css'

const Session=lazy(()=>import('./Session'))
type Props={club:Club,update:Update,exit:()=>void,team:()=>void,open:(pack:Pack)=>void}
const stages=['八强赛','半决赛','总决赛']
export default function CupDesk({club,update,exit,team,open}:Props){
  const [watch,setWatch]=useState(false)
  const [error,setError]=useState('')
  const [tour,select]=useState(club.cup?.tour??'cn')
  const cup=tour===(club.cup?.tour??'cn')?club.cup:undefined
  const event=tours[tour]
  const level=unlocked(club)
  const extra={cn:'联赛 ×2　国际赛金 ×1',tokyo:'国际赛金 ×2　88+ ×1',la:'洛杉矶 · Demon1 27.5%',seoul:'首尔 · EDG 五人 87.92%'}[tour]
  const running=cup?.status==='active'
  const lineup=running?cup.lineup:club.squad
  const ready=running||!!buildUltimateTeamMatchPayload(club)
  const round=cup?.results.length||0
  function start(){
    if(!running){
      const id='ut-'+Array.from(crypto.getRandomValues(new Uint32Array(3)),n=>n.toString(16)).join('-')
      if(!update(c=>enter(c,id,Math.random,tour))){setError('本机保存失败，请检查可用空间。');return}
    }
    setWatch(true)
    window.scrollTo(0,0)
  }
  function leave(){setWatch(false);window.scrollTo(0,0)}
  if(watch && cup)return <MatchErrorBoundary mode={event.name} onExit={leave}>
    <Suspense fallback={<p role="status" className="p-6">准备转播间…</p>}>
      <Session club={club} update={update} exit={leave} open={open}/>
    </Suspense>
  </MatchErrorBoundary>
  const status=cup?.status
  const title=status==='out' && cup?.results[round-1]?.winner!=='B'?'本届退赛':status==='won'?'捧杯成功':status==='out'?'止步'+stages[round-1]:event.name
  const locked=cup?.live||cup?.preparation
  const last=cup?.results[round-1]
  return <main className="ut ut-tourney">
    <div className="ut-body">
      <div className="ut-way"><button onClick={exit}><ArrowLeft size={16}/> 卡包仓库</button>
        <span><Trophy size={16}/> {club.titles||0} 冠　·　{level===3?'全赛区已解锁':'首冠解锁'+tours[order[level+1]!].name}</span></div>
      <nav className="ut-tours" aria-label="选择杯赛">{order.map((id,i)=><button key={id}
        aria-pressed={tour===id} disabled={i>level||!!running} onClick={()=>select(id)}>
        {tours[id].name}<small>{i>level?'待解锁':i===0?'BO1':'决赛 BO3'}</small>
      </button>)}</nav>
      <section className="ut-bracket">
        <div>
          <small>VCT　/　{event.tag}</small>
          <h1>{title}</h1>
          <p>{status==='out'?'已赢取的卡包全部保留，下一届从八强赛开始。':status==='won'?(3+event.bonus.length)+' 包已发放，随时可以再战。':tour==='cn'?'单败淘汰　·　三轮 BO1　·　免费参赛':'单败淘汰　·　决赛三图两胜　·　免费参赛'}</p>
        </div>
        <div className="ut-bounty"><div>{event.bonus.map((pack,i)=><Foil pack={pack} key={i}/>)}</div>
          <strong>冠军加奖</strong><p>{extra}</p></div>
      </section>
      <ol className="ut-road">{event.field.map((op,i)=>{
        const result=cup?.results[i]
        const pack=result?.receipts[0]?.packs[0]
        return <li key={op.name} className={result?.winner==='A'?'won':result?'lost':(!cup||running)&&round===i?'now':''}>
          <span>0{i+1}　{stages[i]}</span>
          <strong>{op.name} <small>OVR {Math.round(op.ids.reduce((n,id)=>n+cards[id]!.ovr,0)/5)}</small></strong>
          <b>{result?result.score:'BO'+format(tour,i)}</b>
          {pack && <em><Check size={14}/>{packs[pack].name} +1</em>}
        </li>
      })}</ol>
      <p className="ut-prize-rule">每胜一轮获得 1 包　·　{event.reward?packs[event.reward].name+'，决赛按系列结算':'70% 青训 / 30% 联赛'}</p>
      <div className="ut-checkin">
        <div className="ut-five">{lineup.map((id,i)=><div key={i}>{id?<Player id={id}/>:<span>＋</span>}</div>)}</div>
        <div>
          <p>{running?'本届首发已锁定':ready?'报名后锁定本届首发':'先在梦之队选满五人'}</p>
          <button className="ut-main" onClick={ready?start:team}>{!ready?'前往编队':locked?'继续比赛':running?'进入'+stages[round]:cup?'再战一届':'进入比赛'}　→</button>
          {running?<button className="ut-dropout" onClick={()=>{
            if(window.confirm('确定退出本届杯赛？已赢得的卡包会保留。'))update(c=>({...c,cup:{...c.cup!,status:'out',live:undefined,preparation:undefined}}))
          }}>放弃本届</button>:ready&&<button className="ut-dropout" onClick={team}>调整首发</button>}
        </div>
      </div>
      {last && <p className="ut-prize-rule">{last.receipts.length?'本轮已入仓　'+last.receipts.flatMap(r=>r.packs.map(p=>packs[p].name)).join(' · '):'本轮未获得新卡包'}</p>}
      {error && <p role="alert">{error}</p>}
    </div>
  </main>
}
