import * as T from './vendor/three.module.js';
import { CORAL, MINT, disposeTree } from './geometry.mjs';
import { clamp, fraction, mapToStage, shortestTurn } from './projection';
import { isSegmentWalkable } from '../../../engine/Navigation';
import { impactLife, plantedBeacon, pulse, signal, smoke, sparks, tracer } from './vfx.mjs';
import { actorShape, visionMesh } from './tokens.mjs';
import { ascentPuckKit, ascentVision } from './ascentTokens.mjs';
import './dynamics.css';

const FX_LIMIT = 72;
const SEEN_LIMIT = FX_LIMIT * 4;
const SEEN_SECONDS = 2; // longest event admission window is .65 s of round time
const asPoint = value => value && Number.isFinite(value.x) && Number.isFinite(value.y);
const visualCombat = phase => phase === 'LIVE_ROUND' || phase === 'POST_PLANT' || phase === 'ROUND_END';
const canMove = (old, player) => Boolean(old?.alive && player.alive && old.deaths === player.deaths);
const finiteClock = t => Number.isFinite(t) ? t : 0;
const flatHeight = () => 0;
const planarDistance2 = (a,b) => (a.x-b.x)**2 + (a.z-b.z)**2;

export function hasFullUltimate(player) {
  return player.alive === true && Number.isFinite(player.ultPoints) &&
    Number.isFinite(player.maxUltPoints) && player.maxUltPoints > 0 && player.ultPoints >= player.maxUltPoints;
}

export function recordedEffectAge(event, roundTime, wallNow) {
  if (Number.isFinite(event.createdAtRoundSec) && Number.isFinite(roundTime)) {
    return roundTime >= event.createdAtRoundSec ? roundTime - event.createdAtRoundSec : Infinity;
  }
  if (!Number.isFinite(event.createdAtMs) || event.createdAtMs > wallNow) return Infinity;
  return (wallNow - event.createdAtMs) / 1000;
}

const overlaps=(a,b) => a.left<b.right+4 && a.right>b.left-4 && a.top<b.bottom+3 && a.bottom>b.top-3;

export function fitNameplate(x,y,w,h,width,height,occupied,disc) {
  const step=h+5, up=-(disc ? y-disc.top+5 : 8)-h;
  const below=disc ? disc.bottom-y+5 : 0, side=disc ? disc.right-x+5+w/2 : 0;
  const candidates=disc ? [
    [0,up],[0,below],[side,-h/2],[-side,-h/2],
    [w*.41,up],[-w*.41,up],[w*.41,below],[-w*.41,below],
    [side,up],[-side,up],[side,below],[-side,below],
    [0,up-step],[0,below+step],[side,up-step],[-side,up-step],
  ] : [[0,up],[0,up-step],[w*.44,up-step],[-w*.44,up-step],[0,up-step*2]];
  for (const [dx,dy] of candidates) {
    const left=Math.round(x+dx-w/2), top=Math.round(y+dy);
    const box={left,top,right:left+w,bottom:top+h};
    if (left<7 || box.right>width-7 || top<8 || box.bottom>height-8) continue;
    if (occupied.some(b=>overlaps(b,box))) continue;
    if (disc) {
      // The leader must not run through an existing label. Reserve its path
      // so the next tag cannot be placed on top of it either.
      const ex=clamp(x,left,box.right), ey=clamp(y,top,box.bottom);
      const line={ left:Math.min(ex,x), top:Math.min(ey,y), right:Math.max(ex,x), bottom:Math.max(ey,y) };
      if (occupied.some(b=>b.line && overlaps(b,line))) continue;
      return {...box,line};
    }
    return box;
  }
  return null;
}

export function hoverInSmoke(hover,center,xEdge,zEdge) {
  if (!hover) return false;
  const ax=xEdge.x-center.x, ay=xEdge.y-center.y, bx=zEdge.x-center.x, by=zEdge.y-center.y;
  const det=ax*by-ay*bx;
  if (Math.abs(det)<.01) return false;
  const dx=hover.x-center.x, dy=hover.y-center.y;
  const u=(dx*by-dy*bx)/det, v=(ax*dy-ay*dx)/det;
  return u*u+v*v<=1.18;
}

