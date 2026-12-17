import * as T from './vendor/three.module.js';
import { mappedUv, tex, rand } from './ascentTexture.mjs';

const tau=Math.PI*2;
const corners=(x,z,w,d,y)=>[[x,y,z],[x,y,z+d],[x+w,y,z+d],[x+w,y,z]];
const quad=[[0,0],[1,0],[1,1],[0,1]];
const colorKey=(name)=>tex[name]??tex.plaster;

// One batch per original collision lot. Ornament-heavy landmarks add vertices,
// not draw calls. Use a cheap optional box for the chase camera to cut away.
export function createMiniatureBatch(s,material) {
  const xyz=[],uv=[],colors=[],proxies=[],cache=new Map();
  const half=s*.5;
  function face(a,b,c,d,color,skin='plaster',ao=.95,coords=quad){
    if(!cache.has(color))cache.set(color,new T.Color(color));
    const tint=cache.get(color), vertices=d?[a,b,c,d]:[a,b,c],slot=colorKey(skin);
    for(const i of d?[0,1,2,0,2,3]:[0,1,2]){
      const p=vertices[i], brightness=i<2?ao:1;
      xyz.push(p[0]-half,p[1],p[2]-half);
      uv.push(...mappedUv(slot,...coords[i]));
      colors.push(tint.r*brightness,tint.g*brightness,tint.b*brightness);
    }
  }
  function shell(low,high,color,skin='plaster',top=color,topSkin=skin){
    for(let i=0;i<low.length;i++){
      const j=(i+1)%low.length;
      face(low[i],low[j],high[j],high[i],color,skin,.82);
    }
    if(!top)return;
    const xs=high.map(p=>p[0]),zs=high.map(p=>p[2]);
    const x=Math.min(...xs),z=Math.min(...zs),w=Math.max(.01,Math.max(...xs)-x),d=Math.max(.01,Math.max(...zs)-z);
    const texcoords=high.map(p=>[(p[0]-x)/w,1-(p[2]-z)/d]);
    for(let i=2;i<high.length;i++)face(high[0],high[i-1],high[i],null,top,topSkin,1,[texcoords[0],texcoords[i-1],texcoords[i]]);
  }
  function box(x,z,w,d,y,h,color,skin='plaster',top=color,topSkin=skin) {
    if(w>0&&d>0&&h>0)shell(corners(x,z,w,d,y),corners(x,z,w,d,y+h),color,skin,top,topSkin);
  }
  function bevel(x,z,w,d,y,h,inset,color,skin='plaster',top=color,topSkin=skin) {
    if(w<=0||d<=0||h<=0)return;
    inset=Math.min(inset,w*.475,d*.475);
    shell(corners(x,z,w,d,y),corners(x+inset,z+inset,w-2*inset,d-2*inset,y+h),color,skin,top,topSkin);
  }
  function round(x,z,y,r,R,h,color,skin='stone',top=color,topSkin=skin,segments=10,squash=1) {
    if(r<0||R<0||h<=0)return;
    const ring=(rad,up)=>Array.from({length:segments},(_,i)=>{
      const a=tau*i/segments;
      return [x+Math.sin(a)*rad,up,z+Math.cos(a)*rad*squash];
    });
    shell(ring(r,y),ring(R,y+h),color,skin,top,topSkin);
  }
  function solid(x,z,w,d,y,h){
    if(w>0&&d>0&&h>0)proxies.push([x,z,w,d,y,h]);
  }
  function roof(x,z,w,d,y,h,color,axis='x',hip=.15) {
    if(w<=0||d<=0||h<=0)return;
    box(x,z,w,d,y,1.3,'#847569','stone');
    const [a,b,c,e]=corners(x,z,w,d,y+1.3), peak=y+h+1.3;
    const [p,q]=axis==='x'
      ? [[x+w*hip,peak,z+d*.5],[x+w*(1-hip),peak,z+d*.5]]
      : [[x+w*.5,peak,z+d*hip],[x+w*.5,peak,z+d*(1-hip)]];
    if(axis==='x'){
      face(a,b,p,null,color,hip?'terracotta':'plaster');
      face(b,c,q,p,color,'terracotta');
      face(c,e,q,null,color,hip?'terracotta':'plaster');
      face(e,a,p,q,color,'terracotta');
      box(p[0],p[2]-.47,Math.max(.2,q[0]-p[0]),.94,peak,1,color,'terracotta');
    }else{
      face(a,b,q,p,color,'terracotta');
      face(b,c,q,null,color,hip?'terracotta':'plaster');
      face(c,e,p,q,color,'terracotta');
      face(e,a,p,null,color,hip?'terracotta':'plaster');
      box(p[0]-.47,p[2],.94,Math.max(.2,q[2]-p[2]),peak,1,color,'terracotta');
    }
  }
  // Recessed doorway or gateway on a real blocked lot; all of the painted
  // opening stays within width/depth. It's not a new navigable portal.
  function arch(x,z,y,lift,w,d,dir='south',color='#d8bea3',opening='#494447'){
    if(w<=0||d<=0||lift<=0)return;
    const horizontal=dir==='south'||dir==='north',span=horizontal?w:d;
    const g=(u,v)=>dir==='north'?[x+w-u,v,z+.04]:
      dir==='east'?[x+w-.04,v,z+d-u]:dir==='west'?[x+.04,v,z+u]:[x+u,v,z+d-.04];
    const rim=Math.min(3,span*.14),r=(span-rim*2)/2,mid=span/2,high=y+lift;
    const archY=high-Math.min(lift*.47,r);
    const halfArch=(a,radius)=>g(mid+Math.cos(a)*radius,archY+Math.sin(a)*Math.min(lift*.47,radius));
    face(g(0,y),g(rim,y),g(rim,archY),g(0,archY),color,'stone');
    face(g(span-rim,y),g(span,y),g(span,archY),g(span-rim,archY),color,'stone');
    face(g(rim,y),g(span-rim,y),g(span-rim,archY),g(rim,archY),opening,'wood');
    for(let i=0;i<9;i++){
      const a=i*Math.PI/9,b=(i+1)*Math.PI/9;
      face(g(mid,archY),halfArch(a,r),halfArch(b,r),null,opening,'wood');
      face(halfArch(a,r),halfArch(a,r+rim),halfArch(b,r+rim),halfArch(b,r),color,'stone');
    }
  }
  function rail(x,z,w,d,y,color='#57685f'){
    if(w<=0||d<=0)return;
    const n=Math.max(2,Math.ceil(w/6));
    for(let i=0;i<=n;i++)box(x+(w-.8)*i/n,z,.8,d,y,4.5,color,'bronze');
    box(x,z,w,d,y+4.5,.78,color,'bronze');
  }
  function crate(x,z,w,d,y,h,color,skin='metal'){
    if(w<=0||d<=0||h<=0)return;
    const e=Math.min(1.6,w*.15,d*.15);
    box(x,z,w,d,y,Math.min(.8,h*.16),skin==='wood'?'#6d5848':'#4d5961',skin);
    bevel(x+.15,z+.15,w-.3,d-.3,y+.7,h-.7,e*.61,color,skin,color,skin);
    for(const t of [.14,.83])box(x+w*t,z+d*.07,w*.035,d*.86,y+h,.58,skin==='wood'?'#8d6949':'#85928d',skin);
  }
  function tree(x,z,y,r,variant='olive',seed=0){
    const trunk=variant==='palm'?r*1.80:r*.83;
    round(x,z,y,r*.105,r*.075,trunk,'#7c614a','wood','#85705b','wood',7);
    if(variant==='cypress'){
      round(x,z,y+r*.37,r*.48,r*.53,r*.76,'#3d6e52','cliff',undefined,undefined,7);
      round(x,z,y+r*1.13,r*.53,.055*r,r*1.35,'#548557','cliff',undefined,undefined,7);
    }else if(variant==='palm'){
      for(let i=0;i<8;i++){
        const a=i*tau/8+seed*.13,u=Math.sin(a),v=Math.cos(a);
        const p=[x,y+trunk,z],l=[x+r*(u*.47-v*.17),y+trunk+r*.25,z+r*(v*.47+u*.17)];
        const tip=[x+r*u,y+trunk-r*.41,z+r*v],q=[x+r*(u*.45+v*.16),y+trunk+r*.18,z+r*(v*.45-u*.16)];
        face(p,l,tip,null,i%2?'#598f62':'#649f62','cliff');face(p,tip,q,null,'#427e56','cliff');
      }
    }else for(let i=0;i<6;i++){
      const a=i*tau/6,dx=x+r*.41*Math.cos(a),dz=z+r*.41*Math.sin(a),v=y+r*(.69+.10*((i+seed)%3));
      const tone=variant==='cherry'?['#cf8398','#d87888','#edafbc'][i%3]:['#527952','#6c8752','#78905f'][i%3];
      round(dx,dz,v,r*.24,r*.51,r*.35,tone,'cliff',undefined,undefined,6);
      round(dx,dz,v+r*.35,r*.51,r*.27,r*.24,tone,'cliff',undefined,undefined,6);
    }
  }
  function finish(name,shadow=true){
    const group=new T.Group();
    group.name=name;
    if(!xyz.length)return group;
    const geometry=new T.BufferGeometry()
      .setAttribute('position',new T.Float32BufferAttribute(xyz,3))
      .setAttribute('uv',new T.Float32BufferAttribute(uv,2))
      .setAttribute('color',new T.Float32BufferAttribute(colors,3));
    geometry.computeVertexNormals();
    const mesh=new T.Mesh(geometry,material);
    mesh.castShadow=shadow;mesh.receiveShadow=true;
    mesh.name=name+'-skin';group.add(mesh);
    for(const [x,z,w,d,y,h] of proxies){
      const mesh=new T.Mesh(new T.BoxGeometry(w,h,d),material);
      mesh.visible=false;mesh.userData.holoSolid=true;
      mesh.position.set(x+w*.5-half,y+h*.5,z+d*.5-half);group.add(mesh);
    }
    return group;
  }
  return {face,shell,box,bevel,round,solid,roof,arch,rail,crate,tree,finish};
}

