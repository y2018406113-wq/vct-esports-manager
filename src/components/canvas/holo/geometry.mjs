import * as T from './vendor/three.module.js';
import { floorMask, mapToStage } from './projection';
import { clipSiteSurface, siteStencil } from './siteSurface';
import { themes, modelBlock } from './diorama.mjs';

export const MINT = '#65eed4';
export const CORAL = '#ff787e';
export const GOLD = '#eed497';
export const INK = '#101a28';

// Shadows are baked once in map space rather than rendering a shadow map per frame.
const SUN_X=1.16, SUN_Z=.82;

function texturePlane(size,height,canvas){
  const texture=new T.CanvasTexture(canvas);
  texture.colorSpace=T.SRGBColorSpace;
  texture.anisotropy=2;
  const material=new T.MeshBasicMaterial({map:texture,alphaTest:.48});
  material.userData.holoStaticDecal=true;
  const mesh=new T.Mesh(new T.PlaneGeometry(size,size),material);
  mesh.rotation.x=-Math.PI*.5;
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

function plantMark(c,map,p,site,markers){
  const step=map.coordinateSpace/map.walkableGrid.resolution;
  const surface=clipSiteSurface(map,site);
  if(!surface.tiles.length)throw new Error('No valid original plant surface for '+map.id+'/'+site.site);
  const mask=new Path2D();
  for(const tile of surface.tiles)mask.rect(tile.x,tile.y,tile.length,step);
  c.fillStyle=p.paint;c.globalAlpha=.9;c.fill(mask);c.globalAlpha=1;
  c.beginPath();
  for(const [a,b] of surface.outline){c.moveTo(a.x,a.y);c.lineTo(b.x,b.y)}
  c.strokeStyle='#fff8de';c.lineWidth=2.6;c.stroke();
  const decal=siteStencil(map,site,surface);
  if(!decal)return;
  const {center,width,height}=decal;
  markers.push({point:new T.Vector3(...mapToStage(center,map.coordinateSpace,.15)),radius:height*.42});
  c.save();
  c.translate(center.x,center.y);
  c.font='900 '+height*1.17+'px Arial, sans-serif';
  c.textAlign='center';
  c.textBaseline='alphabetic';
  c.lineJoin='round';
  c.lineWidth=Math.max(2,height*.094);
  c.strokeStyle=p.paint;c.fillStyle='#ffffff';
  c.strokeText(site.site,0,height*.42,width*.96);
  c.fillText(site.site,0,height*.42,width*.96);
  c.restore();
}

function street(map,p,shadows,edges,markers){
  const s=map.coordinateSpace,n=map.walkableGrid.resolution, step=s/n;
  const mask=floorMask(map.walkableGrid);
  const c=surface(n*Math.max(1,Math.floor(2048/n)),s);
  paving(c,map,p);
  for(const site of map.siteZones)plantMark(c,map,p,site,markers);
  c.save();
  c.fillStyle=p.shadow+'48';c.shadowColor=p.shadow+'db';c.shadowBlur=7;
  c.fill(shadows);
  c.fillStyle=p.shadow+'aa';c.shadowBlur=14;
  c.fill(edges);
  c.restore();

  // The source bitset is authoritative even for narrow alleys and Abyss holes.
  // Keep the edges at an integer number of texels and join horizontal runs.
  const path=new Path2D(), skirt=[];
  function edge(x,z,u,v){
    const a=(x-n/2)*step, b=(z-n/2)*step, r=(u-n/2)*step, t=(v-n/2)*step;
    skirt.push(a,0,b,r,0,t,r,-10,t,a,0,b,r,-10,t,a,-10,b);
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
  c.globalCompositeOperation='destination-in';c.fillStyle='#fff';c.fill(path);
  const geometry=new T.BufferGeometry().setAttribute('position',new T.Float32BufferAttribute(skirt,3));
  const sides=new T.Mesh(geometry,new T.MeshBasicMaterial({color:p.trim,side:T.DoubleSide}));
  return [texturePlane(s,0,c.canvas),sides];
}

export function addStageGeometry(scene,map,displaySolids=map.collisionPolygons) {
  const s=map.coordinateSpace,p=themes[map.id];
  const material=new T.MeshLambertMaterial({vertexColors:true});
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
  scene.add(backdrop(p,s),platform(map,p));
  displaySolids.forEach((poly,i)=>scene.add(modelBlock(map,poly,i,material,projectShadow)));
  scene.add(...street(map,p,shadows,edges,markers));
  const sun=new T.DirectionalLight('#fff1d7',2.61);
  sun.position.set(-SUN_X,1,-SUN_Z).multiplyScalar(900);
  sun.castShadow=true;
  sun.shadow.mapSize.set(2048,2048);
  Object.assign(sun.shadow.camera,{left:-720,right:720,top:540,bottom:-540,near:600,far:2400});
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.normalBias=.7;
  sun.shadow.radius=2.2;
  scene.add(sun,new T.HemisphereLight(p.sky,'#927c84',1.72));
  return {markers};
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
