import { lazy, Suspense, useState } from 'react'
import { MatchErrorBoundary } from '../components/broadcast/MatchErrorBoundary'
import { Player, Foil } from './Collectibles'
import { edition, isSupreme } from './development'
import { choose, contracts, defeated, extract, formatOf, hexes, kickoff, nextRole, previewBonds, price,
  prizes, recruitable, reroll, rival, rivalRating, spendingLimit, startDraft, vault, type Contract, type Draft } from './draft'
import { packs } from './pool'
import type { Club } from './club'
import type { Update } from './Session'
import { Chemistry } from './Honors'
import './raid.css'

const Session=lazy(()=>import('./CampaignSession'))
const money=(n:number)=>n.toLocaleString('en-US')+' VC'
const rating=(d:Draft,id:string)=>Math.min(99,edition(id)!.ovr+(d.boosts[id]??0))
const steps=['首战','突围','撤离点','撤离点','封王 BO3']
function Contents({reward,choice=false}:{reward:ReturnType<typeof vault>,choice?:boolean}){
  return <span className="raid-items"><b>{money(reward.coins)}</b>
    <span>◆ {reward.shards} 暗物质碎片</span>
    <span>{choice?'终极包二选一':packs[reward.pack].name+' ×1'}{reward.gold>0&&' ＋ 金包 ×'+reward.gold}</span>
  </span>
}

function Squad({d}:{d:Draft}){
  const mean=d.lineup.reduce((n,id)=>n+rating(d,id),0)/d.lineup.length
  return <div className="raid-roster">
    <b>{mean.toFixed(1)} OVR　{mean>=91?'S+ 天胡构筑':mean>=88?'S 王牌':mean>=84?'A 劲旅':'B 潜力股'}</b>
    <div>{d.lineup.map(id=><span key={id}>{edition(id)!.name} <b>{rating(d,id)}</b></span>)}</div>
    <Chemistry lineup={d.lineup}/>
  </div>
}

function Scout({id}:{id:string}){
  const p=edition(id)!
  const values=[['枪法',p.aim],['意识',p.gameSense],['道具',p.utility],['残局',p.clutch],['冷静',p.composure]] as const
  const sorted=[...values].sort((a,b)=>b[1]-a[1])
  return <div><Player id={id}/><small>强项 {sorted[0]!.join(' ')} · 弱项 {sorted[4]!.join(' ')}</small></div>
}

function intel(d:Draft,id:string){
  const possible=d.lineup.flatMap(old=>previewBonds(d.lineup,id,old))
  return possible.find(s=>s.startsWith('✦'))??possible[0]??'保持现有阵型'
}

