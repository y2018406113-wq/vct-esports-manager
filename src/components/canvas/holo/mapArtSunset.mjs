import { blocks, hash, inner, plinth, rectLot, rise, routeInk, sandPits, stain, stripedAwning, sub, tiledHouse, windows } from './mapArtBKit.mjs';

// Boyle Heights interpretation: one Art Deco market spine, stucco/courtyard
// homes on the warm side, and a quieter utility yard at A. Authored collision
// lots put real geometry beside B Market/B Boba, not in either walk lane.
const cafe={wall:'#dfb294',roof:'#a4544f',trim:'#79665e',windows:['#577a73','#404a53','#6a6458']};
const house={wall:'#dabc96',roof:'#b0604d',trim:'#8c6958',windows:['#4f6057','#6a675e','#3f5b62']};

function palms(m,r,key=1){
  if(r.w<11||r.d<11)return;
  const {x,z,w,d,y}=r;
  const count=Math.min(4,Math.max(1,Math.floor(Math.max(w,d)/35)));
  m.box(x+.3,z+.3,w-.6,d-.6,y,2,'#8e8162','stone','#6a7752','plaster');
  for(let i=0;i<count;i++){
    const R=Math.min(14,Math.min(w,d)*.31,Math.max(w,d)/count*.25);
    const xx=w>d?x+(i+.5)*w/count:x+w*.5,zz=w>d?z+d*.52:z+(i+.5)*d/count;
    m.tree(xx,zz,y+2,R,'palm',key+i);
    if(R>8)m.round(xx-R*.92,zz+R*.07,y+2,R*.18,R*.21,R*.3,'#6b805b','cliff','#7e9058','plaster',7);
  }
}

function market(m,r,i,signature=false){
  const {x,z,w,d,y}=r,h=signature?30:22;
  m.box(x,z,w,d,y,3.6,'#8e765e','stone');
  const shop={...inner(r,.62),y:y+3.6};
  m.box(shop.x,shop.z,shop.w,shop.d,shop.y,h,'#cf9c88','plaster','#9a645e','stone');
  m.box(x+.35,z+.35,w-.7,d-.7,shop.y+h*.70,2.1,'#5f8e84','metal');
  m.box(x,z,w,d,shop.y+h-1.5,2.5,'#ead0a8','plaster');
  if(signature){
    const top=sub(r,.33,.06,.39,.48);
    m.bevel(top.x,top.z,top.w,top.d,shop.y+h+.9,8.8,1.7,'#c9a380','plaster','#bf8274','terracotta');
    const pediment=sub(top,.16,.20,.68,.53);
    m.bevel(pediment.x,pediment.z,pediment.w,pediment.d,shop.y+h+9.5,4.8,1.28,'#d4b48a','plaster','#a37d74','metal');
  }
  windows(m,shop,2,Math.max(2,Math.min(6,Math.floor(w/14))),h-1.2,'#6a5650',['#555d5d','#405957','#927561','#63675b'],13+i);
  for(const t of [.05,.55]){
    if(w<27)break;
    const W=Math.min(14,w*.32);
    m.arch(x+w*(t+.24)-W*.5,z+d-2.55,shop.y+.6,11,W,2,'south','#846d62','#50414c');
  }
  m.solid(x,z,w,d,y,3.6+h);
}

function shops(m,r,i){
  if(r.w<19||r.d<13){
    m.box(r.x,r.z,r.w,r.d,r.y,7,'#9a7b6d','stone','#ba9b82','stone');
    return;
  }
  const alongX=r.w>=r.d*1.14,n=Math.min(4,Math.max(1,Math.floor((alongX?r.w:r.d)/47)));
  for(let j=0;j<n;j++){
    const q=alongX?sub(r,(j+.1)/n,.05,.75/n,.68):sub(r,.08,(j+.08)/n,.66,.72/n);
    const c=j%3===0?cafe:house;
    const h=15.2+hash(j,i,6)*8.5;
    tiledHouse(m,q,c,h,j+i,{pitch:4+hash(i,j)*7,chimney:j%2===1});
    if(q.w>16&&q.d>11)stripedAwning(m,q.x+q.w*.08,q.z+q.d*.87,q.w*.86,Math.min(q.d*.25,r.d*.17),q.y+10.7,Math.min(9,Math.max(3,Math.floor(q.w/5))),
      j%2?['#b5716b','#ead2b1']:['#5d8479','#ddc8a7']);
  }
}

function truck(m,r){
  const {x,z,w,d,y}=r;
  m.box(x,z,w,d,y+2.5,9.3,'#d2b598','metal','#e1d3ae','metal');
  m.bevel(x+w*.73,z+d*.10,w*.31,d*.8,y+2.5,7.4,1.25,'#b6645a','metal','#c8876e','metal');
  m.box(x+w*.12,z+d*.92,w*.5,.75,y+5.2,3.5,'#946a57','wood','#ccbea3','metal');
  m.box(x+1.2,z+1.2,w-2.1,d-2.2,y+11.7,.9,'#bd6d55','metal');
  for(const t of [.17,.80]){
    m.box(x+t*w-1.9,z+.72,3.6,2.2,y,3.15,'#5b5253','metal');
    m.box(x+t*w-1.9,z+d-2.9,3.6,2.2,y,3.15,'#5b5253','metal');
  }
}

