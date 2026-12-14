import * as T from './vendor/three.module.js';
import { clamp, fraction } from './projection';
import { GOLD, MINT } from './geometry.mjs';

const particleVertex=/* glsl */`
varying vec3 world;
void main(){
  vec4 p=modelMatrix*vec4(position,1.);
  world=p.xyz;
  gl_Position=projectionMatrix*viewMatrix*p;
}`;
const smokeFragment=/* glsl */`
uniform vec3 center;
uniform vec3 tint;
uniform float radius;
uniform float time;
uniform float fade;
varying vec3 world;
float hash(vec3 p){
  p=fract(p*vec3(.1031,.11369,.13787));
  p+=dot(p,p.yzx+19.19);
  return fract((p.x+p.y)*p.z);
}
float noise(vec3 p){
  vec3 i=floor(p),f=fract(p);
  f=f*f*(3.-2.*f);
  return mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),
    mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y),f.z);
}
void main(){
  // Orthographic camera: parallel viewing rays; length clipped to source hemisphere.
  vec3 ray=normalize(-vec3(viewMatrix[0][2],viewMatrix[1][2],viewMatrix[2][2]));
  vec3 p0=(world-center)/radius;
  float path=min(max(-2.*dot(p0,ray),0.),-p0.y/min(ray.y,-.0001));
  float opacity=0.,bright=0.;
  for(int i=0;i<6;i++){
    vec3 p=p0+ray*(float(i)+.5)*path/6.;
    vec3 drift=vec3(time*.20,-time*.1,time*.14);
    float cloud=.68*noise(p*3.7+drift)+.32*noise(p*8.7-drift);
    float fog=smoothstep(.1,.82,cloud)*(1.-smoothstep(.70,1.0,length(p)));
    opacity+=fog;
    bright+=fog*(.42+max(0.,dot(normalize(p),vec3(-.4,.87,-.29)))*.54);
  }
  float rim=pow(1.-clamp(-dot(p0,ray),0.,1.),2.5);
  vec3 color=mix(tint*.36,tint*1.75,clamp(bright*.27+.42*rim,0.,1.));
  color+=vec3(.073,.052,.15)*rim+vec3(.013,.029,.052);
  float alpha=clamp(1.-exp(-opacity*path*.43)+rim*.18,0.,.9);
  gl_FragColor=vec4(color,alpha*fade);
  #include <colorspace_fragment>
}`;

const glow=(color,alpha,additive=true)=>new T.MeshBasicMaterial({
  color, transparent:true, opacity:alpha, depthWrite:false, side:T.DoubleSide,
  blending:additive ? T.AdditiveBlending : T.NormalBlending,
});

export function hoop(r,w,color,opacity,y,segments=64) {
  const ring=new T.Mesh(new T.RingGeometry(Math.max(r-w,.01),r,segments,1,Math.PI*.5),glow(color,opacity));
  ring.rotation.x=-Math.PI/2;
  ring.position.y=y;
  return ring;
}

const axis=new T.Vector3(0,1,0);
export function lightSegment(from,to,r,color,alpha,additive=true) {
  const delta=to.clone().sub(from);
  const length=delta.length();
  const body=new T.Mesh(new T.CylinderGeometry(r,r,Math.max(length,.001),6),glow(color,alpha,additive));
  body.position.copy(from).lerp(to,.5);
  body.quaternion.setFromUnitVectors(axis,delta.normalize());
  return body;
}

export function smoke(u,position) {
  const root=new T.Group();
  root.position.copy(position);
  const r=u.radius;
  const mat=new T.ShaderMaterial({uniforms:{
    center:{value:position.clone()}, radius:{value:r}, time:{value:0}, fade:{value:1}, tint:{value:new T.Color('#af96ef')},
  },vertexShader:particleVertex,fragmentShader:smokeFragment,
  depthWrite:false,transparent:true});
  const cloud=new T.Mesh(new T.SphereGeometry(r,32,18,0,Math.PI*2,0,Math.PI/2),mat);
  cloud.renderOrder=9;
  const ambient=hoop(r+4,3.6,'#9da1e4',.29,2.5);
  const timeArc=hoop(r+6,2,'#c0c7ff',.97,3.4);
  timeArc.renderOrder=10;
  root.add(cloud,ambient,timeArc);
  return {root, update(next,t){
    mat.uniforms.time.value=t;
    mat.uniforms.fade.value=Math.min(1,next.remainingSec*1.4);
    timeArc.geometry.setDrawRange(0,6*Math.ceil(fraction(next.remainingSec,next.totalSec)*64));
  }};
}

