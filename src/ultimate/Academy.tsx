import { useEffect, useRef, useState } from 'react'
import { showModalCompat } from '../utils/showModalCompat'
import type { Club } from './club'
import { Player } from './Collectibles'
import { cards, pool } from './pool'
import { fuse, level, milestones, paths, peaks, pinnacle, redeem, requirements, specialize, specialties, trained } from './development'
import { play } from './sound'
import './academy.css'

type Props={c:Club,save:(next:Club)=>boolean,notify:(text:string)=>void}
const stats=['aim','gameSense','clutch','utility','composure'] as const
const labels=['枪法','意识','残局','道具','抗压']

export function Academy({c,save,notify,team,cup}:{team:()=>void,cup:()=>void}&Props){
  const [show,setShow]=useState(false)
  const [pick,select]=useState('')
  const list=pool.filter(p=>c.owned[p.id]).sort((a,b)=>
    Number(c.squad.includes(b.id))-Number(c.squad.includes(a.id))||
    (c.training?.[b.id]?.xp??0)-(c.training?.[a.id]?.xp??0)||b.ovr-a.ovr)
  const id=pick||list[0]?.id
  const base=id&&cards[id], t=id?c.training?.[id]:undefined
  const lv=level(t?.xp??0),xp=t?.xp??0
  const player=id&&trained(id,c.training)
  const busy=c.cup?.status==='active'&&id&&c.cup.lineup.includes(id)
  return <section className="ut-academy">
    <small>梦之队　/　{c.played??0} 场　·　{c.wins??0} 胜　·　{c.shards??0} 碎片</small>
    <div className="ut-switch">
      <button aria-pressed={!show} onClick={()=>setShow(false)}>选手培养</button>
      <button aria-pressed={show} onClick={()=>setShow(true)}>巅峰融合</button>
    </div>
    {show?<Summit {...{c,save,notify,team,cup}}/>:!id||!player||!base?
      <p>先在仓库拆开首赠包，再让五位选手报名杯赛。首场完赛就能升级。</p>:
      <>
        <div className="ut-training">
          <div><Player id={id} training={c.training}/></div>
          <div>
            <h2>{id}　<em>Lv.{lv}</em></h2>
            <p>基础 {base.ovr} → 杯赛 {player.ovr}　·　{xp} / 600 经验</p>
            <progress max={600} value={xp}/>
            <p>{lv===4?'满级 · 可继续培养其他版本':'距下一级还差 '+(milestones[lv]!-xp)+' 经验'}　·　{c.squad.includes(id)?'首发':'候补'}</p>
            <div className="ut-stats">{stats.map((k,i)=><span key={k}>{labels[i]}<b>{player[k]}</b>+{player[k]-base[k]}</span>)}</div>
          </div>
          <div className="ut-routes">
            <strong>{t?.path?'已专精':busy?'本届结束后选择':lv<2?'达到 Lv.2 后选择':'二选一 · 确认后固定'}</strong>
            {(['strike','support'] as const).map((path,i)=>{
              const preview=trained(id,{[id]:{path,xp:600}})
              return <button key={path} disabled={lv<2||!!t?.path||!!busy} aria-pressed={path===t?.path}
                onClick={()=>{
                  if(window.confirm('确定为 '+id+' 选择「'+specialties[base.role][i]+'」？此版本专精无法更换。'))save(specialize(c,id,path))
                }}>
                <b>{specialties[base.role][i]} · {paths[path]}</b>
                <small>满级 {preview.ovr}　{stats.filter(k=>preview[k]>base[k]).map(k=>labels[stats.indexOf(k)]+' +'+(preview[k]-base[k])).join('　')}</small>
              </button>
            })}
          </div>
        </div>
        <p>杯赛首发每轮胜 +120 / 负 +100。每多持有一张同版，完赛额外 +40，按历史最高重复数计，累计最多 +120，已计 {t?.boost??0}。不扣卡。</p>
        <p>单人杯赛中，S 卡选本职特工时命中修正 +2%，巅峰 +6%。低稀有度成长更快，普通卡上限 97。首发锁定期间自动升级，退赛不计。</p>
        <div className="ut-actions"><button onClick={team}>调整首发</button><button className="ut-main" onClick={cup}>前往杯赛 →</button></div>
        <div className="ut-library">{list.map(p=><button key={p.id} aria-pressed={id===p.id} onClick={()=>{select(p.id);window.scrollTo(0,0)}}>
          <Player id={p.id} training={c.training}/><span>{c.squad.includes(p.id)?'首发 · ':''}Lv.{level(c.training?.[p.id]?.xp??0)}　{c.training?.[p.id]?.xp??0} / 600</span>
        </button>)}</div>
      </>}
  </section>
}

