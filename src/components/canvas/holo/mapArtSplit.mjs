import { blocks, hash, inner, plinth, rectLot, rise, routeInk, sandPits, stain, stripedAwning, sub, tiledHouse, windows } from './mapArtBKit.mjs';

// Riot describes a deliberate contrast between Tokyo's older district and the
// two corporate towers (The Creation of Split). The deck anchors are the local
// Split's A Back, B Entry and Mid Top cells, in its east–west layout.
const shades={concrete:'#8f9ca9',glass:'#426175',slate:'#465768'};
const muted={wall:'#cead92',roof:'#645264',trim:'#634b46',windows:['#31303e','#63857f','#846367']};

function utility(m,r,height,seed=1,style='tower'){
  if(r.w<10||r.d<9)return;
  const {x,z,w,d,y}=r, floors=style==='tower'?Math.min(7,Math.max(3,Math.round(height/10))):3;
  const cap=style==='tower'?'#5c7889':'#697782';
  m.box(x,z,w,d,y,height*.30,shades.concrete,'plaster','#798592','stone');
  const f=inner(r,Math.min(w,d)*.075);
  m.box(f.x,f.z,f.w,f.d,y+height*.30,height*.68,shades.glass,'metal',cap,'metal');
  windows(m,{...f,y:y+height*.28},floors,Math.min(8,Math.max(2,Math.round(f.w/11))),height*.61,'#344754',['#87a4b5','#657f98','#9eb2b8','#c3b29b','#796778'],seed);
  for(let i=1;i<=floors;i++){
    m.box(x+.26,z+.26,w-.52,d-.52,y+height*(.24+i*.69/(floors+1)),1.5,i===floors?'#b3bec2':shades.slate,'metal');
  }
  const capZone=sub(r,.16,.20,.67,.57);
  m.bevel(capZone.x,capZone.z,capZone.w,capZone.d,y+height*.95,4.8,1.35,'#526372','metal','#8d9eaa','metal');
  for(let i=0;i<2;i++){
    const b=sub(capZone,.14+i*.39,.22,.24,.53);
    m.crate(b.x,b.z,b.w,b.d,y+height*.95+4.8,3.8,i===0?'#6ca1ad':'#9c8c77','metal');
  }
  // A thin colored facade spine, not an oversized logo or unreadable text.
  const sign=iStyle(seed);
  m.box(x+w*.72,z+d-.79,w*.115,.61,y+height*.48,height*.28,sign,'metal');
  m.solid(x,z,w,d,y,height);
}
const iStyle=i=>i%2?'#408b90':'#b26f8b';

// One recognizable A tower instead of another stack of striped office boxes.
function glassLandmark(m,r,seed=0){
  const {x,z,w,d,y}=r, h=61, c={x:x+w*.5,z:z+d*.5};
  const foot=sub(r,.14,.07,.72,.85);
  m.bevel(foot.x,foot.z,foot.w,foot.d,y,5.8,2.4,'#6b777c','stone','#7f8f8e','stone');
  const main=sub(r,.19,.12,.62,.73);
  m.bevel(main.x,main.z,main.w,main.d,y+5.8,h*.68,Math.min(3.5,d*.11),'#7e9baa','metal','#a9b7aa','metal');
  const loft=sub(main,.13,.11,.74,.78);
  m.box(loft.x,loft.z,loft.w,loft.d,y+h*.76,h*.29,'#687f8c','metal','#6f8ea4','metal');
  const glass=sub(main,.09,.075,.84,.86), panelW=Math.max(.6,glass.w/11.4);
  const zz=main.z+main.d-.76;
  for(let k=0;k<8;k++){
    const a=glass.x+glass.w*(k+.42)/8;
    const v=hash(k,seed);
    m.box(a+.25,zz,panelW*.63,.75,y+7,27.5,k%3===0?'#d1be9e':'#466776','metal',
      v>.59?'#88aab6':'#7a8c99','metal');
    m.box(a+.14,zz+.79,panelW*.80,.31,y+30.7,1.7,k%2?'#e1b48b':'#64b9bc','metal');
  }
  const terrace=sub(loft,.18,.19,.65,.57);
  m.bevel(terrace.x,terrace.z,terrace.w,terrace.d,y+h*1.05,4.2,1.7,'#88a1a4','metal','#b9c9bc','metal');
  m.rail(loft.x+1.2,loft.z+loft.d-1.55,loft.w-2.7,.65,y+h*1.052,'#748f9a');
  m.box(c.x-1,c.z-.65,2,1.3,y+h*1.05+3.0,7.0,'#b7bec3','metal');
  m.round(c.x,c.z,y+h*1.05+10,.85,.48,1.1,'#c48487','metal','#e8beb3','metal',6);
  m.solid(foot.x,foot.z,foot.w,foot.d,y,h*.87);
}


