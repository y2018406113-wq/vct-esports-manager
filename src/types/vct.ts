export type RegionId = 'CN' | 'Pacific' | 'Americas' | 'EMEA';
export type SeasonGroup = 'Alpha' | 'Omega';

export interface RegionConfig {
  id: RegionId;
  nameZh: string;
  nameEn: string;
  shortName: string;
  themeColor: string;
  accentColor: string;
  internationalSlots: number;
  description: string;
}

export type AgentRole = 'Duelist' | 'Initiator' | 'Controller' | 'Sentinel';
export type PlayerRole = AgentRole | 'Flex';

export type UtilityType =
  | 'smoke'
  | 'flash'
  | 'recon'
  | 'molly'
  | 'mobility'
  | 'suppress'
  | 'lockdown'
  | 'trap'
  | 'wall'
  | 'heal'
  | 'revive'
  | 'shield'
  | 'projectile';

export type AbilitySlot = 'C' | 'Q' | 'E' | 'X';

export interface AgentAbility {
  slot: AbilitySlot;
  id: string;
  name: string;
  nameZh: string;
  utilityType: UtilityType;
  durationSec: number;
  rangeMeters: number;
  radiusMeters: number;
  charges: number;
  ultPoints?: number;
  cost: number;
  castTimeSec: number;
  description: string;
}

export type CounterRuleType =
  | 'suppress'
  | 'destroy'
  | 'block_los'
  | 'displace'
  | 'reveal'
  | 'anti_entry';

export interface AgentCounterRule {
  id: string;
  sourceAbilitySlot: AbilitySlot;
  counterType: CounterRuleType;
  targetRoles?: AgentRole[];
  targetAgentIds?: string[];
  targetUtilityTypes?: UtilityType[];
  description: string;
}

export interface Agent {
  id: string;
  name: string;
  nameZh: string;
  role: AgentRole;
  color: string;
  iconPath: string;
  abilities: AgentAbility[];
  counters: AgentCounterRule[];
}

export type WeaponCategory =
  | 'Sidearm'
  | 'SMG'
  | 'Rifle'
  | 'Sniper'
  | 'Shotgun'
  | 'Heavy';

export type BuyTier = 'Eco' | 'Half' | 'Force' | 'Full';
export type WallPenetration = 'Low' | 'Medium' | 'High';

export interface DamageFalloffBand {
  minMeters: number;
  maxMeters: number;
  head: number;
  body: number;
  leg: number;
}

export interface Weapon {
  id: string;
  name: string;
  nameZh: string;
  category: WeaponCategory;
  cost: number;
  killReward: number;
  buyTier: BuyTier;
  damageFalloff: DamageFalloffBand[];
  headshotMultiplier: number;
  baseHeadshotTendency: number;
  effectiveRangeMeters: number;
  fireRate: number;
  magazineSize: number;
  adsZoom?: number;
  /** Magazine downtime used by the simulation for these weapons. */
  reloadSec?: number;
  /** In-game hit probability added to a settled first shot, not real spread in degrees. */
  firstShotBonus?: number;
  wallPenetration: WallPenetration;
  svgPath: string;
}

export type ActiveMapId =
  | 'abyss'
  | 'bind'
  | 'corrode'
  | 'haven'
  | 'lotus'
  | 'summit'
  | 'sunset';

// Legacy saves only guarantee mastery for the original eight maps.
type BaseMapId = ActiveMapId | 'ascent';
export type LayoutMapId = BaseMapId | 'split' | 'fracture' | 'pearl' | 'icebox' | 'breeze';
export type MapId = LayoutMapId;
export type SiteId = 'A' | 'B' | 'C';

export interface Point2D {
  x: number;
  y: number;
}

export interface CollisionPolygon {
  id: string;
  label: string;
  labelZh?: string;
  kind: 'wall' | 'box' | 'high_wall';
  blocksSight: boolean;
  blocksVision: boolean;
  blocksBullets: boolean;
  blocksMovement?: boolean;
  points: Point2D[];
}

export type NavNodeZone =
  | 'A'
  | 'B'
  | 'C'
  | 'Mid'
  | 'AttackerSpawn'
  | 'DefenderSpawn';

export interface NavNode {
  id: string;
  callout: string;
  calloutZh: string;
  zone: NavNodeZone;
  position: Point2D;
  neighbors: string[];
}

export interface NavEdge {
  from: string;
  to: string;
  weight: number;
}

export interface SpawnZone {
  side: 'Attack' | 'Defense';
  boundsPolygon: Point2D[];
  secondSpawn?: { center: Point2D; boundsPolygon: Point2D[] };
  defaultPositions: Point2D[];
}

