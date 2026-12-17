import { rand } from './ascentTexture.mjs';

const tau=Math.PI*2;
const saturate=t=>Math.max(0,Math.min(1,t));
export const relief=(x,z,cx,cz,rx,rz,height)=>{
  const t=saturate(1-((x-cx)/rx)**2-((z-cz)/rz)**2);
  return height*t*t*(3-2*t);
};
export const lotIndex=poly=>Number(poly.id.slice(poly.id.lastIndexOf('-')+1));
export function kit({x,z,w,d,y},m) {
  const rect=(u,v,a,b)=>[x+w*u,z+d*v,w*a,d*b];
  const b=(u,v,a,d,up,h,c,skin,top,topSkin)=>m.box(...rect(u,v,a,d),y+up,h,c,skin,top,topSkin);
  const r=(u,v,up,a,q,h,c,skin,cap,n=9,squash=1)=>m.round(x+w*u,z+d*v,y+up,a,q,h,c,skin,cap,skin,n,squash);
  const shade=(u,v,a,b,up,sh)=>sh(...rect(u,v,a,b),Math.max(0,up));
  return {rect,b,r,shade};
}
export function deck(c,s,{light,dark,grout,weather,rows=21,cols=28,seed=8917,amount=.15,metal=false}) {
  const rnd=rand(seed),g=c.createLinearGradient(0,0,s*.84,s);
  g.addColorStop(0,light);g.addColorStop(.52,light);g.addColorStop(1,dark);
  c.fillStyle=g;c.fillRect(0,0,s,s);
  for(let j=0;j*rows<s;j++)for(let i=-1;i*cols<s;i++){
    const u=(i+(metal?0:j%2*.5))*cols,v=j*rows,shade=rnd();
    c.fillStyle=shade>.57?'#fff6de':'#2b222c';
    c.globalAlpha=.02+shade*amount;
    c.fillRect(u+.5,v+.5,cols-1,rows-1);
    c.strokeStyle=grout;c.lineWidth=metal?.85:1.08;c.globalAlpha=.16;c.strokeRect(u,v,cols,rows);
    if(metal){
      c.fillStyle='#34414b82';c.fillRect(u+2,v+2,1.55,1.4);
      c.fillStyle='#f7ffff72';c.fillRect(u+3.3,v+3,1,.71);
    }
  }
  c.globalAlpha=1;
  for(let i=0;i<85;i++){
    const x=rnd()*s,z=rnd()*s,r=8+rnd()*32,lens=c.createRadialGradient(x,z,0,x,z,r);
    lens.addColorStop(0,weather);lens.addColorStop(1,'#ffffff00');c.fillStyle=lens;
    c.fillRect(x-r,z-r,r*2,r*2);
  }
  for(let i=0;i<4300;i++){
    c.fillStyle=i%4?'#503e3d21':'#ffffee6b';
    c.fillRect(rnd()*s,rnd()*s,.4+rnd()*2.25,.5+rnd()*1.5);
  }
}
export function wash(c,x,z,w,d,a,b) {
  const r=Math.max(w,d),g=c.createRadialGradient(x,z,0,x,z,r);
  g.addColorStop(0,a);g.addColorStop(1,b);c.fillStyle=g;c.fillRect(x-w,z-d,2*w,2*d);
}
export function lines(c,points,tint,width=1){
  c.beginPath();c.moveTo(...points[0]);for(const p of points.slice(1))c.lineTo(...p);
  c.strokeStyle=tint;c.lineWidth=width;c.stroke();
}
export function tread(c,x,z,w,d,n=5) {
  for(let i=0;i<n;i++){
    c.fillStyle='#53444562';c.fillRect(x,z+d*i/n,w,1.9);
    c.fillStyle='#fff5deb3';c.fillRect(x,z+d*i/n+1.9,w,.84);
  }
}
export function label(c,x,z,t,color='#4f594b',scale=15) {
  c.save();c.translate(x,z);c.font='bold '+scale+'px Arial';c.textAlign='center';c.textBaseline='middle';
  c.lineWidth=2.4;c.lineJoin='round';c.strokeStyle='#eddbb78e';c.fillStyle=color;
  c.strokeText(t,0,0);c.fillText(t,0,0);c.restore();
}
export function edgeTape(c,x,z,w,d,fill='#bb8845') {
  c.save();c.beginPath();c.rect(x,z,w,d);c.clip();
  c.fillStyle='#3a3d40a8';c.fillRect(x,z,w,d);c.fillStyle=fill;
  for(let q=x-d;q<x+w;q+=11){c.beginPath();c.moveTo(q,z);c.lineTo(q+5.5,z);c.lineTo(q+d+5.5,z+d);c.lineTo(q+d,z+d);c.closePath();c.fill()}
  c.restore();
}
export function frieze(m,x,z,w,d,y,h,color,skin='stone') {
  const t=Math.min(2.1,w*.105,d*.11);
  m.box(x,z,w,d,y,h,color,skin);
  m.box(x+t,z+t,w-t*2,d-t*2,y+h,.8,'#745e53',skin);
  for(let i=0;i<4;i++)m.box(x+w*(.12+.23*i),z+t,Math.min(2.4,w*.09),d-t*2,y+h+.8,.89,'#ccad83',skin);
}
export function rock(m,x,z,y,r,h,seed,c,top,aspect=1){
  const rnd=rand(seed),n=7;
  const band=(height,scale)=>Array.from({length:n},(_,i)=>{
    const a=tau*i/n,k=r*scale*(.79+rnd()*.21);
    return [x+k*Math.sin(a),y+height*(.91+rnd()*.09),z+k*Math.cos(a)*aspect];
  });
  const a=band(0,1),b=band(h*.49,.94),d=band(h,.66);
  m.shell(a,b,c,'cliff',null);
  m.shell(b,d,c,'cliff',top,'stone');
}
export function pillar(m,x,z,y,r,h,skin='stone',color='#d6b492') {
  m.round(x,z,y,r*1.12,r,2.7,color,skin);
  m.round(x,z,y+2.7,r*.81,r*.65,h-5.1,color,skin);
  m.round(x,z,y+h-2.4,r*.75,r*1.09,2.4,color,skin);
}
export function ribbedBox(m,x,z,w,d,y,h,color){
  const e=Math.max(.9,Math.min(2.4,w*.16,d*.14));
  m.crate(x,z,w,d,y,h,color,'metal');
  m.box(x+e,z+e,w-2*e,d-2*e,y+h+.23,.6,color,'metal');
  const n=Math.min(16,Math.max(3,Math.floor(Math.max(w,d)/5)));
  const along=w>d;
  for(let i=1;i<n;i++){
    const q=i/n;
    if(along)m.box(x+w*q-.6,z+e,1.2,d-2*e,y+h+.85,.7,'#b2bfaf','metal');
    else m.box(x+e,z+d*q-.55,w-2*e,1.1,y+h+.85,.7,'#a9b7ac','metal');
  }
  for(const [a,b] of [[.05,.06],[.82,.07],[.05,.82],[.82,.82]]){
    m.box(x+w*a,z+d*b,w*.13,d*.12,y+h+.36,1.1,'#586973','metal');
  }
}
export function roofPanel(m,x,z,w,d,y,h,color,axis='x'){
  const a=[x,y,z], b=[x,y,z+d], c=[x+w,y,z+d], t=[x+w,y,z];
  if(axis==='z'){
    const p=[x+w*.5,y+h,z],q=[x+w*.5,y+h,z+d];
    m.face(a,b,q,p,color,'metal');m.face(b,c,q,null,color,'plaster');
    m.face(c,t,p,q,color,'metal');m.face(t,a,p,null,color,'plaster');
  }else{
    const p=[x,y+h,z+d*.5],q=[x+w,y+h,z+d*.5];
    m.face(a,b,p,null,color,'plaster');m.face(b,c,q,p,color,'metal');
    m.face(c,t,q,null,color,'plaster');m.face(t,a,p,q,color,'metal');
  }
}
