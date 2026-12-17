import * as T from './vendor/three.module.js';
import { ascentDistricts, ascentHeight, ascentIslandOutline, ascentProps } from './ascentLayout.mjs';
import { mappedUv, rand, tex } from './ascentTexture.mjs';

const tau=Math.PI*2;
const pale='#e9d8be', chalk='#fff0d6', brick='#a97b62', iron='#42564d', oak='#967452';
const clay='#bc755a', cedar='#936852', lead='#5b5e60';
const foot=(x,z,w,d,y)=>[[x,y,z],[x,y,z+d],[x+w,y,z+d],[x+w,y,z]];
const uvQuad=[[0,0],[1,0],[1,1],[0,1]];

/** Static textured geometry is batched by original collision block. */
function craft(space,material) {
  const positions=[],uv=[],colors=[],proxies=[],cache=new Map();
  const rgb=(color,k)=>{
    if(!cache.has(color))cache.set(color,new T.Color(color));
    const c=cache.get(color);
    return [c.r*k,c.g*k,c.b*k];
  };
  function face(a,b,c,d,color,texture,ao=1,coords=uvQuad){
    const points=d?[a,b,c,d]:[a,b,c];
    for(const i of d?[0,1,2,0,2,3]:[0,1,2]){
      const p=points[i];
      positions.push(p[0]-space/2,p[1],p[2]-space/2);
      uv.push(...mappedUv(texture,...coords[i]));
      colors.push(...rgb(color,i<2?ao:1));
    }
  }
  function shell(lo,hi,wall,skin,cap=wall,capSkin=skin,shade=.78){
    for(let i=0;i<lo.length;i++){
      const j=(i+1)%lo.length;
      face(lo[i],lo[j],hi[j],hi[i],wall,skin,shade);
    }
    if(cap) for(let i=2;i<hi.length;i++){
      const a=hi[0],b=hi[i-1],c=hi[i];
      // Preserve upper-face UVs across the two triangles in a box.
      const coords=hi.length===4 ? [[0,0],uvQuad[i-1],uvQuad[i]] : [[.5,.5],[0,.25],[1,.25]];
      face(a,b,c,null,cap,capSkin,1,coords);
    }
  }
  function box(x,z,w,d,y,h,wall,skin=tex.plaster,cap=wall,capSkin=skin){
    if(w<.01||d<.01||h<=0)return;
    shell(foot(x,z,w,d,y),foot(x,z,w,d,y+h),wall,skin,cap,capSkin);
  }
  function collar(x,z,w,d,y,h,inset,wall,skin,cap=wall,capSkin=skin){
    shell(foot(x,z,w,d,y),foot(x+inset,z+inset,w-2*inset,d-2*inset,y+h),wall,skin,cap,capSkin,.91);
  }
  function ring(x,z,y,r,R,h,wall,skin,cap=wall,capSkin=skin,segments=12,squash=1){
    const points=(radius,up)=>Array.from({length:segments},(_,i)=>{
      const a=(i+.5)*tau/segments;
      return [x+Math.sin(a)*radius,up,z+Math.cos(a)*radius*squash];
    });
    shell(points(r,y),points(R,y+h),wall,skin,cap,capSkin,.78);
  }
  function solid(x,z,w,d,y,h){
    if(w>0&&d>0&&h>0)proxies.push({x,z,w,d,y,h});
  }
  function finish(name){
    const group=new T.Group();group.name=name;
    if(!positions.length)return group;
    const geo=new T.BufferGeometry();
    geo.setAttribute('position',new T.Float32BufferAttribute(positions,3));
    geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
    geo.setAttribute('color',new T.Float32BufferAttribute(colors,3));
    geo.computeVertexNormals();
    const mesh=new T.Mesh(geo,material);mesh.castShadow=mesh.receiveShadow=true;
    mesh.name=name+'-surfaces';
    group.add(mesh);
    for(const {x,z,w,d,y,h} of proxies){
      const proxy=new T.Mesh(new T.BoxGeometry(w,h,d),material);
      proxy.position.set(x+w*.5-space*.5,y+h*.5,z+d*.5-space*.5);
      proxy.visible=false;proxy.userData.holoSolid=true;group.add(proxy);
    }
    return group;
  }
  return {face,shell,box,ring,collar,solid,finish};
}

