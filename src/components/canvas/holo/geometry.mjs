import * as T from './vendor/three.module.js';
import { floorMask, mapToStage } from './projection';
import { clipSiteSurface, siteStencil } from './siteSurface';
import { themes, modelBlock } from './diorama.mjs';
import { ascentHeight, ascentIslandOutline } from './ascentLayout.mjs';
import { ascentBlock, ascentIsland } from './ascentArchitecture.mjs';
import { ascentMaterial, mappedUv, paintAscentStreet, paintIslandBed, rand, tex } from './ascentTexture.mjs';
import { artBlock, artLandscape } from './mapArtGeometry.mjs';
import { mapArt } from './mapArtRegistry.mjs';

export const MINT = '#65eed4';
export const CORAL = '#ff787e';
export const GOLD = '#eed497';
export const INK = '#101a28';

// Shadows are baked once in map space rather than rendering a shadow map per frame.
const SUN_X=1.16, SUN_Z=.82;

function texturePlane(size,height,canvas,heightAt){
  const texture=new T.CanvasTexture(canvas);
  texture.colorSpace=T.SRGBColorSpace;
  texture.anisotropy=2;
  const material=new T.MeshBasicMaterial({map:texture,alphaTest:.48});
  material.userData.holoStaticDecal=true;
  // The Ascent relief has enough grid samples for the short ramps while its
  // opacity and path edges still come from the exact original floor cells.
  const parts=heightAt?Math.ceil(size/7):1;
  const geometry=new T.PlaneGeometry(size,size,parts,parts);
  if(heightAt){
    geometry.rotateX(-Math.PI*.5);
    const p=geometry.attributes.position;
    for(let i=0;i<p.count;i++)p.setY(i,heightAt(p.getX(i)+size/2,p.getZ(i)+size/2));
    geometry.computeBoundingSphere();
  }
  const mesh=new T.Mesh(geometry,material);
  if(!heightAt)mesh.rotation.x=-Math.PI*.5;
  mesh.position.y=height;
  return mesh;
}

function surface(size,space){
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=size;
  const c=canvas.getContext('2d');
  c.scale(size/space,size/space);
  return c;
}

function backdrop(p,space) {
  const c=surface(512,space*4),r=space*2;
  const sky=c.createRadialGradient(r,r,0,r,r,space*1.02);
  sky.addColorStop(0,p.voids);
  sky.addColorStop(.66,'#2d4056');
  sky.addColorStop(1,INK);
  c.fillStyle=sky;c.fillRect(0,0,r*2,r*2);
  c.fillStyle='#101d2a89';c.fillRect(0,0,r*2,r*2);
  c.fillStyle='#070f1b';c.shadowColor='#040a10de';c.shadowBlur=14;
  c.fillRect(r-space*.47,r-space*.46,space,space);
  return texturePlane(space*4,-66,c.canvas);
}

function loftBackdrop(p,space) {
  const c=surface(768,space*4),r=space*2;
  const light=c.createRadialGradient(r*.86,r*.72,space*.05,r,r,space*1.09);
  light.addColorStop(0,'#71848b');light.addColorStop(.45,'#42596e');
  light.addColorStop(.77,'#23394f');light.addColorStop(1,'#101b29');
  c.fillStyle=light;c.fillRect(0,0,r*2,r*2);
  const next=rand(371852);
  for(let j=0;j<21;j++){
    const x=r+(next()-.52)*space*1.8,z=r+(next()-.49)*space*[2.4,1.7][j%2];
    const rr=space*(.19+next()*.25);
    const w=c.createRadialGradient(x,z,0,x,z,rr);
    w.addColorStop(0,j%4?'#d9c9b529':'#92b6b62d');w.addColorStop(.45,'#bdc3bb12');
    w.addColorStop(1,'#5d8b9a00');c.fillStyle=w;c.fillRect(x-rr,z-rr,rr*2,rr*2);
  }
  c.fillStyle='#172a3d5e';c.shadowColor='#122133';c.shadowBlur=30;
  c.beginPath();c.ellipse(r+space*.12,r+space*.13,space*.46,space*.39,.16,0,Math.PI*2);c.fill();
  return texturePlane(space*4,-246,c.canvas);
}

function islandBed(space,shadows,edges) {
  // Include the irregular cliff tips. The mask is decorative and entirely
  // below any B canal surface, separate from the original playable bitmap.
  const pad=64,c=surface(1536,space+pad*2);
  c.translate(pad,pad);
  paintIslandBed(c,space,ascentIslandOutline,shadows,edges);
  return texturePlane(space+pad*2,-17.9,c.canvas);
}

