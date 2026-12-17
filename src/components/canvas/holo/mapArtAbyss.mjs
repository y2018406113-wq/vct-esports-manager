import { ABYSS_DANGER_FLOOR } from '../../../data/maps/abyssDanger';
import { deck, edgeTape, kit, label, lines, lotIndex, relief, ribbedBox, rock, roofPanel, tread, wash } from './mapArtACommon.mjs';

const basalt='#4e616d',slate='#576e7e',bluegray='#718594',dark='#344761',cyan='#78bdd4',light='#b9ccd4',oxide='#9f6e50';
const heightAt=(x,z)=>2+relief(x,z,475,237,139,119,23)+relief(x,z,525,448,172,94,17)
  +relief(x,z,297,815,102,158,27)+relief(x,z,251,114,127,119,12)
  -relief(x,z,810,769,154,166,11)-relief(x,z,556,944,38,43,4);
function ground(c,s){
  deck(c,s,{light:'#b6c4cd',dark:'#6b798b',grout:'#415b70',weather:'#2137583d',seed:4950,rows:18,cols:27,metal:true,amount:.16});
  for(const [x,z,w,d] of [[404,24,75,70],[533,449,141,75],[543,840,81,104],[308,812,75,142]])
    wash(c,x,z,w,d,'#98d2cf42','#728ea800');
  for(const [x,z,w,d] of [[360,27,82,8],[365,54,80,5],[332,485,75,8],[476,460,110,4],[486,827,100,7],[502,886,92,5],[532,905,15,5]])
    edgeTape(c,x,z,w,d,'#b9a773');
  for(const [x,z,w,d] of [[458,244,38,24],[506,427,90,18],[295,778,40,30],[500,846,94,17]])tread(c,x,z,w,d);
  lines(c,[[529,437],[573,434],[624,433],[663,420]],'#53b5bfb0',2.4);
  lines(c,[[559,858],[585,866],[642,861],[692,854]],'#78d0c68e',1.7);
  label(c,536,440,'中桥',dark,16);label(c,452,529,'档案室',dark,17);
  label(c,528,875,'B 悬桥',dark,15);label(c,466,240,'A 塔台',dark,16);
  for(const [x0,z0,x1,z1] of ABYSS_DANGER_FLOOR){
    c.fillStyle='#7e8995';c.fillRect(x0,z0,x1-x0,z1-z0);
    c.strokeStyle='#c4ced3';c.lineWidth=1.25;c.strokeRect(x0+.65,z0+.65,x1-x0-1.3,z1-z0-1.3);
  }
  lines(c,[[537,922],[547,926],[545,935],[557,942],[553,947],[566,952]],'#3c4a5bcb',1.6);
  lines(c,[[537,923],[547,927],[546,936],[558,943]],'#c3c3c290',1);
  lines(c,[[580,925],[573,931],[579,937]],'#4d586792',1.2);
  for(const [x,z,w,d] of [[525,936,6,21],[581,936,6,21],[497,938,8,17],[604,938,8,17]])
    edgeTape(c,x,z,w,d,'#d3af73');
  label(c,556,957,'B DANGER',dark,8);
}
function reactor(m,x,z,y,r,h){
  m.round(x,z,y,r*1.06,r*.96,4.1,dark,'metal',bluegray,'metal',8);
  m.round(x,z,y+4.1,r*.86,r*.83,h-8,basalt,'metal',light,'metal',8);
  m.round(x,z,y+h-3.9,r*.94,r*.77,3.9,bluegray,'metal',light,'metal',8);
  m.round(x,z,y+h,r*.59,r*.44,2.6,'#447b95','bronze',cyan,'bronze',8);
  for(let i=0;i<8;i++){
    const a=i*Math.PI*.25,u=x+r*.90*Math.cos(a),v=z+r*.90*Math.sin(a);
    m.box(u-1,v-1,2,2,y+3,h-4,'#627c90','metal');
  }
}
function server(m,x,z,w,d,y,h,color=basalt){
  m.bevel(x,z,w,d,y,h,Math.min(w,d)*.055,color,'metal',bluegray,'metal');
  const r=Math.min(3,w*.14,d*.11);
  m.box(x+r,z+r,w-2*r,d-2*r,y+h,.68,'#4a626f','metal');
  const n=Math.max(2,Math.min(10,Math.floor(w/5)));
  for(let i=0;i<n;i++){
    const u=x+w*(.1+i*.8/n),v=z+d*.19;
    m.box(u,v,w*.44/n,d*.49,y+h+.65,.85,i%2?cyan:dark,'metal');
  }
}
function tower(m,x,z,w,d,y,h){
  m.bevel(x,z,w,d,y,3,1.6,slate,'stone',light,'metal');
  m.box(x+w*.09,z+d*.11,w*.81,d*.77,y+3,h,dark,'metal');
  for(let i=0;i<4;i++){
    const u=x+w*(.095+i*.236),v=z+d*.754;
    m.box(u,v,w*.06,d*.114,y+3,h+3.5,bluegray,'metal',cyan,'metal');
  }
  m.box(x+w*.055,z+d*.08,w*.888,d*.844,y+h+3,3.4,slate,'metal',light,'metal');
  const r=Math.min(w,d)*.19;
  reactor(m,x+w*.53,z+d*.47,y+h+6.4,r,10.6);
  m.solid(x+w*.08,z+d*.10,w*.82,d*.78,y,h+6.4);
}
function lot(m,ctx){
  const {poly,x,z,w,d,y,h,shadow}=ctx,{rect,b}=kit(ctx,m);
  if(poly.kind!=='wall'){
    server(m,x,z,w,d,y,poly.kind==='box'?9:19,poly.id.includes('mid')?'#607585':'#48677a');
    if(poly.blocksSight)m.solid(x,z,w,d,y,h);
    shadow(x,z,w,d,h);
    return true;
  }
  if(poly.id.startsWith('abyss-void-14-cut-'))return true;
  const n=lotIndex(poly);
  if([0,1,2,3,4,5,11,13,14,15,20,21,23].includes(n)){
    const r0=Math.min(w,d)*.215;
    if(Math.min(w,d)>28){
      for(let i=0;i<3;i++){
        const a=w>=d?.23+i*.256:.37+(i%2)*.23, b0=w>=d?.49+(i%2)*.15:.23+i*.23;
        rock(m,x+w*a,z+d*b0,-56,r0,34+i*4,n*89+i,basalt,bluegray,.91);
      }
    }
    if([1,3,5,11].includes(n)&&Math.min(w,d)>35){
      for(let i=0;i<2;i++)rock(m,x+w*(.41+i*.25),z+d*(.42+i*.24),-37,r0*.68,29+n%8,n*17+i,slate,light,.90);
      server(m,...rect(.31,.294,.40,.246),y-7,15,slate);
      shadow(...rect(.31,.294,.40,.246),y+9);
    }
    return true;
  }
  if(n===16||n===22){
    const a=n===16?.12:.15,base=n===16?37:30;
    b(.055,.079,.884,.831,-8,10,dark,'stone',slate,'metal');
    tower(m,...rect(a,.19,.68,.61),y+2,base);
    shadow(...rect(a,.19,.68,.61),y+base+14);
    return true;
  }
  if(n===9||n===19){
    b(.05,.06,.90,.865,-5,9,dark,'metal','#8a9fa9','metal');
    for(let i=0;i<3;i++){
      b(.098+i*.317,.155,.211,.67,4,9,slate,'metal','#a5bdc7','metal');
      b(.12+i*.317,.19,.14,.603,13,.8,'#8ba99f','metal');
    }
    return true;
  }
  if(n===8){
    b(.13,.07,.75,.83,-22,9,basalt,'cliff',bluegray,'metal');
    server(m,...rect(.24,.15,.54,.24),y-9,12,slate);
    for(let i=0;i<4;i++)rock(m,x+w*(.41+(i%2)*.22),z+d*(.18+i*.20),-79,Math.min(w,d)*.21,46+i*5,n*178+i,basalt,i%2?bluegray:dark);
    return true;
  }
  if(n===7||n===12||n===17||n===18||n===10){
    b(.055,.08,.888,.85,-11,12,basalt,'stone',slate,'metal');
    server(m,...rect(.11,.15,.58,.56),y+1,19,slate);
    if(Math.min(w,d)>63){
      reactor(m,x+w*.74,z+d*.73,y,Math.min(w,d)*.16,16);
      roofPanel(m,...rect(.13,.16,.52,.54),y+21,3,bluegray,'z');
    }
    shadow(...rect(.11,.15,.58,.56),y+21.5);return true;
  }
  if(Math.min(w,d)>32){
    ribbedBox(m,...rect(.08,.11,.84,.78),y-4,20,slate);
    shadow(...rect(.09,.12,.8,.76),y+17);
  }
  return true;
}
export const abyssArt={
  heightAt,ground,lot,
  // Dark atmosphere beyond existing bridge edges. A/Mid/B drop columns have
  // no artificial lid; even the closest rock spires stay over 26 units down.
  scenery(m,{s}){
    // Tapered fractured face below the added floor, not in either crossing lane.
    const lip=[[533,917],[575,916],[585,929],[584,963],[574,972],[534,968],[528,942]];
    const upper=lip.map(([x,z])=>[x,heightAt(x,z)-2.2,z]);
    const lower=lip.map(([x,z],i)=>[556+(x-556)*.53,-48-(i%3)*4,944+(z-944)*.53]);
    m.shell(lower,upper,basalt,'cliff',bluegray,'stone');
    rock(m,552,946,-86,17,38,4950,dark,basalt,1.1);
    rock(m,562,956,-83,11,34,4951,slate,basalt,.94);
    const pillars=[[132,758,59,124],[434,554,44,80],[604,641,47,96],[709,588,41,100],[642,231,40,103],
      [247,552,49,100],[820,849,41,103],[838,117,62,104],[111,144,58,101],[93,874,54,111],[673,948,22,89],
      [349,325,29,79],[728,127,34,86],[925,692,44,105],[536,749,32,89]];
    for(const [x,z,r,h] of pillars){
      const u=x*s/1000,v=z*s/1000;
      rock(m,u,v,-169,r,h,x+z,dark,bluegray,1.12);
      rock(m,u+r*.43,v-r*.29,-163,r*.57,h*.79,x^z,basalt,slate,1.18);
    }
  },
  base:{color:'#283e5b',depth:197,capY:null},
  sun:{color:'#e8eee4',intensity:1.86,sky:'#c1d8ed',ambient:1.52,ground:'#738298'},
  sitePaint:{A:'#496b84',B:'#705e8a'},
};
