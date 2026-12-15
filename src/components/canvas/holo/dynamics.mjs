import * as T from './vendor/three.module.js';
import { CORAL, GOLD, MINT, disposeTree } from './geometry.mjs';
import { clamp, fraction, mapToStage, shortestTurn } from './projection';
import { computeVisionConePolygon, isSegmentWalkable } from '../../../engine/Navigation';
import { glow, hoop, impactLife, plantedBeacon, pulse, signal, smoke, sparks, tracer } from './vfx.mjs';
import './dynamics.css';

const FAN_RAYS = 13;
const HP_SEGMENTS = 56;
const FX_LIMIT = 72;
const SEEN_LIMIT = FX_LIMIT * 4;
const SEEN_SECONDS = 2; // longest event admission window is .65 s of round time
const asPoint = value => value && Number.isFinite(value.x) && Number.isFinite(value.y);
const visualCombat = phase => phase === 'LIVE_ROUND' || phase === 'POST_PLANT' || phase === 'ROUND_END';
const canMove = (old, player) => Boolean(old?.alive && player.alive && old.deaths === player.deaths);
const finiteClock = t => Number.isFinite(t) ? t : 0;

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

export function fitNameplate(x,y,w,h,width,height,occupied) {
  const candidates = [[0,-8],[0,-h-14],[w*.44,-h-12],[-w*.44,-h-12],[0,-2*h-19]];
  for (const [dx,dy] of candidates) {
    const left = x + dx - w/2, top = y + dy - h, right = left + w, bottom = top + h;
    if (left < 7 || right > width-7 || top < 8 || bottom > height-8) continue;
    if (occupied.some(box => left < box.right+5 && right > box.left-5 &&
        top < box.bottom+4 && bottom > box.top-4)) continue;
    return { left, top, right, bottom };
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

function trackArc(r,width,height,segments,color,alpha) {
  const line=hoop(r,width,color,alpha,height,segments,false);
  line.renderOrder=7;
  return line;
}

function actorShape(color) {
  const root = new T.Group();
  root.name='holo-pro-actor';
  const pedestal = new T.Mesh(new T.CylinderGeometry(12.35,14.8,3.8,24),
    new T.MeshStandardMaterial({color:'#182b37',metalness:.41,roughness:.54,emissive:color,emissiveIntensity:.10}));
  pedestal.position.y=2.9;
  root.add(pedestal);

  const alive = new T.Group();
  const bearing = new T.Group();
  alive.add(bearing);
  const body = new T.Mesh(new T.CylinderGeometry(5.1,3.7,10,5),
    new T.MeshStandardMaterial({color:'#4d6a84',emissive:color,emissiveIntensity:.35,metalness:.23,roughness:.68,flatShading:true}));
  body.position.set(-.4,11.5,0);
  body.scale.set(.91,1,1.18);
  const armorPlate = new T.Mesh(new T.BoxGeometry(5.5,3.5,13.3),glow(color,.68,false));
  armorPlate.position.set(.2,15.3,0);
  armorPlate.rotation.z=-.15;
  const helmet = new T.Mesh(new T.IcosahedronGeometry(4.35,0),
    new T.MeshStandardMaterial({color:'#92a9bc',emissive:color,emissiveIntensity:.26,metalness:.25,roughness:.58,flatShading:true}));
  helmet.position.set(.7,20.5,0);
  helmet.scale.set(.96,1.12,1);
  const visor = new T.Mesh(new T.BoxGeometry(1.4,1.75,6.2),glow(color,.97));
  visor.position.set(4.25,21.15,0);
  visor.layers.enable(1);

  // 抽象立体剪影，不画真实人物或逐件枪械；前向尖头标记由实际朝向旋转。
  const needle = new T.Mesh(new T.ConeGeometry(2.4,6.1,3),glow(color,.85,false));
  needle.rotation.z=-Math.PI/2;
  needle.position.set(14,7.0,0);
  bearing.add(body,armorPlate,helmet,visor,needle);

  const outer = trackArc(15.0,2.4,5.1,48,color,.74);
  const bedLight = trackArc(16.8,1.7,1.35,48,color,.27);
  const hpTrack = trackArc(20.1,2.5,2.0,HP_SEGMENTS,'#273749',.84);
  const hp = trackArc(20.1,2.55,2.42,HP_SEGMENTS,'#b8ffe6',.95);
  hp.name='holo-pro-health';
  const ult = trackArc(24.2,1.45,2.49,48,GOLD,.8);
  ult.name='holo-pro-ult-full';
  const ready = new T.Mesh(new T.OctahedronGeometry(2.25),glow(GOLD,.85));
  ready.position.set(0,27.1,0);
  ready.name='holo-pro-ult-light';
  alive.add(outer,bedLight,hpTrack,hp,ult,ready);
  const carrier = new T.Mesh(new T.OctahedronGeometry(3.2),glow('#ff6c76',.81));
  carrier.position.set(0,25,0);
  carrier.name='holo-pro-carried-spike';
  alive.add(carrier);

  const ghost = new T.Group();
  ghost.name='holo-pro-ghost';
  const echo = new T.Mesh(new T.CylinderGeometry(5.1,4,10.7,5),
    new T.MeshBasicMaterial({color:'#829baa',wireframe:true,transparent:true,opacity:.20,depthWrite:false}));
  echo.position.set(0,9.5,0);
  echo.rotation.z=.19;
  const headTrace = new T.Mesh(new T.IcosahedronGeometry(3.9,0),
    new T.MeshBasicMaterial({color:'#a8b9c2',wireframe:true,transparent:true,opacity:.18,depthWrite:false}));
  headTrace.position.set(-2.9,16.9,0);
  ghost.add(echo,headTrace,trackArc(16.3,1.1,1.5,36,'#7993a3',.23));

  root.add(alive,ghost);
  return {
    root, bearing, alive, ghost, carrier, hp, ult, ready, pedestal,
    tint(next) {
      for (const mesh of [armorPlate,visor,needle,outer,bedLight]) mesh.material.color.set(next);
      for (const mesh of [pedestal,body,helmet]) mesh.material.emissive.set(next);
    },
  };
}

function visionMesh(color) {
  const root=new T.Group();
  root.name='holo-pro-vision';
  const coords=new Float32Array(FAN_RAYS*9);
  const colors=new Float32Array(coords.length);
  for(let i=0;i<FAN_RAYS;i++) colors.set([1,1,1,.34,.52,.63,.34,.52,.63],i*9);
  const geometry=new T.BufferGeometry()
    .setAttribute('position',new T.BufferAttribute(coords,3))
    .setAttribute('color',new T.BufferAttribute(colors,3));
  const mat=glow(color,.135);
  mat.vertexColors=true;
  const volume=new T.Mesh(geometry,mat);
  volume.frustumCulled=false;
  volume.renderOrder=4;

  const edgeCoords=new Float32Array((FAN_RAYS+2)*3);
  const outline=new T.LineLoop(new T.BufferGeometry().setAttribute('position',new T.BufferAttribute(edgeCoords,3)),
    new T.LineBasicMaterial({color,transparent:true,opacity:.25,depthWrite:false,blending:T.AdditiveBlending}));
  outline.renderOrder=5;
  outline.frustumCulled=false;
  root.add(volume,outline);

  return {root, tint(hex) { mat.color.set(hex); outline.material.color.set(hex); },
    shape(map,position,angle,pov) {
      const fan=computeVisionConePolygon(map,position,angle,Math.PI*.41,pov ? 138 : 104,FAN_RAYS);
      edgeCoords.set([0,12.3,0],0);
      for(let i=1;i<fan.length;i++){
        const end=fan[i];
        const x=end.x-position.x, z=end.y-position.y;
        edgeCoords.set([x,4.2 + Math.min(5,Math.hypot(x,z)*.045),z],i*3);
      }
      for(let i=0;i<FAN_RAYS;i++){
        const a=(i+1)*3, b=(i+2)*3;
        coords.set([0,12.3,0,edgeCoords[a],edgeCoords[a+1],edgeCoords[a+2],
          edgeCoords[b],edgeCoords[b+1],edgeCoords[b+2]],i*9);
      }
      geometry.attributes.position.needsUpdate=true;
      outline.geometry.attributes.position.needsUpdate=true;
      mat.opacity=pov ? .21 : .14;
      outline.material.opacity=pov ? .41 : .26;
    },
  };
}

function readActor(node,player,scene,frame,half) {
  const target=node.target;
  target.set(player.position.x-half,0,player.position.y-half);
  const position=node.shape.root.position;
  const cut=frame.positionCuts?.[player.playerId];
  if (!node.placed || !canMove(node.player,player) || node.cut!==cut ||
     position.distanceToSquared(target)>29**2 ||
     (position.distanceToSquared(target)>.01 && !isSegmentWalkable(scene,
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
  const hp=fraction(player.hp,100);
  shape.alive.visible=alive;
  shape.ghost.visible=!alive;
  shape.pedestal.material.emissiveIntensity=alive ? .105 : .014;
  shape.hp.geometry.setDrawRange(0,6*Math.ceil(hp*HP_SEGMENTS));
  shape.hp.material.color.set(hp>.58 ? '#bafbea' : hp>.25 ? '#ffbc8d' : '#ff716e');
  shape.ult.visible=ready;
  shape.ready.visible=ready;
  shape.carrier.visible=alive && player.hasSpike===true && frame.spikePlanted!==true;
  label.dataset.pov=String(node.pov);
  label.dataset.ultFull=String(ready);
  if (label.textContent!==player.handle) label.textContent=player.handle;
}

function presentLabel(label, at, ctx, busy, zoomScale, occluded=false) {
  if(!Number.isFinite(at.x) || !Number.isFinite(at.y)) { label.hidden=true; return; }
  const naturalWidth=clamp(Array.from(label.textContent??'').reduce((n,ch)=>n+(ch.charCodeAt(0)>255 ? 11 : 6.9),16),29,136);
  const box=fitNameplate(at.x,at.y,naturalWidth*zoomScale,17*zoomScale,ctx.width,ctx.height,busy);
  label.hidden=!box;
  if (!box) return;
  busy.push(box);
  label.style.width=naturalWidth+'px';
  label.style.transform='translate3d('+box.left.toFixed(1)+'px,'+box.top.toFixed(1)+'px,0) scale('+zoomScale+')';
  label.dataset.occluded=String(occluded);
}

export function createHoloDynamics({scene,map,labelLayer,project}) {
  const group=new T.Group();
  group.name='holo-pro-dynamic-layer';
  scene.add(group);
  const actors=new Map(), utilities=new Map(), effects=new Map(), seen=new Map();
  const half=map.coordinateSpace/2;
  const point=new T.Vector3();
  const newPlace=(p,y=0)=>new T.Vector3(...mapToStage(p,map.coordinateSpace,y));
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
        const shape=actorShape(MINT);
        const vision=visionMesh(MINT);
        const label=createLabel(labelLayer,'holo-pro-name');
        node={shape,vision,label,placed:false,target:new T.Vector3(),heading:p.facingRad};
        actors.set(p.playerId,node);
        group.add(shape.root,vision.root);
      }
      readActor(node,p,map,frame,half);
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
        if (u.utilityType==='smoke') item.label=createLabel(labelLayer,'holo-pro-smoke-label');
        group.add(item.root);
      }
      item.src=u;
      item.root.position.set(u.position.x-half,0,u.position.y-half);
    }
    for (const [id,item] of utilities) {
      if (present.has(id)) continue;
      drop(item);
      utilities.delete(id);
    }
    beacon.root.visible=visualCombat(frame.roundPhase)&&frame.spikePlanted===true&&Boolean(asPoint(frame.spikePosition));
    if(beacon.root.visible) beacon.root.position.copy(newPlace(frame.spikePosition));
    if(!visualCombat(frame.roundPhase))return;

    const now=Date.now();
    for(const shot of frame.tracers??[]) {
      if (!asPoint(shot.from) || !asPoint(shot.to)) continue;
      const life=clamp((shot.durationMs??220)/1000,.045,.46);
      const age=recordedEffectAge(shot,frame.roundElapsedSec,now);
      if (age>=life) continue;
      addFx('shot:'+shot.id,'shot',time,age,()=>tracer(newPlace(shot.from,14),newPlace(shot.to,10),shot.color??'#9dc9de',life));
    }
    for(const hit of frame.damagePopups??[]) {
      if (!asPoint(hit.position) || !Number.isFinite(hit.amount) || hit.amount<=0) continue;
      const age=recordedEffectAge(hit,frame.roundElapsedSec,now);
      if(age>=impactLife(hit.headshot))continue;
      addFx('hit:'+hit.id,'impact',time,age,()=>sparks(newPlace(hit.position,11),hit.headshot));
    }
    // 职业能力击杀仅从事件显露中读，不把任意击杀补画成开火或爆头。
    for(const event of frame.killFeed??[]) {
      const where=event.victimPosition;
      const age=seconds-event.timestampSec;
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
        point.copy(item.root.position).setY(u.radius*.40);
        const center=project(point);
        const xEdge=project(point.setX(point.x+u.radius));
        const zEdge=project(point.setX(item.root.position.x).setZ(point.z+u.radius));
        hover=hoverInSmoke(pointer,center,xEdge,zEdge);
      }
      if (hover || zoom>=1.85) smokeLabels.push({item,u,hover});
    }
    smokeLabels.sort((a,b)=>Number(b.hover)-Number(a.hover));
    for (const {item,u,hover} of smokeLabels) {
      point.copy(item.root.position).setY(u.radius*.78);
      const at=project(point);
      const timer='烟幕 '+(Math.ceil(u.remainingSec*10)/10).toFixed(1)+'s';
      if (item.label.textContent!==timer) item.label.textContent=timer;
      presentLabel(item.label,at,ctx,busy,hover ? 1 : .86);
    }
  }

  function update(frame,ctx) {
    if (disposed) return {smokes:0,shots:0,impacts:0,waves:0,recentEffects:0};
    const time=finiteClock(ctx.time);
    if (!stamp || ctx.changed) sync(frame,time,ctx.frozen);
    stamp++;
    const busy=[...(ctx.reserved??[])];
    const zoom=clamp(ctx.zoom??1,.75,4);
    const labelScale=zoom>=1.92 ? 1 : zoom>=1.42 ? .87 : .72;
    const rows=[...actors.values()].sort((a,b)=>Number(b.pov)-Number(a.pov));
    const mix=ctx.frozen ? 1 : -Math.expm1(-clamp(ctx.dt,0,.067)*29);
    for(const node of rows) {
      const {player:p, shape, vision, label}=node;
      const alive=p.alive===true;
      vision.root.visible=alive && !(p.blindTimer>0) && visualCombat(frame.roundPhase);
      label.hidden=true;
      if(!alive) continue;
      shape.root.position.lerp(node.target,mix);
      node.heading+=shortestTurn(node.heading,p.facingRad)*mix;
      shape.bearing.rotation.y=-node.heading;
      shape.ult.material.opacity=shape.ult.visible ? .31+.48*Math.sin(time*3.4+.4)**2 : 0;
      shape.ready.material.opacity=shape.ult.material.opacity;
      if (vision.root.visible && (!node.fan || node.pov!==node.fan.pov ||
           ((time>=node.fan.at+.036 || ctx.frozen) &&
             (Math.hypot(p.position.x-node.fan.x,p.position.y-node.fan.y)>1.15 ||
              Math.abs(shortestTurn(node.fan.angle,p.facingRad))>.033)))) {
        vision.shape(map,p.position,p.facingRad,node.pov);
        vision.root.position.copy(node.target);
        node.fan={x:p.position.x,y:p.position.y,angle:p.facingRad,pov:node.pov,at:time};
      }
      point.copy(shape.root.position).setY(23.2);
      const at=project(point);
      if (!Number.isFinite(at.x) || !Number.isFinite(at.y) ||
          at.x<0 || at.y<0 || at.x>ctx.width || at.y>ctx.height)continue;
      if (ctx.isOccluded && (!node.occlusion || stamp-node.occlusion.stamp>=5 ||
          Math.hypot(at.x-node.occlusion.x,at.y-node.occlusion.y)>8)) {
        node.occlusion={...at,stamp,hidden:ctx.isOccluded(point)};
      }
      const covered=node.occlusion?.hidden===true;
      if (covered && !node.pov) continue;
      // In POV the subject already has a pinned HUD. Leave the sightline clear.
      if (frame.following && node.pov) continue;
      const pin=project(point.setY(28.5));
      presentLabel(label,pin,ctx,busy,labelScale,covered);
    }

    let smokes=0,shots=0,impacts=0,waves=beacon.root.visible ? 1 : 0;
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
      else waves++;
    }
    if (beacon.root.visible) beacon.update(time,frame.spikeTimerSec);
    return {smokes,shots,impacts,waves,recentEffects:seen.size};
  }

  return { update, hover:layoutSmoke, dispose() {
    if (disposed) return;
    disposed=true;
    for (const node of actors.values()) node.label.remove();
    for (const item of utilities.values()) item.label?.remove();
    actors.clear();
    utilities.clear();
    effects.clear();
    seen.clear();
    group.removeFromParent();
    disposeTree(group);
    group.clear();
    smokeView=undefined;
  }};
}