function facadePoint(x,z,dir,u,y,proud=0){
  if(dir==='north') return [x-u,y,z-proud];
  if(dir==='east') return [x+proud,y,z-u];
  if(dir==='west') return [x-proud,y,z+u];
  return [x+u,y,z+proud];
}
function panel(m,g,u,v,y,h,color,skin=tex.plaster,proud=.32){
  m.face(g(u,y,proud),g(v,y,proud),g(v,y+h,proud),g(u,y+h,proud),color,skin,.87);
}
function arcade(m,g,u,y,w,h,stone=pale,glass='#534843'){
  const r=w/2, mid=u+r, spr=y+h-r, frame=Math.min(3.6,r*.23);
  panel(m,g,u-frame,u,y,h-r,stone,tex.stone,.7);
  panel(m,g,u+w,u+w+frame,y,h-r,stone,tex.stone,.7);
  panel(m,g,u,u+w,y,h-r,glass,tex.wood,.53);
  for(let i=0;i<9;i++){
    const a=i*Math.PI/9,b=(i+1)*Math.PI/9;
    const arch=(t,r,d)=>g(mid+Math.cos(t)*r,spr+Math.sin(t)*r,d);
    m.face(g(mid,spr,.53),arch(a,r,.53),arch(b,r,.53),null,glass,tex.wood);
    m.face(arch(a,r,.7),arch(a,r+frame,.7),arch(b,r+frame,.7),arch(b,r,.7),
      i%3?stone:chalk,tex.stone);
  }
}
function facade(m,x,z,dir,w,y,h,{light=pale,shutter='#4c6863',doors=true,sign,balcony=false}={}){
  const g=(u,v,d)=>facadePoint(x,z,dir,u,v,d);
  if(w<12)return;
  panel(m,g,.8,w-.8,y+2.1,Math.min(4,h*.22),light,tex.stone);
  panel(m,g,.4,w-.4,y+h-3,2.2,light,tex.stone);
  const n=Math.max(1,Math.round(w/21)),bay=w/n;
  for(let i=0;i<n;i++){
    const u=(i+.5)*bay, a=Math.min(7,bay*.30);
    if(h>=31 && doors && i%2===0)arcade(m,g,u-a,y+4,a*2,Math.min(15,h*.46),light);
    if(h<20)continue;
    const v=y+h-14, winW=Math.min(4,bay*.20), winH=h>35?10:8;
    panel(m,g,u-winW-1.6,u+winW+1.6,v-.8,winH+1.6,light,tex.stone,.58);
    panel(m,g,u-winW,u+winW,v,winH,'#3a5359',tex.bronze,.76);
    panel(m,g,u-winW-2.6,u-winW-.6,v,winH,shutter,tex.wood,1.02);
    panel(m,g,u+winW+.6,u+winW+2.6,v,winH,shutter,tex.wood,1.02);
    panel(m,g,u-1,u+1,v,winH,pale,tex.wood,1.03);
    if(balcony&&i%2===0){
      panel(m,g,u-winW-3,u+winW+3,v-1.6,2,iron,tex.metal,2.3);
      for(let k=-2;k<=2;k++)panel(m,g,u+k*2.4-.45,u+k*2.4+.45,v,3.7,iron,tex.bronze,2.3);
      panel(m,g,u-winW-3,u+winW+3,v+3.7,.7,iron,tex.bronze,2.3);
    }
  }
  if(sign){
    const half=Math.min(w*.36,25),u=w*.5;
    panel(m,g,u-half,u+half,y+h*.47,7.4,'#fff6e6',sign,1.28);
  }
}
function roof(m,x,z,w,d,y,h,color,along='x',hip=.18){
  if(w<7||d<7)return;
  m.box(x,z,w,d,y,2.2,'#825c4c',tex.stone,pale);
  const floorY=y+2.2, peakY=floorY+h, shade='#a76757', kit=tex.terracotta;
  const [a,b,c,e]=foot(x,z,w,d,floorY);
  if(along==='x'){
    const p=[x+hip*w,peakY,z+d*.5], q=[x+(1-hip)*w,peakY,z+d*.5];
    m.face(a,b,p,null,hip?color:pale,hip?kit:tex.plaster,1,[[0,0],[1,0],[.5,1]]);
    m.face(b,c,q,p,color,kit,.97);
    m.face(c,e,q,null,hip?color:pale,hip?kit:tex.plaster,1,[[0,0],[1,0],[.5,1]]);
    m.face(e,a,p,q,shade,kit,.96);
    m.box(p[0]-.65,p[2]-.96,Math.max(1,q[0]-p[0]+1.3),1.92,peakY,1.5,color,kit);
  }else{
    const p=[x+w*.5,peakY,z+hip*d], q=[x+w*.5,peakY,z+(1-hip)*d];
    m.face(a,b,q,p,shade,kit,.95);
    m.face(b,c,q,null,hip?color:pale,hip?kit:tex.plaster,1,[[0,0],[1,0],[.5,1]]);
    m.face(c,e,p,q,color,kit,.99);
    m.face(e,a,p,null,hip?color:pale,hip?kit:tex.plaster,1,[[0,0],[1,0],[.5,1]]);
    m.box(p[0]-.96,p[2]-.65,1.92,Math.max(1,q[2]-p[2]+1.3),peakY,1.5,color,kit);
  }
}

