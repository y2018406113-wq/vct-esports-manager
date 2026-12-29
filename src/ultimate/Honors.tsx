import { useState, useRef } from 'react'
import { useCoachDialog } from '../components/lobby/useCoachDialog'
import { activeBonds, bonds, type Club } from './club'
import { campaignCleared } from './campaign'
import { order, tours } from './cup'
import { activateEvo, darkMatters, evoCaps, ownedDarkMatters, ownedPrismatics, prismatics, trained, type Training } from './development'
import { CAMPAIGN_STAGES } from './campaign'
import { pool } from './pool'
import { dexCount } from './legacy'
import { Player } from './Collectibles'
import { boosts } from './roster'

export function bonus(name:string){
  const [stat,n]=boosts[name]!
  return {aim:'枪法',utility:'道具',clutch:'残局',gameSense:'意识',composure:'冷静'}[stat]+' +'+n
}
export function Chemistry({lineup,training}:{lineup:string[],training?:Training}){
  const active=activeBonds(lineup,training)
  return <div className="ut-chem">化学反应 {active.length} / {bonds.length} · 单人每人合计至多 +3
    {bonds.filter(b=>active.includes(b.name)).map(b=><span key={b.name}>✦ {b.name} · {b.details} · {bonus(b.name)}</span>)}
  </div>
}
export function commitEvolution(c:Club,id:string,confirmed:boolean,save:(n:Club)=>boolean) {
  if(!confirmed || c.evoTarget)return false
  const next=activateEvo(c,id)
  return next!==c && save(next)
}