function createLabel(layer, className) {
  const el=layer.ownerDocument.createElement('span');
  el.className=className;
  el.hidden=true;
  layer.append(el);
  return el;
}

function readActor(node,player,map,frame,half,height,measureName) {
  const target=node.target;
  const {x,y}=player.position;
  target.set(x-half,height(x,y),y-half);
  const position=node.shape.root.position;
  const cut=frame.positionCuts?.[player.playerId];
  const delta=planarDistance2(position,target);
  if (!node.placed || !canMove(node.player,player) || node.cut!==cut ||
     delta>29**2 ||
     (delta>.01 && !isSegmentWalkable(map,
       {x:position.x+half,y:position.z+half},player.position))) {
    position.copy(target);
    node.heading=player.facingRad;
  }
  node.placed=true;
  node.cut=cut;
  node.player=player;
  const { shape, vision, label }=node;
  const side=player.teamSide===frame.attackingSide ? CORAL : MINT;
  if (node.side!==side) {
    node.side=side;
    shape.tint(side);
    vision.tint(side);
    label.style.setProperty('--holo-pro-team',side);
  }
  node.pov=player.playerId===frame.povPlayerId;
  const ready=hasFullUltimate(player);
  const alive=player.alive===true;
  const hp=Number.isFinite(player.hp) ? fraction(player.hp,100) : 0;
  shape.alive.visible=alive;
  shape.ghost.visible=!alive;
  shape.setHealth(hp);
  shape.ult.visible=ready;
  shape.carrier.visible=alive && player.hasSpike===true && frame.spikePlanted!==true;
  label.dataset.pov=String(node.pov);
  label.dataset.ultFull=String(ready);
  const health=String(Math.round(hp*100));
  if (label.dataset.hp!==health) {
    label.dataset.hp=health;
    label.style.setProperty('--hp',health+'%');
    if (node.hero) label.style.setProperty('--ascent-hp',hp<=.25 ? '#ff9e8d' : hp<=.58 ? '#ffcc80' : 'var(--holo-pro-team)');
  }
  node.rank=shape.carrier.visible ? 4 : player.duelAgainst ? 3 : frame.coachFocus===player.playerId ? 2 : node.pov ? 1 : 0;
  const handle=player.handle || player.playerId;
  if (node.name.textContent!==handle) {
    node.name.textContent=handle;
    node.nameEm=Array.from(handle).reduce((n,ch)=>n+(ch.charCodeAt(0)>255 ? 1.05 : .59),0);
    node.heroWidths=measureName?.(handle,node.nameEm);
  }
}

function presentLabel(label,at,ctx,busy,w,h,disc) {
  if(!Number.isFinite(at.x) || !Number.isFinite(at.y)) { label.hidden=true; return; }
  const box=fitNameplate(at.x,at.y,w,h,ctx.width,ctx.height,busy,disc);
  const hidden=!box;
  if (label.hidden!==hidden) label.hidden=hidden;
  if (!box) return;
  busy.push(box);
  if (box.line) busy.push(box.line);
  label.style.width=w+'px';
  label.style.transform='translate3d('+box.left+'px,'+box.top+'px,0)';
  return box;
}

