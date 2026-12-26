import { lazy, Suspense, useState } from 'react'
import { ArrowLeft, Trophy, Check, Lock } from 'lucide-react'
import { MatchErrorBoundary } from '../components/broadcast/MatchErrorBoundary'
import { activeBonds, buildUltimateTeamMatchPayload, type Club } from './club'
import { cnIssue, fitCN, rating } from './eligibility'
import { cupShards, cupXp, trained, pinnacle } from './development'
import { plans } from './pressure'
import { canEnterTour, enter, format, levels, order, stages, tourRequirements, tours, unlocked } from './cup'
import { packs, type Pack } from './pool'
import { Player, Foil } from './Collectibles'
import type { Update } from './Session'
import './cup.css'

const Session=lazy(()=>import('./Session'))
type Props={club:Club,update:Update,exit:()=>void,team:()=>void,open:(pack:Pack)=>void}
export default function CupDesk({club,update,exit,team,open}:Props){
  const [watch,setWatch]=useState(false)
  const [error,setError]=useState('')
  const [tour,select]=useState(club.cup?.tour??'cn')
  const cup=tour===(club.cup?.tour??'cn')?club.cup:undefined
  const event=tours[tour]
  const level=unlocked(club)
  const gate=tourRequirements(club,tour)
  const tourOpen=gate.unlocked
  const extra={
    cn:'青训 ×1　联赛 ×2',
    tokyo:'国际赛金 ×1　88+ 精选 ×1',
    la:'洛杉矶 · Demon1 22% / S 40%',
    seoul:'首尔 · EDG 87.8% / S 40%',
    world:'S 级巅峰精选 · S 25% / 巅峰 0.5%',
  }[tour]
  const running=cup?.status==='active'
  const lineup=running?cup.lineup:club.squad
  const peakCount=lineup.filter(id=>!!pinnacle(id)).length
  const ready=running||!!buildUltimateTeamMatchPayload(club)
  const issue=peakCount>1?'单套杯赛阵容最多同时上阵 1 张巅峰卡，请返回编队调整':tour==='cn'&&!running?cnIssue(lineup):''
  function matchSquad(){
    const squad=fitCN(club)
    if(!squad){setError('暂无合规五人，请回仓库开包补充低评卡。');return}
    setError(update(c=>({...c,squad,earned:[...new Set([...c.earned,...activeBonds(squad)])]}))?'':'无法保存阵容')
  }
  const round=cup?.results.length||0
  function start(){
    if(issue||!tourOpen)return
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
  const xpRate=cupXp[tour], shardRate=cupShards[tour]
  return <main className="ut ut-tourney">
    <div className="ut-body">
      <div className="ut-way"><button onClick={exit}><ArrowLeft size={16}/> 卡包仓库</button>
        <span><Trophy size={16}/> {club.titles||0} 冠　·　{level===order.length-1?'五杯已全解锁':'下一档：'+tours[order[level+1]!].name}</span></div>
      <nav className="ut-tours" aria-label="选择杯赛">{order.map((id,i)=>{
        const openNow=canEnterTour(club,id)
        return <button key={id}
          aria-pressed={tour===id} className={openNow?'':'tour-locked'} disabled={!!running && tour!==id} onClick={()=>{select(id);setError('')}}>
          {!openNow && <Lock size={13} className="inline mr-1"/>}{['CN','东京','洛杉矶','首尔','全明星'][i]}
          <small>{!openNow?'点击查看门槛':i===0?'BO1':id==='world'?'全程 BO3':'决赛 BO3'}</small>
        </button>
      })}</nav>
      <section className="ut-bracket">
        <div>
          <small>VCT　/　{event.tag}</small>
          <h1>{title}</h1>
          <p>{status==='out'?'已赢取的卡包全部保留，下一届从八强赛开始。':status==='won'?(3+event.bonus.length)+' 包已发放，随时可以再战。':tour==='cn'?'单败淘汰　·　三轮 BO1　·　免费参赛':tour==='world'?'全程 BO3　·　双先锋冠军 Boss 压迫':'免费参赛　·　决赛三图两胜'}</p>
        </div>
        <div className="ut-bounty"><div>{event.bonus.map((pack,i)=><Foil pack={pack} key={i}/>)}</div>
          <strong>冠军加奖</strong><p>{extra}</p></div>
      </section>

      {!tourOpen && <section className="ut-gate-card" data-testid="ut-tour-gate">
        <strong><Lock size={15}/> {event.name} · 解锁条件</strong>
        <div className="ut-gate-list">
          {gate.items.map(item=><div key={item.label} className={item.ok?'done':''}>
            <span>{item.label}<b>{item.current} / {item.target} {item.ok?'✓':'还差 '+(item.target-item.current)}</b></span>
            <progress value={Math.min(item.current,item.target)} max={item.target}/>
          </div>)}
        </div>
      </section>}

      <ol className="ut-road">{event.field.map((op,i)=>{
        const result=cup?.results[i]
        const pack=result?.receipts[0]?.packs[0]
        return <li key={op.name} className={result?.winner==='A'?'won':result?'lost':(!cup||running)&&round===i?'now':''}>
          <span>0{i+1}　{stages[i]}</span>
          <strong>{op.name} <small>OVR {levels[tour][i]}</small></strong>
          <b>{result?result.score:'BO'+format(tour,i)}</b>
          {pack && <em><Check size={14}/>{packs[pack].name} +1</em>}
        </li>
      })}</ol>
      <div className="ut-rival">
        <strong>决赛　{plans[tour].signature}</strong>
        <span>{tour==='cn'?'基础均评 ≤ 84　·　至多 1 张 S 卡':tour==='tokyo'?'封锁强图　·　保留传奇 IGL 指挥':'连丢 '+(tour==='la'?4:tour==='world'?2:3)+' 分自动暂停　·　'+(tour==='seoul'||tour==='world'?'AI S 卡对称 +2% 适配':'调整攻防节奏')}</span>
      </div>
      <p className="ut-prize-rule">每胜一轮获得 1 包　·　{event.reward?packs[event.reward].name+'，按系列结算':'70% 青训 / 30% 联赛'}</p>
      <div className="ut-checkin">
        <div className="ut-five">{lineup.map((id,i)=><div key={i}>{id?<Player id={id} training={club.training}/>:<span>＋</span>}</div>)}</div>
        <div>
          <p>{running?'本届首发已锁定':!tourOpen?'满足上方全部解锁条件后开放报名':ready?'报名后锁定本届首发':'先在梦之队选满五人'}</p>
          {ready&&<p>基础 {rating(lineup).toFixed(1)} · 培养后 {(lineup.reduce((sum,id)=>sum+trained(id,club.training).ovr,0)/5).toFixed(1)}</p>}
          {!tourOpen?<button className="ut-main" disabled>尚未解锁 {event.name}</button>:
          issue?<><p className="ut-over" role="alert">{issue}</p>
            {tour==='cn'&&peakCount<=1?<button className="ut-main" onClick={matchSquad}>一键匹配合规阵容</button>:<button className="ut-main" onClick={team}>前往编队调整</button>}</>:
          <button className="ut-main" onClick={ready?start:team}>{!ready?'前往编队':locked?'继续比赛':running?'进入'+stages[round]:cup?'再战一届':'进入比赛'}　→</button>}
          {running?<button className="ut-dropout" onClick={()=>{
            if(window.confirm('确定退出本届杯赛？已赢得的卡包会保留。'))update(c=>({...c,cup:{...c.cup!,status:'out',live:undefined,preparation:undefined}}))
          }}>放弃本届</button>:ready&&<button className="ut-dropout" onClick={team}>调整首发</button>}
        </div>
      </div>
      {lineup.map(id=>pinnacle(id)).filter(Boolean).map(p=><p key={p!.id} className="ut-prize-rule">巅峰出场（限 1 张）　{p!.name} · {p!.style}</p>)}
      <p className="ut-prize-rule">本档收益：胜 +{xpRate.win} 经验 / +{shardRate.win} 碎片（夺冠再 +{shardRate.title} 碎片） · 负 +{xpRate.loss} 经验 / +{shardRate.loss} 碎片 · 每两败补 1 青训包</p>
      <p className="ut-prize-rule">本职特工命中修正　·　普通 S +2%　·　巅峰 +6%　·　单套阵容限上 1 张巅峰卡</p>
      {last && <p className="ut-prize-rule">{last.receipts.length?'本轮已入仓　'+last.receipts.flatMap(r=>r.packs.map(p=>packs[p].name)).join(' · '):'本轮未获得新卡包'}</p>}
      {error && <p role="alert">{error}</p>}
    </div>
  </main>
}
