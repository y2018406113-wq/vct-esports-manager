import type {
  CollisionPolygon,
  MapCalloutLabel,
  MapId,
  MapWalkableGrid,
  NavNodeZone,
  Point2D,
  PostPlantSpot,
  RetakeNode,
  SiteId,
  SiteZone,
  SmokeSpot,
  TacticalMapData,
} from '../../types';
import { barrier, buildNavGraph, highBox, lowBox, prepSpot, rectPoly } from './helpers';

/** Compact nav seed: [id, x, y, zone, callout?, calloutZh?] */
export type NavTuple = [string, number, number, NavNodeZone, string?, string?];
/** Compact cover rect: ['low'|'high', id, label, labelZh, x1, y1, x2, y2] */
export type CoverTuple = ['low' | 'high', string, string, string, number, number, number, number];
/** Compact smoke spot: [id, name, nameZh, side, targetSite, x, y, radius, priority] */
export type SmokeTuple = [
  string, string, string, 'Attack' | 'Defense', SiteId | 'Mid', number, number, number, number,
];
/** Compact retake: [id, targetSite, callout, calloutZh, stagingX, stagingY, entryX, entryY, waitSyncSec] */
export type RetakeTuple = [
  string, SiteId, string, string, number, number, number, number, number,
];
/** Compact post-plant: [id, site, callout, calloutZh, x, y, watchX, watchY, role] */
export type PostPlantTuple = [
  string, SiteId, string, string, number, number, number, number, PostPlantSpot['role'],
];
/** Compact barrier: [id, label, labelZh, x1, y1, x2, y2] (side is implicit) */
export type BarrierTuple = [string, string, string, number, number, number, number];
/** Compact prep spot: [id, zone, callout, calloutZh, x, y, facingRad] (side is implicit) */
export type PrepSpotTuple = [string, SiteId | 'Mid', string, string, number, number, number];

export interface ExpansionSiteSpec {
  site: SiteId;
  nameZh: string;
  center: Point2D;
  plantPoint: Point2D;
  plantOutline: [number, number][];
  attackApproaches?: SiteZone['attackApproaches'];
  boundsRect: [number, number, number, number];
  defaultPostPlantPositions: Point2D[];
}

export interface ExpansionMapSpec {
  id: MapId;
  name: string;
  nameZh: string;
  attackWinBias: number;
  sideBiasLabel: string;
  defaultAttackStyle: string;
  defaultDefenseStyle: string;
  assetPath: string;
  attackerSpawn: Point2D;
  defenderSpawn: Point2D;
  attackBoundsPolygon: Point2D[];
  secondSpawn?: TacticalMapData['spawnZones']['attack']['secondSpawn'];
  defenseBoundsRect: [number, number, number, number];
  attackDefaultPositions: Point2D[];
  defenseDefaultPositions: Point2D[];
  walkableGrid: MapWalkableGrid;
  voidWalls: CollisionPolygon[];
  covers: CoverTuple[];
  navNodes: NavTuple[];
  navEdges: Array<[string, string]>;
  sites: ExpansionSiteSpec[];
  smokeSpots: SmokeTuple[];
  retakeNodes: RetakeTuple[];
  postPlantSpots: PostPlantTuple[];
  attackBarriers: BarrierTuple[];
  defenseBarriers: BarrierTuple[];
  attackPrepSpots: PrepSpotTuple[];
  defensePrepSpots: PrepSpotTuple[];
  calloutLabels?: MapCalloutLabel[];
}

function pt(x: number, y: number): Point2D {
  return { x, y };
}

/**
 * Data factory for the three expansion maps (Fracture / Pearl / Split).
 * Tactical coordinates are calibrated against the user-supplied 1024px
 * minimaps (scaled to the 0-1000 space); walkable grids and void walls are
 * provided separately by `./expansionGrids`.
 */