function nameplate(node,ctx,busy,detail) {
  const {label,pin,disc,hero,heroWidths}=node;
  const width=hero
    ? clamp(heroWidths[detail ? 1 : 0]+(detail ? 43 : 38),detail ? 69 : 54,detail ? 163 : 126)
    : clamp(Math.ceil(node.nameEm*(detail ? 12 : 10))+(detail ? 43 : 14),detail ? 65 : 33,detail ? 146 : 95);
  let box=presentLabel(label,pin,ctx,busy,width,hero ? (detail ? 25 : 22) : (detail ? 22 : 18),disc);
  if (!box) box=presentLabel(label,pin,ctx,busy,28,17,disc);
  const compact=!!box && box.right-box.left<=29;
  const name=compact?node.number:(node.player.handle || node.player.playerId);
  if (name!==node.name.textContent) node.name.textContent=name;
  label.dataset.compact=String(compact);
  if (!box) return;
  label.dataset.occluded=String(!!node.occlusion?.hidden);
  label.dataset.detail=String(detail);
  // A displaced name points back to its disc, even when tightly stacked.
  const x=clamp(pin.x,box.left+1,box.right-1), y=clamp(pin.y,box.top,box.bottom);
  const dx=pin.x-x, dy=pin.y-y;
  const edge=Math.hypot(dx/(disc.right-pin.x),dy/(pin.y-disc.top));
  const length=Math.hypot(dx,dy)*Math.max(0,1-1/edge);
  label.style.setProperty('--lead-length',length.toFixed(1)+'px');
  label.style.setProperty('--lead','translate('+(x-box.left).toFixed(1)+'px,'+(y-box.top).toFixed(1)+'px) rotate('+Math.atan2(dy,dx).toFixed(3)+'rad)');
}

