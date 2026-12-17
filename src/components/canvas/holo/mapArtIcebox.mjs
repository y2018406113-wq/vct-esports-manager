import { deck, edgeTape, kit, label, lines, lotIndex, relief, ribbedBox, rock, roofPanel, tread, wash } from './mapArtACommon.mjs';
import { rand } from './ascentTexture.mjs';

const aqua='#79abac',blue='#5a7897',snow='#f3faff',ice='#a9cdde',steel='#8e9ba5',ink='#3d5265',yellow='#f4c355',jade='#45816d';
const orange='#c76e41', red='#bf4f3f', navy='#33475c', powder='#e2edf3', tubeBlue='#418dbc';
const smooth=(n)=>{const t=Math.max(0,Math.min(1,n));return t*t*(3-2*t)};
const plateau=(n,a,b,w)=>smooth((n-a)/w)*smooth((b-n)/w);

// The original 2D routes keep their horizontal positions. The grated Tube
// and the lower path beside it are two real routes, not a fake stacked crossing.
const heightAt=(x,z)=>4+
  28*plateau(x,703,899,67)*plateau(z,151,332,75)+
  22*plateau(x,372,458,29)*plateau(z,338,675,74)+
  relief(x,z,409,310,83,75,12)+relief(x,z,547,334,105,98,13)+
  relief(x,z,819,516,121,136,11)+relief(x,z,284,249,119,103,5)-
  relief(x,z,247,823,154,99,8);

function hangarFloor(c){
  // Open-roof cutaway: deep epoxy and warm inspection lamps in A, left/right
  // picked to match the local A Pipes > Belt > Screens > Rafters path.
  c.save();
  c.beginPath();
  for(const [i,[x,z]] of [[601,263],[958,223],[965,739],[870,760],[803,751],[732,786],[627,704],[617,481],[575,420]].entries())
    i===0?c.moveTo(x,z):c.lineTo(x,z);
  c.closePath();c.clip();
  const g=c.createLinearGradient(651,271,921,718);
  g.addColorStop(0,'#60777c');g.addColorStop(.43,'#5b656a');g.addColorStop(1,'#434f5e');
  c.fillStyle=g;c.fillRect(560,220,440,595);
  const next=rand(227523);
  for(let z=224;z<790;z+=19)for(let x=567;x<975;x+=34){
    c.fillStyle=next()<.42?'#071d2b22':'#c5d3cc18';c.fillRect(x+.5,z+.5,32.5,17.3);
    c.strokeStyle='#273845a2';c.lineWidth=.7;c.strokeRect(x,z,34,19);
    c.fillStyle='#f1e2c871';c.fillRect(x+1.4,z+1.9,1.4,1.16);
  }
  wash(c,762,354,128,118,'#e2c68b6e','#a2b2a800');
  wash(c,826,594,115,126,'#ffd99e59','#a1a9ad00');
  wash(c,898,465,91,91,'#8cb8ce4e','#a0ced500');
  for(let i=0;i<56;i++){
    const x=618+next()*314,z=240+next()*518,d=8+next()*39;
    lines(c,[[x,z],[x+d*.27,z+d*.32],[x+d,z+d*.33]],i%4?'#1d303f31':'#d7dacc33',.73);
  }
  for(const [x,z,w,d] of [[655,300,37,6],[712,382,44,6],[803,461,92,6],[789,618,78,4],[877,463,48,4]]){
    edgeTape(c,x,z,w,d,'#e3a94e');
  }
  // Warm warning trim joins the existing graded belt and rafters.
  lines(c,[[754,709],[810,652],[844,574],[844,507],[880,476]],'#f0b955a1',2.4);
  lines(c,[[745,700],[801,644],[835,573],[834,506],[870,474]],'#ceb98375',1.1);
  c.restore();
}
function tubeDeck(c){
  c.save();c.beginPath();
  for(const [i,[x,z]] of [[387,339],[433,339],[446,404],[444,617],[425,655],[393,655],[383,625],[383,401]].entries())
    i===0?c.moveTo(x,z):c.lineTo(x,z);
  c.closePath();c.clip();
  const g=c.createLinearGradient(383,0,445,0);
  g.addColorStop(0,'#2b5d83');g.addColorStop(.15,'#3b78a3');g.addColorStop(.5,'#7596a7');g.addColorStop(.86,'#48759c');g.addColorStop(1,'#345e7c');
  c.fillStyle=g;c.fillRect(380,335,70,323);
  for(let i=347;i<660;i+=5.3){
    lines(c,[[388,i],[444,i]],'#182b4058',.91);
    lines(c,[[394,i+2.05],[428,i+2.05]],'#c3e5f25c',.59);
  }
  for(const x of [386.8,440.5])lines(c,[[x,346],[x,656]],'#abcad5cd',1.43);
  edgeTape(c,385,599,60,6,'#e3ba62');edgeTape(c,385,392,60,4,'#b0c0a2');
  c.restore();
}

