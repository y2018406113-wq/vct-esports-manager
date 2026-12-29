import { Lab } from './Honors'
import { evoCaps } from './development'
import { useEffect, useRef, useState } from 'react'
import { RotateCw } from 'lucide-react'
import { showModalCompat } from '../utils/showModalCompat'
import type { Club } from './club'
import { AceCardModal } from './AceCard'
import { Player } from './Collectibles'
import { cards, pool, type Card } from './pool'
import {
  canCraftDarkMatter,
  canCraftPrismatic,
  cardCap,
  certify,
  craftDarkMatter,
  craftPrismatic,
  DARK_SHARD_COST,
  darkMatters,
  DUPLICATE_BOOST_CAP,
  DUPLICATE_BOOST_STEP,
  fuse,
  fusedPeaks,
  fusionTier,
  hasAnyBaseVersion,
  hasDarkMatter,
  hasPeak,
  hasPrismatic,
  isMastered,
  level,
  MAX_XP,
  milestones,
  ownedDarkMatters,
  ownedPeaks,
  ownedPrismatics,
  paths,
  peakFusionTiers,
  peakMotherId,
  peaks,
  pinnacle,
  preview,
  PRISMATIC_STARLIGHT_COST,
  prismaticRequirements,
  prismatics,
  redeem,
  requirements,
  specialize,
  specialties,
  trained,
} from './development'
import {
  ACTIVE_MAP_POOL,
  canTrainMap,
  clubMapMastery,
  MAP_LOSS_GAIN,
  MAP_MASTERY_CAP,
  MAP_MASTERY_DEFAULT,
  MAP_TRAIN_COST,
  MAP_TRAIN_GAIN,
  MAP_WIN_GAIN,
  mapDisplayName,
  mapMasteryTier,
  trainMap,
} from './mapMastery'
import { play } from './sound'
import './academy.css'

type Props={c:Club,save:(next:Club)=>boolean,notify:(text:string)=>void}
const stats=['aim','gameSense','clutch','utility','composure'] as const
const labels=['枪法','意识','残局','道具','抗压']

function changes(from:Card,to:Card){
  return stats.map((k,i)=>to[k]>from[k]?labels[i]+' '+from[k]+'→'+to[k]+' (+'+(to[k]-from[k])+')':'')
    .filter(Boolean).join('　')||'五维已达本阶段上限'
}
function Routes({c,id,save}:{c:Club,id:string,save:Props['save']}){
  const t=c.training?.[id]??{xp:0},lv=level(t.xp),p=trained(id,c.training),base=cards[id]!,cap=t.evo?Math.max(cardCap(base),evoCaps[base.grade]):cardCap(base)
  const busy=c.cup?.status==='active'&&c.cup.lineup.includes(id)
  const next=milestones[lv]
  const progress=next&&trained(id,{[id]:{...t,xp:next}})
  const choices=(['strike','support'] as const).map((path,i)=>({
    path,name:specialties[p.role][i]+' · '+paths[path],...preview(id,t,path),
  }))
  if(t.certified)return <div className="ut-routes"><strong>封顶结业 · 已计入满级专精</strong><p>旧档五维完整保留。</p></div>
  if(t.path)return <div className="ut-routes">
    <strong>已专精 · {choices.find(r=>r.path===t.path)!.name}</strong>
    <p>{progress?'下一级　'+changes(p,progress):'满级 · 已计入融合条件'}</p>
    {(t.legacy||t.legacyFloor)&&<small>已保留旧档属性下限，升级不会扣点。</small>}
  </div>
  if(lv===4&&choices.every(r=>!r.gain))return <div className="ut-routes">
    <strong>旧档五维已封顶</strong>
    <p>两条路线均无法再加点。结业会保留现有属性，计入满级专精，不扣材料。</p>
    <button disabled={busy} onClick={()=>{
      if(window.confirm('确认封顶结业？保留五维，不选择路线，计入满级专精。'))save(certify(c,id))
    }}>{busy?'本届结束后可结业':'确认封顶结业'}</button>
  </div>
  return <div className="ut-routes">
    <strong>{busy?'本届结束后选择':lv<2?'达到 Lv.2（'+milestones[1]+' 经验）后选择':'选择专精 · 确认后固定'}</strong>
    {choices.map(({path,name,after,max,gain})=>{
      const delta=changes(p,after)
      return <button key={path} disabled={lv<2||busy||!gain} onClick={()=>{
        if(window.confirm(id+' · '+name+'\n'+delta+'\n确认后此版本专精无法更换。'))save(specialize(c,id,path))
      }}>
        <b>{name}</b>
        <small>{lv<2?'练到二级并选择':'选择后'}　{delta}</small>
        <small>总评 {p.ovr}→{after.ovr}{after.ovr>=cap?'（本档上限 '+cap+'）':''}{lv<4?'　满级 '+max.ovr:''}</small>
      </button>
    })}
  </div>
}

