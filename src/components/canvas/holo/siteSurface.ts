import { isPointWalkable, pointInPolygon } from '../../../engine/Navigation';
import type { Point2D, SiteZone, TacticalMapData } from '../../../types';

type Segment = readonly [Point2D, Point2D];
interface RasterRow { x: number; y: number; length: number }

export interface SiteSurface {
  /** Normalized to the original map axes, all positions are in map units. */
  tiles: RasterRow[];
  outline: Segment[];
  decal: { center: Point2D; width: number; height: number } | null;
}

function joinEdges(groups: Map<number, number[]>, horizontal: boolean, step: number): Segment[] {
  const segments: Segment[] = [];
  for (const [fixed, raw] of groups) {
    const sorted = raw.sort((a, b) => a - b);
    const point = (p: number) => horizontal ? { x: p * step, y: fixed * step } : { x: fixed * step, y: p * step };
    let from = sorted[0]!, last = from;
    for (const v of sorted.slice(1)) {
      if (v === last + 1) { last = v; continue; }
      segments.push([point(from), point(last + 1)]);
      from = last = v;
    }
    segments.push([point(from), point(last + 1)]);
  }
  return segments;
}

/**
 * Display-only site surface. Every accepted 4-unit tile sits inside the authored
 * plant polygon and source floor/cover. No cells, polygons or nav data are edited.
 */
export function clipSiteSurface(map: TacticalMapData, site: SiteZone): SiteSurface {
  const res = map.walkableGrid!.resolution, step = map.coordinateSpace / res;
  const regions = site.plantPolygon;
  const low = (axis: keyof Point2D) => Math.max(0, Math.floor(Math.min(...regions.map(p => p[axis])) / step));
  const high = (axis: keyof Point2D) => Math.min(res-1, Math.ceil(Math.max(...regions.map(p => p[axis])) / step));
  const width = high('x') - low('x') + 1, height = high('y') - low('y') + 1;
  const x0 = low('x'), y0 = low('y');
  const mask = new Uint8Array(width * height);
  const tiles: RasterRow[] = [];
  const choices: Point2D[] = [];
  const legal = (x: number, y: number) => {
    const at = { x, y };
    return pointInPolygon(at, regions) && isPointWalkable(map, at, 0);
  };
  const inset = .013;
  for (let iy=0; iy<height; iy++) {
    const gy = y0 + iy, top = gy * step, bottom = top + step;
    let run = -1;
    for (let ix=0; ix<=width; ix++) {
      const gx = x0 + ix, x = gx * step, r = x + step;
      if (ix < width && legal(x + step/2, top + step/2) &&
          legal(x + inset, top + inset) && legal(r - inset, top + inset) &&
          legal(x + inset, bottom - inset) && legal(r - inset, bottom - inset)) {
        mask[iy * width + ix] = 1;
        choices.push({ x: x + step/2, y: top + step/2 });
        if (run < 0) run = ix;
      } else if (run >= 0) {
        tiles.push({ x: (x0 + run) * step, y: top, length: (ix - run) * step });
        run = -1;
      }
    }
  }
  const h = new Map<number, number[]>(), v = new Map<number, number[]>();
  function edge(groups: Map<number, number[]>, fixed: number, along: number) {
    const current = groups.get(fixed) ?? [];
    current.push(along);
    groups.set(fixed, current);
  }
  const active = (x: number, y: number) => x >= 0 && y >= 0 && x < width && y < height && mask[y*width+x] === 1;
  for(let y=0;y<height;y++) for(let x=0;x<width;x++) {
    if(!active(x,y)) continue;
    if(!active(x,y-1)) edge(h, y0+y, x0+x);
    if(!active(x,y+1)) edge(h, y0+y+1, x0+x);
    if(!active(x-1,y)) edge(v, x0+x, y0+y);
    if(!active(x+1,y)) edge(v, x0+x+1, y0+y);
  }

  const ideal = site.center;
  const distance = (p: Point2D) => (p.x - ideal.x)**2 + (p.y - ideal.y)**2;
  choices.sort((a,b) => distance(a)-distance(b));
  let decal: SiteSurface['decal'] = null;
  for(const [dw,dh] of [[54,64],[47,56],[40,48],[34,40],[27,32],[20,24],[14,16],[9,10]] as const) {
    const center = choices.find(p => {
      const xs = Math.floor((p.x-dw/2)/step) - x0, xe = Math.floor((p.x+dw/2)/step) - x0;
      const ys = Math.floor((p.y-dh/2)/step) - y0, ye = Math.floor((p.y+dh/2)/step) - y0;
      for(let y=ys;y<=ye;y++)for(let x=xs;x<=xe;x++)if(!active(x,y))return false;
      return true;
    });
    if(center){decal={center,width:dw,height:dh};break}
  }
  return { tiles, outline: [...joinEdges(h,true,step), ...joinEdges(v,false,step)], decal };
}

/** The plant colour is always exact; its larger stencil may need adjacent
 * walkable paving (e.g. the container occupies nearly all of Bind B). */
export function siteStencil(map: TacticalMapData, site: SiteZone, surface: SiteSurface) {
  if (surface.decal && surface.decal.height >= 56) return surface.decal;
  const alternate = clipSiteSurface(map, { ...site, plantPolygon: site.boundsPolygon }).decal;
  return alternate && alternate.height > (surface.decal?.height ?? 0) ? alternate : surface.decal;
}