export interface SiteZone {
  /** Independent staging routes when attackers start on opposite sides. */
  attackApproaches?: { lobby: Point2D; choke: Point2D }[];
  /** Optional default defensive angles for maps where inferred slots overlap. */
  defenseHoldPositions?: readonly { position: Point2D; watch: Point2D }[];
  site: SiteId;
  nameZh?: string;
  center: Point2D;
  plantPoint: Point2D;
  plantPolygon: Point2D[];
  boundsPolygon: Point2D[];
  defaultPostPlantPositions: Point2D[];
}

export interface SmokeSpot {
  id: string;
  name: string;
  nameZh: string;
  side: 'Attack' | 'Defense';
  targetSite: SiteId | 'Mid';
  purpose: 'ct' | 'cross' | 'mid' | 'delay' | 'retake';
  /** 需要封住的通视线，两端是本图的导航节点。 */
  sightline: [string, string];
  position: Point2D;
  radius: number;
  priority: number;
}

export interface RetakeNode {
  id: string;
  targetSite: SiteId;
  callout: string;
  calloutZh: string;
  stagingPosition: Point2D;
  entryPosition: Point2D;
  waitSyncSec: number;
  /** Optional final junction and cover angle used only once the spike is planted. */
  postPlantRoute?: { stagingPosition: Point2D; entryPosition: Point2D };
}

export interface PostPlantSpot {
  id: string;
  site: SiteId;
  callout: string;
  calloutZh: string;
  position: Point2D;
  watchPoint: Point2D;
  role: 'anchor' | 'crossfire' | 'lurk';
}

export interface MapFeatureMarker {
  id: string;
  kind: 'teleporter' | 'revolving_door' | 'breakable_door' | 'ascender';
  label: string;
  labelZh: string;
  position: Point2D;
  targetPosition?: Point2D;
  radius?: number;
}

export interface BuyBarrierSegment {
  id: string;
  side: 'Attack' | 'Defense';
  label: string;
  labelZh: string;
  from: Point2D;
  to: Point2D;
}

export interface BuyPrepSpot {
  id: string;
  side: 'Attack' | 'Defense';
  zone: SiteId | 'Mid';
  callout: string;
  calloutZh: string;
  position: Point2D;
  facingRad: number;
}

export interface MapBuyBarriers {
  attack: BuyBarrierSegment[];
  defense: BuyBarrierSegment[];
  attackPrepPositions: Point2D[];
  defensePrepPositions: Point2D[];
  attackPrepSpots: BuyPrepSpot[];
  defensePrepSpots: BuyPrepSpot[];
}

export interface MapCalloutLabel {
  id: string;
  text: string;
  textZh?: string;
  position: Point2D;
  zone?: SiteId | 'Mid' | 'Spawn';
}

export interface MapWalkableGrid {
  resolution: number;
  floorBitsBase64: string;
}

/** Authored takeoff/landing pair, traversable both ways, but never ordinary floor. */
export interface LedgeJumpLink {
  from: Point2D;
  to: Point2D;
  durationSec: number;
}

export interface TacticalMapData {
  id: MapId;
  name: string;
  nameZh: string;
  activeInPool: boolean;
  /** Score simulation may use this named map without a tactical layout. */
  scoreOnly?: true;
  coordinateSpace: 1000;
  sites: SiteId[];
  attackWinBias: number;
  defenseWinBias: number;
  sideBiasLabel?: string;
  defaultAttackStyle: string;
  defaultDefenseStyle: string;
  assetPath: string;
  attackerSpawn: Point2D;
  defenderSpawn: Point2D;
  spawnZones: {
    attack: SpawnZone;
    defense: SpawnZone;
  };
  walkableGrid?: MapWalkableGrid;
  collisionPolygons: CollisionPolygon[];
  navNodes: NavNode[];
  navEdges: NavEdge[];
  ledgeJumps?: readonly LedgeJumpLink[];
  siteZones: SiteZone[];
  smokeSpots: SmokeSpot[];
  retakeNodes: RetakeNode[];
  postPlantSpots: PostPlantSpot[];
  buyBarriers: MapBuyBarriers;
  calloutLabels?: MapCalloutLabel[];
  mapFeatures?: MapFeatureMarker[];
}

export type PlayerTraitId =
  | 'entry_aggro'
  | 'operator_ace'
  | 'clutch_master'
  | 'streaky'
  | 'slow_starter'
  | 'big_game'
  | 'refrag_specialist'
  | 'lurker'
  | 'eco_hunter'
  | 'save_instinct';

