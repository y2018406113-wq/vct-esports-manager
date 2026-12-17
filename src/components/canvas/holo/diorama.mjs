import * as T from './vendor/three.module.js';

// Ground, facade, top, deep trim, second roof, unwalkable surface, plant paint, shadow, sky.
// Geometry and colour come exclusively from the match layout and this local palette.
const palette=(floor,wall,roof,trim,accent,voids,paint,shadow,sky)=>({
  floor,wall,roof,trim,accent,voids,paint,shadow,sky,
});
export const themes={
  abyss:    palette('#becdda','#76889e','#617892','#244461','#62c5d2','#264563','#007e93','#132954','#c2e1ff'),
  ascent:   palette('#e6d6ba','#efb788','#ce6948','#754741','#f2be80','#4496a9','#008687','#2d416b','#dbebff'),
  bind:     palette('#f2cf92','#d68650','#de9a61','#804c3f','#28827e','#b5724e','#ba4e38','#593247','#ffe2c5'),
  breeze:   palette('#f5dfb1','#d9a379','#428e8b','#295b70','#ed8156','#40b5b4','#d84e38','#254a62','#c9f5ed'),
  corrode:  palette('#d3bf9f','#aa6b56','#80483d','#403c43','#81a489','#58675c','#ca632d','#492e42','#e4e8d9'),
  fracture: palette('#d4cea8','#89916c','#426a58','#334945','#d8a348','#354f48','#b24b23','#254242','#d2edca'),
  haven:    palette('#e3c8a1','#c7946d','#653e49','#40314a','#de984b','#759574','#bb472a','#3b2e54','#eaddff'),
  icebox:   palette('#e3f6ff','#98bdd5','#6585a5','#3c5c83','#ffae4d','#629cbc','#2675c0','#173876','#d4ebff'),
  lotus:    palette('#cdc7a7','#ada679','#697f4d','#354a43','#c8838b','#617e6f','#986240','#243e40','#e5f1cf'),
  pearl:    palette('#dbe5dd','#8ba7b9','#37638b','#264968','#de906b','#36718c','#3e58ae','#223d72','#bedcff'),
  split:    palette('#bac8da','#a3a8c4','#4d5c80','#303754','#42c8c4','#4f5679','#b33870','#2e2059','#cedcff'),
  summit:   palette('#d6d9d0','#a2958b','#587879','#354555','#cb6754','#717e91','#1a7685','#354151','#d3ecff'),
  sunset:   palette('#efbd99','#ce7760','#994e70','#553158','#fbb06e','#84567b','#af3364','#4f1a61','#ffd4ee'),
};

const tau=Math.PI*2;
const tint=(hex,factor)=>new T.Color(hex).multiplyScalar(factor);
const corners=(left,north,w,d,y)=>[
  [left,y,north],[left,y,north+d],[left+w,y,north+d],[left+w,y,north],
];

// A whole block (roof, windows, planting, crates) is a single static draw. A cheap
// box stays separate for POV cutaway/labels, so ray tests never walk roof details.
function blockMesh(material,space) {
  const vertices=[], colors=[];
  const cache=new Map();
  function face(a,b,c,d,color) {
    let rgb=cache.get(color);
    if(!rgb){rgb=new T.Color(color);cache.set(color,rgb)}
    for(const p of d?[a,b,c,a,c,d]:[a,b,c]){
      vertices.push(p[0]-space/2,p[1],p[2]-space/2);
      colors.push(rgb.r,rgb.g,rgb.b);
    }
  }
  function shell(low,high,side,cap){
    for(let i=0;i<low.length;i++){
      const j=(i+1)%low.length;
      face(low[i],low[j],high[j],high[i],side);
    }
    for(let i=2;i<high.length;i++)face(high[0],high[i-1],high[i],null,cap);
  }
  function box(x,z,w,d,y,h,side,cap=side,inset=0){
    if(w<=0 || d<=0)return;
    shell(corners(x,z,w,d,y),corners(x+inset,z+inset,w-2*inset,d-2*inset,y+h),side,cap);
  }
  function round(x,z,y,r,R,h,side,cap=side,sides=8) {
    const ring=(radius,lift)=>Array.from({length:sides},(_,i)=>[
      x+Math.sin(i*tau/sides)*radius,lift,z+Math.cos(i*tau/sides)*radius,
    ]);
    shell(ring(r,y),ring(R,y+h),side,cap);
  }
  function finish(x,z,w,d,h){
    const geometry=new T.BufferGeometry();
    geometry.setAttribute('position',new T.Float32BufferAttribute(vertices,3));
    geometry.setAttribute('color',new T.Float32BufferAttribute(colors,3));
    geometry.computeVertexNormals();
    const group=new T.Group(),mesh=new T.Mesh(geometry,material);
    mesh.castShadow=mesh.receiveShadow=true;
    group.add(mesh);
    if(w){
      const proxy=new T.Mesh(new T.BoxGeometry(w,h,d),material);
      proxy.position.set(x+(w-space)/2,h*.5,z+(d-space)/2);
      proxy.visible=false;
      proxy.userData.holoSolid=true;
      group.add(proxy);
    }else mesh.userData.holoSolid=true;
    return group;
  }
  return {face,box,round,shell,finish};
}

