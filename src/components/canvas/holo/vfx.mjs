import * as T from './vendor/three.module.js';
import { clamp, fraction } from './projection';

const volumeVertex = /* glsl */`
varying vec3 world;
void main() {
  vec4 p = modelMatrix * vec4(position, 1.);
  world = p.xyz;
  gl_Position = projectionMatrix * viewMatrix * p;
}`;

// 柔和的层叠密度，不用亮边描出烟球。正交镜头下沿真实半球截取观察线。
const volumeFragment = /* glsl */`
uniform vec3 center;
uniform vec3 tint;
uniform float radius;
uniform float time;
uniform float fade;
varying vec3 world;
float hash(vec3 p) {
  p = fract(p * vec3(.1031,.11369,.13787));
  p += dot(p, p.yzx + 19.19);
  return fract((p.x+p.y)*p.z);
}
float noise(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f*f*(3.-2.*f);
  return mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),
      mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),
    mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),
      mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y),f.z);
}
void main() {
  vec3 ray = normalize(-vec3(viewMatrix[0][2],viewMatrix[1][2],viewMatrix[2][2]));
  vec3 entry = (world-center)/radius;
  float path = min(max(-2.*dot(entry,ray),0.), -entry.y/min(ray.y,-.0001));
  if (path <= .0001) discard;
  float density = 0., light = 0.;
  vec3 drift = vec3(time*.13,time*.045,-time*.085);
  for (int i=0; i<5; i++) {
    vec3 p = entry + ray*(float(i)+.50)*path/5.;
    float broad = noise(p*3.1 + drift);
    float fine = noise(p*6.5 - drift*.62);
    float cloud = smoothstep(.19,.78,broad*.77+fine*.23);
    float edge = 1.-smoothstep(.48,.99,length(p));
    float sampleDensity = edge*(.29 + .71*cloud);
    density += sampleDensity;
    light += sampleDensity*(.26+.47*cloud+.32*clamp(p.y,0.,1.));
  }
  float grade = clamp(light/max(density,.001),0.,1.);
  vec3 color = tint*mix(.19,1.10,grade)+vec3(.012,.010,.023);
  float alpha = min(.82,1.-exp(-density*path*.78))*fade;
  gl_FragColor = vec4(color,alpha);
  #include <colorspace_fragment>
}`;

const poolVertex = /* glsl */`
varying vec2 point;
void main() {
  point=uv*2.-1.;
  gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
}`;

const poolFragment = /* glsl */`
varying vec2 point;
uniform float fade;
void main() {
  float s = 1. - smoothstep(.25,1.,length(point));
  gl_FragColor=vec4(.048,.038,.097,s*.47*fade);
  #include <colorspace_fragment>
}`;

export const glow = (color, opacity, additive = true) => new T.MeshBasicMaterial({
  color, transparent: true, opacity, depthWrite: false, side: T.DoubleSide, forceSinglePass:true,
  blending: additive ? T.AdditiveBlending : T.NormalBlending,
});

export function hoop(r, w, color, opacity, y, segments = 64, additive = true) {
  const ring = new T.Mesh(
    new T.RingGeometry(Math.max(r-w,.01),r,segments,1,Math.PI*.5),
    glow(color,opacity,additive),
  );
  ring.rotation.x = -Math.PI/2;
  ring.position.y = y;
  return ring;
}

const axis = new T.Vector3(0,1,0);
function lightSegment(from, to, r, color, opacity) {
  const delta = to.clone().sub(from);
  const body = new T.Mesh(new T.CylinderGeometry(r,r,Math.max(delta.length(),.001),6),glow(color,opacity,false));
  body.position.copy(from).lerp(to,.5);
  body.quaternion.setFromUnitVectors(axis,delta.normalize());
  return body;
}

export function smoke(u, position) {
  const root = new T.Group();
  root.name = 'holo-pro-smoke';
  root.position.copy(position);
  const r = u.radius;
  const tint = u.agentId === 'omen' ? '#9f86e7' : '#91a8de';
  const mat = new T.ShaderMaterial({
    uniforms: {
      center: { value: position.clone() }, radius: { value: r }, time: { value: 0 },
      fade: { value: 1 }, tint: { value: new T.Color(tint) },
    },
    vertexShader: volumeVertex, fragmentShader: volumeFragment, depthWrite: false, transparent: true,
  });
  const cloud = new T.Mesh(new T.SphereGeometry(r,28,16,0,Math.PI*2,0,Math.PI/2),mat);
  cloud.renderOrder = 12;

  const poolMat = new T.ShaderMaterial({
    uniforms: { fade: { value: 1 } }, vertexShader: poolVertex, fragmentShader: poolFragment,
    depthWrite: false, transparent: true, side: T.DoubleSide,
  });
  const pool = new T.Mesh(new T.PlaneGeometry(r*2.19,r*2.19),poolMat);
  pool.rotation.x = -Math.PI/2;
  pool.position.y = 2.05;
  pool.renderOrder = 5;

  const track = hoop(r+4.4,1.7,'#485381',.42,2.9,64,false);
  const timeArc = hoop(r+4.4,2.7,'#9cafe9',.89,3.1,64,false);
  timeArc.name = 'holo-pro-smoke-time';
  track.renderOrder = 13;
  timeArc.renderOrder = 14;
  root.add(pool,cloud,track,timeArc);
  return { root, update(next,time) {
    const fade = clamp(next.remainingSec*1.45,.06,1);
    mat.uniforms.center.value.copy(root.position);
    mat.uniforms.time.value = time;
    mat.uniforms.fade.value = fade;
    poolMat.uniforms.fade.value = fade;
    timeArc.geometry.setDrawRange(0,6*Math.ceil(fraction(next.remainingSec,next.totalSec)*64));
  }};
}

