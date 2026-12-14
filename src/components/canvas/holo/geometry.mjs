import * as T from './vendor/three.module.js';
import { floorMask, mapToStage } from './projection';
import { clipSiteSurface } from './siteSurface';

export const MINT = '#65eed4';
export const CORAL = '#ff787e';
export const GOLD = '#eed497';
export const INK = '#07101a';

const uvVertex = /* glsl */`
varying vec2 vUV;
void main(){
  vUV=uv;
  gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
}`;

const landscape = /* glsl */`
varying vec2 vUV;
void main(){
  vec2 p=(vUV-.5)*vec2(1.,.93);
  float radial=exp(-dot(p,p)*31.);
  float rim=exp(-abs(length(p)-.26)*41.);
  vec3 c=vec3(.002,.005,.010)+vec3(.006,.017,.038)*radial+vec3(.002,.004,.009)*rim;
  gl_FragColor=vec4(c,1.);
  #include <colorspace_fragment>
}`;

const deckLevel = /* glsl */`
varying vec2 vUV;
float ink(vec2 q) {
  vec2 a=abs(fract(q-.5)-.5)/max(fwidth(q),vec2(.004));
  return 1.-min(min(a.x,a.y),1.);
}
void main(){
  float g=ink(vUV*25.)*.12+ink(vUV*10.)*.23;
  vec2 p=vUV-.5;
  float light=exp(-dot(p,p)*12.);
  vec3 col=vec3(.004,.009,.016)+light*vec3(.006,.015,.023)+g*vec3(.02,.037,.058);
  gl_FragColor=vec4(col,1.);
  #include <colorspace_fragment>
}`;

const floorFragment = /* glsl */`
uniform sampler2D floorBits;
uniform float texel;
uniform vec2 aSite;
uniform vec2 bSite;
uniform vec2 cSite;
varying vec2 vUV;
float grid(vec2 p,float scale) {
  vec2 g=abs(fract(p*scale - 0.5)-0.5)/max(fwidth(p*scale), vec2(.003));
  return 1.-min(min(g.x,g.y),1.);
}
float nearestVoid(vec2 uv,float stepSize) {
  vec2 n=vec2(stepSize,0.);
  return min(min(texture2D(floorBits,uv+n).r,texture2D(floorBits,uv-n).r),
             min(texture2D(floorBits,uv+n.yx).r,texture2D(floorBits,uv-n.yx).r));
}
float lamp(vec2 p,vec2 pos){return exp(-dot(p-pos,p-pos)*175.);}
void main(){
  vec2 uv=vec2(vUV.x,1.-vUV.y);
  if(texture2D(floorBits,uv).r<.5) discard;
  float closeEdge=1.-nearestVoid(uv,texel);
  float fadeEdge=1.-nearestVoid(uv,texel*3.);
  float mainGlow=exp(-dot(uv-vec2(.46,.36),uv-vec2(.46,.36))*7.);
  float warm=max(lamp(uv,aSite),max(lamp(uv,bSite),lamp(uv,cSite)));
  vec3 deck=vec3(.022,.043,.058)+mainGlow*vec3(.017,.032,.047);
  deck*=1.-fadeEdge*.39;
  deck+=(grid(uv,40.)*.18+grid(uv,10.)*.6)*vec3(.034,.057,.067);
  deck+=closeEdge*vec3(.017,.037,.047)+warm*vec3(.056,.024,.005);
  gl_FragColor=vec4(deck,1.);
  #include <colorspace_fragment>
}`;