function tree({box,round,face},id,x,z,y,r,i) {
  const trunk='#77503d';
  box(x-1.5,z-1.5,3,3,y,r,trunk);
  if(id==='bind'){
    for(let j=0;j<8;j++){
      const a=j*tau/8+i, fx=Math.sin(a), fz=Math.cos(a), k=r*(j%2?.9:1.15);
      const base=[x,y+r,z], tip=[x+fx*k,y+r*.62,z+fz*k], mid=y+1.21*r;
      const left=[x+k*(fx*.57-fz*.23),mid,z+k*(fz*.57+fx*.23)];
      const right=[x+k*(fx*.57+fz*.23),mid,z+k*(fz*.57-fx*.23)];
      face(base,left,tip,right,j%2?'#478251':'#71ad64');
    }
  }else if(id==='ascent'&&i%3){
    round(x,z,y+r*.48,r*.54,r*.38,r*1.4,'#35684a');
    round(x,z,y+r*1.88,r*.38,.15,r*.83,'#46865f');
  }else{
    const pink=id==='split'&&i%2;
    round(x,z,y+r*.48,r*.56,r,r*.68,pink?'#b84d78':'#2c7151');
    round(x,z,y+r*1.16,r,r*.58,r*.73,pink?'#ec80a0':'#4a9b61',pink?'#ffb5c1':'#89bb67');
  }
}

function container({box},x,z,w,d,y,h,color,wood=false){
  const rail=wood?'#94603b':'#394854', edge=Math.min(1.8,w*.13,d*.13);
  box(x,z,w,d,y,h,rail);
  box(x+edge,z+edge,w-edge*2,d-edge*2,y+h,.7,color);
  const n=Math.min(10,Math.floor(w/5));
  for(let k=1;k<n;k++)box(x+w*k/n-.56,z+edge,1.12,d-edge*2,y+h+.7,.62,tint(color,wood?.6:1.34));
  if(w>9&&d>9){
    for(const a of [.07,.83])box(x+w*a,z+d-.3,w*.1,.3,y+1,h-1,color);
    box(x+w*.17,z+d-.3,w*.66,.3,y+1,h-1,tint(color,.78));
  }
}

function flatRoof(m,p,x,z,w,d,y,i,id) {
  const {box,round}=m;
  const rim=id==='bind'?'#ffcf89':'#cbd6e6', depth=Math.min(3,w/6,d/6);
  box(x,z,w,d,y,2,p.trim,rim);
  box(x+depth,z+depth,w-depth*2,d-depth*2,y+2,.6,p.trim,tint(p.roof,i%2?.86:1.12));
  if(w<27 || d<27)return;
  if(id==='bind' && i%4===0 && Math.min(w,d)>52){
    const cx=x+w*.5,cz=z+d*.5,r=Math.min(w,d)*.31;
    round(cx,cz,y+2.6,r,r,5,'#fff0c0',p.accent,12);
    round(cx,cz,y+7.6,r,r*.83,r*.44,p.accent,p.accent,12);
    round(cx,cz,y+7.6+r*.44,r*.83,1,r*.38,'#419b92',p.accent,12);
    round(cx,cz,y+7.6+r*.82,1.2,.7,6,'#efb954');
    return;
  }
  if(i%5===1 || i%5===2){
    const u=x+w*.19,v=z+d*.16, a=Math.min(30,w*.45),b=Math.min(23,d*.47);
    box(u,v,a,b,y+2.6,6,p.trim,rim,1);
    for(let k=1;k<5;k++)box(u+3,v+k*b/5,a-6,1.4,y+8.6,.44,p.trim);
    if(w>66)box(x+w*.72,z+d*.19,5,d*.6,y+2.6,3,p.trim,p.accent);
  }else if(i%5===3){
    container(m,x+w*.18,z+d*.24,w*.56,d*.25,y+2.6,6,id==='split'?'#cf7799':'#e67b33');
    container(m,x+w*.26,z+d*.54,w*.56,d*.25,y+2.6,9,p.accent);
  }else{
    box(x+w*.22,z+d*.22,w*.53,d*.54,y+2.6,5,p.wall,rim,1.2);
    box(x+w*.26,z+d*.26,w*.45,d*.46,y+7.6,.5,p.trim,i%2?p.trim:p.accent);
  }
}