function plantedCourt(m,r,seed=0){
  if(r.w<14||r.d<14)return;
  const {x,z,w,d,y}=r;
  m.box(x,z,w,d,y,1.4,'#777783','stone','#576963','stone');
  const count=Math.min(4,1+Math.floor(Math.max(w,d)/31));
  const alongX=w>=d;
  for(let i=0;i<count;i++){
    const rad=Math.min(11,(alongX?d:w)*.24,(alongX?w:d)/count*.27);
    const tx=alongX?x+w*(i+.5)/count:x+w*.5,tz=alongX?z+d*.5:z+d*(i+.5)/count;
    m.box(tx-rad*.77,tz-rad*.68,rad*1.54,rad*1.36,y+1.5,3.2,'#6c6464','stone','#60534e','wood');
    m.tree(tx,tz,y+4.7,rad,'cherry',seed+i);
  }
}

function streetMarkets(m,r,index) {
  const {x,z,w,d,y}=r;
  if(w<23||d<18){
    m.bevel(x,z,w,d,y,9,Math.min(1.4,w/6,d/6),'#625c67','stone','#909499','stone');
    return;
  }
  const row=w>d*1.17;
  const count=Math.min(3,Math.max(1,Math.round((row?w:d)/61)));
  for(let i=0;i<count;i++){
    const p=row?sub(r,(i+.10)/count,.10,.78/count,.68):sub(r,.11,(i+.10)/count,.74,.71/count);
    const col={...muted,wall:i%2?'#d2a289':'#b6b2a6',roof:i%2?'#864c5b':'#62566a'};
    tiledHouse(m,p,col,18+6*hash(i,index),index+i,{hip:.08,chimney:i%2,pitch:5+4*hash(index,i)});
    stripedAwning(m,p.x+p.w*.10,p.z+p.d*.90,p.w*.76,Math.min(d*.15,p.d*.26),p.y+12,7,i%2?['#97768a','#ebafa7']:['#467b83','#dfccab']);
  }
}

