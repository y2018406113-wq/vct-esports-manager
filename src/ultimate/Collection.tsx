import { DraftDesk } from './DraftDesk'
import { TrophyRoom,bonus } from './Honors'
import './modes.css'
import { activeCampaign, clearCampaignReport } from './campaignState'
import { claimable, claimMissions, currentMissions, missions } from './missions'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { ArrowLeft, Volume2, VolumeX, Trophy, Lock, Check, Plus, Layers, Sparkles, RotateCw, AlertTriangle, RefreshCw, Eye, Coins, ShoppingBag } from 'lucide-react'
import { FirstVisitFanNotice, FooterFanDisclaimer } from '../components/lobby/FanWorkDisclaimer'
import { packs, packKeys, pool, regions, type Pack } from './pool'
import { activeBonds, applySbcSwaps, requiredGames, bonds, canPick, challenges, checks, choices, commit, key,
  openPack, strongestSquad, place, placeIssue, precheckSbc, quests, read, solve, stageOf, submit, type Club, type Quest, type SbcBlockerReason, type SbcPrecheck } from './club'
import { PhotoMode, Foil, Opening, Player, tierOf } from './Collectibles'
import { AceCardModal, LegendaryExchangePanel } from './AceCard'
import { PackPoolModal } from './PackPoolModal'
import { MarketDesk, ProceedsBadge, useMarketProceeds } from './MarketDesk'
import { CampaignDesk } from './CampaignDesk'
import { RulesGuide } from './RulesGuide'
import { Academy } from './Academy'
import { restoreTrialSquad, THEME_BY_ID } from './challenges'
import { dexCount, isFullDex } from './legacy'
import { DARK_SHARD_COST, darkMatter, darkMatters, hasDarkMatter, hasPrismatic, isSupreme, ownedDarkMatters, ownedPeaks, ownedPrismatics, pinnacle, prismatic, PRISMATIC_STARLIGHT_COST, prismatics, type Training } from './development'
import { buyShopPack, canBuyShopPack, canSellPack, PACK_SELL_VALUE, sellPack, SHOP_PACKS, type ShopCategory } from './market'
import { play, silence, unlock } from './sound'
import './collection.css'

import { useWriter, mayWrite } from './writer'
import { ViewBoundary } from '../components/loadPanel'

const CupDesk=lazy(()=>import('./CupDesk'))
const DuelDesk=lazy(()=>import('./duel/DuelDesk'))
const SandboxPanel=import.meta.env.VITE_UT_SANDBOX==='1'?lazy(()=>import('./SandboxPanel')):null
type Props={c:Club,save:(next:Club)=>boolean,notify:(text:string)=>void}
const views=['卡包仓库','传奇战役','转会市场','传奇 SBC','梦之队编队','俱乐部图鉴','成长中心']
const amount=(c:Club)=>packKeys.reduce((n,p)=>n+(c.stock[p]||0),0)
const blockerLabels:Record<SbcBlockerReason,string>={
  cup:'杯赛锁定',
  trial:'试阵备份',
  locked:'手动锁卡',
  squad:'现役首发',
  last:'末张收藏',
}
function MissionBoard({c,save,notify}:Props){
  const m=currentMissions(c), ready=claimable(m)
  function claim(id?:typeof missions[number]['id']){
    if(save(claimMissions(c,id)))notify('传奇任务奖励已入账')
  }
  return <details className="ut-missions">
    <summary>传奇任务 {ready.length>0 && <b className="ut-dot">{ready.length}</b>}<span>每日 0 点 · 每周一刷新</span></summary>
    <div>{['今日','本周'].map((title,i)=><section key={title}>
      <strong>{title}</strong>
      {missions.slice(i*3,i*3+3).map(({id,label,target,reward})=><div key={id}>
        <span>{label}　{m.progress[id]}/{target}<small>{reward}</small></span>
        <button className="ut-mini-btn" disabled={m.claimed.includes(id)||m.progress[id]<target} onClick={()=>claim(id)}>
          {m.claimed.includes(id)?'已领取':m.progress[id]>=target?'领取':'进行中'}
        </button>
      </div>)}
    </section>)}</div>
    <button className="ut-main" disabled={!ready.length} onClick={()=>claim()}>一键全部领取</button>
  </details>
}

