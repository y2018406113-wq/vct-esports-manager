import { describe, expect, it } from 'vitest';
import { CORRODE_MAP } from '../../../data/maps/corrode';
import { HAVEN_MAP } from '../../../data/maps/haven';
import { SUMMIT_MAP } from '../../../data/maps/summit';
import { SUNSET_MAP } from '../../../data/maps/sunset';
import { isPointWalkable } from '../../../engine/Navigation';
import type { CollisionPolygon, Point2D, TacticalMapData } from '../../../types';
import { extraProfiles } from './edgeProfiles.mjs';
import { visualCollisionPolygons } from './overlap.mjs';
import { floorMask, mapToStage, orbitView } from './projection';

const rectangle = ({ points }: CollisionPolygon) => ({
  left: Math.min(...points.map(p => p.x)), right: Math.max(...points.map(p => p.x)),
  top: Math.min(...points.map(p => p.y)), bottom: Math.max(...points.map(p => p.y)),
});
const overlap = (a: CollisionPolygon, b: CollisionPolygon) => {
  const A = rectangle(a), B = rectangle(b);
  return Math.max(0, Math.min(A.right, B.right) - Math.max(A.left, B.left)) *
    Math.max(0, Math.min(A.bottom, B.bottom) - Math.max(A.top, B.top));
};
const signedArea = (points: Point2D[]) => points.reduce((sum, p, i) => {
  const q = points[(i+1)%points.length]!;
  return sum + p.x*q.y - q.x*p.y;
}, 0) * .5;

function exactUnionDifference(before: readonly CollisionPolygon[], after: readonly CollisionPolygon[]) {
  const all = [...before, ...after].flatMap(p => p.points);
  const xs = [...new Set(all.map(p => p.x))].sort((a,b)=>a-b);
  const ys = [...new Set(all.map(p => p.y))].sort((a,b)=>a-b);
  const a = before.map(rectangle), b = after.map(rectangle);
  const blocks = (r: ReturnType<typeof rectangle>, x: number, y: number) =>
    x>r.left && x<r.right && y>r.top && y<r.bottom;
  let different = 0, covered = 0;
  // All axis-aligned edges are partition boundaries: the union is constant inside each cell.
  for (let ix=1; ix<xs.length; ix++) for (let iy=1; iy<ys.length; iy++){
    const x0=xs[ix-1]!, x1=xs[ix]!, y0=ys[iy-1]!, y1=ys[iy]!;
    const x=(x0+x1)/2, y=(y0+y1)/2, area=(x1-x0)*(y1-y0);
    const source=a.some(r=>blocks(r,x,y)), adapted=b.some(r=>blocks(r,x,y));
    if (source) covered+=area;
    if (source!==adapted) different+=area;
  }
  return {different,covered};
}