const shapeOf=(points,space)=>new T.Shape(points.map(point=>{
  const [x,,z]=mapToStage(point,space);
  return new T.Vector2(x,-z);
}));
const outline=(half,cut)=>[
  [-half+cut,-half],[half-cut,-half],[half,-half+cut],[half,half-cut],
  [half-cut,half],[-half+cut,half],[-half,half-cut],[-half,-half+cut],
].map(([x,y])=>({x,y}));
const line = (pts, height, color, opacity, loop=false) => {
  const geometry=new T.BufferGeometry().setFromPoints(pts.map(p=>new T.Vector3(p.x,height,p.y)));
  const material=new T.LineBasicMaterial({color,transparent:opacity<1,opacity,depthWrite:false});
  return loop ? new T.LineLoop(geometry,material) : new T.LineSegments(geometry,material);
};
const flat = (shape,material,height) => {
  const plane=new T.Mesh(new T.ShapeGeometry(shape),material);
  plane.rotation.x=-Math.PI*.5;
  plane.position.y=height;
  return plane;
};
const top = (poly,space)=>poly.map(p=>({x:p.x-space/2,y:p.y-space/2}));
function plate(half,cut,height,baseY,color,roughness){
  const shape=shapeOf(outline(half,cut),0);
  const geometry=new T.ExtrudeGeometry(shape,{depth:height,bevelEnabled:false,steps:1});
  geometry.rotateX(-Math.PI*.5);
  const slab=new T.Mesh(geometry,new T.MeshStandardMaterial({color,roughness,metalness:.43}));
  slab.position.y=baseY;
  return slab;
}

function floorSkirt(data,size,space) {
  const tall=12, min=-space/2, stride=space/size;
  const faces=[];
  function edge(ax,az,bx,bz) {
    const x=min+ax*stride, z=min+az*stride, u=min+bx*stride, v=min+bz*stride;
    faces.push(x,0,z,u,0,v,u,-tall,v,x,0,z,u,-tall,v,x,-tall,z);
  }
  for(let z=0;z<size;z++) for(let x=0;x<size;x++){
    const i=z*size+x;
    if(!data[i]) continue;
    if(!x || !data[i-1]) edge(x,z+1,x,z);
    if(x===size-1 || !data[i+1]) edge(x+1,z,x+1,z+1);
    if(!z || !data[i-size]) edge(x,z,x+1,z);
    if(z===size-1 || !data[i+size]) edge(x+1,z+1,x,z+1);
  }
  const geometry=new T.BufferGeometry().setAttribute('position',new T.Float32BufferAttribute(faces,3));
  return new T.Mesh(geometry,new T.MeshBasicMaterial({color:'#192e3c',side:T.DoubleSide}));
}

const isVoidWall=poly=>poly.kind==='wall'&&poly.id.includes('-void-');