export const splitArt={
  heightAt:(x,z)=>rise(x,z,[251,51,427,159,18,28,32])
      + rise(x,z,[335,237,629,473,16.4,76,67])
      + rise(x,z,[258,761,403,892,8.4,28,35]),
  base:{ color:'#334657',depth:68,capY:-19,
    outline:[[2,-23],[394,-27],[608,-19],[915,-37],[1004,14],[1021,265],[1011,407],[1030,631],[1018,859],[973,1007],[682,1018],[440,1025],[182,1002],[14,1019],[-26,833],[-22,590],[-28,310]],
  },
  sun:{color:'#e9ecff',intensity:2.35,sky:'#c1dbfa',ground:'#9b8797',ambient:1.56},
  sitePaint:{A:'#358783',B:'#9f4d76'},
  ground(ctx,s){
    blocks(ctx,s,{base:'#91a1a9',mortar:'#758990',faces:['#a1aeb1','#a6b3b7','#9fadb5','#b3bec0','#a7b1b8'],w:32,d:19,seed:3});
    routeInk(ctx,[[836,555],[759,512],[638,470],[558,478],[455,521],[192,536]],14,'#454c5e31');
    routeInk(ctx,[[590,297],[683,303],[718,271],[712,184],[624,171],[538,163]],6,'#7f9b9a50');
    const paintCross=(x,z,horiz)=>{
      ctx.fillStyle='#e5ece7a9';
      for(let i=-3;i<=3;i++){
        if(horiz)ctx.fillRect(x+i*5,z-13,2.5,26);
        else ctx.fillRect(x-13,z+i*5,26,2.5);
      }
    };
    paintCross(702,285,false);paintCross(595,540,true);paintCross(483,790,false);
    ctx.fillStyle='#cfa56b85';
    for(let i=0;i<8;i++){
      ctx.fillRect(326+i*9,171,4,2.2);
      ctx.fillRect(419+i*7,514,3.3,1.5);
      ctx.fillRect(523+i*7,369,3.3,1.8);
    }
    stain(ctx,316,821,68,'#91545a42');
    stain(ctx,342,96,70,'#447e8236');
    sandPits(ctx,s,33,1300,'#fffafd34','#34364c27');
  },
  lot(m,{poly,i,x,z,w,d,y,shadow}) {
    const r={x,z,w,d,y};
    if(poly.kind!=='wall') {
      if(!rectLot(poly,x,z,w,d))return false;
      const q=inner(r,.75);
      const height=poly.kind==='box'?9.8:16.8;
      m.crate(q.x,q.z,q.w,q.d,y,height,i%2?'#61978d':'#c2815e','metal');
      if(poly.blocksSight)m.solid(q.x,q.z,q.w,q.d,y,height);
      return true;
    }
    if(!rectLot(poly,x,z,w,d))return false;
    plinth(m,r,-19,4,'#69717f',z<510?'#798793':'#8a797d');
    const paved={...inner(r,2.85),y:y+4};
    const id=Number(poly.id.slice('split-void-'.length));
    if(id===10 || id===5){
      const tower=id===10?sub(paved,.47,.10,.28,.75):sub(paved,.12,.09,.36,.68);
      if(id===10)glassLandmark(m,tower,id);else utility(m,tower,74,id);
      shadow(tower.x,tower.z,tower.w,tower.d,id===10?64:74);
      utility(m,id===10?sub(paved,.08,.16,.31,.66):sub(paved,.58,.11,.32,.68),id===10?24:44,id+1,'garage');
      return true;
    }
    if(id===15){
      // A-side pocket square inside the original solid. Contrasts the
      // copper-cream station entry with the more corporate A tower.
      const yard=sub(paved,.11,.10,.77,.50);
      plantedCourt(m,yard,i+13);
      streetMarkets(m,sub(paved,.10,.63,.80,.31),i+4);
      return true;
    }
    if(id===8 || id===9 || id===20){
      const hall=sub(paved,.09,.14,.79,.67);
      utility(m,hall,id===8?28:21,id,'garage');
      shadow(hall.x,hall.z,hall.w,hall.d,28);
      if(id===8){
        // Ascender housings within the adjacent *solid lot*. The simulated
        // upper/lower routes remain the original links, not a new rope path.
        for(const t of [.20,.73]){
          const xx=paved.x+paved.w*t,zz=paved.z+paved.d*.86;
          m.box(xx-1,zz,2.1,2.1,y+4,26,'#cab073','metal');
          m.box(xx-2.5,zz-1.5,5.6,4.2,y+29.1,2.2,'#645e59','metal');
        }
      }
      return true;
    }
    if(id===0 || id===2 || id===3 || id===1){
      const high=z<775, highrise=sub(paved,.10,.12,.63,.28), shore=sub(paved,.22,.49,.48,.36);
      if(high){utility(m,highrise,48+Math.floor(hash(i,1)*24),i);utility(m,shore,34,i+2,'garage');}
      else {streetMarkets(m,{...highrise,w:paved.w*.78},i);streetMarkets(m,shore,i+2);}
      if((id===2||id===1))plantedCourt(m,sub(paved,.12,.41,.69,.09),i);
      shadow(highrise.x,highrise.z,highrise.w,highrise.d,high?51:25);
      return true;
    }
    if(id===16 || id===4 || id===18 || id===13) {
      if(id===13)plantedCourt(m,sub(paved,.12,.02,.74,.89),i);
      else {
        streetMarkets(m,sub(paved,.08,.06,.84,.61),i);
        plantedCourt(m,sub(paved,.06,.72,.88,.23),i);
      }
      return true;
    }
    if(Math.min(paved.w,paved.d)<28 || z>647)streetMarkets(m,paved,i);
    else {
      const q=inner(paved,Math.min(6,Math.min(paved.w,paved.d)*.11));
      utility(m,q,24+Math.floor(hash(i,9)*16),i,'garage');
      shadow(q.x,q.z,q.w,q.d,28);
    }
    return true;
  },
  scenery(m) {
    // Miniature railway is one deck below the scene, never across a player lane.
    const edge=1011;
    m.box(48,edge,370,22,-18,4.7,'#59626c','stone','#758483','stone');
    for(const dz of [edge+5,edge+16])m.box(55,dz,352,.81,-13.3,1.45,'#b59f83','metal');
    for(let i=0;i<38;i++)m.box(58+i*9.2,edge+3,1.64,15.6,-13.25,.77,'#504d59','wood');
    const train=(x,w)=>{
      m.bevel(x,edge+3.8,w,13.8,-11.95,7.15,1.7,'#9fbcc3','metal','#c4d3d0','metal');
      m.box(x+1.1,edge+17.5,w-2.3,.87,-10.45,1.2,'#468e82','metal');
      for(let i=0;i<5;i++)m.box(x+3+i*(w-7)/5,edge+17.76,4.7,.46,-8.63,2.1,'#4c6677','metal');
    };
    train(103,43);train(148,41);train(192,42);
  },
};
