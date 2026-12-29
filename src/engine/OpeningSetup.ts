import { OPENING_CALIBRATION } from '../data/maps/openingCalibration';
import type { CoachOrder, Point2D, TacticalMapData } from '../types';
import { isPointWalkable, isSegmentWalkable, pointInPolygon } from './Navigation';

const SIZE=250, STEP=4;
export type OpeningRegion = {
  contains:(p:Point2D)=>boolean;
  snap:(p:Point2D)=>Point2D|null;
  mask:Uint8Array;
  path:string;
  rects:readonly [number,number,number,number][];
  cells:readonly number[];
};
const cache=new WeakMap<TacticalMapData,Map<boolean,OpeningRegion>>();
const center=(i:number):Point2D=>({x:(i%SIZE)*STEP+STEP/2,y:Math.floor(i/SIZE)*STEP+STEP/2});
function decode(rows:string):Uint8Array {
  const bytes=atob(rows),mask=new Uint8Array(SIZE*SIZE);
  let y=0,i=0;
  while(i<bytes.length&&y<SIZE){
    const repeat=bytes.charCodeAt(i++),n=bytes.charCodeAt(i++);
    if(!repeat||i+n*2>bytes.length||y+repeat>SIZE)throw new Error('Invalid opening region');
    const spans=Array.from({length:n},()=>[bytes.charCodeAt(i++),bytes.charCodeAt(i++)] as const);
    for(let r=0;r<repeat;r++,y++)for(const [a,b] of spans)mask.fill(1,y*SIZE+a,y*SIZE+b);
  }
  if(y!==SIZE)throw new Error('Incomplete opening region');
  return mask;
}
function nearest(p:Point2D,cells:readonly number[]):number {
  let best=-1,dd=Infinity;
  for(const i of cells){const q=center(i),d=(q.x-p.x)**2+(q.y-p.y)**2;if(d<dd){dd=d;best=i}}
  return best;
}
/** A closed, authored barrier envelope is the outer limit. Flood through
 * current walkable terrain from actual spawn points; neither disconnected
 * islands nor collision cells become placeable even if data is malformed. */
export function openingRegion(map:TacticalMapData,attacking:boolean):OpeningRegion {
  let bySide=cache.get(map);
  if(!bySide){bySide=new Map();cache.set(map,bySide)}
  const old=bySide.get(attacking);if(old)return old;
  const side=attacking?'attack':'defense';
  const configured=OPENING_CALIBRATION[map.id]?.[side];
  if(!configured)throw new Error('Missing opening calibration: '+map.id);
  const envelope=decode(configured.rows),allowed=new Uint8Array(envelope.length),cells:number[]=[];
  const candidates:number[]=[];
  for(let i=0;i<envelope.length;i++)if(envelope[i]&&isPointWalkable(map,center(i),3))candidates.push(i);else envelope[i]=0;
  const spawn=map.spawnZones[side];
  for(const pos of [attacking?map.attackerSpawn:map.defenderSpawn,...spawn.defaultPositions]){
    const i=nearest(pos,candidates);
    if(i>=0&&!allowed[i]&&Math.hypot(center(i).x-pos.x,center(i).y-pos.y)<40){allowed[i]=1;cells.push(i)}
  }
  for(let k=0;k<cells.length;k++){
    const i=cells[k]!,x=i%SIZE,y=Math.floor(i/SIZE);
    const ns=[x>0?i-1:-1,x<SIZE-1?i+1:-1,y>0?i-SIZE:-1,y<SIZE-1?i+SIZE:-1];
    for(const j of ns)if(j>=0&&!allowed[j]&&envelope[j]&&isSegmentWalkable(map,center(i),center(j),3)){
      allowed[j]=1;cells.push(j);
    }
  }
  const contains=(p:Point2D)=>{
    if(!p||!Number.isFinite(p.x)||!Number.isFinite(p.y)||p.x<0||p.y<0||p.x>=1000||p.y>=1000)return false;
    if(attacking && map.siteZones.some(z=>pointInPolygon(p,z.plantPolygon)))return false;
    const i=Math.floor(p.y/STEP)*SIZE+Math.floor(p.x/STEP);
    return !!allowed[i]&&isPointWalkable(map,p,3)&&isSegmentWalkable(map,p,center(i),3);
  };
  const snap=(p:Point2D)=>{
    if(contains(p))return {...p};
    if(!p||!Number.isFinite(p.x)||!Number.isFinite(p.y))return null;
    const i=nearest(p,cells);return i>=0?center(i):null;
  };
  const rects:[number,number,number,number][]=[];
  // Merge identical spans in adjacent rows to keep SVG and 3D overlay small.
  let previous=new Map<string,[number,number,number,number]>();
  for(let y=0;y<SIZE;y++){let start=-1;const next=new Map<string,[number,number,number,number]>();
    for(let x=0;x<=SIZE;x++){
      if(x<SIZE&&allowed[y*SIZE+x]){if(start<0)start=x}
      else if(start>=0){
        const key=start+':'+x;const oldRect=previous.get(key);
        const rect=oldRect??[start*STEP,y*STEP,(x-start)*STEP,0];
        rect[3]+=STEP;if(!oldRect)rects.push(rect);next.set(key,rect);start=-1;
      }
    }
    previous=next;
  }
  const path=rects.map(([x,y,w,h])=>'M'+x+' '+y+'h'+w+'v'+h+'H'+x+'Z').join('');
  const region={contains,snap,mask:allowed,path,rects,cells};bySide.set(attacking,region);return region;
}