function shadowEdges(polys,space,bits){
  const position=[], weights=[];
  for(const p of polys){
    const pts=top(p.points,space);
    const orientation=Math.sign(pts.reduce((area,b,i)=>{
      const a=pts[(i+pts.length-1)%pts.length];
      return area+a.x*b.y-b.x*a.y;
    },0));
    const range=isVoidWall(p) ? 17 : 10;
    pts.forEach((a,i)=>{
      const b=pts[(i+1)%pts.length], dx=b.x-a.x, dz=b.y-a.y, k=range/Math.max(.1,Math.hypot(dx,dz));
      const u=dz*orientation*k, v=-dx*orientation*k;
      position.push(a.x,.35,a.y,b.x,.35,b.y,b.x+u,.35,b.y+v,a.x,.35,a.y,b.x+u,.35,b.y+v,a.x+u,.35,a.y+v);
      weights.push(1,1,0,1,0,0);
    });
  }
  const geo=new T.BufferGeometry().setAttribute('position',new T.Float32BufferAttribute(position,3))
    .setAttribute('edgeWeight',new T.Float32BufferAttribute(weights,1));
  const mat=new T.ShaderMaterial({
    uniforms:{ floorBits:{value:bits}, space:{value:space} },
    vertexShader:`uniform float space;attribute float edgeWeight; varying vec3 o;
      void main(){o=vec3(position.xz/space+vec2(.5),edgeWeight);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`uniform sampler2D floorBits;varying vec3 o;
      void main(){if(texture2D(floorBits,o.xy).r<.5)discard;gl_FragColor=vec4(.008,.016,.029,pow(o.z,2.1)*.66);}`,
    transparent:true, depthWrite:false, side:T.DoubleSide,
  });
  const mesh=new T.Mesh(geo,mat);
  mesh.renderOrder=1;
  return mesh;
}

function wallMesh(poly,space) {
  const chamber=isVoidWall(poly);
  const tall=chamber ? 19.5 : poly.kind==='box' ? 11.5 : 23;
  const shape=shapeOf(poly.points,space);
  const geo=new T.ExtrudeGeometry(shape,{
    depth:chamber ? tall : tall-2.25, bevelEnabled:!chamber,
    bevelSize:-1.6,bevelOffset:0,bevelThickness:1.12,bevelSegments:1, steps:1,
  });
  geo.rotateX(-Math.PI*.5);
  const upper=new T.MeshStandardMaterial({
    color:chamber ? '#19354a' : '#796f61',roughness:chamber ? .88 : .57,metalness:chamber ? .18 : .45,
  });
  const side=new T.MeshStandardMaterial({
    color:chamber ? '#0e2236' : '#4e4541',roughness:chamber ? .95 : .76,metalness:chamber ? .10 : .40,
  });
  const block=new T.Mesh(geo,[upper,side]);
  block.userData.holoSolid=true;
  if(!chamber)block.position.y=1.12;
  const g=new T.Group();
  g.add(block);
  if(chamber){
    g.add(line(top(poly.points,space),tall+.13,'#7ad9eb',.53,true));
  }else{
    const wire=new T.LineSegments(new T.EdgesGeometry(geo,28),new T.LineBasicMaterial({
      color:'#d4bd93',transparent:true,opacity:.35,depthWrite:false,
    }));
    wire.position.y=block.position.y;
    g.add(wire);
  }
  return g;
}

function siteGlass(site,space,step,surface) {
  const pts=top(site.plantPolygon,space);
  const segments=surface ? surface.outline.map(edge=>top(edge,space))
    : pts.map((a,i)=>[a,pts[(i+1)%pts.length]]);
  const position=[],params=[];
  const height=7;
  segments.forEach(([a,b])=>{
    const length=Math.hypot(b.x-a.x,b.y-a.y);
    position.push(a.x,1,a.y,b.x,1,b.y,b.x,height,b.y,a.x,1,a.y,b.x,height,b.y,a.x,height,a.y);
    params.push(0,0,length,0,length,1,0,0,length,1,0,1);
  });
  const geo=new T.BufferGeometry().setAttribute('position',new T.Float32BufferAttribute(position,3))
    .setAttribute('scanUv',new T.Float32BufferAttribute(params,2));
  const glass=new T.Mesh(geo,new T.ShaderMaterial({
    vertexShader:`attribute vec2 scanUv;varying vec2 scan;void main(){scan=scanUv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`varying vec2 scan;void main(){
      float scanline=smoothstep(.76,.94,fract(scan.x*.23+scan.y*1.45));
      float rim=pow(scan.y,6.);
      gl_FragColor=vec4(.91,.34,.055,(.10+scanline*.09+rim*.27)*(1.-scan.y*.19));
      #include <colorspace_fragment>
    }`,
    transparent:true,depthWrite:false,side:T.DoubleSide,blending:T.AdditiveBlending,
  }));
  glass.renderOrder=2;
  const rim=line(surface ? segments.flat():pts,height+.12,'#ffcf83',.65,!surface);
  const corners=[];
  const along=(a,b)=>({x:a.x+(b.x-a.x)*.17,y:a.y+(b.y-a.y)*.17});
  if(surface){
    // Only a few long, valid contour segments contribute a soft accent.
    const metric=([a,b])=>Math.hypot(a.x-b.x,a.y-b.y);
    const longest=segments.filter(edge=>metric(edge)>=18).sort((a,b)=>metric(b)-metric(a)).slice(0,4);
    for(const [a,b] of longest)corners.push(a,along(a,b),b,along(b,a));
  }else for(let i=0;i<pts.length;i++){
    const a=pts[i], b=pts[(i+1)%pts.length], c=pts[(i+pts.length-1)%pts.length];
    corners.push(a,along(a,b),a,along(a,c));
  }
  const beacons=line(corners,height+.42,'#ffe1aa',.94);
  beacons.layers.enable(1);
  const g=new T.Group();
  const tint=new T.MeshBasicMaterial({color:'#a66c2d',transparent:true,opacity:.18,depthWrite:false});
  if(surface){
    const cells=[];
    for(const tile of surface.tiles){
      const [x,,z]=mapToStage(tile,space), r=x+tile.length, near=z+step, h=.71;
      cells.push(x,h,z,r,h,near,r,h,z, x,h,z,x,h,near,r,h,near);
    }
    const geo=new T.BufferGeometry().setAttribute('position',new T.Float32BufferAttribute(cells,3));
    g.add(new T.Mesh(geo,tint));
  }else{
    g.add(flat(shapeOf(site.plantPolygon,space),tint,.71),line(top(site.boundsPolygon,space),.6,'#ad8956',.5,true));
  }
  g.add(glass,rim,beacons);
  return g;
}

