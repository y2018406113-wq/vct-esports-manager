import { describe, expect, it } from 'vitest'
import { DuelRoom } from './authority'
import { lineupIssue, rentals, type ServerMessage, type Side } from './model'

function room(bestOf:1|3=1,fair=false){
  let id=0,now=1000
  const frames:Record<Side,ServerMessage[]>={A:[],B:[]};const frameTimes:number[]=[]
  const r=new DuelRoom('123456',{bestOf,fair,bpSeconds:15},(side,m)=>{if(side==='A'&&m.type==='FRAME')frameTimes.push(now);frames[side].push(m);if(frames[side].length>30)frames[side].shift()},()=>`match-${++id}`,s=>s,()=>.2,now)
  r.join('A','alpha','token-a',now);r.join('B','beta','token-b',now)
  const cmd=(side:Side,type:string,extra={})=>r.command(side,{type,epoch:r.commandEpoch,...extra},now)
  const advance=(ms:number,steps=1)=>{now+=ms;r.tick(now,steps)}
  const start=()=>{for(const side of ['A','B'] as const){cmd(side,'LINEUP',{rental:fair?'fair':'peak'});cmd(side,'READY')};for(let i=0;i<20&&r.stage==='BP';i++)advance(16000);expect(r.stage).toBe('BUY')}
  return {r,frames,frameTimes,cmd,advance,start,get now(){return now}}
}

describe('authoritative friend duel',()=>{
  it('validates rentals, duplicate names, fake IDs and fair caps',()=>{
    expect(lineupIssue(rentals.fair,true)).toBe('');expect(lineupIssue(rentals.peak,true)).not.toBe('');expect(lineupIssue([...rentals.peak.slice(0,4),'made-up'],false)).not.toBe('');expect(lineupIssue([...rentals.peak.slice(0,4),rentals.peak[0]],false)).not.toBe('')
    const {cmd}=room(1,true);expect(()=>cmd('A','LINEUP',{rental:'peak'})).toThrow()
  })
  it('automatic BP, mirror identities, private intents, both pauses and early resume',()=>{
    const {r,cmd,advance,start}=room();start();expect(r.bp?.completed).toBe(true);expect(new Set(Object.keys(r.versions)).size).toBe(10);expect(Object.values(r.versions).filter(id=>id===rentals.peak[0])).toHaveLength(2)
    cmd('A','INTENT',{intent:{buy:'FULL_BUY',tactic:'EXECUTE_A',buff:'CLUTCH_COMPOSURE'}});expect(r.state('B',0).intent.buy).toBe('AUTO')
    cmd('A','TIMEOUT');expect(r.stage).toBe('TIMEOUT');expect(r.timeouts.A).toBe(1);cmd('A','ROUND_READY');cmd('B','ROUND_READY');expect(r.stage).toBe('BUY')
    cmd('B','TIMEOUT');expect(r.timeoutSide).toBe('B');expect(r.timeouts.B).toBe(1);cmd('A','ROUND_READY');cmd('B','ROUND_READY');cmd('A','ROUND_READY');cmd('B','ROUND_READY');expect(r.stage).toBe('LIVE');advance(1000,60)
  })
  it('keeps normal snapshot cadence with 15ms timer jitter instead of skipping the next five ticks',()=>{
    const x=room();x.start();x.cmd('A','ROUND_READY');x.cmd('B','ROUND_READY');const start=x.frameTimes.length
    for(let i=0;i<72;i++)x.advance(15,1)
    const times=x.frameTimes.slice(start);expect(times.length).toBeGreaterThanOrEqual(11)
    const gaps=times.slice(1).map((t,i)=>t-times[i]!).sort((a,b)=>a-b);expect(gaps[Math.floor(gaps.length/2)]).toBeLessThanOrEqual(105)
  })
  it('preserves a live tactical pause buy order into the next round and rejects stale intent',()=>{
    const x=room();x.start();x.cmd('A','ROUND_READY');x.cmd('B','ROUND_READY');expect(x.r.stage).toBe('LIVE');const epoch=x.r.commandEpoch
    x.cmd('A','TIMEOUT');expect(()=>x.r.command('B',{type:'ROUND_READY',epoch},x.now)).toThrow()
    x.cmd('A','INTENT',{intent:{buy:'ECO',tactic:'DEFAULT',buff:'CLUTCH_COMPOSURE'}});x.cmd('A','ROUND_READY');x.cmd('B','ROUND_READY')
    for(let i=0;i<3000&&x.r.stage==='LIVE';i++)x.advance(1000,240)
    expect(x.r.stage).toBe('BUY');expect(x.r.state('A',x.now).intent.buy).toBe('ECO');expect(x.r.state('B',x.now).intent.buy).toBe('AUTO')
  })
  it('freezes on disconnect, resumes same match, exposes decision after sixty seconds',()=>{
    const x=room();x.start();const id=x.r.matchId;x.r.leave('B',x.now);x.advance(1000);x.r.resume('B',x.now);expect(x.r.matchId).toBe(id);expect(x.r.seats.B?.connected).toBe(true)
    x.r.leave('B',x.now);x.advance(61000);expect(x.r.state('A',x.now).disconnected?.deadline).toBeLessThan(x.now);x.cmd('A','DISCONNECT_DECISION',{action:'win'});expect(x.r.result?.winner).toBe('A');expect(x.r.result?.forfeit).toBe(true)
  })
  it.each([1,3] as const)('BO%i keeps server-authoritative final snapshots identical, rematches without rewards',(bestOf)=>{
    const x=room(bestOf);x.start();const id=x.r.matchId
    for(let i=0;i<18000&&x.r.stage!=='FINISHED';i++)x.advance(1000,240)
    expect(x.r.stage).toBe('FINISHED');expect(x.r.ledger.length).toBeGreaterThanOrEqual(13);expect(x.r.result?.rounds).toEqual(x.r.ledger)
    const a=x.frames.A.filter(m=>m.type==='FRAME').pop(),b=x.frames.B.filter(m=>m.type==='FRAME').pop();expect(a?.type).toBe('FRAME');expect(b?.type).toBe('FRAME');if(a?.type==='FRAME'&&b?.type==='FRAME'){expect(a.frame.seriesTotals).toEqual(b.frame.seriesTotals);expect(a.frame.round.roundHistory).toEqual(b.frame.round.roundHistory)}
    x.cmd('A','REMATCH');x.cmd('B','REMATCH');expect(x.r.matchId).not.toBe(id);expect(x.r.stage).toBe('BP')
  },120000)
})