export function Academy({c,save,notify,team,cup}:{team:()=>void,cup:()=>void}&Props){
  const [tab,setTab]=useState<'train'|'maps'|'peak'|'dark'|'prism'|'evo'>('train')
  const [pick,select]=useState('')
  const [inspectId,setInspectId]=useState<string|undefined>()
  const list=pool.filter(p=>c.owned[p.id]).sort((a,b)=>
    Number(c.squad.includes(b.id))-Number(c.squad.includes(a.id))||
    (c.training?.[b.id]?.xp??0)-(c.training?.[a.id]?.xp??0)||b.ovr-a.ovr)
  const id=pick||list[0]?.id
  const base=id&&cards[id], t=id?c.training?.[id]:undefined
  const lv=level(t?.xp??0),xp=t?.xp??0
  const player=id&&trained(id,c.training)
  const cap=base?t?.evo?Math.max(cardCap(base),evoCaps[base.grade]):cardCap(base):97
  const peaksList=ownedPeaks(c)
  const darkList=ownedDarkMatters(c)
  const prismList=ownedPrismatics(c)
  const mastery=clubMapMastery(c)
  const avgMap=(ACTIVE_MAP_POOL.reduce((sum,m)=>sum+mastery[m],0)/ACTIVE_MAP_POOL.length).toFixed(1)
  return <section className="ut-academy">
    <small>梦之队　/　{c.played??0} 场　·　{c.wins??0} 胜　·　{(c.coins??0).toLocaleString()} VC　·　{c.shards??0} 冠军碎片　·　{c.darkShards??0} 暗物质碎片　·　{c.prismaticShards??0} 永恒星辉　·　7 图均熟 {avgMap}</small>
    <div className="ut-switch">
      <button aria-pressed={tab==='train'} onClick={()=>setTab('train')}>选手培养</button>
      <button aria-pressed={tab==='maps'} data-testid="ut-academy-maps-tab" onClick={()=>setTab('maps')}>7 图熟练度（均 {avgMap}）</button>
      <button aria-pressed={tab==='peak'} onClick={()=>setTab('peak')}>巅峰融合 {peaksList.length?`(${peaksList.length}/3)`:''}</button>
      <button aria-pressed={tab==='dark'} data-testid="ut-academy-dark-tab" onClick={()=>setTab('dark')}>暗物质兑换 ({darkList.length}/{darkMatters.length})</button>
      <button aria-pressed={tab==='prism'} data-testid="ut-academy-prism-tab" onClick={()=>setTab('prism')}>幻彩神殿 ({prismList.length}/{prismatics.length})</button>
      <button aria-pressed={tab==='evo'} onClick={()=>setTab('evo')}>传奇进化</button>
    </div>
    {tab==='evo'?<Lab {...{c,save,team}}/>:tab==='maps'?<MapMasteryPanel c={c} save={save} notify={notify}/>:tab==='prism'?<PrismaticSanctuaryForge {...{c,save,notify,team,onInspect:setInspectId}}/>:tab==='dark'?<DarkMatterForge {...{c,save,notify,team,onInspect:setInspectId}}/>:tab==='peak'?<Summit {...{c,save,notify,team,cup,onInspect:setInspectId}}/>:!id||!player||!base?
      <p>先在仓库拆开首赠包，再让五位选手报名杯赛。赢 3–4 场即可升至 Lv.1，达成 Lv.2 解锁专精。</p>:
      <>
        <div className="ut-training">
          <div className="ut-training-card-col">
            <Player id={id} training={c.training} foil={!!c.legacy?.[id]?.foil}/>
            <button type="button" className="ut-academy-flip-btn" data-testid="ut-academy-flip-btn" onClick={()=>setInspectId(id)}>
              <RotateCw size={13}/> 翻转查看王牌履历
            </button>
          </div>
          <div>
            <h2>{id}　<em>Lv.{lv}</em></h2>
            <p>基础 {base.ovr} → 杯赛 {player.ovr}（{base.grade} 级上限 {cap}）　·　{xp} / {MAX_XP} 经验</p>
            {(base.grade==='S'||base.iglCalling>=90)&&<div className="ut-perk-badges compact">
              {base.grade==='S'&&<div className="ut-perk-badge perk-s">S 级特权：杯赛本职特工命中 +2% · 培养上限 97（普通 SSR 上限 95）</div>}
              {base.iglCalling>=90&&<div className="ut-perk-badge perk-igl">顶级 IGL 指挥（不计入面板总评，实战大幅提升全队战术与胜率）</div>}
            </div>}
            {player.ovr>=cap&&<small>总评已达本稀有度上限（{cap}） · 单项最高 99</small>}
            <progress max={MAX_XP} value={xp}/>
            <div className="ut-milestones">
              {milestones.map((m,i)=><span key={m} className={xp>=m?'reached':''}>Lv.{i+1} · {m}</span>)}
            </div>
            <p>{lv===4?'满级 · 可继续培养其他版本':'距下一级还差 '+(milestones[lv]!-xp)+' 经验'}　·　{c.squad.includes(id)?'首发':'候补'}</p>
            <div className="ut-stats">{stats.map((k,i)=><span key={k}>{labels[i]}<b>{player[k]}</b>{player[k]===99?'已满':'+'+(player[k]-base[k])}</span>)}</div>
          </div>
          <Routes c={c} id={id} save={save}/>
        </div>
        <p>杯赛阶梯经验：胜场 CN +45 / 东京 +65 / 洛杉矶 +85 / 首尔 +110 / 全明星 +140（国际大赛总决赛 BO5 胜场经验 +25%、夺冠额外 +1 碎片）；败场 CN +12 / 东京 +20 / 洛杉矶 +28 / 首尔 +38 / 全明星 +50。</p>
        <p>重复卡加速：每多持有 1 份同版 +{DUPLICATE_BOOST_STEP}（上限 +{DUPLICATE_BOOST_CAP}，已计 {t?.boost??0}，不扣卡）。分稀有度封顶：R ≤ 85 / SR ≤ 90 / SSR ≤ 95 / S ≤ 97 / 巅峰 98（基础 95–96 特殊卡至少保留 +1 成长空间）。</p>
        <div className="ut-actions"><button onClick={team}>调整首发</button><button className="ut-main" onClick={cup}>前往杯赛 →</button></div>
        <div className="ut-library">{list.map(p=><button key={p.id} aria-pressed={id===p.id} onClick={()=>{select(p.id);window.scrollTo(0,0)}}>
          <Player id={p.id} training={c.training} foil={!!c.legacy?.[p.id]?.foil}/><span>{c.squad.includes(p.id)?'首发 · ':''}Lv.{level(c.training?.[p.id]?.xp??0)}　{c.training?.[p.id]?.xp??0} / {MAX_XP}</span>
        </button>)}</div>
      </>}
    {inspectId && <AceCardModal c={c} id={inspectId} initialFlipped save={save} notify={notify} onClose={()=>setInspectId(undefined)}/>}
  </section>
}

