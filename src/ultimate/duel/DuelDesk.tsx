import { useEffect,useMemo,useRef,useState } from 'react'
import { LiveMatchView, type IndependentSession } from '../../components/broadcast/LiveMatchView'
import { AudioEngine } from '../../engine/AudioEngine'
import { createMatchStore } from '../../store/useMatchStore'
import { chooseCombatAwards,completeACS } from '../../engine/CombatScore'
import { MAPS_BY_ID } from '../../data/maps'
import { cards,pool } from '../pool'
import { read,type Club } from '../club'
import { Portrait } from '../Collectibles'
import { average,buffs,buys,defaultIntent,emotes,lineupIssue,rentals,tactics,type Intent,type RoomState,type Rules,type ServerMessage,type Side,type WireFrame } from './model'
import { FrameFeed } from './feed'
import { applyPatch,mergeState } from './codec'
import { FirstVisitFanNotice, FooterFanDisclaimer } from '../../components/lobby/FanWorkDisclaimer'
import './duel.css'

import { POOL_VERSION, BETA_HONORS_KEY as historyKey, BETA_RESUME_KEY as resumeKey } from '../version'
type Resume={code:string;side:Side;token:string}
function storedResume():Resume|undefined{
  try{const raw=JSON.parse(sessionStorage.getItem(resumeKey)||'null');return raw&&/^\d{6}$/.test(raw.code)&&typeof raw.token==='string'?raw:undefined}catch{return undefined}
}
function getClub():Club|undefined{try{return read(localStorage)}catch{return undefined}}
function relayURL(){const local=['localhost','127.0.0.1'].includes(location.hostname);return local?'ws://'+location.hostname+(location.port==='4298'?':8798':':8787')+'/ws/duel':(location.protocol==='https:'?'wss://':'ws://')+location.host+'/ws/duel'}
type Send=(type:string,fields?:Record<string,unknown>)=>void
const labelBuy:Record<string,string>={AUTO:'自动配枪',FULL_BUY:'全起',FORCE_BUY:'强起',HALF_BUY:'半起',ECO:'存钱'}
const labelTactic:Record<string,string>={DEFAULT:'默认控图',EXECUTE_A:'速攻 A',EXECUTE_B:'速攻 B',EXECUTE_C:'速攻 C',FAKE_ROTATE:'假打转点',AGGRO_INFO:'前压抢信息',SAVE:'保枪'}
const labelBuff:Record<string,string>={CLUTCH_COMPOSURE:'稳定心态',ANTI_ECO_PROTOCOL:'反 ECO',UTILITY_SYNC:'道具协同',PISTOL_EXECUTE_BOOST:'回防纪律'}
function Countdown({state}:{state:RoomState}){
 const [ms,setMs]=useState(()=>state.deadline-state.now)
 useEffect(()=>{const t=performance.now();const update=()=>setMs(state.deadline-state.now-(performance.now()-t));update();const id=window.setInterval(update,100);return()=>window.clearInterval(id)},[state.deadline,state.now])
 return <b className="duel-clock">{state.deadline?Math.max(0,Math.ceil(ms/1000))+'s':'—'}</b>
}
function honor(state:RoomState){
 if(!state.result)return
 try{
  const list=JSON.parse(localStorage.getItem(historyKey)||'[]') as {id:string;digest:string;winner:Side;score:number[]}[]
  if(!list.some(r=>r.id===state.matchId))localStorage.setItem(historyKey,JSON.stringify([{id:state.matchId,...state.result,rounds:undefined,teams:[state.seats.A?.name,state.seats.B?.name]},...list].slice(0,50)))
 }catch{/* purely honorary result never writes collection */}
}
export default function DuelDesk({exit}:{exit:()=>void}){
 const [club]=useState(getClub)
 const [resume,setResume]=useState(storedResume)
 const [code,setCode]=useState(()=>new URLSearchParams(location.search).get('room')||'')
 const [name,setName]=useState('传奇队')
 const [rules,setRules]=useState<Rules>({bestOf:1,fair:false,bpSeconds:15,vision:'fog'})
 const [state,setState]=useState<RoomState>()
 const stateRef=useRef<RoomState|undefined>(undefined)
 const previousFrame=useRef<WireFrame|undefined>(undefined)
 const [opponentCredits,setOpponentCredits]=useState<number|undefined>(undefined)
 const socketRef=useRef<WebSocket|undefined>(undefined)
 const resumeRef=useRef(resume)
 const [error,setError]=useState('')
 const [connected,setConnected]=useState(false)
 const [frameReady,setFrameReady]=useState('')
 const [final,setFinal]=useState<WireFrame>()
 const [emote,setEmote]=useState('')
 const [flash,setFlash]=useState<{side:Side;card:string;text:string}>()
 const flashTimer=useRef<number|undefined>(undefined)
 const lastKill=useRef<string|undefined>(undefined)
 const [feed]=useState(()=>new FrameFeed())
 const [lineup,setLineup]=useState<string[]>(()=>club?.squad.filter(id=>cards[id]&&club.owned[id])??[])
 const reconnectTimer=useRef<number|undefined>(undefined),stopped=useRef(false)
 function send(type:string,fields:Record<string,unknown>={}){
   const ws=socketRef.current,s=stateRef.current
   if(ws?.readyState!==WebSocket.OPEN||!s){setError('连接未就绪');return}
   ws.send(JSON.stringify({v:1,poolVersion:POOL_VERSION,type,room:s.code,match:s.matchId,epoch:s.commandEpoch,...fields}))
 }
 function connect(request:Record<string,unknown>){
   if(socketRef.current&&(socketRef.current.readyState===WebSocket.CONNECTING||socketRef.current.readyState===WebSocket.OPEN))return
   setError('');const ws=new WebSocket(relayURL());socketRef.current=ws;previousFrame.current=undefined
   ws.onopen=()=>{if(stopped.current){ws.close();return}setConnected(true);ws.send(JSON.stringify({v:1,poolVersion:POOL_VERSION,...request}))}
   ws.onmessage=e=>{
     if(socketRef.current!==ws)return
     let m:ServerMessage;try{m=JSON.parse(String(e.data))}catch{return}
     if(m.type==='WELCOME'){
       if(m.poolVersion!==POOL_VERSION){setError('Card pool version mismatch: refresh both clients');resumeRef.current=undefined;setResume(undefined);sessionStorage.removeItem(resumeKey);ws.close();return}
       const info={token:m.token,code:m.code,side:m.side};resumeRef.current=info;setResume(info);setCode(m.code)
       try{sessionStorage.setItem(resumeKey,JSON.stringify(info));history.replaceState(null,'','?legends&room='+m.code)}catch{}
     }else if(m.type==='STATE'){
       const next=mergeState(stateRef.current,m.state);if(next.matchId!==stateRef.current?.matchId)setFinal(undefined);stateRef.current=next;setState(next);if(next.result)honor(next)
     }else if(m.type==='FRAME'||m.type==='FRAME_DELTA'){
       const s=stateRef.current;if(!s)return
       if(m.type==='FRAME_DELTA'&&previousFrame.current?.seq!==m.base){ws.close();return}
       const frame=m.type==='FRAME'?m.frame:applyPatch(previousFrame.current,m.delta) as WireFrame
       previousFrame.current=frame;feed.accept(frame,s);setFrameReady(frame.matchId);setOpponentCredits(frame.opponentStartCredits)
       if(frame.phase==='MATCH_END')setFinal(frame)
       const k=frame.killFeed[0],id=k&&[frame.matchId,frame.bo3.currentMapIndex,k.id].join('/')
       if(k&&id!==lastKill.current){
         lastKill.current=id;const card=s.versions[k.killerId]
         if(cards[card??'']?.grade==='S'){
           const count=frame.killFeed.filter(x=>x.killerId===k.killerId&&x.roundNumber===k.roundNumber).length
           if(k.isFirstBlood||count>=2){setFlash({side:k.killerSide,card:card!,text:k.isFirstBlood?'首杀高光':count+'K 高光'});window.clearTimeout(flashTimer.current);flashTimer.current=window.setTimeout(()=>setFlash(undefined),2600)}
         }
       }
     }else if(m.type==='ERROR'){
       setError(m.message)
       if(!stateRef.current){resumeRef.current=undefined;setResume(undefined);sessionStorage.removeItem(resumeKey);ws.close()}
     }else if(m.type==='EMOTE'){setEmote((m.side===stateRef.current?.side?'我方':'对手')+'：'+m.text);window.setTimeout(()=>setEmote(''),2200)}
   }
   ws.onerror=()=>setError('无法连接对决服务，检查本地服务是否已启动')
   ws.onclose=()=>{if(socketRef.current!==ws)return;setConnected(false);socketRef.current=undefined;if(!stopped.current&&resumeRef.current)reconnectTimer.current=window.setTimeout(()=>{const r=resumeRef.current;if(r)connect({type:'RESUME',code:r.code,token:r.token})},1000)}
 }
 useEffect(()=>{
   stopped.current=false
   // Joining the invite intentionally skips the collection write lock.
   const r=resumeRef.current
   if(r&&(!code||r.code===code))connect({type:'RESUME',code:r.code,token:r.token})
   else if(/^\d{6}$/.test(code))connect({type:'JOIN',code,name})
   const interval=window.setInterval(()=>{const ws=socketRef.current;if(ws?.readyState===WebSocket.OPEN)ws.send(JSON.stringify({v:1,poolVersion:POOL_VERSION,type:'PING'}))},27000)
   return()=>{stopped.current=true;window.clearInterval(interval);window.clearTimeout(reconnectTimer.current);window.clearTimeout(flashTimer.current);socketRef.current?.close();socketRef.current=undefined;feed.dispose()}
 },[])
 const leave=()=>{stopped.current=true;resumeRef.current=undefined;setResume(undefined);try{sessionStorage.removeItem(resumeKey)}catch{};socketRef.current?.close();exit()}
 const roomInvite=state?location.origin+location.pathname+'?legends&room='+state.code:''
 const copy=async(text:string)=>{try{await navigator.clipboard.writeText(text);setError('已复制')}catch{setError('请长按或手动复制上方内容')}}
 const [intent,setIntent]=useState<Intent>(defaultIntent)
 useEffect(()=>{if(state)setIntent(state.intent)},[state?.intent.buy,state?.intent.tactic,state?.intent.buff,state?.matchId])
 function changeIntent(patch:Partial<Intent>){const n={...intent,...patch};setIntent(n);send('INTENT',{intent:n})}
 const seat=state?.seats[state.side],foe=state?.seats[state.side==='A'?'B':'A']
 const localCards=useMemo(()=>pool.filter(p=>!!club?.owned[p.id]),[club])
 const report=state?.result
 const board=state&&<section className="duel-control" data-testid="duel-control">
   <div className="duel-line"><strong>房间 {state.code} · {state.side==='A'?'A队 / 红':'B队 / 青'} · {connected?'在线':'重连中…'}</strong><Countdown state={state}/><span>同步 {state.speed}x</span><strong data-testid="duel-vision-mode">{state.vision==='fog'?'竞技迷雾':'双方上帝视角'}</strong></div>
   {state.vision==='fog'&&opponentCredits!==undefined&&<span>对手回合初经济：${opponentCredits.toLocaleString()} · 未暴露站位及购买不公开</span>}
   {state.stage!=='FINISHED'&&<VisionControl state={state} send={send}/>}
   <div className="duel-line">{(['A','B'] as const).map(s=><span key={s} className={'duel-team-'+s}>{state.seats[s]?.name}　暂停 {state.timeouts[s]}/2　{state.bonds[s].map(b=><b key={b}>◆ {b} </b>)}</span>)}</div>
   <div className="duel-line duel-peak-strip">{(['A','B'] as const).map(s=><div key={s} className={'duel-team-'+s}>{state.seats[s]?.lineup.filter(id=>cards[id]?.grade==='S').map(id=><span key={id}><Portrait image={cards[id]!.image} name={cards[id]!.name}/> S · {cards[id]!.name}</span>)}</div>)}</div>
   {state.disconnected&&<div className="duel-alert">对手掉线，60秒重连保护中。{state.now>=state.disconnected.deadline&&state.disconnected.side!==state.side&&<>
     <button onClick={()=>send('DISCONNECT_DECISION',{action:'ai'})}>AI 接管完赛</button><button onClick={()=>send('DISCONNECT_DECISION',{action:'win'})}>判定我方获胜</button></>}</div>}
   {state.stage==='TIMEOUT'&&<div className="duel-alert" data-testid="duel-timeout">⏸ {state.seats[state.timeoutSide!]?.name} 请求战术暂停 · 双方均可调整指令</div>}
   {(state.stage==='BUY'||state.stage==='TIMEOUT')&&<div className="duel-intents">
     <label>经济<select aria-label="联机经济" value={intent.buy} onChange={e=>changeIntent({buy:e.target.value as Intent['buy']})}>{buys.map(t=><option key={t} value={t}>{labelBuy[t]}</option>)}</select></label>
     <label>战术<select aria-label="联机战术" value={intent.tactic} onChange={e=>changeIntent({tactic:e.target.value as Intent['tactic']})}>{tactics.map(t=><option key={t} value={t}>{labelTactic[t]}</option>)}</select></label>
     {state.stage==='TIMEOUT'&&state.timeoutSide===state.side&&<label>教练强调<select aria-label="暂停加成" value={intent.buff} onChange={e=>changeIntent({buff:e.target.value as Intent['buff']})}>{buffs.map(t=><option key={t} value={t}>{labelBuff[t]}</option>)}</select></label>}
     <button className="duel-primary" data-testid="duel-round-ready" disabled={seat?.ready||!connected} onClick={()=>send('ROUND_READY')}>{seat?.ready?'已就绪':state.stage==='TIMEOUT'?'确认暂停布置':'本回合就绪'}</button>
     <span>对手 {foe?.ready?'已就绪':'准备中'}</span>
   </div>}
   <div className="duel-line">
     {(state.stage==='BUY'||state.stage==='LIVE')&&<button data-testid="duel-timeout-btn" disabled={!state.timeouts[state.side]} onClick={()=>send('TIMEOUT')}>战术暂停</button>}
     {emotes.map(t=><button key={t} onClick={()=>send('EMOTE',{text:t})}>{t}</button>)}
   </div>
   {emote&&<div role="status">{emote}</div>}
   {flash&&<div className={'duel-flash duel-team-'+flash.side} data-testid="duel-spotlight"><Portrait name={cards[flash.card]!.name} image={cards[flash.card]!.image}/><strong>{flash.side===state.side?'我方':'对手'} · {cards[flash.card]!.name}　{flash.text}</strong></div>}
   {error&&<p role="status">{error}</p>}
 </section>
 const resultFooter=state&&report&&<div className="duel-report" data-testid="duel-result" data-digest={report.digest}>
   <h3>{report.winner} · {state.seats[report.winner]?.name} 获胜 · {report.forfeit?'判胜':'纯荣誉赛'}</h3>
   <p>A · {state.seats.A?.name} {report.score.join(' : ')} B · {state.seats.B?.name} · {report.rounds.length} 回合</p>
   <p>不掉卡包、不推进 SBC/杯赛 · {report.digest.slice(0,12)}</p>
   {final&&<Mvp frame={final} state={state}/>}
   <button className="duel-primary" data-testid="duel-rematch" disabled={seat?.rematch} onClick={()=>send('REMATCH')}>{seat?.rematch?'等待好友确认':'原阵再来一局'}</button>
   <button onClick={()=>void exportReport(state,final)}>保存战报图片</button>
   <button onClick={()=>copy('VCT 传奇典藏 · 好友对决 '+state.seats.A?.name+' '+report.score.join(':')+' '+state.seats.B?.name+' · 胜方 '+state.seats[report.winner]?.name+' · '+report.digest.slice(0,12))}>复制分享战报</button>
   <button onClick={leave}>返回典藏</button>
 </div>
 if(state?.teams&&frameReady===state.matchId&&(state.stage==='BUY'||state.stage==='LIVE'||state.stage==='TIMEOUT'||state.stage==='FINISHED')&&!report?.forfeit)
   return <DuelLive key={state.matchId} state={state} feed={feed} send={send} board={board} footer={resultFooter} leave={leave}/>
 if(state?.stage==='FINISHED')return <main className="duel-shell">{resultFooter}<FooterFanDisclaimer/></main>
 return <main className="duel-shell">
   <FirstVisitFanNotice/><header className="duel-line"><button onClick={leave}>← 返回典藏</button><strong>VCT // 好友实时对决</strong><span>{connected?'连接中':'尚未连接'}</span></header>
   {error&&<div role="status" className="duel-alert">{error}</div>}
   {!state?<section className="duel-stage">
     <h1>好友对决</h1><p>6 位房间号 · 纯荣誉赛 · 仅使用 60 张基础版，不带培养或巅峰形态，不发奖励</p>
     <label>战队名<input value={name} maxLength={20} onChange={e=>setName(e.target.value)}/></label>
     <div className="duel-intents">
       <label>赛制<select aria-label="联机赛制" value={rules.bestOf} onChange={e=>setRules({...rules,bestOf:Number(e.target.value) as 1|3})}><option value={1}>BO1</option><option value={3}>BO3</option></select></label>
       <label>房规<select aria-label="联机房规" value={rules.fair?'fair':'peak'} onChange={e=>setRules({...rules,fair:e.target.value==='fair'})}><option value="peak">无限制经典战</option><option value="fair">蓝紫公平房 ≤84</option></select></label>
       <label>视野<select aria-label="视野模式" value={rules.vision??'fog'} onChange={e=>setRules({...rules,vision:e.target.value==='observer'?'observer':'fog'})}><option value="fog">竞技迷雾（默认）</option><option value="observer">双方上帝视角</option></select></label>
       <label>BP 时长<select aria-label="BP时长" value={rules.bpSeconds} onChange={e=>setRules({...rules,bpSeconds:Number(e.target.value) as 15|30})}><option value={15}>15 秒</option><option value={30}>30 秒</option></select></label>
       <button className="duel-primary" data-testid="duel-create" disabled={connected} onClick={()=>connect({type:'CREATE',name,rules})}>创建房间</button>
     </div><div className="duel-line"><input aria-label="6位房间号" value={code} maxLength={6} inputMode="numeric" onChange={e=>setCode(e.target.value.replace(/\D/g,''))}/><button data-testid="duel-join" disabled={connected||!/^\d{6}$/.test(code)} onClick={()=>connect({type:'JOIN',code,name})}>加入房间</button></div>
     {resume&&<button onClick={()=>connect({type:'RESUME',code:resume.code,token:resume.token})}>恢复房间 {resume.code}</button>}
   </section>:state.stage==='LOBBY'?<section className="duel-stage">
     <h1 data-testid="duel-room-code">{state.code}</h1><button onClick={()=>copy(roomInvite)}>复制邀请链接</button><input readOnly value={roomInvite} aria-label="邀请链接"/>
     <p>BO{state.rules.bestOf} · {state.rules.fair?'蓝紫公平':'无限制巅峰'} · BP {state.rules.bpSeconds}s · <strong>{state.vision==='fog'?'竞技迷雾':'双方上帝视角'}</strong></p>
     <p>我方 {seat?.ready?'已就绪':'未就绪'} · 好友 {foe?foe.ready?'已就绪':'已加入':'等待加入'}</p>
     <div className="duel-line"><button data-testid="duel-rental-fair" onClick={()=>{setLineup([...rentals.fair]);send('LINEUP',{rental:'fair'})}}>租借 {average(rentals.fair).toFixed(1)} 分蓝紫队</button><button data-testid="duel-rental-peak" disabled={state.rules.fair} onClick={()=>{setLineup([...rentals.peak]);send('LINEUP',{rental:'peak'})}}>租借 {average(rentals.peak).toFixed(1)} 分明星队</button></div>
     <div className="duel-line"><strong>自选首发：{lineup.length}/5 · 均评 {average(lineup).toFixed(1)}</strong><button onClick={()=>setLineup([])}>清空</button></div>
     <div className="duel-roster">{lineup.map(id=><button key={id} onClick={()=>setLineup(lineup.filter(x=>x!==id))}>{cards[id]?.name} {cards[id]?.ovr} ×</button>)}</div>
     <div className="duel-roster">{localCards.map(p=><button key={p.id} disabled={lineup.length>=5||lineup.some(id=>cards[id]?.name===p.name)} onClick={()=>setLineup([...lineup,p.id])}>{p.name} {p.ovr}</button>)}</div>
     <button disabled={!!lineupIssue(lineup,state.rules.fair)} onClick={()=>send('LINEUP',{ids:lineup})}>确认自选阵容</button>
     <button className="duel-primary" data-testid="duel-ready" disabled={!seat?.lineup.length||seat.ready} onClick={()=>send('READY')}>{seat?.ready?'已就绪':'准备就绪'}</button>
     <p>{seat?.lineup.map(id=>cards[id]?.name).join(' / ')}</p>
   </section>:state.stage==='BP'&&state.bp?<BpDesk state={state} send={send}/>:<p>等待比赛快照…</p>}
   {state?.disconnected&&<div className="duel-alert">等待好友重连… {state.now>=state.disconnected.deadline&&state.disconnected.side!==state.side&&state.stage==='BP'&&<><button onClick={()=>send('DISCONNECT_DECISION',{action:'ai'})}>AI 接管对手</button><button onClick={()=>send('DISCONNECT_DECISION',{action:'win'})}>判定我方胜利</button></>}</div>}
   <FooterFanDisclaimer/>
 </main>
}
function VisionControl({state,send}:{state:RoomState;send:Send}){
 const p=state.visionProposal, [clock,setClock]=useState(state.now)
 useEffect(()=>{const start=performance.now();const update=()=>setClock(state.now+performance.now()-start);update();const id=window.setInterval(update,200);return()=>window.clearInterval(id)},[state.now])
 const cooldown=Math.max(0,Math.ceil((state.visionCooldownUntil-clock)/1000)),pending=p&&Math.max(0,Math.ceil((p.deadline-clock)/1000))
 return <div className="duel-line duel-vision" data-testid="duel-vision-control">{p?<><span>{p.by===state.side?'已申请':'对手申请'}切换为{p.mode==='fog'?'竞技迷雾':'双方上帝视角'} · {pending}s</span>{p.by!==state.side&&<><button data-testid="duel-vision-accept" onClick={()=>send('VISION_RESPOND',{id:p.id,accept:true})}>同意</button><button data-testid="duel-vision-reject" onClick={()=>send('VISION_RESPOND',{id:p.id,accept:false})}>拒绝</button></>}</>:<button data-testid="duel-vision-propose" disabled={cooldown>0||!!state.disconnected||!!state.seats[state.side==='A'?'B':'A']?.ai} onClick={()=>send('VISION_PROPOSE',{mode:state.vision==='fog'?'observer':'fog'})}>{cooldown>0?'视野申请冷却 '+cooldown+'s':'申请切换'+(state.vision==='fog'?'双方视角':'竞技迷雾')}</button>}</div>
}
function BpDesk({state,send}:{state:RoomState;send:Send}){
 const bp=state.bp!,step=bp.steps[bp.currentStepIndex],mine=step?.actor===state.side
 const maps=step?.kind.startsWith('DECIDER')?bp.deciderPool:bp.availableMaps
 return <section className="duel-stage" data-testid="duel-bp">
  <div className="duel-line"><h1>实时 BP · {step?.labelZh}</h1><Countdown state={state}/></div><p>{mine?'轮到我方':'等待对手'} · 超时自动选择 · {state.vision==='fog'?'竞技迷雾':'双方上帝视角'}</p>
  {step?.kind==='SIDE'?<div className="duel-line">{(['ATTACK','DEFEND'] as const).map(stance=><button data-testid={'duel-side-'+stance} key={stance} disabled={!mine} onClick={()=>send('BP_ACTION',{step:bp.currentStepIndex,stance})}>{stance==='ATTACK'?'先攻':'先守'}</button>)}</div>:
    <div className="duel-maps">{maps.map(id=><button data-testid={'duel-map-'+id} key={id} disabled={!mine} onClick={()=>send('BP_ACTION',{step:bp.currentStepIndex,mapId:id})}>{MAPS_BY_ID[id].nameZh}<small>{id}</small></button>)}</div>}
  <ol>{bp.vetoLog.map((log,i)=><li key={i}>{log.reasonZh}</li>)}</ol>
 </section>
}
async function exportReport(state:RoomState,frame:WireFrame|undefined){
 const r=state.result;if(!r)return
 const cvs=document.createElement('canvas');cvs.width=960;cvs.height=540;const ctx=cvs.getContext('2d');if(!ctx)return
 const gradient=ctx.createLinearGradient(0,0,960,540);gradient.addColorStop(0,'#19253a');gradient.addColorStop(1,'#3a2028');ctx.fillStyle=gradient;ctx.fillRect(0,0,960,540)
 ctx.strokeStyle='#e4b964';ctx.lineWidth=3;ctx.strokeRect(20,20,920,500)
 ctx.font='bold 25px sans-serif';ctx.fillStyle='#e4b964';ctx.fillText('VCT 传奇典藏 // 荣誉对决',44,66)
 ctx.font='bold 36px sans-serif';ctx.fillStyle='#ffffff';ctx.fillText('A · '+(state.seats.A?.name||'未知'),44,126,345);ctx.textAlign='right';ctx.fillText('B · '+(state.seats.B?.name||'未知'),916,126,345);ctx.textAlign='center';ctx.font='bold 64px sans-serif';ctx.fillText(r.score.join(' : '),480,198);ctx.font='22px sans-serif';ctx.fillText(r.winner+' · '+(state.seats[r.winner]?.name||'未知')+' 获胜 · '+r.rounds.length+' 回合',480,240,830);ctx.textAlign='left'
 const award=frame&&chooseCombatAwards(frame.seriesTotals,r.winner),mvp=frame?.seriesTotals.find(p=>p.playerId===award?.mvpPlayerId),card=mvp&&cards[state.versions[mvp.playerId]||'']
 if(card&&mvp){
   ctx.save();ctx.translate(44,276);ctx.fillStyle='#152232';ctx.fillRect(0,0,116,130);ctx.strokeStyle='#e4b964';ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(58,10);ctx.lineTo(104,42);ctx.lineTo(96,97);ctx.lineTo(58,120);ctx.lineTo(20,97);ctx.lineTo(12,42);ctx.closePath();ctx.stroke();
   ctx.beginPath();ctx.moveTo(12,42);ctx.lineTo(104,42);ctx.lineTo(58,120);ctx.closePath();ctx.fillStyle='#e4b96444';ctx.fill();ctx.textAlign='center';ctx.fillStyle='#fff';ctx.font='bold 32px sans-serif';ctx.fillText(card.name.slice(0,2).toUpperCase(),58,75);ctx.restore();
   ctx.fillStyle='#e4b964';ctx.font='bold 30px sans-serif';ctx.fillText('MVP · '+card.name,180,320,690);ctx.fillStyle='#fff';ctx.font='26px sans-serif';ctx.fillText(`${mvp.kills}/${mvp.deaths}/${mvp.assists}  ·  ACS ${completeACS(mvp)?.toFixed(1)??'—'}`,180,366,690)
 }
 ctx.fillStyle='#e4b964';ctx.font='18px sans-serif';ctx.fillText('A 羁绊：'+(state.bonds.A.join(' / ')||'未激活')+'　 B 羁绊：'+(state.bonds.B.join(' / ')||'未激活'),44,450,860);ctx.fillStyle='#b0b8ca';ctx.font='16px monospace';ctx.fillText('HONOR ONLY · '+r.digest.slice(0,16),44,489)
 cvs.toBlob(blob=>{if(!blob)return;const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='duel-'+state.code+'.png';a.click();window.setTimeout(()=>URL.revokeObjectURL(url),1000)},'image/png')
}
function Mvp({frame,state}:{frame:WireFrame;state:RoomState}){
 const award=chooseCombatAwards(frame.seriesTotals,state.result!.winner),p=frame.seriesTotals.find(p=>p.playerId===award?.mvpPlayerId)
 const card=p&&cards[state.versions[p.playerId]??'']
 if(!card||!p)return null
 return <div className="duel-mvp"><Portrait image={card.image} name={card.name}/><strong>MVP · {card.name}</strong><b>{p.kills}/{p.deaths}/{p.assists} · ACS {completeACS(p)?.toFixed(1)??'—'}</b></div>
}
function DuelLive({state,feed,send,board,footer,leave}:{state:RoomState;feed:FrameFeed;send:Send;board:React.ReactNode;footer:React.ReactNode;leave:()=>void}){
 const [session]=useState<IndependentSession>(()=>({
   config:{matchId:state.matchId,...state.teams!,bestOf:state.rules.bestOf,isCareerMatch:false,userSide:state.side,upperBracketAdvantageTeamA:false,bpCompleted:true},
   firstBan:'A',saveDraft:async()=>false,checkpoint:()=>{},finish:()=>{},audio:new AudioEngine({initialMuted:true}),mute:()=>{},matchStore:createMatchStore(),
   remote:{subscribe:feed.subscribe,voteSpeed:s=>send('SPEED_VOTE',{speed:s})}
 }))
 useEffect(()=>()=>session.audio.dispose(),[session])
 return <div className="ut-match duel-live"><LiveMatchView session={session} broadcastSlot={board} resultFooter={footer} onExitToCareer={leave}/></div>
}
