import { expect,it } from 'vitest'
import { autoCompleteBPVeto,buildAutoMatchDrafts,createInitialBPVetoState } from '../engine/BPEngine'
import { MatchSimulator } from '../engine/SimulationLoop'
import type { KillFeedEvent } from '../types'
import { activeBonds,bonds,buildUltimateTeamMatchPayload,initial } from './club'
import { attributes,buildSide,signature } from './roster'
import { cards,pool } from './pool'
import { spotlightFeed } from './events'

const edg=bonds[0]!.ids
const home=buildSide('run-one','A',edg,'梦之队')
const away=buildSide('run-one','B',edg,'镜像')
const pair={teamA:home.team,teamB:away.team}
const match={...pair,id:'run-one',versions:{...home.versions,...away.versions},firstBan:'A' as const}
const ids=Object.keys(match.versions)
const init={...pair,matchId:match.id,bestOf:1 as const}

it('六十个版本有唯一词条，冻结出场数据并拒绝缺卡和跨版同人',()=>{
  expect([...signature.keys()].sort()).toEqual(Object.keys(cards).sort())
  const club={...initial(),squad:[...edg],owned:Object.fromEntries(pool.map(p=>[p.id,1]))}
  const lock=buildUltimateTeamMatchPayload(club)!
  expect(Object.isFrozen(lock.lineup[0])).toBe(true)
  expect(buildUltimateTeamMatchPayload({...club,owned:{}})).toBeNull()
  club.squad[1]='23东京ZmjjKK'
  expect(buildUltimateTeamMatchPayload(club)).toBeNull()
  expect(lock.lineup.map(p=>p.id)).toEqual(edg)
})

it('六组按版本生效，双搭档不重复，单项上限和镜像双方一致',()=>{
  const groups=[...bonds.slice(0,5).map(b=>b.ids),['Life','whzy','Dep','FengF','mada']]
  groups.forEach((ids,i)=>{
    const active=activeBonds(ids)
    expect(active).toContain(bonds[i]!.name)
    const rows=ids.map(id=>cards[id]!)
    expect(rows.some(c=>JSON.stringify(attributes(c,active))!==JSON.stringify(attributes(c,[])))).toBe(true)
    for(const c of rows){
      const grade=attributes(c,active)
      expect(Math.max(...Object.values(grade))).toBeLessThanOrEqual(Math.min(c.ovr+5,99))
      expect(attributes(c,[...active,...active])).toEqual(grade)
    }
  })
  expect(attributes(cards['23东京ZmjjKK']!,activeBonds(groups[4]!)).gameSense).toBe(97)
  expect(home.team.roster.map(p=>p.aim)).toEqual(away.team.roster.map(p=>p.aim))
})

it.each([1,3,5] as const)('原生 BO%i 禁选和地图数量正确',bestOf=>{
  const veto=autoCompleteBPVeto(createInitialBPVetoState({...pair,bestOf,vetoFirstSide:'B'}))
  expect(veto.completed).toBe(true)
  expect(new Set(buildAutoMatchDrafts(veto).map(m=>m.mapId)).size).toBe(bestOf)
  if(bestOf===1){
    expect(veto.steps.map(s=>s.actor)).toEqual(['B','A','B','A','B','A','B'])
    expect(veto.bannedMaps.length).toBe(6)
    expect(veto.pickedMaps[0]?.startingAttackSide).toBeTruthy()
  }
})

it('同卡镜像十个 React 行键唯一，真实技能和击杀归属、续播、换边、赛后统计一致',()=>{
  const sim=new MatchSimulator({...init,mapOrder:['sunset'],initialScore:{teamARounds:12,teamBRounds:0,roundNumber:13}})
  const saved=sim.exportSessionState(false)!
  const resumed=MatchSimulator.restore(JSON.parse(JSON.stringify(saved)))
  const keys=(game:MatchSimulator)=>game.getSnapshot().players.map(p=>p.playerId)
  expect(keys(resumed)).toEqual(ids)
  expect(new Set(ids).size).toBe(10)
  const sides=new Map(saved.players.map(p=>[p.playerId,p.teamSide]))
  const utilities=new Set<string>(),kills=new Set<string>()
  let mismatch=false
  resumed.setSimSpeed(4)
  resumed.skipBuyPhase()
  for(let i=0;i<500 && resumed.getSnapshot().round.roundNumber===13;i++){
    resumed.step(.1,s=>{
      for(const a of s.activeUtilities){
        utilities.add(a.id)
        if(!sides.has(a.ownerPlayerId)|| (a.ownerSide && sides.get(a.ownerPlayerId)!==a.ownerSide))mismatch=true
      }
      for(const k of s.killFeed){
        kills.add(k.id)
        if(sides.get(k.killerId)!==k.killerSide || sides.get(k.victimId)!==k.victimSide)mismatch=true
      }
    })
  }
  expect(mismatch).toBe(false)
  expect(utilities.size).toBeGreaterThan(0)
  expect(kills.size).toBeGreaterThan(0)
  resumed.fastForwardMatch()
  const final=resumed.getSnapshot()
  expect(final.phase).toBe('MATCH_END')
  expect(final.seriesTotals.map(p=>p.playerId).sort()).toEqual([...ids].sort())
  expect(final.mapScoreRecords[0]!.playerTotals!.every(p=>sides.get(p.playerId)===p.teamSide)).toBe(true)
})

it('实况证据只认玩家出场 S 卡，拦住对方同卡、非 S、旧局回放与快算，原位升级并过期',()=>{
  const snap=new MatchSimulator(init).getSnapshot()
  const feed=spotlightFeed(match)
  const kill=(id:string,i:number,j:number):KillFeedEvent=>({
    id,roundNumber:1,timestampSec:0,killerId:ids[i]!,victimId:ids[j]!,killerSide:i<5?'A':'B',victimSide:j<5?'A':'B',
    killerHandle:'',victimHandle:'',headshot:false,throughSmoke:false,isFirstBlood:true,weaponId:'classic',
  })
  const event=(i:number,k:string)=>({...snap,killFeed:[kill(k,i,i<5?5:0)]})
  expect(feed(event(5,'a'),0,'live')).toBeUndefined()
  expect(feed(event(5,'b'),1,'live')).toBeUndefined()
  expect(feed(event(4,'c'),2,'live')).toBeUndefined()
  expect(feed({...event(0,'d'),players:snap.players.slice(1)},3,'live')).toBeUndefined()
  expect(feed(event(0,'e'),4,'replay')).toBeUndefined()
  expect(feed({...event(0,'f'),matchId:'old'},5,'live')).toBeUndefined()
  const hit=feed(event(0,'g'),6,'live')!
  expect(hit.rank).toBe(1)
  expect(feed(event(0,'g'),8,'live')).toBe(hit)
  expect(feed(event(0,'h'),100,'live')).toEqual({...hit,rank:2})
  expect(feed(event(0,'i'),140,'live')).toEqual({...hit,rank:3})
  expect(feed(snap,2007,'live')).toBeUndefined()
  expect(feed(event(1,'k'),2100,'skip')).toBeUndefined()
  expect(feed(event(1,'k'),2200,'live')).toBeUndefined()
})
