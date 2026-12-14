import * as T from './vendor/three.module.js';
import { addStageGeometry, CORAL, disposeTree, GOLD, INK, MINT } from './geometry.mjs';
import { clamp, mapToStage, orbitView, shortestTurn, smoothTo } from './projection';
import { hoop, pulse, signal, smoke, sparks, tracer } from './vfx.mjs';

const YAW0=-.32;
const PITCH0=Math.PI/4;
const maxDpr=1.45;
const v=()=>new T.Vector3();
const makeEl=(layer,className,text='',part='div')=>{
  const el=document.createElement(part);
  el.className=className;
  el.textContent=text;
  layer.append(el);
  return el;
};

function token(layer,player) {
  const root=new T.Group();
  const bearing=new T.Group();
  const base=new T.Mesh(new T.CylinderGeometry(12,16,4,32),new T.MeshStandardMaterial({
    color:'#21323d',roughness:.54,metalness:.43,emissive:'#132e39',emissiveIntensity:.34,
  }));
  base.position.y=3;
  const cap=new T.Mesh(new T.CylinderGeometry(6.8,9.4,5.5,12),new T.MeshBasicMaterial({color:MINT}));
  cap.position.y=9;
  const halo=hoop(19,2.2,MINT,.69,1.8);
  const outer=hoop(23,3.5,MINT,.15,1.35);
  const arrow=new T.Mesh(new T.ConeGeometry(5,11,4),new T.MeshBasicMaterial({color:MINT}));
  arrow.rotation.z=-Math.PI*.5;
  arrow.position.set(19,6,0);
  const coneShape=new T.Shape([new T.Vector2(8,0),new T.Vector2(49,-17),new T.Vector2(49,17)]);
  const cone=new T.Mesh(new T.ShapeGeometry(coneShape),new T.MeshBasicMaterial({
    color:MINT,transparent:true,opacity:.20,side:T.DoubleSide,depthWrite:false,
    blending:T.AdditiveBlending,
  }));
  cone.rotation.x=-Math.PI*.5;
  cone.position.y=1.35;
  bearing.add(cone,arrow);
  const spike=new T.Mesh(new T.OctahedronGeometry(3.5),new T.MeshBasicMaterial({color:GOLD}));
  spike.position.y=17;
  root.add(base,cap,halo,outer,bearing,spike);

  const label=makeEl(layer,'holo-player');
  const name=makeEl(label,'holo-player-name',player.handle,'span');
  const meter=makeEl(label,'holo-health','','span');
  const bar=makeEl(meter,'holo-health__now','','i');
  const colors=[cap,arrow,halo,outer,cone];
  return {root,bearing,spike,halo,label,name,bar,colors,heading:player.facingRad,target:v(),placed:false,side:undefined};
}

function removeNode(scene,node){
  scene.remove(node.root);
  node.label?.remove();
  disposeTree(node.root);
}

