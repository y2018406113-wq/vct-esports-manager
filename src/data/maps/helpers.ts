import type {
  BuyBarrierSegment,
  BuyPrepSpot,
  CollisionPolygon,
  NavEdge,
  NavNode,
  NavNodeZone,
  Point2D,
  SiteId,
} from '../../types';

export function barrier(
  id: string,
  side: 'Attack' | 'Defense',
  label: string,
  labelZh: string,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): BuyBarrierSegment {
  return {
    id,
    side,
    label,
    labelZh,
    from: { x: x1, y: y1 },
    to: { x: x2, y: y2 },
  };
}

export function prepSpot(
  id: string,
  side: 'Attack' | 'Defense',
  zone: SiteId | 'Mid',
  callout: string,
  calloutZh: string,
  x: number,
  y: number,
  facingRad: number,
): BuyPrepSpot {
  return {
    id,
    side,
    zone,
    callout,
    calloutZh,
    position: { x, y },
    facingRad,
  };
}

export function rectPoly(x1: number, y1: number, x2: number, y2: number): Point2D[] {
  return [
    { x: x1, y: y1 },
    { x: x2, y: y1 },
    { x: x2, y: y2 },
    { x: x1, y: y2 },
  ];
}

export function outerPerimeterWalls(
  prefix: string,
  thickness = 45,
  sideThickness = 55,
): CollisionPolygon[] {
  return [
    wall(
      `${prefix}-outer-north`,
      'North Perimeter',
      '北侧外墙',
      0,
      0,
      1000,
      thickness,
    ),
    wall(
      `${prefix}-outer-south`,
      'South Perimeter',
      '南侧外墙',
      0,
      1000 - thickness,
      1000,
      1000,
    ),
    wall(
      `${prefix}-outer-west`,
      'West Perimeter',
      '西侧外墙',
      0,
      thickness,
      sideThickness,
      1000 - thickness,
    ),
    wall(
      `${prefix}-outer-east`,
      'East Perimeter',
      '东侧外墙',
      1000 - sideThickness,
      thickness,
      1000,
      1000 - thickness,
    ),
  ];
}

export function wall(
  id: string,
  label: string,
  labelZh: string,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  kind: 'wall' | 'high_wall' = 'wall',
): CollisionPolygon {
  return {
    id,
    label,
    labelZh,
    kind,
    blocksSight: true,
    blocksVision: true,
    blocksBullets: true,
    blocksMovement: true,
    points: rectPoly(x1, y1, x2, y2),
  };
}

export function polyWall(
  id: string,
  label: string,
  labelZh: string,
  points: Point2D[],
  kind: 'wall' | 'high_wall' = 'wall',
): CollisionPolygon {
  return {
    id,
    label,
    labelZh,
    kind,
    blocksSight: true,
    blocksVision: true,
    blocksBullets: true,
    blocksMovement: true,
    points,
  };
}

export function highBox(
  id: string,
  label: string,
  labelZh: string,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): CollisionPolygon {
  return {
    id,
    label,
    labelZh,
    kind: 'high_wall',
    blocksSight: true,
    blocksVision: true,
    blocksBullets: true,
    blocksMovement: true,
    points: rectPoly(x1, y1, x2, y2),
  };
}

export function lowBox(
  id: string,
  label: string,
  labelZh: string,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): CollisionPolygon {
  return {
    id,
    label,
    labelZh,
    kind: 'box',
    blocksSight: false,
    blocksVision: false,
    blocksBullets: true,
    blocksMovement: true,
    points: rectPoly(x1, y1, x2, y2),
  };
}

export interface NavNodeSeed {
  id: string;
  callout: string;
  calloutZh: string;
  zone: NavNodeZone;
  position: Point2D;
}

export function buildNavGraph(
  seeds: NavNodeSeed[],
  edgePairs: Array<[string, string]>,
): { navNodes: NavNode[]; navEdges: NavEdge[] } {
  const posById = new Map<string, Point2D>();
  const neighborSetById = new Map<string, Set<string>>();

  for (const seed of seeds) {
    posById.set(seed.id, seed.position);
    neighborSetById.set(seed.id, new Set());
  }

  const seenEdges = new Set<string>();
  const navEdges: NavEdge[] = [];

  for (const [a, b] of edgePairs) {
    if (a === b) continue;
    const posA = posById.get(a);
    const posB = posById.get(b);
    if (!posA || !posB) {
      throw new Error(`Invalid nav edge (${a} <-> ${b}): missing node seed`);
    }
    const key = a < b ? `${a}::${b}` : `${b}::${a}`;
    if (seenEdges.has(key)) continue;
    seenEdges.add(key);

    neighborSetById.get(a)!.add(b);
    neighborSetById.get(b)!.add(a);

    navEdges.push({
      from: a,
      to: b,
      weight: Number(Math.hypot(posB.x - posA.x, posB.y - posA.y).toFixed(2)),
    });
  }

  const navNodes: NavNode[] = seeds.map((seed) => ({
    ...seed,
    neighbors: [...neighborSetById.get(seed.id)!],
  }));

  return { navNodes, navEdges };
}