export function Lab({c,save,team}:{c:Club,save:(n:Club)=>boolean,team:()=>void}){
  const [preview,inspect]=useState<string>()
  const submitted=useRef(false)
  const id=c.evoTarget
  const evo=id?c.training?.[id]?.evo:undefined
  const busy=c.cup?.status==='active'||!!(c.campaignRun&&!c.campaignRun.settled)
  const cards=pool.filter(p=>c.owned[p.id]&&p.grade!=='S')
  const candidate=!id && cards.find(p=>p.id===preview)
  const dialog=useCoachDialog(!!candidate)
  return <section className="ut-mode">
    {candidate && <dialog className="ut-modal evo-confirm" ref={dialog} onCancel={()=>inspect(undefined)} aria-label="确认进化">
      <small>唯一进化槽 · {c.squad.includes(candidate.id)?'当前首发':'未在首发，须先编队才能累计胜场'}</small>
      <h2>{candidate.name} · {candidate.grade} 上限 {evoCaps[candidate.grade]}</h2>
      <p>激活后锁定该选手，完成全部三阶段才可换卡。仅单人杯赛或战役计入。</p>
      <ol><li>① 携卡首发累计 2 胜</li><li>② 再胜东京及以上或战役第 3–6 章</li><li>③ 累计 5 胜，含 BO3 或 BO5 胜利</li></ol>
      <button type="button" className="ut-mini-btn" data-dialog-start onClick={()=>inspect(undefined)}>取消</button>
      <button type="button" className="ut-main" disabled={busy} onClick={()=>{
        if(submitted.current)return
        submitted.current=true
        if(commitEvolution(c,candidate.id,true,save))inspect(undefined)
        else submitted.current=false
      }}>确认激活 {candidate.name}</button>
    </dialog>}
    <small>EVOLUTION LAB　/　{honors(c).evo} 张已破界</small>
    <h1>传奇进化 <em>{id??'免费槽位 1 / 1'}</em></h1>
    <p>单人杯赛或战役携卡取胜，单项最高 99，五维加成受破界总评上限约束。激活后须完成全部阶段才可换卡，好友对决不带加成。</p>
    <div className="ut-prizes">{['累计 2 胜 · 五维 +2','再胜东京及以上或战役第 3–6 章 · 五维 +2，解锁大赛之心','累计 5 胜含 BO3 / BO5 胜利 · 破界镀层'].map((s,i)=>
      <div key={s}><b>{(evo?.stage??0)>i?'✓ ':''}阶段 {i+1}</b><br/>{s}</div>)}</div>
    {id&&evo?<div className="ut-evo-target"><Player id={id} training={c.training}/><div>
      <h3>{evo.wins} 胜 · 长系列 {evo.series?'已胜':'未胜'}</h3>
      <p>{evo.stage>=2?'已解锁大赛之心 · 关键战强化':'请将目标加入首发'}</p><button className="ut-main" onClick={team}>调整首发 →</button>
    </div></div>:<>
      <p>{busy?'本届比赛结束后可激活':cards.length?'选择一张本命卡 · R 91 / SR 94 / SSR 96 · 单项最高 99':'先从仓库获得 R、SR 或 SSR 卡'}</p>
      <div className="ut-library">{cards.sort((a,b)=>Number(!!c.training?.[b.id]?.evo)-Number(!!c.training?.[a.id]?.evo)).map(p=>
        <button key={p.id} disabled={busy||!!c.training?.[p.id]?.evo} onClick={()=>{submitted.current=false;inspect(p.id)}}>
          <Player id={p.id} training={c.training}/>{c.training?.[p.id]?.evo?'✦ 已破界':'预览 → '+evoCaps[p.grade]}
        </button>)}</div>
    </>}
  </section>
}
export function honors(c:Club){
  const cups=order.map(t=>c.trophies?.[t]??0)
  return {cups,unassigned:Math.max(0,(c.titles??0)-cups.reduce((a,b)=>a+b,0)),crowns:c.crowns??0,
    stages:campaignCleared(c).length,evo:Object.values(c.training??{}).filter(t=>t.evo?.stage===3).length,
    dark:ownedDarkMatters(c).length,prismatic:ownedPrismatics(c).length,dex:dexCount(c),active:activeBonds(c.squad,c.training)}
}
export function poster(c:Club,name:string,canvas:HTMLCanvasElement){
  canvas.width=1200
  canvas.height=675
  const g=canvas.getContext('2d')!
  const mint='#68ffe1',gold='#ffd789'
  const bg=g.createLinearGradient(0,0,1200,675)
  bg.addColorStop(0,'#062e39')
  bg.addColorStop(.54,'#0c1326')
  bg.addColorStop(1,'#412363')
  g.fillStyle=bg
  g.fillRect(0,0,1200,675)
  function label(s:string,x:number,y:number,size:number,color='#f7f9ff',width=1090){
    g.font='bold '+size+'px "Microsoft YaHei", sans-serif'
    g.fillStyle=color
    g.fillText(s,x,y,width)
  }
  const h=honors(c)
  label('VCT   /   传奇典藏     +     CLUB RECORD',54,52,18,mint)
  label(name||'梦之队',52,116,48,gold,720)
  label('♛  选秀封王  × '+h.crowns,860,102,30,gold)
  c.squad.forEach((id,i)=>{
    const x=54+222*i,p=id?trained(id,c.training):null
    const color=c.training?.[id]?.evo?.stage===3?'#fe95fd':i%2?gold:mint
    g.fillStyle='#ffffff10'
    g.fillRect(x,150,202,264)
    g.fillStyle=color
    g.fillRect(x,150,202,4)
    if(!p){label('待招募',x+54,300,24);return}
    label(String(p.ovr),x+16,204,40,color)
    label(p.role,x+132,199,19,color)
    g.save()
    g.translate(x+101,272)
    g.strokeStyle=color
    g.lineWidth=5
    const sides={决斗:3,先锋:4,控场:6,哨卫:5}[p.role]
    for(let j=0;j<3;j++){
      g.beginPath()
      for(let k=0;k<sides;k++){
        const a=2*Math.PI*k/sides,r=60-15*j
        g.lineTo(Math.sin(a)*r,-Math.cos(a)*r)
      }
      g.closePath()
      g.stroke()
      g.rotate(.26)
    }
    g.restore()
    label(p.name,x+15,368,25,'#fff',175)
    label(p.region+'   /   '+p.team,x+16,397,15,color,175)
  })
  label('✦  '+(h.active.join('    /    ')||'自由阵容'),54,460,22,mint)
  label(order.map((t,i)=>tours[t].name+' ×'+h.cups[i]).join('     '),54,514,21)
  label('总冠 '+(c.titles??0)+'     战役 '+h.stages+'/'+CAMPAIGN_STAGES.length+'     幻彩 '+h.prismatic+'/'+prismatics.length+'     暗物质 '+h.dark+'/'+darkMatters.length+'     图鉴 '+h.dex+'/'+pool.length,54,565,24,gold)
  g.fillStyle=mint
  g.fillRect(54,603,1090,2)
  label('LEGENDS     /     V7.1',54,645,18,mint)
  label('djmgr.cn',1020,646,24)
  return canvas.toDataURL('image/png')
}
export function TrophyRoom({c}:{c:Club}){
  const [name,rename]=useState('梦之队')
  const [url,show]=useState('')
  const h=honors(c)
  return <section className="ut-mode">
    <small>CLUB RECORD　/　总冠 {c.titles??0}　{h.unassigned?'含旧档未分档 '+h.unassigned+' 冠':''}</small>
    <h2>荣誉陈列室　♛ {h.crowns} 次封王</h2>
    <div className="ut-prizes">{order.map((t,i)=><div key={t}><b>🏆 {tours[t].name}</b> × {h.cups[i]}</div>)}</div>
    <p>传奇战役 {h.stages}/{CAMPAIGN_STAGES.length}　·　EVO {h.evo}　·　幻彩永恒 {h.prismatic}/{prismatics.length}　·　暗物质 {h.dark}/{darkMatters.length}　·　图鉴 {h.dex}/{pool.length}</p>
    <div className="ut-offers">{c.squad.map((id,i)=>id?<Player key={i} id={id} training={c.training}/>:<div key={i}>0{i+1}　待招募</div>)}</div>
    <Chemistry lineup={c.squad} training={c.training}/>
    <div className="ut-actions"><input aria-label="俱乐部名" maxLength={18} value={name} onChange={e=>{rename(e.target.value);show('')}}/>
      <button className="ut-main" onClick={()=>show(poster(c,name.trim(),document.createElement('canvas')))}>生成战绩晒图卡片</button>
      {url&&<a download="俱乐部战绩.png" href={url}>下载 PNG ↓</a>}</div>
    {url&&<img src={url} alt="俱乐部战绩名片预览"/>}
  </section>
}
