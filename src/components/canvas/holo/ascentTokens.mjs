import * as T from './vendor/three.module.js';
import { CORAL, GOLD } from './geometry.mjs';
import { computeVisionConePolygon } from '../../../engine/Navigation';
import { fallenToken } from './tokens.mjs';
import { glow, hoop } from './vfx.mjs';

const HP_SEGMENTS=56;
const LEDGE=16.8;
const CROWN_Y=8.82;
const RAYS=13;
const RINGS=6;
const palette=side=>side===CORAL
  ? { led:'#ff8c73', ink:'#a93427', glass:'#9c584c' }
  : { led:'#80efdf', ink:'#21665e', glass:'#3e7d73' };

// Machined rim, smoked glass insert and warm brass keylines. The rings, pits
// and fine brushed grain are local procedural texels; no image assets or noise
// sampled from the engine. One texture per stage, shared by all ten pucks.
function engravedLens() {
  const size=128, data=new Uint8Array(size*size*4);
  for(let y=0;y<size;y++)for(let x=0;x<size;x++) {
    const u=(x+.5)*2/size-1, v=(y+.5)*2/size-1;
    const r=Math.hypot(u,v), angle=Math.atan2(v,u);
    const direction=.5+.5*Math.sin(angle*2-.68);
    const groove=.5+.5*Math.sin(r*325+direction*.18);
    const grain=((x*197+y*53+((x*y*29)^(x+y*173)))&31)/31;
    const brass=r>.84 && r<.91;
    const ticks=r>.71 && r<.815 && Math.cos(angle*16)>.948;
    const bevel=r>.939 && r<.985;
    const s=54+16*direction+groove*7+grain*8+v*7;
    const texel=(y*size+x)*4;
    data[texel]=brass ? 112+19*direction : ticks ? 151 : bevel ? 34 : s*.96;
    data[texel+1]=brass ? 102+18*direction : ticks ? 145 : bevel ? 38 : s;
    data[texel+2]=brass ? 79+14*direction : ticks ? 126 : bevel ? 41 : s*1.06;
    data[texel+3]=255;
  }
  const texture=new T.DataTexture(data,size,size);
  texture.colorSpace=T.SRGBColorSpace;
  texture.minFilter=T.LinearMipmapLinearFilter;
  texture.magFilter=T.LinearFilter;
  texture.generateMipmaps=true;
  texture.needsUpdate=true;
  return texture;
}

function alloyShell() {
  const profile=[
    [12.8,.74,'#101925'],[15.5,1.03,'#283137'],[16.3,2.22,'#333a40'],
    [16.3,2.97,'#20292e'],[15.35,3.45,'#292d33'],[15.35,4.2,'#151c22'],
    [16.05,5.03,'#8f7e59'],[15.5,5.59,'#282e34'],[14.55,6.03,'#313a40'],
    [14.42,7.26,'#2b3239'],[13.5,CROWN_Y,'#98997e'],[0,CROWN_Y,'#262a30'],
  ];
  const g=new T.LatheGeometry(profile.map(([x,y])=>new T.Vector2(x,y)),48);
  const rgb=new T.BufferAttribute(new Float32Array(g.attributes.position.count*3),3);
  const stops=profile.map(([, ,hex])=>new T.Color(hex));
  for(let i=0;i<rgb.count;i++){
    const color=stops[i%stops.length];
    const brushing=.94+.06*Math.cos(Math.floor(i/stops.length)*Math.PI*.72);
    rgb.setXYZ(i,color.r*brushing,color.g*brushing,color.b*brushing);
  }
  g.setAttribute('color',rgb);
  const shell=new T.Mesh(g,new T.MeshStandardMaterial({
    vertexColors:true, roughness:.36, metalness:.35,
  }));
  shell.name='diorama-disc';
  return shell;
}

function engravedHeading() {
  const points=[[11.4,0],[-3.2,5.2],[-1.5,1.08],[-8.4,1.08],[-8.4,-1.08],[-1.5,-1.08],[-3.2,-5.2]];
  const arrow=new T.Mesh(
    new T.ShapeGeometry(new T.Shape(points.map(([x,y])=>new T.Vector2(x,y)))),
    new T.MeshBasicMaterial({ color:'#faf0d9' }),
  );
  arrow.position.y=CROWN_Y+.24;
  arrow.rotation.x=-Math.PI/2;
  return arrow;
}

