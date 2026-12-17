/**
 * Original miniatures for Corrode, Summit, Fracture and Pearl. The map's own
 * authoring stays authoritative: art receives a read-only collision lot, ground
 * is clipped to existing walkable cells, and surrounding scenery is below play.
 * Motifs reference Riot's maps page / 11.00 / 13.00, not map assets or textures.
 */
const PI = Math.PI, TAU = PI * 2;
const colors = Object.freeze({
  salt:'#dddac0', limestone:'#c5b393', mortar:'#9c846b', slate:'#5e6471', oxide:'#9e5838',
  jade:'#729384', inkJade:'#58767a', bone:'#ded6bc', vermilion:'#a64c3f', bronze:'#ca9b67',
  shale:'#9b7460', sand:'#d2a67e', concrete:'#abb4a0', algae:'#5c7b58', lab:'#465c57',
  cream:'#e6dac7', azure:'#4086a6', navy:'#365b7f', aqua:'#69bfc6', glass:'#467e8b',
});
const {salt,limestone,mortar,slate,oxide,jade,inkJade,bone,vermilion,bronze,shale,sand,concrete,algae,lab,cream,azure,navy,aqua,glass}=colors;
const smooth = t => {
  const a=Math.max(0,Math.min(1,t));
  return a*a*(3-2*a);
};
function shift(x,z,atX,atZ,riseX,riseZ,rise) {
  return rise*smooth(1-((x-atX)/riseX)**2-((z-atZ)/riseZ)**2);
}
const corrodeHeight=(x,z)=>3+shift(x,z,385,163,180,150,16)+shift(x,z,347,755,145,175,12)+shift(x,z,350,502,120,144,8);
const summitHeight=(x,z)=>2+shift(x,z,550,65,480,330,27)+shift(x,z,886,362,192,195,15)+shift(x,z,98,232,190,180,17)+shift(x,z,485,515,135,133,8);
const fractureHeight=(x,z)=>2+shift(x,z,850,455,240,260,15)+shift(x,z,270,140,260,155,11)+shift(x,z,440,455,210,115,8);
const pearlHeight=(x,z)=>2+shift(x,z,847,298,210,150,15)+shift(x,z,195,340,210,187,14)+shift(x,z,525,337,201,230,10);

const tiles={
  corrode:['#d4c5a8','#936f59',25,16,39013],
  summit:['#d5d3c2','#677969',28,18,52289],
  fracture:['#d5ba96','#786a50',36,29,16661],
  pearl:['#dad7c9','#678099',16,11,99593],
};
function random(seed) {
  let n=seed>>>0;
  return ()=>{
    n=(Math.imul(n,1664525)+1013904223)>>>0;
    return n/4294967296;
  };
}
function line(ctx,points,stroke,width) {
  ctx.beginPath();
  ctx.moveTo(points[0][0],points[0][1]);
  for(const [x,z] of points.slice(1))ctx.lineTo(x,z);
  ctx.lineWidth=width;
  ctx.strokeStyle=stroke;
  ctx.stroke();
}
function oval(ctx,x,z,a,b,fill,stroke,width=1) {
  ctx.beginPath();
  ctx.ellipse(x,z,a,b,0,0,TAU);
  if(fill){ctx.fillStyle=fill;ctx.fill()}
  if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=width;ctx.stroke()}
}
function floorTiles(ctx,s,name) {
  const [floor,seam,w,d,seed]=tiles[name], rand=random(seed);
  ctx.fillStyle=floor;ctx.fillRect(0,0,s,s);
  if(name==='fracture') {
    const g=ctx.createLinearGradient(160,0,805,0);
    g.addColorStop(0,'#99a772');g.addColorStop(.39,'#c3c7a0');
    g.addColorStop(.535,'#ddd3af');g.addColorStop(.69,'#d9b58d');g.addColorStop(1,'#c58f73');
    ctx.fillStyle=g;ctx.fillRect(0,0,s,s);
  }
  const c=name==='pearl'?4:3;
  for(let z=0,j=0;z<s;z+=d,j++)for(let x=-w;x<s;x+=w){
    const u=x+(j%c)*w/c, f=rand();
    ctx.fillStyle=f>.5?'#fffaf2':'#534039';
    ctx.globalAlpha=.023+rand()*.096;
    ctx.fillRect(u+.5,z+.5,w-1,d-1);
    ctx.strokeStyle=seam;ctx.globalAlpha=.14;
    ctx.lineWidth=.85;ctx.strokeRect(u,z,w,d);
    if(f<.1){
      ctx.globalAlpha=.23;
      line(ctx,[[u+6,z+d*.35],[u+w*.43,z+d*.44],[u+w*.69,z+d*.65]],seam,.83);
    }
  }
  ctx.globalAlpha=1;
  for(let i=0;i<2170;i++){
    const x=rand()*s,z=rand()*s,k=rand();
    ctx.fillStyle=k>.47?'#fff5db61':'#57463e35';
    ctx.fillRect(x,z,.6+rand()*2.5,.6+rand()*1.7);
  }
}
// Fit the whole phrase on the original surface, not only its anchor. A small
// move along the same passage is preferable to a half-clipped inscription.
function inscriptions(ctx,map,examples,color) {
  const nodes=new Map(map.navNodes.map(n=>[n.id,n.position]));
  const grid=map.walkableGrid;
  if(!grid)return;
  const {resolution:n}=grid, step=map.coordinateSpace/n, bits=atob(grid.floorBitsBase64);
  const floor=(x,z)=>{
    const i=Math.floor(x/step),j=Math.floor(z/step),k=j*n+i;
    return i>=0&&i<n&&j>=0&&j<n&&((bits.charCodeAt(k>>3)>>(k&7))&1)!==0;
  };
  const offsets=[[0,0],[0,9],[0,-9],[9,0],[-9,0],[9,9],[-9,9],[9,-9],[-9,-9],
    [0,15],[15,0],[-15,0],[0,-15]];
  const letters=map.coordinateSpace<800?15:18;
  ctx.save();
  ctx.textAlign='center';ctx.textBaseline='middle';ctx.lineJoin='round';ctx.lineWidth=2.7;
  ctx.strokeStyle='#f1e9d9d9';ctx.fillStyle=color;
  for(const [id,t,dx,dz,angle=0] of examples){
    const p=nodes.get(id);
    if(!p)continue;
    const x=p.x+dx,z=p.y+dz;
    const ca=Math.cos(angle),sa=Math.sin(angle);
    for(const size of [letters,letters-2,letters-3]){
      ctx.font='700 '+size+'px "Microsoft YaHei", sans-serif';
      const half=ctx.measureText(t).width/2+2.5,border=size*.46+2.2;
      const full=(tx,tz)=>{
        const intervals=Math.max(4,Math.ceil(half*2/(step*.8)));
        for(let i=0;i<=intervals;i++)for(const v of [-border,0,border]){
          const u=half*(2*i/intervals-1);
          if(!floor(tx+ca*u-sa*v,tz+sa*u+ca*v))return false;
        }
        return true;
      };
      const offset=offsets.find(([u,v])=>full(x+u,z+v));
      if(!offset)continue;
      ctx.save();ctx.translate(x+offset[0],z+offset[1]);ctx.rotate(angle);
      ctx.strokeText(t,0,0);ctx.fillText(t,0,0);ctx.restore();
      break;
    }
  }
  ctx.restore();
}
function floorCorrode(c,s,p,map) {
  floorTiles(c,s,'corrode');
  const r=random(265401);
  for(let i=0;i<410;i++){
    const x=r()*s,z=r()*s,u=r(),w=2+u*11;
    if(x>680||z<260||z>670) {
      c.fillStyle=u>.65?'#f8f7dd86':'#e3dabc47';
      c.beginPath();c.moveTo(x-w,z);c.lineTo(x-w*.42,z-w*.65);c.lineTo(x+w*.83,z-w*.22);
      c.lineTo(x+w,z+w*.5);c.closePath();c.fill();
    }
  }
  // Cast-iron loading track represented by flush floor marks, not rails/LOS.
  for(const z of [687,721])line(c,[[489,z],[566,z],[631,z+22],[712,z+24]],'#62585288',2.5);
  for(let x=491;x<621;x+=13)line(c,[[x,681+(x>566?(x-566)*.34:0)],[x,727+(x>566?(x-566)*.34:0)]],'#77634e70',4);
  for(let z=142;z<185;z+=8)line(c,[[422,z],[449,z]],'#725d4d89',1.4);
  inscriptions(c,map,[['a-crane','起重区',-3,1],['mid-window','中窗',-1,-12],['b-main','盐矿道',-12,-10],['b-tower','塔台',-3,3]],'#453d34');
}
function floorSummit(c,s,p,map) {
  floorTiles(c,s,'summit');
  for(const [x,z,r] of [[501,582,25],[925,291,21],[99,326,21]]){
    oval(c,x,z,r,r,'#b0b5a135','#6b846bc5',2);
    oval(c,x,z,r-5,r-5,null,'#6b846b92',1);
    for(let i=0;i<8;i++){
      const a=i*TAU/8;
      line(c,[[x+5*Math.cos(a),z+5*Math.sin(a)],[x+(r-3)*Math.cos(a),z+(r-3)*Math.sin(a)]],'#71846d8b',1.25);
    }
    oval(c,x,z,4,4,'#c39d5e','#695d4e');
  }
  // Charcoal edges at shallow changes of visual elevation.
  for(const [x,z,w,count] of [[480,355,29,6],[682,299,32,5],[114,364,24,5]])
    for(let i=0;i<count;i++)line(c,[[x-w,z+i*4],[x+w,z+i*4]],'#535f5580',1.7);
  inscriptions(c,map,[['b-gym','练功房',2,0],['mid-bottom','中庭',5,14],['a-garden','静修花园',5,2],['a-art','艺术廊',5,14]],'#3f5a54');
}
function floorFracture(c,s,p,map) {
  floorTiles(c,s,'fracture');
  for(const [x,z,w,d] of [[344,454,38,19],[629,456,44,20],[853,420,42,33],[247,560,34,47]]){
    c.save();c.beginPath();c.rect(x,z,w,d);c.clip();
    c.fillStyle='#42554a42';c.fillRect(x,z,w,d);
    for(let i=-d;i<w+d;i+=9)line(c,[[x+i,z],[x+i-d,z+d]],'#dec681b0',2.4);
    c.restore();
  }
  for(const [x,z] of [[510,459],[696,445],[742,509]]){
    const w=24,d=10;
    c.fillStyle='#5c68606b';c.fillRect(x,z,w,d);
    for(let i=2;i<w-1;i+=4)line(c,[[x+i,z+1],[x+i,z+d-1]],'#354a4587',1.8);
  }
  inscriptions(c,map,[['b-main','苔生廊道',-19,5],['mid-west','西翼',-6,10],['mid-east','东翼',-12,7],['a-main','A 大道',8,11,PI/2]],'#3f463c');
}
function floorPearl(c,s,p,map) {
  floorTiles(c,s,'pearl');
  // Calçada ribbons, separately restrained aqua caustics across exposed alleys.
  c.save();
  for(let z=74;z<s;z+=47)for(let k=-1;k<2;k++){
    c.beginPath();
    for(let x=0;x<=s;x+=5){
      const wave=z+k*2.6+5.25*Math.sin((x+z*.39)*.070);
      if(x)c.lineTo(x,wave);else c.moveTo(x,wave);
    }
    c.strokeStyle=k?'#6f898b44':'#536f8670';c.lineWidth=k?1.1:1.3;c.stroke();
  }
  for(let i=0;i<23;i++){
    const x=(i*198.7+34)%s,z=(i*93.4+14)%s,rr=27+17*(i%4);
    const g=c.createRadialGradient(x,z,2,x,z,rr);
    g.addColorStop(0,'#d0ffff82');g.addColorStop(1,'#bbf8ff00');
    c.fillStyle=g;c.fillRect(x-rr,z-rr,rr*2,rr*2);
  }
  c.restore();
  for(const [x,z,r] of [[500,507,18],[824,377,18],[116,493,16]]){
    oval(c,x,z,r,r,'#6ca2ae38','#4a71968a',1.3);
    oval(c,x,z,r-4,r-4,null,'#41698e8e',1.2);
    for(let i=0;i<8;i++){
      const a=i*TAU/8;
      line(c,[[x+r*.25*Math.cos(a),z+r*.25*Math.sin(a)],[x+r*.86*Math.cos(a),z+r*.86*Math.sin(a)]],'#5b839577',1.1);
    }
  }
  inscriptions(c,map,[['b-main','深海长街',-5,0,PI/2],['mid-courtyard','中庭广场',0,6],['a-lobby','东侧街口',19,-4]],'#245276');
}

