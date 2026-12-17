import * as T from './vendor/three.module.js';

export function rand(seed) {
  let n=seed;
  return () => {
    n = (Math.imul(n,1664525)+1013904223) | 0;
    return (n>>>0)*2.3283064365386963e-10;
  };
}
const TILE=256, COUNT=4;
export const tex={ plaster:0, terracotta:1, stone:2, wood:3, metal:4, cloth:5, cliff:6, bronze:7, vino:8, forno:9, mercato:10, darsena:11 };
const palette=['#ddd1bc','#d79884','#d7cab4','#b8a391','#c0c8bf','#efe0c2','#a2aaae','#9d9a84','#eee4c4','#eee4c4','#eee4c4','#eee4c4'];
const WASH=['#513a35','#672b28','#5d5047','#312725','#253b38','#4c4131','#495258','#352d28','#352d28','#352d28','#352d28','#352d28'];

export function mappedUv(slot,u,v){
  const px=slot%COUNT*TILE, py=Math.floor(slot/COUNT)*TILE;
  return [(px+3+u*(TILE-6))/(TILE*COUNT),1-(py+3+(1-v)*(TILE-6))/(TILE*3)];
}
function crisp(c,x,z,w,d,light,shadow,tone){
  c.fillStyle=shadow;c.fillRect(x,z,w,d);
  c.fillStyle=light;c.fillRect(x+1.5,z+1.5,w-2,d-2.5);
  c.fillStyle=tone;c.fillRect(x+2,z+2.4,w-3,d-4.2);
}