function miniatureBackdrop(p,space,art) {
  const c=surface(640,space*4),r=space*2,radial=c.createRadialGradient(r*.95,r*.82,10,r,r,space*1.06);
  radial.addColorStop(0,art.sun?.sky??p.sky);
  radial.addColorStop(.42,p.voids);
  radial.addColorStop(.79,p.shadow);
  radial.addColorStop(1,INK);
  c.fillStyle=radial;c.fillRect(0,0,r*2,r*2);
  c.fillStyle='#15253553';c.fillRect(0,0,r*2,r*2);
  c.fillStyle='#101e2e56';c.shadowColor='#132435b0';c.shadowBlur=26;
  c.beginPath();c.ellipse(r+space*.095,r+space*.135,space*.45,space*.37,.08,0,Math.PI*2);c.fill();
  return texturePlane(space*4,-245,c.canvas);
}

function miniatureBed(space,p,art,shadows,edges) {
  const base=art.base;
  if(!base?.outline?.length || base.capY===null || base.capY===undefined)return null;
  const pad=32,c=surface(1152,space+pad*2);
  c.translate(pad,pad);
  const path=new Path2D(),rnd=rand(10903);
  base.outline.forEach(([x,z],i)=>i===0?path.moveTo(x,z):path.lineTo(x,z));
  path.closePath();
  c.save();c.clip(path);
  const tint=base.color??p.voids, g=c.createLinearGradient(48,70,space,space);
  g.addColorStop(0,tint);g.addColorStop(.63,tint);g.addColorStop(1,p.shadow);
  c.fillStyle=g;c.fillRect(-pad,-pad,space+2*pad,space+2*pad);
  for(let i=0;i<24;i++){
    const x=rnd()*space,z=rnd()*space,r=36+rnd()*105,lens=c.createRadialGradient(x,z,1,x,z,r);
    lens.addColorStop(0,i%2?'#ffffff22':'#2026373b');lens.addColorStop(1,'#ffffff00');
    c.fillStyle=lens;c.fillRect(x-r,z-r,2*r,2*r);
  }
  c.strokeStyle='#fff5d82a';c.lineWidth=3;
  for(let j=0;j<270;j++){
    const x=rnd()*space,z=rnd()*space,q=rnd()*16+4;
    c.beginPath();c.moveTo(x,z);c.lineTo(x+q,z+q*.12);c.stroke();
  }
  for(let i=0;i<4000;i++){
    c.fillStyle=i%3?'#11121c17':'#ffeace22';
    c.fillRect(rnd()*space,rnd()*space,.8+rnd()*2.65,.5+rnd()*2.5);
  }
  c.fillStyle=p.shadow+'29';c.shadowColor=p.shadow+'a1';c.shadowBlur=14;c.fill(shadows);
  c.fillStyle=p.shadow+'5a';c.shadowBlur=10;c.fill(edges);
  c.restore();
  return texturePlane(space+pad*2,base.capY+.08,c.canvas);
}

function platform(map,p) {
  const s=map.coordinateSpace;
  const g=new T.Group();
  for(const [size,y,h,color] of [[s+11,-35,12,'#263444'],[s+14,-23,3,p.accent],[s+12,-20,10,'#455665']]){
    const slab=new T.Mesh(new T.BoxGeometry(size,h,size),new T.MeshLambertMaterial({color}));
    slab.position.y=y+h/2;
    g.add(slab);
  }
  const c=surface(768,s);
  c.fillStyle=p.voids;c.fillRect(0,0,s,s);
  const water=['ascent','pearl','breeze','icebox'].includes(map.id);
  for(let i=0;i<1250;i++){
    const x=(i*113.7)%s,z=(i*391.1)%s;
    c.fillStyle=i%2?'#ecfffa30':'#14325721';
    c.fillRect(x,z,water?8+i%35:6+i%12,water?2+i%3:4+i%9);
  }
  g.add(texturePlane(s,-9.7,c.canvas));
  return g;
}

function paving(c,map,p){
  const s=map.coordinateSpace;
  c.fillStyle=p.floor;c.fillRect(0,0,s,s);
  const tile=map.id==='split'?38:26;
  for(let j=0;j*tile<s;j++){
    for(let i=-1;i*tile<s;i++){
      const x=(i+(map.id==='split'?0:j%2*.5))*tile, z=j*tile;
      const variant=(j*17+i*11+(i*j)%13)%9;
      c.fillStyle=variant%2?'#ffeee5':'#58413f';
      c.globalAlpha=.022+.009*(variant%5);
      c.fillRect(x,z,tile,tile);
      c.globalAlpha=.09;
      c.strokeStyle=p.shadow;c.lineWidth=.8;
      c.strokeRect(x,z,tile,tile);
    }
  }
  c.globalAlpha=1;
  const light=c.createLinearGradient(0,0,s,s);
  light.addColorStop(0,'#fff9c32b');light.addColorStop(.49,'#ffffff00');light.addColorStop(1,p.shadow+'27');
  c.fillStyle=light;c.fillRect(0,0,s,s);
}