const palette = {
  flash:'#fff3c4', suppress:'#9c71de', recon:'#0799cf', molly:'#ff5628', blast:'#ff6334', 'blast-warning':'#ff5726',
  heal:'#87ffe1', wall:'#7ae2ec', slow:'#addcff', lockdown:'#a38cda', hinder:'#d494c1',
};
export function signal(u,position,end) {
  const root = new T.Group();
  root.position.copy(position);
  const color = palette[u.utilityType] ?? '#80bdd7';
  if (end) {
    const to = end.clone().sub(position);
    if (u.utilityType === 'wall') {
      const block = new T.Mesh(new T.BoxGeometry(Math.hypot(to.x,to.z),15,u.radius*2),glow(color,.22,false));
      block.position.copy(to).multiplyScalar(.5);
      block.position.y = 7.5;
      block.rotation.y = -Math.atan2(to.z,to.x);
      root.add(block);
    } else {
      root.add(lightSegment(new T.Vector3(0,12,0),to.add(new T.Vector3(0,12,0)),1.5,color,.64));
    }
  }
  const radius = clamp(u.radius,4,220);
  const redZone = u.utilityType === 'molly' || u.utilityType === 'blast' || u.utilityType === 'blast-warning';
  const disk = new T.Mesh(new T.CircleGeometry(radius,40),glow(color,redZone ? .15 : .07,false));
  disk.rotation.x = -Math.PI/2;
  disk.position.y = 2.15;
  const wave = hoop(radius,redZone ? 3.3 : 2.55,color,.8,3.0,40,false);
  const echo = hoop(radius*.80,1.35,color,.51,6,40,false);
  root.add(disk,wave,echo);
  return { root, update(next,time) {
    const progress = 1-fraction(next.remainingSec,next.totalSec);
    const k = next.totalSec<2 ? progress : (progress*4)%1;
    wave.scale.setScalar(redZone ? 1 : .31+.69*k);
    echo.scale.setScalar(.36+.64*k);
    echo.position.y = redZone ? 3.4 : 4+23*k;
    wave.material.opacity = .86*(1-k*.5);
    echo.material.opacity = .35*(1-k);
    disk.material.opacity = (redZone ? .23 : .11) + .048*Math.sin(time*6)**2;
  }};
}

// 每个射击只画已记录的一条枪线和一个枪口闪光；落点火花由确认的伤害事件绘制。
export function tracer(from,to,color,ttl) {
  const root = new T.Group();
  root.name = 'holo-pro-shot';
  // A bright core and a dark keyline keep real tracers visible against cream
  // stone and snow alike. The target/duration still come from the round log.
  const beam = lightSegment(from,to,1.48,'#fffce9',1);
  const edge = lightSegment(from,to,2.85,new T.Color(color).lerp(new T.Color('#ffa32c'),.6),.89);
  const haze = lightSegment(from,to,4.4,'#31213b',.46);
  haze.renderOrder=14;
  edge.renderOrder=15;
  beam.renderOrder=16;
  const flash = new T.Mesh(new T.OctahedronGeometry(4.9),glow('#eafdf9',.91));
  flash.position.copy(from);
  flash.renderOrder=17;
  flash.scale.set(1.25,.86,.92);
  flash.layers.enable(1);
  const delta = to.clone().sub(from).normalize();
  const cross = new T.Vector3(-delta.z,0,delta.x);
  const coords = new Float32Array(18);
  const tails = new T.BufferGeometry().setAttribute('position',new T.BufferAttribute(coords,3));
  const streak = new T.LineSegments(tails,new T.LineBasicMaterial({
    color:'#9bf5eb',transparent:true,depthWrite:false,opacity:.78,blending:T.AdditiveBlending,
  }));
  streak.frustumCulled = false;
  root.add(haze,edge,beam,flash,streak);
  root.renderOrder = 16;
  return { root, ttl, update(k) {
    const a = 1-k;
    beam.material.opacity = 1-k*k;
    edge.material.opacity = a*.89;
    haze.material.opacity = a*.46;
    flash.scale.setScalar(.85+.97*k);
    flash.material.opacity = Math.max(0,1-2.7*k);
    streak.material.opacity = .81*Math.max(0,1-1.5*k);
    for (let i=0;i<3;i++){
      const j=i*6, side=i-1, travel=4+k*(15+i*2);
      const x=from.x+delta.x*travel+cross.x*side*(1+k*8);
      const y=from.y+1+k*(i+1)*3;
      const z=from.z+delta.z*travel+cross.z*side*(1+k*8);
      coords[j]=x;
      coords[j+1]=y;
      coords[j+2]=z;
      coords[j+3]=x+delta.x*5+cross.x*side*2;
      coords[j+4]=y+1.4;
      coords[j+5]=z+delta.z*5+cross.z*side*2;
    }
    tails.attributes.position.needsUpdate = true;
  }};
}

