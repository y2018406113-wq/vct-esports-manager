// Group B map dressing, original 2D coordinates in the 1000-unit map space.
// All raised primitives are fitted to collision lots. Ground ink is masked
// downstream by the original floor bits; it does not introduce new walls.
const tau=Math.PI*2;
export const hash=(a,b=0,seed=1)=>(((Math.imul(a+311+seed,1640531535)^Math.imul(b+577,1274126177))>>>0)%4093)/4093;
export const ramp=(v,a,b,fade)=>Math.max(0,Math.min(1,(v-a)/fade,(b-v)/fade));
export const rise=(x,z,q)=>q[4]*ramp(x,q[0],q[2],q[5])*ramp(z,q[1],q[3],q[6]??q[5]);

export function rectLot(poly,x,z,w,d) {
  return poly.points.length===4 && poly.points.every(p=>
    (Math.abs(p.x-x)<.05||Math.abs(p.x-x-w)<.05) &&
    (Math.abs(p.y-z)<.05||Math.abs(p.y-z-d)<.05));
}
export const sub=(r,a,b,c,d)=>({
  x:r.x+r.w*a,z:r.z+r.d*b,w:r.w*c,d:r.d*d,y:r.y,
});
export const inner=(r,n)=>({x:r.x+n,z:r.z+n,w:r.w-2*n,d:r.d-2*n,y:r.y});
export const near=(r,x,z)=>Math.hypot(r.x+r.w/2-x,r.z+r.d/2-z);

export function plinth(m,r,base=-18,height=5,color='#665d58',cap=color,skin='stone') {
  m.box(r.x+.75,r.z+.75,r.w-1.5,r.d-1.5,base,r.y+height-base,color,skin,cap,skin);
}

export function blocks(ctx,s,o) {
  const {base,mortar,faces,w,d,seed=1}=o;
  ctx.fillStyle=base;ctx.fillRect(0,0,s,s);
  ctx.fillStyle=mortar;ctx.fillRect(0,0,s,s);
  for(let rz=0,z=0;z<s;rz++,z+=d){
    const stagger=rz%2 ? -w*.50 : 0;
    for(let cx=0,x=stagger;x<s;cx++,x+=w) {
      ctx.fillStyle=faces[Math.floor(hash(cx,rz,seed)*faces.length)];
      ctx.fillRect(x+.55,z+.50,w-1.2,d-1.16);
      ctx.fillStyle='#fff5d42c';ctx.fillRect(x+1.2,z+.73,w-2.9,.67);
      ctx.fillStyle='#241d2620';ctx.fillRect(x+1.0,z+d-1.24,w-2.5,.50);
    }
  }
}

export function sandPits(ctx,s,seed,count=1750,light='#fff1d024',dark='#33242229') {
  for(let i=0;i<count;i++){
    const x=hash(i,812,seed)*s,z=hash(i,506,seed)*s,k=hash(i,65,seed);
    ctx.fillStyle=i%3 ? dark : light;
    ctx.fillRect(x,z,.38+k*1.58,.27+k*.84);
  }
}

export function stain(ctx,x,z,r,col) {
  const g=ctx.createRadialGradient(x,z,r*.25,x,z,r);
  g.addColorStop(0,col);g.addColorStop(1,col.slice(0,7)+'00');
  ctx.fillStyle=g;ctx.fillRect(x-r,z-r,r*2,r*2);
}

export function routeInk(ctx,points,width,color) {
  ctx.strokeStyle=color;ctx.lineWidth=width;
  ctx.lineJoin='round';ctx.lineCap='round';ctx.beginPath();
  ctx.moveTo(...points[0]);for(let i=1;i<points.length;i++)ctx.lineTo(...points[i]);
  ctx.stroke();
}

export function rosette(ctx,x,z,r,color,petals=8) {
  ctx.strokeStyle=color;ctx.lineWidth=.95;
  ctx.beginPath();ctx.arc(x,z,r,0,tau);ctx.stroke();
  ctx.beginPath();ctx.arc(x,z,r*.82,0,tau);ctx.stroke();
  for(let i=0;i<petals;i++){
    const a=i*tau/petals,s=Math.sin(a),c=Math.cos(a),b=tau/petals*.48;
    ctx.beginPath();
    ctx.moveTo(x+r*.13*s,z+r*.13*c);
    ctx.quadraticCurveTo(x+Math.sin(a-b)*r*.65,z+Math.cos(a-b)*r*.65,x+s*r*.74,z+c*r*.74);
    ctx.quadraticCurveTo(x+Math.sin(a+b)*r*.65,z+Math.cos(a+b)*r*.65,x+r*.13*s,z+r*.13*c);
    ctx.stroke();
  }
}