// Batches can fill the authored rectangle but not extend beyond it. Eaves,
// lamps and rails are explicitly inset so their detail never spills onto a path.
const inset=(q,l,t,r,b)=>({x:q.x+l,z:q.z+t,w:q.w-l-r,d:q.d-t-b});
function sliver(m,q,y,h,side,skin='stone',top=side,topSkin=skin){
  m.box(q.x,q.z,q.w,q.d,y,h,side,skin,top,topSkin);
}
const spec = (q,pct) => ({
  x:q.x+q.w*pct[0],z:q.z+q.d*pct[1],w:q.w*pct[2],d:q.d*pct[3],
});
const safe = (q,min=5) => q.w>=min && q.d>=min;
function perimeter(q,height,n) {
  // The walk mask and visible retaining edges remain untouched; do not let
  // the largest non-playable perimeter rectangles form a new square board.
  const s=q.map.coordinateSpace;
  const l=q.x<=8&&q.w>58?Math.min(65,q.w*(.18+.032*((n+1)%4))):0;
  const t=q.z<=8&&q.d>54?Math.min(61,q.d*(.21+.032*((n+2)%4))):0;
  const r=q.x+q.w>=s-8&&q.w>57?Math.min(63,q.w*(.18+.034*(n%4))):0;
  const b=q.z+q.d>=s-8&&q.d>45?Math.min(59,q.d*(.20+.041*((n+3)%4))):0;
  const p=inset(q,l,t,r,b);
  return {...q,...p,y:height(p.x+p.w*.5,p.z+p.d*.5)};
}
function terrace(m,q,height,y,wall,cap,skin='stone') {
  const {x,z,w,d}=q;
  const low=Math.min(height(x,z),height(x+w,z),height(x,z+d),height(x+w,z+d),y)-4;
  const chamfer=Math.min(w,d)*.081;
  if(w>=108&&d>=72) {
    const edge=(v,c)=>[[x,v,z+c],[x,v,z+d-c],[x+c,v,z+d],[x+w-c,v,z+d],
      [x+w,v,z+d-c],[x+w,v,z+c],[x+w-c,v,z],[x+c,v,z]];
    m.shell(edge(low,chamfer*1.13),edge(y,chamfer),wall,skin,cap,skin);
  } else m.box(x,z,w,d,low,y-low,wall,skin,cap,skin);
}
function band(m,q,y,h,color,skin='metal'){
  if(safe(q,1))sliver(m,q,y,h,color,skin);
}
function fenestrate(m,q,y,h,dark='#4a5050',trim='#bea992',rows=1) {
  const countX=Math.min(9,Math.max(1,Math.floor((q.w-3)/15)));
  const countZ=Math.min(9,Math.max(1,Math.floor((q.d-3)/15)));
  const k=(step)=>Math.min(7,step*.55);
  for(let row=0;row<rows;row++){
    const v=y+(h/rows)*row, high=Math.min(7.8,h/rows*.68);
    for(let i=0;i<countX;i++){
      const size=q.w/countX,w=k(size),x=q.x+(i+.5)*size-w/2;
      m.box(x-1.1,q.z-.77,w+2.2,.76,v-.8,high+1.75,trim,'stone');
      m.box(x,q.z-.85,w,.2,v,high,dark,'metal');
      m.box(x,q.z+q.d,w,.83,v,high,dark,'metal');
      m.box(x+w*.46,q.z+q.d+.54,.67,.48,v,high,trim,'metal');
    }
    for(let i=0;i<countZ;i++){
      const size=q.d/countZ,d=k(size),z=q.z+(i+.5)*size-d*.5;
      m.box(q.x-.88,z,.98,d,v,high,dark,'metal');
      m.box(q.x+q.w,z,.88,d,v,high,dark,'metal');
    }
  }
}
function battlements(m,q,y,height,tone,coping) {
  const w=q.w,d=q.d;
  if(w<30||d<18)return;
  const nx=Math.floor(w/13),nz=Math.floor(d/14);
  for(let i=0;i<nx;i++)for(const z of [q.z,q.z+d-3])
    m.box(q.x+2+i*w/nx,z,Math.max(2,w/nx*.56),3,y,height,tone,'stone',coping);
  for(let i=1;i<nz-1;i++)for(const x of [q.x,q.x+w-3])
    m.box(x,q.z+2+i*d/nz,3,d/nz*.55,y,height,tone,'stone',coping);
}
function slateGable(m,q,y,h) {
  const {x,z,w,d}=q, zMid=z+d*.5;
  const [a,b,c,e]=[[x,y,z],[x,y,z+d],[x+w,y,z+d],[x+w,y,z]];
  const p=[x+w*.105,y+h,zMid], r=[x+w*.895,y+h,zMid];
  m.face(a,b,p,null,'#8990a0','stone');
  m.face(b,c,r,p,'#7d879c','stone');
  m.face(c,e,r,null,'#697481','stone');
  m.face(e,a,p,r,'#657386','stone');
  const nx=Math.min(17,Math.ceil(w/4.7));
  for(let i=0;i<nx;i++){
    const u=(i+.5)/nx, k=Math.min(.5,u,1-u);
    const at=x+w*u, out=z+(d*.5)*(1-Math.min(1,k/.105));
    const H=h*Math.min(1,k/.105), tone=i%3?'#828c9b':'#9ba1a8';
    beam(m,[at,y+.37,out],[at,y+H+.37,zMid],.42,tone,'stone');
    beam(m,[at,y+H+.37,zMid],[at,y+.37,z+d-(out-z)],.42,tone,'stone');
  }
  m.box(p[0],zMid-.64,r[0]-p[0],1.28,p[1]+.1,1.28,'#93a2aa','metal');
}
function keep(m,q,y,h,roof=true) {
  if(!safe(q,10))return;
  const footprint=inset(q,2,2,2,2);
  sliver(m,footprint,y,h,limestone,'stone','#caba99');
  if(q.w>=37&&q.d>=28&&h>=20)m.solid(footprint.x,footprint.z,footprint.w,footprint.d,y,h);
  fenestrate(m,footprint,y+h*.35,h*.46,'#4e565d','#dad0b1',h>=28?2:1);
  band(m,q,y+h-1.6,2.8,'#a8967f','stone');
  if(roof)slateGable(m,inset(footprint,1,1,1,1),y+h+1,Math.min(h*.48,footprint.d*.26));
  else battlements(m,q,y+h+1,7.5,'#a6987e',salt);
}
function turret(m,x,z,y,r,h,tone=mortar) {
  m.round(x,z,y,r,r,h,tone,'stone',limestone,'stone',12);
  m.round(x,z,y+h-2,r*1.08,r*1.08,2.4,limestone,'stone',salt,'stone',12);
  m.round(x,z,y+h+.4,r*.93,r*.12,h*.63,slate,'metal','#8f9096','metal',12);
  m.round(x,z,y+h*1.61,1.05,.45,4.7,bronze,'bronze',salt,'metal',8);
}
function beam(m,a,b,width,tone,skin='metal') {
  // Flat web with a second flange gives thin trusses good depth from both sides.
  const dx=b[0]-a[0],dz=b[2]-a[2],run=Math.hypot(dx,dz);
  if(run>1e-6){
    const nx=-dz/run*width/2,nz=dx/run*width/2;
    m.face([a[0]-nx,a[1],a[2]-nz],[b[0]-nx,b[1],b[2]-nz],[b[0]+nx,b[1],b[2]+nz],[a[0]+nx,a[1],a[2]+nz],tone,skin,.89);
  }
  m.face([a[0],a[1]-width/2,a[2]],[b[0],b[1]-width/2,b[2]],[b[0],b[1]+width/2,b[2]],[a[0],a[1]+width/2,a[2]],tone,skin,.9);
}