function Warehouse({c,save,notify,select,cup,grow,campaign,draft,market}:Props & {cup:()=>void,grow:()=>void,campaign:()=>void,draft:()=>void,market:()=>void,select:(pack:Pack)=>void}){
  const [previewPack,setPreviewPack]=useState<Pack|undefined>()
  const [inspectId,setInspectId]=useState<string|undefined>()
  const [shopCat,setShopCat]=useState<'all'|ShopCategory>('all')
  const regular=packKeys.filter(k=>packs[k].cup)
  const keys=[...packKeys.filter(k=>!packs[k].cup && c.stock[k]),...regular.filter(k=>k!=='la' || c.stock.la)]
  const coins=c.coins??0
  const dmOwned=ownedDarkMatters(c)
  const prismOwned=ownedPrismatics(c)
  const filteredOffers=shopCat==='all'?SHOP_PACKS:SHOP_PACKS.filter(o=>o.category===shopCat)
  function handleShopBuy(pack:Pack,price:number){
    const err=canBuyShopPack(c,pack)
    if(err){notify(err);return}
    if(save(buyShopPack(c,pack))){
      notify('购买成功！'+packs[pack].name+' ×1 已入仓（-'+price+' VC）')
      if(!c.muted)play('lock')
    }
  }
  function handlePackSell(pack:Pack){
    const err=canSellPack(c,pack,1)
    if(err){notify(err);return}
    const gain=PACK_SELL_VALUE[pack]
    if(save(sellPack(c,pack,1))){
      notify('已出售未拆 '+packs[pack].name+' ×1 · +'+gain.toLocaleString()+' VC')
      if(!c.muted)play('lock')
    }
  }
  return <>
    <div className="ut-heading">
      <div><small>COLLECTION　/　01</small><h1>卡包仓库 <em>{amount(c)}</em></h1></div>
      <div className="ut-heading-btns">
        <button type="button" className="ut-mini-btn ut-nav-shortcut" onClick={campaign}>28 关传奇战役</button>
        <button className="ut-mini-btn" onClick={draft}>VCT 掠夺选秀</button>
        <button type="button" className="ut-mini-btn ut-nav-shortcut" onClick={market}>转会市场</button>
        <button className="ut-main" onClick={cup}><Trophy size={18}/>{c.cup?.status==='active'?'继续征程':c.titles?'传奇杯赛':'CN 挑战杯'}　→</button>
      </div>
    </div>
    <MissionBoard c={c} save={save} notify={notify}/>
    <div className="ut-wallet-strip" data-testid="ut-wallet-strip">
      <span><Coins size={15}/> 电竞币 <b>{coins.toLocaleString()} VC</b></span>
      <span><Sparkles size={15}/> 暗物质碎片 <b>{c.darkShards??0} / {DARK_SHARD_COST}</b></span>
      <span><Sparkles size={15}/> 永恒星辉 <b>{c.prismaticShards??0} / {PRISMATIC_STARLIGHT_COST}</b></span>
      <span>幻彩永恒 <b>{prismOwned.length} / {prismatics.length}</b></span>
      <span>暗物质黑卡 <b>{dmOwned.length} / {darkMatters.length}</b></span>
      <span>98 巅峰 <b>{ownedPeaks(c).length} / 3</b></span>
    </div>
    <button className="ut-goal-link" onClick={grow}><Sparkles size={18}/>{prismOwned.length||ownedPeaks(c).length||dmOwned.length?'至尊收藏：幻彩 '+prismOwned.length+'/'+prismatics.length+' · 暗物质 '+dmOwned.length+'/'+darkMatters.length+' · 巅峰 '+ownedPeaks(c).length+'/3':(c.played??0)?'幻彩神殿、暗物质殿堂与巅峰融合　·　已完赛 '+c.played+' 场':'开包组队，冲刺 28 关炼狱战役、12 暗物质与 4 大幻彩永恒真神'}　·　成长中心 →</button>
    <section className={'ut-shelf'+(keys.length>5?' extended':'')}>
      {keys.map(k=><div key={k} className={'ut-product tier'+tierOf(k)+(c.stock[k]?'':' empty')}>
        <button type="button" className="ut-product-open" onClick={()=>c.stock[k]?select(k):cup()}>
          <Foil pack={k}/>
          <strong>{packs[k].name}</strong>
          <span>{c.gifts?.[k]&&c.gifts[k]===c.stock[k]?'首赠 ×'+c.gifts[k]+' · 77–82 保底 SR':packs[k].info+' · S '+ +(packs[k].s*100).toFixed(1)+'%'+(packs[k].prism?' · 幻彩 '+(packs[k].prism*100).toFixed(2)+'%':'')+(packs[k].dark?' · 黑卡 '+(packs[k].dark*100).toFixed(2)+'%':'')+(packs[k].peak?' · 巅峰 '+(packs[k].peak*100).toFixed(2)+'%':'')}</span>
          <b>{c.stock[k]?'× '+c.stock[k]:'暂无库存'}</b>
        </button>
        <div className="ut-pack-btn-row">
          <button type="button" className="ut-pack-preview-btn" data-testid={'ut-pack-preview-'+k} onClick={()=>setPreviewPack(k)}>
            <Eye size={13}/> 查看卡池
          </button>
          {!!c.stock[k] && <button type="button" className="ut-pack-sell-btn" data-testid={'ut-pack-sell-'+k} onClick={()=>handlePackSell(k)}>
            卖包 +{PACK_SELL_VALUE[k]} VC
          </button>}
        </div>
      </div>)}
    </section>

    <section className="ut-shop-panel" data-testid="ut-pack-shop">
      <div className="ut-shop-head">
        <div>
          <small>PACK SHOP · 14 档特色卡包电竞币直购（零充值 · 卖包严防套利）</small>
          <h2><ShoppingBag size={18}/> 卡包商店</h2>
        </div>
        <span className="ut-market-pill"><Coins size={14}/> 当前余额 {coins.toLocaleString()} VC</span>
      </div>
      <div className="ut-shop-tabs" role="tablist" aria-label="卡包商店分类">
        {([
          ['all','全部卡包 ('+SHOP_PACKS.length+')'],
          ['core','常规与礼盒'],
          ['region','四大赛区限定'],
          ['role','位置战术主题'],
          ['dark','暗物质至尊'],
        ] as const).map(([cat,label])=><button key={cat} type="button" aria-pressed={shopCat===cat} data-testid={'ut-shop-cat-'+cat} onClick={()=>setShopCat(cat)}>{label}</button>)}
      </div>
      <div className="ut-shop-grid">
        {filteredOffers.map(offer=>{
          const affordable=coins>=offer.price
          return <article key={offer.pack} className={'ut-shop-card tier'+tierOf(offer.pack)+(offer.highlight?' highlight':'')} data-testid={'ut-shop-card-'+offer.pack}>
            <div className="ut-shop-card-top">
              <Foil pack={offer.pack}/>
              <div>
                <strong>{packs[offer.pack].name}</strong>
                <small>{offer.tag}</small>
                <div className="ut-shop-price">{offer.price.toLocaleString()} VC</div>
              </div>
            </div>
            <div className="ut-shop-card-foot">
              <button type="button" className="ut-mini-btn" data-testid={'ut-shop-preview-'+offer.pack} onClick={()=>setPreviewPack(offer.pack)}>
                <Eye size={12}/> 查看卡池
              </button>
              <button type="button" className="ut-main" data-testid={'ut-shop-buy-'+offer.pack} disabled={!affordable}
                onClick={()=>handleShopBuy(offer.pack,offer.price)}>
                {affordable?'购买 ×1':'VC 不足'}
              </button>
            </div>
          </article>
        })}
      </div>
    </section>

    <div className="ut-note"><Layers size={18}/> 每包 3 张（五连精选礼盒一次 15 卡）　·　整包概率公示　·　暗物质豪华包 0.08% 幻彩彩卡 / 0.65% 黑卡 · 限定包 0.25% 黑卡</div>
    <p>青训、联赛与国际赛金包限基础 94 分及以下（不含首尔 Smoggy、伊斯坦布尔 aspas）；暗物质限定包（8,800 VC）含 0.25% 暗物质黑卡 + 0.50% 巅峰直出，暗物质豪华包（18,800 VC）含 0.08% 幻彩永恒彩卡 + 0.65% 暗物质黑卡 + 0.80% 巅峰直出，五连精选礼盒（10,500 VC）每包含 0.05% 暗物质黑卡；重复幻彩自动折算 +35 永恒星辉 + 5,000 VC，重复暗物质折算 +200 暗物质碎片 + 2,500 VC，重复巅峰折算 +120 冠军碎片 + 1 个 88+ 巅峰精选包；所有未拆卡包均可一键回收换 VC（回收价约买价 57%–59%，严防套利）。</p>
    {previewPack && <PackPoolModal pack={previewPack} c={c} onInspect={id=>setInspectId(id)} onClose={()=>setPreviewPack(undefined)}/>}
    {inspectId && <AceCardModal c={c} id={inspectId} save={save} notify={notify} onClose={()=>setInspectId(undefined)}/>}
  </>
}
function Slots({ids,size,remove,drop,focus,training,legacy}:{training?:Training,legacy?:Club['legacy'],ids:string[],size:number,remove:(i:number)=>void,drop?:(i:number,id:string)=>void,focus?:number}){
  return <div className="ut-slots">{Array.from({length:size},(_,i)=>{
    const id=ids[i]
    return <button key={i} className={focus===i?'focused':''} onClick={()=>remove(i)}
      onDragOver={e=>{if(drop)e.preventDefault()}} onDrop={e=>{e.preventDefault();drop?.(i,e.dataTransfer.getData('text/plain'))}}>
      {id?<Player id={id} training={training} foil={!!legacy?.[id]?.foil}/>:<span className="ut-blank"><Plus size={22}/><small>0{i+1}</small></span>}
    </button>
  })}</div>
}
function SBC({c,save,notify}:Props){
  const [q,setQ]=useState<Quest>('clutch')
  const [ids,setIds]=useState<string[]>([])
  const [choice,setChoice]=useState('')
  const [flash,setFlash]=useState('')
  const [precheck,setPrecheck]=useState<SbcPrecheck|null>(null)
  useEffect(()=>{
    if(!flash)return
    const timer=window.setTimeout(()=>setFlash(''),1150)
    return ()=>window.clearTimeout(timer)
  },[flash])
  const step=c.progress[q],item=challenges[q],s=stageOf(c,q)
  const rules=s?checks(c,s,ids):[]
  const choose=q==='clutch' && step===1
  const games=requiredGames(c,q),ready=(c.played??0)>=games
  const click=()=>{if(!c.muted)play('lock')}
  function send(){
    const n=submit(c,q,step,ids,choice)
    if(save(n)){
      setIds([])
      setPrecheck(null)
      setFlash(q==='cycle' || !stageOf(n,q)?choice?choice+' 已收藏':item.reward+' 已入仓':'阶段完成 · '+s!.title)
      if(!c.muted)play('fusion')
    }
  }
  function handleSmartFill(){
    if(!s)return
    const check=precheckSbc(c,s)
    if(check.status==='ready'){
      setPrecheck(null)
      setIds(check.ids)
      click()
      return
    }
    setPrecheck(check)
  }
  function handleResolveSwaps(){
    if(!s || !precheck || precheck.status!=='resolvable')return
    const swapped=applySbcSwaps(c,precheck.swaps)
    if(swapped===c){
      notify('首发状态已变更，请重新点击智能填入')
      setPrecheck(null)
      return
    }
    const solved=solve(swapped,s)
    if(save(swapped)){
      setPrecheck(null)
      if(solved.length===s.size)setIds(solved)
      click()
      notify('已用替补替换首发并解锁目标副本：'+precheck.swaps.map(sw=>sw.outId+' → '+sw.inId).join('、'))
    }
  }
  return <div className="ut-sbc">
    <aside><small>SQUAD BUILDING　/　02</small><h1>传奇 SBC</h1>
      {quests.map(k=><button key={k} aria-pressed={q===k} onClick={()=>{setQ(k);setIds([]);setChoice('');setPrecheck(null)}}>
        <strong>{challenges[k].title}</strong><span>{challenges[k].reward}</span>
        <b>{k==='cycle'?c.progress.cycle+' 次':c.progress[k]+'/'+challenges[k].stages.length}</b>
      </button>)}
    </aside>
    <div className="ut-forge">
      <small>{item.reward}</small>
      <div className="ut-steps">{item.stages.map((a,i)=><div key={a.title} className={a===s?'current':i<step?'done':''}>
        {a!==s && i<step?'✓':'0'+(i+1)}　{a.title}</div>)}</div>
      {s ? <>
        <p>杯赛完赛 {c.played??0} / {games} 场　·　仅消耗多余副本，末张、锁卡、首发、试阵备份与报名卡受保护。按基础分计算。</p>
        <Slots size={s.size} ids={ids} remove={i=>{if(ids[i]){setIds(ids.filter((_,n)=>n!==i));click()}else document.getElementById('ut-pool')?.scrollIntoView({block:'nearest'})}}/>
        <div className="ut-rules">{rules.map(([label,ok])=><span key={label} className={ok?'done':''}>{ok?<Check size={16}/>:<i/>}{label}</span>)}</div>
        {choose && <div className="ut-choices">选择奖励{choices.map(id=><button key={id} aria-pressed={choice===id} onClick={()=>setChoice(id)}>{id}</button>)}</div>}
        <div className="ut-actions"><button data-testid="ut-sbc-smartfill" onClick={handleSmartFill}><Sparkles size={16}/>智能填入</button>
          <button disabled={!ready || !rules.every(r=>r[1]) || (choose && !choice)} className="ut-main" onClick={send}>提交融合</button>
        </div>
        {precheck && precheck.status!=='ready' && <section className={'ut-sbc-precheck ' + precheck.status} data-testid="ut-sbc-precheck">
          <div className="ut-sbc-precheck-head">
            <strong><AlertTriangle size={16}/> {precheck.status==='resolvable'?'SBC 冲突预检 · 检测到首发保护拦截（可一键替补解套）':'SBC 冲突预检 · 当前无直接可用组合'}</strong>
            <button type="button" className="ut-mini-btn" onClick={()=>setPrecheck(null)}>收起</button>
          </div>
          {precheck.status==='resolvable' && <div className="ut-sbc-resolve-box">
            <p>以下持有多余副本的卡牌因处于现役首发而被保护拦截，替换合规替补后即可解锁并直接完成智能填入（绝不触碰末张收藏、锁卡与试阵备份）：</p>
            <ul className="ut-sbc-swap-list">
              {precheck.swaps.map(sw=><li key={sw.slot+'-'+sw.outId}>
                首发 {sw.slot+1} 号位：<strong>{sw.outId}</strong>（×{c.owned[sw.outId]}，解锁多余副本） → 替补上阵 <b>{sw.inId}</b>
              </li>)}
            </ul>
            <button type="button" className="ut-main" data-testid="ut-sbc-resolve-btn" onClick={handleResolveSwaps}>
              <RefreshCw size={15}/> 用替补替换首发并解锁该卡
            </button>
          </div>}
          {precheck.note && <p className="ut-sbc-note">{precheck.note}</p>}
          {precheck.blockers.length>0 && <div className="ut-sbc-blockers">
            <small>受保护拦截明细（展示前 8 项 · 末张收藏 / 锁卡 / 试阵备份 / 杯赛阵容始终严格保护）：</small>
            <div className="ut-sbc-blocker-chips">
              {precheck.blockers.slice(0,8).map(b=><span key={b.id}>
                <b>{b.id}</b> ×{b.owned} · {b.reasons.map(r=>blockerLabels[r]).join(' / ')}
              </span>)}
            </div>
          </div>}
        </section>}
        <Library c={c} save={save} notify={notify} picked={ids} mode="sbc" onPick={id=>{
          if(!canPick(c,s,ids,id)){notify('该卡已用尽、受保护或不符合条件');return}
          setIds([...ids,id]);setPrecheck(null);click()
        }}/>
      </>:<h2 className="done">✓ 挑战已完成</h2>}
    </div>
    {flash && <div className="ut-flash"><strong>{flash}</strong></div>}
  </div>
}
function Library({c,save,notify,mode,onPick,picked=[]}:{c:Club,save?:Props['save'],notify?:Props['notify'],mode:'sbc'|'team'|'book',onPick:(id:string)=>void,picked?:string[]}){
  const [region,setRegion]=useState('全部')
  const book=mode==='book'
  const [detail,setDetail]=useState<string|undefined>()
  const list=pool.filter(p=>(book || c.owned[p.id]) && (region==='全部' || p.region===region))
  const peaksHeld=ownedPeaks(c)
  const darksHeld=ownedDarkMatters(c)
  const prismsHeld=ownedPrismatics(c)
  if(mode==='team' || mode==='book'){
    for(const prid of prismsHeld){
      const pr=prismatic(prid)
      if(pr&&(region==='全部'||region===pr.region))list.push(pr)
    }
    for(const did of darksHeld){
      const d=darkMatter(did)
      if(d&&(region==='全部'||region===d.region))list.push(d)
    }
    for(const pid of peaksHeld){
      const p=pinnacle(pid)
      if(p&&(region==='全部'||region===p.region))list.push(p)
    }
  }
  const left=(id:string)=>(prismsHeld.includes(id)||peaksHeld.includes(id)||darksHeld.includes(id)?1:c.owned[id]||0)-picked.filter(x=>x===id).length
  list.sort((a,b)=>mode==='sbc'? Number(left(b.id)>1)-Number(left(a.id)>1)||a.ovr-b.ovr:b.ovr-a.ovr)
  return <div id="ut-pool">
    <div className="ut-filters">{['全部',...regions].map(r=><button key={r} aria-pressed={r===region} onClick={()=>setRegion(r)}>{r}</button>)}</div>
    {list.length===0 && <p className="ut-note">暂无藏卡，拆包后再来</p>}
    <div className="ut-library">{list.map(p=>{
      const id=p.id,locked=c.locked.includes(id),first=c.squad.includes(id),trial=!!c.trialBackup?.squad.includes(id),frozen=c.cup?.status==='active'&&c.cup.lineup.includes(id),num=left(id)
      const known=prismsHeld.includes(id)||peaksHeld.includes(id)||darksHeld.includes(id)||c.owned[id]!==undefined
      const foiled=!!c.legacy?.[id]?.foil
      const stampsCount=c.legacy?.[id]?.stamps?.length??0
      return <button key={id} disabled={!book && (!num || (mode==='sbc' && (locked||first||trial||frozen||num<=1)))}
        className={known?'':'unknown'} draggable={mode==='team'} onDragStart={e=>e.dataTransfer.setData('text/plain',id)}
        onClick={()=>book?setDetail(id):onPick(id)}>
        <Player id={id} lazy training={mode==='team'||c.training?.[id]?.evo?c.training:undefined} foil={foiled}/>
        <span>{p.team} · {prismatic(id)?'PRISM':darkMatter(id)?'DM':p.grade}　{known?'×'+num:'未获'}</span>
        {book && <small>{prismatic(id)?'幻彩永恒':darkMatter(id)?'暗物质黑卡':pinnacle(id)?'至尊巅峰':p.event || p.region}{stampsCount?' · 刻印 '+stampsCount:''}</small>}
        <b>{locked && <Lock size={13}/>}{frozen?'杯赛':trial?'试阵备份':first?'首发':num>1?'重复':''}</b>
      </button>
    })}</div>
    {detail && <AceCardModal c={c} id={detail} save={save} notify={notify} onToggleLock={onPick} onClose={()=>setDetail(undefined)}/>}
  </div>
}
function Team({c,save,notify}:Props){
  const [slot,setSlot]=useState(c.squad.indexOf(''))
  const [banner,setBanner]=useState('')
  const [inspectId,setInspectId]=useState<string|undefined>()
  useEffect(()=>{
    if(!banner)return
    const timer=window.setTimeout(()=>setBanner(''),2100)
    return ()=>window.clearTimeout(timer)
  },[banner])
  const active=activeBonds(c.squad,c.training)
  function put(i:number,id:string){
    if(i<0){notify('先点首发卡腾出一个位置');return}
    const reason=placeIssue(c,i,id)
    if(reason){notify(reason);return}
    const n=place(c,i,id)
    if(n===c){notify('无法放置该卡牌');return}
    if(!save(n))return
    const first=n.earned.filter(b=>!c.earned.includes(b))
    if(first.length)setBanner(first.join(' · '))
    if(!c.muted)play(first.length?'bond':'lock')
    setSlot(id?n.squad.indexOf(''):i)
  }
  const activeSupremes=c.squad.filter(id=>isSupreme(id))
  const filledStarters=c.squad.filter(Boolean)
  return <div className="ut-team">
    <small>DREAM TEAM　/　03</small><h1>梦之队编队</h1>
    {c.trialBackup && <div className="ut-trial-strip">
      <span>主题试阵中（{THEME_BY_ID[c.trialBackup.challengeId]?.name}）· 原首发已安全备份</span>
      {c.cup?.status!=='active' && <button type="button" className="ut-mini-btn" onClick={()=>{
        if(save(restoreTrialSquad(c)))notify('已取消试阵并还原原 5 人首发')
      }}>取消试阵并还原原阵</button>}
    </div>}
    <button className="ut-main" disabled={!!c.trialBackup||c.cup?.status==='active'||!!activeCampaign(c)} onClick={()=>{
      const next=strongestSquad(c)
      if(next===c){notify('请先收集 5 名不同选手');return}
      if(save(next)){setSlot(-1);notify('已按培养后总评排出最强首发')}
    }}>一键最强编队</button>
    <p>点选或拖入卡牌　·　点击首发移出　·　单人杯赛与传奇战役不限幻彩永恒、暗物质黑卡与 98 巅峰上阵数量（同名选手互斥）；好友实时对决禁用幻彩永恒、暗物质黑卡与 98 巅峰{activeSupremes.length?'（当前已上阵至尊王牌 '+activeSupremes.length+' 张）':''}</p>
    <Slots size={5} training={c.training} legacy={c.legacy} ids={c.squad} focus={slot} remove={i=>c.squad[i]?put(i,''):setSlot(i)} drop={put}/>
    {filledStarters.length>0 && <div className="ut-team-ace-bar" data-testid="ut-team-ace-bar">
      <span>王牌翻面履历：</span>
      {filledStarters.map(id=><button key={id} type="button" className="ut-mini-btn" onClick={()=>setInspectId(id)}>
        <RotateCw size={12}/> {id}
      </button>)}
    </div>}
    <p>化学反应 {active.length} / {bonds.length} · ★ 曾激活 · 亮灯为当前生效 · 单人同项取高，每人合计至多 +3</p><div className="ut-bonds">{bonds.map(b=><div className={active.includes(b.name)?'done':''} key={b.name}>
      <strong>{c.earned.includes(b.name)?'★ ':'◇ '}{b.name}</strong><small>{b.details} · {bonus(b.name)}</small></div>)}</div>
    <Library c={c} save={save} notify={notify} mode="team" onPick={id=>put(slot,id)}/>
    {inspectId && <AceCardModal c={c} id={inspectId} initialFlipped save={save} notify={notify} onClose={()=>setInspectId(undefined)}/>}
    {banner && <div className="ut-flash"><strong>羁绊激活　//　{banner}</strong></div>}
  </div>
}
const photoKey='vct_ut_beta_photos'
export function photosEnabled(){
  if(!import.meta.env.UT_PHOTOS)return false
  try{return localStorage.getItem(photoKey)!=='off'}catch{return true}
}
export default function Collection(){
  const [duel,setDuel]=useState(()=>new URLSearchParams(location.search).has('room'))
  if(duel)return <ViewBoundary exit={()=>{location.href='?legends'}}><PhotoMode.Provider value={photosEnabled()}><DuelDesk exit={()=>{history.replaceState(null,'','?legends');setDuel(false)}}/></PhotoMode.Provider></ViewBoundary>
  return <WritableCollection duel={()=>setDuel(true)}/>
}
function WritableCollection({duel}:{duel:()=>void}){
  const status=useWriter()
  if(status!=='ready')return <div className="ut"><div className="ut-body" role="status">
    {status==='waiting'?'正在等候写入权，请先关闭其他典藏标签页。':'无法安全保存，请检查浏览器本地存储后重试。'}
    <a href="./">　返回大厅</a>
  </div></div>
  try{localStorage.getItem(key)}catch{
    return <div className="ut" role="status">浏览器禁止读取本地存档。请允许此站点使用本地存储后重试。
      <button type="button" onClick={()=>location.reload()}>重新加载</button>　<a href="./">返回大厅</a>
    </div>
  }
  return <ViewBoundary exit={()=>location.reload()}><ClubHome duel={duel}/></ViewBoundary>
}
function ClubHome({duel}:{duel:()=>void}){
  const [draft,setDraft]=useState(false)
  const [room,setRoom]=useState(false)
  const [guide,setGuide]=useState(false)
  const [photos,setPhotos]=useState(photosEnabled)
  const [c,setClub]=useState(()=>read(localStorage))
  const [desk,setDesk]=useState(false)
  const [view,setView]=useState(0)
  const [stage,setStage]=useState<Pack|undefined>(c.result?.pack)
  const [stageAutoPlay,setStageAutoPlay]=useState(false)
  const [message,setMessage]=useState('')
  const [dmInspect,setDmInspect]=useState<string|undefined>()
  const timeout=useRef<number|undefined>(undefined)
  const latest=useRef(c)
  const [pending,setPending]=useMarketProceeds(view===2)
  const [,setDate]=useState(()=>new Date().toDateString())
  useEffect(()=>{
    const tick=()=>setDate(new Date().toDateString())
    const timer=window.setInterval(tick,15000)
    window.addEventListener('focus',tick)
    return ()=>{window.clearInterval(timer);window.removeEventListener('focus',tick)}
  },[])
  const rewards=claimable(currentMissions(c)).length
  function notify(text:string){
    window.clearTimeout(timeout.current)
    setMessage(text)
    timeout.current=window.setTimeout(()=>setMessage(''),2200)
  }
  const save=(n:Club)=>c===latest.current && n!==c && update(()=>n)
  function update(change:(current:Club)=>Club){
    const n=change(latest.current)
    if(n===latest.current)return true
    try{
      if(!mayWrite())throw Error('写入权已过期')
      latest.current=commit(localStorage,latest.current,n)
      setClub(latest.current)
      return true
    }catch{notify('保存失败，请检查本地存储后刷新');return false}
  }
  useEffect(()=>{
    try{
      if(!localStorage.getItem(key))localStorage.setItem(key,JSON.stringify(latest.current))
    }catch{notify('本地存储不可用，暂时无法保存')}
    function changed(e:StorageEvent){if(e.key===key)location.reload()}
    window.addEventListener('storage',changed)
    return ()=>{window.removeEventListener('storage',changed);silence();window.clearTimeout(timeout.current)}
  },[])
  if(desk && !stage)return <PhotoMode.Provider value={photos}><ViewBoundary exit={()=>setDesk(false)}>
    <CupDesk open={pack=>{setDesk(false);setStage(pack);window.scrollTo(0,0)}} club={c} update={update} exit={()=>setDesk(false)} team={()=>{setDesk(false);setView(4)}}/>
  </ViewBoundary></PhotoMode.Provider>
  const props={c,save,notify}
  return <PhotoMode.Provider value={photos}>
    <FirstVisitFanNotice/>
    <main className="ut" onPointerDownCapture={()=>{if(!c.muted)unlock()}} onKeyDownCapture={()=>{if(!c.muted)unlock()}}>
      {stage?<Opening key={stage+(c.revision-(c.result?1:0))+(stageAutoPlay?'-demo':'')} autoPlay={stageAutoPlay} pack={stage} club={c} tear={()=>{setStageAutoPlay(false);if(!save(openPack(c,stage)))setStage(undefined)}} finish={next=>{
        setStageAutoPlay(false)
        if(!c.result || save({...c,result:undefined})){setStage(next);window.scrollTo(0,0)}
      }}/>:<>
        {guide && <RulesGuide close={()=>setGuide(false)}/>}
        <header>
          <a href="./" aria-label="返回生涯大厅"><ArrowLeft size={19}/></a>
          <strong><i>VCT</i>　传奇典藏 <small>V7.1 · 幻彩硬核</small></strong>
          <button className="ut-guide-trigger" aria-haspopup="dialog" onClick={()=>setGuide(true)}>玩法规则</button>
          <button className="ut-main" onClick={duel}>好友实时对决</button>
          <nav>{views.map((v,i)=><button key={v} aria-pressed={view===i} onClick={()=>{if(i!==view&&!update(clearCampaignReport))return;silence();setMessage('');setView(i);window.scrollTo(0,0)}}>{v}{i===2&&<ProceedsBadge c={c} live={pending}/>}{i===0&&rewards>0&&<b className="ut-dot" data-testid="ut-rewards">{rewards}</b>}</button>)}</nav>
          <button aria-label={c.muted?'打开音效':'静音'} onClick={()=>{
            if(c.muted){unlock();play('lock')}else silence()
            save({...c,muted:!c.muted})
          }}>{c.muted?<VolumeX/>:<Volume2/>}</button>
        </header>
        {SandboxPanel && !stage && <Suspense fallback={null}><SandboxPanel c={c} save={save} notify={notify} onOpenWalkout={(pack:Pack)=>{setStageAutoPlay(true);setStage(pack);window.scrollTo(0,0)}}/></Suspense>}
        <div className="ut-body">
          {import.meta.env.UT_PHOTOS && <button className="ut-photo-toggle" aria-pressed={photos} onClick={()=>{
            setPhotos(!photos)
            try{localStorage.setItem(photoKey,photos?'off':'on')}catch{notify('本次切换仅在当前页面生效')}
          }}>实拍卡面 · {photos?'开':'关'}</button>}
          {view===0 && <Warehouse {...props} grow={()=>setView(6)} campaign={()=>{setDraft(false);setView(1)}} draft={()=>{setDraft(true);setView(1)}} market={()=>setView(2)} cup={()=>{setDesk(true);window.scrollTo(0,0)}} select={setStage}/>}
           {view===1&&<div className="ut-switch"><button aria-pressed={!draft} onClick={()=>setDraft(false)}>28 关传奇战役</button><button aria-pressed={draft} onClick={()=>setDraft(true)}>VCT 掠夺选秀</button></div>}
          {view===1&&draft&&<DraftDesk c={c} update={update}/>}
          {view===1 && !draft && <CampaignDesk c={c} update={update} team={()=>setView(4)} open={pack=>{setStage(pack);window.scrollTo(0,0)}} notify={notify}/>}
          {view===2 && <MarketDesk {...props} onPending={setPending}/>}
          {view===3 && <SBC {...props}/>}
          {view===4 && <Team {...props}/>}
          {view===6 && <Academy {...props} team={()=>{setView(4);window.scrollTo(0,0)}} cup={()=>{setDesk(true);window.scrollTo(0,0)}}/>}
           {view===5&&<div className="ut-switch"><button aria-pressed={!room} onClick={()=>setRoom(false)}>卡牌图鉴</button><button aria-pressed={room} onClick={()=>setRoom(true)}>荣誉陈列室</button></div>}
          {view===5&&room&&<TrophyRoom c={c}/>}
          {view===5 && !room && <><small>ARCHIVE　/　04</small><h1>俱乐部图鉴 <em>{dexCount(c)} / {pool.length}</em></h1>
            <p>点击卡牌查看能力并翻转查看「我的王牌」生涯履历与荣誉刻印　·　{isFullDex(c)?'✦ 满图鉴纪念烫印已解锁（纯视觉荣誉）':'点亮全部 '+pool.length+'/'+pool.length+' 基础图鉴后解锁全息鎏金纪念烫印'}</p>
            <section className="ut-prism-sanctuary" data-testid="ut-prism-sanctuary">
              <div className="ut-dm-sanctuary-head">
                <div>
                  <small>PRISMATIC ETERNAL · 最高稀有度 100 OVR 四赛区真神（荣耀绑定 · 不可交易）</small>
                  <h2>幻彩永恒神殿 <em>{ownedPrismatics(c).length} / {prismatics.length}</em></h2>
                </div>
                <button type="button" className="ut-mini-btn" onClick={()=>setView(6)}>
                  <Sparkles size={13}/> 幻彩荣耀铸造（星辉 {c.prismaticShards??0}/{PRISMATIC_STARLIGHT_COST}）→
                </button>
              </div>
              <div className="ut-prism-grid">
                {prismatics.map(pr=>{
                  const got=hasPrismatic(c,pr.id)
                  return <button key={pr.id} type="button" className={'ut-dm-tile'+(got?' owned':' unknown')} onClick={()=>setDmInspect(pr.id)}>
                    <Player id={pr.id} foil={!!c.legacy?.[pr.id]?.foil}/>
                    <span>{pr.name} · {pr.ovr} · {pr.region}</span>
                    <small>{got?'✦ 已铸造':'未降临'}</small>
                  </button>
                })}
              </div>
            </section>
            <section className="ut-dm-sanctuary" data-testid="ut-dm-sanctuary">
              <div className="ut-dm-sanctuary-head">
                <div>
                  <small>DARK MATTER HALL · 四赛区全覆盖独立殿堂（不计入 96 基础分母）</small>
                  <h2>暗物质黑卡殿堂 <em>{ownedDarkMatters(c).length} / {darkMatters.length}</em></h2>
                </div>
                <button type="button" className="ut-mini-btn" onClick={()=>setView(6)}>
                  <Sparkles size={13}/> 暗物质碎片兑换（{c.darkShards??0}/{DARK_SHARD_COST}）→
                </button>
              </div>
              <div className="ut-dm-grid">
                {darkMatters.map(dm=>{
                  const got=hasDarkMatter(c,dm.id)
                  return <button key={dm.id} type="button" className={'ut-dm-tile'+(got?' owned':' unknown')} onClick={()=>setDmInspect(dm.id)}>
                    <Player id={dm.id} foil={!!c.legacy?.[dm.id]?.foil}/>
                    <span>{dm.name} · {dm.ovr} · {dm.region}</span>
                    <small>{got?'✓ 已收藏':'未点亮'}</small>
                  </button>
                })}
              </div>
            </section>
            <LegendaryExchangePanel {...props}/>
            <Library c={c} save={save} notify={notify} mode="book" onPick={id=>{
              const locked=c.locked.includes(id)
              if(save({...c,locked:locked?c.locked.filter(v=>v!==id):[...c.locked,id]}))notify(locked?'已解锁': '已锁定全部同版卡')
            }}/>
            {dmInspect && <AceCardModal c={c} id={dmInspect} save={save} notify={notify} onClose={()=>setDmInspect(undefined)}/>}
          </>}
        </div>
      </>}
      {message && <div className="ut-toast" role="status">{message}</div>}
    </main>
    {!stage && <FooterFanDisclaimer/>}
  </PhotoMode.Provider>
}