function shrub(m,x,z,y,r,style='olive',seed=0){
  m.ring(x,z,y,r*.091,r*.061,r*.91,'#685947',tex.wood,'#7b654d',tex.wood,7);
  if(style==='cypress'){
    m.ring(x,z,y+r*.43,r*.43,r*.58,r*.66,'#3f684d',tex.cliff,undefined,undefined,9);
    m.ring(x,z,y+r*1.09,r*.58,r*.34,r*.94,'#507a56',tex.cliff,undefined,undefined,9);
    m.ring(x,z,y+r*2.03,r*.34,.24,r*.69,'#618c5f',tex.cliff,undefined,undefined,9);
    return;
  }
  const rnd=rand(1129+seed);
  for(let i=0;i<6;i++){
    const angle=i*tau/6+rnd()*.29, u=x+r*.43*Math.cos(angle),v=z+r*.43*Math.sin(angle);
    const h=y+r*(.79+rnd()*.34);
    const c=['#50744b','#658451','#759164','#4d6a48','#809969','#547748'][i];
    m.ring(u,v,h,r*.29,r*.52,r*.31,c,tex.cliff,undefined,undefined,7);
    m.ring(u,v,h+r*.31,r*.52,r*.36,r*.29,c,tex.cliff,'#82966d',tex.cliff,7);
  }
}
function garden(m,x,z,w,d,y,mode=0){
  m.box(x,z,w,d,y,1.2,'#83845c',tex.stone,'#849165',tex.cliff);
  m.box(x+w*.48,z+2,w*.11,d-4,y+1.2,.65,'#d7c8a8',tex.stone);
  if(w>24&&d>25)for(let i=0;i<(mode===1?3:5);i++){
    const u=x+w*(.22+.55*(i%2)),v=z+d*(.18+.25*Math.floor(i/2)+.11*(i%2));
    shrub(m,u,v,y+1.2,Math.min(w*.16,d*.14,14),mode===1?'olive':'cypress',i+Math.round(x));
  }
}

function rail(m,x,z,w,d,y,style='stone'){
  const color=style==='stone'?pale:iron, slot=style==='stone'?tex.stone:tex.bronze;
  const n=Math.max(2,Math.round(w/5.5));
  m.box(x,z,w,d,y,.9,color,slot);
  for(let i=0;i<=n;i++)m.box(x+(w-1)*i/n,z+.2,1,Math.max(.5,d-.4),y,4.9,color,slot);
  m.box(x,z,w,d,y+4.9,1,color,slot);
}
function lamppost(m,x,z,y,h=16){
  m.ring(x,z,y,2.5,1.44,2.5,iron,tex.bronze,undefined,undefined,6);
  m.ring(x,z,y+2.5,1.3,.65,h-8,iron,tex.bronze,undefined,undefined,6);
  m.ring(x,z,y+h-5.5,1.4,2.4,3.2,'#e9be78',tex.bronze,'#fdf7b7',tex.bronze,6);
  m.ring(x,z,y+h-2.3,2.6,.8,2.3,'#5b5854',tex.bronze,undefined,undefined,6);
}
function flowerBox(m,x,z,w,d,y,seed){
  m.box(x,z,w,d,y,2.5,'#9e6e59',tex.wood,'#5b6441',tex.cliff);
  const n=Math.max(2,Math.floor(w/3)),r=Math.min(1.5,d*.28,w*.18);
  for(let i=0;i<n;i++)m.ring(x+w*(i+.5)/n,z+d*.5,y+2.5,r*.6,r,r*1.1,
    '#6b895b',tex.cliff,(i+seed)%3?'#d17883':'#ebc998',tex.plaster,6);
}
function canopy(m,x,z,w,d,y,skin=tex.cloth){
  for(let i=0;i<2;i++)m.box(x+w*.05+i*w*.89,z+d-1.3,1.25,1.25,y,14.2,oak,tex.wood);
  const high=y+17, edge=y+14;
  m.face([x,high,z],[x,edge,z+d],[x+w,edge,z+d],[x+w,high,z],'#d4bb8e',skin);
  m.box(x,z+d-.8,w,.8,edge-2,2.1,'#9e8f65',skin);
}
function crates(m,x,z,w,d,y,h,color=oak,metal=false){
  const kit=metal?tex.metal:tex.wood;
  m.collar(x,z,w,d,y,h,Math.min(w,d)*.055,color,kit,color,kit);
  const r=Math.min(w,d)*.083;
  m.box(x+r,z+r,w-2*r,d-2*r,y+h,.42,'#baab80',tex.wood,color,kit);
  m.box(x+r,z+r,r,d-2*r,y+h+.42,.55,metal?'#566d62':'#7f5c41',kit);
  m.box(x+w-2*r,z+r,r,d-2*r,y+h+.42,.55,metal?'#566d62':'#7f5c41',kit);
}