function ground(c,s){
  deck(c,s,{light:'#d2dfe1',dark:'#7a92a7',grout:'#56768a',weather:'#f2faff5c',seed:14418,rows:17,cols:26,metal:true,amount:.098});
  const tundra=rand(471945);
  for(const [x,z,w,d] of [[160,227,95,60],[294,138,84,41],[90,551,49,98],[270,252,76,57],[523,920,110,66]]){
    wash(c,x,z,w,d,'#fbffffda','#e5fbff00');
  }
  for(let i=0;i<430;i++){
    const x=42+tundra()*324,z=92+tundra()*744,a=1+tundra()*6,b=.9+tundra()*2;
    c.fillStyle=i%3?'#ffffff78':'#91abb747';
    c.fillRect(x,z,a,b);
  }
  // The B dock's tire tracks and snow shoveled away from the doorway.
  lines(c,[[95,685],[103,637],[104,567],[96,501],[101,444]],'#47687c81',2.6);
  lines(c,[[114,686],[126,635],[126,571],[119,504],[125,443]],'#698994ad',2.2);
  for(let i=0;i<27;i++){const z=472+i*7.2;lines(c,[[102,z],[114,z+4]],'#5a76946b',.61)}
  hangarFloor(c);
  tubeDeck(c);
  const ramp=c.createLinearGradient(480,526,572,318);
  ramp.addColorStop(0,'#54647700');ramp.addColorStop(.54,'#455961a2');ramp.addColorStop(1,'#59656799');
  c.save();c.beginPath();c.moveTo(489,532);c.lineTo(594,516);c.lineTo(585,351);
  c.lineTo(536,311);c.lineTo(496,360);c.closePath();c.clip();c.fillStyle=ramp;c.fillRect(470,298,130,253);c.restore();
  for(let j=0;j<8;j++){
    lines(c,[[217+2*j,714],[276+j,784],[331+j,839]],'#4e6b7641',j%2?.58:1.1);
    lines(c,[[660+3*j,691],[680+3*j,650],[685+3*j,577]],'#5d68756a',j%2?.63:.98);
  }
  lines(c,[[786,624],[795,562],[844,512],[846,468]],'#f8d87bcc',2.8);
  lines(c,[[800,624],[808,567],[857,518],[859,470]],'#f9e3a297',1.3);
  edgeTape(c,785,443,73,4,'#e4ab43');edgeTape(c,133,348,31,3.8,'#d6a94a');
  tread(c,730,162,45,39);tread(c,777,224,37,31);tread(c,394,462,34,28);
  label(c,775,267,'RAFTERS',ink,15);label(c,819,507,'BELT',ink,14);label(c,716,505,'PIPES',ink,13);
  label(c,414,476,'TUBE',ink,11);
  label(c,186,423,'YELLOW',ink,14);label(c,414,315,'KITCHEN',ink,14);label(c,549,345,'BOILER',ink,13);
  label(c,172,456,'GREEN',ink,13);label(c,348,343,'ORANGE',ink,11);label(c,270,248,'SNOWMAN',ink,12);
}