describe('Three-map projection preserves the original collision union and holes', ()=>{
  it.each([
    { map: CORRODE_MAP, wall: 'corrode-void-16', raw: 280, shared: 200, rendered: 80,
      cornerA: { x:554,y:444 }, cornerB: {x:574,y:448}, retained: {x:564,y:446}, holeCount: 8 },
    { map: SUMMIT_MAP, wall: 'summit-void-7', raw: 224, shared: 28, rendered: 196,
      cornerA: {x:444,y:556}, cornerB: {x:458,y:570}, retained: {x:450,y:562}, holeCount: 14 },
  ])('$map.id crops $shared square units without removing any original obstruction', test => {
    const { map }=test, id=map.id+'-mid-crate';
    const walls=map.collisionPolygons;
    const source=walls.find(p=>p.id===id)!;
    const blocker=walls.find(p=>p.id===test.wall)!;
    const render=visualCollisionPolygons(map);
    const after=render.find(p=>p.id===id)!;
    expect(render).toHaveLength(walls.length);
    expect(render.find(p=>p.id===test.wall)).toBe(blocker);
    expect(signedArea(source.points)).toBe(test.raw);
    expect(signedArea(after.points)).toBe(test.rendered);
    expect(overlap(source,blocker)).toBe(test.shared);
    expect(overlap(after,blocker)).toBe(0);
    expect(after.points[0]).toEqual(test.cornerA);
    expect(after.points[2]).toEqual(test.cornerB);
    expect({ ...after, points:source.points }).toEqual(source);
    for (const polygon of walls.filter(p=>p!==source)) expect(render.find(p=>p.id===polygon.id)).toBe(polygon);
    const proof=exactUnionDifference(walls,render);
    expect(proof.covered).toBeGreaterThan(500000);
    expect(proof.different).toBe(0);
    expect(map.collisionPolygons).toBe(walls);
    expect(map.collisionPolygons.find(p=>p.id===id)).toBe(source);
    expect(isPointWalkable(map,test.retained)).toBe(false);
    expect(countHoles(map)).toBe(test.holeCount);
  });

  it('passes untouched original geometry through for Sunset, Haven and maps outside its scope', ()=>{
    expect(visualCollisionPolygons(SUNSET_MAP)).toBe(SUNSET_MAP.collisionPolygons);
    expect(visualCollisionPolygons(HAVEN_MAP)).toBe(HAVEN_MAP.collisionPolygons);
    expect(countHoles(SUNSET_MAP)).toBe(10);
  });

  it('fails closed instead of projecting an unaudited revision containing a nonrectangular join', () => {
    const wrong = {
      ...CORRODE_MAP,
      collisionPolygons: CORRODE_MAP.collisionPolygons.map(p => p.id === 'corrode-mid-crate'
        ? { ...p, points: p.points.slice(0, 3) } : p),
    };
    expect(() => visualCollisionPolygons(wrong)).toThrow(/rectangular/);
  });
});

function countHoles(map: TacticalMapData) {
  const n=map.walkableGrid!.resolution, cells=floorMask(map.walkableGrid);
  const visited=new Uint8Array(cells.length);
  let holes=0;
  for(let i=0;i<cells.length;i++){
    if(visited[i] || cells[i])continue;
    let border=false;
    const queue=[i];
    visited[i]=1;
    for(let p=0;p<queue.length;p++){
      const v=queue[p]!, x=v%n, y=Math.floor(v/n);
      if(x===0||y===0||x===n-1||y===n-1)border=true;
      const add=(j:number)=>{
        if(!visited[j] && !cells[j]){visited[j]=1;queue.push(j);}
      };
      if(x>0)add(v-1);
      if(x<n-1)add(v+1);
      if(y>0)add(v-n);
      if(y<n-1)add(v+n);
    }
    if(!border)holes++;
  }
  return holes;
}

describe('Overview keeps the board and site cameras retain all official site corners', ()=>{
  for(const [key,map] of [['corrode',CORRODE_MAP],['summit',SUMMIT_MAP],['sunset',SUNSET_MAP]] as const){
    it(key+' fits both real A/B site rectangles at desktop and tall viewport', ()=>{
      const profile=extraProfiles[key], yaw=profile.overviewYaw!;
      const half=map.coordinateSpace/2;
      const able=(points: Point2D[], origin: Point2D, zoom:number, aspect:number)=>{
        const view=orbitView(zoom,aspect,yaw,map.coordinateSpace);
        for(const point of points){
          const dx=point.x-origin.x, dz=point.y-origin.y;
          const x=dx*Math.cos(yaw)-dz*Math.sin(yaw);
          const y=-(dx*Math.sin(yaw)+dz*Math.cos(yaw))/Math.sqrt(2);
          expect(Math.abs(x)).toBeLessThan(view.halfWidth);
          expect(Math.abs(y)).toBeLessThan(view.halfHeight);
        }
      };
      expect(Object.keys(profile.siteZoom!)).toEqual(map.sites);
      for (const size of [1, 1.2, .7]){
        able([{x:-10,y:-10},{x:-10,y:1010},{x:1010,y:1010},{x:1010,y:-10}],{x:half,y:half},1,size);
        for (const site of map.siteZones){
          expect(mapToStage(site.center,map.coordinateSpace)).toEqual([site.center.x-half,0,site.center.y-half]);
          able(site.boundsPolygon,site.center,profile.siteZoom![site.site]!,size);
          expect(isPointWalkable(map,site.plantPoint)).toBe(true);
        }
      }
    });
  }
});
