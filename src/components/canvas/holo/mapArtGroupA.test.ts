import { describe, expect, it } from 'vitest';
// @ts-expect-error The vendored runtime does not carry TypeScript declarations.
import * as T from './vendor/three.module.js';
import { MAPS_BY_ID } from '../../../data';
import { isPointWalkable, isSegmentWalkable } from '../../../engine/Navigation';
import { themes } from './diorama.mjs';
import { mapArt } from './mapArtRegistry.mjs';
import { artBlock, artLandscape } from './mapArtGeometry.mjs';
import { visualCollisionPolygons } from './overlap.mjs';

// This is the actual fractured support under B Danger, not a general waiver
// for tall scenery on Abyss. Triangles that even partly leave this calibrated
// footing still participate in the original undercroft height checks.
function abyssUndercroft(group: any, center: number) {
  const lip: { x: number; y: number; z: number }[] = [];
  let backgroundTop = -Infinity;
  group.updateMatrixWorld(true);
  for (const mesh of group.children) {
    const geometry = mesh.geometry;
    const positions = geometry.getAttribute('position');
    const index = geometry.getIndex();
    const count = index?.count ?? positions.count;
    const at = (i: number) => {
      const v = new T.Vector3().fromBufferAttribute(positions, index ? index.getX(i) : i).applyMatrix4(mesh.matrixWorld);
      return { x: v.x + center, y: v.y, z: v.z + center };
    };
    for (let i = 0; i < count; i += 3) {
      const triangle = [at(i), at(i + 1), at(i + 2)];
      if (triangle.every(p => p.x >= 528 && p.x <= 585 && p.z >= 916 && p.z <= 972)) {
        lip.push(...triangle.filter(p => p.y >= -26));
      } else {
        backgroundTop = Math.max(backgroundTop, ...triangle.map(p => p.y));
      }
    }
  }
  return { lip, backgroundTop };
}

describe('Bind / Icebox / Breeze / Abyss miniature hand-detailing',()=>{
  it.each(['bind','icebox','breeze','abyss'] as const)('%s keeps its textured structures in the original collision lots',id=>{
    const map=MAPS_BY_ID[id], art=mapArt[id], s=map.coordinateSpace/2, m=new T.MeshLambertMaterial();
    if(!art)throw new Error("Missing art for "+id);
    const snapshot=JSON.stringify(map);
    const suspects:string[]=[];
    expect(art).toBeTruthy();
    for(const [i,poly] of visualCollisionPolygons(map).entries()) {
      const g=artBlock(map,poly,i,m,themes[id],art,()=>{});
      if(!g.children.length)continue; // intentionally exposed cliff/cave edges
      const p=new T.Box3().setFromObject(g);
      const xs=poly.points.map(v=>v.x),zs=poly.points.map(v=>v.y);
      if(p.min.x+s<Math.min(...xs)-.001||p.min.z+s<Math.min(...zs)-.001||
        p.max.x+s>Math.max(...xs)+.001||p.max.z+s>Math.max(...zs)+.001){
        suspects.push(poly.id+' '+JSON.stringify([p.min.x+s,p.min.z+s,p.max.x+s,p.max.z+s]));
      }
      for(const o of g.children)o.geometry.dispose();
    }
    expect(suspects).toEqual([]);
    expect(JSON.stringify(map)).toBe(snapshot);
    const onDeck=map.navNodes.filter(n=>isPointWalkable(map,n.position)).map(n=>art.heightAt?.(n.position.x,n.position.y)??0);
    expect(onDeck.length).toBeGreaterThan(20);
    expect(Math.max(...onDeck)-Math.min(...onDeck)).toBeGreaterThan(14);
    const g=artLandscape(map,m,themes[id],art);
    const backgroundTop = id === 'abyss' ? abyssUndercroft(g, s).backgroundTop : new T.Box3().setFromObject(g).max.y;
    expect(backgroundTop).toBeLessThan(Math.min(...onDeck));
    for(const o of g.children)o.geometry.dispose();
    m.dispose();
  });
  it('preserves the Icebox height hierarchy across the named original routes',()=>{
    const art=mapArt.icebox;
    if(!art?.heightAt)throw new Error('Missing Icebox relief');
    const h=art.heightAt;
    const map=MAPS_BY_ID.icebox, node=new Map(map.navNodes.map(n=>[n.id,n.position]));
    const at=(id:string)=>{const p=node.get(id)!;expect(isPointWalkable(map,p),id).toBe(true);return h(p.x,p.y)};
    expect(at('tube')-at('mid-street')).toBeGreaterThan(17);
    expect(at('kitchen')-at('mid-street')).toBeGreaterThan(8);
    expect(at('mid-top')-at('mid-street')).toBeGreaterThan(10);
    expect(at('a-back')-at('a-belt')).toBeGreaterThan(12);
    expect(at('b-entry')).toBeLessThan(at('a-back'));
  });
  it('retains the three uncapped Abyss drops and supports only the new B Danger deck between two open gaps',()=>{
    const art=mapArt.abyss, map=MAPS_BY_ID.abyss, center=map.coordinateSpace/2;
    if(!art?.heightAt)throw new Error("Missing Abyss relief");
    expect(art.base?.capY).toBeNull();
    const m=new T.MeshLambertMaterial({ side: T.DoubleSide }),g=artLandscape(map,m,themes.abyss,art);
    const { lip, backgroundTop } = abyssUndercroft(g, center);
    expect(backgroundTop).toBeLessThan(-26);
    expect([Math.min(...lip.map(p=>p.x)),Math.min(...lip.map(p=>p.z)),
      Math.max(...lip.map(p=>p.x)),Math.max(...lip.map(p=>p.z))]).toEqual([528,916,585,972]);
    for (const { x,y,z } of lip) {
      expect(isPointWalkable(map,{x,y:z})).toBe(true);
      expect(y).toBeCloseTo(art.heightAt(x,z)-2.2,4);
    }

    const probes=[{x:445,y:212},{x:427,y:449},{x:598,y:830}];
    expect(map.ledgeJumps).toHaveLength(2);
    for (const {from,to} of map.ledgeJumps!) {
      expect(isPointWalkable(map,from,2)&&isPointWalkable(map,to,2)).toBe(true);
      expect(isSegmentWalkable(map,from,to,2)).toBe(false);
      probes.push({x:(from.x+to.x)/2,y:(from.y+to.y)/2});
    }
    const ray=new T.Raycaster(undefined,undefined,0,285);
    for (const { x,y } of probes) {
      expect(isPointWalkable(map,{x,y}),`floor at ${x},${y}`).toBe(false);
      ray.set(new T.Vector3(x-center,40,y-center),new T.Vector3(0,-1,0));
      expect(ray.intersectObjects(g.children,false),`physical cap at ${x},${y}`).toHaveLength(0);
    }
    for(const o of g.children)o.geometry.dispose();
    m.dispose();
  });
});