function tiledRoof(m,p,x,z,w,d,y,i) {
  const shade=i%4===0?'#af503a':i%3===0?'#e78a51':p.roof;
  m.box(x,z,w,d,y,2.3,p.trim,'#f9c091');
  const h=Math.min(14,w*.3,d*.29), ridge=Math.max(1,Math.min(w,d)*.39);
  m.shell(corners(x,z,w,d,y+2.3),
    corners(x+ridge,z+ridge,w-ridge*2,d-ridge*2,y+2.3+h),shade,tint(shade,1.18));
  if(w>45&&d>38&&i%2===0){
    m.box(x+w*.3,z+d*.24,7,7,y+3,h+4,'#f2b779');
    m.box(x+w*.3-1,z+d*.24-1,9,9,y+7+h,1.8,p.trim);
  }
}

// Give the longest outside blocks a landmark instead of rows of repeated roofs.
// All details are expressed relative to their source rectangle; narrow lots skip them.
function quay(m,p,x,z,w,d,y) {
  const {box}=m;
  box(x,z,w,d,y,1,p.trim,p.voids);
  const pier=Math.min(60,d*.31);
  box(x,z,w,pier,y+1,5,p.trim,'#ba966f');
  for(let dx=6;dx<w;dx+=9)box(x+dx,z,1.4,pier,y+6,.4,'#936c54');
  for(let dx=24;dx<w-58;dx+=127){
    box(x+dx,z+pier,22,d*.38,y+1,5,p.trim,'#d7a575');
    for(let j=0;j<dx%4;j++){
      const cx=x+dx+34+j*11,cz=z+17+16*(j%2);
      container(m,cx,cz,10,11,y+6,7,'#d7a369',true);
    }
    for(let j=0;j<4;j++)m.round(x+dx+(j%2)*21,z+pier+Math.floor(j/2)*d*.37,y+1,2,2,9,p.trim);
    if(dx+102>w||dx%3===1)continue;
    const a=x+dx+45,b=z+pier+d*.12;
    box(a,b,21,56,y+1,3,'#193645','#fff0c9',-1);
    box(a+3,b+7,15,24,y+4,5,'#c46f42','#feecd0');
    box(a+4,b+34,13,15,y+4,1,p.trim,'#397792');
  }
  for(let j=0;j<72;j++){
    const a=x+((j*37.1)%(w-24)),b=z+pier+((j*113.1)%(d-pier-3));
    box(a,b,5+j%19,1.6,y+1,.25,j%2?'#59afba':'#348798');
  }
}