function oldQuarters(rects,m,ctx,token) {
  const {x,z,w,d,y,shadow}=ctx;
  for(let i=0;i<rects.length;i++){
    const q=spec(ctx,rects[i]), h=16+(i+token)%4*3.8;
    if(!safe(q,17))continue;
    keep(m,q,y,h,true);
    shadow(q.x,q.z,q.w,q.d,y+h+3);
    if(q.w>46 && q.d>32){
      const chimney=spec(q,[.72,.31,.085,.12]);
      sliver(m,chimney,y+h+5,5.7,mortar,'stone',salt);
    }
  }
  // Marker stones and small ore plates in the spaces between buildings.
  if(w>24&&d>23)for(let i=0;i<Math.min(6,Math.floor(w/28));i++)
    m.box(x+5+i*(w-10)/6,z+3,3.5,3.5,y,2,i%2?'#d0bf98':'#9a8f76','stone');
}
function saltPans(m,q,y) {
  sliver(m,q,y-1.5,1.25,'#a9a48d','stone','#cac4a5','stone');
  const cols=3, rows=q.d>80?2:1;
  for(let i=0;i<cols;i++)for(let j=0;j<rows;j++){
    const pan=spec(q,[.035+i*.325,.15+j*.375,.283,.29]);
    const bed=i%3===1?'#77a299':i%3===2?'#faf1da':'#becebf';
    sliver(m,pan,y-.6,1.15,'#877c69','stone',bed,'stone');
    for(let k=0;k<5;k++){
      const u=spec(pan,[.08+k*.171,.08+(i+k)%3*.26,.07,.07]);
      sliver(m,u,y+.5,.2,k%2?'#fffce8':'#dbe7ce','stone');
    }
  }
}
function saltStack(m,x,z,y,r) {
  m.round(x,z,y,r*1.02,r*.91,1.3,'#989c87','stone','#bbb9a0','stone',7,.84);
  for(let i=0;i<6;i++){
    const a=i*TAU/6+.13,h=2+r*(.5+i%4*.19),k=r*(.13+i%3*.046),d=r*.49;
    m.round(x+d*Math.cos(a),z+d*Math.sin(a),y+1.2,k,k*.06,h,
      i%2?'#a5c8bf':'#dbe0c9','stone','#f6f6e6','stone',5,.77);
  }
}
function saltCrane(m,q,y) {
  const {x,z,w,d}=q, px=x+w*.24,pz=z+d*.51, b=[px,y+37,pz], e=[x+w*.91,y+41,pz];
  const rail='#b8814f', hot='#e6ba7e', iron='#60534b';
  sliver(m,spec(q,[.13,.3,.23,.42]),y,4,iron,'metal','#b58d6a');
  for(const [u,v] of [[-3,-3],[3,-3],[-3,3],[3,3]])
    m.box(px+u-.62,pz+v-.62,1.24,1.24,y+4,33,rail,'metal',hot);
  for(let i=0;i<5;i++){
    const l=y+5+i*6;
    for(const dz of [-3,3]) {
      beam(m,[px-3,l,pz+dz],[px+3,l+6,pz+dz],1.04,iron);
      beam(m,[px-3,l+6,pz+dz],[px+3,l+6,pz+dz],.9,hot);
    }
  }
  beam(m,b,e,4.1,rail);
  beam(m,[px,y+43,pz],e,1.4,hot);
  m.box(px-.58,pz-.58,1.16,1.16,y+35,8.1,hot,'metal');
  for(let i=0;i<5;i++){
    const t=i/5,u=(i+1)/5;
    beam(m,[px+(e[0]-px)*t,y+38+4*t,pz],[px+(e[0]-px)*u,y+43-2*u,pz],.9,iron);
  }
  const hx=x+w*.8;
  m.box(hx,pz,.64,.64,y+14,27,iron,'metal');
  m.box(hx-2.9,pz-2,5.8,4.2,y+12,2.35,'#ae815a','metal');
}
function smelter(m,ctx) {
  const {y,shadow}=ctx, q=spec(ctx,[.07,.16,.50,.61]);
  const cap=inset(q,2,2,2,2), top=y+17;
  sliver(m,q,y,17,'#a37058','stone','#685d58');
  m.roof(cap.x,cap.z,cap.w,cap.d,top,Math.min(11,cap.d/4),'#5b6667','x',.06);
  fenestrate(m,inset(q,1,1,1,1),y+5,8,'#47494b','#b58a74');
  const stackX=ctx.x+ctx.w*.58, stackZ=ctx.z+ctx.d*.35;
  m.round(stackX,stackZ,y,8.5,6.8,37,oxide,'stone','#514449','stone',10);
  m.round(stackX,stackZ,y+36,7.5,7.5,3.5,'#744b41','stone','#514449','metal',10);
  for(const row of [.39,.65]){
    const x=ctx.x+ctx.w*.76,z=ctx.z+ctx.d*row,r=Math.min(ctx.w*.093,ctx.d*.1);
    m.round(x,z,y,r,r*.98,15,'#737f7e','metal','#9ca79a','metal',10);
    m.round(x,z,y+3.4,r*1.015,r*1.015,1.6,'#4c5152','metal','#747878','metal',10);
    m.round(x,z,y+14.8,r*.89,r*.83,3.4,'#85958b','metal','#afc1a5','metal',10);
    m.box(x-.93,z-r-2.2,1.86,2.8,y+1,13.8,'#d2ab75','bronze');
  }
  shadow(q.x,q.z,q.w,q.d,top+3);
}
function corrodeLot(m,ctx) {
  const {poly}=ctx;
  if(poly.kind!=='wall'){
    m.crate(ctx.x+.55,ctx.z+.55,ctx.w-1.1,ctx.d-1.1,ctx.y,Math.min(ctx.h,poly.kind==='box'?10:18),oxide,'metal');
    return true;
  }
  const n=Number(poly.id.match(/void-(\d+)$/)?.[1]);
  ctx=perimeter(ctx,corrodeHeight,n||0);
  const {y,w,d,shadow}=ctx;
  if(!safe(ctx,8))return false;
  const ground=inset(ctx,.55,.55,.55,.55);
  terrace(m,ground,corrodeHeight,y+1.4,'#a69375','#c3b493');
  if(n===2){
    const q=spec(ctx,[.12,.23,.52,.49]);
    keep(m,q,y+1,31,false);
    for(const [u,v,r,h] of [[.17,.26,14,34],[.58,.33,13,27],[.23,.68,11,24]])
      turret(m,ctx.x+w*u,ctx.z+d*v,y+1,r,h);
    saltCrane(m,spec(ctx,[.66,.58,.28,.30]),y+1.6);
    shadow(q.x,q.z,q.w,q.d,y+38);
  }else if(n===0){
    saltPans(m,spec(ctx,[.20,.22,.69,.61]),y+1.7);
    oldQuarters([[.06,.12,.12,.52],[.21,.07,.16,.11],[.45,.08,.19,.12]],m,{...ctx,y:y+2},4);
    for(const [u,v,r] of [[.81,.10,8.5],[.48,.85,8],[.70,.863,9.4],[.88,.50,7.3]])
      saltStack(m,ctx.x+w*u,ctx.z+d*v,y+1.9,r);
  }else if(n===1||n===6||n===8){
    if(w>138&&d>72)smelter(m,ctx);else keep(m,inset(ctx,4,7,4,7),y+1,14,true);
    if(n===1){
      saltPans(m,spec(ctx,[.117,.69,.71,.25]),y+2);
      oldQuarters([[.05,.05,.35,.1],[.46,.05,.21,.105],[.72,.07,.22,.12]],m,ctx,1);
    }
  }else if(n===12||n===7||n===19){
    const q=spec(ctx,[.12,.14,.77,.72]),high=n===12?24:17;
    keep(m,q,y+1,high,false);
    if(w>65)turret(m,q.x+q.w*.7,q.z+q.d*.72,y+high,Math.min(11,q.w*.21,q.d*.22),8);
    shadow(q.x,q.z,q.w,q.d,y+high+2);
  }else if(w>180&&d>105){
    oldQuarters([[.08,.09,.34,.34],[.51,.12,.37,.25],[.11,.56,.33,.28],[.53,.52,.37,.36]],m,ctx,n||0);
  }else if(w>150){
    oldQuarters([[.07,.16,.35,.69],[.57,.18,.31,.62]],m,ctx,12);
  }else if(d>145){
    oldQuarters([[.10,.12,.79,.29],[.11,.58,.78,.28]],m,ctx,11);
  }else if(w>29&&d>20){
    const q=inset(ctx,4,4,4,4),h=12+(n%4||0)*3.8;
    keep(m,q,y+1.5,h,n!==23);
    shadow(q.x,q.z,q.w,q.d,y+h+4);
  }else band(m,inset(ctx,2,2,2,2),y+1.2,6,limestone,'stone');
  return true;
}

