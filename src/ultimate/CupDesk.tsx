import { Chemistry } from './Honors'
import { activeCampaign } from './campaignState'
import { lazy, Suspense, useState } from 'react'
import { ArrowLeft, Trophy, Check, Lock, Sparkles, RotateCcw, Award } from 'lucide-react'
import { MatchErrorBoundary } from '../components/broadcast/MatchErrorBoundary'
import { activeBonds, buildUltimateTeamMatchPayload, type Club } from './club'
import { evaluateThemeChallenges, restoreTrialSquad, startThemeTrial, THEME_BY_ID, type ThemeChallengeId } from './challenges'
import { cnIssue, fitCN, rating } from './eligibility'
import { cupCoins, cupShards, cupXp, darkMatter, pinnacle, prismatic, trained } from './development'
import { plans } from './pressure'
import { validCupLineup, abandonCup, canEnterTour, enter, format, levels, order, stages, tourRequirements, tours, unlocked } from './cup'
import { packs, type Pack } from './pool'
import { Player, Foil } from './Collectibles'
import type { Update } from './Session'
import './cup.css'

const Session=lazy(()=>import('./Session'))
type Props={club:Club,update:Update,exit:()=>void,team:()=>void,open:(pack:Pack)=>void}
export default function CupDesk({club,update,exit,team,open}:Props){
  const [watch,setWatch]=useState(false)
  const [error,setError]=useState('')
  const [showUnavailable,setShowUnavailable]=useState(false)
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
  const invalidRun=running&&!validCupLineup(cup)
  const lineup=invalidRun?[]:running?cup.lineup:club.squad
  const ready=running||!!buildUltimateTeamMatchPayload(club)
  const issue=!running&&activeCampaign(club)?'请先完成或放弃当前传奇战役':invalidRun?'旧档报名阵容无效或与比赛记录不符，请放弃本届后重新报名':tour==='cn'&&!running?cnIssue(lineup):''
  const evaluatedChallenges=evaluateThemeChallenges(club,tour)
  const playableChallenges=evaluatedChallenges.filter(ch=>ch.playable)
  const unavailableChallenges=evaluatedChallenges.filter(ch=>!ch.playable)
  function tryTheme(id:ThemeChallengeId,targetTour=tour){
    if(running)return
    if(targetTour!==tour)select(targetTour)
    setError(update(c=>startThemeTrial(c,id,targetTour))?'':'无法开启主题试阵，请检查本地存储')
  }
  function cancelTrial(){
    if(running)return
    setError(update(c=>restoreTrialSquad(c))?'':'无法还原原阵容，请重试')
  }
  function matchSquad(){
    const squad=fitCN(club)
    if(!squad){setError('暂无合规五人，请回仓库开包补充低评卡。');return}
    setError(update(c=>({...c,squad,earned:[...new Set([...c.earned,...activeBonds(squad,c.training)])]}))?'':'无法保存阵容')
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
  const xpRate=cupXp[tour], shardRate=cupShards[tour], coinRate=cupCoins[tour]
  return <main className="ut ut-tourney">
    <div className="ut-body">
      <div className="ut-way"><button onClick={exit}><ArrowLeft size={16}/> 卡包仓库</button>
        <span><Trophy size={16}/> {club.titles||0} 冠　·　{level===order.length-1?'五杯已全解锁':'下一档：'+tours[order[level+1]!].name}</span></div>
      <nav className="ut-tours" aria-label="选择杯赛">{order.map((id,i)=>{
        const openNow=canEnterTour(club,id)
        return <button key={id}
          aria-pressed={tour===id} className={openNow?'':'tour-locked'} disabled={!!running && tour!==id} onClick={()=>{select(id);setError('')}}>
          {!openNow && <Lock size={13} className="inline mr-1"/>}{['CN','东京','洛杉矶','首尔','全明星'][i]}
          <small>{!openNow?'点击查看门槛':id==='cn'?'全程 BO1':id==='tokyo'?'BO1/3 · BO5 决赛':'BO3 · BO5 决赛'}</small>
        </button>
      })}</nav>
      <section className="ut-bracket">
        <div>
          <small>VCT　/　{event.tag}</small>
          <h1>{title}{tour!=='cn' && <span className="ut-bo5-badge" data-testid="ut-bo5-badge">BO5 总决赛</span>}</h1>
          <p>{status==='out'?'已赢取的卡包全部保留，下一届从八强赛开始。':status==='won'?(3+event.bonus.length)+' 包已发放，随时可以再战。':tour==='cn'?'单败淘汰　·　三轮 BO1　·　免费参赛':tour==='tokyo'?'八强 BO1 · 半决赛 BO3 · 总决赛真 BO5（7 图 2 Ban 5 Pick · 五局三胜）':'八强/半决赛 BO3 · 总决赛真 BO5（7 图 2 Ban 5 Pick · 五局三胜）'}</p>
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
        const bo=format(tour,i)
        return <li key={op.name} className={(result?.winner==='A'?'won':result?'lost':(!cup||running)&&round===i?'now':'')+(bo===5?' is-bo5':'')}>
          <span>0{i+1}　{stages[i]}</span>
          <strong>{op.name} <small>OVR {levels[tour][i]}</small></strong>
          <b className={bo===5?'ut-road-bo5':''}>{result?result.score:bo===5?'BO5 总决赛':'BO'+bo}</b>
          {pack && <em><Check size={14}/>{packs[pack].name} +1</em>}
        </li>
      })}</ol>
      <div className="ut-rival">
        <strong>决赛　{plans[tour].signature}</strong>
        <span>{tour==='cn'?'基础均评 ≤ 84　·　至多 1 张 S 卡':tour==='tokyo'?'封锁强图　·　保留传奇 IGL 指挥':'连丢 '+(tour==='la'?4:tour==='world'?2:3)+' 分自动暂停　·　'+(tour==='seoul'||tour==='world'?'AI 高阶卡对称适配（S +2% / 黑卡 +5%）':'调整攻防节奏')}</span>
      </div>
      <p className="ut-prize-rule">每胜一轮获得 1 包　·　{event.reward?packs[event.reward].name+'，按系列结算':'70% 青训 / 30% 联赛'}</p>
      {club.trialBackup && <div className="ut-trial-banner" data-testid="ut-trial-banner" role="status">
        <div>
          <strong><Sparkles size={15}/> 主题试阵中（{THEME_BY_ID[club.trialBackup.challengeId]?.name}）· 原阵容已安全备份</strong>
          <span>原首发：{club.trialBackup.squad.filter(Boolean).join(' / ') || '空阵'}　·　{running?'本届完赛、淘汰或退赛后自动 100% 还原':'可随时取消还原，开赛结束后亦自动 100% 还原'}</span>
        </div>
        {!running && <button type="button" className="ut-trial-cancel" data-testid="ut-trial-cancel" onClick={cancelTrial}>
          <RotateCcw size={14}/> 取消试阵并还原原阵
        </button>}
      </div>}
      <div className="ut-checkin">
        <div className="ut-five">{lineup.map((id,i)=><div key={i}>{id?<Player id={id} training={club.training} foil={!!club.legacy?.[id]?.foil}/>:<span>＋</span>}</div>)}</div>
        <div>
          <Chemistry lineup={lineup} training={club.training}/>
          <p>{running?'本届首发已锁定':!tourOpen?'满足上方全部解锁条件后开放报名':ready?'报名后锁定本届首发':'先在梦之队选满五人'}</p>
          {ready&&!invalidRun&&<p>基础 {rating(lineup).toFixed(1)} · 培养后 {(lineup.reduce((sum,id)=>sum+trained(id,club.training).ovr,0)/5).toFixed(1)}</p>}
          {!tourOpen?<button className="ut-main" disabled>尚未解锁 {event.name}</button>:
          issue?<><p className="ut-over" role="alert">{issue}</p>
            {invalidRun?null:tour==='cn'?<button className="ut-main" onClick={matchSquad}>一键匹配合规阵容</button>:<button className="ut-main" onClick={team}>前往编队调整</button>}</>:
          <button className="ut-main" onClick={ready?start:team}>{!ready?'前往编队':locked?'继续比赛':running?'进入'+stages[round]:cup?'再战一届':'进入比赛'}　→</button>}
          {running?<button className="ut-dropout" onClick={()=>{
            if(window.confirm('确定退出本届杯赛？已赢得的卡包会保留。'+(club.trialBackup?'主题试阵原首发将自动还原。':'')))update(c=>abandonCup(c))
          }}>放弃本届</button>:ready&&<button className="ut-dropout" onClick={team}>调整首发</button>}
        </div>
      </div>

      <section className="ut-theme-panel" data-testid="ut-theme-challenges">
        <div className="ut-theme-head">
          <div>
            <small>LEGENDARY THEME CHALLENGES · 纯荣誉刻印</small>
            <h2><Award size={18}/> 传奇主题挑战与一键试阵</h2>
          </div>
          {unavailableChallenges.length>0 && <button type="button" className="ut-theme-fold" onClick={()=>setShowUnavailable(v=>!v)}>
            {showUnavailable?'收起暂缺解挑战':'查看暂缺解挑战（'+unavailableChallenges.length+'）'}
          </button>}
        </div>
        <p>动态基于当前持卡筛选可组建 5 人解的主题挑战；点击「一键试阵」自动备份原首发，完赛、淘汰、退赛或取消均 100% 还原原阵。首次取胜永久镌刻纯荣誉主题刻印（零数值加成）。</p>
        {playableChallenges.length>0 ? <div className="ut-theme-grid">
          {playableChallenges.map(ch=>{
            const activeTrial=club.trialBackup?.challengeId===ch.def.id
            return <div key={ch.def.id} className={'ut-theme-card'+(activeTrial?' active':'')} data-testid={'ut-theme-card-'+ch.def.id}>
              <div className="ut-theme-card-top">
                <b>{ch.def.name}</b>
                <span>{ch.def.rule}</span>
              </div>
              <p>{ch.def.summary}</p>
              <div className="ut-theme-preview">试阵推荐：{ch.squad!.join(' · ')}</div>
              <div className="ut-theme-card-foot">
                <small>{ch.completedCount>0?'已有 '+ch.completedCount+' 张卡获得刻印':'尚未镌刻'}</small>
                <button type="button" className={activeTrial?'ut-mini-btn':'ut-main'} disabled={running||!tourOpen}
                  data-testid={'ut-theme-trial-'+ch.def.id}
                  onClick={()=>tryTheme(ch.def.id)}>
                  {activeTrial?'当前试阵中':!tourOpen?'需先解锁本档':'一键试阵'}
                </button>
              </div>
            </div>
          })}
        </div> : <p className="ut-theme-empty">当前杯赛暂无可直接一键试阵的主题挑战，可展开下方缺口提示查看原因。</p>}
        {(showUnavailable || playableChallenges.length===0) && unavailableChallenges.length>0 && <div className="ut-theme-gaps">
          {unavailableChallenges.map(ch=><div key={ch.def.id} className="ut-theme-gap-row">
            <div>
              <strong>{ch.def.name}</strong> <span>({ch.def.rule})</span>
              <small>{ch.gap}</small>
            </div>
            {ch.needsTourSwitch && !running && <button type="button" className="ut-mini-btn"
              data-testid={'ut-theme-switch-'+ch.def.id}
              onClick={()=>tryTheme(ch.def.id,ch.needsTourSwitch!)}>
              切至东京并一键试阵
            </button>}
          </div>)}
        </div>}
      </section>
      {lineup.map(id=>prismatic(id)??darkMatter(id)??pinnacle(id)).filter(Boolean).map(p=><p key={p!.id} className="ut-prize-rule">{prismatic(p!.id)?'幻彩永恒出场':darkMatter(p!.id)?'暗物质黑卡出场':'巅峰出场'}　{p!.name} · {p!.style}</p>)}
      <p className="ut-prize-rule">本档收益：胜 +{xpRate.win} 经验 / +{coinRate.win} VC / +{shardRate.win} 碎片（夺冠再 +{coinRate.title} VC、+{shardRate.title} 碎片{tour==='world'?'、+4 永恒星辉':''}）{tour!=='cn'?' · 总决赛 BO5 胜场经验 +25%、VC +30% 且夺冠额外 +1 碎片':''} · 负 +{xpRate.loss} 经验 / +{coinRate.loss} VC / +{shardRate.loss} 碎片 · 每两败补 1 青训包</p>
      <p className="ut-prize-rule">本职特工命中修正　·　普通 S +2%　·　98 巅峰 / 暗物质黑卡 +5%（高阶 AI 对称生效）　·　幻彩永恒 +8%　·　单人杯赛不限上阵数量（同名互斥 · 好友实时对决禁用）</p>
      {last && <p className="ut-prize-rule">{last.receipts.length?'本轮已入仓　'+last.receipts.flatMap(r=>r.packs.map(p=>packs[p].name)).join(' · '):'本轮未获得新卡包'}</p>}
      {error && <p role="alert">{error}</p>}
    </div>
  </main>
}