function siteDecal(site,space,surface) {
  if(surface && !surface.decal)return null;
  const canvas=document.createElement('canvas');
  canvas.width=256;canvas.height=126;
  const ctx=canvas.getContext('2d');
  ctx.lineWidth=3;ctx.strokeStyle='#D7AE71';ctx.strokeRect(5,7,246,110);
  ctx.fillStyle='#241807';ctx.fillRect(7,9,242,106);
  ctx.fillStyle='#FFF0C4';ctx.font='bold 80px Consolas,monospace';
  ctx.fillText(site.site,20,94);
  ctx.strokeStyle='#D7AE71';ctx.beginPath();ctx.moveTo(89,26);ctx.lineTo(89,102);ctx.stroke();
  ctx.fillStyle='#EACCA0';ctx.font='bold 26px Consolas,monospace';
  ctx.fillText('PLANT',107,62);ctx.font='17px Consolas,monospace';ctx.fillText('SECTOR '+site.site,107,87);
  const texture=new T.CanvasTexture(canvas);
  texture.colorSpace=T.SRGBColorSpace;
  const mesh=new T.Mesh(new T.PlaneGeometry(surface?.decal?.width??55,surface?.decal?.height??27),new T.MeshBasicMaterial({
    map:texture,transparent:true,opacity:.94,depthWrite:false,
  }));
  mesh.material.userData.holoStaticDecal=true;
  mesh.rotation.x=-Math.PI*.5;
  const lo=site.plantPolygon[0];
  mesh.position.set(...mapToStage(surface?.decal?.center??{x:lo.x+32,y:lo.y+20},space,.92));
  return mesh;
}