function sweptRoof(m,q,y,rise,tone,shorter=false){
  const e=shorter?.13:.075;
  // Three sloped fascia bands approximate an upturned glazed tiled eave.
  // Every top coordinate moves inward, never outward over a route.
  const rings=[{rise:0,step:0},{rise:rise*.10,step:e},{rise:rise*.47,step:.22},{rise,step:.36}];
  const points=(r)=>[
    [q.x+q.w*r.step*.46,y+r.rise,q.z+q.d*r.step],
    [q.x+q.w*r.step*.46,y+r.rise,q.z+q.d*(1-r.step)],
    [q.x+q.w*(1-r.step*.46),y+r.rise,q.z+q.d*(1-r.step)],
    [q.x+q.w*(1-r.step*.46),y+r.rise,q.z+q.d*r.step],
  ];
  for(let i=1;i<rings.length;i++)m.shell(points(rings[i-1]),points(rings[i]),tone,'metal',i===3?tone:null,'metal');
  m.box(q.x+q.w*.18,q.z+q.d*.47,q.w*.64,q.d*.06,y+rise+.12,1.05,'#596460','bronze','#a7a386');
  for(const a of [.09,.91]) {
    for(const b of [.1,.9]){
      const w=q.w*.065,d=q.d*.058;
      m.bevel(q.x+q.w*a-w/2,q.z+q.d*b-d/2,w,d,y-.02,1.8,Math.min(w,d)*.24,
        '#697a75','terracotta','#a6b29b','terracotta');
    }
  }
}
function academy(m,q,y,num=1,flag=false,tone=jade) {
  if(!safe(q,18))return;
  const step=Math.min(3,q.w*.08,q.d*.08);
  m.bevel(q.x,q.z,q.w,q.d,y,2.5,step,bone,'stone','#e1d6b8');
  const flank=inset(q,step+1.3,step+1.1,step+1.3,step+1.1);
  const wall=inset(flank,2,2,2,2), high=num>1?18:12.8;
  sliver(m,wall,y+2.5,high,bone,'plaster','#cac7b0');
  if(num>1&&wall.w>=39&&wall.d>=30)m.solid(wall.x,wall.z,wall.w,wall.d,y+2.5,high);
  const pillars=Math.max(2,Math.min(8,Math.round(q.w/15))),pillarY=y+3.8;
  for(let i=0;i<pillars;i++){
    const x=flank.x+2+i*(flank.w-4)/(pillars-1);
    for(const z of [flank.z+2,flank.z+flank.d-2]){
      m.box(x-1.4,z-1.2,2.8,2.4,pillarY-.8,high-1,vermilion,'wood');
      m.box(x-2.12,z-1.87,4.24,3.74,pillarY-1.25,.85,'#a89073','stone');
      if(flag&&i%3===0 && z===flank.z+flank.d-2)
        m.box(x-2,z+1.6,4.0,.48,pillarY+high*.54,4.3,'#be8053','cloth','#f2c68e','cloth');
    }
  }
  fenestrate(m,wall,pillarY+1.45,Math.min(8.5,high*.51),'#596862','#9c755b');
  const roofY=y+high+2.9;
  sweptRoof(m,inset(q,.65,.65,.65,.65),roofY,Math.min(11,q.d*.26),tone);
  if(num>1&&q.w>43&&q.d>34){
    const roof2=spec(q,[.21,.18,.58,.64]);
    sliver(m,inset(roof2,1,2,1,2),roofY+8,5.6,'#cdbd9e','plaster',bone);
    sweptRoof(m,roof2,roofY+13.7,Math.min(9.5,roof2.d*.26),inkJade,true);
  }
}
function ridgeStone(m,x,z,y,r,h,tone,top='#9aa697') {
  const ring=(scale,y0,turn)=>Array.from({length:7},(_,i)=>{
    const a=-(i+turn)*TAU/7, shape=.8+(i*9%5)*.051;
    return [x+Math.cos(a)*r*shape*scale,y0+(i%2)*r*.023,z+Math.sin(a)*r*shape*scale*.74];
  });
  const l=ring(.86,y,.14), mid=ring(1,y+h*.54,.27), high=ring(.68,y+h,.02);
  m.shell(l,mid,tone,'cliff',null);
  m.shell(mid,high,tone,'cliff',top,'stone');
}
function ridgePine(m,x,z,y,r,seed) {
  const turn=(seed%13)*.41, ux=Math.cos(turn), uz=Math.sin(turn);
  m.round(x,z,y,r*.105,r*.08,r*1.22,'#71675b','wood','#7b6c51','wood',7);
  for(let i=0;i<5;i++){
    const angle=turn+i*2.37,dx=Math.cos(angle),dz=Math.sin(angle),step=r*(.42+(i%2)*.11);
    const a=[x+ux*r*.04,y+r*(.64+i*.15),z+uz*r*.04];
    const b=[x+dx*step,a[1]+r*.15,z+dz*step];
    beam(m,a,b,r*.10,'#765f48','wood');
    const crown=r*(.43+(i%3)*.055);
    m.round(b[0],b[2],b[1],crown*.88,crown,r*.17,'#3f6455','cliff','#5e8070','cliff',8,.77);
    m.round(b[0],b[2],b[1]+r*.17,crown,crown*.38,r*.23,'#5e7c61','cliff','#809578','cliff',8,.77);
  }
}
function zenGarden(m,q,y,seed) {
  if(!safe(q,22))return;
  const ds=Math.min(q.w,q.d),stone='#a8b2a0',shelf=ds*.055;
  sliver(m,q,y,2,'#7a8270','stone','#b6b29c');
  sliver(m,inset(q,3,3,3,3),y+2,1.3,'#859380','stone','#8e9e86');
  const pool=spec(q,[.22,.25,.55,.47]);
  m.bevel(pool.x,pool.z,pool.w,pool.d,y+3.3,.56,1,'#798d8d','stone','#719994','stone');
  const count=Math.max(3,Math.min(10,Math.floor(pool.d/4)));
  for(let i=0;i<count;i++){
    const t=spec(pool,[.10+(i*3%8)*.1,.13+(i*7%8)*.099,.15,.025]);
    sliver(m,t,y+3.86,.09,'#a6beb5','stone','#b4cbc2');
  }
  for(const [u,v,i] of [[.17,.15,0],[.77,.14,1],[.81,.77,2],[.2,.81,3]]){
    const x=q.x+u*q.w,z=q.z+v*q.d,r=ds*.093;
    ridgeStone(m,x,z,y+2,r,shelf+1,stone);
    if(i%2)ridgePine(m,x,z,y+shelf+3,r*.83,seed+i);
    else m.tree(x,z,y+shelf+3,r*.89,'olive',seed+i);
  }
}
function summitLot(m,ctx) {
  const {poly}=ctx, n=Number(poly.id.match(/void-(\d+)$/)?.[1]);
  if(poly.kind!=='wall'){
    const q=inset(ctx,.6,.6,.6,.6);
    if(safe(q,4))m.bevel(q.x,q.z,q.w,q.d,ctx.y,Math.min(13,ctx.h), Math.min(q.w,q.d)*.10,inkJade,'stone',jade);
    return true;
  }
  ctx=perimeter(ctx,summitHeight,n||0);
  const {y,w,d,shadow}=ctx;
  if(!safe(ctx,8))return false;
  terrace(m,inset(ctx,.52,.52,.52,.52),summitHeight,y+1.4,'#98998a','#b6b7a3');
  if(n===2||n===3){
    const f=spec(ctx,n===2?[.36,.19,.56,.64]:[.39,.22,.54,.60]);
    academy(m,f,y+2,2,true);shadow(f.x,f.z,f.w,f.d,y+33);
    zenGarden(m,spec(ctx,[.07,.1,.22,.76]),y+1,451+n);
    if(n===2)academy(m,spec(ctx,[.49,.83,.36,.12]),y+1.4,1);
  }else if(n===0||n===1){
    const f=spec(ctx,n===0?[.22,.29,.58,.24]:[.22,.17,.67,.34]);
    academy(m,f,y+2,2,true,inkJade);shadow(f.x,f.z,f.w,f.d,y+33);
    const g=spec(ctx,n===0?[.22,.64,.55,.21]:[.22,.65,.64,.22]);
    zenGarden(m,g,y+2,72+n);
    for(const [u,v,i] of [[.1,.20,0],[.144,.48,1],[.36,.05,2],[.76,.91,3]]){
      const r=Math.min(w,d)*(.048+(i%2)*.016);
      const x=ctx.x+u*w,z=ctx.z+v*d;
      ridgeStone(m,x,z,y+2,r,7+i*4,'#828f80');
      ridgePine(m,x,z,y+9+i*4,r*.82,336+i);
    }
  }else if([7,11,16,13].includes(n)){
    if(n===7||n===16)zenGarden(m,inset(ctx,5,5,5,5),y+1.4,n+79);
    else{
      const q=inset(ctx,7,6,7,6);
      academy(m,q,y+1,2,n===11);shadow(q.x,q.z,q.w,q.d,y+26);
    }
  }else if([8,12,23,5,6,9].includes(n)){
    const q=inset(ctx, w*.09,d*.12,w*.10,d*.17);
    academy(m,q,y+1,n===8?2:1,true);shadow(q.x,q.z,q.w,q.d,y+26);
  }else if(w>35&&d>32){
    const q=inset(ctx,5,5,5,5);
    academy(m,q,y+1,1,n%3===0,n%3?jade:'#566671');
    shadow(q.x,q.z,q.w,q.d,y+19);
  }else {
    band(m,inset(ctx,3,2,3,2),y+1.2,6,bone,'stone');
    if(w>24&&d>19){
      m.rail(ctx.x+4,ctx.z+4,w-8,1.2,y+7,inkJade);
      m.rail(ctx.x+4,ctx.z+d-5,w-8,1.2,y+7,inkJade);
    }
  }
  return true;
}