function bounds(poly) {
  const xs=poly.points.map(p=>p.x),zs=poly.points.map(p=>p.y);
  const x=Math.min(...xs),z=Math.min(...zs),w=Math.max(...xs)-x,d=Math.max(...zs)-z;
  const rect=poly.points.length===4&&new Set(poly.points.map(p=>p.x+':'+p.y)).size===4&&
    poly.points.every(p=>(p.x===x||p.x===x+w)&&(p.y===z||p.y===z+d));
  return {x,z,w,d,rect};
}
export function artBlock(map,poly,i,material,palette,art,shadow){
  const m=createMiniatureBatch(map.coordinateSpace,material),rect=bounds(poly);
  const {x,z,w,d}=rect,y=art.heightAt?.(x+w*.5,z+d*.5)??0;
  const h=poly.kind==='wall'?17:poly.kind==='box'?10:18;
  if(!rect.rect){
    const path=poly.points.map(p=>[p.x,y,p.y]).reverse();
    m.shell(path,path.map(p=>[p[0],p[1]+h,p[2]]),palette.wall,'stone',palette.accent,'metal');
    shadow(x,z,w,d,h,poly.points);
  }else if(!art.lot?.(m,{map,poly,i,x,z,w,d,y,h,palette,shadow})){
    if(poly.kind==='wall'){
      m.box(x,z,w,d,y-7,h+7,palette.wall,'plaster',palette.roof,'stone');
      const p=Math.min(w*.12,d*.12,3.5);
      m.bevel(x+p,z+p,w-2*p,d-2*p,y+h,2.45,1,palette.trim,'stone',palette.roof,'stone');
    }else m.crate(x,z,w,d,y,h,palette.accent,poly.kind==='box'?'wood':'metal');
    if(poly.blocksSight)m.solid(x,z,w,d,y,h);
    shadow(x,z,w,d,h);
  }
  return m.finish('map-detail:'+poly.id);
}