function swatch(c, slot) {
  const rnd=rand(34181+slot*14839), n=TILE;
  c.save();
  c.beginPath();c.rect(0,0,n,n);c.clip();
  c.fillStyle=palette[slot];c.fillRect(0,0,n,n);
  if(slot===tex.terracotta){
    // Overlapping Roman pans and cap tiles: scalloped courses, not a flat checker.
    c.fillStyle='#62392f';c.fillRect(0,0,n,n);
    for(let j=-1;j<14;j++)for(let i=-1;i<13;i++){
      const x=i*23+3*Math.sin(j*1.84),z=j*19;
      c.fillStyle='hsl('+Math.round(11+rnd()*13)+' 38% '+Math.round(49+rnd()*17)+'%)';
      c.beginPath();c.moveTo(x+2,z);c.lineTo(x+23,z);
      c.lineTo(x+21,z+19);c.quadraticCurveTo(x+10,z+26,x+.4,z+18);c.closePath();c.fill();
      const round=c.createLinearGradient(x,z,x+23,z);
      round.addColorStop(0,'#41252544');round.addColorStop(.31,'#e3b48a19');
      round.addColorStop(.57,'#fff0c464');round.addColorStop(1,'#69332944');
      c.fillStyle=round;c.fillRect(x+3,z,16.2,17.5);
      c.fillStyle='#672b2868';c.fillRect(x+1,z+16.8,21,2);
      c.fillStyle='#ffdbb083';c.fillRect(x+6,z+18.2,11,1.3);
    }
  }else if(slot===tex.stone){
    c.fillStyle='#a79a88';c.fillRect(0,0,n,n);
    for(let j=0;j<9;j++){
      let x=-36*(j%2);
      while(x<n){
        const w=34+rnd()*46,z=j*32;
        const g=65+rnd()*16;
        crisp(c,x,z,w,32,'#f1e5d2','#9d8e78','hsl(34 19% '+g+'%)');
        if(rnd()<.31){
          c.strokeStyle='#564a3d54';c.lineWidth=.8;c.beginPath();
          c.moveTo(x+w*.38,z+32);c.lineTo(x+w*.44,z+25);c.lineTo(x+w*.40,z+23);
          c.stroke();
        }
        x+=w;
      }
    }
  }else if(slot===tex.wood || slot===tex.metal){
    const wood=slot===tex.wood, step=wood?22:15;
    for(let x=0;x<n;x+=step){
      const g=c.createLinearGradient(x,0,x+step,0);
      g.addColorStop(0,wood?'#56463c':'#656d69');g.addColorStop(.12,wood?'#a99175':'#9caa9e');
      g.addColorStop(.26,wood?'#e2c5a4':'#e1e0cc');g.addColorStop(.5,wood?'#ac9178':'#b3beb6');
      g.addColorStop(.88,wood?'#c3a688':'#a2aea3');g.addColorStop(1,wood?'#7a5944':'#656e68');
      c.fillStyle=g;c.fillRect(x,0,step,n);
    }
    for(let i=0;i<(wood?420:110);i++){
      const x=rnd()*n,z=rnd()*n,len=(wood?59:22)*rnd()+1;
      c.lineWidth=.3+rnd();
      c.strokeStyle=i%4?(wood?'#422c2746':'#54615377'):'#fff9cf56';
      c.beginPath();c.moveTo(x,z);c.quadraticCurveTo(x+3*rnd(),z+len*.58,x,z+len);c.stroke();
      if(wood&&i<20){c.beginPath();c.ellipse(x,z,1.4+rnd()*2,3+rnd()*8,.1,0,Math.PI*2);c.stroke()}
    }
  }else if(slot===tex.plaster){
    // Trowelled limewash over patchy, exposed brick. The broad plaster survives mip-down.
    for(let i=0;i<77;i++){
      const x=rnd()*n,z=rnd()*n,r=8+rnd()*36;
      const g=c.createRadialGradient(x,z,0,x,z,r);
      g.addColorStop(0,i%2?'#896b5055':'#fff6db73');g.addColorStop(1,'#b1957500');
      c.fillStyle=g;c.fillRect(x-r,z-r,r*2,r*2);
    }
    for(let i=0;i<6;i++){
      const x=rnd()*n,z=rnd()*n;
      for(let j=0;j<4;j++)for(let k=0;k<4;k++){
        if(rnd()<.36)continue;
        const u=x+k*13-(j%2)*6, v=z+j*6;
        c.fillStyle='#a0806d76';c.fillRect(u,v,12,5);
        c.fillStyle='#f7eadb66';c.fillRect(u,v+.3,11,1.1);
      }
      c.strokeStyle='#7c6b594c';c.lineWidth=.9;c.beginPath();c.moveTo(x+3,z-18);c.lineTo(x-2,z-6);
      c.lineTo(x+6,z+4);c.lineTo(x+3,z+12);c.stroke();
    }
  }else if(slot===tex.cloth){
    c.fillStyle='#e3d0af';c.fillRect(0,0,n,n);
    for(let i=0;i<10;i++){
      c.fillStyle=i%2?'#adb8a0':'#ddd2b4';c.fillRect(i*26,0,24,n);
      const x=i*26+24;c.fillStyle='#977f6c';c.fillRect(x,0,2,n);
    }
    for(let j=0;j<n;j+=5){c.fillStyle='#58433522';c.fillRect(0,j,n,1)}
  }else if(slot===tex.cliff){
    for(let i=0;i<31;i++){
      const z=i*8.8;
      c.fillStyle='hsl(27 11% '+(42+rnd()*26)+'%)';c.beginPath();c.moveTo(0,z+1+rnd()*6);
      for(let j=1;j<=12;j++)c.lineTo(j*n/12,z+rnd()*7);
      for(let j=12;j>=0;j--)c.lineTo(j*n/12,z+7+rnd()*7);
      c.closePath();c.fill();
    }
    for(let i=0;i<150;i++){
      const x=rnd()*n,z=rnd()*n;
      c.fillStyle=i%3?'#6a5e4b4d':'#c3b3874a';c.fillRect(x,z,2+rnd()*20,1+rnd()*3);
    }
  }else if(slot>=tex.vino){
    const sign=['VINO','FORNO','MERCATO','DARSENA'][slot-tex.vino];
    const bg=['#48353c','#79503d','#326054','#30515b'][slot-tex.vino];
    c.fillStyle=bg;c.fillRect(0,0,n,n);
    c.strokeStyle='#d7b78a';c.lineWidth=7;c.strokeRect(10,12,n-20,n-24);
    c.fillStyle='#ffe5b3';c.font='bold 67px Georgia,serif';c.textAlign='center';c.textBaseline='middle';
    c.fillText(sign,n*.5,n*.55,n-32);
  }else {
    for(let i=0;i<88;i++){
      const x=rnd()*n,z=rnd()*n,r=2+rnd()*11;
      const g=c.createRadialGradient(x,z,0,x,z,r);
      g.addColorStop(0,i%3?'#d8b87558':'#357968be');g.addColorStop(1,'#95814f00');
      c.fillStyle=g;c.fillRect(x-r,z-r,r*2,r*2);
    }
  }
  for(let i=0;i<3600;i++){
    c.globalAlpha=.022+rnd()*.16;
    c.fillStyle=i%2?WASH[slot]:'#fff5db';
    c.fillRect(rnd()*n,rnd()*n,.65+rnd()*2,.75+rnd()*1.8);
  }
  c.globalAlpha=1;c.restore();
}