function palazzo(m,x,z,w,d,y,opts={},shadow=()=>{}){
  const h=opts.h??30, tone=opts.tone??'#e8c4a0',roofTone=opts.roof??clay;
  if(w<12||d<12)return;
  const pad=Math.min(1.6,w*.085,d*.085), a=x+pad,b=z+pad,W=w-2*pad,D=d-2*pad;
  m.box(x,z,w,d,y,2.4,brick,tex.stone,pale);
  m.box(a,b,W,D,y+2.4,h,tone,tex.plaster);
  const top=y+h+2.4;
  m.box(x+.4,z+.4,w-.8,d-.8,top-3.2,1.8,brick,tex.stone,chalk);
  let roofH=Math.min(opts.roofH??d*.19,w*.29,19);
  if(opts.terrace){
    roofH=7;
    m.box(x+.5,z+.5,w-1,d-1,top,2.8,pale,tex.stone,'#b0a691',tex.stone);
    rail(m,x+2,z+d-4,w-4,2.0,top+2.8,'stone');
    const awning=Math.min(w*.45,24);
    canopy(m,x+w*.19,z+d*.19,awning,Math.min(d*.40,19),top+2.8);
    flowerBox(m,x+2.5,z+2.8,w-5,2.9,top+3.1,Math.round(x));
  }else if(opts.shed){
    roofH=6.3;
    const [a,b,c,e]=foot(x+.55,z+.55,w-1.1,d-1.1,top);
    const p=[a[0],top+roofH,a[2]],q=[e[0],top+roofH,e[2]];
    m.face(p,b,c,q,roofTone,tex.metal,.86);
    m.face(a,b,p,null,tone,tex.plaster);
    m.face(c,e,q,null,tone,tex.plaster);
    m.face(e,a,p,q,tone,tex.plaster);
    m.box(x+1,z+.8,w-2,2,top+roofH,1.1,lead,tex.bronze);
  }else roof(m,x+.45,z+.45,w-.90,d-.90,top,roofH,roofTone,opts.axis,opts.hip??.15);
  const front=opts.front??'south';
  if(front==='north'){
    facade(m,a+W,b,'north',W,y+2.4,h,opts);
  }else if(front==='east'){
    facade(m,a+W,b+D,'east',D,y+2.4,h,opts);
  }else if(front==='west'){
    facade(m,a,b,'west',D,y+2.4,h,opts);
  }else facade(m,a,b+D,'south',W,y+2.4,h,opts);
  if(front!=='east')facade(m,a+W,b+D,'east',D,y+2.4,h,{...opts,sign:undefined,balcony:false});
  if(!opts.terrace&&!opts.shed&&opts.chimney!==false&&w>=26&&d>=27){
    m.box(a+W*.28,b+D*.27,6.2,6.2,top+h*.12,Math.min(roofH+4,h*.55),tone,tex.plaster);
    m.box(a+W*.28-.5,b+D*.27-.5,7.2,7.2,top+h*.12+Math.min(roofH+4,h*.55),1.8,lead,tex.stone);
  }
  m.solid(a,b,W,D,y,h+3);
  shadow(x,z,w,d,Math.max(4,top+roofH*.79));
}

function dome(m,x,z,y,r,color='#5b877c'){
  m.ring(x,z,y,r,r,2.9,pale,tex.stone,undefined,undefined,16);
  m.ring(x,z,y+2.9,r*.94,r*.94,r*.16,pale,tex.stone,undefined,undefined,16);
  const base=y+2.9+r*.16;
  for(let i=0;i<6;i++){
    const a=i/6*Math.PI*.5,b=(i+1)/6*Math.PI*.5;
    m.ring(x,z,base+Math.sin(a)*r*.80,r*.92*Math.cos(a),Math.max(.30,r*.92*Math.cos(b)),
      (Math.sin(b)-Math.sin(a))*r*.80,color,tex.bronze,undefined,undefined,16);
  }
  m.ring(x,z,base+r*.80,2.9,1.8,4,chalk,tex.stone,undefined,undefined,8);
  m.ring(x,z,base+r*.80+4,2.4,.4,6,'#bca76d',tex.bronze,undefined,undefined,8);
}

function chapel(m,x,z,w,d,y,shadow){
  m.collar(x,z,w,d,y,4,1.5,brick,tex.stone,pale);
  m.box(x+5,z+7,w-10,d-14,y+4,25,'#e9c8a5',tex.plaster);
  roof(m,x+3,z+5,w-6,d-10,y+29,10,'#b67661','z',.19);
  const g=(u,v,n)=>facadePoint(x+w-5,z+d-7,'east',u,v,n);
  for(let i=1;i<=3;i++){
    arcade(m,g,i*(d-14)*.24-8,y+6,14,18,chalk,'#605653');
    const z0=z+d-7-i*(d-14)*.24;
    m.box(x+w-4.6,z0-1.1,2.8,2.2,y+4,24,chalk,tex.stone);
  }
  m.box(x+w-5,z+7,4,d-14,y+26,2.8,pale,tex.stone);
  const cx=x+w*.44,cz=z+d*.55,r=Math.min(w,d)*.275;
  m.ring(cx,cz,y+31,r*1.2,r*1.15,12,'#e9d5be',tex.stone,undefined,undefined,12);
  dome(m,cx,cz,y+43,r);
  m.solid(x+5,z+7,w-10,d-14,y,30);
  shadow(x,z,w,d,y+54+r);
}
function bellTower(m,x,z,w,d,y,shadow){
  m.collar(x,z,w,d,y,4,1.6,'#ab8c73',tex.stone,pale);
  m.box(x+3,z+3,w-6,d-6,y+4,58,'#d29a78',tex.plaster);
  for(let i=1;i<=4;i++)m.box(x+2.2,z+2.2,w-4.4,d-4.4,y+i*12,1.45,pale,tex.stone);
  m.box(x+1,z+1,w-2,d-2,y+62,4,brick,tex.stone,chalk);
  m.box(x+3,z+3,w-6,d-6,y+66,17,pale,tex.stone);
  for(const [dir,a,b,len] of [['south',x+3,z+d-3,w-6],['east',x+w-3,z+d-3,d-6]]){
    const at=(u,v,n)=>facadePoint(a,b,dir,u,v,n);
    for(let i=0;i<2;i++)arcade(m,at,len*(.27+i*.47)-2.8,y+69,5.6,11.5,chalk,'#373e44');
  }
  m.collar(x+1,z+1,w-2,d-2,y+83,18,Math.min(w,d)*.41,'#698d80',tex.bronze,pale);
  m.ring(x+w*.5,z+d*.5,y+101,1.65,.35,5,'#b49956',tex.bronze);
  m.solid(x+3,z+3,w-6,d-6,y,84);shadow(x,z,w,d,y+104);
}

