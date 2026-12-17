import { deck, edgeTape, frieze, kit, label, lines, lotIndex, pillar, relief, ribbedBox, rock, tread, wash } from './mapArtACommon.mjs';

const clay='#bb8465',sand='#edd0a1',plaster='#f1cb9d',deep='#896454',green='#659183', door='#7ea497';
const heightAt=(x,z)=>3+
  relief(x,z,727,202,138,149,22)+relief(x,z,330,443,124,111,15)+
  relief(x,z,260,242,134,125,10)+relief(x,z,592,816,177,182,7);

function ground(c,s,p,map){
  deck(c,s,{light:'#dec298',dark:'#b9815d',grout:'#936447',weather:'#bb805a41',seed:661,rows:15,cols:27});
  for(let i=0;i<7;i++){
    const x=250+i*47,z=620+i*34;
    wash(c,x,z,58,52,'#eac89987','#dcca9700');
  }
  // Brass drainage rings and worn tile in the bath, purely on the paving.
  c.save();c.translate(840,430);c.rotate(-.06);
  for(let i=-4;i<5;i++)for(let j=-3;j<4;j++){
    c.fillStyle=(i+j)%2?'#8c978775':'#b7ac8667';
    c.fillRect(i*9-4,j*8.5-4,8.25,7.4);
  }
  c.restore();
  // The open fountain court keeps its original unobstructed graph; a worn
  // zellige rosette and thin trace of water evoke it without adding a basin.
  c.save();c.translate(259,629);
  for(let i=0;i<12;i++){
    c.rotate(Math.PI/6);c.fillStyle=i%2?'#6c9d8b87':'#a99b777a';
    c.beginPath();c.moveTo(7,-2);c.lineTo(24,-4);c.lineTo(34,0);c.lineTo(24,4);c.lineTo(7,2);c.closePath();c.fill();
  }
  c.strokeStyle='#8d8673a0';c.lineWidth=1.85;c.beginPath();c.arc(0,0,36,0,Math.PI*2);c.stroke();
  c.restore();
  tread(c,303,419,37,29);tread(c,698,214,43,29);tread(c,214,426,28,16);
  for(const portal of map.mapFeatures??[]){
    const {x,y:z}=portal.position,k=portal.id.includes('a-to-b')?'A→B':'B→A',col=k==='A→B'?'#68b6ab':'#73a7cf';
    c.beginPath();c.arc(x,z,18.5,0,Math.PI*2);c.fillStyle='#515d5866';c.fill();
    c.lineWidth=2.15;c.strokeStyle=col;c.stroke();
    lines(c,[[x-8,z-3],[x+3,z-3],[x+3,z-7],[x+10,z],[x+3,z+7],[x+3,z+3],[x-8,z+3]],'#f6e9bcc9',1);
    label(c,x+22,z+20,k,'#496e69',12);
    const a=portal.targetPosition;if(a)edgeTape(c,a.x-11,a.y+8,25,2.6);
  }
  label(c,624,501,'A 小道',deep,14);label(c,324,456,'水烟窗',deep,14);
  label(c,300,591,'B 连廊',deep,13);label(c,839,460,'澡堂',deep,14);
}
function sandHouse(m,x,z,w,d,y,h,color=plaster,arch=true){
  m.crate(x,z,w,d,y,2.35,deep,'stone');
  m.box(x+1,z+1,w-2,d-2,y+2.3,h,color,'plaster');
  m.box(x+.5,z+.5,w-1,d-1,y+h-1,3.1,clay,'stone',sand,'stone');
  m.box(x+3.1,z+3.1,w-6.2,d-6.2,y+h+2.1,.6,'#cba780','stone');
  if(w>49&&d>41){
    const awning=(Math.floor(x*.07+z*.11)%3===1);
    if(awning){
      m.box(x+w*.14,z+d*.225,w*.61,d*.24,y+h+2.8,3.45,'#a58765','wood');
      m.box(x+w*.15,z+d*.224,w*.59,d*.33,y+h+6.25,1.55,'#a1aea0','cloth');
      m.box(x+w*.70,z+d*.088,w*.12,d*.13,y+h+2.8,3.55,'#a08968','plaster',sand);
    }else{
      m.bevel(x+w*.19,z+d*.18,w*.51,d*.38,y+h+2.8,3.6,1.1,'#caa785','plaster',sand,'stone');
      m.box(x+w*.16,z+d*.647,w*.67,d*.085,y+h+2.8,1.4,'#99694c','wood');
    }
  }
  const n=Math.max(2,Math.floor(w/14));
  for(let i=0;i<n;i++)m.box(x+w*(.09+i*.85/n),z+d-2.4,w*.51/n,2.05,y+h+2.6,3.9,sand,'stone');
  if(arch)m.arch(x+w*.22,z+d*.67,y+2.2,h*.66,w*.56,d*.33-.33,'south',sand,'#685347');
  m.solid(x+1,z+1,w-2,d-2,y,h+1.9);
}
function minaret(m,x,z,y,r,h){
  pillar(m,x,z,y,r,h,'stone','#c7976f');
  m.round(x,z,y+h,r*1.11,r*1.15,3,deep,'stone',sand,'stone',8);
  m.round(x,z,y+h+3,r*.92,r*.92,8,'#e7c29d','plaster',sand,'stone',8);
  m.round(x,z,y+h+11,r*1.15,r*.87,3,'#b69678','stone',sand,'stone',8);
  m.round(x,z,y+h+14,r*.89,r*.55,r*.67,green,'bronze',door,'bronze',10);
  m.round(x,z,y+h+14+r*.67,r*.55,.91,r*.73,'#6b9b8c','bronze',door,'bronze',10);
}
function gate(m,x,z,w,d,y,h,key='jade'){
  const tint=key==='jade'?'#67b0a0':'#719dba';
  m.bevel(x,z,w,d,y,2.4,.46,deep,'stone',sand,'stone');
  m.box(x+w*.08,z+d*.13,w*.84,d*.31,y+1.6,h+3.2,'#76594d','plaster',sand,'stone');
  m.box(x+w*.20,z+d*.37,w*.60,d*.62,y+.35,1.7,'#9f8a70','metal',tint,'bronze');
  const u=x+w*.14,v=z+d*.43,b=w*.71, top=y+3+h*.7;
  const f=(x0,y0)=>[x0,y0,v+h*.001];
  m.face(f(u,y+2),f(u+b,y+2),f(u+b,top),f(u,top),'#334d50','metal');
  m.box(x+w*.071,v-.5,w*.86,2.1,top+3,3.5,deep,'stone',sand,'stone');
  for(let j=0;j<4;j++){
    const a=u+b*(.09+.26*j);
    m.face(f(a,y+3.4),f(a+1.8,y+3.4),f(a+1.8,top-.9),f(a,top-.9),tint,'bronze');
  }
  m.arch(x+w*.12,v-.14,y+2,h*.83,w*.76,.19,'south',tint,'#3e5b5a');
  m.solid(x,z,w,d*.44,y,h+2);
}
function lot(m,ctx){
  const {poly,x,z,w,d,y,h,shadow}=ctx,{rect,b,r}=kit(ctx,m);
  const house=(u,v,a,q,l,c)=>{sandHouse(m,...rect(u,v,a,q),y,l,c);shadow(...rect(u,v,a,q),Math.max(6,y+l))};
  if(poly.kind!=='wall'){
    if(poly.id==='bind-a-truck'){
      const r0=Math.min(4.1,d*.20);
      m.box(x+.3,z+1,w-.6,d-2,y+1,3.8,'#545452','metal');
      m.box(x+w*.06,z+d*.1,w*.22,d*.8,y+4.8,9,'#bec1ab','metal');
      m.box(x+w*.07,z+d*.14,w*.18,d*.72,y+11.2,2.3,'#586f70','bronze');
      ribbedBox(m,x+w*.31,z+d*.07,w*.66,d*.86,y+4.8,10.7,'#b78757');
      for(const u of [.16,.42,.84])for(const v of [.21,.79])
        m.round(x+w*u,z+d*v,y,r0,r0,3.5,'#525453','metal');
    }else if(poly.id==='bind-b-tube'){
      ribbedBox(m,x,z,w,d,y,20,'#627e6e');
      m.box(x+w*.06,z+d*.08,w*.89,d*.84,y+20.9,1.2,'#9b9981','metal');
      m.box(x+w*.31,z+d*.24,w*.26,d*.51,y+22.1,3.4,'#666f69','metal');
    }else if(poly.id==='bind-a-triple'){
      for(const [u,v,a,q,l] of [[.02,.02,.51,.61,12],[.54,.05,.44,.53,9],[.08,.65,.66,.333,18]])
        ribbedBox(m,...rect(u,v,a,q),y,l,'#3c8878');
    }else if(poly.id.includes('pillar'))pillar(m,x+w*.5,z+d*.5,y+1,Math.min(w,d)*.37,h,'stone','#c69a70');
    else m.crate(x,z,w,d,y,h,poly.id.includes('garden')?'#997d65':'#a38b71','wood');
    if(poly.blocksSight)m.solid(x,z,w,d,y,h);
    shadow(x,z,w,d,h);
    return true;
  }
  const n=lotIndex(poly);
  if(n===0 || n===2){
    b(.05,.055,.87,.64,-17,10,'#b48262','cliff',sand,'stone');
    for(let i=0;i<5;i++){
      const u=.13+i*.174,v=.43+(i%2)*.14,r0=Math.min(w,d)*(.10+i%3*.016);
      rock(m,x+u*w,z+v*d,y-5,r0,12+i%2*11,n*23+i,'#a26b50','#d9a77d',.86);
    }
    house(.13,.09,.27,.24,22,plaster);house(.45,.06,.28,.25,15,clay);
    for(let i=0;i<3;i++)m.tree(x+w*(.13+i*.26),z+d*.24,y,Math.min(14,w*.078,d*.10),'palm',i);
  }else if(n===1){
    house(.096,.085,.80,.20,30,plaster);house(.26,.338,.675,.124,36,clay);
    house(.29,.53,.68,.117,23,sand);
    gate(m,x+w*.55,398,w*.42,46,y+3,27,'blue');
    shadow(x+w*.55,398,w*.42,46,y+31);
    for(const v of [.20,.452,.721,.906])m.tree(x+w*.32,z+d*v,y,13,'palm',Math.round(v*10));
  }else if(n===4){
    b(.045,.32,.9,.57,0,6,'#9a7055','stone',sand);
    house(.10,.427,.43,.39,29,sand);house(.627,.515,.312,.36,36,plaster);
    minaret(m,x+w*.55,z+d*.469,y+3,13,49);
    shadow(x+w*.48,z+d*.36,w*.13,d*.23,y+65);
    m.tree(x+w*.14,z+d*.16,y,14,'palm',4);
  }else if(n===3||n===5){
    b(.05,.19,.90,.65,-8,10,clay,'stone',plaster);
    house(.12,.28,.39,.421,n===3?37:23,plaster);
    b(.58,.357,.27,.334,2,38,deep,'metal','#afb29b','metal');
    b(.635,.388,.16,.265,39.8,5.3,'#747e75','metal');
    r(.715,.52,45,4,1.35,13,'#736960','metal','#dfad7d');
    if(n===5)m.tree(x+w*.68,z+d*.773,y+5,12,'palm',6);
    shadow(...rect(.58,.35,.27,.34),y+55);
  }else if(n===6){
    b(.03,.04,.94,.92,-9,11,'#977056','cliff',sand);
    house(.055,.16,.43,.56,34,plaster);house(.53,.39,.41,.47,25,'#c5a084');
    minaret(m,x+w*.68,z+d*.194,y+4,11,33);
    b(.14,.27,.25,.20,38,4,green,'metal','#a9ab99','metal');
    m.tree(x+w*.26,z+d*.83,y+3,11,'palm',6);
  }else if(n===12||n===9){
    gate(m,...rect(n===12?.33:.04,.20,n===12?.57:.82,n===12?.48:.62),y,26,n===12?'jade':'blue');
    b(.19,.083,.61,.078,5,15,plaster,'stone');
    shadow(...rect(.12,.2,.78,.50),y+30);
  }else if(n===16||n===19){
    house(.10,.145,.82,.60,22,n===16?'#b99171':plaster);
    m.box(...rect(.17,.74,.71,.166),y+3,3.5,'#a99470','cloth','#c3af84','cloth');
    m.tree(x+w*.79,z+d*.894,y,Math.min(9,w*.13,d*.095),'palm',n);
  }else if(n===7||n===8||n===10||n===17||n===20){
    house(.085,.16,.79,.56,Math.min(31,w*.21,d*.41),n%2?clay:'#cfb194');
    if(w>63&&d>59)m.tree(x+w*.32,z+d*.808,y+2,Math.min(11,d*.09),'palm',n);
    if(w>84&&d>92)house(.44,.76,.39,.19, Math.min(17,d*.12),sand);
  }else if(n===15||n===21){
    b(.05,.065,.895,.815,-5,11,clay,'stone',sand);
    for(let i=0;i<3;i++)pillar(m,x+w*.43,z+d*(.26+.25*i),y,Math.min(w*.17,d*.077),14,'stone',plaster);
  }else{
    house(.075,.105,.85,.72,Math.max(13,Math.min(33,w*.23,d*.39)),n%2?plaster:clay);
  }
  return true;
}
export const bindArt={
  heightAt,ground,lot,
  scenery(m,{s}){
    for(const [x,z,r,h] of [[102,741,49,27],[212,913,50,29],[785,939,39,24],[888,818,56,33],[82,205,29,21],[930,119,25,22]])
      rock(m,x*s/1000,z*s/1000,-47,r,h,x+z,'#926b59','#ba997d');
  },
  base:{color:'#b79670',depth:67,capY:-14,outline:[[9,376],[9,244],[14,99],[52,43],[147,53],[257,98],[460,106],[475,40],[511,7],[575,20],[598,53],[762,53],[875,33],[979,47],[991,188],[995,343],[987,428],[1008,548],[955,656],[985,727],[975,881],[913,968],[747,952],[645,971],[593,1003],[530,984],[434,920],[300,925],[195,921],[71,922],[20,861],[8,720],[17,647],[16,510]]},
  sun:{color:'#ffedce',intensity:2.17,sky:'#e1d3ba',ambient:1.53,ground:'#a58c85'},
  sitePaint:{A:'#a15a40',B:'#397a70'},
};
