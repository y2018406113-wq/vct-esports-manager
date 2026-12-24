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
import { batchStaticDecor } from './staticBatch.mjs';
const PITCH0=56*Math.PI/180;
const frameKeys=['yaw','pitch','zoom'];
const v=()=>new T.Vector3();

export function createHoloStage(host,labels,map,onUnavailable,onFocusChange) {
  const profile=proMapProfile(map.id,extraProfiles), yaw0=profile.overviewYaw??-.32;
  const pitch0=profile.overviewPitch??PITCH0, zoom0=profile.overviewZoom??1;
  const groundAt=(x,z)=>terrain?.heightAt?.(x,z)??0;
  let renderer, context, terrain, bloom, dynamics, ro, observer;
  let disposed=false;
  const pump=createFramePump(draw);
  const pixels=new PixelBudget();
  const narrow=window.matchMedia('(max-width: 767px)');
  let lowGpu=false, shadowSize=-1;
  const scene=new T.Scene();
  const cleanups=[];
  const aerial=new T.OrthographicCamera(-1,1,1,-1,1,4100);
  const chase=new T.PerspectiveCamera(44,1,1,3000);
  const subject=v(), forward=v();
  const cutaway=new Set();
  let camera=aerial, pose;
  const bearing=document.createElement('span');
  bearing.className='holo-bearing';
  bearing.hidden=true;
  labels.append(bearing);
  const obstructions=[];
  const occluderRay=new T.Raycaster();
  const rayHits=[];
  const mouse=new T.Vector2();
  const focusPoint=v();
  const orbit={yaw:yaw0,pitch:pitch0,zoom:zoom0};
  const target={...orbit};
  const mark=v();
  let flight=null, hover=null, activePointer=null, activeFocus='overview';
  let last, lastRound, eventClock=0, width=0, height=0, inView=false;
  let setupFrame,setupGroup,setupGhost,setupDrag,setupSide;
  const setupRay=new T.Raycaster(),setupPlane=new T.Plane(new T.Vector3(0,1,0),0),setupHit=v();
  function makeSetupOverlay(edit){
    if(setupGroup&&setupSide===edit.attacking)return;
    if(setupGroup){scene.remove(setupGroup);disposeTree(setupGroup)}
    setupSide=edit.attacking;setupGroup=new T.Group();
    const floor=[],walls=[];
    const pt=(x,y,h)=>[x-map.coordinateSpace/2,groundAt(x,y)+h,y-map.coordinateSpace/2];
    const quad=(out,a,b,c,d)=>out.push(...a,...b,...c,...a,...c,...d);
    for(const [x,y,w,h] of edit.rects)quad(floor,pt(x,y,2.2),pt(x+w,y,2.2),pt(x+w,y+h,2.2),pt(x,y+h,2.2));
    const side=edit.attacking?'attack':'defense';
    for(const {from,to} of map.buyBarriers[side])quad(walls,pt(from.x,from.y,2),pt(to.x,to.y,2),pt(to.x,to.y,13),pt(from.x,from.y,13));
    const mesh=(vertices,opacity)=>{const geo=new T.BufferGeometry();geo.setAttribute('position',new T.Float32BufferAttribute(vertices,3));
      return new T.Mesh(geo,new T.MeshBasicMaterial({color:0x40f5db,opacity,transparent:true,depthWrite:false,side:T.DoubleSide}))};
    setupGroup.add(mesh(floor,.28),mesh(walls,.68));
    setupGhost=new T.Mesh(new T.RingGeometry(11,16,28),new T.MeshBasicMaterial({color:0x75ffdf,transparent:true,opacity:.9,side:T.DoubleSide,depthWrite:false}));
    setupGhost.rotation.x=-Math.PI/2;setupGhost.visible=false;setupGroup.add(setupGhost);
    scene.add(setupGroup);
  }
  function setupPoint(event){
    const b=renderer.domElement.getBoundingClientRect();
    if(!b.width||!b.height)return null;
    mouse.set(clamp((event.clientX-b.left)/b.width,0,1)*2-1,1-clamp((event.clientY-b.top)/b.height,0,1)*2);
    setupRay.setFromCamera(mouse,camera);
    let h=0;
    for(let i=0;i<4;i++){
      setupPlane.constant=-h;if(!setupRay.ray.intersectPlane(setupPlane,setupHit))return null;
      h=groundAt(setupHit.x+map.coordinateSpace/2,setupHit.z+map.coordinateSpace/2);
    }
    return setupFrame?.openingSetup?.snap({x:setupHit.x+map.coordinateSpace/2,y:setupHit.z+map.coordinateSpace/2})??null;
  }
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
    // Lost contexts may throw during GPU cleanup. Still release all other
    // resources and detach the broken canvas so React can present 2D immediately.
    const safe = (step) => { try {step()} catch { /* best-effort GPU shutdown */ } };
    safe(()=>pump.dispose());
    safe(()=>ro?.disconnect());
    safe(()=>observer?.disconnect());
    cleanups.splice(0).forEach(safe);
    safe(()=>dynamics?.dispose());
    safe(()=>bloom?.dispose());
    safe(()=>disposeTree(scene));
    if(renderer){
      safe(()=>renderer.dispose());
      safe(()=>{if(!renderer.getContext().isContextLost())renderer.forceContextLoss()});
      safe(()=>renderer.domElement.remove());
    }
    else if(context)safe(()=>context.getExtension('WEBGL_lose_context')?.loseContext());
    labels.textContent='';
  }
  function fallback(){if(disposed)return;try{dispose()}finally{onUnavailable()}}
  function goalFor(id){
    const site=map.siteZones.find(z=>z.site===id);
    // Keep the approach visible even when the site touches the north/south edge.
    if(!site)return v();
    const p=new T.Vector3(...mapToStage(site.center,map.coordinateSpace)).multiplyScalar(profile.focusInward??.77);
    return p.setY(groundAt(p.x+map.coordinateSpace*.5,p.z+map.coordinateSpace*.5));
  }
  function setFocus(id){
    const overview=id==='overview';
    if(!overview && !map.siteZones.some(zone=>zone.site===id))return;
    if(overview){target.yaw=yaw0;target.pitch=pitch0}
    target.zoom=overview?zoom0:(profile.siteZoom?.[id]??2.32);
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
    const reserved=[{left:5,top:4,right:pose?168:140,bottom:88},
      {left:0,top:height-70,right:width,bottom:height}];
    if(pose){
      // Reserve the instrument and the pawn, not just the text controls.
      reserved.push({left:width-104,top:4,right:width,bottom:55},
        {left:width*.37,top:height*.51,right:width*.63,bottom:height*.79});
    }
    for(const site of terrain.markers){
      const {x,y}=project(site.point);
      const radius=site.radius*(pose?3.7:orbit.zoom)*width/map.coordinateSpace;
      reserved.push({left:x-radius,right:x+radius,top:y-radius,bottom:y+radius});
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
    const view=orbitView(orbit.zoom,width/height,orbit.yaw,map.coordinateSpace,orbit.pitch);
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
    const h=groundAt(pose.x,pose.y);
    subject.set(pose.x-half,h,pose.y-half);
    forward.set(Math.cos(pose.heading),0,Math.sin(pose.heading));
    camera.position.copy(subject).addScaledVector(forward,-158).setY(81+h);
    camera.lookAt(mark.copy(subject).addScaledVector(forward,73).setY(5+h));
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
    mark.copy(subject).setY(subject.y+3).sub(camera.position);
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
  function effectsQuality(){
    const level=pixels.quality;
    const size=level===2?0:level===1?512:narrow.matches||lowGpu?768:1536;
    if(size===shadowSize)return;
    shadowSize=size;
    const shadow=terrain.sun.shadow;
    shadow.dispose();
    // Three reuses the map unless these (now disposed) targets are reset.
    shadow.map=null;
    shadow.mapPass=null;
    renderer.shadowMap.enabled=size>0;
    terrain.sun.castShadow=size>0;
    if(size)shadow.mapSize.set(size,size);
    renderer.shadowMap.needsUpdate=true;
    host.dataset.shadowSize=String(size);
  }
  function draw(now,frame,changed){
    if(disposed || document.hidden)return false;
    try {
      if(renderer.getContext().isContextLost()){fallback();return false}
      const elapsed=last==null ? 0 : now-last;
      const dt=clamp(elapsed/1000,0,.071);
      last=now;
      const frozen=frame.paused||frame.roundPhase==='TACTICAL_TIMEOUT'||frame.roundPhase==='MATCH_END';
      if(lastRound!==frame.roundNumber){
        // A previous round's slow machine must not permanently soften this one.
        pixels.reset();
        lastRound=frame.roundNumber;
      }else if(frozen || paused) pixels.resetSampling();
      else if(changed && elapsed>0) pixels.sample(elapsed,frame.simSpeed);
      if(!frozen && !paused)eventClock+=dt;
      paused=frozen;

      effectsQuality();
      const ratio=Math.min(pixels.ratio(window.devicePixelRatio||1,narrow.matches),2048/width,2048/height);
      if(host.dataset.renderDpr!==String(ratio))host.dataset.renderDpr=String(ratio);
      if(drawWidth!==width || drawHeight!==height || pixelRatio!==ratio){
        // Three floors fractional dimensions; use exact rounded backing pixels.
        renderer.setDrawingBufferSize(Math.round(width*ratio),Math.round(height*ratio),1);
        if(drawWidth!==width || drawHeight!==height)bloom.resize(Math.min(width,2048),Math.min(height,2048));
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
      if(frame.openingSetup)renderer.domElement.dataset.setupSeats=JSON.stringify(frame.players.map(p=>({id:p.playerId,...project(new T.Vector3(...mapToStage(p.position,map.coordinateSpace,groundAt(p.position.x,p.position.y)+12)))})));
      const reserved=positionSites();
      const zoom=pose ? 3.7 : orbit.zoom;
      const stats=dynamics.update(frame,{dt,time:eventClock,frozen,width,height,changed,zoom,hover,reserved,isOccluded});
      const passes=width>=300&&!narrow.matches&&!lowGpu&&!pixels.quality;
      bloom.render(passes,camera);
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
    const canvas=document.createElement('canvas');
    const options={antialias:!narrow.matches,alpha:false,powerPreference:narrow.matches?'low-power':'high-performance'};
    context=canvas.getContext('webgl2',options);
    if(!context)throw new Error('WebGL 2 unavailable');
    renderer=new T.WebGLRenderer({...options,canvas,context});
    if(renderer.getContext().isContextLost() || renderer.capabilities.maxTextureSize<1024)throw new Error('WebGL resource limit');
    const debug=context.getExtension('WEBGL_debug_renderer_info');
    const device=debug ? String(context.getParameter(debug.UNMASKED_RENDERER_WEBGL)) : '';
    lowGpu=/swiftshader|llvmpipe|software|microsoft basic|warp|intel|uhd graphics|iris/i.test(device)||
      renderer.capabilities.maxTextureSize<=4096;
    renderer.shadowMap.enabled=true;
    renderer.shadowMap.type=T.PCFShadowMap;
    renderer.shadowMap.autoUpdate=false;
    renderer.shadowMap.needsUpdate=true;
    renderer.debug.onShaderError=()=>{throw new Error('Diorama WebGL shader compilation failed')};
    renderer.setClearColor(INK);
    canvas.dataset.testid='holo-webgl';
    canvas.tabIndex=0;
    canvas.setAttribute('aria-label',map.nameZh+'全息沙盘，只读观赛，拖动旋转，滚轮或正负键缩放');
    terrain=addStageGeometry(scene,map,visualCollisionPolygons(map));
    const batched=batchStaticDecor(scene);
    host.dataset.staticBatchSavings=String(batched.joined-batched.batches);
    host.dataset.gpuTier=lowGpu?'low':'normal';
    effectsQuality();
    const qualityChanged=()=>pump.wake();
    if(narrow.addEventListener)listen(narrow,'change',qualityChanged);
    else if(narrow.addListener){narrow.addListener(qualityChanged);cleanups.push(()=>narrow.removeListener(qualityChanged))}
    scene.traverse(o=>{if(o.isMesh&&o.userData.holoSolid)obstructions.push(o)});
    scene.updateMatrixWorld(true);
    bloom=createAccentBloom(renderer,scene,INK);
    dynamics=createHoloDynamics({scene,map,labelLayer:labels,project,heightAt:terrain.heightAt});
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
      if(setupFrame?.openingSetup){
        const here=pointer(event);
        let best=null,dist=29;
        for(const p of setupFrame.players){
          const at=project(new T.Vector3(...mapToStage(p.position,map.coordinateSpace,groundAt(p.position.x,p.position.y)+12)));
          const d=Math.hypot(here.x-at.x,here.y-at.y);
          if(d<dist){dist=d;best=p}
        }
        if(best){
          canvas.setPointerCapture(event.pointerId);setupDrag={id:best.playerId,pointer:event.pointerId};
          setupFrame.openingSetup.onSelect(best.playerId);event.preventDefault();return;
        }
      }
      canvas.setPointerCapture(event.pointerId);
      activePointer={x:event.clientX,y:event.clientY};
    });
    listen(canvas,'pointermove',event=>{
      if(setupDrag?.pointer===event.pointerId){
        const pt=setupPoint(event);if(pt&&setupGhost){setupGhost.position.set(...mapToStage(pt,map.coordinateSpace,groundAt(pt.x,pt.y)+3));setupGhost.visible=true}
        pump.wake();event.preventDefault();return;
      }
      hover=pointer(event);
      if(!activePointer||!canvas.hasPointerCapture(event.pointerId)){
        dynamics.hover(hover);
        return;
      }
      pump.wake();
      if(flight){target.zoom=orbit.zoom;flight=null}
      target.yaw=clamp(target.yaw-(event.clientX-activePointer.x)*.0066,-.78,.78);
      target.pitch=clamp(target.pitch+(event.clientY-activePointer.y)*.0019,.82,1.23);
      activePointer={x:event.clientX,y:event.clientY};
    });
    listen(canvas,'pointerleave',()=>{hover=null;dynamics.hover(null)});
    const cancelSetup=()=>{setupDrag=null;if(setupGhost)setupGhost.visible=false;pump.wake()};
    listen(canvas,'pointerup',event=>{
      if(setupDrag?.pointer!==event.pointerId)return;
      const id=setupDrag.id,pt=setupPoint(event);cancelSetup();
      if(pt)setupFrame?.openingSetup?.onMove(id,pt);
      if(canvas.hasPointerCapture(event.pointerId))canvas.releasePointerCapture(event.pointerId);
    });
    listen(canvas,'pointercancel',cancelSetup);
    listen(canvas,'lostpointercapture',()=>{activePointer=null;cancelSetup()});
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
    listen(window,'resize',qualityChanged);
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
        setupFrame=frame;
        if(frame.openingSetup)makeSetupOverlay(frame.openingSetup);
        if(setupGroup)setupGroup.visible=!!frame.openingSetup;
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
