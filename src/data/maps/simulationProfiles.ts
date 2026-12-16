import type { LayoutMapId, MapId, TacticalMapData, Team } from '../../types';

/**
 * Simulation-only profiles for the three additional layouts that appear in the
 * 2025 kickoff pool but not in the classic active pool
 * (docs/map-coverage.md §3). These are internal simulation parameters
 * derived from a team's own stored values — never measured win rates,
 * never historical samples, and never copied from external data.
 *
 * Derivation (recomputable, deterministic, no randomness, no name hashing):
 *   styleDiff = attackRating - defenseRating
 *   mean      = mean of the team's given LayoutMapId masteries (fallback 75)
 *   simulated(map) = round(clamp(mean + styleDiff * w[map], 0, 100))
 *   teamSideDelta(map) = clamp(styleDiff * c[map], -0.015, 0.015)
 * Positive delta means the attack side gains / defence side loses that
 * probability amount relative to a neutral side split; negative reverses it.
 * Maps other than the three simulation maps always return 0.
 *
 * Existing numeric values for fracture/pearl/split are kept untouched,
 * ratings/economy/roster are never modified. The two new 2D maps start at
 * the neutral simulation fallback if an old slot has no trained value.
 * This module imports types only (no TEAMS / maps-index runtime imports),
 * so callers apply it at their chosen integration point without cycles.
 */
export const SIMULATION_MAP_IDS = ['fracture', 'pearl', 'split'] as const;
export type SimulationMapId = (typeof SIMULATION_MAP_IDS)[number];

const LAYOUT_MAP_IDS: readonly LayoutMapId[] = [
  'abyss', 'bind', 'corrode', 'haven', 'lotus', 'summit', 'sunset', 'ascent',
];

const PROFICIENCY_WEIGHT: Record<SimulationMapId, number> = {
  fracture: 0.6,
  pearl: 0.35,
  split: 0.15,
};

const SIDE_COEFFICIENT: Record<SimulationMapId, number> = {
  fracture: 0.0016,
  pearl: 0.0011,
  split: 0.0007,
};

const SIDE_DELTA_CAP = 0.015;
const FALLBACK_MEAN = 75;

function isSimulationMap(mapId: MapId): mapId is SimulationMapId {
  return (SIMULATION_MAP_IDS as readonly MapId[]).includes(mapId);
}

function styleDiff(team: Team): number | null {
  return Number.isFinite(team.attackRating) && Number.isFinite(team.defenseRating)
    ? team.attackRating - team.defenseRating
    : null;
}

function simulatedMastery(team: Team, mapId: SimulationMapId): number {
  const mastery = team.mapMastery ?? ({} as Team['mapMastery']);
  const values = LAYOUT_MAP_IDS
    .map((id) => mastery[id])
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  const mean = values.length > 0
    ? values.reduce((sum, v) => sum + v, 0) / values.length
    : FALLBACK_MEAN;
  const diff = styleDiff(team) ?? 0;
  const raw = mean + diff * PROFICIENCY_WEIGHT[mapId];
  return Math.max(0, Math.min(100, Math.round(raw)));
}

/**
 * Return a copy of `team` whose mapMastery also carries simulated
 * fracture/pearl/split values where missing. Input is not mutated;
 * already-given values, ratings, budget and roster are preserved.
 */
export function completeMapProfile(team: Team): Team {
  const mastery: Team['mapMastery'] = { ...(team.mapMastery ?? ({} as Team['mapMastery'])) };
  for (const mapId of SIMULATION_MAP_IDS) {
    const given = mastery[mapId];
    if (typeof given !== 'number' || !Number.isFinite(given)) {
      mastery[mapId] = simulatedMastery(team, mapId);
    }
  }
  for (const mapId of ['breeze', 'icebox'] as const) {
    if (!Number.isFinite(mastery[mapId])) mastery[mapId] = FALLBACK_MEAN;
  }
  return { ...team, mapMastery: mastery };
}

/**
 * Attack-side bonus / defence-side penalty (probability points) for the
 * three simulation maps, derived from attackRating - defenseRating.
 * Magnitude never exceeds 0.015. Every other map returns 0.
 */
export function teamSideDelta(team: Team, mapId: MapId): number {
  if (!isSimulationMap(mapId)) return 0;
  const diff = styleDiff(team);
  if (diff === null) return 0;
  const raw = diff * SIDE_COEFFICIENT[mapId];
  const clamped = Math.max(-SIDE_DELTA_CAP, Math.min(SIDE_DELTA_CAP, raw));
  return Math.round(clamped * 1e6) / 1e6;
}

// 同一场对局使用双方偏向的均值。换边时由引擎交换攻防，不修改公共地图。
export function mapForTeams(map: TacticalMapData, a: Team, b: Team): TacticalMapData {
  if (map.scoreOnly || !isSimulationMap(map.id)) return map;
  const offset = (teamSideDelta(a, map.id) + teamSideDelta(b, map.id)) / 2;
  return { ...map, attackWinBias: map.attackWinBias + offset, defenseWinBias: map.defenseWinBias - offset };
}