function campanile(m,p,x,z,w,d,y) {
  const {box}=m,cx=x+w*.37,cz=z+d*.39;
  box(x,z,w,d,y,1,p.trim,'#b78e68');
  box(cx-37,cz-37,74,74,y+1,7,p.trim,'#e7ceb3',5);
  box(cx-23,cz-23,46,46,y+8,55,'#d68b61','#e8aa6c',3);
  box(cx-25,cz-25,50,50,y+63,5,p.trim,'#fbd390');
  box(cx-20,cz-20,40,40,y+68,18,'#ffe6b5');
  for(let i=-1;i<=1;i++){
    box(cx+i*11-3,cz+20,6,.4,y+69,14,p.trim);
    box(cx-20.4,cz+i*11-3,.4,6,y+69,14,p.trim);
  }
  box(cx-26,cz-26,52,52,y+86,5,p.trim,'#edc791');
  box(cx-24,cz-24,48,48,y+91,38,'#388d83','#8dca9c',22);
  box(cx-1,cz-1,2,2,y+129,12,'#ffbf55');
  for(let i=0;i<5;i++)tree(m,'ascent',x+w-19,z+d*(.15+.16*i),y+1,14,i+1);
  for(let i=0;i<4;i++)tree(m,'ascent',x+w*(.13+.18*i),z+d-23,y+1,12,i+1);
  m.round(x+w*.57,z+d*.67,y+1,23,23,4,p.trim,'#edcfa7',12);
  m.round(x+w*.57,z+d*.67,y+5,19,19,.7,p.trim,p.voids,12);
}

function sandstone(m,p,x,z,w,d,y,i) {
  m.box(x,z,w,d,y,1,p.trim,'#ce8952');
  const r=Math.min(w,d);
  for(let j=0;j<5;j++){
    const a=x+w*(.26+.12*j),b=z+d*(.5+.19*Math.sin(j*2+i));
    const size=r*(.19+(j%3)*.026),h=7+(i+j)%4*5;
    m.round(a,b,y+1,size,size*.84,h,'#a75a3e','#e4a464',7);
    m.round(a,b,y+1+h,size*.69,size*.66,h*.6,'#c27243','#f3ba77',7);
  }
  for(let j=0;j<4;j++)tree(m,'bind',x+w*(.13+j*.22),z+d*.83,y+1,Math.min(w,d)*.101,j);
}

function train(m,p,x,z,w,d,y) {
  const {box}=m;
  const a=x+w*.28, b=z+12;
  box(x,z,w,d,y,1,p.trim,'#465573');
  box(a-12,b,55,d-24,y+1,11,p.trim,'#8a97af');
  for(const offset of [-10,2,28,40])box(a+offset,b,2,d-24,y+12,2,p.trim,'#b0c3cf');
  const length=(d-68)/4;
  for(let i=0;i<4;i++){
    const zz=b+18+i*length;
    box(a,zz,31,length-4,y+14,12,'#223854','#dfe9ec');
    box(a,zz,31,length-4,y+14,3.5,p.accent);
    box(a,zz,31,length-4,y+26,4,'#d7e8e8','#f2f5ee',2);
    box(a+6,zz+9,19,13,y+30,2,p.trim,'#8290a7');
    box(a+6,zz+length-28,19,13,y+30,2,p.trim,'#8290a7');
    for(let j=0;j<4;j++)box(a-.1,zz+6+j*length/5,1,2,y+17,10,'#bbe1ea');
  }
  for(let j=0;j<7;j++)tree(m,'split',x+w*.78,z+d*(.1+.13*j),y+1,13+j%3,j+1);
}

function outsideLot(m,p,poly,x,z,w,d,h){
  switch(poly.id){
    case 'ascent-void-0':
      if(w>380&&d>160){quay(m,p,x,z,w,d,h);return true}
      break;
    case 'ascent-void-3':
      if(w>195&&d>195){campanile(m,p,x,z,w,d,h);return true}
      break;
    case 'bind-void-2': case 'bind-void-4':
      if(Math.min(w,d)>135){sandstone(m,p,x,z,w,d,h,Math.round(w));return true}
      break;
    case 'split-void-0':
      if(w>160&&d>340){train(m,p,x,z,w,d,h);return true}
      break;
  }
  return false;
}