export function ascentMaterial() {
  const canvas=document.createElement('canvas');
  canvas.width=TILE*COUNT;canvas.height=TILE*3;
  const c=canvas.getContext('2d');
  for(let i=0;i<palette.length;i++){
    c.save();c.translate(i%COUNT*TILE,Math.floor(i/COUNT)*TILE);swatch(c,i);c.restore();
  }
  const map=new T.CanvasTexture(canvas);
  map.colorSpace=T.SRGBColorSpace;map.anisotropy=4;
  const m=new T.MeshLambertMaterial({map,vertexColors:true});
  m.userData.holoStaticDecal=true; // texture owned by the current stage
  return m;
}

// One bake in original x,z coordinates, no runtime asset, fetch or shader dependency.
export function paintAscentStreet(c, s) {
  const rnd=rand(91681);
  c.fillStyle='#b6a58d';c.fillRect(0,0,s,s);
  let z=0,j=0;
  while(z<s){
    const dz=8.2+rnd()*5.7;
    let x=-18*(j++%2);
    while(x<s) {
      const dx=13+rnd()*20, warm=31+rnd()*9, l=68+rnd()*10;
      c.fillStyle='hsl('+warm+' 24% '+l+'%)';
      c.fillRect(x+.54,z+.49,dx-.59,dz-.65);
      c.fillStyle='#e7d5b68c';
      c.fillRect(x+.9,z+.7,dx-1,.60);
      c.fillRect(x+.74,z+.88,.57,dz-1.46);
      if(rnd()<.30){
        c.strokeStyle='#6b53463d';c.lineWidth=.72;
        c.beginPath();c.moveTo(x+dx*.72,z+dz);c.lineTo(x+dx*.78,z+dz*.62);
        c.lineTo(x+dx*.71,z+dz*.52);c.stroke();
      }
      x+=dx;
    }
    z+=dz;
  }
  const warm=c.createLinearGradient(220,80,754,910);
  warm.addColorStop(0,'#ead2a83f');warm.addColorStop(.44,'#eadaaf15');warm.addColorStop(1,'#364f6151');
  c.fillStyle=warm;c.fillRect(0,0,s,s);

  // Worn stone riser nosing paired with the corresponding continuous height
  // ramps. The repeated lines are paving, not extra objects in the walk lane.
  const stairs=(left,top,w,d,count,axis='x')=>{
    const n=count*2;
    for(let i=0;i<n;i+=2){
      const p=i/n;
      c.fillStyle='#b07b518c';
      c.fillRect(axis==='x'?left+w*p:left,axis==='x'?top:top+d*p,axis==='x'?1.8:w,axis==='x'?d:1.8);
      c.fillStyle='#fff5dca8';
      c.fillRect(axis==='x'?left+w*p+1.8:left,axis==='x'?top:top+d*p+1.8,axis==='x'?1.05:w,axis==='x'?d:1.05);
    }
  };
  stairs(267,112,19,64,5);
  stairs(650,415,54,25,5,'z');
  stairs(339,461,22,42,5);
  stairs(219,860,106,14,4,'z');

  const plaza=(x,z,r,hue)=>{
    c.save();c.translate(x,z);
    c.strokeStyle=hue;c.lineWidth=1.8;
    for(const t of [.83,.96,1]){
      c.beginPath();c.arc(0,0,r*t,0,Math.PI*2);c.stroke();
    }
    c.fillStyle=hue;
    for(let i=0;i<8;i++){
      c.rotate(Math.PI*.25);c.beginPath();c.moveTo(0,2);c.lineTo(r*.79,-1);
      c.lineTo(r*.25,r*.08);c.closePath();c.fill();
    }
    c.restore();
  };
  plaza(487,484,50,'#9766413c');plaza(298,500,23,'#8a4b2f77');
  plaza(127,441,33,'#95674757');plaza(811,562,26,'#8a687037');
  // The original Market/Door and Main approaches remain open. The metal
  // threshold and flanking control cable are only stamped into the paving.
  c.fillStyle='#6572689e';c.fillRect(272,567,69,5.1);
  c.fillStyle='#3a453eaa';c.fillRect(272,569.6,69,1.45);
  c.fillStyle='#e6bc687a';
  for(let i=0;i<17;i++)c.fillRect(274+i*3.8,567.6,1.3,1.35);
  c.fillStyle='#947a5c76';c.fillRect(325,693,54,2.15);
  for(let i=0;i<11000;i++){
    c.fillStyle=i%2?'#fdeccc31':'#4b37261d';
    c.fillRect(rnd()*s,rnd()*s,.75+rnd()*2.5,.5+rnd());
  }
}

