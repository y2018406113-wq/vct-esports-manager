import { lazy, Suspense, useState } from 'react'
import { MatchErrorBoundary } from '../components/broadcast/MatchErrorBoundary'
import { Player, Foil } from './Collectibles'
import { edition, isSupreme } from './development'
import { canStartDraft, choose, contracts, defeated, DRAFT_BUDGET, DRAFT_DAILY_PAID_LIMIT, DRAFT_REROLLS, DRAFT_TICKET_COST, draftPaidRemaining, extract, formatOf, hexes, kickoff, nextRole, previewBonds, price,
  prizes, recruitable, reroll, rival, rivalRating, spendingLimit, startDraft, vault, type Contract, type Draft } from './draft'
import { packs } from './pool'
import type { Club } from './club'
import type { Update } from './Session'
import { Chemistry } from './Honors'
import './raid.css'

const Session=lazy(()=>import('./CampaignSession'))
const money=(n:number)=>n.toLocaleString('en-US')+' VC'
const rating=(d:Draft,id:string)=>Math.min(99,edition(id)!.ovr+(d.boosts[id]??0))
const steps=['首战','突围','撤离点','撤离 BO3','封王 BO3']
function Contents({reward,choice=false}:{reward:ReturnType<typeof vault>,choice?:boolean}){
  return <span className="raid-items"><b>{money(reward.coins)}</b>
    <span>◆ {reward.shards} 暗物质碎片</span>
    {reward.starlight>0&&<span>✦ {reward.starlight} 永恒星辉</span>}
    <span>{choice?'精选包二选一':packs[reward.pack].name+' ×1'}{reward.gold>0&&' ＋ 金包 ×'+reward.gold}{reward.league>0&&' ＋ 联赛包 ×'+reward.league}</span>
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
  const today=new Date().toDateString()
  const free=c.ticketDay!==today
  const paidLeft=draftPaidRemaining(c,today)
  const startErr=canStartDraft(c,today)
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
      <div><small>VCT　 /　 高压搜打撤 3.0　 ·　 ♛ {c.crowns??0}</small>
        <h1>掠夺选秀 {d&&<em>{d.wins} 胜　{d.losses} 败</em>}</h1></div>
      {d&&(!lobby||d.receipt)&&<div className="raid-vault"><strong>💼 {d.receipt?'已入账':'当前战利品保险箱'}</strong>
        <Contents reward={d.receipt??vault(d)} choice={d.phase==='crown'}/>
        {!lobby&&<small>余币 +{pick?0:100*d.budget} VC　·　契约 +{d.bounty.coins} VC / +{d.bounty.shards} 碎片{(d.bounty.league??0)>0?' / +'+(d.bounty.league??0)+' 联赛包':''}</small>}
      </div>}
    </div>
    <div className="raid-path">{steps.map((label,i)=><span key={i} className={i<(d?.wins??0)?'lit':i===d?.wins&&!lobby?'now':''}>
      {i<(d?.wins??0)?'✓':'0'+(i+1)}　{label}</span>)}</div>
    {lobby?<div className="raid-panel">
      <h2>{d?.wins===5?'👑 封王成功':d?.receipt?d.losses===2?'两败出局 · 保险箱清零':'安全撤离 · 全额落袋':'带走对手的王牌，还是带着赏金撤离？'}</h2>
      <p>{DRAFT_BUDGET} 币选 5 人，{DRAFT_REROLLS} 次重摇（幻彩彩卡不入池）。每枚海克斯战术 +2，每胜全队图熟 +5、五维 +2。对手基准 84→88→92→95(BO3)→98(BO3)。三胜、四胜可撤离，五胜封王获精选包 + 4,200 VC + 10 碎片 + 3 永恒星辉。累计两败出局清零全部累计 VC 与碎片，仅留基础参与包！</p>
      <button className="ut-main" data-testid="ut-draft-start" disabled={!!startErr} title={startErr} onClick={()=>act(cur=>startDraft(cur))}>
        {free?'今日免费入场':c.tickets?'使用门票 ×1':paidLeft<=0?'今日付费场次已满（0/'+DRAFT_DAILY_PAID_LIMIT+'）':DRAFT_TICKET_COST.toLocaleString('en-US')+' VC 购票入场（今剩 '+paidLeft+'/'+DRAFT_DAILY_PAID_LIMIT+'）'}　→</button>
      <p>每天免费 1 次，付费每局 {DRAFT_TICKET_COST.toLocaleString('en-US')} VC（每日限 {DRAFT_DAILY_PAID_LIMIT} 场，今日剩余 {paidLeft}/{DRAFT_DAILY_PAID_LIMIT}）　·　额外门票 {c.tickets??0}　·　余额 {money(c.coins??0)}</p>
      <div className="raid-prizes">{prizes.map((p,i)=><div key={i}><strong>{i} 胜</strong><Contents reward={{...p,gold:0,league:0}} choice={i===5}/></div>)}</div>
    </div>:<>
      {pick&&<div className="raid-bar"><h2>第 {d.lineup.length+1}/5 轮 · {nextRole(d)}优先 {d.options.some(isSupreme)&&<em>✦ 王牌闪耀轮</em>}</h2>
        <b>◈ {d.budget} / {DRAFT_BUDGET} 币　·　本轮可用 {Math.min(5,spendingLimit(d))} 币</b>
        <button className="raid-reroll" disabled={!d.rerolls} onClick={()=>act(reroll)}>🎲 重摇本轮（剩 {d.rerolls} 次）</button>
      </div>}
      {pick&&<p>每个空位预留 1 币，选满后每余 1 币存入 100 VC。闪耀轮首现 14%，重摇有 30% 机会再出至尊卡。</p>}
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
        <h2>{d.hex.length?'黑市 · 叠加战术':'选秀总结 · 余币已折现 '+money(100*d.budget)}</h2>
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
        <p>目前 {d.losses} 败。注意高压规则：冲锋后累计两败将<b>清零本局全部累计 VC、暗物质碎片与赏金包</b>，仅保留青训参与包！{d.wins===4?'下一关是 98 OVR BO3 封王战。':'第四关为 95 OVR BO3，胜后还有一次撤离机会。'}</p>
        <div className="raid-grid two">
          <button className="raid-choice steady" onClick={()=>act(cur=>extract(cur,'leave'))}>🚁 见好就收 · 安全撤离<small>现在全额落袋</small><Contents reward={vault(d)}/></button>
          <button className="raid-choice risk" onClick={()=>act(cur=>extract(cur,'push'))}>🔥 押宝冲锋 · 挑战下一关<small>下一胜基础奖 · 不含现有赏金</small>
            <Contents reward={{...prizes[d.wins+1]!,gold:0,league:0}} choice={d.wins===4}/></button>
        </div>
        <div className="raid-danger">⚠ 若两败出局，仅保留 <Contents reward={vault(d,true)}/></div>
        <Squad d={d}/>
      </>}
      {d.phase==='crown'&&<div className="raid-crown">
        <h2>👑 选秀封王 · 终极精选包二选一</h2>
        <p>选择一包，全额领取保险箱（含 +3 永恒星辉）并永久点亮王冠 +1</p>
        <div className="raid-grid two">{(['legend','elite'] as const).map(pack=><button key={pack} className="raid-choice" onClick={()=>act(cur=>extract(cur,pack))}>
          <Foil pack={pack}/>{packs[pack].name}包<small>{packs[pack].info}</small><b>选择并领取 →</b></button>)}</div>
      </div>}
      {!!d.hex.length&&<div className="raid-traits">{d.hex.map(h=><span key={h}>⬡ {h} · {hexes[h]}</span>)}</div>}
    </>}
  </section>
}
