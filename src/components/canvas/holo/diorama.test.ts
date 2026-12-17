import { describe, expect, it } from 'vitest';
// @ts-expect-error The retained vendored Three.js build has no TS declarations.
import * as T from './vendor/three.module.js';
import { MAPS_BY_ID } from '../../../data';
import { modelBlock, themes } from './diorama.mjs';
import { visualCollisionPolygons } from './overlap.mjs';
import { clipSiteSurface, siteStencil } from './siteSurface';

describe('微缩沙盘 / 静态层', () => {
  it('每张实况地图各有独立配色', () => {
    const ids = Object.keys(MAPS_BY_ID);
    expect(Object.keys(themes).sort()).toEqual(ids.sort());
    expect(new Set(Object.values(themes).map(theme => theme.roof)).size).toBe(ids.length);
  });
  it.each(Object.values(MAPS_BY_ID))('$id 的建筑与装饰不跨出原墙体、掩体，喷漆字有可用地面', map => {
    const before = JSON.stringify(map);
    const half = map.coordinateSpace / 2;
    const material = new T.MeshLambertMaterial({ vertexColors: true });
    const unsafe: string[] = [];
    visualCollisionPolygons(map).forEach((poly, i) => {
      const group = modelBlock(map, poly, i, material, () => {});
      const box = new T.Box3().setFromObject(group);
      const xs = poly.points.map(p => p.x), zs = poly.points.map(p => p.y);
      const a = { x: Math.min(...xs), y: Math.min(...zs) }, b = { x: Math.max(...xs), y: Math.max(...zs) };
      if (!(box.min.x + half >= a.x - .001 && box.max.x + half <= b.x + .001 &&
        box.min.z + half >= a.y - .001 && box.max.z + half <= b.y + .001)) unsafe.push(poly.id);
    });
    expect(unsafe).toEqual([]);
    for (const site of map.siteZones) {
      const surface = clipSiteSurface(map, site);
      expect(siteStencil(map, site, surface)?.height).toBeGreaterThanOrEqual(40);
    }
    expect(JSON.stringify(map)).toBe(before);
    material.dispose();
  });
});