export function paintIslandBed(c,space,outline,shadows,edges) {
  const rnd=rand(19482),shape=new Path2D();
  for(let i=0;i<outline.length;i++){
    const [x,z]=outline[i];
    if(i===0)shape.moveTo(x,z);
    else shape.lineTo(x,z);
  }
  shape.closePath();
  c.save();c.clip(shape);
  const clay=c.createLinearGradient(20,0,space,space);
  clay.addColorStop(0,'#aca18a');clay.addColorStop(.46,'#968f7b');clay.addColorStop(1,'#707c75');
  c.fillStyle=clay;c.fillRect(-50,-50,space+100,space+100);
  for(let i=0;i<185;i++){
    const x=rnd()*space,z=rnd()*space,r=6+rnd()*35;
    const g=c.createRadialGradient(x,z,0,x,z,r);
    g.addColorStop(0,['#6b724e6d','#b9a78664','#5c645858','#755f5034'][i%4]);g.addColorStop(1,'#796f4f00');
    c.fillStyle=g;c.fillRect(x-r,z-r,r*2,r*2);
  }
  for(let i=0;i<980;i++){
    const x=rnd()*space,z=rnd()*space,r=2+rnd()*7;
    c.fillStyle=i%4?'#5a514430':'#dbd1b463';
    c.beginPath();c.moveTo(x-r,z-1);c.lineTo(x,z-r*.53);
    c.lineTo(x+r,z-r*.24);c.lineTo(x+r*.43,z+r*.63);c.closePath();c.fill();
  }
  for(let i=0;i<80;i++){
    const x=rnd()*space,z=rnd()*space,d=5+rnd()*17;
    c.strokeStyle='#4d514d55';c.lineWidth=.37+rnd();
    c.beginPath();c.moveTo(x,z);c.lineTo(x+d*.39,z+d*.16);
    c.lineTo(x+d*.63,z+d*.12);c.lineTo(x+d,z+d*.38);c.stroke();
  }
  for(let i=0;i<6600;i++){
    c.fillStyle=i%3?'#64554220':'#eee0bc40';
    c.fillRect(rnd()*space,rnd()*space,.6+rnd()*1.9,.6+rnd()*2.4);
  }
  c.save();
  c.fillStyle='#2c384934';c.shadowColor='#25313e72';c.shadowBlur=17;c.fill(shadows);
  c.fillStyle='#3b302756';c.shadowColor='#352c455a';c.shadowBlur=12;c.fill(edges);
  c.restore();
  c.strokeStyle='#4c494c6c';c.lineWidth=6.5;c.stroke(shape);
  c.strokeStyle='#f3daac70';c.lineWidth=2.25;c.stroke(shape);
  c.restore();
}
