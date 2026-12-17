import { blocks, hash, inner, plinth, rectLot, rise, rosette, routeInk, sandPits, stain, sub } from './mapArtBKit.mjs';

// Dravidian rock-cut terraces in Riot's Lotus development article inform the
// decorative language, but only these existing colliders get raised geometry.
// The B pillars and C mound are the actual simulated covers.
const ashlar='#a9a085', plinthFace='#6e725c',dark='#686d58',moss='#6f8059',gold='#a09770';

function stepShrine(m,r,levels=3,i=0){
  if(r.w<9||r.d<8)return;
  const {x,z,w,d,y}=r,centX=x+w*.5,centZ=z+d*.5;
  m.bevel(x,z,w,d,y,3.5,1.0,plinthFace,'stone',ashlar,'stone');
  const depth=Math.min(w,d), body=Math.min(26,Math.max(9,depth*.53));
  const core=sub(r,.09,.10,.82,.80);
  m.box(core.x,core.z,core.w,core.d,y+3.5,body,ashlar,'stone','#aea180','stone');
  const columns=Math.min(6,Math.max(2,Math.floor(core.w/8.6)));
  for(let j=0;j<columns;j++){
    const dx=core.w/columns,cx=core.x+(j+.5)*dx;
    const radius=Math.min(2.35,dx*.23);
    m.round(cx,core.z+core.d+.15,y+3.7,radius,radius*.86,body*.85,j%2?'#aa9e7d':'#958d72','stone',ashlar,'stone',8,.78);
    m.round(cx,core.z+core.d+.15,y+3.6+body*.83,radius*1.26,radius*.88,1.95,gold,'stone',ashlar,'stone',8,.76);
  }
  const top=y+3.5+body;
  for(let step=0;step<levels;step++){
    const u=step/levels,k=1-u*.67;
    const W=w*k,D=d*k,H=3.6+depth*.048*(1-u),L=top+step*(3.6+depth*.046);
    const a=centX-W*.5,b=centZ-D*.5;
    m.box(a,b,W,D,L,1.0,step===0?dark:'#878268','stone');
    m.bevel(a,b,W,D,L+1,H-1,Math.min(2.05,D*.09),step%2?'#a79c80':'#b0a78d','stone',
      step%2?moss:'#a99e7f','stone');
    // Chips on cap: fine low blocks interrupt the perfectly straight ruin edge.
    const n=Math.min(5,Math.max(1,Math.round(W/11)));
    for(let j=0;j<n;j++){
      const t=1+j*(W-4)/n;
      if(hash(j,step,i)<.53 && W>12)m.box(a+t,b+D*.79,Math.min(4.7,W*.12),D*.19,L+H,1.2,moss,'cliff');
    }
  }
  m.solid(x,z,w,d,y,3.5+body+levels*3.1);
}

function carvedDoor(m,r,zOnBack=false){
  if(r.w<13||r.d<9)return;
  const {x,w,z,d,y}=r,zz=zOnBack?z+d-2.0:z+d*.88;
  const body=Math.min(26,Math.max(9,Math.min(w,d)*.53));
  const r0=Math.min(body*.46,w*.33),cx=x+w*.5,cy=y+r0+2.2;
  const face=(a,radius,dz)=>[cx+Math.cos(a)*radius,cy+Math.sin(a)*radius,zz+dz];
  // Radial seams on a carved gate facade; it is **not** a new stateful
  // obstacle, and its stone remains inside the bordering blocked lot.
  for(let i=0;i<18;i++){
    const a=i*Math.PI/9,b=(i+1)*Math.PI/9,dry=i%3?0.23:.46;
    m.face(face(a,r0,0.0),face(b,r0,0.0),face(b,r0*.73,.42),face(a,r0*.73,.42),i%2?'#878266':'#ac9e83','stone',dry);
    m.face(face(a,r0*.69,.37),face(b,r0*.69,.37),[cx,cy,zz+.41],null,i%5===0?'#9f9474':'#746f5a','stone');
  }
}

function petals(m,x,z,y,r){
  m.round(x,z,y,r*.49,r*.38,2.1,'#617952','bronze','#879465','stone',12);
  for(let i=0;i<8;i++){
    const a=i*Math.PI/4,fx=Math.cos(a),fz=Math.sin(a),l=r*(i%2?.83:1);
    const point=(d,q,h)=>[x+fx*d*l-fz*q*l,y+h*l,z+fz*d*l+fx*q*l];
    const base=point(.14,0,.08),left=point(.57,.29,.22),right=point(.57,-.29,.23),crease=point(.56,0,.48),tip=point(1.02,0,.35);
    m.face(base,left,crease,null,'#da9fa9','plaster');
    m.face(crease,left,tip,null,'#b9738c','plaster');
    m.face(base,crease,right,null,'#efc6ba','plaster');
    m.face(crease,tip,right,null,'#cf94a6','plaster');
  }
  m.round(x,z,y+2.1,r*.21,r*.16,r*.58,'#b5a273','bronze','#d4be83','bronze',10);
}