function labWing(m,q,y,h,west) {
  if(!safe(q,12))return;
  const dark=west?'#495d56':'#68625b', wall=west?concrete:'#c4aca0', glass=west?'#78a397':'#89969a';
  m.bevel(q.x,q.z,q.w,q.d,y,h,Math.min(q.w,q.d)*.06,wall,'metal',dark,'metal');
  if(q.w>=42&&q.d>=38&&h>=16)m.solid(q.x+1,q.z+1,q.w-2,q.d-2,y,h);
  const rim=inset(q,1.8,1.8,1.8,1.8);
  band(m,rim,y+h-1,1.95,'#79817b','metal');
  fenestrate(m,inset(q,1.3,1.3,1.3,1.3),y+1.6,h*.52,glass,'#ddd6bc');
  for(const [a,b] of [[.12,.18],[.55,.18],[.29,.57]]){
    const v=spec(q,[a,b,.29,.25]);
    sliver(m,v,y+h+.95,2.9,dark,'metal',west?'#718f83':'#928d7c','metal');
    for(let k=1;k<5;k++){
      m.box(v.x+2,v.z+k*(v.d/5),Math.max(2,v.w-4),.75,y+h+3.85,.55,'#abb5a5','metal');
    }
  }
  const stroke=west?'#a7c1a0':'#dbb265';
  band(m,spec(q,[.10,.817,.79,.051]),y+h+.95,.25,stroke,'metal');
}
function dish(m,q,y){
  const {x,z,w,d}=q,cx=x+w*.54,cz=z+d*.49,R=Math.min(w,d)*.39, h=Math.min(R*.34,13);
  m.round(cx,cz,y,R*.28,R*.28,4.3,'#596768','metal','#89968d','metal',10);
  const pivot=[cx,y+4.1,cz];
  const at=(t,r,offset=0)=>{
    const fx=Math.cos(t)*r,dz=Math.sin(t)*r;
    return [cx+fx,y+4.2+((fx/R)*.62+(r/R)**2*.84)*h+offset,cz+dz*.88];
  };
  for(let i=0;i<16;i++){
    if(i===2||i===3||i===11)continue; // Missing fractured panels.
    const a=i*TAU/16,b=(i+1)*TAU/16;
    m.face(pivot,at(b,R),at(a,R),null,i%2?'#afb7a9':'#8a9c9f','metal',.92);
    beam(m,at(a,R,-.42),at(b,R,-.42),1.25,'#565c57');
    if(i%3===0)beam(m,at(a,R*.32,.14),at(a,R,.14),.71,'#5a6666');
  }
  beam(m,[cx,y+4.1,cz],[cx+R*.68,y+11+h*.79,cz-R*.25],1.38,'#8d8477','metal');
  m.round(cx+R*.68,cz-R*.25,y+11+h*.79,2.9,1.3,2.8,'#d4c591','metal','#ecba6b','metal',8);
}
function greenhouse(m,q,y,seed) {
  if(!safe(q,32))return;
  const {x,z,w,d}=q;
  sliver(m,q,y,2.65,'#747e6b','metal','#b9bca1');
  m.bevel(x+w*.06,z+d*.1,w*.88,d*.8,y+2.65,10.2,Math.min(w,d)*.124,glass,'metal','#9db8a5','metal');
  const bays=Math.max(2,Math.min(9,Math.ceil(w/15)));
  for(let i=0;i<bays;i++){
    const u=x+w*(.10+i*.8/Math.max(1,bays-1)), dz=d*.13;
    if(i%3===2){
      m.tree(u,z+d*.06,y+2.7,Math.min(w,d)*.044,'olive',seed+i);
      continue;
    }
    beam(m,[u,y+4,z+dz],[u,y+11.3,z+d*.24],1.13,lab);
    beam(m,[u,y+12.84,z+d*.245],[u,y+12.84,z+d*.755],1.2,lab);
    beam(m,[u,y+11.3,z+d*.76],[u,y+4,z+d-dz],1.13,lab);
  }
}
function reactorVault(m,ctx) {
  const {y,shadow}=ctx;
  const rx=ctx.x+ctx.w*.48,rz=ctx.z+ctx.d*.52,r=Math.min(ctx.w,ctx.d)*.205;
  for(const [u,v,i] of [[.09,.155,0],[.61,.19,1],[.14,.71,2],[.63,.72,3]]){
    const q=spec(ctx,[u,v,.23,.17]);
    labWing(m,q,y+1,11+i%2*3,i%2===0);
  }
  m.round(rx,rz,y-.13,r*1.15,r*1.15,2.4,'#57666e','metal','#748487','metal',12);
  m.round(rx,rz,y+2.26,r,r*.97,6.8,'#777987','metal','#b0b1b3','metal',12);
  m.round(rx,rz,y+9.02,r*.81,r*.73,3.4,'#53858c','metal','#69aeb2','metal',12);
  m.round(rx,rz,y+12.40,r*.46,r*.3,3.1,'#6e9ea9','metal','#afd4d9','metal',10);
  for(let i=0;i<12;i++){
    if(i===4||i===5||i===8)continue;
    const a=i*TAU/12,b=(i+1)*TAU/12;
    const pt=(v,h,t)=>[rx+Math.cos(t)*r*v,y+h,rz+Math.sin(t)*r*v];
    m.face(pt(.88,11.7,a),pt(.88,11.7,b),pt(1.19,20.2,b),pt(1.19,20.2,a),i%2?'#8d919e':'#9c9ca7','metal',.84);
    beam(m,pt(1.18,20.2,a),pt(1.18,20.2,b),.93,'#b7c7da');
  }
  shadow(rx-r,rz-r,r*2,r*2,y+17);
}
function shaleScar(m,ctx) {
  const {x,z,w,d,y}=ctx, rand=random(317+Math.round(x+z));
  const tone=x+w*.5<500?'#82916e':shale, light=x+w*.5<500?'#a1a385':'#b99277';
  for(let i=0;i<7;i++){
    const r=Math.min(w,d)*(.05+rand()*.096), a=.16+rand()*.71,b=.14+rand()*.69;
    ridgeStone(m,x+w*a,z+d*b,y-1,r,3+rand()*8,tone,light);
  }
}
function fractureLot(m,ctx){
  const {poly}=ctx,n=Number(poly.id.match(/void-(\d+)$/)?.[1]),west=ctx.x+ctx.w*.5<500;
  if(poly.kind!=='wall'){
    m.crate(ctx.x+.55,ctx.z+.55,ctx.w-1.1,ctx.d-1.1,ctx.y,Math.min(ctx.h,poly.kind==='box'?10:18),
      west?'#687b68':'#b87960','metal');
    return true;
  }
  ctx=perimeter(ctx,fractureHeight,n||0);
  const {y,w,d,shadow}=ctx;
  if(!safe(ctx,7))return false;
  // The two interior fault segments have no cap: skyline/background may show
  // through the original missing floor. No bridge or engine terrain is inserted.
  if([6,17].includes(n)){
    shaleScar(m,{...ctx,y:y-9});
    return true;
  }
  const pad=inset(ctx,.52,.52,.52,.52);
  terrace(m,pad,fractureHeight,y+1.45,west?'#87947f':'#927b6c',west?'#a5aa8e':'#b99d88','cliff');
  if(n===3)reactorVault(m,ctx);
  else if(n===0||n===8){
    const q=spec(ctx,n===0?[.13,.09,.73,.33]:[.17,.24,.69,.65]);
    dish(m,q,y+2);
    if(n===0){
      const h=spec(ctx,[.21,.48,.59,.36]);
      labWing(m,h,y+1.7,17,false);shadow(h.x,h.z,h.w,h.d,y+18);
    }
  }else if(n===1||n===11||n===7){
    const q=spec(ctx,[.11,.18,.8,.63]);
    greenhouse(m,q,y+1.5,n+4);shadow(q.x,q.z,q.w,q.d,y+12);
    if(n===1)for(const [u,v,i] of [[.08,.14,0],[.87,.11,1],[.16,.89,2],[.88,.86,3]])
      m.tree(ctx.x+w*u,ctx.z+d*v,y+1.7,10.6+i,'olive',120+i);
  }else if(n===2||n===5){
    const q=spec(ctx,[.19,.18,.45,.66]);
    shaleScar(m,ctx);
    if(n===5)labWing(m,q,y+1.7,11,false);
  }else if(w>=33&&d>=34){
    const q=inset(ctx,4.1,5.1,4.1,5.1);
    labWing(m,q,y+1.6,Math.min(!west?20:15,Math.min(w,d)*.24),west);
    if(west&&w>49&&d>40){
      m.tree(ctx.x+10.5,ctx.z+d*.84,y+1.65,Math.min(7.5,d*.08),'olive',402+(n||0));
    }
    shadow(q.x,q.z,q.w,q.d,y+13);
  }else band(m,inset(ctx,2,2,2,2),y+1.4,4.7,west?'#5f7162':'#9b7c67','metal');
  return true;
}

