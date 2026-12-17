import { blocks, hash, inner, plinth, rectLot, rise, rosette, routeInk, sandPits, stain, sub, tiledHouse } from './mapArtBKit.mjs';

// Monastic courtyards, dark timber eaves and whitewashed walls. The defining
// A tower, B gong cover and C garage terrace are anchored to Haven's local
// A Tower, B Gong Pillar and Garage Double Doors callouts.
const monastery={
  wall:'#dfc4a2',roof:'#683e49',trim:'#734c4e',
  windows:['#41424a','#694b4b','#4b5551','#95755c'],
};
const storeroom={
  wall:'#c7a982',roof:'#896458',trim:'#675254',
  windows:['#514b48','#615d50','#544746'],
};
const isWestLot=id=>[1,3,8,9,10,12,19,21].includes(id);

function ridge(m,r,i=0,storeys=2){
  if(r.w<13||r.d<12)return;
  const {x,z,w,d,y}=r, wide=w>=d;
  const h=Math.min(24,Math.max(12,Math.min(w,d)*.55));
  const body=sub(r,.08,.07,.84,.85);
  const cap=inner(r,.1);
  m.box(x,z,w,d,y,3.5,'#837867','stone','#968a72','stone');
  m.box(body.x,body.z,body.w,body.d,y+3.5,h,monastery.wall,'plaster','#dac2a0','stone');
  m.box(body.x-.35,body.z-.35,body.w+.7,body.d+.7,y+3.5+h*.63,2.12,'#884f46','wood');
  const front=z+d*.93;
  const n=Math.min(8,Math.max(2,Math.floor(body.w/8)));
  if(body.w>11 && body.d>7){
    for(let j=0;j<n;j++){
      const k=body.x+(j+.5)*body.w/n, dd=body.w/n *.55, yy=y+h*.50;
      m.face([k-dd*.5,yy-4,front],[k+dd*.5,yy-4,front],[k+dd*.5,yy+4,front],[k-dd*.5,yy+4,front],
        j%3?'#604a47':'#8c5e4d','wood');
      m.face([k-dd*.31,yy-3.25,front+.19],[k+dd*.31,yy-3.25,front+.19],[k+dd*.31,yy+3.05,front+.19],[k-dd*.31,yy+3.05,front+.19],'#4b5149','metal');
    }
  }
  let top=y+3.5+h;
  for(let tier=0;tier<storeys;tier++){
    const scale=tier===0?1:.60;
    const roof=sub(cap,(1-scale)/2,(1-scale)/2,scale,scale);
    const rf=Math.min(13,roof.d*.29,roof.w*.27);
    const collar=tier===0?1.6:4.0;
    m.box(roof.x,roof.z,roof.w,roof.d,top,collar,'#503f47','wood');
    m.roof(roof.x+.04,roof.z+.04,roof.w-.08,roof.d-.08,top+collar,rf,tier?'#854850':monastery.roof,wide?'x':'z',.28);
    top+=collar+rf*.70;
  }
  if(storeys>1){
    const scale=Math.min(3.1,Math.min(w,d)*.12),xx=x+w*.50,zz=z+d*.50;
    m.round(xx,zz,top+2,scale,scale*.49,4.1,'#b1946b','bronze','#dbb779','bronze',8);
  }
  m.solid(body.x,body.z,body.w,body.d,y,h+8.8+(storeys-1)*6.0);
}

function courtyard(m,r,seed=1){
  if(r.w<13||r.d<13)return;
  const {x,z,w,d,y}=r;
  m.box(x,z,w,d,y,2.0,'#867260','stone','#9d8c73','stone');
  const alongX=w>=d;
  const n=Math.min(4,1+Math.floor(Math.max(w,d)/42));
  for(let j=0;j<n;j++){
    const R=Math.min(10,Math.min(w,d)*.28,Math.max(w,d)/n*.22);
    const a=alongX?x+w*(j+.51)/n:x+w*.50,b=alongX?z+d*.50:z+d*(j+.47)/n;
    m.round(a,b,y+2.0,R*.68,R*.78,2.2,'#816b60','stone','#7c8661','stone',8);
    m.tree(a,b,y+4.2,R,j%2?'cypress':'olive',seed+j);
  }
}

function gong(m,r){
  const p=inner(r,1.4);
  ridge(m,p,258,2);
  const {x,z,w,d,y}=p, cx=x+w*.54, zz=z+d*.957, cy=y+15.5;
  const r0=Math.min(w*.18,9.2);
  const point=(a,R,lift)=>[cx+Math.cos(a)*R,cy+Math.sin(a)*R,zz+lift];
  for(let i=0;i<18;i++){
    const a=i*Math.PI/9,b=(i+1)*Math.PI/9;
    m.face(point(a,r0,0),point(b,r0,0),point(b,r0*.826,.6),point(a,r0*.826,.6),
      i%2?'#bd975f':'#e0bb80','bronze');
    m.face(point(a,r0*.826,.6),point(b,r0*.826,.6),[cx,cy,zz+.94],null,i%2?'#af8e61':'#dcb17b','bronze');
  }
}

function smallSheds(m,r,key){
  const count=Math.min(4,Math.max(1,Math.floor(Math.max(r.w,r.d)/54)));
  const wide=r.w>=r.d;
  for(let i=0;i<count;i++){
    const p=wide?sub(r,(i+.1)/count,.09,.78/count,.71):sub(r,.08,(i+.085)/count,.71,.79/count);
    if(p.w<7||p.d<7)continue;
    tiledHouse(m,p,i%3?monastery:storeroom,12+8.2*hash(key,i),key+i,{band:'#845a54',pitch:3.2+4.9*hash(key,i,8),hip:.28});
  }
}

