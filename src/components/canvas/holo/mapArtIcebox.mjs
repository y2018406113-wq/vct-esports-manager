import { deck, edgeTape, kit, label, lines, lotIndex, relief, ribbedBox, rock, roofPanel, tread, wash } from './mapArtACommon.mjs';

const aqua='#79abac',blue='#5a7897',snow='#f3faff',ice='#a9cdde',steel='#8e9ba5',ink='#3d5265',yellow='#d6a249',jade='#578379';
const heightAt=(x,z)=>4+relief(x,z,796,271,155,153,28)+relief(x,z,412,467,106,248,15)
  +relief(x,z,800,661,128,160,11)+relief(x,z,282,246,155,133,8)
  -relief(x,z,247,823,154,99,8);
function ground(c,s){
  deck(c,s,{light:'#d2dfe1',dark:'#7a92a7',grout:'#56768a',weather:'#f2faff5c',seed:14418,rows:17,cols:26,metal:true,amount:.098});
  for(const [x,z,w,d] of [[160,227,95,60],[294,138,84,41],[90,551,49,98],[825,139,84,51],[523,920,110,66]]){
    wash(c,x,z,w,d,'#fbffffa6','#e5fbff00');
  }
  for(let j=0;j<8;j++){
    lines(c,[[217+2*j,714],[276+j,784],[331+j,839]],'#4e6b7641',j%2?.58:1.1);
    lines(c,[[660+3*j,691],[680+3*j,650],[685+3*j,577]],'#5d68756a',j%2?.63:.98);
  }
  lines(c,[[786,624],[795,562],[844,512],[846,468]],'#f8d87bcc',2.8);
  lines(c,[[800,624],[808,567],[857,518],[859,470]],'#f9e3a297',1.3);
  edgeTape(c,785,443,73,4,'#e4ab43');edgeTape(c,133,348,31,3.8,'#d6a94a');
  tread(c,730,162,45,39);tread(c,777,224,37,31);tread(c,394,462,34,28);
  label(c,776,259,'椽廊',ink,18);label(c,825,514,'输送带',ink,15);label(c,414,466,'管廊',ink,13);
  label(c,184,421,'黄箱',ink,15);label(c,408,317,'厨房',ink,15);label(c,546,351,'锅炉间',ink,15);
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
function freighter(m,x,z,w,d,y,shadow){
  const keel=(y0,u,v)=>[
    [x+w*.50,y0,z+d*.01+v],[x+w*.21+u,y0,z+d*.08],
    [x+w*.07+u,y0,z+d*.28],[x+w*.07+u,y0,z+d*.84],
    [x+w*.22,y0,z+d*.96-v],[x+w*.80,y0,z+d*.96-v],
    [x+w*.92-u,y0,z+d*.80],[x+w*.92-u,y0,z+d*.28],
    [x+w*.78-u,y0,z+d*.08],
  ];
  m.shell(keel(y-15,5,7),keel(y-3,0,0),'#8c655f','metal','#a5aab0','metal');
  m.shell(keel(y-3,0,0),keel(y+14,0,0),'#546d83','metal','#a9b9bf','metal');
  m.box(x+w*.156,z+d*.30,w*.68,d*.55,y+14,2,'#c2cdd0','metal');
  cabin(m,x+w*.162,z+d*.151,w*.66,d*.184,y+14,21,'#a6b1b7');
  m.box(x+w*.53,z+d*.207,w*.12,d*.065,y+35.5,9,'#5b707d','metal');
  for(let i=0;i<3;i++){
    ribbedBox(m,x+w*.22,z+d*(.405+i*.138),w*.55,d*.106,y+16,5.8+i%2*3,i===1?steel:jade);
  }
  for(const u of [.19,.82])m.box(x+w*u,z+d*.23,1.15,d*.641,y+15,1.7,'#eff1e9','metal');
  crane(m,x+w*.11,z+d*.651,w*.76,d*.15,y+17,23,'#aa935f');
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
    let color=id.includes('yellow')?yellow:id.includes('green')?jade:id.includes('blue')?blue:steel;
    if(id==='ib-snow'){
      for(const [u,v,r,k] of [[.24,.46,.17,13],[.52,.57,.23,16],[.76,.51,.20,11]])
        rock(m,x+w*u,z+d*v,y,Math.min(w,d)*r,k,Math.round(u*100),ice,snow,.83);
    }else if(id==='ib-tank'||id==='ib-boiler'){
      const r0=Math.min(w,d)*.38;
      tank(m,x+w*.49,z+d*.45,y,r0,id==='ib-boiler'?24:16);
      if(d>32)tank(m,x+w*.52,z+d*.78,y,r0*.52,10,ink);
    }else if(id==='ib-crane')crane(m,x+1,z+1,w-2,d-2,y,22,yellow);
    else if(id==='ib-pipe'){
      m.box(x,z,w,d,y,3.8,ink,'stone');
      for(let i=0;i<4;i++){
        b(.12+i*.21,.05,.103,.91,3.8,6+i%2*1.5,i%2?'#b58b64':'#788d9c','metal');
      }
      b(.048,.18,.90,.10,11.5,2.3,steel,'metal');
      b(.048,.77,.9,.10,11.5,2.3,steel,'metal');
    }else if(id==='ib-loader'){
      b(.06,.09,.88,.75,0,4.8,ink,'metal');
      cabin(m,...rect(.12,.15,.55,.60),y+4.8,12,yellow);
      b(.75,.17,.15,.73,4.8,13,steel,'metal');
      b(.63,.51,.29,.08,15,2.3,'#d8a43d','metal');
    }else{
      ribbedBox(m,x,z,w,d,y,poly.kind==='box'?h:Math.min(25,15+Math.min(w,d)*.17),color);
      if(id==='ib-nest'||id==='ib-screen'){
        m.box(...rect(.10,.12,.80,.703),y+20.4,5.95,ink,'metal','#c1dad9','metal');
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
  if(n===17){
    freighter(m,x+2,z+8,w-4,d-16,y-3,shadow);
    return true;
  }
  if([2,10,33,37,39,42].includes(n)){
    const r0=Math.min(w,d)*.23;
    for(let i=0;i<4;i++){
      const u=w>=d?.14+i*.224:.43+(i%2)*.13;
      const v=w>=d?.34+(i%2)*.22:.15+i*.227;
      rock(m,x+w*u,z+d*v,y-12,r0*(.83+i%2*.16),13+i*2,n+i,ice,'#e5f4f8',.84);
    }
    if(n===2||n===33){
      b(.12,.12,.71,.32,-3,12,steel,'metal',snow,'stone');
      b(.16,.17,.59,.12,9,4,aqua,'metal',snow,'stone');
    }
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
    for(const [x,z,r,h,i] of [[67,112,50,32,1],[95,130,27,24,2],[872,62,54,29,3],[899,879,58,32,4],[204,917,50,30,5],[29,779,31,39,6]])
      rock(m,x*s/1000,z*s/1000,-57,r,h,249+i,'#779db8','#c7e7ec',1.08);
  },
  base:{color:'#638a9c',depth:66,capY:-16,outline:[[12,416],[10,284],[86,199],[128,132],[215,64],[406,60],[451,13],[620,11],[676,50],[795,55],[875,78],[949,176],[988,267],[1002,447],[989,633],[972,765],[921,856],[817,904],[698,920],[657,996],[528,1004],[408,975],[292,935],[211,868],[112,843],[44,774],[13,691],[7,487]]},
  sun:{color:'#e7f3ff',intensity:2.06,sky:'#c2e4f8',ambient:1.55,ground:'#7b98b0'},
  sitePaint:{A:'#386e83',B:'#8c6d39'},
};
