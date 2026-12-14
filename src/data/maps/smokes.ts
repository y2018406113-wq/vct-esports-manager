import type { SiteId, SmokeSpot, TacticalMapData } from '../../types';

// 仅对应本游戏 1000×1000 平面、可走栅格和通视线，不是赛事投掷坐标。
export function smoke(
  id: string,
  targetSite: SmokeSpot['targetSite'],
  purpose: SmokeSpot['purpose'],
  name: string,
  nameZh: string,
  x: number,
  y: number,
  sightline: SmokeSpot['sightline'],
  priority = purpose === 'cross' ? 2 : 1,
): SmokeSpot {
  return {
    id, targetSite, purpose, name, nameZh, sightline, priority,
    side: purpose === 'delay' || purpose === 'retake' ? 'Defense' : 'Attack',
    position: { x, y },
    radius: purpose === 'delay' ? 36 : 42,
  };
}

// 战术板、地图实验室和实际施放共用同一套进攻顺序。夹中让出连接通道，不封队友的夹击口。
export function attackSmokeSpots(map: TacticalMapData, site: SiteId | 'Mid', split = false): SmokeSpot[] {
  if (site !== 'Mid' && !map.sites.includes(site)) return [];
  const spots = map.smokeSpots.filter(s => s.side === 'Attack' && s.targetSite === site)
    .sort((a, b) => a.priority - b.priority);
  if (split && site !== 'Mid') {
    const mid = map.smokeSpots.find(s => s.purpose === 'mid');
    if (mid) return [mid, ...spots.filter(s => s.purpose === 'ct')];
  }
  return spots;
}