function tiledFacade(m,q,y,h,color,roofColor,tileBlue,monument=false) {
  if(!safe(q,16))return;
  const body=inset(q,1.8,2.1,1.8,2.1);
  sliver(m,body,y,h,color,'plaster','#e4d5bc');
  const z=body.z+body.d, floorLo=y+2.2;
  const nx=Math.max(2,Math.min(14,Math.floor(body.w/4.6)));
  for(let i=0;i<nx;i++){
    const x=body.x+i*body.w/nx, w=body.w/nx;
    m.box(x+.17,z+.02,w-.34,1.13,floorLo,3.9,i%2?tileBlue:cream,'stone',tileBlue,'stone');
    if(i%2===0)m.box(x+.46,z+1.02,w-.92,.20,floorLo+1.12,1.55,tileBlue,'stone','#9bbcca','stone');
  }
  fenestrate(m,body,y+5.7,h*.57,'#567a8e',cream,h>23?2:1);
  band(m,q,y+h-1.2,1.8,cream,'stone');
  m.roof(body.x+.23,body.z+.23,body.w-.46,body.d-.46,y+h+.65,Math.min(10,body.d*.22),roofColor,'x',.19);
  if(monument&&q.w>34&&q.d>32){
    const w=Math.min(body.w*.33,19),x=body.x+(body.w-w)*.5,z=body.z+body.d-.3;
    m.arch(x,z,y+2,Math.min(h-4,w*.95),w,.71,'south',cream,'#486884');
  }
}
function museum(m,q,y,option=0) {
  if(!safe(q,28))return;
  const {x,z,w,d}=q,skin=option?'#cadbd5':'#e1ddcc', roof=option?'#608b9c':'#7ba6b7';
  sliver(m,q,y,2.8,'#94aeb0','stone',skin);
  const hall=spec(q,[.10,.10,.80,.66]);
  sliver(m,hall,y+2.8,14.3,skin,'plaster','#dce4dd');
  if(hall.w>=45&&hall.d>=33)m.solid(hall.x,hall.z,hall.w,hall.d,y+2.8,14.3);
  const rim=spec(q,[.056,.068,.885,.745]);
  band(m,rim,y+17.1,2.28,'#f1e7d6','stone');
  const tile=spec(q,[.15,.19,.70,.507]);
  m.bevel(tile.x,tile.z,tile.w,tile.d,y+19.35,6.5,Math.min(tile.d,tile.w)*.14,
    '#73a3b3','metal',roof,'metal');
  const nx=Math.max(3,Math.min(15,Math.floor(q.w/9)));
  for(let i=0;i<nx;i++){
    const p=x+w*(.114+.755*i/(nx-1)), dz=z+d*.72;
    m.box(p-.7,dz-.9,1.4,1.8,y+3.05,12.9,'#eae9d8','stone');
    m.box(p-.65,z+d*.24,1.3,d*.44,y+25.78,.35,'#a7b9ba','metal');
  }
  const drumX=x+w*.32,drumZ=z+d*.93,drum=Math.min(w*.10,d*.058);
  m.round(drumX,drumZ,y+2.7,drum,drum,4.4,'#a5ad9b','stone','#91aead','stone',12);
  m.round(drumX,drumZ,y+7.1,drum*.61,drum*.06,5.4,'#7bafb1','bronze','#bcdbcf','metal',9);
}
function cafe(m,q,y) {
  if(!safe(q,25))return;
  const home=spec(q,[.11,.13,.78,.59]);
  tiledFacade(m,home,y,17,'#d2c0a5','#ba8b73',azure,true);
  const w=home.w*.82,z=home.z+home.d-.04,x=home.x+home.w*.087, d=Math.min(q.d*.17,9);
  const cells=Math.max(4,Math.min(14,Math.ceil(w/4.25)));
  for(let i=0;i<cells;i++){
    const X=x+w*i/cells,r=x+w*(i+1)/cells;
    m.face([X,y+9,z],[X,y+6.8,z+d],[r,y+6.8,z+d],[r,y+9,z],
      i%2?'#d18c76':'#f2dfac','cloth',.94);
    m.box(X,z+d,w/cells,.4,y+6.2,.68,i%2?'#c7806d':'#ebd3a7','cloth');
  }
  for(const n of [.16,.41,.71,.87]){
    const x=home.x+home.w*n,z=home.z+home.d+d*.66;
    m.round(x,z,y,1.94,1.7,1.54,'#666d5d','stone',cream,'stone',8);
    m.round(x,z,y+1.5,2.0,2.0,.67,'#717f72','wood','#b6b491','wood',8);
  }
}
function lisbonRow(m,ctx,slices,seed){
  const {y,shadow}=ctx, walks=['#e6d4bb','#c3cee0','#dfbba6','#d9d0b9'];
  for(let i=0;i<slices.length;i++){
    const q=spec(ctx,slices[i]); if(!safe(q,18))continue;
    const h=14+(i+seed)%5*4.9;
    tiledFacade(m,q,y+1.5,h,walks[(i+seed)%4],i%3===2?'#6689a4':i%3?'#ac796d':'#bd8c77',i%2?azure:navy,i===1);
    shadow(q.x,q.z,q.w,q.d,y+h+1);
  }
}
function pearlLot(m,ctx){
  const {poly}=ctx,n=Number(poly.id.match(/void-(\d+)$/)?.[1]);
  if(poly.kind!=='wall'){
    m.crate(ctx.x+.55,ctx.z+.55,ctx.w-1.1,ctx.d-1.1,ctx.y,Math.min(ctx.h,poly.kind==='box'?10:17),navy,'metal');
    return true;
  }
  ctx=perimeter(ctx,pearlHeight,n||0);
  const {y,w,d,shadow}=ctx;
  if(!safe(ctx,8))return false;
  terrace(m,inset(ctx,.54,.54,.54,.54),pearlHeight,y+1.41,'#8c9c9b','#b3bcac');
  if(n===7||n===17){
    const f=spec(ctx,n===7?[.10,.10,.82,.8]:[.10,.10,.79,.78]);
    museum(m,f,y+1.5,n===17?1:0);shadow(f.x,f.z,f.w,f.d,y+23);
  }else if(n===10||n===14||n===12){
    const f=inset(ctx,Math.min(4,w*.07),9,Math.min(5,w*.08),10);
    cafe(m,f,y+1.7);shadow(f.x,f.z,f.w,f.d,y+18);
  }else if(n===4){
    const a=spec(ctx,[.08,.16,.52,.7]),q=spec(ctx,[.67,.14,.27,.63]);
    museum(m,a,y+1.5,1);cafe(m,q,y+1.5);shadow(a.x,a.z,a.w,a.d,y+22);
  }else if(w>220&&d>112){
    lisbonRow(m,ctx,[[.052,.15,.245,.31],[.35,.13,.228,.330],[.655,.183,.262,.32],
      [.08,.57,.313,.29],[.475,.60,.215,.284],[.73,.62,.19,.275]],n||0);
  }else if(w>151&&d>52) {
    lisbonRow(m,ctx,[[.065,.16,.38,.70],[.54,.18,.35,.68]],12+(n||0));
  }else if(d>188&&w>27) {
    lisbonRow(m,ctx,[[.093,.06,.795,.24],[.11,.39,.78,.23],[.126,.735,.73,.19]],11+(n||0));
  }else if(w>25&&d>26) {
    const q=inset(ctx,3,4,3,4);
    tiledFacade(m,q,y+1.5,Math.min(24,13+(n%4||0)*3),bone,(n%3?'#7293a8':'#b98372'),azure,true);
    shadow(q.x,q.z,q.w,q.d,y+19);
  }else band(m,inset(ctx,2,2,2,2),y+1.4,7,cream,'stone');
  return true;
}

