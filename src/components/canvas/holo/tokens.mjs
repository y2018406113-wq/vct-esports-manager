import * as T from './vendor/three.module.js';
import { CORAL, GOLD } from './geometry.mjs';
import { computeVisionConePolygon } from '../../../engine/Navigation';
import { glow, hoop } from './vfx.mjs';

const HP_SEGMENTS = 56;
const FAN_RAYS = 13;

// One profiled lathe instead of a stack of separate cylinders. The dark brass
// shoulders keep the enamel inlay and the thin health arc legible on pale maps.
function casing() {
  const profile = [
    [15, .9, '#091521'], [18.8, 2.3, '#192533'], [18.8, 4.7, '#2e4050'],
    [17.9, 5.6, '#0e1926'], [13.9, 5.6, '#091421'], [13.9, 8.3, '#49606a'],
    [12.2, 9.6, '#132638'], [0, 9.6, '#122332'],
  ];
  const lathe = new T.LatheGeometry(profile.map(([r,y]) => new T.Vector2(r,y)), 40);
  const colors = profile.map(([, , color]) => new T.Color(color));
  const rgb = new T.BufferAttribute(new Float32Array(lathe.attributes.position.count * 3), 3);
  for (let i = 0; i < rgb.count; i++) {
    const c = colors[i % colors.length];
    rgb.setXYZ(i,c.r,c.g,c.b);
  }
  lathe.setAttribute('color',rgb);
  const shell = new T.Mesh(lathe, new T.MeshStandardMaterial({ vertexColors:true, roughness:.43, metalness:.16 }));
  shell.name = 'diorama-disc';
  return shell;
}

function arrow() {
  const needle = new T.Shape();
  needle.moveTo(9.4, 0);
  needle.lineTo(-6.3, 7.5);
  needle.lineTo(-3.1, 0);
  needle.lineTo(-6.3, -7.5);
  needle.closePath();
  const mesh = new T.Mesh(new T.ShapeGeometry(needle), new T.MeshBasicMaterial({color:'#fbffff'}));
  mesh.rotation.x = -Math.PI/2;
  mesh.position.y = 10.2;
  return mesh;
}

export function actorShape(color) {
  const root = new T.Group();
  root.name='holo-pro-actor';
  const alive = new T.Group();
  const bearing = new T.Group();
  bearing.name='diorama-heading';

  const shadow = new T.Mesh(new T.CircleGeometry(19.3,32),glow('#0b1424',.34,false));
  shadow.rotation.x=-Math.PI/2;
  shadow.position.set(4,1.9,3);
  shadow.renderOrder=6;
  const crown = new T.Mesh(new T.CircleGeometry(11.3,40),
    new T.MeshStandardMaterial({color, roughness:.34, metalness:.18, emissive:color, emissiveIntensity:.09}));
  crown.rotation.x=-Math.PI/2;
  crown.position.y=9.8;
  const litBand = hoop(13.6,2.1,color,1,9.9,40,false);
  litBand.layers.enable(1);
  litBand.renderOrder=7;
  const hp = hoop(17.5,2.2,'#c4ffe9',1,5.8,HP_SEGMENTS,false);
  hp.name='holo-pro-health';
  hp.renderOrder=7;
  const ult = hoop(22.2,1.7,GOLD,.8,3.1,48,false);
  ult.name='holo-pro-ult-full';
  ult.renderOrder=7;
  const carrier = new T.Mesh(new T.OctahedronGeometry(3.1),glow('#fff0ad',1,false));
  carrier.position.set(-11,13,0);
  carrier.name='holo-pro-carried-spike';
  carrier.renderOrder=8;
  bearing.add(arrow(),carrier);
  alive.add(shadow,casing(),crown,litBand,hp,ult,bearing);

  const ghost=fallenToken();
  root.add(alive,ghost);
  return {
    root, bearing, alive, ghost, carrier, ult,
    setHealth(fraction) {
      hp.geometry.setDrawRange(0,6*Math.ceil(fraction*HP_SEGMENTS));
      hp.material.color.set(fraction>.58 ? '#d9fff5' : fraction>.25 ? '#ffd573' : '#ff4b4c');
    },
    tint(next) {
      litBand.material.color.set(next);
      crown.material.color.set(next===CORAL ? '#cd283e' : '#008980');
      crown.material.emissive.set(next);
    },
  };
}

export function fallenToken() {
  const ghost = new T.Group();
  ghost.name='holo-pro-ghost';
  // A quiet stamped cross, not a wireframe pawn that can be read as alive.
  const stamp = new T.Shape([
    [-2,8],[2,8],[2,2],[8,2],[8,-2],[2,-2],[2,-8],[-2,-8],[-2,-2],[-8,-2],[-8,2],[-2,2],
  ].map(([x,y])=>new T.Vector2(x,y)));
  const cross = new T.Mesh(new T.ShapeGeometry(stamp),glow('#172738',.68,false));
  cross.rotation.x=-Math.PI/2;
  cross.rotation.z=Math.PI/4;
  cross.position.y=2.6;
  ghost.add(cross,hoop(11.6,1.7,'#eff4fd',.56,2.45,32,false));
  return ghost;
}

export function visionMesh(color) {
  const root = new T.Group();
  root.name='holo-pro-vision';
  const coords = new T.BufferAttribute(new Float32Array(FAN_RAYS*9),3);
  const colors = new T.BufferAttribute(new Float32Array(FAN_RAYS*12),4);
  for (let i=0; i<colors.count; i++) colors.setXYZW(i,1,1,1,i%3===0 ? .66 : .09);
  const geometry = new T.BufferGeometry().setAttribute('position',coords).setAttribute('color',colors);
  const fill = glow(color,1,false);
  fill.vertexColors=true;
  fill.forceSinglePass=true;
  const volume = new T.Mesh(geometry,fill);
  volume.frustumCulled=false;
  volume.renderOrder=4;

  const points = new T.BufferAttribute(new Float32Array((FAN_RAYS+2)*3),3);
  const outline = new T.LineLoop(new T.BufferGeometry().setAttribute('position',points),
    new T.LineBasicMaterial({color,transparent:true,opacity:.68,depthWrite:false}));
  outline.renderOrder=5;
  outline.frustumCulled=false;
  root.add(volume,outline);

  return { root, tint(hex) {
    // Normal alpha blending is important: additive tints disappear on sunlit stone.
    fill.color.set(hex===CORAL ? '#da233c' : '#00887e');
    outline.material.color.copy(fill.color);
  }, shape(map,position,angle,pov) {
    const fan=computeVisionConePolygon(map,position,angle,Math.PI*.41,pov ? 138 : 104,FAN_RAYS);
    for(let i=0; i<fan.length; i++) {
      points.setXYZ(i,fan[i].x-position.x,2.55,fan[i].y-position.y);
      if(i<2) continue;
      const offset = (i-2)*3;
      coords.copyAt(offset,points,0);
      coords.copyAt(offset+1,points,i-1);
      coords.copyAt(offset+2,points,i);
    }
    coords.needsUpdate=true;
    points.needsUpdate=true;
    fill.opacity=pov ? 1 : .89;
    outline.material.opacity=pov ? .88 : .71;
  }};
}
