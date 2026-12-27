import { lazy, Suspense, useState } from 'react'
import { MatchErrorBoundary } from '../components/broadcast/MatchErrorBoundary'
import { Player } from './Collectibles'
import { edition, isSupreme } from './development'
import { choose, formatOf, hexes, kickoff, nextRole, positions, prizes, rival, startDraft } from './draft'
import { packs } from './pool'
import type { Club } from './club'
import type { Update } from './Session'
import { Chemistry } from './Honors'

const Session=lazy(()=>import('./CampaignSession'))
export function DraftDesk({c,update}:{c:Club,update:Update}){
  const [watch,setWatch]=useState(false)
  const d=c.draft
  const exit=()=>{setWatch(false);window.scrollTo(0,0)}
  if(watch&&d?.run)return <MatchErrorBoundary mode="选秀征程" onExit={exit}>
    <Suspense fallback={<p>正在准备征程实况…</p>}><Session draft club={c} update={update} exit={exit} open={exit}/></Suspense>
  </MatchErrorBoundary>
  const free=c.ticketDay!==new Date().toDateString()
  const take=(value:string)=>{
    if(update(cur=>choose(cur,value)))document.querySelector('.ut-mode')?.scrollIntoView({block:'start'})
  }
  const prize=prizes[d?.wins??0]!
  return <section className="ut-mode">
    <small>VCT　/　DRAFT GAUNTLET　 ·　♛ {c.crowns??0}</small>
    <h1>选秀征程 <em>{d?d.wins+' 胜 '+d.losses+' 败':'5 胜封王'}</em></h1>
    <div className="ut-track">{positions.map((role,i)=><span key={role} className={i<(d?.wins??0)?'lit':''}>
      <b>{i===4?'♛ BO3':'0'+(i+1)}</b>{d?.lineup[i]?edition(d.lineup[i]!)!.name:role}
    </span>)}</div>
    {!d||d.phase==='end'?<>
      {d&&<h3>{d.wins===5?'♛ 封王！':'征程结束'}　已入账 {prize.coins} VC · {packs[prize.pack].name} ×1 · {prize.shards} 暗物质碎片</h3>}
      <p>从零选出临时五人，叠加战术海克斯。前四关单图决胜，决赛三局两胜。两败出局，不影响首发与收藏。</p>
      <button className="ut-main" disabled={!free&&!c.tickets&&(c.coins??0)<1200} onClick={()=>update(cur=>startDraft(cur))}>
        {free?'今日免费入场':c.tickets?'使用门票 ×1':'1,200 VC 购票入场'}　→</button>
      <p>每日免费一次，不累计　·　额外门票 {c.tickets??0}　·　余额 {c.coins} VC</p>
      <div className="ut-prizes">{prizes.map((p,i)=><div key={i}><b>{i} 胜　{p.coins} VC</b><br/>{packs[p.pack].name}{!!p.shards&&' + '+p.shards+' 暗物质碎片'}</div>)}</div>
    </>:<>
      <p>第 {d.wins+1} 关 · {rival(d).title}　/　重点地图 {rival(d).focusMaps.join('、')}</p>
      {d.hex.length>0&&<p>{d.hex.map(h=><span key={h}>⬡ {h} · {hexes[h]}　</span>)}</p>}
      {d.phase==='loot'&&<>
        <h3>战利品三选一 · 第 {d.wins} 胜</h3>
        <div className="ut-offers">
          <button onClick={()=>take('boost')}>强化队员<b>指定一人 +3 OVR · 最高 99</b></button>
          <button onClick={()=>take('hex')}>战术叠加<b>再选一枚海克斯</b></button>
          <button onClick={()=>take('swap')}>高阶换将<b>指定位置 · 优先同职升级</b></button>
        </div>
      </>}
      {d.phase==='hex'?<>
        <h3>战术海克斯 · 三选一</h3>
        <div className="ut-offers">{d.options.map(h=><button key={h} onClick={()=>take(h)}>⬡　{h}<b>{hexes[h as keyof typeof hexes]}</b></button>)}</div>
      </>:d.options.length>0&&<>
        <h3>{d.phase==='pick'?'第 '+(d.lineup.length+1)+' 轮 · '+nextRole(d)+' 优先':d.phase==='boost'?'选择强化队员':d.phase==='swap'?'选择离队队员':'高阶换将 · 选择新队员'}
          {d.phase==='pick'&&d.options.some(isSupreme)&&<strong className="ut-shine">　✦ 王牌闪耀轮</strong>}</h3>
        <div className={d.options.length===3?"ut-offers ut-three":"ut-offers"}>{d.options.map(id=>{
          const p=edition(id)!
          return <button key={id} onClick={()=>take(id)}><Player id={id}/><b>{p.name} · {p.role} · {Math.min(99,p.ovr+(d.boosts[id]??0))}</b>
            <small>枪法 {p.aim}　意识 {p.gameSense}　指挥 {p.iglCalling}</small></button>
        })}</div>
      </>}
      {(d.phase==='ready'||d.phase==='live')&&<>
        <h3>下一战　VS　{rival(d).enemyName}　/　{76+d.wins*4} OVR · BO{formatOf(d)}</h3>
        <button className="ut-main" onClick={()=>{if(update(kickoff))setWatch(true)}}>{d.phase==='live'?'继续实况':'开始实况'} →</button>
        <Chemistry lineup={d.lineup}/>
        <p>{rival(d).enemyIds.map(id=>edition(id)!.name).join('　/　')}</p>
        <div className="ut-offers">{d.lineup.map(id=><div key={id}><Player id={id}/><b>实战 OVR {Math.min(99,edition(id)!.ovr+(d.boosts[id]??0))}</b></div>)}</div>
      </>}
    </>}
  </section>
}
