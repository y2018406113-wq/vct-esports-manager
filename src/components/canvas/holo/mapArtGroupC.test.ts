import { expect, it } from 'vitest';
import { MAPS_BY_ID } from '../../../data';
import { visualCollisionPolygons } from './overlap.mjs';
// @ts-expect-error The map art renderer contract is implemented in .mjs.
import { artGroupC } from './mapArtGroupC.mjs';

const ids = ['corrode', 'summit', 'fracture', 'pearl'] as const;
type Point = [x: number, y: number, z: number];
type Shape = (x: number,z: number,w: number,d: number,y: number,h: number,...extras: unknown[]) => void;
type Primitive = {
  box: Shape; bevel: Shape; roof: Shape; crate: Shape; solid: Shape;
  round: (x: number,z: number,y: number,r: number,R: number,h: number,color: string,skin: string,top?: string,topSkin?: string,segments?: number,squash?: number) => void;
  rail: (x: number,z: number,w: number,d: number,y: number) => void;
  tree: (x: number,z: number,y: number,r: number) => void;
  arch: (x: number,z: number,y: number,h: number,w: number,d: number,dir: string) => void;
  face: (...points: [Point, Point, Point, Point|null]) => void;
  shell: (low: Point[],high: Point[]) => void;
};
type Lot = {map: (typeof MAPS_BY_ID)[(typeof ids)[number]]; poly: ReturnType<typeof visualCollisionPolygons>[number];
  i: number; x: number; z: number; y: number; w: number; d: number; h: number; palette: object; shadow: () => void};
type CheckableArt = Record<(typeof ids)[number], {
  heightAt: (x: number,z: number) => number;
  lot: (m: Primitive,lot: Lot) => boolean;
  scenery: (m: Primitive,parameters: {s: number}) => void;
  base: { color: string; depth: number; capY: number|null; outline: [number,number][] };
}>;
const profiles = artGroupC as CheckableArt;

// Conservative primitive envelope. A separate raycast regression verifies
// the renderer's *actual* emitted triangles on original legal routes.
function probe(check: (p: Point) => void): Primitive {
  const box: Shape=(x,z,w,d,y,h)=>{
    expect([w,d,h].every(n=>Number.isFinite(n)&&n>0), JSON.stringify({x,z,w,d,y,h})).toBe(true);
    check([x,y,z]);check([x+w,y+h,z+d]);
  };
  return {
    box, bevel:box, roof:box, solid:box, crate:box,
    round:(x,z,y,r,R,h,_c,_s,_t,_ts,_n,squash=1)=>{
      const e=Math.max(r,R);box(x-e,z-e*squash,2*e,2*e*squash,y,h);
    },
    rail:(x,z,w,d,y)=>box(x-.2,z-.2,w+.4,d+.4,y,6),
    tree:(x,z,y,r)=>box(x-r*1.27,z-r*1.27,r*2.54,r*2.54,y,r*3),
    arch:(x,z,y,h,w,d,dir)=>{
      expect(dir).toBe('south');
      box(x,z,w,d,y,h);
    },
    face:(a,b,c,d)=>{[a,b,c,d].filter((p):p is Point=>!!p).forEach(check)},
    shell:(low,high)=>[...low,...high].forEach(check),
  };
}

it.each(ids)('%s 可视建筑在原有非通行多边形的范围内，外景永不抬高至可走高度', id=>{
  const map=MAPS_BY_ID[id], art=profiles[id], s=map.coordinateSpace;
  const before=JSON.stringify(map);
  let authored=0,geometry=0,ground=Infinity,ceiling=-Infinity;
  for(let z=0;z<=s;z+=4)for(let x=0;x<=s;x+=4){
    const h=art.heightAt(x,z);
    ground=Math.min(ground,h);
    ceiling=Math.max(ceiling,h);
  }
  expect(ground).toBeGreaterThanOrEqual(0);
  expect(ceiling).toBeLessThanOrEqual(45);
  visualCollisionPolygons(map).forEach((poly,i)=>{
    const xs=poly.points.map(p=>p.x),zs=poly.points.map(p=>p.y);
    const x=Math.min(...xs),z=Math.min(...zs),w=Math.max(...xs)-x,d=Math.max(...zs)-z;
    // Shared code handles all non-rectangular original solids.
    if(poly.points.length!==4||!poly.points.every(p=>[x,x+w].includes(p.x)&&[z,z+d].includes(p.y)))return;
    const check=([px,y,pz]:Point)=>{
      geometry++;
      expect([px,y,pz].every(Number.isFinite)).toBe(true);
      expect(px>=x-.002&&px<=x+w+.002&&pz>=z-.002&&pz<=z+d+.002,
        JSON.stringify({id:poly.id,vertex:[px,y,pz],bounds:[x,z,w,d]})).toBe(true);
    };
    if(art.lot(probe(check),{map,poly,i,x,z,w,d,y:art.heightAt(x+w/2,z+d/2),
      h:poly.kind==='box'?10:poly.kind==='wall'?20:18,palette:{},shadow:()=>{}}))authored++;
  });
  let scenery=0;
  art.scenery(probe(p=>{
    scenery++;
    expect(p.every(Number.isFinite)&&p[1]<ground,'External scenery must be safely below every playable height').toBe(true);
  }),{s});
  expect(authored).toBeGreaterThan(16);
  expect(geometry).toBeGreaterThan(500);
  expect(scenery).toBeGreaterThan(40);
  expect(JSON.stringify(map)).toBe(before);
});

it('裂变峡谷和天枢云阙不以新底板封住原始峡谷或山间留白',()=>{
  expect(profiles.fracture.base.capY).toBeNull();
  expect(profiles.summit.base.capY).toBeNull();
  expect(profiles.fracture.base.depth).toBeGreaterThan(50);
});
