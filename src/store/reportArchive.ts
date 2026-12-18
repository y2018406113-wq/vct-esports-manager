import { deflateSync, inflateSync } from 'fflate';
import type { CareerSaveSnapshot, MatchReport } from '../types';
import { indexReportNames } from './regenRegistry';

type Reports = Record<string,MatchReport>;
type Detail = [MatchReport['players'], MatchReport['awardRoles'], MatchReport['review']?];
export type ReportBlock = { token:string; headers:string; details:Uint8Array; size:number; names:string[] };
export type StoredSave = CareerSaveSnapshot & { reportBlocks?:string[] };

const blockSize=512;
const cached=new WeakMap<MatchReport,{rows:MatchReport[];block:ReportBlock}>();
const restored=new WeakSet<Reports>();
export const hasReportIndex=(reports:Reports)=>restored.has(reports);

export function inflateBounded(bytes:Uint8Array,size:number,limit:number){
  if(!Number.isSafeInteger(size)||size<=0||size>limit)throw Error('存档解压长度异常');
  const decoded=inflateSync(bytes,{out:new Uint8Array(size+1)});
  if(decoded.length!==size)throw Error('存档长度不符');
  return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(decoded));
}

// Content check for local corruption. Portable transfers additionally require SHA-256.
function checksum(headers:string,details:Uint8Array,names:string[],size:number){
  let h=2166136261;
  const text=headers+JSON.stringify(names)+size;
  for(let i=0;i<text.length;i++)h=Math.imul(h^text.charCodeAt(i),16777619);
  for(const n of details)h=Math.imul(h^n,16777619);
  return (h>>>0).toString(16);
}

function pack(rows:MatchReport[]):ReportBlock|undefined {
  const previous=cached.get(rows[0]!);
  if(previous&&rows.every((row,i)=>row===previous.rows[i]))return previous.block;
  const names=new Set<string>();
  const headers=JSON.stringify(rows.map(row=>{
    for(const p of row.players)names.add(p[1].trim().toLowerCase());
    return {...row,players:null,awardRoles:row.awardRoles?null:undefined,review:row.review?null:undefined};
  }));
  const data=new TextEncoder().encode(JSON.stringify(rows.map(row=>row.review?[row.players,row.awardRoles,row.review]:[row.players,row.awardRoles])));
  if(data.length>32*1024*1024)return;
  const details=deflateSync(data,{level:1});
  const block={headers,details,names:[...names],size:data.length,token:''};
  block.token=checksum(headers,details,block.names,data.length);
  cached.set(rows[0]!,{rows,block});
  return block;
}

// Only seal complete immutable prefixes. A new fixture changes just the tail.
export function splitSave(snapshot:CareerSaveSnapshot):{body:StoredSave;blocks:ReportBlock[]} {
  const reports=snapshot.matchReports;
  const blocks:ReportBlock[]=[];
  if(!reports)return {body:snapshot,blocks};
  const keys=Object.keys(reports);
  let start=0;
  for(;start+blockSize<=keys.length;start+=blockSize){
    const batch=keys.slice(start,start+blockSize);
    const rows=batch.map(k=>reports[k]!);
    if(rows.some((row,i)=>row.year>=snapshot.seasonYear||batch[i]!==row.year+':'+row.id))break;
    const block=pack(rows);
    if(!block)break;
    blocks.push(block);
  }
  if(!blocks.length)return {body:snapshot,blocks};
  const tail=Object.fromEntries(keys.slice(start).map(k=>[k,reports[k]!]));
  return {body:{...snapshot,matchReports:tail,reportBlocks:blocks.map(b=>b.token)},blocks};
}

export function joinSave(stored:StoredSave,blocks:ReportBlock[]):CareerSaveSnapshot {
  const {reportBlocks,...body}=stored;
  if(!reportBlocks){
    if(blocks.length)throw Error('缺少战报分块索引');
    return stored;
  }
  const reports:Reports={},names=new Set<string>();
  if(!Array.isArray(reportBlocks)||reportBlocks.length!==blocks.length)throw Error('战报分块缺失');
  blocks.forEach(({headers,details,size,token,names:ids},index)=>{
    if(token!==reportBlocks[index]||token!==checksum(headers,details,ids,size))throw Error('战报分块校验失败');
    const rows:MatchReport[]=JSON.parse(headers);
    if(rows.length!==blockSize)throw Error('战报数量异常');
    for(const name of ids)if(name)names.add(name);
    let data:Detail[]|undefined;
    const read=():Detail[]=>data??=inflateBounded(details,size,32*1024*1024);
    rows.forEach((row,i)=>{
      Object.defineProperty(row,'players',{enumerable:true,get:()=>read()[i]![0]});
      if('awardRoles' in row)Object.defineProperty(row,'awardRoles',{enumerable:true,get:()=>read()[i]![1]});
      if('review' in row)Object.defineProperty(row,'review',{enumerable:true,get:()=>read()[i]![2]});
      const key=row.year+':'+row.id;
      if(reports[key]||body.matchReports?.[key])throw Error('战报编号重复');
      reports[key]=row;
    });
    cached.set(rows[0]!,{rows,block:blocks[index]!});
  });
  for(const row of Object.values(body.matchReports??{}))for(const p of row.players){
    const id=p[1].trim().toLowerCase();
    if(id)names.add(id);
  }
  Object.assign(reports,body.matchReports);
  restored.add(reports);
  indexReportNames(reports,names);
  return {...body,matchReports:reports};
}