function retaining(m,r,i){
  const {x,z,w,d,y}=r;
  const h=Math.min(17,Math.max(5,w*.11,d*.10));
  m.bevel(x,z,w,d,y,h,2.3,'#888a72','stone',i%2?'#809170':'#9c9f7c','stone');
  const caps=Math.min(8,Math.max(1,Math.round(Math.max(w,d)/28)));
  for(let j=0;j<caps;j++){
    if(hash(j,i,31)<.54)continue;
    const b=w>d?sub(r,(j+.1)/caps,.12,.65/caps,.55):sub(r,.12,(j+.1)/caps,.60,.64/caps);
    m.round(b.x+b.w*.5,b.z+b.d*.5,y+h,Math.min(b.w,b.d)*.45,Math.min(b.w,b.d)*.24,3.0+6.0*hash(i,j),
      j%2?'#77875f':'#948d70','cliff',moss,'stone',6,.87);
  }
}

function waterTerrace(m,r){
  const {x,z,w,d,y}=r;
  const H=Math.min(24,d*.54), W=w*.45, A=x+(w-W)/2;
  m.bevel(x,z,w,d,y,4.4,1.7,'#798475','stone','#637e73','stone');
  m.box(A,z+d*.07,W,d*.35,y+4.4,H,'#817e68','stone');
  m.box(A-1.6,z+d*.084,W+3.2,d*.402,y+4.4+H,2.5,'#687768','stone','#638a84','stone');
  const high=z+d*.465, low=z+d*.77;
  for(let i=0;i<8;i++){
    const a=A+W*i/8,b=A+W*(i+1)/8;
    m.face([a,y+5,low],[b,y+5,low],[b,y+H+5.6,high],[a,y+H+5.6,high],i%2?'#7faca5':'#a4cbc0','metal');
  }
  for(const t of [.05,.78]){
    m.box(x+w*t,z+d*.62,w*.16,d*.29,y+4.4,2.6,'#919680','stone','#809a7c','cliff');
  }
  m.solid(A,z+d*.07,W,d*.73,y,5+H);
}