function Summit({c,save,notify,team,cup,onInspect}:{team:()=>void,cup:()=>void,onInspect:(id:string)=>void}&Props){
  const owned=ownedPeaks(c)
  const fused=fusedPeaks(c)
  const defaultTarget=peaks.find(h=>!owned.includes(h.id))?.id ?? peaks[0]!.id
  const [id,select]=useState(defaultTarget)
  const [confirm,ask]=useState(false)
  const [reveal,show]=useState<string|undefined>()
  const modal=useRef<HTMLDialogElement>(null)
  useEffect(()=>{if(confirm&&modal.current)return showModalCompat(modal.current)},[confirm])
  useEffect(()=>{if(reveal)window.scrollTo(0,0)},[reveal])
  const p=pinnacle(id)!
  const alreadyOwned=hasPeak(c,id)
  const alreadyFused=fused.includes(id)
  const motherId=peakMotherId(id)!
  const motherOwned=!!c.owned[motherId]
  const motherMastered=isMastered(c,motherId)
  const tierIndex=Math.min(fused.length,peakFusionTiers.length-1)
  const tier=fusionTier(c)
  const goals=requirements(c,id)
  const ready=!alreadyOwned&&!alreadyFused&&fused.length<peaks.length&&goals.every(([,n,total])=>n>=total)
  const allOwned=owned.length>=peaks.length
  const latestReveal=reveal?pinnacle(reveal):undefined

  return <>
    {latestReveal && <div className="ut-coronation unveil">
      <small>至尊巅峰签约完成　·　已收藏 {owned.length} / 3</small>
      <Player id={latestReveal.id}/>
      <h2>{latestReveal.name} · {latestReveal.trait}</h2>
      <p>{latestReveal.style}　·　原母卡保留不扣卡；单人杯赛与传奇战役不限 98 巅峰与暗物质黑卡上阵数量（同名选手互斥）</p>
      <div className="ut-actions">
        <button className="ut-main" onClick={()=>{team();window.scrollTo(0,0)}}>前往编队 →</button>
        <button onClick={()=>show(undefined)}>继续查看巅峰融合</button>
      </div>
    </div>}

    <p>三张 98 至尊巅峰卡均可长期集齐（按实际融合次数递进，已收藏不可重复融合，直出不提高门槛。可在金包 0.15% / 精选包 0.50% 极低概率直出）　·　融合需持有对应母卡并练至 Lv.4 满级专精（保留母卡不扣卡）　·　单人杯赛与传奇战役不限 98 巅峰与暗物质黑卡上阵数量（同名选手互斥）；好友实时对决禁用 98 巅峰与暗物质黑卡以保竞技公平。</p>

    <div className="ut-peak-tiers">
      {peakFusionTiers.map((t,idx)=><div key={idx} className={'ut-peak-tier'+(idx<fused.length?' done':idx===fused.length&&!allOwned?' current':'')}>
        <b>第 {idx+1} 张融合门槛</b>
        <span>{t.played} 场 · {t.wins} 胜 · {t.laPlusWins} 洛+胜 · {t.masters} 满级 · {t.shards} 碎片</span>
      </div>)}
    </div>

    <div className="ut-summit">
      <div className="ut-trio">{peaks.map(hero=>{
        const isHeld=owned.includes(hero.id)
        const mId=hero.baseId
        const mOk=isMastered(c,mId)
        return <button key={hero.id} aria-pressed={hero.id===id} className={isHeld?'owned-peak':''} onClick={()=>select(hero.id)}>
          <Player id={hero.id} foil={!!c.legacy?.[hero.id]?.foil}/>
          <b>{hero.name} {isHeld?'✓ 已收藏':''}</b>
          <small>{hero.style}</small>
          <div className={'ut-mother-pill'+(mOk?' ready':c.owned[mId]?' progress':'')}>
            母卡 {mId}：{mOk?'Lv.4 满级专精 ✓':c.owned[mId]?'Lv.'+level(c.training?.[mId]?.xp??0)+'（需 Lv.4 专精）':'未持有'}
          </div>
          {stats.map((k,i)=><span key={k}>{labels[i]} <strong>{hero[k]}</strong></span>)}
        </button>
      })}</div>

      <div className="ut-goals" data-testid="ut-peak-goals">
        <h2>{allOwned?'三巅峰已全收集':alreadyOwned?p.name+' 已收藏':'第 '+(tierIndex+1)+' 张融合条件 · '+p.name}</h2>
        {!allOwned && !alreadyOwned && goals.map(([label,n,total])=>{
          const isMother=label.startsWith('母卡 ')
          return <div key={label} className={'ut-goal-item'+(isMother?' is-mother':'')}>
            <div className="ut-goal-row">
              <span className="ut-goal-label">{isMother?'母卡 '+motherId+' · Lv.4 满级':label}</span>
              <b className="ut-goal-val">{n}/{total} · {n>=total?'✓':'差 '+(total-n)}</b>
            </div>
            <progress value={Math.min(n,total)} max={total}/>
          </div>
        })}
        {!allOwned && !alreadyOwned && <p>
          母卡校验：需持有 <strong>{motherId}</strong> 且达 Lv.4 满级专精（当前：{motherMastered?'已达标 ✓':motherOwned?'已持有，继续杯赛升级并选专精':'尚未获得母卡'}）。融合保留母卡不扣卡，消耗 {tier.shards} 碎片。
        </p>}
        <p>碎片按杯赛分档：CN 胜 1/冠 +2 · 东京 胜 2/冠 +3 · 洛杉矶 胜 3/冠 +4 · 首尔 胜 3/冠 +5 · 全明星 胜 4/冠 +6（败场统一 +1）。</p>
        {ready&&c.cup?.status!=='active'?<button className="ut-main" onClick={()=>ask(true)}>融合 {p.name}（-{tier.shards} 碎片）→</button>:
          alreadyOwned?<button className="ut-main" onClick={()=>{team();window.scrollTo(0,0)}}>前往编队上阵 →</button>:
          <button className="ut-main" onClick={cup}>{c.cup?.status==='active'?'先完成本届杯赛':'前往杯赛冲刺 →'}</button>}
        {alreadyOwned && <div className="ut-redeem-box">
          <button type="button" onClick={()=>onInspect(p.id)}><RotateCw size={14} className="inline mr-1"/>翻转查看 {p.name} 王牌履历</button>
        </div>}
        {owned.length>0 && <div className="ut-redeem-box">
          <button disabled={(c.shards??0)<30} onClick={()=>{if(save(redeem(c)))notify('88+ 巅峰精选包已入仓')}}>30 碎片兑换 88+ 巅峰精选包</button>
        </div>}
      </div>
    </div>

    {confirm&&<dialog ref={modal} onCancel={()=>ask(false)} className="ut-modal ut-confirm" aria-label="巅峰融合确认">
      <h2>确认融合 {p.name}？</h2><Player id={p.id}/>
      <p>将消耗 {tier.shards} 冠军碎片（剩余 {(c.shards??0)-tier.shards}），保留母卡 {motherId} 不扣卡。当前为第 {tierIndex+1} 次巅峰融合，后续可继续冲击其余巅峰卡。</p>
      <div className="ut-actions"><button autoFocus onClick={()=>ask(false)}>返回比较</button>
        <button className="ut-main" onClick={()=>{
          ask(false)
          if(save(fuse(c,id))){show(id);if(!c.muted)play('peak')}
        }}>确认融合</button></div>
    </dialog>}
  </>
}

