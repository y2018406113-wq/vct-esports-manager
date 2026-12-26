import { checkLineOfSight } from '../../engine/Navigation'
import type { SimulationSnapshot } from '../../engine/SimulationLoop'
import type { LivePlayerState, Point2D, ActiveUtilityInstance } from '../../types'
import type { Side, VisionMode, WireFrame } from './model'

type Seen={position:Point2D;at:number}
const near=(a:Point2D,b:Point2D,r:number)=>Math.hypot(a.x-b.x,a.y-b.y)<=r
const publicEffects=new Set(['smoke','wall','molly','blast','slow'])
export class SeatVision {
 private seen=new Map<string,Seen>()
 private round=''
 private credits=0
 clear(){this.seen.clear();this.round=''}
 project(f:WireFrame,map:SimulationSnapshot['map'],side:Side,mode:VisionMode,now:number,buying:boolean):WireFrame{
  const round=f.mapId+':'+f.bo3.currentMapIndex+':'+f.round.roundNumber
  const own=f.players.filter(p=>p.teamSide===side),foe=f.players.filter(p=>p.teamSide!==side),living=own.filter(p=>p.alive)
  if(this.round!==round){this.round=round;this.seen.clear();this.credits=foe.reduce((n,p)=>n+(p.buyDetail?.startingCredits??p.credits),0)}
  const finished=f.phase==='ROUND_END'||f.phase==='MATCH_END'
  const visiblePoint=(point:Point2D)=>!buying&&living.some(p=>{
    if((p.blindTimer??0)>0)return false
    const d=Math.atan2(point.y-p.position.y,point.x-p.position.x)-p.facingRad
    return (near(point,p.position,85)||Math.abs(Math.atan2(Math.sin(d),Math.cos(d)))<=Math.PI*.48)&&checkLineOfSight(map,p.position,point,f.activeUtilities)==='clear'
  })
  const exposed=(p:LivePlayerState)=>p.alive&&!buying&&living.length>0&&((p.revealedTimer??0)>0||visiblePoint(p.position)||f.tracers.some(t=>near(t.from,p.position,4)&&living.some(a=>near(t.to,a.position,22)&&checkLineOfSight(map,a.position,p.position,f.activeUtilities)==='clear')))
  // Observer is consensual, but the other seat's uncommitted instructions are never transmitted.
  if(mode==='observer'||finished){this.seen.clear();return {...f,vision:mode,lastKnown:[],...(mode==='fog'?{povPlayerId:own.find(p=>p.alive)?.playerId??own[0]?.playerId??null,manualPovOverride:false}:{})}}
  const seen=new Set(foe.filter(exposed).map(p=>p.playerId)),allowed=new Set([...own.map(p=>p.playerId),...seen])
  for(const p of foe){if(seen.has(p.playerId))this.seen.set(p.playerId,{position:{...p.position},at:now});if(!p.alive||buying)this.seen.delete(p.playerId)}
  const lastKnown:NonNullable<WireFrame['lastKnown']>=[]
  for(const [id,k] of this.seen){if(now-k.at>=1500)this.seen.delete(id);else if(!seen.has(id))lastKnown.push({id,x:k.position.x,y:k.position.y,remaining:(1500-(now-k.at))/1000})}
  const players=[...own,...foe.filter(p=>seen.has(p.playerId)).map(p=>{
    const {buyDetail,aiState,intentLabel,duelAgainst,utilityCharges,ledgeJump,...rest}=p
    return {...rest,microCommand:'AUTO' as const,credits:0}
  })]
  const publicPoint=(point:Point2D)=>visiblePoint(point)||living.some(p=>near(p.position,point,4))||foe.some(p=>seen.has(p.playerId)&&near(p.position,point,4))
  const publicUtility=(u:ActiveUtilityInstance)=>own.some(p=>p.playerId===u.ownerPlayerId)||(!buying&&!(u.windupSec??0)&&(publicEffects.has(u.utilityType)||publicPoint(u.position)))
  const r=f.round,ownAttack=r.attackingSide===side,canPlant=ownAttack||!!(r.plantingPlayerId&&seen.has(r.plantingPlayerId)),canDefuse=!!(r.defusingPlayerId&&allowed.has(r.defusingPlayerId))
  // Explicit allowlist for the round: no tactical plan, hidden equipment or
  // hidden objective coordinate. Only pre-buy cash is exposed separately.
  const safeRound:WireFrame['round']={roundNumber:r.roundNumber,half:r.half,attackingSide:r.attackingSide,phaseTimeRemainingSec:r.phaseTimeRemainingSec,roundElapsedSec:r.roundElapsedSec,spikePlanted:r.spikePlanted,spikeSite:r.spikePlanted||canPlant?r.spikeSite:null,spikePosition:r.spikePlanted||ownAttack?r.spikePosition:null,spikeTimerSec:r.spikePlanted?r.spikeTimerSec:0,winProbabilityTeamA:.5,tacticalPhase:buying?'BUY':r.spikePlanted?'POST_PLANT':undefined,roundHistory:r.roundHistory.map(({reviewRow,strategy,attackSite,splitMainCount,savedWeapons,postRoundPickups,...publicResult})=>publicResult),
  ...(canPlant?{plantingProgress:r.plantingProgress,plantingPlayerId:r.plantingPlayerId}:{}),...(canDefuse?{defuseProgress:r.defuseProgress,defusingPlayerId:r.defusingPlayerId,isFakeDefuse:r.isFakeDefuse}:{}),spikeHalfDefused:r.spikeHalfDefused,
  ...(side==='A'?{teamAEconomy:r.teamAEconomy}:{teamBEconomy:r.teamBEconomy}),sideSwapBanner:r.sideSwapBanner,buyPhaseRemainingSec:r.buyPhaseRemainingSec,buyPhaseTotalSec:r.buyPhaseTotalSec,weaponRecoveryRemainingSec:r.weaponRecoveryRemainingSec,barrierDropBanner:r.barrierDropBanner}
  // Don't spread the source frame here. New omniscient fields must opt in.
  return {matchId:f.matchId,mapId:f.mapId,seq:f.seq,vision:mode,lastKnown,opponentStartCredits:this.credits,controlledSide:side,initialAttackingSide:f.initialAttackingSide,phase:f.phase,simSpeed:f.simSpeed,paused:f.paused,povPlayerId:own.find(p=>p.alive)?.playerId??own[0]?.playerId??null,manualPovOverride:false,coachBuyOrder:f.coachBuyOrder,nextRoundBuyOrder:f.nextRoundBuyOrder,teamTactic:f.teamTactic,timeout:{teamATimeoutsLeft:f.timeout.teamATimeoutsLeft,teamBTimeoutsLeft:f.timeout.teamBTimeoutsLeft,activeTimeoutTeam:f.timeout.activeTimeoutTeam,selectedBuff:f.timeout.activeTimeoutTeam===side?f.timeout.selectedBuff:null,remainingPauseSec:f.timeout.remainingPauseSec,...(side==='A'?{teamABuff:f.timeout.teamABuff}:{teamBBuff:f.timeout.teamBBuff})},tacticalMarkers:f.tacticalMarkers.filter(m=>m.teamSide===side),bo3:f.bo3,round:safeRound,teamARounds:f.teamARounds,teamBRounds:f.teamBRounds,players,activeUtilities:f.activeUtilities.filter(publicUtility),droppedWeapons:buying?[]:f.droppedWeapons.filter(d=>d.ownerSide===side||publicPoint(d.position)),killFeed:f.killFeed.map(({killPosition,victimPosition,...publicKill})=>publicKill),commentaryFeed:[],abilityHighlights:f.abilityHighlights?.filter(h=>allowed.has(h.playerId)),ultimateCasts:f.ultimateCasts?.filter(u=>allowed.has(u.playerId)&&publicPoint(u.position)),tracers:f.tracers.filter(t=>publicPoint(t.from)&&publicPoint(t.to)),damagePopups:f.damagePopups.filter(d=>publicPoint(d.position)),presentation:{roundSec:f.presentation?.roundSec??r.roundElapsedSec??0,positionCuts:{},warnings:[]},telestratorRoutes:[],lastRoundBanner:f.lastRoundBanner,seriesTotals:f.seriesTotals,mapScoreRecords:f.mapScoreRecords,heatmapPoints:[],cues:f.cues.filter(c=>['SPIKE_PLANTED','BARRIERS_DOWN','ROUND_WIN','CROWD_CHEER'].includes(c.type))}
 }
}
