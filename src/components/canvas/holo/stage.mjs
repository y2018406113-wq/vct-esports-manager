import * as T from './vendor/three.module.js';
import { addStageGeometry, disposeTree, INK } from './geometry.mjs';
import { createAccentBloom } from './bloom.mjs';
import { createHoloDynamics } from './dynamics.mjs';
import { clamp, mapToStage, orbitView, smoothTo } from './projection';
import { proMapProfile } from './mapProfiles';
import { extraProfiles } from './edgeProfiles.mjs';
import { visualCollisionPolygons } from './overlap.mjs';
import { createFramePump, PixelBudget } from './framePacing';
import { followPose } from './pov';
const PITCH0=Math.PI/4;
const frameKeys=['yaw','pitch','zoom'];
const v=()=>new T.Vector3();

export function createHoloStage(host,labels,map,onUnavailable,onFocusChange) {
  const profile=proMapProfile(map.id,extraProfiles), yaw0=profile.overviewYaw??-.32;
  let renderer, geometryMask, bloom, dynamics, ro, observer;
  let disposed=false;
  const pump=createFramePump(draw);
  const pixels=new PixelBudget();
  const scene=new T.Scene();
  const cleanups=[];
  const aerial=new T.OrthographicCamera(-1,1,1,-1,1,4100);
  const chase=new T.PerspectiveCamera(44,1,1,3000);
  const subject=v(), forward=v();
  const cutaway=new Set();
  let camera=aerial, pose;
  const sites=[];
  const bearing=document.createElement('span');
  bearing.className='holo-bearing';
  bearing.hidden=true;
  labels.append(bearing);
  const obstructions=[];
  const occluderRay=new T.Raycaster();
  const rayHits=[];
  const mouse=new T.Vector2();
  const focusPoint=v();
  const orbit={yaw:yaw0,pitch:PITCH0,zoom:1};
  const target={...orbit};
  const mark=v();
  let flight=null, hover=null, activePointer=null, activeFocus='overview';
  let last, eventClock=0, width=0, height=0, inView=false;
  let drawWidth=0, drawHeight=0, pixelRatio=0, paused=true, suspended=false;

  function visibility(){
    const active=inView && !suspended && !document.hidden && width>0 && height>0;
    if(!active){
      last=undefined;
      pixels.resetSampling();
    }
    pump.setVisible(active);
  }

  function listen(element,type,fn,opts){
    element.addEventListener(type,fn,opts);
    cleanups.push(()=>element.removeEventListener(type,fn,opts));
  }
  function dispose(){
    if(disposed)return;
    disposed=true;
    pump.dispose();
    ro?.disconnect();
    observer?.disconnect();
    cleanups.forEach(clean=>clean());
    dynamics?.dispose();
    disposeTree(scene);
    geometryMask?.dispose();
    bloom?.dispose();
    if(renderer){
      renderer.dispose();
      if(!renderer.getContext().isContextLost())renderer.forceContextLoss();
      renderer.domElement.remove();
    }
    labels.replaceChildren();
  }
  function fallback(){dispose();onUnavailable();}
  function goalFor(id){
    const site=map.siteZones.find(z=>z.site===id);
    return new T.Vector3(...(site ? mapToStage(site.center,map.coordinateSpace) : [0,0,0]));
  }
  function setFocus(id){
    const overview=id==='overview';
    if(!overview && !map.siteZones.some(zone=>zone.site===id))return;
    if(overview){target.yaw=yaw0;target.pitch=PITCH0}
    target.zoom=overview?1:(profile.siteZoom?.[id]??2.32);
    flight={start:performance.now(),point0:focusPoint.clone(),point1:goalFor(id),zoom0:orbit.zoom,id};
    onFocusChange?.(id);
    pump.wake();
  }
  function project(pos){
    mark.copy(pos).project(camera);
    if(camera===chase && (mark.z< -1 || mark.z>1))return {x:-999,y:-999};
    return {x:(mark.x*.5+.5)*width,y:(.5-mark.y*.5)*height};
  }
  function isOccluded(pos){
    mark.copy(pos).project(camera);
    if(Math.abs(mark.x)>1 || Math.abs(mark.y)>1)return false;
    mouse.set(mark.x,mark.y);
    occluderRay.setFromCamera(mouse,camera);
    occluderRay.far=Math.max(0,occluderRay.ray.origin.distanceTo(pos)-1);
    rayHits.length=0;
    return occluderRay.intersectObjects(obstructions,false,rayHits).length>0;
  }
  function positionSites() {
    const reserved=[{left:5,top:4,right:pose?168:130,bottom:78},
      {left:0,top:height-70,right:width,bottom:height}];
    if(pose){
      // Reserve the instrument and the pawn, not just the text controls.
      reserved.push({left:width-104,top:4,right:width,bottom:55},
        {left:width*.37,top:height*.51,right:width*.63,bottom:height*.79});
    }
    for (const s of sites) {
      const xy=project(s.at), el=s.el;
      el.hidden=xy.x<24||xy.y<27||xy.x>width-24||xy.y>height-24 ||
        reserved.some(b=>xy.x+12>b.left && xy.x-12<b.right && xy.y>b.top && xy.y-20<b.bottom);
      if(el.hidden)continue;
      el.style.transform='translate('+xy.x.toFixed(1)+'px,'+xy.y.toFixed(1)+'px) translate(-50%,-100%)';
      reserved.push({left:xy.x-12,right:xy.x+12,top:xy.y-20,bottom:xy.y});
    }
    return reserved;
  }
  function orbitCamera(now,dt){
    camera=aerial;
    if(flight){
      const p=clamp((now-flight.start)/675,0,1);
      const ease=p*p*(3-2*p);
      focusPoint.lerpVectors(flight.point0,flight.point1,ease);
      orbit.zoom=T.MathUtils.lerp(flight.zoom0,target.zoom,ease);
      if(p===1){activeFocus=flight.id;flight=null;}
    } else orbit.zoom=smoothTo(orbit.zoom,target.zoom,dt);
    orbit.yaw=smoothTo(orbit.yaw,target.yaw,dt);
    orbit.pitch=smoothTo(orbit.pitch,target.pitch,dt);
    const planar=Math.cos(orbit.pitch)*1800;
    camera.position.set(focusPoint.x+Math.sin(orbit.yaw)*planar,Math.sin(orbit.pitch)*1800,focusPoint.z+Math.cos(orbit.yaw)*planar);
    camera.lookAt(focusPoint);
    const view=orbitView(orbit.zoom,width/height,orbit.yaw,map.coordinateSpace);
    camera.left=-view.halfWidth;
    camera.right=view.halfWidth;
    camera.top=view.halfHeight;
    camera.bottom=-view.halfHeight;
  }

  function followCamera(){
    camera=chase;
    activePointer=null;
    camera.aspect=width/height;
    // Map +y is stage +z. Keep the pawn below the centreline, looking down
    // the same heading as the clipped vision fan, not the movement vector.
    const half=map.coordinateSpace/2;
    subject.set(pose.x-half,0,pose.y-half);
    forward.set(Math.cos(pose.heading),0,Math.sin(pose.heading));
    camera.position.copy(subject).addScaledVector(forward,-158).setY(81);
    camera.lookAt(mark.copy(subject).addScaledVector(forward,73).setY(5));
    const degrees=((Math.round(pose.heading*180/Math.PI)+90)%360+360)%360;
    const compass=['北','东北','东','东南','南','西南','西','西北'][Math.round(degrees/45)%8];
    const heading=compass+' · '+String(degrees).padStart(3,'0')+'°';
    if(bearing.textContent!==heading)bearing.textContent=heading;
  }

  // A low-angle chase shot can place a tall wall between lens and pawn.
  // Cut away only the intersected visual meshes; never alter walkability,
  // sight tests or the actual map. Restore them before the next ray test.
  function updateCutaway(){
    for(const group of cutaway){
      group.scale.y=1;
      group.updateMatrixWorld(true);
    }
    cutaway.clear();
    if(camera!==chase)return;
    mark.copy(subject).setY(3).sub(camera.position);
    occluderRay.far=mark.length();
    occluderRay.set(camera.position,mark.normalize());
    rayHits.length=0;
    occluderRay.intersectObjects(obstructions,false,rayHits);
    for(const hit of rayHits)cutaway.add(hit.object.parent);
    for(const group of cutaway){
      group.scale.y=.08;
      group.updateMatrixWorld(true);
    }
  }
  function draw(now,frame,changed){
    if(disposed || document.hidden)return false;
    try {
      const elapsed=last==null ? 0 : now-last;
      const dt=clamp(elapsed/1000,0,.071);
      last=now;
      const frozen=frame.paused||frame.roundPhase==='TACTICAL_TIMEOUT'||frame.roundPhase==='MATCH_END';
      if(frozen || paused) pixels.resetSampling();
      else if(changed && elapsed>0) pixels.sample(elapsed,frame.simSpeed);
      if(!frozen && !paused)eventClock+=dt;
      paused=frozen;

      const ratio=pixels.ratio(window.devicePixelRatio||1);
      if(drawWidth!==width || drawHeight!==height || pixelRatio!==ratio){
        renderer.setDrawingBufferSize(width,height,ratio);
        if(drawWidth!==width || drawHeight!==height)bloom.resize(width,height);
        drawWidth=width;
        drawHeight=height;
        pixelRatio=ratio;
      }
      const actor=frame.following && frame.players.find(p=>p.playerId===frame.povPlayerId);
      if(actor){
        pose=followPose(pose,actor,frame,now,frozen);
        followCamera();
      }else{
        pose=undefined;
        orbitCamera(now,dt);
      }
      if(bearing.hidden===!!pose)bearing.hidden=!pose;
      updateCutaway();
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
      const reserved=positionSites();
      const zoom=pose ? 3.7 : orbit.zoom;
      const stats=dynamics.update(frame,{dt,time:eventClock,frozen,width,height,changed,zoom,hover,reserved,isOccluded});
      bloom.render(width>=300,camera);
      for(const [key,val] of Object.entries({
        view:'ready',...stats,mapId:map.id,focus:pose?'pov':activeFocus,zoom:zoom.toFixed(3),
        yaw:(pose?.heading??orbit.yaw).toFixed(3),pov:pose?.id??'',moving:!!pose?.flight,round:frame.roundNumber??0,
        time:(frame.roundElapsedSec??0).toFixed(2),
      }))if(host.dataset[key]!==String(val))host.dataset[key]=String(val);
      return pose ? !!pose.flight : !!flight || frameKeys.some(k=>orbit[k]!==target[k]);
    } catch {
      fallback();
      return false;
    }
  }
  try {
    renderer=new T.WebGLRenderer({antialias:true,alpha:false,powerPreference:'low-power'});
    const canvas=renderer.domElement;
    if(renderer.getContext().isContextLost() || renderer.capabilities.maxTextureSize<1024)throw new Error('WebGL resource limit');
    renderer.debug.onShaderError=()=>{throw new Error('Haven WebGL shader compilation failed')};
    renderer.setClearColor(INK);
    canvas.dataset.testid='holo-webgl';
    canvas.tabIndex=0;
    canvas.setAttribute('aria-label',map.nameZh+'全息沙盘，只读观赛，拖动旋转，滚轮或正负键缩放');
    for(const site of map.siteZones){
      const el=document.createElement('span');
      el.className='holo-site';
      el.textContent=site.site;
      labels.append(el);
      const p=site.boundsPolygon[0];
      const corner={x:p.x+9,y:p.y+11};
      sites.push({el,at:new T.Vector3(...mapToStage(corner,map.coordinateSpace,8))});
    }
    geometryMask=addStageGeometry(scene,map,visualCollisionPolygons(map));
    scene.traverse(o=>{if(o.isMesh&&o.userData.holoSolid)obstructions.push(o)});
    scene.updateMatrixWorld(true);
    bloom=createAccentBloom(renderer,scene,INK);
    dynamics=createHoloDynamics({scene,map,labelLayer:labels,project});
    host.append(canvas);
    listen(canvas,'webglcontextlost',event=>{event.preventDefault();fallback()});
    listen(canvas,'wheel',event=>{
      if(pose)return;
      event.preventDefault();
      const scaled=event.deltaY*(event.deltaMode===1?18:event.deltaMode===2?500:1);
      if(flight){target.zoom=orbit.zoom;flight=null}
      target.zoom=clamp(target.zoom*Math.exp(-scaled*.00155),.9,3.7);
      pump.wake();
    },{passive:false});
    const pointer=event=>{
      const bb=canvas.getBoundingClientRect();
      return {x:event.clientX-bb.left,y:event.clientY-bb.top};
    };
    listen(canvas,'pointerdown',event=>{
      if(pose||!event.isPrimary||event.button!==0)return;
      canvas.setPointerCapture(event.pointerId);
      activePointer={x:event.clientX,y:event.clientY};
    });
    listen(canvas,'pointermove',event=>{
      hover=pointer(event);
      if(!activePointer||!canvas.hasPointerCapture(event.pointerId)){
        dynamics.hover(hover);
        return;
      }
      pump.wake();
      if(flight){target.zoom=orbit.zoom;flight=null}
      target.yaw=clamp(target.yaw-(event.clientX-activePointer.x)*.0066,-.78,.78);
      target.pitch=clamp(target.pitch+(event.clientY-activePointer.y)*.0019,.65,.96);
      activePointer={x:event.clientX,y:event.clientY};
    });
    listen(canvas,'pointerleave',()=>{hover=null;dynamics.hover(null)});
    listen(canvas,'lostpointercapture',()=>{activePointer=null});
    listen(canvas,'keydown',event=>{
      const amount=event.key==='+'||event.key==='=' ? 1 : event.key==='-' ? -1 : 0;
      const turn=event.key==='ArrowLeft' ? -.14 : event.key==='ArrowRight' ? .14 : 0;
      if((pose || !amount&&!turn) && event.key!=='Home')return;
      event.preventDefault();
      if(event.key==='Home')setFocus('overview');
      else{
        if(flight){target.zoom=orbit.zoom;flight=null}
        target.zoom=clamp(target.zoom+amount*.25,.9,3.7);
        target.yaw=clamp(target.yaw+turn,-.78,.78);
      }
      pump.wake();
    });
    listen(document,'visibilitychange',visibility);
    ro=new ResizeObserver(([entry])=>{
      width=Math.round(entry.contentRect.width);
      height=Math.round(entry.contentRect.height);
      visibility();
      pump.wake();
    });
    ro.observe(host);
    observer=new IntersectionObserver(entries=>{
      const entry=entries[entries.length-1];
      inView=entry.isIntersecting && entry.intersectionRatio>0;
      visibility();
    },{threshold:[0,.001]});
    observer.observe(host);
    return {
      update(frame){
        if(suspended!==!!frame.renderSuspended){
          suspended=!!frame.renderSuspended;
          visibility();
        }
        pump.update(frame);
      },
      focus:setFocus,dispose,
    };
  }catch(error){
    dispose();
    throw error;
  }
}
