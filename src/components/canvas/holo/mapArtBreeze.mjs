import { deck, kit, label, lines, lotIndex, pillar, relief, rock, tread, wash } from './mapArtACommon.mjs';

const limestone='#c9b99b',fort='#b4a388',bone='#e9d6af',slate='#68766a',moss='#7a8964',teal='#4d8077';
const heightAt=(x,z)=>4+relief(x,z,805,156,140,180,24)+relief(x,z,493,253,138,183,16)
  +relief(x,z,190,189,160,171,13)+relief(x,z,697,615,106,196,12)
  -relief(x,z,466,884,293,133,11);
function ground(c,s){
  deck(c,s,{light:'#e4ceb1',dark:'#bd9e79',grout:'#9b816a',weather:'#eed5a65c',seed:8831,rows:18,cols:30,amount:.096});
  for(const [x,z,w,d] of [[380,859,155,99],[217,763,143,69],[740,822,139,66],[490,944,152,77],[183,615,98,166]]){
    wash(c,x,z,w,d,'#e7c381be','#e2c89800');
  }
  for(const [x,z,w,d] of [[174,252,49,37],[514,329,52,19],[782,181,62,30],[680,557,26,34]])
    tread(c,x,z,w,d);
  for(let i=0;i<14;i++){
    const x=160+i*54,z=789+(i%3)*13;
    lines(c,[[x,z],[x+10,z-3],[x+14,z],[x+31,z-1]],'#a8b49a7b',.69);
  }
  for(let j=0;j<4;j++) lines(c,[[388+j*6,550],[451+j*6,547],[544+j*6,550]],'#4c726d27',.7);
  const l=(x,z,t)=>label(c,x,z,t,'#655b45',15);
  l(191,230,'北拱门');l(534,339,'中路高台');l(802,446,'双锥缺口');
  l(778,568,'洞穴');l(694,687,'长廊');l(115,497,'B 长道');l(395,780,'海滩石阶');
}
function stoneArch(m,x,z,w,d,y,h,color=fort){
  m.box(x,z,w,d,y,2.7,color,'stone',bone,'stone');
  m.bevel(x+.7,z+.6,w-1.4,d-1.2,y+2.7,h-2.7,1.1,color,'stone',limestone,'stone');
  m.arch(x+w*.07,z+d*.36,y+2.7,h-1.15,w*.85,d*.64-.23,'south',bone,'#6b6351');
  m.box(x+w*.10,z+d*.077,w*.80,d*.82,y+h,.8,limestone,'stone');
}
function tower(m,x,z,y,r,h,c=fort,roof=teal){
  m.round(x,z,y,r,r,3.1,slate,'stone',limestone,'stone',10);
  m.round(x,z,y+3.1,r*.93,r*.84,h-8.7,c,'stone',bone,'stone',10);
  m.round(x,z,y+h-5.6,r*.92,r*.92,2.1,limestone,'stone',bone,'stone',10);
  m.round(x,z,y+h-3.5,r*.78,r*.78,3.8,roof,'stone',moss,'cliff',10);
  for(let i=0;i<8;i++){
    const a=i*Math.PI*.25,u=x+r*.66*Math.cos(a)-1.9,v=z+r*.66*Math.sin(a)-1.7;
    m.box(u,v,3.8,3.4,y+h-.25,4,c,'stone',bone,'stone');
  }
}
function shelter(m,x,z,w,d,y,h,roof='#73998a'){
  m.bevel(x,z,w,d,y,2.3,1,fort,'stone',limestone,'stone');
  m.box(x+w*.07,z+d*.1,w*.86,d*.80,y+2.3,h,'#c7ad86','plaster',bone,'stone');
  m.roof(x+1,z+1,w-2,d-2,y+2.3+h,Math.min(d*.24,h*.65),roof,w>=d?'x':'z',.08);
  m.arch(x+w*.20,z+d*.5,y+2.3,Math.min(h*.75,14),w*.55,d*.43,'south',bone,'#497063');
  m.solid(x,z,w,d,y,h+2.4);
}
function pyramid(m,x,z,w,d,y,h){
  m.bevel(x,z,w,d,y,3,1.22,slate,'stone',limestone,'stone');
  const r=Math.min(w,d),stepTop=Math.min(3.7,r*.12);
  m.bevel(x+w*.044,z+d*.039,w*.912,d*.922,y+3,h*.74,r*.33,slate,'stone',moss,'bronze');
  m.bevel(x+w*.34,z+d*.337,w*.32,d*.325,y+3+h*.74,h*.26,stepTop,teal,'bronze','#bfceaa','stone');
  m.box(x+w*.345,z+d*.34,w*.311,.75,y+2.83+h*.74,.73,'#c5d6b1','metal');
  for(const k of [.20,.77])m.box(x+w*k,z+d*.087,w*.026,d*.826,y+3,.74,'#c0c2a2','stone');
}
function lot(m,ctx){
  const {poly,x,z,w,d,y,h,shadow}=ctx,{rect,b}=kit(ctx,m),n=lotIndex(poly);
  if(poly.kind!=='wall'){
    if(poly.id.includes('pyramid')&& !poly.id.includes('plant'))pyramid(m,x,z,w,d,y,26);
    else if(poly.id.includes('pillar')||poly.id.includes('totem')){
      const r=Math.min(w,d)*.46;
      tower(m,x+w*.5,z+d*.5,y,r,poly.id.includes('totem')?19:37);
    }else if(poly.id.includes('arch')||poly.id.includes('tunnel'))stoneArch(m,x,z,w,d,y,23,slate);
    else if(poly.id.includes('rock')||poly.id.includes('ruins')){
      for(const u of [.24,.64])rock(m,x+w*u,z+d*.51,y,Math.min(w,d)*.22,17,Math.round(u*104),fort,bone);
    }else if(poly.id==='br-fan'){
      m.box(x,z,w,d,y,h,slate,'metal',bone,'stone');
      m.round(x+w*.50,z+d*.49,y+h,Math.min(w,d)*.34,Math.min(w,d)*.31,2.05,'#849185','metal','#586952','bronze',12);
      for(let i=0;i<4;i++)m.box(x+w*(.25+i*.151),z+d*.21,1.45,d*.56,y+h+2,.72,teal,'metal');
    }else m.crate(x,z,w,d,y,h,poly.id.includes('shop')?'#af8863':limestone,poly.kind==='box'?'wood':'stone');
    if(poly.blocksSight)m.solid(x,z,w,d,y,h);
    shadow(x,z,w,d,h+2.4);return true;
  }
  if([0,3,6,12,16,22,29,30,39,43,44,46,47,48].includes(n)){
    if(Math.min(w,d)<24)return true;
    const r0=Math.min(w,d)*.21;
    const wide=w>d,u0=wide?.30:.47,v0=wide?.51:.30;
    if(Math.min(w,d)>39 && n%2===1){
      // A connected outcrop rather than identical bonsai on separate rocks.
      rock(m,x+w*u0,z+d*v0,y-14,r0*1.48,13,n*67,'#968e75','#c5b995',.91);
      const u=wide?.55:.57,v=wide?.58:.55;
      rock(m,x+w*u,z+d*v,y-15,r0*1.25,13,n*23,'#928a72','#c5b995');
      m.tree(x+w*(u0-.011),z+d*v0,y-1,Math.min(18,r0*.90),'palm',n);
    }else{
      rock(m,x+w*.46,z+d*.54,y-15,r0*1.32,11,n*23,'#948e76','#c1b391',.82);
      if(n%3===0)m.tree(x+w*.46,z+d*.54,y-4,Math.min(11,r0*.71),'palm',n);
    }
    if([46,47].includes(n))shelter(m,...rect(.29,.22,.39,.352),y-2,11,'#9e846b');
    return true;
  }
  if([1,5,9,10,11,14,17,20,23,35,36,37,41].includes(n)&&Math.min(w,d)>30){
    b(.06,.07,.87,.84,-8,10,moss,'cliff',fort,'stone');
    if([9,13,17,23,37].includes(n)){
      tower(m,x+w*.31,z+d*.31,y,Math.min(w,d)*.202,27+((n+3)%5)*4);
      stoneArch(m,...rect(.48,.28,.45,.39),y+1,16+((n+1)%4)*3);
      m.tree(x+w*.77,z+d*.83,y+2,Math.min(13,w*.08,d*.12),'palm',n);
    }else{
      shelter(m,...rect(.09,.12,.51,.675),y+1,13+(n%3)*7,n%2?'#82897b':'#b58067');
      for(let i=0;i<2;i++)m.tree(x+w*(.74+.14*i),z+d*(.33+i*.32),y+2,Math.min(w*.06,d*.17,14),'palm',n+i);
    }
    shadow(...rect(.10,.12,.64,.632),y+28);return true;
  }
  if([25,34].includes(n)){
    for(let i=0;i<4;i++){
      const r0=Math.min(w,d)*.20;
      rock(m,x+w*(.18+i*.21),z+d*(.5+(i%2)*.12),y-4,r0,15+i*4,n*23+i,slate,limestone,.85);
    }
    return true;
  }
  if(Math.min(w,d)<28){
    b(.04,.09,.915,.82,-6,8,slate,'stone',limestone,'stone');
    return true;
  }
  shelter(m,...rect(.105,.113,.78,.737),y-2,Math.min(25,Math.min(w,d)*.32),'#71988a');
  shadow(...rect(.10,.11,.76,.724),y+23);
  return true;
}
export const breezeArt={
  heightAt,ground,lot,
  scenery(m,{s}){
    for(const [x,z,r,h] of [[138,800,34,22],[62,658,39,28],[34,246,22,22],[936,802,31,21],[855,948,51,31],[291,925,34,20],[781,888,46,24]]){
      rock(m,x*s/1000,z*s/1000,-44,r,h,x+z,'#718e86','#a7b9a7',1);
    }
  },
  base:{color:'#5a9893',depth:58,capY:-16,outline:[[6,512],[20,357],[40,234],[85,163],[127,93],[232,72],[328,55],[371,22],[547,18],[621,51],[756,45],[871,86],[913,169],[968,197],[987,275],[999,422],[977,532],[992,652],[978,780],[909,859],[808,902],[686,931],[619,976],[521,998],[405,976],[292,937],[183,898],[94,862],[54,807],[23,671]]},
  sun:{color:'#fff2ce',intensity:2.10,sky:'#c2e7de',ambient:1.35,ground:'#839e8f'},
  sitePaint:{A:'#4f796a',B:'#a36e51'},
};