function saltShallows(m,{s}) {
  for(const [u,v,r,h] of [[.15,.088,34,14],[.06,.38,21,16],[.89,.13,38,16],[.80,.89,40,5],[.97,.68,20,10],[.32,.9,29,7]]){
    m.round(s*u,s*v,-32,r,r*.9,h,'#ada58b','cliff','#b6c8b6','stone',9,.54);
    for(let i=0;i<7;i++){
      const a=i*TAU/7+.37;
      const x=s*u+r*.59*Math.cos(a),z=s*v+r*.25*Math.sin(a),k=3+i%3;
      m.round(x,z,-25,k,k*.07,9+(i%4),'#c9dbd3','stone','#eef0da','stone',5,.84);
    }
  }
}
function summitPeaks(m,{s}){
  // Zhangjiajie-inspired spires; every tip lies below the lowest legal path.
  for(const [u,v,r,h,i] of [[.058,.123,41,83,0],[.11,.166,24,61,1],[.16,.82,36,64,2],
    [.28,.91,44,56,3],[.898,.75,53,83,4],[.955,.934,39,89,5],[.743,.053,43,78,6],[.852,.047,26,85,7],
    [.061,.849,29,90,8],[.09,.907,23,69,9]]){
    const x=s*u,z=s*v;
    ridgeStone(m,x,z,-104,r,h,'#788c87','#a4ada0');
    if(i%2===0)ridgeStone(m,x+r*.08,z-r*.03,-104+h-7,r*.39,8,'#849688','#a3b3a1');
  }
}
function faultCliffs(m,{s}){
  for(const [u,v,r,h,wet] of [[.43,.296,23,26,1],[.51,.34,32,37,0],[.61,.265,27,31,0],[.40,.70,37,36,1],
    [.5,.667,28,31,0],[.553,.71,21,26,0],[.68,.76,29,39,0],[.30,.7,31,41,1],[.24,.18,41,59,1]]){
    ridgeStone(m,u*s,v*s,-77,r,h,wet?'#52645b':'#845f54',wet?'#778a70':'#b08c74');
  }
}
function seaRetainers(m,{s}){
  // Suggest the outer geodome on the display plinth, not a glass roof over play.
  const rad=s*.477;
  for(let i=0;i<38;i++){
    const a=i*TAU/38,b=(i+.81)*TAU/38;
    const at=(r,y,t)=>[s*.502+r*Math.sin(t),y,s*.506+r*Math.cos(t)*.96];
    m.face(at(rad+8,-35,a),at(rad+8,-35,b),at(rad-3,-24,b),at(rad-3,-24,a),i%2?'#3a738a':'#497f92','metal',.94);
    m.face(at(rad-3,-24,a),at(rad-3,-24,b),at(rad-13,-20,b),at(rad-13,-20,a),'#7fa6b2','metal');
    beam(m,at(rad+9,-35,a),at(rad-14,-20,a),1.82,'#b1beb5','metal');
  }
  for(const [u,v,r,i] of [[.075,.27,12,0],[.164,.79,16,1],[.71,.874,10,2],[.91,.571,12,3],[.887,.26,11,4]]){
    const x=s*u,z=s*v;
    ridgeStone(m,x,z,-29,r,9+i%3,'#5e8b8b','#8db3aa');
    for(let j=0;j<3;j++){
      const angle=j*TAU/3;
      const a=[x,-21,z],b=[x+r*.44*Math.cos(angle),-16-j%2,z+r*.56*Math.sin(angle)];
      beam(m,a,b,1.3+i*.24,i%2?'#c99187':'#77a6a1','bronze');
    }
  }
}