function dock(m,x,z,w,d,y, withBoat=false){
  m.box(x,z,w,d,y,1.9,oak,tex.wood,'#bfa383',tex.wood);
  for(let i=0;i<5;i++)m.box(x+(w-2)*i/4,z+d-3.5,2,2,y+1.9,4,iron,tex.wood);
  for(let i=0;i<3;i++){
    const u=x+w*(.33+i*.16),v=z+d*.40;
    crates(m,u,v,w*.1,d*.22,y+1.9,3.7+i%2*2,'#b69669');
  }
  if(withBoat){
    const r=Math.min(w*.074,d*.16),u=x+w*.19,v=z+d*.57;
    m.ring(u,v,y+1.75,r*.73,r,3.3,'#716e61',tex.wood,'#bcaa8f',tex.wood,8,2.1);
    m.box(u-r*.57,v-r*1.3,r*1.14,r*2.6,y+5.05,.52,'#575d56',tex.wood);
  }
}

function boat(m,x,z,y,r){
  m.ring(x,z,y,r*.55,r,2.75,'#665949',tex.wood,'#bd9a73',tex.wood,10,2.9);
  m.ring(x,z,y+2.75,r*.71,r*.71,.26,'#a88a69',tex.wood,'#605c49',tex.wood,10,2.4);
  for(let i=0;i<3;i++)m.box(x-r*.53,z-r*.68+i*r*.68,r*1.06,r*.27,y+3.01,.74,'#ba9b70',tex.wood);
  m.box(x-r*.13,z-r*2.55,r*.26,r*.55,y+3.47,2.1,oak,tex.wood);
}
function boathouse(m,x,z,w,d,y,shadow){
  m.box(x,z,w,d,y,1.9,'#87796b',tex.stone);
  // Broad vaulted timber doors and shallow pilotis, explicitly inside the
  // existing don’t-walk block beside B Back. Not a roof over a fake room.
  m.box(x+5,z+4,w-10,d-8,y+1.9,23,'#c8baa5',tex.plaster);
  m.box(x+4.3,z+4.1,w-8.6,d-8.5,y+22,2.9,'#8e8275',tex.stone);
  roof(m,x+4,z+3.5,w-8,d-7,y+24.8,13,'#9b786a','x',.07);
  const at=(u,v,n)=>facadePoint(x+5,z+d-4,'south',u,v,n);
  for(let i=0;i<3;i++){
    const u=w*(.09+.275*i), v=y+2.2;
    arcade(m,at,u,v,w*.21,18.2,pale,'#5f5349');
    panel(m,at,u+w*.095,u+w*.109,v+.5,12,'#9c832e',tex.bronze,1);
  }
  panel(m,at,w*.31,w*.61,y+20.5,5.8,'#f0e0cb',tex.darsena,1.15);
  m.box(x+w*.50,z+d-3.3,w*.12,2.45,y+1.9,2.1,'#976b55',tex.wood);
  m.solid(x+5,z+4,w-10,d-8,y,24);
  shadow(x,z,w,d,Math.max(7,y+34));
}
function lots(m,poly,r,shadow) {
  const {x,z,w,d}=r,index=Number(poly.id.slice('ascent-void-'.length));
  const get=(u,v,a,b)=>[x+u*w,z+v*d,a*w,b*d];
  const stone=(u,v,a,b,y=0,h=1,col='#b8a88b')=>m.box(...get(u,v,a,b),y,h,col,tex.stone);
  const house=(u,v,a,b,y=0,opts)=>palazzo(m,...get(u,v,a,b),y,opts,shadow);
  const park=(u,v,a,b,y=0,style)=>garden(m,...get(u,v,a,b),y,style);
  const tree=(u,v,y,r1,style)=>shrub(m,x+u*w,z+v*d,y,r1,style,index);
  const port=(u,v,a,b,y,boat)=>dock(m,...get(u,v,a,b),y,boat);
  const porch=(u,v,a,b,y,skin)=>canopy(m,...get(u,v,a,b),y,skin);
  const lamp=(u,v,y,h)=>lamppost(m,x+u*w,z+v*d,y,h);
  const flower=(u,v,a,b,y)=>flowerBox(m,...get(u,v,a,b),y,index);

  // No tall perimeter extrusion. Keep the real courtyards and approaches in
  // front of the landmarks. Every lot uses its own measured set of details.
  switch(index){
    case 0: // Low dry canal and quay, not water over a play lane.
      stone(.018,.055,.51,.59,-18,2.65,'#8a8e81');
      m.box(...get(.021,.176,.466,.42),-15.25,1.35,'#5a746e',tex.stone,'#618f8b',tex.bronze);
      port(.015,.074,.33,.110,-9,false);port(.19,.20,.095,.24,-10,false);
      boat(m,x+w*.132,z+d*.325,-13.7,5.3);boat(m,x+w*.313,z+d*.438,-13.8,4.4);
      const ripples=rand(1821);
      for(let i=0;i<33;i++){
        const x0=x+w*(.03+.43*ripples()),z0=z+d*(.199+.379*ripples());
        m.box(x0,z0,3.4+9*ripples(),.48,-13.89,.04,i%2?'#87aaa1':'#91b3a5',tex.bronze);
      }
      house(.308,.09,.198,.21,-8,{h:23,sign:tex.darsena,axis:'x',roof:'#976b58',front:'east'});
      park(.435,.36,.16,.28,-9,1);
      tree(.476,.266,-6,9,'cypress');tree(.498,.28,-6,7,'olive');
      stone(.61,.10,.148,.24,-12,2.2,'#8b8d83');
      break;
    case 1:
      stone(.02,.05,.62,.77,-8,10,'#baa58a');
      house(.012,.145,.111,.34,5,{h:24,tone:'#cdac94',front:'south',roof:'#934f41',sign:tex.vino,balcony:true});
      porch(.022,.492,.081,.08,6);lamp(.131,.50,5,18);
      house(.153,.20,.108,.36,1,{h:25,tone:'#dab893',terrace:true});
      house(.265,.105,.121,.396,1,{h:45,tone:'#e3b790',front:'south',roofH:13,balcony:true});
      park(.295,.542,.13,.205,1,1);
      house(.441,.260,.125,.42,1,{h:27,tone:'#ead2b8',axis:'x',roof:'#976f65',balcony:true});
      house(.587,.215,.115,.448,-6,{h:32,tone:'#d5bd91',axis:'z',roof:'#945b49'});
      house(.717,.376,.10,.317,-10,{h:21,tone:'#d4c3a2',roof:'#67887f',shed:true});
      tree(.579,.61,0,12,'olive');
      break;
    case 2:
      house(.41,.052,.542,.145,0,{h:20,roof:'#a17365',balcony:true});
      park(.455,.235,.47,.165,-2,1);tree(.51,.419,-2,11,'olive');
      stone(.62,.44,.295,.28,-9,4.5,'#a5a891');
      tree(.71,.654,-3,10,'olive');tree(.867,.69,-8,15,'cypress');
      break;
    case 3:
      stone(.11,.22,.852,.718,-7,14,'#bfaa91');
      stone(.20,.28,.754,.638,7,7,pale);
      chapel(m,...get(.23,.33,.55,.50),14,shadow);
      park(.23,.846,.53,.10,9,1);
      rail(m,...get(.195,.295,.70,.012),16,'stone');
      lamp(.865,.61,12,19);
      // A Heaven lies beyond this edge, on the original (raised) walkway.
      for(let i=0;i<3;i++)stone(.877+i*.033,.42,.030,.51,8,4+i*2,pale);
      break;
    case 4:
      stone(.040,.18,.658,.67,-9,3.5,'#b7a188');
      house(.11,.239,.65,.187,-4,{h:20,tone:'#ccb59a',axis:'z',roof:'#988375',shed:true});
      house(.074,.451,.48,.285,0,{h:34,tone:'#dcb796',axis:'x',hip:.12});
      park(.42,.759,.46,.20,-9);
      break;
    case 5:
      house(.05,.16,.141,.487,-3,{h:30,tone:'#dfc4a4',axis:'z',hip:0});
      house(.215,.227,.125,.526,-6,{h:25,tone:'#d4bea9',roof:'#a78a73'});
      stone(.368,.237,.19,.51,-8,10,'#c2ad92');
      porch(.399,.320,.121,.235,-1);
      tree(.57,.47,-6,10,'cypress');tree(.63,.38,-7,11,'olive');
      house(.665,.14,.184,.54,-9,{h:24,tone:'#cfae97',roof:'#9d675b'});
      break;
    case 6:
      stone(.025,.038,.936,.915,-8,9,'#ae987e');
      park(.075,.59,.36,.35,0,1);tree(.34,.20,0,19,'olive');
      house(.115,.325,.255,.231,1,{h:17,tone:'#d8c2a7',axis:'z',chimney:false});
      bellTower(m,...get(.60,.40,.235,.235),2,shadow);
      flower(.58,.705,.29,.043,1);lamp(.432,.35,1,15);
      rail(m,...get(.285,.825,.58,.018),1,'iron');
      break;
    case 7:
      house(.19,.08,.65,.25,-5,{h:17,front:'east',roof:'#825748'});
      park(.20,.40,.61,.392,-8,1);
      lamp(.78,.47,-4,14); lamp(.78,.63,-5,17);
      break;
    case 8:
      house(.235,.063,.628,.349,-1,{h:33,tone:'#d4b28f',axis:'z',roof:'#a46a53',balcony:true});
      house(.28,.461,.655,.23,1,{h:30,tone:'#eccead',axis:'x',roof:'#c5846c'});
      flower(.41,.744,.42,.045,1);tree(.83,.852,-2,9,'olive');
      break;
    case 9:
      stone(.025,.115,.92,.78,-9,18,pale);
      house(.09,.16,.42,.598,9,{h:27,tone:'#d7b99a',roof:'#b67155',balcony:true});
      stone(.508,.603,.445,.331,10,7,chalk);
      rail(m,...get(.52,.881,.404,.025),18);
      tree(.83,.333,10,9,'cypress');flower(.57,.716,.37,.082,17);
      break;
    case 10:
      stone(.029,.031,.936,.932,-8,11,'#b29f87');
      house(.055,.10,.61,.58,3,{h:27,tone:'#ceb89b',sign:tex.mercato,axis:'x',hip:.12});
      park(.68,.092,.26,.565,3,1);
      porch(.165,.689,.496,.258,2);lamp(.862,.806,3);
      break;
    case 11:
      stone(.065,.063,.868,.861,-18,7,'#928677');
      port(.090,.052,.828,.222,-10,false);
      boathouse(m,...get(.112,.302,.776,.576),-10,shadow);
      flower(.33,.258,.26,.048,-8);
      break;
    case 12:
      stone(.035,.068,.92,.841,-2,2.5,'#b7a58a');
      house(.216,.097,.53,.562,.5,{h:27,tone:'#e4c19d',roof:'#a35f4b',sign:tex.forno,
        balcony:true,axis:'x',roofH:6,chimney:false});
      porch(.31,.66,.367,.274,1.4);tree(.111,.413,0,10,'cypress');lamp(.76,.71,0,17);
      break;
    case 13:
      house(.13,.08,.736,.615,-3,{h:22,tone:'#debe9c',roof:'#ac7965'});
      flower(.22,.756,.49,.100,-2);tree(.82,.804,-2,7,'olive');
      break;
    case 14:
      stone(.024,.095,.732,.793,-8,7,'#b5a58f');
      house(.081,.201,.684,.55,-1,{h:18,tone:'#ded0b9',front:'east',roofH:7,chimney:false});
      tree(.812,.492,-5,9,'cypress');
      break;
    case 15:
      stone(.032,.063,.92,.87,-3,2.9,'#b69675');
      house(.10,.092,.66,.57,0,{h:24,tone:'#d1b69c',roof:'#976151',sign:tex.mercato,front:'west',terrace:true});
      porch(.093,.674,.68,.266,0);flower(.828,.10,.091,.28,0);lamp(.89,.75,0,14);
      break;
    case 16:
      stone(.046,.05,.91,.90,-1,2,'#b0a089');
      house(.083,.085,.817,.65,1,{h:27,sign:tex.forno,front:'east',axis:'z',hip:0,chimney:false});
      const a=(u,v,n)=>facadePoint(x+w-.82,z+d*.884,'east',u,v,n*.29);
      const gateWidth=Math.min(19,d*.27);
      arcade(m,a,.9,1,gateWidth,18,pale,'#355a54');
      panel(m,a,1.15,gateWidth+.65,1.35,12.4,'#788476',tex.metal,.71);
      panel(m,a,.5,4.4,3,8,'#b79b54',tex.bronze,.75);
      lamp(.314,.825,1,13);flower(.484,.79,.29,.115,1);
      break;
    case 17:
      house(.087,.169,.82,.62,-2,{h:28,front:'east',roof:'#98745f',axis:'z',roofH:9});
      lamp(.72,.867,0,13);
      break;
    case 18:
      stone(.134,.047,.81,.906,-9,8,'#a29882');
      tree(.60,.25,-1,9,'cypress');tree(.54,.67,-1,11,'cypress');
      break;
    case 19:
      house(.106,.17,.80,.644,-3,{h:17,front:'east',tone:'#cab8a2',roof:'#938877',shed:true});
      lamp(.57,.879,-1,14);
      break;
    case 20:
      park(.055,.064,.885,.872,-1,1);
      tree(.522,.333,.4,17,'olive');rail(m,...get(.244,.754,.63,.034),.5,'iron');
      flower(.325,.81,.48,.112,1);
      break;
    case 21:
      house(.13,.105,.74,.638,-8,{h:20,tone:'#c3ae93',roof:'#8c6a56',axis:'z'});
      flower(.265,.751,.42,.11,-8);
      break;
    default: stone(.04,.04,.92,.92,-8,9,brick);
  }
}