export function createHoloDynamics({scene,map,labelLayer,project,heightAt}) {
  const group=new T.Group();
  group.name='holo-pro-dynamic-layer';
  scene.add(group);
  const actors=new Map(), utilities=new Map(), effects=new Map(), seen=new Map();
  const half=map.coordinateSpace/2;
  const point=new T.Vector3();
  // A populated terrain sampler opts a polished map into the engraved deck.
  // The approved Ascent path is identical, including fixture previews that
  // don't supply a sampler. Untouched maps keep the older counters.
  const skin=map.id==='ascent' ? 'ascent' : heightAt ? 'engraved' : null;
  const deck=skin ? ascentPuckKit() : null;
  const ground=heightAt ?? flatHeight;
  const textProbe=deck ? labelLayer.ownerDocument.createElement('canvas').getContext?.('2d') : null;
  const measureName=deck ? (handle,em) => [10,12].map(px=>{
    if (!textProbe) return Math.ceil(em*px*1.13)+2;
    textProbe.font='750 '+px+'px "Segoe UI Variable", "Segoe UI", "Microsoft YaHei", sans-serif';
    // The 1.5% letter spacing in the nameplate isn't included in TextMetrics.
    return Math.ceil(textProbe.measureText(handle).width+handle.length*px*.015)+3;
  }) : undefined;
  const newPlace=(p,y=0)=>new T.Vector3(...mapToStage(p,map.coordinateSpace,ground(p.x,p.y)+y));
  const beacon=plantedBeacon();
  beacon.root.visible=false;
  group.add(beacon.root);

  let disposed=false, priorRound, priorTime, priorRevision, stamp=0, smokeView;
  function drop(asset) {
    asset.root.removeFromParent();
    asset.label?.remove();
    disposeTree(asset.root);
  }
  function clear(collection) {
    for (const value of collection.values()) drop(value);
    collection.clear();
  }
  function addFx(id,kind,time,age,make) {
    if (!Number.isFinite(age) || seen.has(id) || effects.has(id)) return;
    if (seen.size>=SEEN_LIMIT) seen.delete(seen.keys().next().value);
    seen.set(id,priorTime+SEEN_SECONDS);
    if (effects.size>=FX_LIMIT) {
      const oldest=effects.keys().next().value;
      drop(effects.get(oldest));
      effects.delete(oldest);
    }
    const fx=make();
    fx.kind=kind;
    fx.start=time-age;
    effects.set(id,fx);
    group.add(fx.root);
  }

  function sync(frame,time,frozen) {
    const round=frame.roundNumber??0;
    const seconds=finiteClock(frame.roundElapsedSec);
    // A seek is a new visual timeline, even if it moved back by just one tick.
    if (round!==priorRound || frame.replayRevision!==priorRevision || seconds<priorTime ||
        seconds-priorTime>.75 || (frozen && seconds!==priorTime)) {
      clear(utilities);
      clear(effects);
      seen.clear();
      for(const node of actors.values()){
        node.placed=false;
        node.fan=node.occlusion=undefined;
      }
    }
    // Insertion order is expiry order. Pausing freezes both effects and their IDs.
    for (const [id,expires] of seen) {
      if (expires>seconds) break;
      seen.delete(id);
    }
    priorRound=round;
    priorRevision=frame.replayRevision;
    priorTime=seconds;
    const present=new Set();
    for(const p of frame.players??[]) {
      if (!asPoint(p.position) || !Number.isFinite(p.facingRad)) continue;
      present.add(p.playerId);
      let node=actors.get(p.playerId);
      if (!node) {
        const shape=deck ? deck.shape(MINT) : actorShape(MINT);
        const vision=deck ? ascentVision(MINT,ground) : visionMesh(MINT);
        const label=createLabel(labelLayer,'holo-pro-name');
        if (skin) label.dataset.skin=skin;
        const name=labelLayer.ownerDocument.createElement('span');
        label.append(name);
        node={shape,vision,label,name,hero:!!deck,placed:false,target:new T.Vector3(),heading:p.facingRad};
        actors.set(p.playerId,node);
        group.add(shape.root,vision.root);
      }
      node.number=p.teamSide+(frame.players.filter(q=>q.teamSide===p.teamSide).indexOf(p)+1);
      readActor(node,p,map,frame,half,ground,measureName);
    }
    for (const [id,node] of actors) {
      if (present.has(id)) continue;
      drop(node.shape);
      drop(node.vision);
      node.label.remove();
      actors.delete(id);
    }

    present.clear();
    for (const u of frame.activeUtilities??[]) {
      if (!(u.remainingSec>0) || !(u.radius>0) || !Number.isFinite(u.radius) || !asPoint(u.position)) continue;
      present.add(u.id);
      let item=utilities.get(u.id);
      if (item && (item.src.radius!==u.radius || item.src.utilityType!==u.utilityType)) {
        drop(item);
        utilities.delete(u.id);
        item=undefined;
      }
      if (!item) {
        const pos=newPlace(u.position);
        item=u.utilityType==='smoke' ? smoke(u,pos) : signal(u,pos,asPoint(u.endPosition)?newPlace(u.endPosition):null);
        utilities.set(u.id,item);
        if (u.utilityType==='smoke'||u.utilityType==='last-known') item.label=createLabel(labelLayer,'holo-pro-smoke-label');
        group.add(item.root);
      }
      item.src=u;
      item.root.position.set(u.position.x-half,ground(u.position.x,u.position.y),u.position.y-half);
    }
    for (const [id,item] of utilities) {
      if (present.has(id)) continue;
      drop(item);
      utilities.delete(id);
    }
    beacon.root.visible=visualCombat(frame.roundPhase)&&frame.spikePlanted===true&&Boolean(asPoint(frame.spikePosition));
    if(beacon.root.visible) beacon.root.position.copy(newPlace(frame.spikePosition));
    if(!visualCombat(frame.roundPhase))return;

    for(const event of frame.ultimateCasts??[]){
      const age=2.8-event.remainingSec;
      if (age<-.001 || age>=.68 || !asPoint(event.position)) continue;
      addFx('ult:'+event.id,'wave',time,Math.max(0,age),()=>pulse(newPlace(event.position),
        event.side===frame.attackingSide?'#ffc964':'#69f0dc'));
    }
    const now=Date.now();
    for(const shot of frame.tracers??[]) {
      if (!asPoint(shot.from) || !asPoint(shot.to)) continue;
      const life=clamp((shot.durationMs??220)/1000,.045,.46);
      const age=recordedEffectAge(shot,frame.roundElapsedSec,now);
      if (age>=life) continue;
      addFx('shot:'+shot.id,'shot',time,age,()=>tracer(newPlace(shot.from,deck?9.6:14),newPlace(shot.to,deck?8.9:10),shot.color??'#9dc9de',life));
    }
    let sparkBudget=12;
    for(const hit of frame.damagePopups??[]) {
      if (!asPoint(hit.position) || !Number.isFinite(hit.amount) || hit.amount<=0) continue;
      const age=recordedEffectAge(hit,frame.roundElapsedSec,now);
      if(age>=impactLife(hit.headshot) || sparkBudget--<=0)continue;
      addFx('hit:'+hit.id,'impact',time,age,()=>sparks(newPlace(hit.position,11),hit.headshot));
    }
    // 职业能力击杀仅从事件显露中读，不把任意击杀补画成开火或爆头。
    for(const event of frame.killFeed??[]) {
      const where=event.victimPosition;
      const age=seconds-event.timestampSec;
      const visualAge=age/Math.max(1,frame.simSpeed??1);
      if(event.roundNumber===round && asPoint(where) && visualAge>=-.06 && visualAge<1) {
        if(event.headshot) addFx('head:'+event.id,'wave',time,Math.max(0,visualAge),()=>pulse(newPlace(where)));
        if((event.isFirstBlood||event.isRefrag) && asPoint(event.killPosition)) {
          addFx('line:'+event.id,'shot',time,Math.max(0,visualAge),()=>tracer(newPlace(event.killPosition,14),
            newPlace(where,10),event.isFirstBlood?'#ffcf60':'#7ae0ff',1.1*Math.max(1,frame.simSpeed??1)));
        }
      }
      if(event.roundNumber!==round || !event.abilityId || !asPoint(where) || age<-.06 || age>.65) continue;
      addFx('skill:'+event.id,'wave',time,Math.max(0,age),()=>pulse(newPlace(where)));
    }
  }

  // Hover only changes DOM labels. A pointer crossing a paused map must not draw WebGL.
  function layoutSmoke(pointer) {
    if (!smokeView) return;
    const {ctx,zoom}=smokeView;
    const busy=[...smokeView.busy];
    const smokeLabels=[];
    for (const item of utilities.values()) {
      if (!item.label) continue;
      const u=item.src;
      item.label.hidden=true;
      let hover=false;
      if (pointer) {
        point.copy(item.root.position);
        point.y+=u.radius*.40;
        const center=project(point);
        const xEdge=project(point.setX(point.x+u.radius));
        const zEdge=project(point.setX(item.root.position.x).setZ(point.z+u.radius));
        hover=hoverInSmoke(pointer,center,xEdge,zEdge);
      }
      if (u.utilityType==='last-known'||hover || zoom>=1.85) smokeLabels.push({item,u,hover});
    }
    smokeLabels.sort((a,b)=>Number(b.hover)-Number(a.hover));
    for (const {item,u,hover} of smokeLabels) {
      point.copy(item.root.position);
      point.y+=u.radius*.78;
      const at=project(point);
      const timer=u.utilityType==='last-known'?'最后已知':'烟幕 '+(Math.ceil(u.remainingSec*10)/10).toFixed(1)+'s';
      if (item.label.textContent!==timer) item.label.textContent=timer;
      presentLabel(item.label,at,ctx,busy,hover ? 84 : 78,17);
    }
  }

  let overlay;
  function drawOrders(frame,ctx) {
    const routes = frame.showTelestrator ? frame.telestratorRoutes : undefined;
    const markers = frame.tacticalMarkers;
    if (!routes?.length && !markers?.length) {
      if (overlay) overlay.hidden=true;
      return;
    }
    if (!overlay) {
      overlay = labelLayer.ownerDocument.createElement('canvas');
      overlay.style.cssText='position:absolute;inset:0;width:100%;height:100%;pointer-events:none';
      labelLayer.prepend(overlay);
    }
    overlay.hidden=false;
    const g=overlay.getContext('2d');
    if (!g) return;
    const w=Math.ceil(ctx.width*2), h=Math.ceil(ctx.height*2);
    if (overlay.width!==w || overlay.height!==h) { overlay.width=w; overlay.height=h; }
    g.setTransform(2,0,0,2,0,0);
    g.clearRect(0,0,w,h);
    g.globalAlpha=.83;
    g.lineWidth=1.7;
    g.font='bold 12px sans-serif';
    const pin=p=>project(newPlace(p,2));
    function ring(p,title) {
      g.beginPath();
      g.arc(p.x,p.y,12+3*Math.sin(ctx.time*4),0,Math.PI*2);
      g.stroke();
      if (title) g.fillText(title,p.x+10,p.y-14);
    }
    for (const r of routes??[]) {
      const points=r.points.map(pin);
      if (points.length<2) continue;
      g.strokeStyle=g.fillStyle=r.color??'#ffd34e';
      g.setLineDash(r.kind==='push'||r.kind==='rally'?[]:[6,4]);
      g.beginPath();
      for (const p of points) g.lineTo(p.x,p.y);
      g.stroke();
      g.setLineDash([]);
      const p=points.at(-1), q=points.at(-2), a=Math.atan2(p.y-q.y,p.x-q.x);
      g.beginPath();
      for (const d of [-.5,.5]) {g.moveTo(p.x,p.y);g.lineTo(p.x-9*Math.cos(a+d),p.y-9*Math.sin(a+d));}
      g.stroke();
      if(r.kind==='decoy'||r.kind==='rally')ring(r.kind==='decoy'?p:points[0],r.label);
      if(r.kind==='beats')points.forEach((v,i)=>g.fillText(['①烟','②闪','③突'][i],v.x,v.y-10));
    }
    g.strokeStyle=g.fillStyle='#67ffe2';
    for (const m of markers??[]) ring(pin(m.position),m.label);
  }

  function update(frame,ctx) {
    if (disposed) return {smokes:0,shots:0,impacts:0,waves:0,recentEffects:0};
    const time=finiteClock(ctx.time);
    drawOrders(frame,ctx);
    if (!stamp || ctx.changed) sync(frame,time,ctx.frozen);
    stamp++;
    const busy=[...(ctx.reserved??[])];
    const zoom=clamp(ctx.zoom??1,.75,4);
    const detail=ctx.width>=900 || (ctx.width>=380 && zoom>=1.48);
    const rows=[...actors.values()].sort((a,b)=>b.rank-a.rank);
    const mix=ctx.frozen ? 1 : -Math.expm1(-clamp(ctx.dt,0,.067)*29);
    // Compress only the puck rims in a close stack. World positions, sight
    // distances, headings and the authoritative match remain untouched.
    for (const node of rows) {
      if (!node.player.alive) continue;
      const pos=node.shape.root.position;
      pos.lerp(node.target,mix);
      // Sample the same baked display elevation as the ramps after planar
      // interpolation, so no token dives into an elevated landing.
      const leap=node.player.ledgeJump;
      if(leap){
        const t=leap.progress;
        pos.y=ground(leap.from.x,leap.from.y)*(1-t)+ground(leap.to.x,leap.to.y)*t+34*t*(1-t);
      } else if (ground!==flatHeight) pos.y=ground(pos.x+half,pos.z+half);
    }
    for(const node of rows) {
      const {player:p, shape, vision, label}=node;
      const alive=p.alive===true;
      vision.root.visible=alive && !p.ledgeJump && !(p.blindTimer>0) && visualCombat(frame.roundPhase);
      node.pin=undefined;
      if(!alive) { label.hidden=true; continue; }
      const radius=shape.radius??19;
      const diameter=radius*2+2;
      let separation=diameter*diameter;
      for (const other of rows) {
        if (other!==node && other.player.alive)
          separation=Math.min(separation,planarDistance2(shape.root.position,other.shape.root.position));
      }
      const scale=Math.max(.59,Math.sqrt(separation)/diameter);
      shape.root.scale.set(scale,1,scale);
      node.heading+=shortestTurn(node.heading,p.facingRad)*mix;
      shape.bearing.rotation.y=-node.heading;
      shape.ult.material.opacity=shape.ult.visible ? .31+.48*Math.sin(time*3.4+.4)**2 : 0;
      if (vision.root.visible) {
        const {x,z}=shape.root.position;
        vision.root.position.copy(shape.root.position);
        if (!node.fan || node.pov!==node.fan.pov || ((time>=node.fan.at+.036 || ctx.frozen) &&
            (Math.hypot(x-node.fan.x,z-node.fan.z)>1.15 ||
             Math.abs(shortestTurn(node.fan.angle,node.heading))>.033))) {
          vision.shape(map,{x:x+half,y:z+half},node.heading,node.pov);
          node.fan={x,z,angle:node.heading,pov:node.pov,at:time};
        }
      }
      point.copy(shape.root.position);
      point.y+=shape.pinHeight??10.3;
      const at=project(point);
      if (!Number.isFinite(at.x) || !Number.isFinite(at.y) ||
          at.x<0 || at.y<0 || at.x>ctx.width || at.y>ctx.height) { label.hidden=true; continue; }
      if (ctx.isOccluded && (!node.occlusion || stamp-node.occlusion.stamp>=5 ||
          Math.hypot(at.x-node.occlusion.x,at.y-node.occlusion.y)>8)) {
        node.occlusion={...at,stamp,hidden:ctx.isOccluded(point)};
      }
      if ((node.occlusion?.hidden && !node.pov) || (frame.following && node.pov)) {
        label.hidden=true;
        continue;
      }
      // Reserve every visible disc first, not only labels placed earlier in the loop.
      const edgeX=project(point.setX(point.x+radius*scale));
      const edgeZ=project(point.setX(shape.root.position.x).setZ(point.z+radius*scale));
      const rx=clamp(Math.hypot(edgeX.x-at.x,edgeZ.x-at.x),4,120);
      const ry=clamp(Math.hypot(edgeX.y-at.y,edgeZ.y-at.y),4,80);
      node.disc={left:at.x-rx,right:at.x+rx,top:at.y-ry,bottom:at.y+ry+3};
      busy.push(node.disc);
      node.pin=at;
    }
    for (const node of rows) {
      if (node.pin) nameplate(node,ctx,busy,detail);
    }

    let smokes=0,shots=0,impacts=0,ultimatePulses=0,waves=beacon.root.visible ? 1 : 0;
    for (const item of utilities.values()) {
      item.update(item.src,time);
      if (item.label) smokes++;
      else waves++;
    }
    smokeView=smokes ? {ctx,zoom,busy} : undefined;
    layoutSmoke(ctx.hover);

    for (const [id,fx] of effects) {
      const k=(time-fx.start)/fx.ttl;
      if (k>=1) {
        drop(fx);
        effects.delete(id);
        continue;
      }
      fx.update(clamp(k,0,1));
      if (fx.kind==='shot') shots++;
      else if(fx.kind==='impact') impacts++;
      else {waves++;if(id.startsWith('ult:'))ultimatePulses++;}
    }
    if (beacon.root.visible) beacon.update(time,frame.spikeTimerSec);
    return {smokes,shots,impacts,waves,ultimatePulses,recentEffects:seen.size};
  }

  return { update, hover:layoutSmoke, dispose() {
    if (disposed) return;
    disposed=true;
    overlay?.remove();
    for (const node of actors.values()) node.label.remove();
    for (const item of utilities.values()) item.label?.remove();
    actors.clear();
    utilities.clear();
    effects.clear();
    seen.clear();
    group.removeFromParent();
    disposeTree(group);
    deck?.dispose();
    group.clear();
    smokeView=undefined;
  }};
}