function contactLight(color) {
  const halo=new T.Mesh(new T.PlaneGeometry(51,51),new T.ShaderMaterial({
    uniforms:{light:{value:new T.Color(color)}},
    vertexShader:`varying vec2 localUv;
      void main() {
        localUv = uv * 2. - 1.;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    fragmentShader:`varying vec2 localUv;
      uniform vec3 light;
      void main() {
        float d = length(localUv);
        float shade = .37 * (1. - smoothstep(.48, .96, length(localUv-vec2(.10,-.10))));
        float haloR=d-.64;
        float led=.24*exp(-95.*haloR*haloR);
        gl_FragColor = vec4(mix(vec3(.009,.013,.018),light,led/max(.001,led+shade)), min(.65,led+shade));
        #include <colorspace_fragment>
      }`,
    transparent:true,depthWrite:false,
  }));
  halo.rotation.x=-Math.PI/2;
  halo.position.y=1.35;
  halo.renderOrder=3;
  return halo;
}

export function ascentPuckKit() {
  const texture=engravedLens();
  return {
    shape(side) {
      const theme=palette(side);
      const root=new T.Group();
      root.name='holo-pro-actor';
      const alive=new T.Group(), bearing=new T.Group(), ghost=fallenToken();
      bearing.name='diorama-heading';
      const halo=contactLight(theme.led);
      const lens=new T.Mesh(new T.CircleGeometry(13.4,48),new T.MeshStandardMaterial({
        map:texture,color:'#e4dfd8',roughness:.38,metalness:.27,
        emissive:theme.glass,emissiveIntensity:.20,
      }));
      lens.rotation.x=-Math.PI/2;
      lens.position.y=CROWN_Y+.10;
      const led=hoop(LEDGE,1.65,theme.led,1,3.57,48,false);
      led.name='diorama-inlaid-light';
      led.layers.enable(1);
      led.renderOrder=7;
      const hp=hoop(16.23,1.04,'#f6f1d8',.96,5.37,HP_SEGMENTS,false);
      hp.name='holo-pro-health';
      hp.renderOrder=7;
      const ult=hoop(21.5,1.15,GOLD,.86,2.03,48,false);
      ult.name='holo-pro-ult-full';
      ult.renderOrder=7;
      const carrier=new T.Mesh(new T.OctahedronGeometry(2.35),glow('#ffc663',1,false));
      carrier.name='holo-pro-carried-spike';
      carrier.position.set(-10,11,0);
      carrier.renderOrder=8;
      bearing.add(engravedHeading(),carrier);
      alive.add(halo,alloyShell(),lens,led,hp,ult,bearing);
      root.add(alive,ghost);
      return {
        root,bearing,alive,ghost,carrier,ult,
        radius:LEDGE, pinHeight:CROWN_Y+.25,
        setHealth(value) {
          hp.geometry.setDrawRange(0,6*Math.ceil(value*HP_SEGMENTS));
          hp.material.color.set(value>.57?'#f2edcd':value>.25?'#ffbf67':'#ff655a');
        },
        tint(next) {
          const theme=palette(next);
          led.material.color.set(theme.led);
          halo.material.uniforms.light.value.set(theme.led);
          lens.material.emissive.set(theme.glass);
        },
      };
    },
    dispose() { texture.dispose(); },
  };
}

// Receive only the authoritative position, heading and wall-clipped rays.
// The sampled radial strip drapes over the *visual* ramps without stretching
// or changing the simulator's planar LOS rules. Fades like a projected beam,
// including the outer edge so the stone can still be read through it.
export function ascentVision(side,heightAt) {
  const root=new T.Group();
  root.name='holo-pro-vision';
  const vertexCount=(RAYS+1)*RINGS;
  const coords=new T.BufferAttribute(new Float32Array(vertexCount*3),3);
  const uv=new T.BufferAttribute(new Float32Array(vertexCount*2),2);
  const faces=[];
  for(let ray=0;ray<=RAYS;ray++)for(let j=0;j<RINGS;j++){
    const i=ray*RINGS+j;
    uv.setXY(i,ray/RAYS,j/(RINGS-1));
    if(ray<RAYS && j<RINGS-1)faces.push(i,i+RINGS,i+1,i+RINGS,i+RINGS+1,i+1);
  }
  const g=new T.BufferGeometry().setAttribute('position',coords).setAttribute('uv',uv).setIndex(faces);
  const theme=palette(side);
  const mat=new T.ShaderMaterial({
    uniforms:{ tint:{value:new T.Color(theme.ink)}, alpha:{value:.86} },
    transparent:true,depthWrite:false,side:T.DoubleSide,forceSinglePass:true,
    vertexShader:`varying vec2 polar;
      void main() {
        polar = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    fragmentShader:`varying vec2 polar;
      uniform vec3 tint;
      uniform float alpha;
      void main() {
        float r=polar.y, d=abs(polar.x-.5)*2.;
        float envelope=smoothstep(.10,.24,r)*(1.-smoothstep(.78,1.,r));
        float film=.34*(1.-r*.62)*(1.-smoothstep(.87,1.,d));
        float border=.62*smoothstep(.92,.996,d)*(1.-smoothstep(.995,1.,d));
        float spine=.21*(1.-smoothstep(.01,.048,d));
        float arc=.09*(1.-smoothstep(.018,.033,abs(r-.59)));
        gl_FragColor=vec4(tint,envelope*(film+border+spine+arc)*alpha);
        #include <colorspace_fragment>
      }`,
  });
  const mesh=new T.Mesh(g,mat);
  mesh.renderOrder=4;
  mesh.frustumCulled=false;
  root.add(mesh);
  return {
    root,
    tint(next) { mat.uniforms.tint.value.set(palette(next).ink); },
    shape(map,origin,facing,pov) {
      const fan=computeVisionConePolygon(map,origin,facing,Math.PI*.41,pov ? 138 : 104,RAYS);
      const base=heightAt(origin.x,origin.y);
      for(let k=0;k<=RAYS;k++){
        const dx=fan[k+1].x-origin.x,dz=fan[k+1].y-origin.y;
        for(let j=0;j<RINGS;j++){
          const t=j/(RINGS-1), x=dx*t, z=dz*t;
          const y=j===0?base:heightAt(origin.x+x,origin.y+z);
          coords.setXYZ(k*RINGS+j,x,y-base+2.25,z);
        }
      }
      coords.needsUpdate=true;
      mat.uniforms.alpha.value=pov ? 1 : .90;
    },
  };
}