export function ascentBlock(map,poly,material,shadow=()=>{}){
  const m=craft(map.coordinateSpace,material);
  const a=poly.points[0],b=poly.points[2];
  const r={x:a.x,z:a.y,w:b.x-a.x,d:b.y-a.y};
  const {x,z,w,d}=r;
  if(poly.kind==='wall'){
    lots(m,poly,r,shadow);
    return m.finish('ascent:'+ascentDistricts[Number(poly.id.slice(12))]);
  }
  const label=ascentProps[poly.id];
  const y=ascentHeight(x+w*.5,z+d*.5), h=poly.kind==='box'?8.3:16.2;
  if(label==='generator'){
    const a='#7d8f6f', color='#5b6658';
    m.box(x,z,w,d,y,2.1,'#544b43',tex.stone);
    m.collar(x+.55,z+.55,w-1.1,d-1.1,y+2.1,12,1.4,color,tex.metal,a,tex.metal);
    m.box(x+w*.27,z+d*.17,w*.46,d*.63,y+14.1,2.6,'#363e39',tex.metal,'#abbca7',tex.metal);
    for(let i=0;i<7;i++)m.box(x+w*(.10+i*.109),z+d*.55,1.4,d*.30,y+14.25,1.25,'#394a45',tex.bronze);
    m.box(x+w*.76,z+d*.19,2.8,3.2,y+14.25,2,'#d5b563',tex.bronze);
    m.box(x+w*.13,z+d*.16,w*.21,1.6,y+14.17,.52,'#e8d399',tex.metal);
  }else if(label==='gate-switch'){
    m.box(x,z,w,d,y,3.1,'#4e5652',tex.stone);
    m.collar(x+.45,z+.45,w-.9,d-.9,y+3.1,5.1,.6,'#65736e',tex.metal,'#73908b',tex.metal);
    m.box(x+w*.26,z+d*.24,w*.52,d*.49,y+8.2,1.55,'#273938',tex.bronze);
    m.box(x+w*.40,z+d*.39,w*.2,d*.19,y+9.75,.72,'#d5b359',tex.bronze);
  }else if(label==='dice'||label==='double-box'){
    const high=label==='double-box';
    const first=high?'#588068':'#7b9271',next=high?'#638f75':'#81956d';
    crates(m,x,z,w,d,y,high ? 10.5 : 4.8,first,true);
    crates(m,x+w*.13,z+d*.13,w*.74,d*.58,y+(high?11.5:5.8),high?6.3:3.05,next,true);
  }else {
    const metal=label==='mid-cargo'||label==='green-crate';
    crates(m,x,z,w,d,y,h,metal?'#7c8b69':'#ab8861',metal);
  }
  if(poly.blocksSight)m.solid(x,z,w,d,y,h);
  shadow(x,z,w,d,h+.75);
  return m.finish('ascent:'+label);
}