function tank(m,x,z,y,r,h,tint=steel){
  m.round(x,z,y,r,r,h*.76,tint,'metal','#d7dcdf','metal',12);
  m.round(x,z,y+h*.76,r,r*.71,h*.24,'#b7c9cf','metal',snow,'metal',12);
  m.round(x,z,y+h,r*.40,r*.29,.97,ink,'metal',aqua,'metal',9);
}
function cabin(m,x,z,w,d,y,h,c){
  m.box(x,z,w,d,y,h,c,'metal',steel,'metal');
  m.box(x+w*.06,z+d*.757,w*.88,d*.22,y+h*.54,h*.30,ink,'metal','#a4bbc3','bronze');
  for(const u of [.15,.38,.63,.84])m.box(x+w*u,z+d*.928,w*.08,d*.059,y+h*.55,h*.24,steel,'metal');
  m.box(x+w*.04,z+d*.04,w*.92,d*.92,y+h,1.75,snow,'stone');
}
function beam(m,a,b,r,c) {
  const dx=b[0]-a[0],dz=b[2]-a[2],d=Math.max(.1,Math.hypot(dx,dz));
  const nx=-dz*r/d,nz=dx*r/d;
  const lo=[[a[0]+nx,a[1],a[2]+nz],[b[0]+nx,b[1],b[2]+nz],
    [b[0]-nx,b[1],b[2]-nz],[a[0]-nx,a[1],a[2]-nz]];
  m.shell(lo,lo.map(p=>[p[0],p[1]+r*.8,p[2]]),c,'metal');
}
function crane(m,x,z,w,d,y,h,shade){
  const platforms=[x+w*.13,x+w*.86], end=z+d*.56;
  for(const a of platforms){
    m.box(a-1.32,z+d*.11,2.65,d*.68,y,2.5,ink,'metal');
    m.box(a-1.45,end-1.6,2.9,3.2,y+2.5,h-2.5,yellow,'metal');
  }
  beam(m,[platforms[0],y+h,end],[platforms[1],y+h,end],1.55,shade);
  for(let i=1;i<6;i++){
    const a=x+w*(.13+.124*i);
    beam(m,[a,y+h,end],[a-w*.09,y+h-8,end],.76,shade);
  }
  m.box(x+w*.47,end-1,2,2,y+h-6.5,7.1,ink,'metal');
  m.box(x+w*.41,end-2.8,w*.12,5.6,y+h-7.7,1.2,yellow,'metal');
}
function pipeZ(m,x,z,d,y,rx,ry,color,segments=12){
  // Axis along the original Z corridor. No surface extends past the supplied
  // radius or length, so trims/casings are easy to keep in their original lot.
  const point=(a,u)=>[x+rx*Math.cos(a),y+ry*Math.sin(a),u];
  for(let j=0;j<segments;j++){
    const a=j*Math.PI*2/segments,b=(j+1)*Math.PI*2/segments;
    m.face(point(a,z),point(b,z),point(b,z+d),point(a,z+d),color,'metal',.91);
    m.face([x,y,z],point(b,z),point(a,z),null,'#536572','bronze');
    m.face([x,y,z+d],point(a,z+d),point(b,z+d),null,'#758893','metal');
  }
}
function pipeX(m,x,z,w,y,rz,ry,color,segments=9){
  const point=(a,u)=>[u,y+ry*Math.sin(a),z+rz*Math.cos(a)];
  for(let j=0;j<segments;j++){
    const a=j*Math.PI*2/segments,b=(j+1)*Math.PI*2/segments;
    m.face(point(b,x),point(a,x),point(a,x+w),point(b,x+w),color,'metal',.87);
    m.face([x,y,z],point(a,x),point(b,x),null,'#8d9fa7','metal');
    m.face([x+w,y,z],point(b,x+w),point(a,x+w),null,'#6b7581','bronze');
  }
}
function tubeSide(m,x,z,w,d,y,h){
  const mid=x+w*.5,r=w*.43;
  m.box(x,z,w,d,y-5,5,navy,'metal',blue,'metal');
  // The near deck is a cut-away observer's catwalk. The far blue half-shell
  // and ribs follow the same direction toward Kitchen, not over any pawn.
  pipeZ(m,mid,z+1, d-2, y+h*.44, r,h*.48,tubeBlue);
  for(let j=0;j<5;j++){
    const t=(j+.45)/5;
    pipeZ(m,mid,z+d*t,Math.min(1.7,d*(.985-t)),y+h*.44,r*1.05,h*.54,'#91b9cd');
  }
  m.box(x+w*.12,z+d*.065,w*.76,d*.87,y+h*.81,2.35,'#5c9dc8','metal','#77afdf','metal');
  m.box(x+w*.145,z+d*.212,w*.71,d*.182,y+h*.81+2.3,1.65,navy,'metal',aqua,'bronze');
}
function rollerBelt(m,x,z,w,d,y){
  m.bevel(x,z,w,d,y,2.5,.5,navy,'metal');
  m.box(x+.9,z+.9,w-1.8,d-1.8,y+2.5,2.6,'#504f55','metal');
  const count=Math.max(4,Math.min(13,Math.floor(d/3.2)));
  for(let i=0;i<count;i++){
    const z0=z+(i+.5)*d/count,r=Math.min(1.08,(d/count)*.35);
    pipeX(m,x+w*.12,z0,w*.76,y+5.65,r,.9,i%5===0?yellow:'#a8abac');
  }
  for(const u of [.064,.879])m.box(x+w*u,z+.5,w*.053,d-1,y+5.2,1.28,'#dca459','metal');
}
function snowFigure(m,x,z,y,r){
  // Decoration beside the historical "Snowman" callout, in the excluded lot.
  m.round(x,z,y,r*.91,r,2.1,powder,'stone',snow,'stone',9);
  m.round(x,z,y+2.1,r,r*.75,4.2,snow,'stone',snow,'stone',9);
  m.round(x,z,y+5.95,r*.70,r*.62,3.1,powder,'stone',snow,'stone',9);
  m.round(x,z,y+9.05,r*.60,r*.23,2.5,snow,'stone',snow,'stone',9);
  m.round(x,z,y+8.39,r*.66,r*.64,.60,'#c46354','cloth',snow,'stone',9);
  m.box(x-.5,z+r*.47,1,Math.min(1.9,r*.29),y+9.7,.8,'#d7954b','metal');
  for(const dx of [-r*.24,r*.24])m.box(x+dx,z+r*.50,.92,.65,y+10.3,.9,navy,'stone');
}
function cargoStack(m,x,z,w,d,y){
  ribbedBox(m,x,z,w,d,y,13.2,orange);
  for(const u of [.06,.87])m.box(x+w*u,z+1.1,w*.071,d-2.2,y+13.2,2.3,steel,'metal');
  ribbedBox(m,x+w*.105,z+d*.084,w*.8,d*.82,y+15.5,12.2,'#a9bcc0');
  m.box(x+w*.245,z+d*.858,w*.425,d*.044,y+16.1,8.6,navy,'metal','#9db0b9','bronze');
  for(const u of [.25,.635])m.box(x+w*u,z+d*.828,w*.064,d*.069,y+16.1,8.6,'#d9cc9a','metal');
}
function screens(m,x,z,w,d,y,h){
  m.box(x,z,w,d,y,3.1,navy,'metal');
  m.bevel(x+1,z+.9,w-2,d-1.8,y+3.1,h,1.55,'#72868a','metal','#9aa8a5','metal');
  const n=Math.max(3,Math.min(7,Math.floor(d/11)));
  for(let j=0;j<n;j++){
    const z0=z+d*(.08+j*.84/n), l=d*.71/n;
    m.box(x+.35,z0,1.9,l,y+7,h*.52,'#2d525e','metal',aqua,'bronze');
    m.box(x+2.15,z0+.6,.51,l-1.2,y+h*.58+5.3,1.1,'#9ed8d3','metal');
    m.box(x+w*.17,z0+1,w*.64,l*.65,y+h+3.1,.9,'#848f8a','metal');
  }
}
function hangar(m,x,z,w,d,y,h){
  const front=x+w*.13,back=x+w*.91,n=Math.max(3,Math.min(12,Math.floor(d/22))),nook=4;
  m.box(x,z,w,d,y-8,9,navy,'metal',steel,'stone');
  m.box(back-w*.20,z+1,w*.23,d-2,y+1,h,'#506777','metal');
  m.box(back-w*.23,z+1,w*.26,d-2,y+h-3,3.2,'#aab8bf','metal','#d9dbd5','metal');
  for(let j=0;j<n;j++){
    const z0=z+d*(.06+j*.88/n);
    m.box(front,z0,w*.052,3.1,y+1,h-3.2,'#708a9a','metal');
    m.box(front-.54,z0-.30,w*.092,3.7,y+1,3.9,navy,'metal');
    beam(m,[front,y+h-1,z0+1.6],[back,y+h-1,z0+1.6],1.61,'#8299a5');
    beam(m,[front+w*.15,y+h-1,z0+1.6],[front+w*.05,y+h-nook-2,z0+1.6],.83,steel);
    m.box(back-w*.23,z0+d*.043,w*.055,d*.63/n,y+h*.55,h*.18,'#577b88','metal',aqua,'bronze');
    m.box(x+w*.23,z0+2.45,w*.34,1.4,y+h-4.8,.89,'#e0c396','metal','#ffe2b7','bronze');
    if(j<n-1)beam(m,[back-w*.05,y+h*.53,z0+1.7],[back-w*.05,y+h-1,z0+d*.79/n],1.28,'#7390a0');
  }
  m.box(x+w*.06,z+1,w*.14,d-2,y+h*.65,2.8,'#8ba1a9','metal');
  // Keep a short section of the clad roof at each end to read as a cutaway.
  // Leave the entire playable floor open to the spectator.
  roofPanel(m,x+w*.06,z+d*.026,w*.89,d*.138,y+h+.45,4.6,'#95acb4','z');
  if(d>110)roofPanel(m,x+w*.06,z+d*.864,w*.89,d*.103,y+h+.45,4.6,'#95acb4','z');
  m.solid(back-w*.19,z+2,w*.22,d-4,y+1,h);
}
function gantry(m,x,z,w,d,y,h){
  const x0=x+w*.08,x1=x+w*.89,z0=z+d*.21,z1=z+d*.78;
  for(const [a,z2] of [[x0,z0],[x1,z0],[x0,z1],[x1,z1]]){
    m.box(a-2.4,z2-2.0,4.8,4,y+.5,h-2.1,red,'metal');
    m.box(a-4.2,z2-3.0,8.4,6.1,y,.88,steel,'metal');
    m.box(a-2.15,z2-2.1,4.2,4.2,y+2.4,2,navy,'metal');
  }
  for(const v of [z0,z1]){
    for(const u of [h-6,h])beam(m,[x0,y+u,v],[x1,y+u,v],1.95,red);
    for(let i=0;i<9;i++){
      const a=x0+(x1-x0)*i/9,b=x0+(x1-x0)*(i+1)/9;
      beam(m,[a,y+(i%2?h:h-6),v],[b,y+(i%2?h-6:h),v],.91,'#dc7c66');
    }
  }
  for(const a of [x0,x1])beam(m,[a,y+h,z0],[a,y+h,z1],1.5,'#b45648');
  for(const a of [x+w*.178,x+w*.582])beam(m,[a,y+h-1,z0],[a,y+h-1,z1],1.37,'#8a4f47');
  m.box(x+w*.512,z0+2.1,w*.127,z1-z0-4.2,y+h-3.1,4.1,'#de9f49','metal');
  m.box(x+w*.56,z+d*.504,1.4,1.52,y+h*.55,h*.41,navy,'metal');
  m.box(x+w*.515,z+d*.461,w*.112,d*.10,y+h*.55-1,.84,yellow,'metal');
}
function floe(m,x,z,y,r,w,seed){
  const rnd=rand(seed);
  const phase=Array.from({length:9},(_,i)=>[i*Math.PI*2/9,r*(.65+.35*rnd())]);
  const band=(h,shrink)=>phase.map(([a,rad])=>[x+Math.sin(a)*rad*shrink,y+h,z+Math.cos(a)*rad*shrink*w]);
  m.shell(band(-5,.83),band(0,1),'#658da8','cliff',null);
  m.shell(band(0,1),band(2.5,.89),'#8eb6c9','stone',iShade(seed),'stone');
}
const iShade=n=>n%2?'#d5ecf0':'#afcfdd';
function freighter(m,x,z,w,d,y,shadow){
  const keel=(y0,u,v)=>[
    [x+w*.50,y0,z+d*.01+v],[x+w*.21+u,y0,z+d*.08],
    [x+w*.07+u,y0,z+d*.28],[x+w*.07+u,y0,z+d*.84],
    [x+w*.22,y0,z+d*.96-v],[x+w*.80,y0,z+d*.96-v],
    [x+w*.92-u,y0,z+d*.80],[x+w*.92-u,y0,z+d*.28],
    [x+w*.78-u,y0,z+d*.08],
  ];
  m.shell(keel(y-21,5,7),keel(y-4,0,0),'#9b564c','metal','#a5aab0','metal');
  m.shell(keel(y-4,0,0),keel(y,0,0),'#d6c9ae','metal',null);
  m.shell(keel(y,0,0),keel(y+14,0,0),'#456979','metal','#a9b9bf','metal');
  m.box(x+w*.156,z+d*.30,w*.68,d*.55,y+14,2,'#c2cdd0','metal');
  cabin(m,x+w*.162,z+d*.151,w*.66,d*.184,y+14,21,'#a6b1b7');
  m.box(x+w*.53,z+d*.207,w*.12,d*.065,y+35.5,9,'#5b707d','metal');
  for(let i=0;i<3;i++){
    ribbedBox(m,x+w*.22,z+d*(.405+i*.138),w*.55,d*.106,y+16,5.8+i%2*3,[orange,steel,jade][i]);
  }
  for(const v of [.132,.362,.714,.823]){
    m.box(x+w*.18,z+d*v,w*.031,d*.14,y+14.3,1.02,'#e4d3b2','metal');
    m.box(x+w*.79,z+d*v,w*.029,d*.14,y+14.3,1.02,'#e4d3b2','metal');
  }
  for(const u of [.19,.82])m.box(x+w*u,z+d*.23,1.15,d*.641,y+15,1.7,'#eff1e9','metal');
  crane(m,x+w*.11,z+d*.651,w*.76,d*.15,y+17,23,'#9e5a4a');
  tank(m,x+w*.52,z+d*.887,y+13,Math.min(w*.14,7),9);
  shadow(x+w*.1,z+d*.115,w*.8,d*.77,Math.max(11,y+35));
}
function yard(m,ctx,n,scheme){
  const {rect,b}=kit(ctx,m),{y,w,d,x,z,shadow}=ctx;
  b(.035,.052,.93,.895,-9,10,ink,'metal',steel,'stone');
  const col=scheme??[jade,blue,steel,yellow][n%4];
  const pairs=w>d?[[.07,.09,.40,.38],[.56,.15,.36,.71],[.13,.56,.34,.34]]:
    [[.16,.06,.69,.29],[.21,.42,.67,.46]];
  for(const [u,v,a,k] of pairs){
    const l=10+((n+u*100)|0)%13;
    ribbedBox(m,...rect(u,v,a,k),y+1,l,col);
    if(n%3===0 && a*w>31&&k*d>32){
      ribbedBox(m,...rect(u+a*.11,v+k*.12,a*.75,k*.70),y+l+2.1,8.4,steel);
    }
    shadow(...rect(u,v,a,k),y+l);
  }
  if(Math.min(w,d)>45)crane(m,...rect(.49,.27,.41,.25),y+1,27,yellow);
  if(Math.min(w,d)>70)tank(m,x+w*.47,z+d*.85,y,Math.min(d*.09,w*.12),11);
}
function lot(m,ctx){
  const {poly,x,z,w,d,y,h,shadow}=ctx,{rect,b}=kit(ctx,m);
  const id=poly.id,n=lotIndex(poly);
  if(poly.kind!=='wall'){
    let color=id==='ib-yellow'?yellow:id==='ib-green'?jade:id==='ib-blue'?blue:id==='ib-cold'?orange:steel;
    if(id==='ib-yellow'||id==='ib-green'){
      const isYellow=id==='ib-yellow', tall=isYellow?22:20.6;
      ribbedBox(m,x,z,w,d,y,tall,color);
      for(let j=0;j<5;j++){
        const u=.12+j*.163,v=.21+j%3*.18;
        m.box(...rect(u,v,.104,.129),y+tall+1.52,.65,isYellow?'#f5d083':'#91ac9a','metal');
      }
      const lock=(u,w0)=>m.box(...rect(u,.966,w0,.029),y+.61,tall*.84,'#d1d7c8','metal');
      lock(.14,.021);lock(.73,.023);lock(.50,.018);
      shadow(x,z,w,d,y+tall+2.2);
    }else if(id==='ib-bstack'){
      cargoStack(m,x,z,w,d,y);
      shadow(x,z,w,d,y+29);
    }else if(id==='ib-tube'||id==='ib-under'){
      tubeSide(m,x,z,w,d,y,18);
      shadow(x,z,w,d,y+21);
    }else if(id==='ib-screen'){
      screens(m,x,z,w,d,y,19);
      shadow(x,z,w,d,y+22.1);
    }else if(id==='ib-fuel'){
      b(.01,.02,.98,.96,0,4,'#60707b','metal','#a0aaab','metal');
      for(const u of [.14,.36,.59,.82])tank(m,x+w*u,z+d*.47,y+4,Math.min(w*.09,d*.24),12,u>.5?'#73939e':'#9ca59e');
      pipeX(m,x+w*.045,z+d*.66,w*.88,y+15.8,2.65,2.7,'#b89a6f');
      for(const u of [.085,.38,.73])b(u,.74,.1,.145,4,4.1,'#4b626d','metal',aqua,'bronze');
    }else if(id==='ib-belt'){
      rollerBelt(m,x,z,w,d,y);
      shadow(x,z,w,d,y+6);
    }else if(id==='ib-snow'){
      for(const [u,v,r,k] of [[.24,.46,.17,13],[.52,.57,.23,16],[.76,.51,.20,11]])
        rock(m,x+w*u,z+d*v,y,Math.min(w,d)*r,k,Math.round(u*100),ice,snow,.83);
    }else if(id==='ib-tank'||id==='ib-boiler'){
      const r0=Math.min(w,d)*.38;
      tank(m,x+w*.49,z+d*.45,y,r0,id==='ib-boiler'?24:16);
      if(d>32)tank(m,x+w*.52,z+d*.78,y,r0*.52,10,ink);
    }else if(id==='ib-crane')crane(m,x+1,z+1,w-2,d-2,y,22,yellow);
    else if(id==='ib-pipe'){
      m.box(x,z,w,d,y,3.8,ink,'stone');
      for(let i=0;i<3;i++){
        const x0=x+w*(.19+i*.306),r=Math.min(w*.119,4.4),y0=y+9.8+2.15*(i%2);
        pipeZ(m,x0,z+d*.043,d*.907,y0,r,r,i%2?'#bb925e':'#a0aeb0');
        for(const k of [.093,.45,.815])pipeZ(m,x0,z+d*k,2.1,y0,r*1.10,r*1.08,steel);
      }
      b(.048,.18,.90,.047,3.3,2.5,steel,'metal');
      b(.048,.77,.90,.047,3.3,2.5,steel,'metal');
    }else if(id==='ib-loader'){
      m.bevel(x,z,w,d,y,3.8,1,navy,'metal','#acaca0','metal');
      rollerBelt(m,...rect(.395,.09,.56,.81),y+4);
      cabin(m,...rect(.065,.14,.325,.67),y+3.8,12,'#8e9796');
      b(.73,.17,.15,.73,7.8,13,steel,'metal');
      b(.56,.483,.33,.08,18,2.3,'#dab56c','metal');
    }else{
      ribbedBox(m,x,z,w,d,y,poly.kind==='box'?h:Math.min(25,15+Math.min(w,d)*.17),color);
      if(id==='ib-nest'){
        const v0=y+20.4;
        m.box(...rect(.10,.12,.80,.703),v0,4.45,'#8b999c','metal','#b8c5c6','metal');
        m.rail(...rect(.10,.76,.80,.035),v0+4.45,'#D0b271');
        for(let j=0;j<6;j++)b(.135+j*.119,.26,.075,.46,24.85,1.05,navy,'metal');
      }
    }
    if(poly.blocksSight)m.solid(x,z,w,d,y,h);
    shadow(x,z,w,d,h+1.6);return true;
  }
  if(n===0||n===40){
    // Break the edge into ice shelves and isolated piers; no artificial
    // metal rail across the whole top or bottom of the map.
    const k=n===0?[.19,.29,.65,.77]:[.18,.34,.65,.82];
    for(let i=0;i<k.length;i++)
      rock(m,x+w*k[i],z+d*(.47+i%2*.09),-19,Math.min(16,d*.42),10+i%2*3,n+i,ice,snow,.83);
    return true;
  }
  if(n===17||n===29){
    // The outer berth is concrete and steel. The boat is separate scenery
    // below this berth, not a raised obstacle on B Green's long approach.
    b(.33,.065,.60,.868,-14,6.5,'#687e86','metal','#cfd9d5','stone');
    for(let j=0;j<6;j++){
      const u=.36,v=.112+j*.147;
      b(u,v,.14,.039,-7.5,4.1,'#a6a085','metal');
      b(u-.043,v+.009,.126,.018,-17,10.1,navy,'metal');
    }
    return true;
  }
  if(n===19||n===20){
    tubeSide(m,...rect(.045,.06,.91,.86),y-1,16);
    shadow(...rect(.045,.055,.91,.872),y+16);
    return true;
  }
  if(n===9){
    snowFigure(m,x+w*.48,z+d*.53,y-1,Math.min(w,d)*.31);
    b(.12,.08,.785,.82,-4,1.5,'#aabcd0','stone',snow,'stone');
    return true;
  }
  if(n===18){
    b(.032,.056,.934,.887,-5,6,'#b8b8ae','metal',steel,'stone');
    ribbedBox(m,...rect(.14,.145,.73,.55),y+1,14,orange);
    ribbedBox(m,...rect(.183,.19,.40,.43),y+15.8,10,'#d0a376');
    shadow(...rect(.14,.145,.73,.55),y+27);
    return true;
  }
  if(n===33){
    b(.025,.035,.946,.925,-7,8,navy,'metal','#abbfcb','stone');
    gantry(m,...rect(.11,.16,.815,.68),y+1,56);
    shadow(...rect(.12,.28,.76,.37),y+57);
    return true;
  }
  if(n===12||n===23||n===34){
    hangar(m,...rect(.018,.045,.949,.906),y-2,n===12?38:n===23?37:27);
    shadow(...rect(.12,.12,.81,.76),y+35);
    return true;
  }
  if([2,10,37,39,42].includes(n)){
    const r0=Math.min(w,d)*.23;
    for(let i=0;i<4;i++){
      const u=w>=d?.14+i*.224:.43+(i%2)*.13;
      const v=w>=d?.34+(i%2)*.22:.15+i*.227;
      rock(m,x+w*u,z+d*v,y-12,r0*(.83+i%2*.16),13+i*2,n+i,ice,'#e5f4f8',.84);
    }
    if(n===2)for(let i=0;i<3;i++)
      floe(m,x+w*(.22+i*.26),z+d*(.57+i%2*.18),y-14,Math.min(25,d*.23),.73,283+i);
    return true;
  }
  if([3,12,23,31,34,38].includes(n)&&Math.min(w,d)>33){
    b(.010,.022,.965,.945,-8,11,ink,'metal','#a2b3bc','stone');
    const a=.53;
    cabin(m,...rect(.20,.10,a,.50),y+3,Math.min(27,d*.23),blue);
    roofPanel(m,...rect(.182,.078,a+.04,.54),y+3+Math.min(27,d*.23)+1.7,5,'#d1e1e7','z');
    crane(m,...rect(.15,.63,.70,.198),y+1,24,'#9e8f65');
    shadow(...rect(.14,.09,.68,.52),y+29);
    return true;
  }
  if(Math.min(w,d)<32){
    b(.04,.075,.92,.86,-7,10,ink,'metal','#b3c9d2','metal');
    return true;
  }
  yard(m,ctx,n, n===18?'#7695a2':n===21?jade:undefined);
  return true;
}
export const iceboxArt={
  heightAt,ground,lot,
  scenery(m,{s}){
    const unit=s/1000;
    // A sectioned steel skin below the raised playable deck. Even the crown
    // is lower than the lowest live surface; all walking/LOS stays in 2D.
    pipeZ(m,415*unit,368*unit,278*unit,-22,38*unit,13.6,tubeBlue,16);
    for(const z of [382,425,467,513,556,611,633])
      pipeZ(m,415*unit,z*unit,2.6,-22,38.6*unit,14.1,'#80b7ce',16);
    // The visible hull is outside the apron and below the playable Z relief.
    // No new map surface or external art assets.
    freighter(m,-70*unit,312*unit,123*unit,379*unit,-62.5,()=>{});
    for(const [x,z,r,h,i] of [[54,125,48,32,1],[97,129,24,25,2],[860,75,44,33,3],[900,884,53,36,4],[208,916,46,31,5],[12,779,31,39,6]])
      rock(m,x*unit,z*unit,-56,r,h,249+i,'#779db8','#c7e7ec',1.08);
    for(const [x,z,r,a,n] of [[-81,467,18,.68,1],[-62,345,14,1.3,2],[-94,581,29,.59,4],[-22,287,30,.70,6],[-80,698,36,1.04,8],[-33,746,21,.61,7],
      [52,763,30,.62,11],[101,837,29,1.29,5],[224,891,46,.62,9],[289,913,24,.84,12],[707,978,34,.63,22],[991,665,16,1.36,25]])
      floe(m,x*unit,z*unit,-55,r*unit,a,n);
  },
  base:{color:'#638a9c',depth:66,capY:-16,outline:[[12,416],[10,284],[86,199],[128,132],[215,64],[406,60],[451,13],[620,11],[676,50],[795,55],[875,78],[949,176],[988,267],[1002,447],[989,633],[972,765],[921,856],[817,904],[698,920],[657,996],[528,1004],[408,975],[292,935],[211,868],[112,843],[44,774],[13,691],[7,487]]},
  sun:{color:'#eff7ff',intensity:2.17,sky:'#c6e2f5',ambient:1.54,ground:'#859eac'},
  sitePaint:{A:'#9b6539',B:'#508b95'},
};
