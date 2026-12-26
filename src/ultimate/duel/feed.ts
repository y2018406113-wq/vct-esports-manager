import { MAPS_BY_ID } from '../../data/maps'
import type { SimulationSnapshot, SimAudioCue } from '../../engine/SimulationLoop'
import type { RoomState, WireFrame } from './model'

type Publish=(snapshot:SimulationSnapshot,cues:SimAudioCue[])=>void
// Presentation-only interpolation: no random generator or match engine on the client.
export class FrameFeed {
  private listener?:Publish
  private from?:SimulationSnapshot
  private target?:SimulationSnapshot
  private rendered?:SimulationSnapshot
  private start=0
  private duration=83
  private request=0
  private seq=0
  private match=''
  private at=0
  snapshot(){return this.target}
  accept(raw:WireFrame,state:RoomState){
    if(!state.teams||raw.matchId!==state.matchId)return
    if(this.match!==raw.matchId){this.match=raw.matchId;this.seq=0;this.target=undefined;this.rendered=undefined;this.at=0}
    if(raw.seq<=this.seq)return
    this.seq=raw.seq
    const {mapId,seq,cues,...rest}=raw
    const next:SimulationSnapshot={...rest,...state.teams,map:MAPS_BY_ID[mapId],playersById:Object.fromEntries(raw.players.map(p=>[p.playerId,p])),activeUtilities:[...raw.activeUtilities,...(raw.lastKnown??[]).map(k=>({id:'last-known:'+k.id,ownerPlayerId:k.id,agentId:'',utilityType:'last-known',position:{x:k.x,y:k.y},radius:12,remainingSec:k.remaining,totalSec:1.5,label:'最后已知'}))]}
    if(this.target?.vision!==next.vision){this.from=undefined;this.rendered=undefined;this.target=undefined}
    const t=performance.now()
    this.duration=Math.max(30,Math.min(130,this.at?t-this.at:83));this.at=t
    this.from=this.rendered??this.target;this.target=next;this.start=t
    if(this.request)cancelAnimationFrame(this.request)
    this.draw(t,cues)
  }
  private draw=(t:number,cues:SimAudioCue[]=[])=>{
    this.request=0;if(!this.target)return
    const a=this.from,b=this.target
    const continuous=a&&!a.paused&&!b.paused&&a.phase===b.phase&&a.vision===b.vision&&a.round.roundNumber===b.round.roundNumber&&a.bo3.currentMapIndex===b.bo3.currentMapIndex
    const ratio=continuous?Math.min(1,Math.max(0,(t-this.start)/this.duration)):1
    const players=ratio<1&&a?b.players.map(p=>{
      const old=a.playersById[p.playerId];if(!old||!old.alive||!p.alive||Math.hypot(p.position.x-old.position.x,p.position.y-old.position.y)>150)return p
      return {...p,position:{x:old.position.x+(p.position.x-old.position.x)*ratio,y:old.position.y+(p.position.y-old.position.y)*ratio}}
    }):b.players
    const snap=players===b.players?b:{...b,players,playersById:Object.fromEntries(players.map(p=>[p.playerId,p]))}
    this.rendered=snap;this.listener?.(snap,cues)
    if(ratio<1&&this.listener)this.request=requestAnimationFrame(n=>this.draw(n))
  }
  subscribe=(publish:Publish)=>{
    this.listener=publish;if(this.target)publish(this.target,[])
    return ()=>{if(this.listener===publish)this.listener=undefined;if(this.request)cancelAnimationFrame(this.request);this.request=0}
  }
  dispose(){if(this.request)cancelAnimationFrame(this.request);this.request=0;this.listener=undefined}
}
