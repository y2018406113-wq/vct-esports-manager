import type { ReplayObservation } from '../engine/HighlightRecorder'
import type { KillFeedEvent, TeamSide } from '../types'
import type { Cup } from './cup'
import { cards } from './pool'

type Frame=Pick<ReplayObservation,'matchId'|'bo3'|'round'|'players'|'killFeed'>
type BroadcastSource='live'|'replay'|'skip'
type Spotlight={key:string,card:string,player:string,rank:1|2|3,expires:number}

// 仅消费实时固定步。队伍归属固定，不随攻守方轮换。界面只需要一个当前横幅。
export function spotlightFeed(match:Cup['match'],side:TeamSide='A'){
  let round='',current:Spotlight|undefined
  const seen=new Set<string>(),kills=new Map<string,number>()
  function record(k:KillFeedEvent,frame:Frame,now:number){
    if(k.roundNumber!==frame.round.roundNumber || seen.has(k.id))return
    seen.add(k.id)
    const card=match.versions[k.killerId]
    if(!card || cards[card]?.grade!=='S' || k.killerSide!==side || k.victimSide===side ||
      !frame.players.some(p=>p.playerId===k.killerId && p.teamSide===side) ||
      !frame.players.some(p=>p.playerId===k.victimId && p.teamSide===k.victimSide))return
    const n=(kills.get(k.killerId)||0)+1
    kills.set(k.killerId,n)
    if((n===1 && !k.isFirstBlood) || n>3)return
    const key=round+'-'+k.killerId
    if(current && current.rank>=n)return
    current={key,card,player:k.killerId,rank:n as Spotlight['rank'],expires:current?.key===key?current.expires:now+2000}
  }
  return (frame:Frame,now:number,source:BroadcastSource)=>{
    if(frame.matchId!==match.id || source==='replay')return
    const id=[match.id,frame.bo3.currentMapIndex,frame.round.roundNumber].join('/')
    if(round!==id){
      round=id
      current=undefined
      seen.clear()
      kills.clear()
    }
    if(source==='skip' || (current && current.expires<=now))current=undefined
    for(let i=frame.killFeed.length-1;i>=0;i--){
      const k=frame.killFeed[i]!
      if(source==='skip')seen.add(k.id)
      else record(k,frame,now)
    }
    return current
  }
}
