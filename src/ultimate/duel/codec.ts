import type { RoomState, WireFrame, WireState } from './model'

// Replacement, sparse object/array edits, or a single array splice. Deltas are
// always computed from the sanitized per-seat frame, never the simulation.
export type Patch=[0,unknown]|[1,Record<string,Patch>,string[]?]|[2,Record<string,Patch>]|[3,number,number,unknown[]]
const same=(a:unknown,b:unknown)=>a===b||JSON.stringify(a)===JSON.stringify(b)
const shorter=(a:Patch,b:Patch)=>JSON.stringify(a).length<JSON.stringify(b).length?a:b
export function diff(a:unknown,b:unknown):Patch|undefined{
 if(a===b)return
 if(a===null||b===null||typeof a!=='object'||typeof b!=='object')return [0,b]
 if(Array.isArray(a)&&Array.isArray(b)){
  let first=0;while(first<Math.min(a.length,b.length)&&same(a[first],b[first]))first++
  if(first===a.length&&first===b.length)return
  let tail=0;while(tail<Math.min(a.length,b.length)-first&&same(a[a.length-tail-1],b[b.length-tail-1]))tail++
  let p:Patch=[3,first,a.length-first-tail,b.slice(first,b.length-tail)]
  if(a.length===b.length){const edits:Record<string,Patch>={};for(let i=first;i<b.length-tail;i++){const x=diff(a[i],b[i]);if(x)edits[i]=x}p=shorter([2,edits],p)}
  return shorter(p,[0,b])
 }
 if(Array.isArray(a)||Array.isArray(b))return [0,b]
 const x=a as Record<string,unknown>,y=b as Record<string,unknown>,edits:Record<string,Patch>={},removed=Object.keys(x).filter(k=>!Object.prototype.hasOwnProperty.call(y,k))
 for(const k of Object.keys(y)){const p=diff(x[k],y[k]);if(p)edits[k]=p}
 if(!removed.length&&!Object.keys(edits).length)return
 return shorter(removed.length?[1,edits,removed]:[1,edits],[0,b])
}
export function applyPatch(value:unknown,p:Patch):unknown{
 if(p[0]===0)return p[1]
 if(p[0]===3){const out=[...(value as unknown[])];out.splice(p[1],p[2],...p[3]);return out}
 if(p[0]===2){const out=[...(value as unknown[])];for(const k of Object.keys(p[1]))out[Number(k)]=applyPatch(out[Number(k)],p[1][k]!);return out}
 const out={...(value as Record<string,unknown>)};for(const k of p[2]??[])delete out[k];for(const k of Object.keys(p[1]))out[k]=applyPatch(out[k],p[1][k]!);return out
}
// Clone (including arrays) before caching: the live simulation owns nested objects.
// Round positions only for presentation; retain exact integer scores/counters.
export function compact(frame:WireFrame):WireFrame{
 return JSON.parse(JSON.stringify(frame,(key,value)=>typeof value==='number'&&Number.isFinite(value)&&!Number.isInteger(value)?
   key==='x'||key==='y'?Math.round(value):key==='facingRad'||key==='angleRad'||/(Sec|Timer|Progress)$/.test(key)?Math.round(value*1000)/1000:value:value))
}
export function mergeState(prior:RoomState|undefined,next:WireState):RoomState{
 const sameMatch=prior?.matchId===next.matchId?prior:undefined
 return {...next,teams:next.teams??sameMatch?.teams,versions:next.versions??sameMatch?.versions??{},bonds:next.bonds??sameMatch?.bonds??{A:[],B:[]}}
}
