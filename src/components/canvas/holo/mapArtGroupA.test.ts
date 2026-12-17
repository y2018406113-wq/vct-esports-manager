import { describe, expect, it } from 'vitest';
// @ts-expect-error The vendored runtime does not carry TypeScript declarations.
import * as T from './vendor/three.module.js';
import { MAPS_BY_ID } from '../../../data';
import { isPointWalkable } from '../../../engine/Navigation';
import { themes } from './diorama.mjs';
import { mapArt } from './mapArtRegistry.mjs';
import { artBlock, artLandscape } from './mapArtGeometry.mjs';
import { visualCollisionPolygons } from './overlap.mjs';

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
    expect(new T.Box3().setFromObject(g).max.y).toBeLessThan(Math.min(...onDeck));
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
  it('leaves the Abyss undercroft uncapped',()=>{
    const art=mapArt.abyss;
    if(!art)throw new Error("Missing Abyss art");
    expect(art.base?.capY).toBeNull();
    const m=new T.MeshLambertMaterial(),g=artLandscape(MAPS_BY_ID.abyss,m,themes.abyss,art);
    expect(new T.Box3().setFromObject(g).max.y).toBeLessThan(-26);
    g.children[0].geometry.dispose();m.dispose();
  });
});