export const impactLife = headshot => headshot === true ? .39 : .25;

export function sparks(at,headshot) {
  const isHeadshot = headshot === true;
  const root = new T.Group();
  root.name = isHeadshot ? 'holo-pro-headshot' : 'holo-pro-impact';
  root.position.copy(at);
  const count = isHeadshot ? 10 : 6;
  const coords = new Float32Array(count*3);
  const geometry = new T.BufferGeometry().setAttribute('position',new T.BufferAttribute(coords,3));
  const ring = hoop(isHeadshot ? 18 : 11,isHeadshot ? 2.5 : 1.6,isHeadshot ? '#ffba1e' : '#51d8ee',.91,0,32,false);
  const core = new T.Mesh(new T.IcosahedronGeometry(isHeadshot ? 6.8 : 4.3,0),glow(isHeadshot ? '#fff0bb' : '#c2eaff',.88));
  if (isHeadshot) core.layers.enable(1);
  const material = new T.PointsMaterial({
    color:isHeadshot ? '#ffd88c' : '#a2e8f4',size:isHeadshot ? 5.8 : 4.1,transparent:true,
    depthWrite:false,blending:T.AdditiveBlending,
  });
  const points = new T.Points(geometry,material);
  points.frustumCulled = false;
  root.add(ring,core,points);
  return { root, ttl:impactLife(isHeadshot), update(k) {
    const spread = k*(isHeadshot ? 31 : 23);
    for (let i=0;i<count;i++){
      const r=spread*(.51+(i%4)*.15), a=i*2.39996;
      coords[i*3]=Math.cos(a)*r;
      coords[i*3+1]=k*(6+(i%4)*4)-k*k*8;
      coords[i*3+2]=Math.sin(a)*r;
    }
    geometry.attributes.position.needsUpdate = true;
    material.opacity = 1-k;
    ring.scale.setScalar(.38+.81*k);
    ring.material.opacity = .91*(1-k);
    core.material.opacity = Math.max(0,1-2*k);
    core.scale.setScalar(.8+.58*k);
  }};
}

export function pulse(at,color='#71d8ec') {
  const root = new T.Group();
  root.position.copy(at);
  const ring = hoop(45,1.7,color,.74,3.1,40);
  const echo = hoop(37,1.2,color,.44,6.5,40);
  root.add(ring,echo);
  return { root, ttl:.68, update(k) {
    ring.scale.setScalar(.3+.7*k);
    echo.scale.setScalar(.4+.65*k);
    echo.position.y = 5+13*k;
    ring.material.opacity = .74*(1-k);
    echo.material.opacity = .50*(1-k);
  }};
}

export function plantedBeacon() {
  const root = new T.Group();
  root.name = 'holo-pro-planted-spike';
  const base = new T.Mesh(new T.CylinderGeometry(8.1,10.6,3.5,6),glow('#781c33',.91,false));
  base.position.y = 2.6;
  const seed = new T.Mesh(new T.OctahedronGeometry(6.9),glow('#ff555d',.98));
  seed.scale.y = 1.4;
  seed.position.y = 9.7;
  seed.layers.enable(1);
  const ring = hoop(22,2.5,'#ff2f53',.9,3.7,40,false);
  const wave = hoop(33,2.05,'#f62950',.71,3.05,48,false);
  root.add(base,seed,ring,wave);
  return { root, update(time, remainingSec) {
    const hurry = Number.isFinite(remainingSec) ? clamp((12-remainingSec)/12,0,1) : 0;
    const phase = time*1.13 + hurry*1.44;
    const k = phase%1;
    seed.material.opacity = .78+.22*Math.sin(phase*Math.PI)**2;
    ring.material.opacity = .57+.27*Math.sin(phase*Math.PI)**2;
    wave.scale.setScalar(.46+.91*k);
    wave.material.opacity = .72*(1-k);
  }};
}