export const artGroupC = Object.freeze({
  corrode: {
    heightAt:corrodeHeight, ground:floorCorrode, lot:corrodeLot, scenery:saltShallows,
    base:{color:'#9a8977', depth:39, capY:-10,
      outline:[[18,482],[79,405],[136,266],[249,173],[271,76],[496,66],[731,111],[939,272],
        [979,440],[984,535],[920,724],[753,805],[593,887],[389,932],[244,948],[135,833],[53,688]]},
    sun:{color:'#fff1d5',intensity:2.04,sky:'#dde5df',ambient:1.32},
    sitePaint:{A:'#995548', B:'#477966'},
  },
  summit: {
    heightAt:summitHeight, ground:floorSummit, lot:summitLot, scenery:summitPeaks,
    base:{color:'#7c8f89',depth:74,capY:null,
      outline:[[28,201],[211,136],[435,134],[455,28],[558,14],[592,134],[742,206],[949,213],[993,272],
        [976,486],[870,599],[753,749],[629,842],[532,930],[518,988],[437,973],[416,847],[291,770],
        [205,693],[106,558],[40,474]]},
    sun:{color:'#fff1d6',intensity:1.91,sky:'#d0e9e7',ambient:1.44},
    sitePaint:{A:'#a86c51',B:'#427685'},
  },
  fracture: {
    heightAt:fractureHeight, ground:floorFracture, lot:fractureLot, scenery:faultCliffs,
    base:{color:'#536668',depth:87,capY:null,
      outline:[[35,433],[112,330],[277,260],[269,143],[294,85],[483,52],[646,65],[744,78],[830,235],
        [857,377],[924,452],[947,558],[905,744],[800,812],[680,889],[513,922],[365,860],[216,849],
        [154,771],[78,662],[42,554]]},
    sun:{color:'#fff5d7',intensity:2.14,sky:'#cddbc9',ambient:1.26},
    sitePaint:{A:'#9f694b',B:'#4b745f'},
  },
  pearl: {
    heightAt:pearlHeight, ground:floorPearl, lot:pearlLot, scenery:seaRetainers,
    base:{color:'#416f83',depth:41,capY:-12,
      outline:[[33,413],[91,267],[290,204],[416,180],[514,42],[592,31],[678,108],[814,108],[930,220],
        [951,420],[987,499],[987,577],[830,706],[751,785],[639,884],[616,961],[452,969],[403,902],
        [209,867],[95,792],[41,701],[13,564]]},
    sun:{color:'#dcf4f1',intensity:1.82,sky:'#b9e0f2',ambient:1.49},
    sitePaint:{A:'#9a6e82',B:'#376ba0'},
  },
});