function plantMark(c,map,p,site,markers,heightAt,art){
  const step=map.coordinateSpace/map.walkableGrid.resolution;
  const surface=clipSiteSurface(map,site);
  if(!surface.tiles.length)throw new Error('No valid original plant surface for '+map.id+'/'+site.site);
  const mask=new Path2D();
  for(const tile of surface.tiles)mask.rect(tile.x,tile.y,tile.length,step);
  const paint=art?(art.sitePaint?.[site.site]??p.paint):heightAt?(site.site==='A'?'#a3452f':'#176257'):p.paint;
  c.fillStyle=paint;c.globalAlpha=heightAt?.75:.9;c.fill(mask);c.globalAlpha=1;
  if(heightAt){
    c.save();c.clip(mask);
    const seed=rand(site.site==='A'?1176:2141),a=site.center;
    for(let i=0;i<450;i++){
      c.fillStyle=i%3?'#f7dfab52':'#452d3570';
      c.fillRect(a.x+(seed()-.5)*210,a.y+(seed()-.41)*200,.55+seed()*1.6,.45+seed());
    }
    c.restore();
  }
  c.beginPath();
  for(const [a,b] of surface.outline){c.moveTo(a.x,a.y);c.lineTo(b.x,b.y)}
  if(heightAt){c.strokeStyle='#44271eaa';c.lineWidth=4.25;c.stroke()}
  c.strokeStyle='#fff8de';c.lineWidth=heightAt?2.15:2.6;c.stroke();
  const decal=siteStencil(map,site,surface);
  if(!decal)return;
  const {center,width,height}=decal;
  markers.push({point:new T.Vector3(...mapToStage(center,map.coordinateSpace,(heightAt?.(center.x,center.y)??0)+.15)),radius:height*.42});
  c.save();
  c.translate(center.x,center.y);
  c.font='900 '+height*1.17+'px Arial, sans-serif';
  c.textAlign='center';
  c.textBaseline='alphabetic';
  c.lineJoin='round';
  c.lineWidth=Math.max(2,height*.094);
  c.strokeStyle=heightAt?'#442925':paint;c.fillStyle='#ffffff';
  c.strokeText(site.site,0,height*.42,width*.96);
  c.fillText(site.site,0,height*.42,width*.96);
  c.restore();
}

function street(map,p,shadows,edges,markers,heightAt,wallMaterial,art){
  const s=map.coordinateSpace,n=map.walkableGrid.resolution, step=s/n;
  const mask=floorMask(map.walkableGrid);
  const c=surface(n*Math.max(1,Math.floor(2048/n)),s);
  if(art?.ground)art.ground(c,s,p,map);
  else if(heightAt && !art)paintAscentStreet(c,s);
  else paving(c,map,p);
  for(const site of map.siteZones)plantMark(c,map,p,site,markers,heightAt,art);
  c.save();
  c.fillStyle=p.shadow+(heightAt?'37':'48');
  c.shadowColor=p.shadow+(heightAt?'83':'db');c.shadowBlur=heightAt?13:7;
  c.fill(shadows);
  c.fillStyle=p.shadow+'aa';c.shadowBlur=heightAt?16:14;
  c.fill(edges);
  c.restore();

  // The source bitset is authoritative even for narrow alleys and Abyss holes.
  // Keep the edges at an integer number of texels and join horizontal runs.
  const path=new Path2D(), border=new Path2D(), skirt=[], uv=[], colors=[];
  function edge(x,z,u,v){
    const a=(x-n/2)*step, b=(z-n/2)*step, r=(u-n/2)*step, t=(v-n/2)*step;
    const y=heightAt?.(x*step,z*step)??0,h=heightAt?.(u*step,v*step)??0;
    const bottom=art?(art.base?.capY??-20):heightAt?-18:-10;
    skirt.push(a,y,b,r,h,t,r,bottom,t,a,y,b,r,bottom,t,a,bottom,b);
    if(heightAt){
      const first=(x===u?z:x)*step, last=(x===u?v:u)*step;
      const seed=Math.floor(Math.min(first,last)/64)*64;
      for(const [u0,v0] of [[first,y],[last,h],[last,bottom],[first,y],[last,bottom],[first,bottom]]){
        uv.push(...mappedUv(tex.stone,(u0-seed)/64,Math.max(.02,Math.min(.98,(v0-bottom+17)/70))));
        const shade=v0===bottom ? .63 : .93;
        colors.push(shade*.87,shade*.80,shade*.68);
      }
      border.moveTo(x*step,z*step);border.lineTo(u*step,v*step);
    }
  }
  for(let z=0;z<n;z++){
    let run=-1;
    for(let x=0;x<=n;x++){
      const i=z*n+x;
      if(x<n && mask[i]){
        if(run<0)run=x;
        if(!x||!mask[i-1])edge(x,z+1,x,z);
        if(x===n-1||!mask[i+1])edge(x+1,z,x+1,z+1);
        if(!z||!mask[i-n])edge(x,z,x+1,z);
        if(z===n-1||!mask[i+n])edge(x+1,z+1,x,z+1);
      }else if(run>=0){
        path.rect(run*step,z*step,(x-run)*step,step);run=-1;
      }
    }
  }
  if(heightAt){
    c.strokeStyle='#5f504753';c.lineWidth=1.7;c.stroke(border);
  }
  c.globalCompositeOperation='destination-in';c.fillStyle='#fff';c.fill(path);
  const geometry=new T.BufferGeometry().setAttribute('position',new T.Float32BufferAttribute(skirt,3));
  if(heightAt){
    geometry.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
    geometry.setAttribute('color',new T.Float32BufferAttribute(colors,3));
    geometry.computeVertexNormals();
  }
  const sides=new T.Mesh(geometry,wallMaterial??new T.MeshBasicMaterial({color:p.trim,side:T.DoubleSide}));
  sides.receiveShadow=!!heightAt;
  return [texturePlane(s,0,c.canvas,heightAt),sides];
}