const sideColors=['#b5a895','#9ca39e','#716460','#7e8586','#a0978f','#665e64'];
export function artLandscape(map,material,palette,art){
  const s=map.coordinateSpace,m=createMiniatureBatch(s,material),base=art.base;
  if(base?.outline?.length>=3){
    const wall=base.color??palette.voids,low=base.capY??-20,depth=base.depth??50, rnd=rand(20112);
    // Only the skirts. A separate alpha-masked cap is optional; a deep drop
    // is never plugged with the rectangular platform from the old renderer.
    const rings=Array.from({length:5},(_,j)=>base.outline.map(([x,z])=>{
      const t=j/4,shrink=1-t*.137;
      const rag=j?(rnd()-.5)*Math.min(7,s*.009):0;
      return [s*.5+(x-s*.5)*shrink+rag,low-t*depth+rag*.48,s*.5+(z-s*.5)*shrink-rag];
    }));
    const top=base.outline;
    const signed=top.reduce((total,[x,z],i)=>total+x*top[(i+1)%top.length][1]-z*top[(i+1)%top.length][0],0);
    for(let j=0;j<rings.length-1;j++){
      const a=signed<0?rings[j]:[...rings[j]].reverse(),b=signed<0?rings[j+1]:[...rings[j+1]].reverse();
      for(let i=0;i<a.length;i++){
        const v=(i+1)%a.length,c=j===0?wall:sideColors[(i*j+2*j)%sideColors.length];
        m.face(b[i],b[v],a[v],a[i],c,'cliff',.81);
      }
    }
  }
  art.scenery?.(m,{map,s,palette});
  return m.finish('diorama-undercroft:'+map.id,false);
}
