import { lazy, useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowLeft, Volume2, VolumeX, Trophy, Lock, Check, Plus, Layers, Sparkles } from 'lucide-react'
import { FirstVisitFanNotice, FooterFanDisclaimer } from '../components/lobby/FanWorkDisclaimer'
import { packs, packKeys, pool, regions, type Pack } from './pool'
import { activeBonds, atRisk, bonds, canPick, challenges, checks, choices, commit, key,
  openPack, place, quests, read, solve, stageOf, submit, type Club, type Quest } from './club'
import { PhotoMode, Foil, Opening, Player, tierOf } from './Collectibles'
import { play, silence, unlock } from './sound'
import './collection.css'

import { useWriter, mayWrite } from './writer'
import { ViewBoundary } from '../components/loadPanel'

const CupDesk=lazy(()=>import('./CupDesk'))
const DuelDesk=lazy(()=>import('./duel/DuelDesk'))
type Props={c:Club,save:(next:Club)=>boolean,notify:(text:string)=>void}
const views=['卡包仓库','传奇 SBC','梦之队编队','俱乐部图鉴']
const amount=(c:Club)=>packKeys.reduce((n,p)=>n+(c.stock[p]||0),0)
function Modal({close,children}:{close:()=>void,children:ReactNode}){
  return <div className="ut-screen" onClick={close}><div role="dialog" aria-modal="true" className="ut-modal" onClick={e=>e.stopPropagation()}>
    <button className="ut-x" onClick={close} aria-label="关闭">×</button>{children}
  </div></div>
}
function Warehouse({c,save,notify,select,cup}:Props & {cup:()=>void,select:(pack:Pack)=>void}){
  const [cups,setCups]=useState(false)
  const regular=packKeys.filter(k=>packs[k].cup)
  const keys=[...packKeys.filter(k=>!packs[k].cup && c.stock[k]),...regular.filter(k=>k!=='la' || c.stock.la)]
  function win(k:Pack){
    if(save({...c,stock:{...c.stock,[k]:(c.stock[k]||0)+1}})){
      if(!c.muted)play('lock')
      notify(packs[k].name+'　+1')
    }
  }
  return <>
    <div className="ut-heading">
      <div><small>COLLECTION　/　01</small><h1>卡包仓库 <em>{amount(c)}</em></h1></div>
      <button className="ut-main" onClick={cup}><Trophy size={18}/>{c.cup?.status==='active'?'继续征程':c.titles?'传奇杯赛':'CN 挑战杯'}　→</button>
      {import.meta.env.DEV && <button onClick={()=>setCups(true)}>模拟赢下杯赛领包</button>}
    </div>
    <section className={'ut-shelf'+(keys.length>5?' extended':'')}>
      {keys.map(k=><button key={k} className={'ut-product tier'+tierOf(k)+(c.stock[k]?'':' empty')}
        onClick={()=>c.stock[k]?select(k):cup()}>
        <Foil pack={k}/>
        <strong>{packs[k].name}</strong>
        <span>{c.gifts?.[k]&&c.gifts[k]===c.stock[k]?'首赠 ×'+c.gifts[k]+' · 77–82 保底 SR':packs[k].info+' · S '+ +(packs[k].s*100).toFixed(1)+'%'}</span>
        <b>{c.stock[k]?'× '+c.stock[k]:'暂无库存'}</b>
      </button>)}
    </section>
    <div className="ut-note"><Layers size={18}/> 每包 3 张　·　整包概率　·　重复卡可用于 SBC</div>
    {import.meta.env.DEV && cups && <Modal close={()=>setCups(false)}>
      <small>PLAYTEST　/　奖杯室</small><h2>模拟赢下杯赛</h2>
      {regular.map(k=><button key={k} className={'ut-cup tier'+tierOf(k)} onClick={()=>win(k)}>
        <Trophy size={19}/><strong>{packs[k].cup}</strong><span>{packs[k].name}</span><b>× {c.stock[k]||0}　＋</b>
      </button>)}
      <button className="ut-main" onClick={()=>setCups(false)}>回仓库拆包　·　{amount(c)}</button>
    </Modal>}
  </>
}
function Slots({ids,size,remove,drop,focus}:{ids:string[],size:number,remove:(i:number)=>void,drop?:(i:number,id:string)=>void,focus?:number}){
  return <div className="ut-slots">{Array.from({length:size},(_,i)=>{
    const id=ids[i]
    return <button key={i} className={focus===i?'focused':''} onClick={()=>remove(i)}
      onDragOver={e=>{if(drop)e.preventDefault()}} onDrop={e=>{e.preventDefault();drop?.(i,e.dataTransfer.getData('text/plain'))}}>
      {id?<Player id={id}/>:<span className="ut-blank"><Plus size={22}/><small>0{i+1}</small></span>}
    </button>
  })}</div>
}
function SBC({c,save,notify}:Props){
  const [q,setQ]=useState<Quest>('clutch')
  const [ids,setIds]=useState<string[]>([])
  const [choice,setChoice]=useState('')
  const [confirm,setConfirm]=useState(false)
  const [flash,setFlash]=useState('')
  useEffect(()=>{
    if(!flash)return
    const timer=window.setTimeout(()=>setFlash(''),1150)
    return ()=>window.clearTimeout(timer)
  },[flash])
  const step=c.progress[q],item=challenges[q],s=stageOf(c,q)
  const rules=s?checks(c,s,ids):[]
  const choose=q==='clutch' && step===1
  const risk=atRisk(c,ids)
  const click=()=>{if(!c.muted)play('lock')}
  function send(){
    if(risk.length && !confirm){setConfirm(true);return}
    const n=submit(c,q,step,ids,choice,confirm)
    if(save(n)){
      setConfirm(false)
      setIds([])
      setFlash(q==='cycle' || !stageOf(n,q)?choice?choice+' 已收藏':item.reward+' 已入仓':'阶段完成 · '+s!.title)
      if(!c.muted)play('fusion')
    }
  }
  return <div className="ut-sbc">
    <aside><small>SQUAD BUILDING　/　02</small><h1>传奇 SBC</h1>
      {quests.map(k=><button key={k} aria-pressed={q===k} onClick={()=>{setQ(k);setIds([]);setChoice('')}}>
        <strong>{challenges[k].title}</strong><span>{challenges[k].reward}</span>
        <b>{k==='cycle'?'∞':c.progress[k]+'/'+challenges[k].stages.length}</b>
      </button>)}
    </aside>
    <div className="ut-forge">
      <small>{item.reward}</small>
      <div className="ut-steps">{item.stages.map((a,i)=><div key={a.title} className={a===s?'current':i<step?'done':''}>
        {a!==s && i<step?'✓':'0'+(i+1)}　{a.title}</div>)}</div>
      {s ? <>
        <Slots size={s.size} ids={ids} remove={i=>{if(ids[i]){setIds(ids.filter((_,n)=>n!==i));click()}else document.getElementById('ut-pool')?.scrollIntoView({block:'nearest'})}}/>
        <div className="ut-rules">{rules.map(([label,ok])=><span key={label} className={ok?'done':''}>{ok?<Check size={16}/>:<i/>}{label}</span>)}</div>
        {choose && <div className="ut-choices">选择奖励{choices.map(id=><button key={id} aria-pressed={choice===id} onClick={()=>setChoice(id)}>{id}</button>)}</div>}
        <div className="ut-actions"><button onClick={()=>{
          const result=solve(c,s)
          if(!result.length){notify('可用卡不足，请先开包或检查锁卡');return}
          setIds(result);click()
        }}><Sparkles size={16}/>智能填入</button>
          <button disabled={!rules.every(r=>r[1]) || (choose && !choice)} className="ut-main" onClick={send}>提交融合</button>
        </div>
        {risk.length>0 && <p className="ut-risk">将消耗最后一张稀有卡　{risk.join('、')}</p>}
        <Library c={c} picked={ids} mode="sbc" onPick={id=>{
          if(!canPick(c,s,ids,id)){notify('该卡已用尽、受保护或不符合条件');return}
          setIds([...ids,id]);click()
        }}/>
      </>:<h2 className="done">✓ 挑战已完成</h2>}
    </div>
    {confirm && <Modal close={()=>setConfirm(false)}><h2>确认消耗唯一稀有卡？</h2>
      <p className="ut-risk">{risk.join('、')}</p><p>图鉴会永久点亮，提交后无法撤回。</p>
      <div className="ut-actions"><button onClick={()=>setConfirm(false)}>取消</button><button className="ut-main" onClick={send}>确认消耗</button></div>
    </Modal>}
    {flash && <div className="ut-flash"><strong>{flash}</strong></div>}
  </div>
}
function Library({c,mode,onPick,picked=[]}:{c:Club,mode:'sbc'|'team'|'book',onPick:(id:string)=>void,picked?:string[]}){
  const [region,setRegion]=useState('全部')
  const book=mode==='book'
  const [detail,setDetail]=useState<string|undefined>()
  const chosen=detail?pool.find(p=>p.id===detail):undefined
  const list=pool.filter(p=>(book || c.owned[p.id]) && (region==='全部' || p.region===region))
  const left=(id:string)=>(c.owned[id]||0)-picked.filter(x=>x===id).length
  list.sort((a,b)=>mode==='sbc'? Number(left(b.id)>1)-Number(left(a.id)>1)||a.ovr-b.ovr:b.ovr-a.ovr)
  return <div id="ut-pool">
    <div className="ut-filters">{['全部',...regions].map(r=><button key={r} aria-pressed={r===region} onClick={()=>setRegion(r)}>{r}</button>)}</div>
    {list.length===0 && <p className="ut-note">暂无藏卡，拆包后再来</p>}
    <div className="ut-library">{list.map(p=>{
      const id=p.id,locked=c.locked.includes(id),first=c.squad.includes(id),frozen=c.cup?.status==='active'&&c.cup.lineup.includes(id),num=left(id)
      const known=c.owned[id]!==undefined
      return <button key={id} disabled={!book && (!num || (mode==='sbc' && (locked||first||frozen)))}
        className={known?'':'unknown'} draggable={mode==='team'} onDragStart={e=>e.dataTransfer.setData('text/plain',id)}
        onClick={()=>book?setDetail(id):onPick(id)}>
        <Player id={id} lazy/>
        <span>{p.team} · {p.grade}　{known?'×'+num:'未获'}</span>
        {book && <small>{p.event || p.region}</small>}
        <b>{locked && <Lock size={13}/>}{frozen?'杯赛':first?'首发':num>1?'重复':''}</b>
      </button>
    })}</div>
    {chosen && <Modal close={()=>setDetail(undefined)}><div className="ut-card-detail">
      <h2>{chosen.name} · {chosen.event||chosen.team}</h2><Player id={chosen.id}/>
      <div className="ut-card-detail-grid">
        {([['枪法',chosen.aim],['意识',chosen.gameSense],['残局',chosen.clutch],['道具',chosen.utility],['抗压',chosen.composure],['阅读',chosen.iglReading],['指挥',chosen.iglCalling]] as const).map(([label,value])=><span key={label}>{label}<b>{value}</b></span>)}
      </div>
      <p>总评 {chosen.ovr} · {chosen.grade}{chosen.iglCalling>=90?' · 高级指挥核心':''}</p>
      {c.owned[chosen.id]?<div className="ut-actions"><button className="ut-main" onClick={()=>{onPick(chosen.id);setDetail(undefined)}}>{c.locked.includes(chosen.id)?'解除锁定':'锁定同版本卡'}</button></div>:<p>未收藏 · 图鉴预览</p>}
    </div></Modal>}
  </div>
}
function Team({c,save,notify}:Props){
  const [slot,setSlot]=useState(c.squad.indexOf(''))
  const [banner,setBanner]=useState('')
  useEffect(()=>{
    if(!banner)return
    const timer=window.setTimeout(()=>setBanner(''),2100)
    return ()=>window.clearTimeout(timer)
  },[banner])
  const active=activeBonds(c.squad)
  function put(i:number,id:string){
    if(i<0){notify('先点首发卡腾出一个位置');return}
    const n=place(c,i,id)
    if(n===c){notify('同一选手只能上场一个版本');return}
    if(!save(n))return
    const first=n.earned.filter(b=>!c.earned.includes(b))
    if(first.length)setBanner(first.join(' · '))
    if(!c.muted)play(first.length?'bond':'lock')
    setSlot(id?n.squad.indexOf(''):i)
  }
  return <div className="ut-team">
    <small>DREAM TEAM　/　03</small><h1>梦之队编队</h1>
    <p>点选或拖入卡牌　·　点击首发移出</p>
    <Slots size={5} ids={c.squad} focus={slot} remove={i=>c.squad[i]?put(i,''):setSlot(i)} drop={put}/>
    <div className="ut-bonds">{bonds.map(b=><div className={active.includes(b.name)?'done':''} key={b.name}>
      <strong>{c.earned.includes(b.name)?'★ ':'◇ '}{b.name}</strong><small>{b.details}</small></div>)}</div>
    <Library c={c} mode="team" onPick={id=>put(slot,id)}/>
    {banner && <div className="ut-flash"><strong>羁绊激活　//　{banner}</strong></div>}
  </div>
}
const photoKey='vct_ut_beta_photos'
function photosEnabled(){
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
  return <ViewBoundary exit={()=>location.reload()}><ClubHome duel={duel}/></ViewBoundary>
}
function ClubHome({duel}:{duel:()=>void}){
  const [photos,setPhotos]=useState(photosEnabled)
  const [c,setClub]=useState(()=>read(localStorage))
  const [desk,setDesk]=useState(false)
  const [view,setView]=useState(0)
  const [stage,setStage]=useState<Pack|undefined>(c.result?.pack)
  const [message,setMessage]=useState('')
  const timeout=useRef<number|undefined>(undefined)
  const latest=useRef(c)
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
    <CupDesk open={pack=>{setDesk(false);setStage(pack);window.scrollTo(0,0)}} club={c} update={update} exit={()=>setDesk(false)} team={()=>{setDesk(false);setView(2)}}/>
  </ViewBoundary></PhotoMode.Provider>
  const props={c,save,notify}
  return <PhotoMode.Provider value={photos}>
    <FirstVisitFanNotice/>
    <main className="ut" onPointerDownCapture={()=>{if(!c.muted)unlock()}} onKeyDownCapture={()=>{if(!c.muted)unlock()}}>
      {stage?<Opening key={stage+(c.revision-(c.result?1:0))} pack={stage} club={c} tear={()=>{if(!save(openPack(c,stage)))setStage(undefined)}} finish={next=>{
        if(!c.result || save({...c,result:undefined})){setStage(next);window.scrollTo(0,0)}
      }}/>:<>
        <header>
          <a href="./" aria-label="返回生涯大厅"><ArrowLeft size={19}/></a>
          <strong><i>VCT</i>　传奇典藏 <small>公测 · BETA 1</small></strong>
          <button className="ut-main" onClick={duel}>好友实时对决</button>
          <nav>{views.map((v,i)=><button key={v} aria-pressed={view===i} onClick={()=>{silence();setView(i);window.scrollTo(0,0)}}>{v}</button>)}</nav>
          <button aria-label={c.muted?'打开音效':'静音'} onClick={()=>{
            if(c.muted){unlock();play('lock')}else silence()
            save({...c,muted:!c.muted})
          }}>{c.muted?<VolumeX/>:<Volume2/>}</button>
        </header>
        <div className="ut-body">
          <button className="ut-photo-toggle" aria-pressed={photos} onClick={()=>{
            setPhotos(!photos)
            try{localStorage.setItem(photoKey,photos?'off':'on')}catch{notify('本次切换仅在当前页面生效')}
          }}>实拍卡面 · {photos?'开':'关'}</button>
          {view===0 && <Warehouse {...props} cup={()=>{setDesk(true);window.scrollTo(0,0)}} select={setStage}/>}
          {view===1 && <SBC {...props}/>}
          {view===2 && <Team {...props}/>}
          {view===3 && <><small>ARCHIVE　/　04</small><h1>俱乐部图鉴 <em>{Object.keys(c.owned).length} / {pool.length}</em></h1>
            <p>点击卡牌查看能力与版本，持有卡可在详情锁定或解锁　·　已收集的版本永久点亮　·　评分仅供典藏</p>
            <Library c={c} mode="book" onPick={id=>{
              const locked=c.locked.includes(id)
              if(save({...c,locked:locked?c.locked.filter(v=>v!==id):[...c.locked,id]}))notify(locked?'已解锁': '已锁定全部同版卡')
            }}/>
          </>}
        </div>
      </>}
      {message && <div className="ut-toast" role="status">{message}</div>}
    </main>
    {!stage && <FooterFanDisclaimer/>}
  </PhotoMode.Provider>
}