export interface PlayerAttributes {
  aim: number;
  gameSense: number;
  clutch: number;
  utility: number;
  composure: number;
}

/** Career-local overrides. Absent = derive from the current role, traits and ratings. */
export interface MicroStyle {
  aggression: number;
  lurk: number;
  clutchIQ: number;
  discipline: number;
}

export interface PersonalSideSkills {
  attackSkill?: number;
  defenseSkill?: number;
}

export interface CustomAcademyProgress {
  potential: number;
  initialRating: number;
  points: number;
  year: number;
  startRating: number;
}

/** Effective season progression paired with a workshop draft, not a second editable library. */
export interface EditorSeasonGrowth extends PlayerAttributes {
  rating: number;
  draft: string;
  locks: (keyof PlayerAttributes)[];
}

export interface Player extends PlayerAttributes {
  utPrismatic?: boolean;
  /** Optional for older saves; in-progress proficiency is scoped to the player. */
  agentStudy?: Partial<Record<string,number>>;
  generationalProdigy?: true;
  id: string;
  handle: string;
  name: string;
  teamId: string;
  /** Legacy registration metadata. Never used to decide residency/imports. */
  originRegion?: RegionId;
  /** Game residency derived from verified nationality; null means unresolved. */
  residencyRegion?: RegionId | null;
  nationality: string;
  role: PlayerRole;
  rating: number;
  agentPool: string[];
  traits: PlayerTraitId[];
  isIgl?: boolean;
  iglReading?: number;
  iglCalling?: number;
  marketValue?: number;
  /** Career-local entrant. The season determines age; the sixth skill uses native IGL stats. */
  customProfile?: { birthYear: number; academy?: CustomAcademyProgress; microStyle?: MicroStyle } & PersonalSideSkills;
  /** Non-transferable game-generated academy cover; never changes combat rules. */
  emergencyCallUp?: boolean;
  /** Per-save lifecycle. `simulatedAge` distinguishes a modeled birth year from supplied/known values. */
  development?: { birthYear: number; potential: number; simulatedAge: boolean; editorGrowth?: EditorSeasonGrowth };
  /** Original club key if a starter vacated a seat for a created player. */
  customRelease?: string;
}

export interface AiClubSeason {
  year: number;
  reputation: number;
  goal: 'title' | 'international' | 'playoffs' | 'develop';
  openingBudget: number;
  played: number;
  wins: number;
  internationalWins: number;
  prize: number;
  sponsor: number;
  expenses: number;
  settled: string[];
  /** Last board review survives the two different dynasty calendar rollovers. */
  recap?: {
    year: number;
    plan: 'challenge' | 'rebuild' | 'hold';
    met: boolean;
    listed?: string;
    move?: string;
    renewed?: string;
  };
}

export interface Team {
  /** Only the 2027 preseason scenario; historical IDs remain unchanged. */
  registration2027?: 'partner' | 'temporary' | 'national';
  assistantCoaches2027?: Array<{name:string;nationality:string}>;
  /** Missing in an old immutable match: resolve the neutral staff without changing the fixture. */
  headCoach?: import('../engine/HeadCoach').HeadCoach | null;
  /** Mean familiarity of the active five. Pre-v3.3 teams are at full cohesion. */
  lineupCohesion?: number;
  /** Practice units still needed by unfamiliar pairs, including registered substitutes. */
  lineupBonds?: Record<string, number>;
  /** Per-save starting caller. Player.isIgl remains source data, not mutable team state. */
  designatedIglId?: string;
  id: string;
  name: string;
  shortName: string;
  region: RegionId;
  group: SeasonGroup;
  primaryColor: string;
  secondaryColor: string;
  budget: number;
  /** AI only. Cash stays in budget, the same balance used for every transfer. */
  aiClub?: AiClubSeason;
  isPartner?: boolean;
  transferNotes?: string;
  attackRating: number;
  defenseRating: number;
  tacticalGrowth?: { year:number; attack:number; defense:number; title:number; roster?: { year:number; ids:string[] } };
  roster: Player[];
  /** Contracted bench. Simulation, scouting lineups and IGL selection read only roster. */
  reserves?: Player[];
  /** Per-career club defaults by map and stable player key, not by starting slot. */
  mapAgentPresets?: Partial<Record<MapId, Record<string, string>>>;
  tacticScripts?: import('../data/tacticScripts').TacticBook;
  mapMasteryIdle?: Partial<Record<MapId, number>>;
  mapMasteryBlock?: { official: 0 | 1; used: MapId[] };
  mapMastery: Record<BaseMapId, number> & Partial<Record<MapId, number>>;
}
