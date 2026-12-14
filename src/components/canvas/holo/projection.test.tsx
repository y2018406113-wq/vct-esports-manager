import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MAPS_BY_ID } from '../../../data';
import { LiveArenaMap } from '../LiveArenaMap';
import { floorMask, fraction, mapToStage, orbitView, shortestTurn, smoothTo } from './projection';

describe('Haven 全息图只读投影', () => {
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

  it('仅 Haven 提供入口，默认和战术标点只用原 2D', () => {
    for (const map of [MAPS_BY_ID.haven, MAPS_BY_ID.bind, MAPS_BY_ID.abyss]) {
      const html = renderToStaticMarkup(<LiveArenaMap map={map} players={[]} />);
      expect(html).toContain('data-testid="tactical-map-canvas"');
      expect(html.includes('arena-mode-holo')).toBe(map.id === 'haven');
      expect(html).not.toContain('holo-stage');
      if (map.id === 'haven') expect(html).toContain('data-mode="2d"');
    }
    const ping = renderToStaticMarkup(<LiveArenaMap map={MAPS_BY_ID.haven} players={[]} pingModeEnabled />);
    expect(ping).toContain('全息视图只读，标点须使用 2D');
    expect(ping).toContain('data-mode="2d"');
  });
});
