import type { BuyTier, KillFeedEvent, MatchReviewTrace, Point2D, TeamSide, TimeoutBuffType } from '../types';

export const REVIEW_TIERS = ['未记录','手枪局','ECO','半起','强起','长枪局'] as const;
const tiers = [undefined,undefined,'Eco','Half','Force','Full'] as const;
const cap = 64;
type Actor = [id: string, side: TeamSide];
const orders:TimeoutBuffType[]=['ANTI_ECO_PROTOCOL','CLUTCH_COMPOSURE','UTILITY_SYNC','PISTOL_EXECUTE_BOOST'];
export type TimeoutOrder={side:TeamSide;buff:TimeoutBuffType;delegated:boolean;duringRound?:boolean};
type RoundInput = {number:number; winner:TeamSide; attack:TeamSide;
  tiers?:[BuyTier,BuyTier]; equipment?:[number,number]; orders?:TimeoutOrder[]; kills?:readonly KillFeedEvent[];};
const quant = (v:number) => Math.round(Math.min(1000,Math.max(0,v))*254/1000);
const point = (p:Point2D | undefined) => p && Number.isFinite(p.x) && Number.isFinite(p.y)
  && p.x>=0 && p.x<=1000 && p.y>=0 && p.y<=1000 ? [quant(p.x),quant(p.y)] : [255,255];
function encodeMoney(m:number | undefined) {
  const n = m===undefined || !Number.isFinite(m) ? 65535 : Math.min(65534,Math.max(0,Math.round(m)));
  return [n&255,n>>>8];
}
// Team economy is recorded at the buy, not inferred from a result.
// The completed-round HUD feed already retains all normal in-round kills (up to 14).
export function encodeReviewRound(r:RoundInput, actors:readonly Actor[] = []) {
  if(r.number<1 || r.number>255)return '';
  const lane=(tier:BuyTier|undefined) => tier===undefined?0:r.number===1||r.number===13?1:Math.max(0,tiers.indexOf(tier));
  const flags=Number(r.winner==='B') + 2*Number(r.attack==='B') + 4*lane(r.tiers?.[0])+32*lane(r.tiers?.[1]);
  const buf=[r.number,flags,...encodeMoney(r.equipment?.[0]),...encodeMoney(r.equipment?.[1])];
  for(const e of r.kills??[]){
    if(e.roundNumber!==r.number || e.killerSide===e.victimSide || buf.length>=76)continue;
    const k=actors.findIndex(a=>a[0]===e.killerId&&a[1]===e.killerSide);
    const v=actors.findIndex(a=>a[0]===e.victimId&&a[1]===e.victimSide);
    if(k<0||v<0||k>=10||v>=10)continue;
    buf.push(k+10*v+(e.isFirstBlood?100:0),...point(e.killPosition),...point(e.victimPosition));
  }
  // Optional two-byte trailer. Old rows contain exactly 6 + 5*k bytes.
  if(r.orders?.length)for(const side of ['A','B']){
    const order=r.orders.find(o=>o.side===side);
    buf.push(order?.buff==='FAKE_WEAK' ? 17+Number(order.delegated)+2*Number(!!order.duringRound) : order?1+orders.indexOf(order.buff)+(order.delegated?4:0)+(order.duringRound?8:0):0);
  }
  return btoa(String.fromCharCode(...buf));
}
export function makeReviewTrace(actors:Actor[],rows:readonly string[]):MatchReviewTrace|undefined {
  const samples=rows.filter(Boolean).slice(0,cap);
  if(samples.length)return [actors.slice(0,10),samples];
}

export interface ReviewRound {
  orders?:TimeoutOrder[];
  n:number; winner:TeamSide; attack:TeamSide; tiers:[number,number]; equipment:[number|null,number|null];
  kills:Array<{killer:Actor;victim:Actor; first:boolean; shot?:Point2D; dead?:Point2D}>;
}

export function decodeReview(trace:unknown): ReviewRound[] {
  if(!Array.isArray(trace)||trace.length!==2||!Array.isArray(trace[0])||trace[0].length>10||!Array.isArray(trace[1]))return [];
  const actors=trace[0] as Actor[];
  if(actors.some(a=>!Array.isArray(a)||typeof a[0]!=='string'||(a[1]!=='A'&&a[1]!=='B')))return [];
  const rounds:ReviewRound[]=[];
  for(const row of trace[1].slice(0,cap)){
    if(typeof row!=='string'||row.length>104||!/^[A-Za-z0-9+/]+={0,2}$/.test(row))continue;
    let s:string; try{s=atob(row)}catch{continue}
    const trailer=(s.length-6)%5;
    if(s.length<6||(trailer!==0&&trailer!==2))continue;
    const c=(n:number)=>s.charCodeAt(n);
    const n=c(0), f=c(1), a=(f>>2)&7, b=f>>5;
    if(n===0||n<=(rounds[rounds.length-1]?.n??0)||a>5||b>5)continue;
    const money=(i:number)=>{const x=c(i)+256*c(i+1);return x===65535?null:x;};
    const pos=(i:number)=>c(i)===255||c(i+1)===255?undefined:{x:c(i)*1000/254,y:c(i+1)*1000/254};
    const kills:ReviewRound['kills']=[];
    for(let i=6;i<s.length-trailer;i+=5){
      const j=c(i), killer=actors[j%10],victim=actors[Math.floor((j%100)/10)];
      if(j>=200||!killer||!victim||killer[1]===victim[1])continue;
      kills.push({killer,victim,first:j>=100,shot:pos(i+1),dead:pos(i+3)});
    }
    const calls:TimeoutOrder[]=[];
    if(trailer)for(const side of ['A','B'] as const){
      const code=c(s.length-(side==='A'?2:1));
      if(code>=17&&code<=20)calls.push({side,buff:'FAKE_WEAK',delegated:!!((code-17)&1),...(code>18&&{duringRound:true})});
      if(code>=1&&code<=16)calls.push({side,buff:orders[(code-1)%4]!,delegated:!!((code-1)&4),...((code>8)&&{duringRound:true})});
    }
    rounds.push({n,...(calls.length?{orders:calls}:{}),winner:f&1?'B':'A',attack:f&2?'B':'A',tiers:[a,b],equipment:[money(2),money(4)],kills});
  }
  return rounds;
}