export function createHoloStage(host,labels,map,getFrame,onUnavailable) {
  let renderer;
  let mask;
  let ro;
  let visibleObserver;
  let raf=0, disposed=false;
  const scene=new T.Scene();
  const cleanup=[];
  const camera=new T.OrthographicCamera(-1,1,1,-1,1,4100);
  const sites=[];
  const actors=new Map(), utilities=new Map(), effects=new Map(), usedFx=new Set(), lastUlt=new Set();
  const focusPoint=v();
  const goal=v();
  const orbit={yaw:YAW0,pitch:PITCH0,zoom:1};
  const target={...orbit};
  const mark=v();
  const occupied=[];
  let last=performance.now(), eventClock=0, width=0, height=0, inView=true, dirty=true, activePointer;
  let prior, roundKey;
  function listen(element,type,fn,opts){
    element.addEventListener(type,fn,opts);
    cleanup.push(()=>element.removeEventListener(type,fn,opts));
  }
  function dispose(){
    if(disposed)return;
    disposed=true;
    cancelAnimationFrame(raf);
    ro?.disconnect();
    visibleObserver?.disconnect();
    cleanup.forEach(fn=>fn());
    disposeTree(scene);
    mask?.dispose();
    if(renderer){
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
    }
    labels.replaceChildren();
  }
  function fallback(){
    dispose();
    onUnavailable();
  }
  function setFocus(id){
    const site=map.siteZones.find(z=>z.site===id);
    if(site){
      goal.set(...mapToStage(site.center,map.coordinateSpace));
      target.zoom=2.45;
    }else{
      goal.set(0,0,0);
      Object.assign(target,{yaw:YAW0,pitch:PITCH0,zoom:1});
    }
    dirty=true;
  }
  function place(p,h=0){
    return new T.Vector3(...mapToStage(p,map.coordinateSpace,h));
  }
  function screen(pos){
    mark.copy(pos).project(camera);
    return {x:(mark.x*.5+.5)*width,y:(.5-mark.y*.5)*height};
  }
  function positionLabel(el,at,top=0){
    const xy=screen(at);
    el.hidden=xy.x<16||xy.y<15||xy.x>width-16||xy.y>height-15;
    if(!el.hidden)el.style.transform='translate('+xy.x.toFixed(1)+'px,'+(xy.y-top).toFixed(1)+'px) translate(-50%,-100%)';
    return xy;
  }
  function age(clipped,frame){
    if (!Number.isFinite(clipped.createdAtMs)) return Infinity;
    // A paused checkpoint may still contain the real last millisecond of a gunfight.
    return frame.paused ? 0 : Math.max(0,(Date.now()-clipped.createdAtMs)/1000);
  }
  function useFx(id,show){
    if(usedFx.has(id))return;
    usedFx.add(id);
    const fx=show();
    if(!fx)return;
    fx.start=eventClock-(fx.age??0);
    scene.add(fx.root);
    effects.set(id,fx);
  }
  function stepFrame(frame){
    const key=frame.roundNumber;
    if(key!==roundKey){
      roundKey=key;
      for(const collection of [effects,utilities]) {
        for(const node of collection.values())removeNode(scene,node);
        collection.clear();
      }
      usedFx.clear();
      lastUlt.clear();
      for(const node of actors.values())node.placed=false;
    }
    for(const player of frame.players){
      let node=actors.get(player.playerId);
      if(!node){
        node=token(labels,player);
        actors.set(player.playerId,node);
        scene.add(node.root);
      }
      node.actor=player;
      node.target.set(...mapToStage(player.position,map.coordinateSpace));
      if(!node.placed||node.root.position.distanceToSquared(node.target)>74**2){
        node.root.position.copy(node.target);
        node.heading=player.facingRad;
        node.placed=true;
      }
      const visible=player.alive;
      const side=player.teamSide===frame.attackingSide ? CORAL : MINT;
      if(node.side!==side){
        node.side=side;
        node.colors.forEach(mesh=>mesh.material.color.set(side));
        node.label.style.setProperty('--holo-side',side);
      }
      node.label.dataset.pov=String(frame.povPlayerId===player.playerId);
      node.bar.style.transform='scaleX('+clamp(player.hp/100,0,1)+')';
      node.root.visible=visible;
      node.spike.visible=player.hasSpike;
      if(!visible)node.label.hidden=true;
      if(player.alive && player.ultimateSec>0 && !lastUlt.has(player.playerId)){
        const p=place(player.position);
        const key=player.playerId+':'+frame.roundElapsedSec;
        useFx('ult:'+key,()=>pulse(p,GOLD));
        lastUlt.add(player.playerId);
      }else if(!player.ultimateSec){
        lastUlt.delete(player.playerId);
      }
    }
    for (const [id,node] of actors) if (!frame.players.some(p=>p.playerId===id)){
      removeNode(scene,node);
      actors.delete(id);
    }
    const liveUtilities=frame.activeUtilities??[];
    for(const [id,item] of utilities) if(!liveUtilities.some(u=>u.id===id&&u.remainingSec>0)){
      removeNode(scene,item);
      utilities.delete(id);
    }
    for(const u of liveUtilities){
      if(u.remainingSec<=0 || !Number.isFinite(u.radius) || u.radius<=0)continue;
      let item=utilities.get(u.id);
      if(!item){
        item=u.utilityType==='smoke'
          ? smoke(u,place(u.position))
          : signal(u,place(u.position),u.endPosition&&place(u.endPosition));
        item.kind=u.utilityType;
        if(u.utilityType==='smoke')item.label=makeEl(labels,'holo-smoke');
        item.at=place(u.position,u.utilityType==='smoke' ? u.radius*.73+7 : 0);
        utilities.set(u.id,item);
        scene.add(item.root);
      }
      item.u=u;
      if(item.label)item.label.textContent='烟幕  '+u.remainingSec.toFixed(1)+'s';
    }
    if(frame.spikePosition){
      if(!scene.getObjectByName('spike')) {
        const spike=new T.Group();
        spike.name='spike';
        const crystal=new T.Mesh(new T.OctahedronGeometry(7),new T.MeshBasicMaterial({color:GOLD}));
        crystal.position.y=9;
        spike.add(crystal,hoop(18,2,GOLD,.94,2));
        scene.add(spike);
      }
      scene.getObjectByName('spike').position.copy(place(frame.spikePosition));
    }
    const spike=scene.getObjectByName('spike');
    if(spike)spike.visible=!!frame.spikePosition;

    const live=frame.roundPhase==='LIVE_ROUND'||frame.roundPhase==='POST_PLANT'||frame.roundPhase==='ROUND_END';
    if(!live)return;
    for(const shot of frame.tracers??[])useFx('shot:'+shot.id,()=>{
      const ttl=(shot.durationMs??220)/1000;
      const elapsed=age(shot,frame);
      if(elapsed>=ttl)return null;
      const fx=tracer(place(shot.from,11),place(shot.to,10),shot.color??GOLD,ttl);
      return {...fx,age:elapsed,kind:'shot'};
    });
    for(const hit of frame.damagePopups??[])useFx('strike:'+hit.id,()=>{
      const fx=sparks(place(hit.position,11),hit.headshot);
      const elapsed=age(hit,frame);
      return elapsed>=fx.ttl ? null : {...fx,age:elapsed,kind:'impact'};
    });
    for(const event of frame.killFeed??[]) {
      const pt=event.victimPosition??event.killPosition;
      if(event.roundNumber===roundKey&&event.abilityId&&pt&&Math.abs((frame.roundElapsedSec??0)-event.timestampSec)<=.8) {
        useFx('ability-kill:'+event.id,()=>pulse(place(pt),GOLD));
      }
    }
    for(const item of frame.abilityHighlights??[]){
      const player=frame.players.find(p=>p.playerId===item.playerId);
      if(player)useFx('ability-play:'+item.playerId+':'+item.label,()=>pulse(place(player.position),MINT));
    }
  }
  function draw(now){
    if(disposed)return;
    const frame=getFrame();
    const dt=clamp((now-last)/1000,0,.067);
    last=now;
    raf=requestAnimationFrame(draw);
    if(!width || !height || !inView)return;
    try {
      const moving=Object.keys(orbit).some(k=>orbit[k]!==target[k])||focusPoint.distanceToSquared(goal)>.02;
      const frozen=frame.paused||frame.roundPhase==='TACTICAL_TIMEOUT';
      if(frozen && frame===prior && !moving && !dirty)return;
      if(!frozen)eventClock+=dt;
      if(frame!==prior){
        stepFrame(frame);
        prior=frame;
      }
      for (const k of Object.keys(orbit)) orbit[k]=smoothTo(orbit[k],target[k],dt);
      focusPoint.lerp(goal,-Math.expm1(-dt*14));
      const planar=Math.cos(orbit.pitch)*1800;
      camera.position.set(focusPoint.x+Math.sin(orbit.yaw)*planar,Math.sin(orbit.pitch)*1800,focusPoint.z+Math.cos(orbit.yaw)*planar);
      camera.lookAt(focusPoint);
      const ortho=orbitView(orbit.zoom,width/height,orbit.yaw,map.coordinateSpace);
      camera.left=-ortho.halfWidth;
      camera.right=ortho.halfWidth;
      camera.top=ortho.halfHeight;
      camera.bottom=-ortho.halfHeight;
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
      for(const site of sites)positionLabel(site.label,site.at);
      for(const item of utilities.values()){
        item.update(item.u,eventClock);
        if(item.label)positionLabel(item.label,item.at);
      }
      let tracers=0, impacts=0, waves=0;
      for(const [id,fx] of effects){
        const progress=(eventClock-fx.start)/fx.ttl;
        if(progress>=1){
          removeNode(scene,fx);
          effects.delete(id);
        }else{
          fx.update(progress);
          if(fx.kind==='shot')tracers++;
          else if(fx.kind==='impact')impacts++;
          else waves++;
        }
      }
      // Give the active POV first claim on label space, then nudge the other nameplates.
      occupied.length=0;
      const ordered=[...actors.values()].sort((a,b)=>Number(b.label.dataset.pov==='true')-Number(a.label.dataset.pov==='true'));
      for(const node of ordered){
        const p=node.actor;
        if(!node.root.visible)continue;
        const t=frozen ? 1 : -Math.expm1(-dt*25);
        node.root.position.lerp(node.target,t);
        node.heading+=shortestTurn(node.heading,p.facingRad)*t;
        node.bearing.rotation.y=-node.heading;
        node.halo.material.opacity=node.label.dataset.pov==='true' ? 1 : .70;
        const xy=screen(mark.copy(node.root.position).setY(20));
        const w=p.handle.length*6.8+10;
        node.label.hidden=xy.x<26||xy.y<44||xy.x>width-26||xy.y>height-26;
        if(node.label.hidden)continue;
        let y=xy.y;
        for(let i=0;i<4 && occupied.some(o=>Math.abs(o.x-xy.x)<(w+o.w)/2+4&&Math.abs(o.y-y)<23);i++) y-=23;
        if(y<36){node.label.hidden=true;continue}
        occupied.push({x:xy.x,y,w});
        node.label.style.transform='translate('+xy.x.toFixed(1)+'px,'+y.toFixed(1)+'px) translate(-50%,-100%)';
      }
      renderer.render(scene,camera);
      const smokes=[...utilities.values()].filter(o=>o.kind==='smoke').length;
      const stats={view:'ready',smokes,shots:tracers,
        impacts,waves:utilities.size-smokes+waves,
        zoom:orbit.zoom.toFixed(3),yaw:orbit.yaw.toFixed(3),round:roundKey??0,time:(frame.roundElapsedSec??0).toFixed(2)};
      for(const [k,val] of Object.entries(stats))if(host.dataset[k]!==String(val))host.dataset[k]=String(val);
      dirty=false;
    } catch {
      fallback();
    }
  }
  try {
    renderer=new T.WebGLRenderer({antialias:true,alpha:false,powerPreference:'low-power'});
    const canvas=renderer.domElement;
    if(renderer.getContext().isContextLost() || renderer.capabilities.maxTextureSize<1024)throw new Error('WebGL resource limit');
    renderer.setClearColor(INK);
    canvas.dataset.testid='holo-webgl';
    canvas.tabIndex=0;
    canvas.setAttribute('aria-label','隐世修所全息沙盘，只读观赛，拖动旋转，滚轮或正负键缩放');
    const caption=makeEl(labels,'holo-stage-origin','N  /  0,0','span');
    sites.push({label:caption,at:place({x:0,y:0},1)});
    for(const s of map.siteZones){
      const label=makeEl(labels,'holo-site',s.site,'span');
      sites.push({label,at:place(s.center,5)});
    }
    mask=addStageGeometry(scene,map);
    host.append(canvas);
    listen(canvas,'webglcontextlost',event=>{event.preventDefault();fallback()});
    listen(canvas,'wheel',event=>{
      event.preventDefault();
      const scaled=event.deltaY*(event.deltaMode===1?18:event.deltaMode===2?500:1);
      target.zoom=clamp(target.zoom*Math.exp(-scaled*.00155),.9,3.7);
      dirty=true;
    },{passive:false});
    listen(canvas,'pointerdown',event=>{
      if(!event.isPrimary||event.button!==0)return;
      canvas.setPointerCapture(event.pointerId);
      activePointer={x:event.clientX,y:event.clientY};
    });
    listen(canvas,'pointermove',event=>{
      if(!activePointer||!canvas.hasPointerCapture(event.pointerId))return;
      target.yaw=clamp(target.yaw-(event.clientX-activePointer.x)*.0066,-.78,.78);
      target.pitch=clamp(target.pitch+(event.clientY-activePointer.y)*.0019,.65,.96);
      activePointer={x:event.clientX,y:event.clientY};
      dirty=true;
    });
    listen(canvas,'lostpointercapture',()=>{activePointer=undefined});
    listen(canvas,'keydown',event=>{
      const amount=event.key==='+'||event.key==='=' ? 1 : event.key==='-' ? -1 : 0;
      const turn=event.key==='ArrowLeft' ? -.14 : event.key==='ArrowRight' ? .14 : 0;
      if(!amount&&!turn&&event.key!=='Home')return;
      event.preventDefault();
      if(event.key==='Home')setFocus('overview');
      else{
        target.zoom=clamp(target.zoom+amount*.25,.9,3.7);
        target.yaw=clamp(target.yaw+turn,-.78,.78);
      }
      dirty=true;
    });
    ro=new ResizeObserver(([entry])=>{
      width=Math.round(entry.contentRect.width);
      height=Math.round(entry.contentRect.height);
      if(width&&height){
        renderer.setPixelRatio(Math.min(maxDpr,window.devicePixelRatio||1));
        renderer.setSize(width,height,false);
        dirty=true;
      }
    });
    ro.observe(host);
    visibleObserver=new IntersectionObserver(([entry])=>{inView=entry.isIntersecting;if(inView)dirty=true});
    visibleObserver.observe(host);
    raf=requestAnimationFrame(draw);
    return {focus:setFocus,dispose};
  }catch(error){
    dispose();
    throw error;
  }
}
