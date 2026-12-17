import { describe, expect, it } from 'vitest';
import { MAPS_BY_ID } from '../../../data';
// @ts-expect-error The retained vendored Three.js module has no declarations.
import * as T from './vendor/three.module.js';
// @ts-expect-error These are static JavaScript mesh recipes shared with WebGL.
import { artBlock, artLandscape } from './mapArtGeometry.mjs';
// @ts-expect-error The four art recipes intentionally export plain JS objects.
import { artGroupB } from './mapArtGroupB.mjs';
import { visualCollisionPolygons } from './overlap.mjs';
import { themes } from './diorama.mjs';

const groupB = ['split','sunset','lotus','haven'] as const;

describe('精修微缩沙盘：Split / Sunset / Lotus / Haven', () => {
  it('只驱动四张对应地图，不覆盖 Ascent 或其他组', () => {
    expect(Object.keys(artGroupB).sort()).toEqual([...groupB].sort());
  });

  it.each(groupB)('%s：真实建筑批次保持碰撞地块边界，衬景低于可行地板', (id) => {
    const map = MAPS_BY_ID[id]!;
    const art = artGroupB[id];
    const original = JSON.stringify(map);
    expect(Number.isFinite(art.sun.ambient)).toBe(true);
    expect(Number.isFinite(art.sun.intensity)).toBe(true);
    const material = new T.MeshLambertMaterial({ vertexColors: true });
    const m = map.coordinateSpace / 2;
    const unsafe: string[] = [];
    for (const [i,poly] of visualCollisionPolygons(map).entries()) {
      const g = artBlock(map,poly,i,material,themes[id],art,() => {});
      const box = new T.Box3().setFromObject(g);
      const x = poly.points.map(p=>p.x), z = poly.points.map(p=>p.y);
      if (![box.min.x,box.max.x,box.min.y,box.max.y,box.min.z,box.max.z].every(Number.isFinite) ||
           box.min.x+m < Math.min(...x)-.002 || box.max.x+m > Math.max(...x)+.002 ||
           box.min.z+m < Math.min(...z)-.002 || box.max.z+m > Math.max(...z)+.002) unsafe.push(poly.id);
      for (const mesh of g.children) mesh.geometry?.dispose();
    }
    expect(unsafe).toEqual([]);
    const exterior=artLandscape(map,material,themes[id],art);
    const band=new T.Box3().setFromObject(exterior);
    const altitude=map.navNodes.map(p=>art.heightAt(p.position.x,p.position.y));
    expect(band.max.y).toBeLessThan(Math.min(...altitude));
    expect(Math.max(...altitude)-Math.min(...altitude)).toBeGreaterThan(8);
    expect(Object.keys(art.sitePaint).sort()).toEqual([...map.sites].sort());
    expect(JSON.stringify(map)).toBe(original);
    for (const mesh of exterior.children) mesh.geometry?.dispose();
    material.dispose();
  });
});