export const sunsetArt={
  heightAt:(x,z)=>rise(x,z,[705,202,913,445,11.5,44,40])
      + rise(x,z,[312,180,547,369,13.6,60,42])
      + rise(x,z,[51,279,283,462,7.5,41,44]),
  sun:{color:'#ffca99',intensity:2.58,sky:'#eac0c9',ground:'#986d85',ambient:1.49},
  base:{color:'#695366',depth:57,capY:-18,
    outline:[[18,-22],[299,-10],[483,-24],[707,-19],[988,-11],[1028,34],[1015,310],[1024,537],[998,702],[1022,932],[976,1005],[739,1019],[532,1010],[313,1024],[94,1011],[-15,981],[-26,762],[-15,494],[-35,280],[-24,71]],
  },
  sitePaint:{A:'#b86c53',B:'#52817a'},
  ground(ctx,s) {
    blocks(ctx,s,{base:'#c5a48f',mortar:'#a57c70',faces:['#cba88c','#d6b493','#cca890','#d0b09a','#caa08c'],w:27,d:14,seed:31});
    routeInk(ctx,[[69,610],[118,638],[253,680],[378,657],[453,626],[484,535],[468,413],[371,273]],21,'#5e637a5a');
    routeInk(ctx,[[778,542],[851,521],[890,492],[896,401]],20,'#73748666');
    routeInk(ctx,[[69,610],[118,638],[253,680],[378,657],[453,626],[484,535],[468,413],[371,273]],.85,'#ffe2bc97');
    ctx.strokeStyle='#f0d5a495';ctx.lineWidth=1.25;
    for(const [x,z] of [[612,617],[725,545],[102,610],[400,629]]){
      for(let i=-3;i<=3;i++)ctx.strokeRect(x+5*i,z-8,1,16);
    }
    // The half-court at the attacker-side neighborhood is only paint.
    ctx.fillStyle='#a26b536c';ctx.fillRect(481,872,108,60);
    ctx.strokeStyle='#f4d7a4ac';ctx.lineWidth=1.1;ctx.strokeRect(484,876,104,53);
    ctx.beginPath();ctx.arc(535,928,35,Math.PI,Math.PI*2);ctx.stroke();
    ctx.strokeRect(521,909,28,19);
    stain(ctx,256,420,86,'#b1746e5c');
    stain(ctx,816,374,88,'#644e6948');
    sandPits(ctx,s,34,1500,'#fff2cc37','#65444b27');
  },
  lot(m,{poly,i,x,z,w,d,y,shadow}){
    const r={x,z,w,d,y};
    if(!rectLot(poly,x,z,w,d))return false;
    if(poly.kind!=='wall'){
      const q=inner(r,1),hh=poly.kind==='box'?9:16;
      m.crate(q.x,q.z,q.w,q.d,y,hh,i%2?'#95645b':'#7c8b77',i%2?'wood':'metal');
      if(poly.blocksSight)m.solid(q.x,q.z,q.w,q.d,y,hh);
      return true;
    }
    plinth(m,r,-18,3.4,'#9f786a','#b1967e');
    const q={...inner(r,2.6),y:y+3.4};
    const id=Number(poly.id.slice('sunset-void-'.length));
    if(id===13||id===16||id===11){
      const b=sub(q,.07,.08,.82,id===16?.61:.66);
      market(m,b,i,true);shadow(b.x,b.z,b.w,b.d,36);
      if(id!==13)stripedAwning(m,b.x+b.w*.09,b.z+b.d*.94,b.w*.83,b.d*.25,b.y+11,9,id===16?['#719084','#e8c6ae']:['#be7d70','#e9d4ae']);
      return true;
    }
    if(id===0||id===2||id===1||id===3){
      const one=sub(q,.09,.10,.53,.31),two=sub(q,.43,.48,.43,.40);
      shops(m,one,i);shops(m,two,i+4);
      palms(m,sub(q,.07,.48,.26,.33),i);
      if(id===0){
        const pad=sub(q,.57,.18,.30,.27);
        m.box(pad.x,pad.z,pad.w,pad.d,pad.y,1,'#8e796e','stone','#777779','stone');
        truck(m,{...sub(pad,.35,.28,.39,.36),y:pad.y+1});
      } else if(id===3) market(m,sub(q,.66,.10,.26,.27),i+14,false);
      shadow(one.x,one.z,one.w,one.d,24);
      return true;
    }
    if(id===8||id===17||id===18||id===23){
      const h=id===8?15:9;
      const p=inner(q,Math.min(2,Math.min(q.w,q.d)*.14));
      m.bevel(p.x,p.z,p.w,p.d,p.y,h,1.3,'#9e8991','plaster','#bba692','stone');
      for(let j=0;j<3;j++) {
        const a=p.w>p.d?sub(p,(j+.29)/3,.24,.17,.54):sub(p,.17,(j+.29)/3,.61,.17);
        m.crate(a.x,a.z,a.w,a.d,p.y+h,Math.min(5,a.w*.32),j%2?'#889586':'#9e7c70','metal');
      }
      m.solid(p.x,p.z,p.w,p.d,p.y,h+3);
      return true;
    }
    if(Math.min(q.w,q.d)>45 && i%3===0){
      palms(m,sub(q,.12,.14,.71,.30),i);
      shops(m,sub(q,.09,.49,.81,.42),i+7);
    } else shops(m,q,i);
    return true;
  },
  scenery(m) {
    // Service courtyard beyond the playable apron. No raised scenery enters
    // a lane; the entire parking ledge is below the ray-audit flight levels.
    for(let i=0;i<3;i++){
      m.bevel(250+i*68,987+i*4,59,30,-27,11,1.5,'#906c72','stone','#bd937e','plaster');
    }
    m.box(517,991,231,18,-14,3.5,'#81646c','stone','#a08076','stone');
  },
};