function DarkMatterForge({c,save,notify,team,onInspect}:{team:()=>void,onInspect:(id:string)=>void}&Props){
  const shards=c.darkShards??0
  return <div className="ut-dm-forge" data-testid="ut-dm-forge">
    <p>{darkMatters.length} 张原创暗物质黑卡（四大赛区各 3 张）可通过三种方式获取：① 卡包商店「暗物质黑卡限定包」0.25% 直出 / 「暗物质豪华包」0.65% 直出；② 通关 28 关传奇战役、高压掠夺选秀与每周任务攒齐 <strong>{DARK_SHARD_COST} 暗物质碎片</strong> 定向兑换（须先持有该选手任意基础版）；③ 转会市场系统动态货架极罕见刷新（0.25%，每日限手刷 5 次）以 180,000–240,000 VC 直购。单人杯赛与传奇战役不限暗物质黑卡与 98 巅峰上阵数量（同名选手互斥）；好友实时对决禁用。</p>
    <div className="ut-dm-forge-bar">
      <strong>当前暗物质碎片：{shards} / {DARK_SHARD_COST}</strong>
      <progress value={Math.min(shards,DARK_SHARD_COST)} max={DARK_SHARD_COST}/>
    </div>
    <div className="ut-dm-forge-grid">
      {darkMatters.map(dm=>{
        const owned=hasDarkMatter(c,dm.id)
        const hasBase=hasAnyBaseVersion(c,dm.name)
        const err=canCraftDarkMatter(c,dm.id)
        return <article key={dm.id} className={'ut-dm-forge-card'+(owned?' owned':'')} data-testid={'ut-dm-card-'+dm.id}>
          <button type="button" className="ut-dm-forge-card-preview" onClick={()=>onInspect(dm.id)}>
            <Player id={dm.id} foil={!!c.legacy?.[dm.id]?.foil}/>
          </button>
          <div className="ut-dm-forge-info">
            <h3>{dm.id} <em>{dm.ovr}</em></h3>
            <p>{dm.style}</p>
            <div className={'ut-mother-pill'+(hasBase?' ready':'')}>
              前置条件：持有 {dm.name} 任意基础版（{hasBase?'已满足 ✓':'未持有'}）
            </div>
            <div className="ut-dm-forge-actions">
              {owned ? <button type="button" className="ut-main" onClick={team}>已收藏 · 前往编队 →</button> :
                <button type="button" className="ut-main" data-testid={'ut-dm-craft-'+dm.id} disabled={!!err} title={err}
                  onClick={()=>{
                    const next=craftDarkMatter(c,dm.id)
                    if(next===c){notify(err||'无法兑换');return}
                    if(save(next)){notify('定向兑换成功！'+dm.id+' 已加入暗物质殿堂');if(!c.muted)play('peak')}
                  }}>
                  {err?err.replace(/^需先持有 /,'缺 '):DARK_SHARD_COST+' 碎片定向兑换'}
                </button>}
              <button type="button" className="ut-mini-btn" onClick={()=>onInspect(dm.id)}>详情与履历</button>
            </div>
          </div>
        </article>
      })}
    </div>
  </div>
}

