import { POOL_VERSION } from '../version'
import { MatchSimulator, FIXED_DT, type SimulationSnapshot, type SimAudioCue } from '../../engine/SimulationLoop'
import { applyBPVetoAction, buildAutoMatchDrafts, createInitialBPVetoState, type BPVetoSessionState } from '../../engine/BPEngine'
import { buildSide } from '../roster'
import { sides, other, lineupIssue, rentals, defaultIntent, validIntent, emotes, type Rules, type Seat, type Side, type Stage, type Intent, type RoundReceipt, type WireFrame, type RoomState, type ServerMessage, type VisionMode, type VisionProposal } from './model'
import { SeatVision } from './vision'
import { compact,diff } from './codec'
import type { MapId, TacticalStance } from '../../types'

type Emit=(side:Side,msg:ServerMessage)=>void
export class DuelRoom {
  stage:Stage='LOBBY'
  seats:Record<Side,Seat|null>={A:null,B:null}
  intents:Record<Side,Intent>={A:defaultIntent(),B:defaultIntent()}
  tokens:Partial<Record<Side,string>>={}
  disconnected:Partial<Record<Side,number>>={}
  deadline=0
  commandEpoch=0
  bp?:BPVetoSessionState
  sim?:MatchSimulator
  teams?:RoomState['teams']
  versions:Record<string,string>={}
  bonds:Record<Side,string[]>={A:[],B:[]}
  timeouts:Record<Side,number>={A:2,B:2}
  timeoutSide?:Side
  private priorStage:Stage='BUY'
  private pausedBuyMs=0
  private pendingBuy:Record<Side,Intent['buy']>={A:'AUTO',B:'AUTO'}
  speed:1|2=1
  result?:RoomState['result']
  ledger:RoundReceipt[]=[]
  lastTouched:number
  private seq=0
  private lastFrame?:WireFrame
  private roundKey=''
  private observedKey=''
  private pauseStarted=0
  private cues:SimAudioCue[]=[]
  private lastStateAt=0
  private lastFrameAt=0
  matchId:string
  vision:VisionMode
  private proposal?:VisionProposal
  private proposalSeq=0
  private visionCooldown:Record<Side,number>={A:0,B:0}
  private views={A:new SeatVision(),B:new SeatVision()}
  private sentFrames:Partial<Record<Side,WireFrame>>={}
  private sentMeta:Partial<Record<Side,string>>={}
  constructor(readonly code:string,readonly rules:Rules,private emit:Emit,private uuid:()=>string,private digest:(s:string)=>string,private random:()=>number,now=Date.now()){
    this.matchId=uuid();this.lastTouched=now;this.vision=rules.vision??'fog'
  }
  join(side:Side,name:string,token:string,now:number){
    if(this.seats[side])throw Error('房间已满')
    this.seats[side]={name:name.trim().slice(0,20)||'传奇队 '+side,lineup:[],connected:true,ai:false,ready:false,speed:1,rematch:false}
    this.tokens[side]=token;this.lastTouched=now
    this.emit(side,{type:'WELCOME',code:this.code,side,token,poolVersion:POOL_VERSION});this.broadcast(now)
  }
  resume(side:Side,now:number){
    const seat=this.seats[side];if(!seat||seat.ai||this.disconnected[side]===undefined||now-this.disconnected[side]!>60000)throw Error('重连已失效')
    seat.connected=true;delete this.disconnected[side];delete this.sentFrames[side];delete this.sentMeta[side]
    if(!this.blocked()&&this.pauseStarted){this.deadline+=this.deadline?now-this.pauseStarted:0;this.pauseStarted=0}
    this.lastTouched=now
    this.emit(side,{type:'WELCOME',code:this.code,side,token:this.tokens[side]!,poolVersion:POOL_VERSION})
    this.broadcast(now);if(this.sim)this.emitSnapshot(this.sim.getSnapshot(),now,true)
  }
  leave(side:Side,now:number){
    const seat=this.seats[side];if(!seat||!seat.connected)return
    seat.connected=false;this.disconnected[side]=now;this.rejectVision(now);this.pauseStarted ||= now;this.lastTouched=now;this.broadcast(now);if(this.sim)this.emitSnapshot(this.sim.getSnapshot(),now,true)
  }
  private blocked(){return sides.some(s=>this.seats[s]&&!this.seats[s]!.connected&&!this.seats[s]!.ai)}
  state(side:Side,now:number):RoomState{
    const bp=this.bp
    const dc=sides.find(s=>this.disconnected[s]!==undefined&&!this.seats[s]?.ai)
    return {code:this.code,matchId:this.matchId,stage:this.stage,rules:this.rules,seats:this.seats,deadline:this.deadline,now,commandEpoch:this.commandEpoch,vision:this.vision,visionProposal:this.proposal,visionCooldownUntil:this.visionCooldown[side],
      ...(bp?{bp:{steps:bp.steps,currentStepIndex:bp.currentStepIndex,availableMaps:bp.availableMaps,deciderPool:bp.deciderPool,pickedMaps:bp.pickedMaps,vetoLog:bp.vetoLog,completed:bp.completed}}:{}),
      teams:this.teams,versions:this.versions,bonds:this.bonds,timeouts:this.timeouts,timeoutSide:this.timeoutSide,speed:this.speed,
      disconnected:dc?{side:dc,deadline:this.disconnected[dc]!+60000}:undefined,result:this.result,intent:this.intents[side],side}
  }
  broadcast(now:number){this.lastStateAt=now;for(const s of sides)if(this.seats[s]?.connected){
    const state=this.state(s,now),key=this.teams?this.matchId:'lobby:'+this.matchId
    if(this.sentMeta[s]===key){const {teams,versions,bonds,...rest}=state;this.emit(s,{type:'STATE',state:rest})}
    else {this.sentMeta[s]=key;this.emit(s,{type:'STATE',state})}
  }}
  private rejectVision(now:number){if(this.proposal){this.visionCooldown[this.proposal.by]=now+30000;this.proposal=undefined}}
  private changeVision(side:Side,msg:Record<string,unknown>,now:number){
    if(!['BUY','LIVE','TIMEOUT'].includes(this.stage)||this.blocked()||this.seats[other(side)]?.ai)throw Error('当前不能申请视野切换')
    if(this.proposal&&now>=this.proposal.deadline){this.rejectVision(now);this.broadcast(now)}
    if(msg.type==='VISION_PROPOSE'){
      if(this.proposal||now<this.visionCooldown[side]||(msg.mode!=='fog'&&msg.mode!=='observer')||msg.mode===this.vision)throw Error('已有申请或冷却中')
      this.proposal={id:++this.proposalSeq,by:side,mode:msg.mode,deadline:now+15000}
    }else{
      const p=this.proposal;if(!p||p.by===side||p.id!==msg.id||typeof msg.accept!=='boolean')throw Error('申请无效或已过期')
      if(msg.accept){this.vision=p.mode;this.proposal=undefined;this.sentFrames={};for(const v of Object.values(this.views))v.clear();this.broadcast(now);this.snapshot(now,true);return}
      this.rejectVision(now)
    }
    this.broadcast(now)
  }
  private sendFrame(side:Side,frame:WireFrame,map:SimulationSnapshot['map'],now:number){
    const own=this.intents[side]
    const projected=this.views[side].project({...frame,controlledSide:side,teamTactic:own.tactic,coachBuyOrder:own.buy,nextRoundBuyOrder:own.buy,
      timeout:{...frame.timeout,unavailable:this.timeouts[side]<=0||!!(side==='A'?frame.timeout.teamABuff:frame.timeout.teamBBuff)}},map,side,this.vision,now,this.stage==='BUY'||(this.stage==='TIMEOUT'&&this.priorStage==='BUY'))
    const current=compact(projected),prev=this.sentFrames[side]
    if(!prev||prev.matchId!==current.matchId||prev.mapId!==current.mapId||prev.phase!==current.phase||prev.vision!==current.vision||prev.round.roundNumber!==current.round.roundNumber||current.phase==='MATCH_END')this.emit(side,{type:'FRAME',frame:current})
    else{const delta=diff(prev,current);if(delta)this.emit(side,{type:'FRAME_DELTA',base:prev.seq,seq:current.seq,delta})}
    this.sentFrames[side]=current
  }
  private snapshot(now:number,force=false){
    if(!this.sim)return
    const s=this.sim.getSnapshot()
    if(this.stage==='LIVE'){
      const key=s.bo3.currentMapIndex+':'+s.round.roundNumber
      if(s.phase==='ROUND_END' || s.phase==='MATCH_END'){
        const last=s.round.roundHistory[s.round.roundHistory.length-1]
        if(last && this.roundKey!==key){this.roundKey=key;this.ledger.push({map:s.bo3.currentMapIndex,round:last.roundNumber,winner:last.winnerSide,score:[s.teamARounds,s.teamBRounds],economy:[s.round.teamAEconomy,s.round.teamBEconomy],stats:s.seriesTotals.map(p=>[p.playerId,p.kills,p.deaths,p.assists,p.damageDealt,p.roundsPlayed])})}
      }
      if(s.phase==='MATCH_END'){this.finish(s.bo3.teamAMapsWon>s.bo3.teamBMapsWon?'A':'B',false,now,s);return}
      if(s.phase==='BUY_PHASE'){this.beginBuy(now,s);force=true}
    }
    this.emitSnapshot(s,now,force)
  }
  private emitSnapshot(s:SimulationSnapshot,now:number,force=false){
    if(!force&&now-this.lastFrameAt<80)return
    this.lastFrameAt=now
    const {map,teamA,teamB,playersById,...rest}=s
    const frame:WireFrame={...rest,mapId:map.id,seq:++this.seq,cues:this.cues.splice(0),simSpeed:this.speed,
      paused:this.stage==='TIMEOUT'||this.blocked(),heatmapPoints:s.phase==='MATCH_END'?s.heatmapPoints:[],
      timeout:{...s.timeout,teamATimeoutsLeft:this.timeouts.A,teamBTimeoutsLeft:this.timeouts.B,remainingPauseSec:this.stage==='TIMEOUT'?Math.max(0,(this.deadline-now)/1000):0},
      round:{...s.round,...(this.stage==='BUY'?{buyPhaseRemainingSec:Math.max(0,(this.deadline-now)/1000),phaseTimeRemainingSec:Math.max(0,(this.deadline-now)/1000)}:{})}}
    this.lastFrame=frame
    for(const side of sides)if(this.seats[side]?.connected)this.sendFrame(side,frame,map,now)
  }
  private beginBP(now:number){
    const a=buildSide(this.matchId,'A',this.seats.A!.lineup,this.seats.A!.name),b=buildSide(this.matchId,'B',this.seats.B!.lineup,this.seats.B!.name)
    a.team.shortName='A · '+this.seats.A!.name.slice(0,8);b.team.shortName='B · '+this.seats.B!.name.slice(0,8)
    this.teams={teamA:a.team,teamB:b.team};this.versions={...a.versions,...b.versions};this.bonds={A:a.active,B:b.active}
    this.bp=createInitialBPVetoState({bestOf:this.rules.bestOf,teamA:a.team,teamB:b.team,vetoFirstSide:this.random()<.5?'A':'B'})
    this.stage='BP';this.deadline=now+this.rules.bpSeconds*1000;this.broadcast(now)
  }
  private advanceBP(action:{mapId?:MapId;stance?:TacticalStance},now:number){
    this.bp=applyBPVetoAction(this.bp!,action)
    if(!this.bp.completed){this.deadline=now+this.rules.bpSeconds*1000;this.broadcast(now);return}
    const mapDrafts=buildAutoMatchDrafts(this.bp)
    this.sim=new MatchSimulator({matchId:this.matchId,teamA:this.teams!.teamA,teamB:this.teams!.teamB,bestOf:this.rules.bestOf,mapOrder:mapDrafts.map(m=>m.mapId),mapDrafts,neutralMorale:true,seed:this.matchId,controlledSide:'A',buyPhaseDurationSec:10,roundEndDurationSec:2.8})
    this.sim.setAutoCoachTimeout(false);this.beginBuy(now,this.sim.getSnapshot());this.snapshot(now,true)
  }
  private beginBuy(now:number,s:SimulationSnapshot){
    if(this.lastFrame&&this.lastFrame.bo3.currentMapIndex!==s.bo3.currentMapIndex){this.timeouts={A:2,B:2};this.pendingBuy={A:'AUTO',B:'AUTO'}}
    this.commandEpoch++;this.stage='BUY';this.deadline=now+10000
    for(const side of sides){this.seats[side]!.ready=this.seats[side]!.ai;this.intents[side]={...defaultIntent(),buy:this.pendingBuy[side]};this.pendingBuy[side]='AUTO'}
    this.broadcast(now)
  }
  private startRound(now:number){
    if(!this.sim)return
    for(const side of sides){const intent=this.intents[side];this.sim.setCoachBuyOrder(side,intent.buy);if(intent.tactic!=='DEFAULT')this.sim.setTeamTactic(side,intent.tactic)}
    this.sim.skipBuyPhase();this.commandEpoch++;this.stage='LIVE';this.deadline=0;this.broadcast(now);this.snapshot(now,true)
  }
  private endTimeout(now:number){
    const side=this.timeoutSide!;this.sim!.applyTimeoutBuff(side,this.intents[side].buff)
    this.commandEpoch++;this.timeoutSide=undefined;this.stage=this.priorStage;this.deadline=this.stage==='BUY'?now+Math.max(2000,this.pausedBuyMs):0
    if(this.stage==='LIVE')for(const s of sides){this.pendingBuy[s]=this.intents[s].buy;this.sim!.setCoachBuyOrder(s,this.intents[s].buy);if(this.intents[s].tactic!=='DEFAULT')this.sim!.setTeamTactic(s,this.intents[s].tactic)}
    for(const s of sides)this.seats[s]!.ready=this.seats[s]!.ai
    this.broadcast(now);this.snapshot(now,true)
  }
  private finish(winner:Side,forfeit:boolean,now:number,s=this.sim?.getSnapshot()){
    this.rejectVision(now);this.stage='FINISHED';this.deadline=0;this.lastTouched=now
    const score:[number,number]=s?[s.bo3.teamAMapsWon,s.bo3.teamBMapsWon]:[0,0]
    this.result={winner,forfeit,score,rounds:this.ledger,digest:this.digest(JSON.stringify({match:this.matchId,winner,forfeit,score,rounds:this.ledger,final:s?.seriesTotals??[]}))}
    this.broadcast(now);if(s&&!forfeit)this.emitSnapshot(s,now,true)
  }
  private reset(now:number){
    this.proposal=undefined;this.visionCooldown={A:0,B:0};this.sentFrames={};this.sentMeta={};for(const v of Object.values(this.views))v.clear();this.matchId=this.uuid();this.sim=undefined;this.bp=undefined;this.lastFrame=undefined;this.seq=0;this.result=undefined;this.ledger=[];this.roundKey='';this.observedKey='';this.cues=[];this.timeouts={A:2,B:2};this.pendingBuy={A:'AUTO',B:'AUTO'};this.speed=1
    for(const side of sides){const p=this.seats[side]!;p.ready=false;p.rematch=false;p.speed=1}
    this.beginBP(now)
  }
  command(side:Side,msg:Record<string,unknown>,now:number){
    const seat=this.seats[side];if(!seat||!seat.connected||seat.ai)throw Error('席位失效')
    this.lastTouched=now
    if(msg.type==='VISION_PROPOSE'||msg.type==='VISION_RESPOND'){this.changeVision(side,msg,now);return}
    if(msg.type==='PING'){this.emit(side,{type:'PONG'});return}
    if(msg.type==='EMOTE'){if(typeof msg.text!=='string'||!(emotes as readonly string[]).includes(msg.text))throw Error('无效快捷互动');for(const s of sides)if(this.seats[s]?.connected)this.emit(s,{type:'EMOTE',side,text:msg.text});return}
    if(msg.type==='DISCONNECT_DECISION'){
      const foe=other(side);if(this.disconnected[foe]===undefined||now-this.disconnected[foe]!<60000)throw Error('对手仍在重连保护期')
      if(msg.action==='win'){this.finish(side,true,now);return}
      if(msg.action!=='ai'||!this.seats[foe]||this.stage==='LOBBY')throw Error('不能接管当前房间')
      this.seats[foe]!.ai=true;this.seats[foe]!.ready=true;delete this.disconnected[foe];if(this.pauseStarted){if(this.deadline)this.deadline+=now-this.pauseStarted;this.pauseStarted=0}this.broadcast(now);return
    }
    if(['INTENT','ROUND_READY','TIMEOUT'].includes(String(msg.type))&&msg.epoch!==this.commandEpoch)throw Error('回合状态已更新，请重试')
    if(this.blocked())throw Error('等待对手重连')
    if(msg.type==='LINEUP'&&this.stage==='LOBBY'){
      const rental=msg.rental==='fair'||msg.rental==='peak'?msg.rental:undefined
      const ids=rental?[...rentals[rental]]:msg.ids
      const issue=lineupIssue(ids,this.rules.fair);if(issue)throw Error(issue)
      seat.lineup=[...(ids as string[])];seat.rental=rental;seat.ready=false
    } else if(msg.type==='READY'&&this.stage==='LOBBY'){
      const issue=lineupIssue(seat.lineup,this.rules.fair);if(issue)throw Error(issue)
      seat.ready=true;if(sides.every(s=>this.seats[s]?.ready)){this.beginBP(now);return}
    } else if(msg.type==='BP_ACTION'&&this.stage==='BP'){
      const step=this.bp!.steps[this.bp!.currentStepIndex]!
      if(step.actor!==side||msg.step!==this.bp!.currentStepIndex||now>=this.deadline)throw Error('不是当前BP操作窗口')
      if(step.kind==='SIDE'&&msg.stance!=='ATTACK'&&msg.stance!=='DEFEND')throw Error('无效选边')
        if(step.kind!=='SIDE'&&!(step.kind.startsWith('DECIDER')?this.bp!.deciderPool:this.bp!.availableMaps).includes(msg.mapId as MapId))throw Error('无效地图')
        this.advanceBP({mapId:msg.mapId as MapId,stance:msg.stance as TacticalStance},now);return
    } else if(msg.type==='INTENT'&&(this.stage==='BUY'||this.stage==='TIMEOUT')){
      if(!validIntent(msg.intent))throw Error('战术或经济指令无效')
      this.intents[side]={...msg.intent};seat.ready=false
      this.broadcast(now);return
    } else if(msg.type==='ROUND_READY'&&(this.stage==='BUY'||this.stage==='TIMEOUT')){
      seat.ready=true
      if(sides.every(s=>this.seats[s]?.ready)){if(this.stage==='BUY')this.startRound(now);else this.endTimeout(now);return}
    } else if(msg.type==='TIMEOUT'&&(this.stage==='BUY'||this.stage==='LIVE')){
      if(!this.timeouts[side]||!this.sim?.requestTacticalTimeout(side))throw Error('暂停不可用或已有暂停加成')
      this.timeouts[side]--;this.priorStage=this.stage;this.pausedBuyMs=this.stage==='BUY'?Math.max(0,this.deadline-now):0
      this.commandEpoch++;this.stage='TIMEOUT';this.timeoutSide=side;this.deadline=now+30000
      for(const s of sides)this.seats[s]!.ready=this.seats[s]!.ai
      this.snapshot(now,true)
    } else if(msg.type==='SPEED_VOTE'&&(msg.speed===1||msg.speed===2)){
      seat.speed=msg.speed;this.speed=Math.min(this.seats.A?.speed??1,this.seats.B?.speed??1) as 1|2
    } else if(msg.type==='REMATCH'&&this.stage==='FINISHED'){
      seat.rematch=true;if(sides.every(s=>this.seats[s]?.rematch)&&!sides.some(s=>this.seats[s]?.ai)){this.reset(now);return}
    } else throw Error('此阶段不可操作')
    this.broadcast(now)
  }
  tick(now:number,steps=1){
    if(this.proposal&&now>=this.proposal.deadline){this.rejectVision(now);this.broadcast(now)}
    if(this.blocked()){if(now-this.lastStateAt>=1000)this.broadcast(now);return}
    if(this.stage==='BP'&&this.bp){
      const step=this.bp.steps[this.bp.currentStepIndex]!
      if(now>=this.deadline||this.seats[step.actor]?.ai){
        const candidates=step.kind.startsWith('DECIDER')?this.bp.deciderPool:this.bp.availableMaps
        this.advanceBP(step.kind==='SIDE'?{stance:this.random()<.5?'ATTACK':'DEFEND'}:{mapId:candidates[Math.floor(this.random()*candidates.length)]},now)
      }
    } else if(this.stage==='BUY'&&now>=this.deadline)this.startRound(now)
    else if(this.stage==='TIMEOUT'&&now>=this.deadline)this.endTimeout(now)
    if(this.stage==='LIVE'&&this.sim){
      for(let i=0;i<steps*this.speed&&this.stage==='LIVE';i++){
        let event=false
        this.sim.step(FIXED_DT,obs=>{
          const k=[obs.phase,obs.bo3.currentMapIndex,obs.round.roundNumber,obs.killFeed[0]?.id,obs.activeUtilities.map(u=>u.id).join(','),obs.round.spikePlanted,!!obs.round.defusingPlayerId].join('|')
          if(k!==this.observedKey){event=true;this.observedKey=k}
        })
        const cues=this.sim.consumeAudioCues();this.cues.push(...cues)
        if(event||cues.some(c=>c.type!=='SHOT'&&c.type!=='HEADSHOT')||now-this.lastFrameAt>=80)this.snapshot(now,event||cues.some(c=>c.type!=='SHOT'&&c.type!=='HEADSHOT'))
      }
    }
    if((this.stage==='BUY'||this.stage==='TIMEOUT')&&now-this.lastStateAt>=250){this.lastStateAt=now;this.broadcast(now);this.snapshot(now,true)}
  }
}
