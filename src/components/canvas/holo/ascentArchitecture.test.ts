import { expect, it } from 'vitest';
// @ts-expect-error The retained vendored Three.js build has no TS declarations.
import * as T from './vendor/three.module.js';
import { ASCENT_MAP as map } from '../../../data/maps/ascent';
import { isPointWalkable } from '../../../engine/Navigation';
import { ascentBlock, ascentIsland } from './ascentArchitecture.mjs';
import { ascentDistricts, ascentHeight, ascentProps, ascentReference, projectAscentCallout } from './ascentLayout.mjs';

it('locates the reference callouts without replacing the local navigation',()=>{
  const named=new Map(map.navNodes.map(node=>[node.id,node.position]));
  for(const [id,source] of Object.entries(ascentReference)){
    const api=projectAscentCallout(source,map.coordinateSpace), local=named.get(id);
    expect(local, id).toBeDefined();
    expect(Math.hypot(api.x-local!.x,api.y-local!.y),id).toBeLessThan(32);
    expect(isPointWalkable(map,local!),id).toBe(true);
  }
  const at=(id:string)=>{const n=named.get(id)!;return ascentHeight(n.x,n.y)};
  expect(at('a-heaven')).toBeGreaterThan(17);
  expect(at('b-back')).toBeLessThan(-9);
  expect(at('b-main')).toBeGreaterThan(6);
  expect(at('b-main')).toBeLessThan(at('a-heaven'));
});

it('contains every textured solid and its POV occlusion proxy in the exact original polygon',()=>{
  const before=JSON.stringify(map);
  const half=map.coordinateSpace*.5;
  const m=new T.MeshLambertMaterial();
  const ids=new Set<string>(), escapes:string[]=[];
  for(const poly of map.collisionPolygons){
    const g=ascentBlock(map,poly,m) as InstanceType<typeof T.Group>;
    const bounds=new T.Box3().setFromObject(g);
    const xs=poly.points.map(q=>q.x), zs=poly.points.map(q=>q.y);
    expect(g.children.length,poly.id).toBeGreaterThan(0);
    if(bounds.min.x+half<Math.min(...xs)-.001||bounds.max.x+half>Math.max(...xs)+.001||
      bounds.min.z+half<Math.min(...zs)-.001||bounds.max.z+half>Math.max(...zs)+.001)
      escapes.push(poly.id+': '+JSON.stringify({min:bounds.min,max:bounds.max}));
    ids.add(g.name.slice('ascent:'.length));
    for(const mesh of g.children)mesh.geometry.dispose();
  }
  expect(escapes).toEqual([]);
  expect(ids).toEqual(new Set([...ascentDistricts,...Object.values(ascentProps)]));
  expect(JSON.stringify(map)).toBe(before);
  m.dispose();
});

it('keeps the fractured cliff and rubble below every legal traversable surface',()=>{
  const m=new T.MeshLambertMaterial();
  const cliff=ascentIsland(map.coordinateSpace,m) as InstanceType<typeof T.Group>;
  const b=new T.Box3().setFromObject(cliff);
  // Lowest possible height on the playable surface is -11 at B Boathouse.
  expect(b.max.y).toBeLessThan(-11.5);
  expect(b.min.y).toBeLessThan(-150);
  for(const mesh of cliff.children)mesh.geometry.dispose();
  m.dispose();
});