export function buildExpansionMap(spec: ExpansionMapSpec): TacticalMapData {
  const { navNodes, navEdges } = buildNavGraph(
    spec.navNodes.map(([id, x, y, zone, callout, calloutZh]) => ({
      id,
      callout: callout ?? `Waypoint ${id}`,
      calloutZh: calloutZh ?? `路径点 ${id}`,
      zone,
      position: pt(x, y),
    })),
    spec.navEdges,
  );

  const attackPrepPositions = spec.attackPrepSpots.map(([, , , , x, y]) => pt(x, y));
  const defensePrepPositions = spec.defensePrepSpots.map(([, , , , x, y]) => pt(x, y));

  return {
    id: spec.id,
    name: spec.name,
    nameZh: spec.nameZh,
    activeInPool: false,
    coordinateSpace: 1000,
    sites: spec.sites.map((s) => s.site),
    attackWinBias: spec.attackWinBias,
    defenseWinBias: Number((1 - spec.attackWinBias).toFixed(3)),
    sideBiasLabel: spec.sideBiasLabel,
    defaultAttackStyle: spec.defaultAttackStyle,
    defaultDefenseStyle: spec.defaultDefenseStyle,
    assetPath: spec.assetPath,
    attackerSpawn: spec.attackerSpawn,
    defenderSpawn: spec.defenderSpawn,
    walkableGrid: spec.walkableGrid,
    spawnZones: {
      attack: {
        side: 'Attack',
        boundsPolygon: spec.attackBoundsPolygon,
        secondSpawn: spec.secondSpawn,
        defaultPositions: spec.attackDefaultPositions,
      },
      defense: {
        side: 'Defense',
        boundsPolygon: rectPoly(...spec.defenseBoundsRect),
        defaultPositions: spec.defenseDefaultPositions,
      },
    },
    collisionPolygons: [
      ...spec.voidWalls,
      ...spec.covers.map(([kind, id, label, labelZh, x1, y1, x2, y2]) =>
        kind === 'high' ? highBox(id, label, labelZh, x1, y1, x2, y2) : lowBox(id, label, labelZh, x1, y1, x2, y2),
      ),
    ],
    navNodes,
    navEdges,
    siteZones: spec.sites.map(
      (s): SiteZone => ({
        site: s.site,
        nameZh: s.nameZh,
        center: s.center,
        plantPoint: s.plantPoint,
        plantPolygon: s.plantOutline.map(([x, y]) => pt(x, y)),
        attackApproaches: s.attackApproaches,
        boundsPolygon: rectPoly(...s.boundsRect),
        defaultPostPlantPositions: s.defaultPostPlantPositions,
      }),
    ),
    smokeSpots: spec.smokeSpots.map(
      ([id, name, nameZh, side, targetSite, x, y, radius, priority]): SmokeSpot => ({
        id, name, nameZh, side, targetSite, position: pt(x, y), radius, priority,
      }),
    ),
    retakeNodes: spec.retakeNodes.map(
      ([id, targetSite, callout, calloutZh, sx, sy, ex, ey, waitSyncSec]): RetakeNode => ({
        id,
        targetSite,
        callout,
        calloutZh,
        stagingPosition: pt(sx, sy),
        entryPosition: pt(ex, ey),
        waitSyncSec,
      }),
    ),
    postPlantSpots: spec.postPlantSpots.map(
      ([id, site, callout, calloutZh, x, y, wx, wy, role]): PostPlantSpot => ({
        id,
        site,
        callout,
        calloutZh,
        position: pt(x, y),
        watchPoint: pt(wx, wy),
        role,
      }),
    ),
    buyBarriers: {
      attack: spec.attackBarriers.map(([id, label, labelZh, x1, y1, x2, y2]) =>
        barrier(id, 'Attack', label, labelZh, x1, y1, x2, y2),
      ),
      defense: spec.defenseBarriers.map(([id, label, labelZh, x1, y1, x2, y2]) =>
        barrier(id, 'Defense', label, labelZh, x1, y1, x2, y2),
      ),
      attackPrepPositions,
      defensePrepPositions,
      attackPrepSpots: spec.attackPrepSpots.map(([id, zone, callout, calloutZh, x, y, facingRad]) =>
        prepSpot(id, 'Attack', zone, callout, calloutZh, x, y, facingRad),
      ),
      defensePrepSpots: spec.defensePrepSpots.map(([id, zone, callout, calloutZh, x, y, facingRad]) =>
        prepSpot(id, 'Defense', zone, callout, calloutZh, x, y, facingRad),
      ),
    },
    calloutLabels: spec.calloutLabels,
  };
}