export function stripedAwning(m,x,z,w,d,y,n=7,tones=['#dbcbab','#5f8171']) {
  // Metal/clay-painted shingles are replaced by cloth only on independent
  // awnings outside the walk grid. x/z includes the full sloping overhang.
  for(let i=0;i<n;i++){
    const a=x+w*i/n,b=x+w*(i+1)/n;
    m.face([a,y+4,z],[a,y,z+d],[b,y,z+d],[b,y+4,z],tones[i%tones.length],'cloth');
  }
  m.box(x,z+d-1.1,w,1.1,y-1.1,1.1,tones[0],'wood');
  const k=Math.min(1,w*.11,d*.2);
  m.box(x+k,z+d-k*1.5,k,k,y-8,7,'#514c45','metal');
  m.box(x+w-2*k,z+d-k*1.5,k,k,y-8,7,'#514c45','metal');
}

// Glass / wooden insets offset outwards by 0.08 units *inside the lot margin*.
export function windows(m,r,rows,cols,wallHeight,trim,panels,seed=1) {
  const {x,z,w,d,y}=r, g=rows>0?wallHeight/(rows+1):wallHeight;
  const dx=w/(cols+1), n=Math.min(6,Math.max(1,Math.round(d/14))), dz=d/(n+1);
  const aw=Math.min(9,dx*.53), yw=Math.min(6,g*.48), dw=Math.min(8,dz*.61);
  if (aw<.9||yw<.8||dw<.5)return;
  for(let i=0;i<rows;i++){
    const b=y+(i+.9)*g, h=b+yw, side=z+d+.08;
    for(let j=1;j<=cols;j++){
      const cx=x+j*dx,key=panels[Math.floor(hash(i,j,seed)*panels.length)];
      m.face([cx-aw*.57,b-.57,side],[cx+aw*.57,b-.57,side],[cx+aw*.57,h+.47,side],[cx-aw*.57,h+.47,side],trim,'wood');
      m.face([cx-aw*.5,b,side+.11],[cx+aw*.5,b,side+.11],[cx+aw*.5,h,side+.11],[cx-aw*.5,h,side+.11],key,'metal');
    }
    for(let j=1;j<=n;j++){
      const cz=z+j*dz, sideX=x+w+.08,key=panels[Math.floor(hash(j,i,seed+6)*panels.length)];
      m.face([sideX,b-.5,cz+dw*.57],[sideX,b-.5,cz-dw*.57],[sideX,h+.48,cz-dw*.57],[sideX,h+.48,cz+dw*.57],trim,'wood');
      m.face([sideX+.11,b,cz+dw*.5],[sideX+.11,b,cz-dw*.5],[sideX+.11,h,cz-dw*.5],[sideX+.11,h,cz+dw*.5],key,'metal');
    }
  }
}

export function tiledHouse(m,r,c,h,seed=1,opt={}){
  const {x,z,w,d,y}=r;
  m.box(x,z,w,d,y,3.3,c.trim??'#64615e','stone');
  m.box(x+.52,z+.52,w-1.04,d-1.04,y+3.3,h,c.wall,'plaster');
  const f=inner(r,.52);
  windows(m,{...f,y:y+2},opt.rows??1,Math.min(6,Math.max(2,Math.floor(w/12))),h,c.trim??'#4e4444',c.windows??['#344c49','#5e695b','#364144'],seed);
  if(opt.band) m.box(x+.08,z+.08,w-.16,d-.16,y+h-2.4,3.0,opt.band,'wood');
  m.box(x,z,w,d,y+3.3+h,1.6,c.trim??'#826a61','wood');
  const pitch=opt.pitch??Math.min(22,d*.28,h*.53);
  m.roof(x+.05,z+.05,w-.1,d-.1,y+h+4.9,pitch,c.roof,opt.axis??(w>=d?'x':'z'),opt.hip??.22);
  if(opt.chimney){
    const h0=.7*pitch,t=Math.min(5.2,w*.13,d*.13);
    m.box(x+w*.31,z+d*.38,t,t,y+h+4.2+h0,5.5,c.trim??'#76534c','stone');
  }
  m.solid(x,z,w,d,y,h+4.9+pitch*.65);
}

export function mass(m,r,w,d,height){
  const x=r.x+(r.w-w)/2,z=r.z+(r.d-d)/2;
  m.solid(x,z,w,d,r.y+3,height);
}