export const havenArt={
  heightAt:(x,z)=>rise(x,z,[259,85,440,225,18.2,36,28])
       + rise(x,z,[335,401,553,563,10.4,39,38])
       + rise(x,z,[306,743,469,873,8.5,42,39])
       + rise(x,z,[430,575,640,691,6.6,37,30]),
  sun:{color:'#ffdfb5',intensity:2.3,sky:'#d9ddf5',ground:'#9d8589',ambient:1.53},
  sitePaint:{A:'#ab6559',B:'#a58755',C:'#627c6c'},
  base:{color:'#625c58',depth:75,capY:-21,
    outline:[[1,-4],[119,-26],[386,-24],[576,-13],[766,-21],[967,-30],[1021,51],[1019,241],[1011,397],[1026,641],[1017,833],[1001,987],[918,1013],[671,1025],[392,1018],[259,1002],[34,1018],[-28,936],[-19,736],[-24,512],[-23,319],[-29,166]],
  },
  ground(ctx,s){
    blocks(ctx,s,{base:'#ba9f7f',mortar:'#a98c71',faces:['#cdb591','#c3ab88','#c8af8c','#d1ba99','#b9a082'],w:29,d:15,seed:41});
    for(let i=0;i<22;i++){
      const A=hash(i,18,48)*s,B=hash(i,271,8)*s;
      stain(ctx,A,B,18+hash(i,36,79)*42,i%2?'#62504637':'#94825641');
    }
    ctx.fillStyle='#805e4d83';
    for(const [x,z,w,d] of [[289,112,56,55],[479,594,71,65],[314,844,75,47]]){
      for(let i=0;i<Math.ceil(d/3.2);i++)ctx.fillRect(x,z+i*3.2,w,i%3?.85:1.12);
    }
    routeInk(ctx,[[615,791],[584,805],[478,824],[435,845]],4.1,'#81545478');
    routeInk(ctx,[[586,177],[529,173],[476,172],[417,165]],2.65,'#7f655079');
    for(const [x,z,r] of [[586,507,17],[307,499,19],[357,888,19],[710,401,25]])rosette(ctx,x,z,r,'#86684f80',7);
    sandPits(ctx,s,81,1650,'#fff2d036','#7254462b');
  },
  lot(m,o){
    const {poly,i,x,z,w,d,y,shadow}=o,r={x,z,w,d,y};
    if(!rectLot(poly,x,z,w,d))return false;
    if(poly.kind!=='wall'){
      if(poly.id==='haven-b-pillar'){
        gong(m,r);shadow(x,z,w,d,32);return true;
      }
      const q=inner(r,.66);
      if(poly.id==='haven-c-box'){
        m.crate(q.x,q.z,q.w,q.d*.57,y,16.4,'#697f6d','metal');
        m.crate(q.x,q.z+q.d*.60,q.w,q.d*.40,y,11.7,'#7a8b74','metal');
        m.solid(q.x,q.z,q.w,q.d,y,14);
      } else {
        m.crate(q.x,q.z,q.w,q.d,y,8,i%2?'#947459':'#a78b66','wood');
        if(poly.blocksSight)m.solid(q.x,q.z,q.w,q.d,y,8);
      }
      return true;
    }
    plinth(m,r,-21,4.0,'#887865','#a08d76');
    const q={...inner(r,2.8),y:y+4};
    const id=Number(poly.id.slice('haven-void-'.length));
    if(id===5){
      const h=sub(q,.13,.09,.32,.80);
      ridge(m,h,i,2);shadow(h.x,h.z,h.w,h.d,43);
      smallSheds(m,sub(q,.50,.12,.42,.74),i+4);
      return true;
    }
    if(id===4||id===7||id===20||id===10){
      const p=sub(q,.10,.09,id===4?.36:.80,.63);
      ridge(m,p,i,i%2?2:1);shadow(p.x,p.z,p.w,p.d,31);
      if(id===4)smallSheds(m,sub(q,.53,.10,.38,.76),i+1);
      if(q.d>65)courtyard(m,sub(q,.10,.77,.81,.19),i);
      return true;
    }
    if(id===0||id===1||id===2||id===3){
      const tower=sub(q,.11,.11,.55,.29);
      ridge(m,tower,i,2);shadow(tower.x,tower.z,tower.w,tower.d,40);
      smallSheds(m,sub(q,.27,.48,.59,.34),i+5);
      courtyard(m,sub(q,.12,.48,.13,.33),i);
      return true;
    }
    if(isWestLot(id)&&Math.min(q.w,q.d)>25)courtyard(m,sub(q,.10,.20,.77,.62),i);
    else if(q.w>14 && q.d>14)smallSheds(m,q,i);
    else m.bevel(q.x,q.z,q.w,q.d,q.y,6.4,1.25,'#8a7268','stone','#c6b496','stone');
    return true;
  },
  scenery(m){
    for(let i=0;i<4;i++){
      m.bevel(65+67*i,951+11*i,65,39,-26-i*.7,7.5,2.2,'#766a66','cliff','#948a75','stone');
    }
    m.box(461,993,327,22,-18,4.8,'#8f7864','stone','#a99a83','stone');
  }
};