export type OpeningPreset='standard'|'one-three'|'stack-a'|'stack-b'|'control'|'rush-a'|'rush-b'|'split';
export function formationOrders(map:TacticalMapData,attacking:boolean,players:readonly {playerId:string;agentId:string}[],preset:OpeningPreset):CoachOrder[] {
  const region=openingRegion(map,attacking),last=map.sites[map.sites.length-1]??'B',mid=map.sites.length>2?'B':'Mid';
  const zones:Record<OpeningPreset,('A'|'B'|'C'|'Mid')[]>={
    standard:['A','A',mid,last,last], 'one-three':['A',mid,last,last,last],
    'stack-a':['A','A','A','A',last], 'stack-b':['A','B','B','B','B'],
    control:['A','Mid','Mid','Mid',last], 'rush-a':['A','A','A','A','A'],
    'rush-b':['B','B','B','B','B'], split:['A','A','Mid',last,last],
  };
  const spots=attacking?map.buyBarriers.attackPrepSpots:map.buyBarriers.defensePrepSpots;
  const occupied:Point2D[]=[];
  return players.map((p,i)=>{
    const z=zones[preset][i%5]!;
    const options=spots.filter(s=>s.zone===z);
    const anchor=options[i%Math.max(1,options.length)]??spots[i%spots.length]!;
    const candidates=region.cells.map(center).filter(q=>occupied.every(other=>Math.hypot(q.x-other.x,q.y-other.y)>=20));
    let best=region.snap(anchor.position)??anchor.position;
    let d=Infinity;
    for(const q of candidates){const dd=(q.x-anchor.position.x)**2+(q.y-anchor.position.y)**2;if(dd<d){best=q;d=dd}}
    occupied.push(best);
    return {playerId:p.playerId,agentId:p.agentId,pose:{position:{...best},facingRad:anchor.facingRad,lane:z,rush:preset.startsWith("rush-")}};
  });
}

export function halfOpeningKey(scope:string,matchId:string,mapId:string,round:number,attacking:boolean) {
  const half=round<25?Math.floor((round-1)/12):round-23;
  return ['vct:opening-half-v2',scope,matchId,mapId,half,attacking?'atk':'def'].join(':');
}
export function readHalfOpening(key:string):CoachOrder[] {
  try {
    const rows=JSON.parse(localStorage.getItem(key)??'[]');
    return Array.isArray(rows)?rows.filter(o=>o&&typeof o.playerId==='string'&&typeof o.agentId==='string'&&
      Number.isFinite(o.pose?.position?.x)&&Number.isFinite(o.pose?.position?.y)&&Number.isFinite(o.pose?.facingRad))
      .slice(0,5).map(o=>({playerId:o.playerId,agentId:o.agentId,pose:o.pose})):[];
  }catch{return []}
}
export function storeHalfOpening(key:string,orders:readonly CoachOrder[]) {
  try {
    const poses=orders.filter(o=>o.pose).map(({playerId,agentId,pose})=>({playerId,agentId,pose}));
    if(poses.length)localStorage.setItem(key,JSON.stringify(poses));else localStorage.removeItem(key);
    return true;
  }catch{return false}
}