export function addStageGeometry(scene,map,displaySolids=map.collisionPolygons) {
  const s=map.coordinateSpace,p=themes[map.id];
  const rich=map.id==='ascent';
  const art=rich?undefined:mapArt[map.id];
  const heightAt=rich?ascentHeight:art?(art.heightAt??(()=>0)):undefined;
  const material=rich||art?ascentMaterial():new T.MeshLambertMaterial({vertexColors:true});
  const shadows=new Path2D(),edges=new Path2D(),markers=[];
  const projectShadow=(x,z,w,d,h,points)=>{
    const dx=h*SUN_X,dz=h*SUN_Z;
    if(points){
      edges.moveTo(points[0].x,points[0].y);
      for(let i=0;i<points.length;i++){
        const a=points[i],b=points[(i+1)%points.length];
        edges.lineTo(b.x,b.y);
        shadows.moveTo(a.x,a.y);shadows.lineTo(b.x,b.y);
        shadows.lineTo(b.x+dx,b.y+dz);shadows.lineTo(a.x+dx,a.y+dz);shadows.closePath();
      }
      return;
    }
    edges.rect(x,z,w,d);
    shadows.moveTo(x,z);shadows.lineTo(x+w,z);shadows.lineTo(x+w+dx,z+dz);
    shadows.lineTo(x+w+dx,z+d+dz);shadows.lineTo(x+dx,z+d+dz);shadows.lineTo(x,z+d);
    shadows.closePath();
  };
  if(rich){
    scene.add(loftBackdrop(p,s),ascentIsland(s,material));
    for(const poly of displaySolids)scene.add(ascentBlock(map,poly,material,projectShadow));
    scene.add(islandBed(s,shadows,edges));
  }else if(art){
    scene.add(miniatureBackdrop(p,s,art),artLandscape(map,material,p,art));
    displaySolids.forEach((poly,i)=>scene.add(artBlock(map,poly,i,material,p,art,projectShadow)));
    const bed=miniatureBed(s,p,art,shadows,edges);
    if(bed)scene.add(bed);
  }else{
    scene.add(backdrop(p,s),platform(map,p));
    displaySolids.forEach((poly,i)=>scene.add(modelBlock(map,poly,i,material,projectShadow)));
  }
  scene.add(...street(map,p,shadows,edges,markers,heightAt,rich||art?material:undefined,art));
  const sun=new T.DirectionalLight(art?.sun?.color??(rich?'#fff0d2':'#fff1d7'),art?.sun?.intensity??(rich?2.18:2.61));
  sun.position.set(-SUN_X,1,-SUN_Z).multiplyScalar(900);
  sun.castShadow=true;
  sun.shadow.mapSize.set(1536,1536);
  Object.assign(sun.shadow.camera,{left:-720,right:720,top:540,bottom:-540,near:600,far:2400});
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.normalBias=.7;
  sun.shadow.radius=2.2;
  scene.add(sun,new T.HemisphereLight(art?.sun?.sky??p.sky,art?.sun?.ground??(rich?'#957b79':'#927c84'),
    Number.isFinite(art?.sun?.ambient)?art.sun.ambient:rich?1.52:1.72));
  return {markers,heightAt,sun};
}

export function disposeTree(object) {
  const materials=new Set();
  object.traverse(node=>{
    node.geometry?.dispose();
    node.shadow?.dispose();
    const list=Array.isArray(node.material)?node.material:node.material?[node.material]:[];
    list.forEach(mat=>materials.add(mat));
  });
  for(const mat of materials){
    if(mat.userData.holoStaticDecal)mat.map?.dispose();
    mat.dispose();
  }
}