function PrismaticSanctuaryForge({c,save,notify,team,onInspect}:{team:()=>void,onInspect:(id:string)=>void}&Props){
  const starlight=c.prismaticShards??0
  return <div className="ut-dm-forge ut-prism-forge" data-testid="ut-prism-forge">
    <p><strong>幻彩永恒 · PRISMATIC（OVR 100 · 四赛区四位置真神）</strong>为全服最高稀有度荣耀绑定藏品：不可交易、不进系统货架、不进选秀池、好友实时对决禁用。除「暗物质豪华包」0.08% 极罕彩蛋直出外，仅可于本神殿集齐四重硬核前置荣耀铸造。永恒星辉来源：第 7 章炼狱试炼 4 关 BO5 首通共 32 枚（重玩每胜 +2）、世界传奇全明星 BO5 夺冠 +4、每周终极传奇任务 +8、掠夺选秀 5 胜封王 +3。</p>
    <div className="ut-dm-forge-bar">
      <strong>当前永恒星辉：{starlight} / {PRISMATIC_STARLIGHT_COST}</strong>
      <progress value={Math.min(starlight,PRISMATIC_STARLIGHT_COST)} max={PRISMATIC_STARLIGHT_COST}/>
    </div>
    <div className="ut-dm-forge-grid">
      {prismatics.map(pr=>{
        const owned=hasPrismatic(c,pr.id)
        const reqs=prismaticRequirements(c,pr.id)
        const err=canCraftPrismatic(c,pr.id)
        return <article key={pr.id} className={'ut-dm-forge-card'+(owned?' owned':'')} data-testid={'ut-prism-card-'+pr.id}>
          <button type="button" className="ut-dm-forge-card-preview" onClick={()=>onInspect(pr.id)}>
            <Player id={pr.id} foil={!!c.legacy?.[pr.id]?.foil}/>
          </button>
          <div className="ut-dm-forge-info">
            <h3>{pr.id} <em>{pr.ovr}</em></h3>
            <p>{pr.style}</p>
            <div className="ut-prism-reqs">
              {reqs.map(([label,cur,goal])=><div key={label} className={'ut-prism-req'+(cur>=goal?' ok':'')}>
                <span>{label}</span>
                <b>{cur}/{goal} {cur>=goal?'✓':''}</b>
              </div>)}
            </div>
            <div className="ut-dm-forge-actions">
              {owned ? <button type="button" className="ut-main" onClick={team}>已铸造 · 前往编队 →</button> :
                <button type="button" className="ut-main" data-testid={'ut-prism-craft-'+pr.id} disabled={!!err} title={err}
                  onClick={()=>{
                    const next=craftPrismatic(c,pr.id)
                    if(next===c){notify(err||'尚未满足铸造条件');return}
                    if(save(next)){notify('✦ 幻彩永恒铸造成功！'+pr.id+' 已降临幻彩神殿');if(!c.muted)play('prism')}
                  }}>
                  {err?'条件未齐 · 暂不可铸造':PRISMATIC_STARLIGHT_COST+' 永恒星辉荣耀铸造'}
                </button>}
              <button type="button" className="ut-mini-btn" onClick={()=>onInspect(pr.id)}>真神详情</button>
            </div>
          </div>
        </article>
      })}
    </div>
  </div>
}