const palette={
  flash:'#fdecba', suppress:'#d2b2ff', recon:'#61d2ff', molly:'#ff9e55', blast:'#ffd08d',
  heal:'#87ffe1', wall:'#7ae2ec', slow:'#addcff', lockdown:'#b8a3ff', hinder:'#e4a4dd',
};
export function signal(u,position,end) {
  const root=new T.Group();
  root.position.copy(position);
  const color=palette[u.utilityType] ?? '#a5bcff';
  if (end) {
    const to=end.clone().sub(position);
    if(u.utilityType==='wall'){
      const block=new T.Mesh(new T.BoxGeometry(Math.hypot(to.x,to.z),18,u.radius*2),glow(color,.33,false));
      block.position.copy(to).multiplyScalar(.5);
      block.position.y=9;
      block.rotation.y=-Math.atan2(to.z,to.x);
      const edge=new T.LineSegments(new T.EdgesGeometry(block.geometry),new T.LineBasicMaterial({
        color,transparent:true,opacity:.72,
      }));
      edge.position.copy(block.position);
      edge.rotation.copy(block.rotation);
      root.add(block,edge);
    }else{
      root.add(lightSegment(new T.Vector3(0,12,0),to.add(new T.Vector3(0,12,0)),1.5,color,.75));
    }
  }
  const radius=clamp(u.radius,6,220);
  const disk=new T.Mesh(new T.CircleGeometry(radius,48),glow(color,.14));
  disk.rotation.x=-Math.PI*.5;
  disk.position.y=2;
  const wave=hoop(radius,2.2,color,.68,3,48);
  const rising=hoop(radius*.78,1.35,color,.40,15,48);
  root.add(disk,wave,rising);
  return {root,update(next,t) {
    const progress=1-fraction(next.remainingSec,next.totalSec);
    const k=(next.totalSec<2 ? progress : (progress*4)%1);
    const scale=.24+.76*k;
    wave.scale.set(scale,scale,1);
    rising.scale.setScalar(.45+.55*k);
    rising.position.y=4+46*k;
    wave.material.opacity=.66*(1-k*.62);
    rising.material.opacity=.39*(1-k);
    disk.material.opacity=.06+.075*Math.sin(t*7)**2;
  }};
}

export function tracer(from,to,color,ttl){
  const root=new T.Group();
  const beam=lightSegment(from,to,1.35,'#fff1da',.99);
  const core=lightSegment(from,to,3.1,color,.72);
  const halo=lightSegment(from,to,7.5,color,.20);
  const shot=new T.Mesh(new T.SphereGeometry(6,9,6),glow(GOLD,.83));
  shot.position.copy(from);
  root.add(halo,core,beam,shot);
  root.renderOrder=13;
  return {root,ttl,update(k){
    beam.material.opacity=(1-k)*.99;
    core.material.opacity=(1-k)*.73;
    halo.material.opacity=(1-k)*.21;
    shot.scale.setScalar(1.+.8*k);
    shot.material.opacity=Math.max(0,1-k*2.5);
  }};
}

export function sparks(at,headshot){
  const root=new T.Group();
  root.position.copy(at);
  const pos=new Float32Array(24);
  const velocities=Array.from({length:8},(_,i)=>new T.Vector3(
    Math.cos(i*2.4)*(.46+(i%3)*.21),.34+(i%4)*.14,Math.sin(i*2.4)*(.46+(i%3)*.21),
  ));
  const geometry=new T.BufferGeometry().setAttribute('position',new T.BufferAttribute(pos,3));
  const material=new T.PointsMaterial({color:headshot?'#fff0c0':'#ffbd71',size:headshot?7:4.6,transparent:true,
    depthWrite:false,blending:T.AdditiveBlending});
  const points=new T.Points(geometry,material);
  points.frustumCulled=false;
  root.add(points);
  return {root,ttl:headshot?.40:.29,update(k){
    velocities.forEach((v,i)=>{
      pos[i*3]=v.x*k*40; pos[i*3+1]=Math.max(-10,v.y*k*32-22*k*k); pos[i*3+2]=v.z*k*40;
    });
    geometry.attributes.position.needsUpdate=true;
    material.opacity=1-k;
  }};
}

export function pulse(at,color=MINT){
  const root=new T.Group();
  root.position.copy(at);
  const first=hoop(61,2.6,color,.92,2.3);
  const lifted=hoop(53,1.8,color,.76,13);
  const column=new T.Mesh(new T.CylinderGeometry(16,9,60,20,1,true),glow(color,.19));
  column.position.y=32;
  root.add(first,lifted,column);
  return {root,ttl:.95,update(k){
    first.scale.setScalar(.22+.98*k);
    lifted.scale.setScalar(.3+.91*k);
    lifted.position.y=8+48*k;
    column.scale.set(k+.4,1+k*.27,k+.4);
    column.material.opacity=(1-k)*.21;
    first.material.opacity=(1-k)*.91;
    lifted.material.opacity=(1-k)*.74;
  }};
}