function Summit({c,save,notify,team,cup}:{team:()=>void,cup:()=>void}&Props){
  const [id,select]=useState(peaks[0]!.id)
  const [confirm,ask]=useState(false)
  const [reveal,show]=useState(false)
  const modal=useRef<HTMLDialogElement>(null)
  useEffect(()=>{if(confirm&&modal.current)return showModalCompat(modal.current)},[confirm])
  useEffect(()=>{if(reveal)window.scrollTo(0,0)},[reveal])
  const p=pinnacle(c.peak||id)!
  const goals=requirements(c),ready=goals.every(([,n,total])=>n>=total)
  if(c.peak)return <div className={'ut-coronation'+(reveal?' unveil':'')}>
    <small>生涯唯一　/　巅峰签约</small><Player id={p.id}/><h2>{p.name} · {p.trait}</h2>
    <p>{p.style}　·　仅限杯赛，同名原版仍保留但不能同场</p>
    <div className="ut-actions"><button className="ut-main" onClick={()=>{team();window.scrollTo(0,0)}}>前往编队 →</button>
      <button disabled={(c.shards??0)<30} onClick={()=>{if(save(redeem(c)))notify('88+ 精选包已入仓')}}>30 碎片换 88+ 包</button></div>
    <p>本档融合已完成。继续打杯赛攒碎片、培养队友，补齐 60 张经典图鉴。</p>
  </div>
  return <>
    <p>本档终身三选一　·　仅限杯赛　·　原版保留，巅峰不占图鉴　·　本职特工命中修正 +6%</p>
    <div className="ut-summit">
      <div className="ut-trio">{peaks.map(hero=><button key={hero.id} aria-pressed={hero.id===id} onClick={()=>select(hero.id)}>
        <Player id={hero.id}/><b>{hero.name}</b><small>{hero.style}</small>
        {stats.map((k,i)=><span key={k}>{labels[i]} <strong>{hero[k]}</strong></span>)}
      </button>)}</div>
      <div className="ut-goals">
        <h2>签约条件</h2>
        {goals.map(([label,n,total])=><div key={label}>
          <span>{label}<b>{n} / {total}　{n>=total?'✓':'差 '+(total-n)}</b></span><progress value={n} max={total}/>
        </div>)}
        <p>每轮胜 +3 / 负 +2 碎片，捧杯再 +4。只消耗 72 碎片，无需原卡。</p>
        {ready&&c.cup?.status!=='active'?<button className="ut-main" onClick={()=>ask(true)}>融合 {p.name} →</button>:
          <button className="ut-main" onClick={cup}>{c.cup?.status==='active'?'先完成本届杯赛':'前往杯赛 →'}</button>}
      </div>
    </div>
    {confirm&&<dialog ref={modal} onCancel={()=>ask(false)} className="ut-modal ut-confirm" aria-label="永久融合确认">
      <h2>永久选择 {p.name}？</h2><Player id={p.id}/>
      <p>将消耗 72 冠军碎片，剩余 {c.shards!-72}。本档唯一机会，用后不可撤销。将永久放弃 {peaks.filter(h=>h.id!==p.id).map(h=>h.name).join(' 和 ')} 的巅峰形态。</p>
      <div className="ut-actions"><button autoFocus onClick={()=>ask(false)}>返回比较</button>
        <button className="ut-main" onClick={()=>{
          ask(false)
          if(save(fuse(c,id))){show(true);if(!c.muted)play('fusion')}
        }}>确认永久融合</button></div>
    </dialog>}
  </>
}
