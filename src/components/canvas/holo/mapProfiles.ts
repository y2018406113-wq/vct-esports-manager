import type { MapId, SiteId, TacticalMapData } from '../../../types';

export const PRO_MAP_IDS = ['abyss', 'ascent', 'bind', 'corrode', 'haven', 'lotus', 'summit', 'sunset'] as const;

export interface ProMapProfile {
  overviewYaw?: number;
  siteZoom?: Partial<Record<SiteId, number>>;
}

const normalProfiles: Partial<Record<MapId, ProMapProfile>> = {
  abyss: { overviewYaw: -.22, siteZoom: { A: 2.22, B: 2.22 } },
  ascent: { overviewYaw: -.39, siteZoom: { A: 2.27, B: 2.24 } },
  bind: { overviewYaw: -.25, siteZoom: { A: 2.30, B: 2.32 } },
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