function MapMasteryPanel({c,save,notify}:Props){
  const mastery=clubMapMastery(c)
  const coins=c.coins??0
  return <div className="ut-maps-panel" data-testid="ut-maps-panel">
    <p>俱乐部 7 张现役排位图初始熟练度均为 <strong>{MAP_MASTERY_DEFAULT}</strong>（上限 <strong>{MAP_MASTERY_CAP}</strong>）。在单人杯赛或传奇战役完整打完每张地图后自动成长（赢 +{MAP_WIN_GAIN} / 输 +{MAP_LOSS_GAIN}），也可消耗 <strong>{MAP_TRAIN_COST} VC</strong> 进行战术复盘特训 +{MAP_TRAIN_GAIN}。单人杯赛与传奇战役 BP 选图及局内表现真实生效；好友实时对决严格锁定双方 7 图对称 80。</p>
    <div className="ut-maps-grid">
      {ACTIVE_MAP_POOL.map(mapId=>{
        const val=mastery[mapId]
        const tier=mapMasteryTier(val)
        const err=canTrainMap(c,mapId)
        const pct=Math.max(0,Math.min(100,((val-MAP_MASTERY_DEFAULT)/(MAP_MASTERY_CAP-MAP_MASTERY_DEFAULT))*100))
        return <article key={mapId} className={'ut-map-card tier-'+tier.cls} data-testid={'ut-map-card-'+mapId}>
          <div className="ut-map-card-head">
            <div>
              <strong>{mapDisplayName(mapId)}</strong>
              <small>{mapId.toUpperCase()}</small>
            </div>
            <span className={'ut-map-badge '+tier.cls}>{tier.label}</span>
          </div>
          <div className="ut-map-score">
            <b>{val.toFixed(val%1?1:0)}</b>
            <small>/ {MAP_MASTERY_CAP}</small>
          </div>
          <div className="ut-map-bar"><i style={{width:pct+'%'}}/></div>
          <button
            type="button"
            className="ut-main"
            data-testid={'ut-map-train-'+mapId}
            disabled={!!err}
            title={err || '消耗 600 VC 复盘特训 +2'}
            onClick={()=>{
              const next=trainMap(c,mapId)
              if(next===c){notify(err||'无法特训');return}
              if(save(next)){
                notify(mapDisplayName(mapId)+' 战术复盘特训完成：'+val+' → '+clubMapMastery(next)[mapId]+'（-'+MAP_TRAIN_COST+' VC）')
                if(!c.muted)play('lock')
              }
            }}
          >
            {val>=MAP_MASTERY_CAP ? '已达上限 92' : coins<MAP_TRAIN_COST ? 'VC 不足（需 600）' : `复盘特训 +${MAP_TRAIN_GAIN}（${MAP_TRAIN_COST} VC）`}
          </button>
        </article>
      })}
    </div>
  </div>
}