function neighbourhood(m,p,id,x,z,w,d,h,index,shadow) {
  const {box}=m;
  // Subdivide only the inside of the original wall. The stepped roof setback
  // increases with height so the painted path and pawns stay in front.
  const nx=Math.max(1,Math.round(w/93)), nz=Math.max(1,Math.round(d/89));
  const dx=w/nx, dz=d/nz;
  for(let u=0;u<nx;u++)for(let v=0;v<nz;v++){
    const i=((index+1)*73856093 ^ (u+2)*19349663 ^ (v+1)*83492791)>>>0;
    const ox=x+u*dx,oz=z+v*dz;
    if(Math.min(dx,dz)<24)continue;
    if(i%6===3 && dx>60 && dz>60){
      box(ox+7,oz+7,dx-14,dz-14,h,1,p.trim,id==='bind'?'#c29965':'#599166');
      for(let j=0;j<4;j++)tree(m,id,ox+dx*(.28+.43*(j%2)),oz+dz*(.29+.4*(j>>1)),h+1,Math.min(15,dx*.2,dz*.2),i+j);
      continue;
    }
    const lawn=i%4===0 && dx>58 && dz>58;
    const margin=Math.min(4+i%6,dx*.16,dz*.16);
    const a=ox+margin, b=oz+margin;
    const ww=dx-2*margin, dd=dz-2*margin-(lawn?19:0);
    const edge=ox<110||oz<110||ox+dx>890||oz+dz>890;
    const roofH=h+8+i%13+(edge?(id==='split'?i%44:i%22):0);
    const wall=tint(p.wall,.79+(i%4)*.11);
    box(a,b,ww,dd,h,roofH-h,wall);
    shadow(a,b,ww,dd,roofH+(id==='ascent'?7:2));
    if(id==='split'){
      for(let k=5.5;k<roofH-h;k+=8)box(a-.05,b-.05,ww+.1,dd+.1,roofH-k,3.1,p.trim);
      box(a+ww*.14,b+dd,ww*.5,.22,roofH-5.1,1.3,i%2?p.accent:'#ffaaca');
    }else for(let j=0;j<Math.floor(ww/19);j++){
      const left=a+ww*.5+(j-(Math.floor(ww/19)-1)*.5)*18-3.5;
      box(left,b+dd,7,.25,roofH-6,4.8,id==='ascent'?'#23615b':'#683b32');
    }
    if(id==='ascent')tiledRoof(m,p,a,b,ww,dd,roofH,i);
    else flatRoof(m,p,a,b,ww,dd,roofH,i,id);
    if(lawn)for(let j=0;j<3;j++)tree(m,id,a+ww*(.19+j*.31),oz+dz-14,h,10,i+j);
  }
}

export function modelBlock(map,poly,index,material,shadow) {
  const {id,coordinateSpace:space}=map, p=themes[id], m=blockMesh(material,space);
  const {x,y:z}=poly.points[0], w=poly.points[2].x-x, d=poly.points[2].y-z;
  const feature=id==='ascent'||id==='bind'||id==='split';
  const wall=poly.kind==='wall';
  const h=wall?(feature?14:18+index%4*2):poly.kind==='box'?10:18;
  if(w<=0||d<=0 || poly.points.length!==4 || poly.points[1].y!==z || poly.points[3].x!==x){
    // Haven A's slanted cover must not be widened into a bounding rectangle.
    const at=height=>poly.points.map(p=>[p.x,height,p.y]).reverse();
    m.shell(at(0),at(h),p.trim,p.accent);
    shadow(x,z,w,d,h,poly.points);
    return m.finish();
  }
  shadow(x,z,w,d,h);
  if(wall){
    m.box(x,z,w,d,-10,h+8,p.trim);
    m.box(x,z,w,d,h-2,2,p.wall,feature?tint(p.trim,1.12):p.wall);
    if(feature&&outsideLot(m,p,poly,x,z,w,d,h))return m.finish(x,z,w,d,h+18);
    if(feature)neighbourhood(m,p,id,x,z,w,d,h,index,shadow);
    else{
      const pad=Math.min(3,w/5,d/5);
      m.box(x+pad,z+pad,w-2*pad,d-2*pad,h,2.5,p.trim,tint(p.roof,.85+(index%5)*.08));
    }
  }else if(feature){
    if(poly.kind==='box'){
      container(m,x,z,w,d,0,h,'#d69e5f',true);
    }else{
      const cargo=id==='bind'?(poly.id.endsWith('truck')?'#ef842b':'#35a281'):id==='split'?'#42cbce':'#5e9c71';
      if(d>26){
        container(m,x,z,w,d*.49,0,h,cargo);
        container(m,x,z+d*.51,w,d*.49,0,h*.72,'#eb742c');
      }else container(m,x,z,w,d,0,h,cargo);
    }
  }else m.box(x,z,w,d,0,h,p.trim,p.accent,Math.min(1.8,w*.15,d*.15));
  return m.finish(x,z,w,d,h+(feature&&wall?18:1));
}