export function addStageGeometry(scene,map,displaySolids=map.collisionPolygons) {
  const sceneBuilt=new T.Group();
  scene.add(sceneBuilt);
  const space=map.coordinateSpace, half=space/2, size=map.walkableGrid.resolution;
  const data=floorMask(map.walkableGrid);
  const bits=new T.DataTexture(data,size,size,T.RedFormat);
  bits.magFilter=T.NearestFilter;
  bits.needsUpdate=true;
  const ambientGround=new T.Mesh(new T.PlaneGeometry(space*4,space*4),
    new T.ShaderMaterial({vertexShader:uvVertex,fragmentShader:landscape}));
  ambientGround.rotation.x=-Math.PI*.5;
  ambientGround.position.y=-126;
  sceneBuilt.add(ambientGround);
  sceneBuilt.add(
    plate(half+8,23,7,-64,'#0b1c30',.72),
    plate(half-12,21,13,-47,'#122438',.73),
    plate(half+10,21,21,-33.5,'#223941',.68),
  );
  const glassBackdrop=new T.Mesh(new T.PlaneGeometry(space,space),
    new T.ShaderMaterial({vertexShader:uvVertex,fragmentShader:deckLevel}));
  glassBackdrop.rotation.x=-Math.PI*.5;
  glassBackdrop.position.y=-12.3;
  sceneBuilt.add(glassBackdrop);
  const upper=outline(half+10,21), under=outline(half+8,23);
  sceneBuilt.add(line(upper,-11.8,'#6ab4d4',.63,true),line(under,-56.85,'#489ad8',.53,true));
  const rails=[];
  for(let edge=0;edge<4;edge++){
    for(let tick=-10;tick<=10;tick++){
      const i=tick*space/22, inset=half+3, length=(tick===0 || tick%5===0)?10:4;
      const a=edge===0?{x:i,y:-inset}:edge===1?{x:inset,y:i}:edge===2?{x:i,y:inset}:{x:-inset,y:i};
      const b={x:a.x+(edge===1?-length:edge===3?length:0),y:a.y+(edge===0?length:edge===2?-length:0)};
      rails.push(a,b);
    }
  }
  sceneBuilt.add(line(rails,-11.1,'#73bfce',.51));
  const edgeLeds=[];
  upper.forEach((a,i)=>{
    if(i%2!==0)return;
    const b=upper[(i+1)%upper.length];
    const at=t=>({x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t});
    edgeLeds.push(at(.09),at(.19),at(.81),at(.91));
  });
  const led=line(edgeLeds,-11.15,'#97ddf7',.83);
  led.layers.enable(1);
  sceneBuilt.add(led);
  const sitePos=id=>{
    const p=map.siteZones.find(site=>site.site===id)?.center;
    return p ? new T.Vector2(p.x/space,p.y/space) : new T.Vector2(-16,-16);
  };
  const floorMaterial=new T.ShaderMaterial({
    uniforms:{floorBits:{value:bits},texel:{value:1/size},aSite:{value:sitePos('A')},bSite:{value:sitePos('B')},cSite:{value:sitePos('C')}},
    vertexShader:uvVertex,fragmentShader:floorFragment});
  const board=new T.Mesh(new T.PlaneGeometry(space,space),floorMaterial);
  board.rotation.x=-Math.PI*.5;
  sceneBuilt.add(board,floorSkirt(data,size,space),shadowEdges(displaySolids,space,bits));
  for(const poly of displaySolids)sceneBuilt.add(wallMesh(poly,space));
  for(const site of map.siteZones){
    // Leave the accepted Haven look intact; the seven new layouts use valid source-grid plate contours.
    const surface=map.id==='haven' ? null : clipSiteSurface(map,site);
    if(surface && !surface.tiles.length)throw new Error('No valid original plant surface for '+map.id+'/'+site.site);
    const decal=siteDecal(site,space,surface);
    sceneBuilt.add(siteGlass(site,space,space/size,surface));
    if(decal)sceneBuilt.add(decal);
    const accent=new T.PointLight('#ffc98b',9200,182,2);
    accent.position.set(...mapToStage(site.center,space,51));
    sceneBuilt.add(accent);
  }
  scene.add(new T.AmbientLight('#9fb9d9',1.04));
  const key=new T.DirectionalLight('#a4d8ff',2.01);
  key.position.set(-370,820,-600);
  scene.add(key);
  return bits;
}

export function disposeTree(object) {
  object.traverse(node=>{
    node.geometry?.dispose();
    const list=Array.isArray(node.material)?node.material:node.material?[node.material]:[];
    list.forEach(mat=>{if(mat.userData.holoStaticDecal)mat.map?.dispose();mat.dispose()});
  });
}
