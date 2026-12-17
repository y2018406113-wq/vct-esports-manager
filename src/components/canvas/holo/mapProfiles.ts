import type { MapId, SiteId, TacticalMapData } from '../../../types';

export const PRO_MAP_IDS = [
  'abyss', 'ascent', 'bind', 'breeze', 'corrode', 'fracture', 'haven', 'icebox',
  'lotus', 'pearl', 'split', 'summit', 'sunset',
] as const;

export interface ProMapProfile {
  overviewYaw?: number;
  overviewPitch?: number;
  overviewZoom?: number;
  focusInward?: number;
  siteZoom?: Partial<Record<SiteId, number>>;
}

const normalProfiles: Partial<Record<MapId, ProMapProfile>> = {
  abyss: { overviewYaw: -.22, siteZoom: { A: 2.22, B: 2.22 } },
  ascent: { overviewYaw: -.28, overviewPitch: 56*Math.PI/180, overviewZoom: .965, focusInward: .86, siteZoom: { A: 2.27, B: 2.12 } },
  bind: { overviewYaw: -.25, siteZoom: { A: 2.30, B: 2.32 } },
  breeze: { overviewYaw: -.30, siteZoom: { A: 2.22, B: 2.24 } },
  fracture: { overviewYaw: .25, siteZoom: { A: 2.3, B: 2.3 } },
  icebox: { overviewYaw: -.34, overviewPitch: 55*Math.PI/180, overviewZoom: .945, focusInward: .82, siteZoom: { A: 2.24, B: 2.08 } },
  pearl: { overviewYaw: .28, siteZoom: { A: 2.36, B: 2.34 } },
  split: { overviewYaw: -.32, siteZoom: { A: 2.45, B: 2.52 } },
  haven: { overviewYaw: -.32, siteZoom: { A: 2.45, B: 2.45, C: 2.45 } },
  lotus: { overviewYaw: .34, siteZoom: { A: 2.30, B: 2.42, C: 2.30 } },
};

export function proMapProfile(id: MapId, overrides: Partial<Record<MapId, ProMapProfile>> = {}): ProMapProfile {
  return overrides[id] ?? normalProfiles[id] ?? {};
}

export function supportsProMap(map: TacticalMapData): boolean {
  return (PRO_MAP_IDS as readonly MapId[]).includes(map.id) && !map.scoreOnly &&
    Boolean(map.walkableGrid && map.siteZones.length && map.collisionPolygons.length);
}
