import type { ReplayObservation } from '../engine/HighlightRecorder'
import type { KillFeedEvent, TeamSide, Bo3ProgressState } from '../types'
import type { Cup } from './cup'
import { edition } from './development'

type Frame=Pick<ReplayObservation,'matchId'|'round'|'players'|'killFeed'|'phase'|'lastRoundBanner'|'teamARounds'|'teamBRounds'> & {
  bo3:ReplayObservation['bo3'] & Partial<Bo3ProgressState>
}
type BroadcastSource='live'|'replay'|'skip'
export type Spotlight={key:string,card:string,player:string,rank:1|2|3|4,expires:number}

// 仅消费实时固定步。队伍归属固定，不随攻守方轮换。界面只需要一个当前横幅。
export function spotlightFeed(match:Cup['match'],side:TeamSide='A'){
  let round='',current:Spotlight|undefined
  const seen=new Set<string>(),kills=new Map<string,number>()
  let lone='',revived=false
  function show(player:string,rank:Spotlight['rank'],now:number){
    if(current && current.rank>=rank)return
    const key=round+'-'+player
    current={key,card:match.versions[player]!,player,rank,expires:current?.key===key?current.expires:now+2000}
  }
  function record(k:KillFeedEvent,frame:Frame,now:number){
    if(k.roundNumber!==frame.round.roundNumber || seen.has(k.id))return
    seen.add(k.id)
    const card=match.versions[k.killerId]
    if(!card || edition(card)?.grade!=='S' || k.killerSide!==side || k.victimSide===side ||
      !frame.players.some(p=>p.playerId===k.killerId && p.teamSide===side) ||
      !frame.players.some(p=>p.playerId===k.victimId && p.teamSide===k.victimSide))return
    const n=(kills.get(k.killerId)||0)+1
    kills.set(k.killerId,n)
    if((n===1 && !k.isFirstBlood) || n>3)return
    show(k.killerId,n as 1|2|3,now)
  }
  return (frame:Frame,now:number,source:BroadcastSource)=>{
    if(frame.matchId!==match.id || source==='replay')return
    const id=[match.id,frame.bo3.currentMapIndex,frame.round.roundNumber].join('/')
    if(round!==id){
      round=id
      current=undefined
      lone=''
      revived=false
      seen.clear()
      kills.clear()
    }
    if(source==='skip' || (current && current.expires<=now))current=undefined
    for(let i=frame.killFeed.length-1;i>=0;i--){
      const k=frame.killFeed[i]!
      if(source==='skip')seen.add(k.id)
      else record(k,frame,now)
    }
    if(source==='skip'){lone='';kills.clear();return}
    const alive=frame.players.filter(p=>p.alive)
    const own=alive.filter(p=>p.teamSide===side)
    const solo=own[0]?.playerId
    if(lone && (own.length>1 || (solo && solo!==lone)))revived=true
    if(!lone && solo && own.length===1 && alive.length>=3 &&
      edition(match.versions[solo]!)?.grade==='S')lone=solo
    if(lone && !revived && frame.phase==='ROUND_END' &&
      frame.lastRoundBanner?.roundNumber===frame.round.roundNumber && frame.lastRoundBanner.winnerSide===side){
      show(lone,4,now)
      lone=''
    }
    return current
  }
}

// 依据固定队的系列胜图数判断赛点，BO1 不把首图当成决胜图。
export function morale(frame:Frame,bestOf:1|3|5){
  if(frame.phase!=='BUY_PHASE')return
  if(bestOf>1 && frame.bo3.currentMapIndex===bestOf-1 && frame.round.roundNumber===1)return '决胜图'
  const needed=Math.ceil(bestOf/2)
  if((bestOf===1 || frame.bo3.teamAMapsWon===needed-1) && frame.teamARounds>=12 && frame.teamARounds>frame.teamBRounds)return '赛点'
}