// Stone fractures and a few outlying fragments beneath the immutable floor.
// No geometry from this group exists at walking height.
export function ascentIsland(space,material) {
  const m=craft(space,material);
  const outline=ascentIslandOutline;
  const rnd=rand(3858);
  const build=(outline,cx,cz,levels,cap=true)=>{
    const rings=levels.map(([shrink,y],j)=>outline.map(([x,z],i)=>[
      cx+(x-cx)*shrink+(j>0?(rnd()-.5)*14:0),
      y+(j>0?(rnd()-.5)*(j+1)*12:0),
      cz+(z-cz)*shrink+(j>0?(rnd()-.5)*14:0),
    ]));
    // Triangulate the concave top; a fan would fill the gaps around the island.
    const top=rings[0], top2=top.map(([x,,z])=>new T.Vector2(x,z));
    for(const [i,j,k] of cap?T.ShapeUtils.triangulateShape(top2,[]):[]){
      const a=top[i],b=top[j],c=top[k];
      const normal=(b[2]-a[2])*(c[0]-a[0])-(b[0]-a[0])*(c[2]-a[2]);
      m.face(a,normal>0?b:c,normal>0?c:b,null,'#a0977c',tex.stone);
    }
    for(let n=0;n<rings.length-1;n++){
      const a=rings[n],b=rings[n+1];
      for(let i=0;i<a.length;i++){
        const j=(i+1)%a.length;
        const tones=['#ad9b86','#8e8991','#766d74','#928478','#aaa59e','#626779'];
        const tint=tones[(i*11+n*7+(i>>1))%tones.length];
        m.face(b[i],b[j],a[j],null,tint,tex.cliff,.72);
        m.face(b[i],a[j],a[i],null,tint,tex.cliff,.84);
      }
    }
  };
  build(outline,490,500,[[1,-18],[.998,-30],[.991,-65],[.970,-102],[.925,-145],[.851,-181],[.719,-218]],false);
  for(const [x,z,w,h] of [[66,813,26,40],[735,909,42,35],[88,69,16,29],[964,796,27,41],[440,969,19,27]]){
    const points=Array.from({length:6},(_,i)=>{
      const a=i*tau/6,r=w*(.73+rnd()*.33);
      return [x+Math.sin(a)*r,z+Math.cos(a)*r];
    });
    build(points,x,z,[[1,-56-rnd()*37],[.7,-120],[0,-120-h]]);
  }
  const g=m.finish('ascent:floating-cliff');
  g.children[0].castShadow=false;
  return g;
}