export function DraftDesk({c,update}:{c:Club,update:Update}){
  const [watch,setWatch]=useState(false)
  const d=c.draft
  const exit=()=>{setWatch(false);window.scrollTo(0,0)}
  if(watch&&d?.run)return <MatchErrorBoundary mode="掠夺选秀" onExit={exit}>
    <Suspense fallback={<p>正在准备实况…</p>}><Session draft club={c} update={update} exit={exit} open={exit}/></Suspense>
  </MatchErrorBoundary>
  const free=c.ticketDay!==new Date().toDateString()
  const act=(change:(cur:Club)=>Club)=>{
    if(update(cur=>cur.draft===d?change(cur):cur))document.querySelector('.raid')?.scrollIntoView({block:'start'})
  }
  const take=(value:string)=>act(cur=>choose(cur,value))
  const fight=(contract:Contract)=>{
    if(update(cur=>kickoff(cur,contract)))setWatch(true)
  }
  const lobby=!d||d.phase==='end'
  const enemy=d&&rival(d)
  const pick=d?.phase==='pick'
  const select=d&&(pick||d.phase==='replace'||d.phase==='boost')
  return <section className="raid" data-phase={d?.phase??'lobby'}>
    <div className="raid-top">
      <div><small>VCT　 /　 搜打撤豪赌 2.0　 ·　 ♛ {c.crowns??0}</small>
        <h1>掠夺选秀 {d&&<em>{d.wins} 胜　{d.losses} 败</em>}</h1></div>
      {d&&(!lobby||d.receipt)&&<div className="raid-vault"><strong>💼 {d.receipt?'已入账':'当前战利品保险箱'}</strong>
        <Contents reward={d.receipt??vault(d)} choice={d.phase==='crown'}/>
        {!lobby&&<small>余币 +{pick?0:150*d.budget} VC　·　契约 +{d.bounty.coins} VC / +{d.bounty.shards} 碎片 / +{d.bounty.gold} 金包</small>}
      </div>}
    </div>
    <div className="raid-path">{steps.map((label,i)=><span key={i} className={i<(d?.wins??0)?'lit':i===d?.wins&&!lobby?'now':''}>
      {i<(d?.wins??0)?'✓':'0'+(i+1)}　{label}</span>)}</div>
    {lobby?<div className="raid-panel">
      <h2>{d?.wins===5?'👑 封王成功':d?.receipt?d.losses===2?'两败出局 · 折半撤退':'安全撤离 · 全额落袋':'带走对手的王牌，还是带着赏金撤离？'}</h2>
      <p>15 币选 5 人，2 次重摇。胜者可夺走对手一人。三胜、四胜可撤离，五胜封王。累计两败，VC、碎片、额外金包各折半取整，保留胜档基础包。</p>
      <button className="ut-main" disabled={!free&&!c.tickets&&(c.coins??0)<1500} onClick={()=>act(cur=>startDraft(cur))}>
        {free?'今日免费入场':c.tickets?'使用门票 ×1':'1,500 VC 购票入场'}　→</button>
      <p>每天免费一次，不累计　·　额外门票 {c.tickets??0}　·　余额 {money(c.coins??0)}</p>
      <div className="raid-prizes">{prizes.map((p,i)=><div key={i}><strong>{i} 胜</strong><Contents reward={{...p,gold:0}} choice={i===5}/></div>)}</div>
    </div>:<>
      {pick&&<div className="raid-bar"><h2>第 {d.lineup.length+1}/5 轮 · {nextRole(d)}优先 {d.options.some(isSupreme)&&<em>✦ 王牌闪耀轮</em>}</h2>
        <b>◈ {d.budget} / 15 币　·　本轮可用 {Math.min(5,spendingLimit(d))} 币</b>
        <button className="raid-reroll" disabled={!d.rerolls} onClick={()=>act(reroll)}>🎲 重摇本轮（剩 {d.rerolls} 次）</button>
      </div>}
      {pick&&<p>每个空位预留 1 币，选满后每余 1 币存入 150 VC。闪耀轮重摇有 72% 机会再出至尊卡。</p>}
      {select&&<>
        {!pick&&<div className="raid-bar"><h2>{d.phase==='boost'?'指定强化 · +3 OVR':d.recruit?'谁给 '+edition(d.recruit)!.name+' 让位？':'继续旧局换将'}</h2>
          {d.legacySlot===undefined&&<button onClick={()=>take('back')}>← 返回掠夺桌</button>}</div>}
        <div className={'raid-grid '+(d.options.length===3?'three':'five')}>{d.options.map(id=>{
          const p=edition(id)!,expensive=pick&&price(id)>spendingLimit(d)
          const tags=pick?previewBonds(d.lineup,id):d.recruit?previewBonds(d.lineup,d.recruit,id):[]
          const capped=d.phase==='boost'&&rating(d,id)===99
          return <button className="raid-card" key={id} disabled={expensive||capped} onClick={()=>take(id)}>
            <Player id={id}/>
            <span className="raid-meta">
              {pick&&<b className="raid-cost">◈ {price(id)} 币</b>}
              <strong>{p.name} · {p.role} · {rating(d,id)}</strong>
              <small>枪法 {p.aim}　意识 {p.gameSense}　指挥 {p.iglCalling}</small>
              {tags.slice(0,2).map(t=><span className="raid-tag" key={t}>{t}</span>)}
              {pick&&!tags.length&&<span className="raid-tag">{p.region} · 暂无新增羁绊</span>}
              <b>{expensive?'预算不足，可省钱或重摇':pick?'签下选手 →':capped?'已达上限':d.phase==='boost'?'强化至 '+Math.min(99,rating(d,id)+3):d.recruit?'替换此人':'签下此人'}</b>
            </span>
          </button>
        })}</div>
        {pick&&d.lineup.length>0&&<Squad d={d}/>}
      </>}
      {d.phase==='hex'&&<>
        <h2>{d.hex.length?'黑市 · 叠加战术':'选秀总结 · 余币已折现 '+money(150*d.budget)}</h2>
        <Squad d={d}/><h3>战术海克斯 · 三选一</h3>
        <div className="raid-grid three">{d.options.map(h=><button className="raid-choice" key={h} onClick={()=>take(h)}>⬡　{h}<small>{hexes[h as keyof typeof hexes]}</small></button>)}</div>
      </>}
      {(d.phase==='ready'||d.phase==='live')&&enemy&&<>
        <div className="raid-bar"><h2>第 {d.wins+1} 关　VS　{enemy.enemyName}</h2><b>BO{formatOf(d)} · 基准 {rivalRating(d)} OVR</b></div>
        <p>{enemy.subtitle.replace(/BO[135].*$/,'')}　·　重点地图 {enemy.focusMaps.join(' / ')}　·　下列为原卡属性，赛场按关卡均评调整</p>
        <div className="raid-grid five scout">{enemy.enemyIds.map(id=><Scout key={id} id={id}/>)}</div>
        {d.phase==='live'?<button className="ut-main" onClick={()=>setWatch(true)}>{contracts[d.contract!].name} · 继续实况 →</button>:<>
          <h3>赏金契约 · 选一份签署后出战</h3>
          <div className="raid-grid three">{(Object.keys(contracts) as Contract[]).map(k=><button key={k} className={'raid-choice '+k} onClick={()=>fight(k)}>
            {contracts[k].name}<small>{contracts[k].rule}</small><b>{contracts[k].bonus}</b><small>签署并开战 →</small>
          </button>)}</div>
        </>}
        <Squad d={d}/>
      </>}
      {d.phase==='loot'&&<>
        <h2>🏆 掠夺手下败将 · {d.run!.match.teamB.name}</h2>
        <p>{contracts[d.contract??'steady'].name} · {d.met?'契约达成':'契约未达成'}　/　选择一人加入临时首发，再指定离队者。羁绊提示按可行换人预估。</p>
        <div className="raid-grid five">{defeated(d).map(id=>{
          const ok=recruitable(d,id)
          return <button className="raid-card" key={id} disabled={!ok} onClick={()=>take(id)}><Player id={id}/>
            <span className="raid-meta"><strong>{edition(id)!.role} · {edition(id)!.ovr} OVR</strong>
            <span className="raid-tag">{ok?intel(d,id):'同名选手已在队'}</span><b>{ok?'掠夺 '+edition(id)!.name:'不可重复'}</b></span></button>
        })}</div>
        <h3>{defeated(d).every(id=>!recruitable(d,id))?'全员同名，请选择黑市强化':'放弃掠夺 · 黑市强化'}</h3>
        <div className="raid-grid two"><button className="raid-choice" onClick={()=>take('boost')}>指定一人强化 +3 OVR<small>本轮保留，最高 99</small></button>
          <button className="raid-choice" onClick={()=>take('hex')}>叠加战术海克斯<small>再抽三选一</small></button></div>
        <Squad d={d}/>
      </>}
      {d.phase==='extract'&&<>
        <h2>撤离窗口 · 第 {d.wins} 胜</h2>
        <p>目前 {d.losses} 败。冲锋后累计两败，全部 VC、暗物质碎片和额外金包各折半向下取整，保留基础包。{d.wins===4?'下一关是 BO3 封王战。':'第四胜后还有一次撤离机会。'}</p>
        <div className="raid-grid two">
          <button className="raid-choice steady" onClick={()=>act(cur=>extract(cur,'leave'))}>🚁 见好就收 · 安全撤离<small>现在全额落袋</small><Contents reward={vault(d)}/></button>
          <button className="raid-choice risk" onClick={()=>act(cur=>extract(cur,'push'))}>🔥 押宝冲锋 · 挑战下一关<small>下一胜基础奖 · 不含现有赏金</small>
            <Contents reward={{...prizes[d.wins+1]!,gold:0}} choice={d.wins===4}/></button>
        </div>
        <div className="raid-danger">若本档出局，仅保留 <Contents reward={vault(d,true)}/></div>
        <Squad d={d}/>
      </>}
      {d.phase==='crown'&&<div className="raid-crown">
        <h2>👑 选秀封王 · 终极卡包二选一</h2>
        <p>选择一包，全额领取保险箱并永久点亮王冠 +1</p>
        <div className="raid-grid two">{(['darkMatter','legend'] as const).map(pack=><button key={pack} className="raid-choice" onClick={()=>act(cur=>extract(cur,pack))}>
          <Foil pack={pack}/>{packs[pack].name}包<small>{packs[pack].info}</small><b>选择并领取 →</b></button>)}</div>
      </div>}
      {!!d.hex.length&&<div className="raid-traits">{d.hex.map(h=><span key={h}>⬡ {h} · {hexes[h]}</span>)}</div>}
    </>}
  </section>
}
