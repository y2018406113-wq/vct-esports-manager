import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MAPS_BY_ID } from '../../../data';
import { LiveArenaMap } from '../LiveArenaMap';
import { PRO_MAP_IDS, proMapProfile, supportsProMap } from './mapProfiles';
import { clipSiteSurface } from './siteSurface';
import { isPointWalkable, pointInPolygon } from '../../../engine/Navigation';
import { floorMask, fraction, mapToStage, orbitView, shortestTurn, smoothTo } from './projection';

describe('全十三图微缩沙盘只读投影', () => {
  it('保持官方坐标、网格方向、开口和三包点，不重写数据', () => {
    const haven = MAPS_BY_ID.haven;
    const original = JSON.stringify(haven);
    const grid = haven.walkableGrid!;
    const mask = floorMask(grid);
    const size = grid.resolution;
    expect(mask).toHaveLength(size ** 2);
    expect(mask[0]).toBe(0);
    const resample = (x: number, y: number) => mask[Math.floor(y / 1000 * size) * size + Math.floor(x / 1000 * size)];
    for (const key of ['atk-spawn', 'a-long', 'mid-courtyard', 'b-site', 'c-long']) {
      const point = haven.navNodes.find(n => n.id === key)!.position;
      expect(resample(point.x, point.y), key).toBe(255);
      expect(mapToStage(Object.freeze({ ...point }), 1000, 8)).toEqual([point.x-500, 8, point.y-500]);
    }
    const occupied = mask.reduce((n, x) => n + Number(x === 255), 0);
    expect(occupied).toBeGreaterThan(size ** 2 * .2);
    expect(occupied).toBeLessThan(size ** 2 * .75);
    expect(haven.siteZones.map(z => z.site)).toEqual(['A', 'B', 'C']);
    expect(JSON.stringify(haven)).toBe(original);
  });

  it('轨道缩放逐步趋近，默认全图不裁掉 1000 坐标框，衰减为实际剩余比例', () => {
    expect(orbitView(1, 1, .55, 1000).halfWidth).toBeGreaterThan(700);
    expect(orbitView(2.45, 1, .55, 1000).halfWidth).toBeLessThan(500);
    let current = 1;
    for (let frame = 0; frame < 60; frame++) {
      const next = smoothTo(current, 2.45, 1/60);
      expect(next).toBeGreaterThanOrEqual(current);
      expect(next).toBeLessThanOrEqual(2.45);
      current = next;
    }
    expect(current).toBeCloseTo(2.45, 4);
    expect(shortestTurn(Math.PI-.01, -Math.PI+.02)).toBeCloseTo(.03);
    expect(fraction(8, 16)).toBe(.5);
    expect(fraction(-1, 16)).toBe(0);
    expect(fraction(0, 0)).toBe(0);
  });

  it('全部 13 张实况图提供入口，默认和战术标点只用原 2D', () => {
    const ids=Object.keys(MAPS_BY_ID).filter(id=>supportsProMap(MAPS_BY_ID[id as keyof typeof MAPS_BY_ID]));
    expect(ids).toHaveLength(13);
    expect(ids.sort()).toEqual(PRO_MAP_IDS);
    for (const map of Object.values(MAPS_BY_ID)) {
      const html = renderToStaticMarkup(<LiveArenaMap map={map} players={[]} />);
      expect(html).toContain('data-testid="tactical-map-canvas"');
      expect(html.includes('arena-mode-holo')).toBe(supportsProMap(map));
      expect(html).not.toContain('holo-stage');
      if (supportsProMap(map)) expect(html).toContain('data-mode="2d"');
    }
    const ping = renderToStaticMarkup(<LiveArenaMap map={MAPS_BY_ID.haven} players={[]} pingModeEnabled />);
    expect(ping).toContain('全息视图只读，标点须使用 2D');
    expect(ping).toContain('data-mode="2d"');
  });

  it('全部包点从原多边形和合法格网取样，贴片/边框不越界不踩孔，地图不被修改', () => {
    for (const id of PRO_MAP_IDS) {
      const map = MAPS_BY_ID[id];
      const before = JSON.stringify(map);
      const unit = map.coordinateSpace / map.walkableGrid!.resolution;
      expect(map.sites).toEqual(map.siteZones.map(site => site.site));
      for (const site of map.siteZones) {
        const surface = clipSiteSurface(map, site);
        const allowed = (p: {x: number; y: number}) =>
          pointInPolygon(p,site.plantPolygon) && isPointWalkable(map,p,0);
        expect(surface.tiles.length, id + '/' + site.site).toBeGreaterThan(0);
        expect(surface.outline.length).toBeGreaterThan(2);
        for (const tile of surface.tiles) {
          for (let x=unit/2;x<tile.length;x+=unit) expect(allowed({x:tile.x+x,y:tile.y+unit/2})).toBe(true);
        }
        expect(surface.decal,id + '/' + site.site).not.toBeNull();
        const d=surface.decal!;
        for (const sign of [-1,1]) for (const other of [-1,1])
          expect(allowed({x:d.center.x+sign*d.width/2,y:d.center.y+other*d.height/2})).toBe(true);
      }
      expect(JSON.stringify(map)).toBe(before);
    }
  });

  it('Abyss、Ascent、Bind 和 Lotus 使用各自真实包点配置，Haven 镜头不变', () => {
    for(const id of ['abyss','ascent','bind','lotus','haven'] as const) {
      const profile=proMapProfile(id);
      expect(Number.isFinite(profile.overviewYaw)).toBe(true);
      expect(Object.keys(profile.siteZoom ?? {})).toEqual(MAPS_BY_ID[id].sites);
    }
    expect(proMapProfile('haven')).toEqual({overviewYaw:-.32,siteZoom:{A:2.45,B:2.45,C:2.45}});
  });
});