export const lotusArt={
  heightAt:(x,z)=>rise(x,z,[714,168,928,353,19.0,49,39])
      + rise(x,z,[370,291,580,416,14.2,42,41])
      + rise(x,z,[610,466,899,638,6.8,67,38])
      + rise(x,z,[54,328,215,543,-5.5,44,46]),
  sun:{color:'#fff0c8',intensity:2.31,sky:'#d0e7cd',ground:'#84967c',ambient:1.51},
  base:{color:'#596c55',depth:81,capY:-24,
    outline:[[8,-10],[217,-23],[428,-29],[636,-18],[796,-26],[970,-17],[1009,44],[1024,215],[1018,410],[1022,625],[1015,817],[997,984],[966,1007],[769,1021],[520,1008],[273,1028],[69,1008],[-21,979],[-36,800],[-16,642],[-21,490],[-36,304],[-24,149]],
  },
  sitePaint:{A:'#997452',B:'#998263',C:'#5f877a'},
  ground(ctx,s){
    blocks(ctx,s,{base:'#b0af90',mortar:'#8e9176',faces:['#c0b89d','#b8b298','#b5ae94','#c1b8a1','#bdb79b'],w:23,d:16,seed:9});
    for(let i=0;i<34;i++){
      const x=hash(i,91,17)*s,z=hash(i,62,91)*s,r=6+37*hash(i,20,6);
      stain(ctx,x,z,r,i%2?'#4c754c37':'#67896947');
    }
    routeInk(ctx,[[321,611],[331,560],[410,533],[488,540]],2.5,'#b9995c94');
    routeInk(ctx,[[688,601],[758,562],[821,526],[860,481]],3.4,'#8c765780');
    for(const [x,z,r,petals] of [[492,506,26,8],[328,565,18,6],[828,513,14,8],[304,430,20,8],[805,240,22,9]])
      rosette(ctx,x,z,r,'#736f527e',petals);
    sandPits(ctx,s,71,2310,'#f3edd23f','#465c433d');
  },
  lot(m,{poly,i,x,z,w,d,y,shadow}){
    const r={x,z,w,d,y};
    if(!rectLot(poly,x,z,w,d))return false;
    if(poly.kind!=='wall'){
      const q=inner(r,.65),cx=x+w*.5,cz=z+d*.5;
      if(poly.id.includes('mound-rock')){
        m.round(cx,cz,y,Math.min(w,d)*.48,Math.min(w,d)*.32,13.3,'#8a8871','cliff',moss,'stone',7);
        m.round(cx+1.8,cz-2.8,y+13.3,Math.min(w,d)*.31,Math.min(w,d)*.17,7.5,'#939278','cliff','#7f8a61','cliff',7);
        m.solid(q.x,q.z,q.w,q.d,y,15);
      } else if(poly.id.includes('pillar')){
        const W=Math.min(w,d);
        m.box(q.x,q.z,q.w,q.d,y,2.1,dark,'stone');
        m.round(cx,cz,y+2,W*.408,W*.34,14.6,ashlar,'stone','#b6aa89','stone',8);
        m.round(cx,cz,y+16.5,W*.45,W*.33,2.9,gold,'stone',moss,'stone',8);
        m.solid(q.x,q.z,q.w,q.d,y,18);
      } else if(poly.id==='lotus-a-hut'){
        stepShrine(m,q,2,i);
        shadow(q.x,q.z,q.w,q.d,23);
      } else {
        m.crate(q.x,q.z,q.w,q.d,y,7.1,i%2?'#8c9776':'#9a8e72','stone');
        if(poly.blocksSight)m.solid(q.x,q.z,q.w,q.d,y,7.1);
      }
      return true;
    }
    plinth(m,r,-24,4.2,'#727965','#8c9475');
    const q={...inner(r,2.65),y:y+4.2};
    const id=Number(poly.id.slice('lotus-void-'.length));
    if(id===16){
      const p=sub(q,.22,.06,.55,.82);
      stepShrine(m,p,4,i);shadow(p.x,p.z,p.w,p.d,37);
      retaining(m,sub(q,.052,.28,.13,.52),i+1);
      retaining(m,sub(q,.813,.21,.13,.63),i+2);
      const depth=Math.min(p.w,p.d), capH=3.5+Math.min(26,Math.max(9,depth*.53))+3*(3.6+depth*.046)+3.8;
      petals(m,p.x+p.w*.5,p.z+p.d*.5,p.y+capH,Math.min(13,p.d*.44));
      return true;
    }
    if(id===18){
      waterTerrace(m,inner(q,2.2));
      return true;
    }
    if(id===6||id===14||id===10||id===17||id===11||id===19){
      const p=id===6?sub(q,.18,.12,.70,.63):sub(q,.08,.10,.84,.74);
      stepShrine(m,p,id===6?4:2,i);
      if(id===10||id===11||id===14)carvedDoor(m,p,true);
      shadow(p.x,p.z,p.w,p.d,id===6?39:25);
      return true;
    }
    if(id===0||id===1||id===2||id===3||id===4){
      const n=id===0||id===1||id===4?4:2;
      const wide=q.w>q.d;
      for(let j=0;j<n;j++){
        const p=wide?sub(q,(j+.12)/n,.19,.72/n,.53):sub(q,.11,(j+.12)/n,.73,.72/n);
        if(j%3===1||id===1){
          retaining(m,p,i+j);
          const size=Math.min(p.w,p.d)*.16;
          if(size>=7){
            m.tree(p.x+p.w*.16+p.w*.40,p.z+p.d*.43,p.y+16,size,'olive',i+j);
            if(p.w>57)m.tree(p.x+p.w*.73,p.z+p.d*.50,p.y+16,size*.91,'olive',i+j+7);
          }
        } else {
          stepShrine(m,p,2+j%2,i+j);shadow(p.x,p.z,p.w,p.d,31);
        }
      }
      return true;
    }
    if(Math.min(q.w,q.d)>=48&&i%2){stepShrine(m,inner(q,6),2,i);}
    else retaining(m,q,i);
    return true;
  },
  scenery(m){
    // Worn foundation terraces and water ribbons below the walk plane.
    for(let i=0;i<3;i++) {
      m.bevel(-19-i*8,355+i*38,39,113,-28-6*i,8.6,3.6,'#526a5b','cliff','#688878','stone');
    }
    m.box(-22,389,25,131,-22,1.0,'#69988c','bronze','#75aaa1','metal');
    for(let i=0;i<5;i++)m.box(-21+i*5.13,397,1.3,113,-20.95,.56,'#93bbb0','metal');
    for(let i=0;i<4;i++)m.round(848+37*i,1002,-30,14+2*i,9+2*i,9.2,moss,'cliff','#849475','stone',7);
  },
};
