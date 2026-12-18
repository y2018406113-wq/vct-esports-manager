import type { CareerDifficulty } from '../data/careerDifficulty';
import { ALL_MAP_IDS, hasTacticalLayout } from '../data/maps';
import type { MapId, Team } from '../types';

const BASELINE = 72;
const rules = {
  relaxed: { loss: 0, floor: 55, reset: 0, idleTrigger:2 },
  standard: { loss: 1, floor: 65, reset: .08, idleTrigger:4 },
  hardcore: { loss: 4, floor: 45, reset: .25, idleTrigger:2 },
} satisfies Record<CareerDifficulty, { loss: number; floor: number; reset: number; idleTrigger:number }>;

export const roundMastery = (value: number) => Math.round(value * 100) / 100;
const inactivity = (team: Team, map: MapId) => {
  const value = team.mapMasteryIdle?.[map];
  return typeof value==='number' && Number.isInteger(value) && value>0 ? Math.min(4,value) : 0;
};

// Missing fields in old saves are neutral; malformed values and unknown map IDs never propagate.
const knownInactivity = (team: Team): NonNullable<Team['mapMasteryIdle']> =>
  Object.fromEntries(ALL_MAP_IDS.flatMap(map=>team.mapMasteryIdle?.[map] === 0
    ? [[map,0]] : inactivity(team,map) ? [[map,inactivity(team,map)]] : []));

export function trainedMasteryGain(team: Team, map: MapId, base: number, level: CareerDifficulty = 'standard') {
  const score = team.mapMastery[map];
  if (!hasTacticalLayout(map) || score === undefined || !Number.isFinite(score) || score < 0 || score >= 100) return 0;
  const multiplier = level === 'relaxed' || score < 80 ? 1 : score < 90 ? .5 : inactivity(team,map) < rules[level].idleTrigger ? .25 : .1;
  return roundMastery(Math.min(100 - score, Math.max(.01, roundMastery(base * multiplier))));
}

/** Apply one completed maintenance block (two official series, including intervening practice). */
export function advanceMapMastery(team: Team, gains: ReadonlyMap<MapId,number>, level: CareerDifficulty = 'standard'): Team {
  const { loss, floor,idleTrigger } = rules[level];
  const mapMastery = { ...team.mapMastery };
  const mapMasteryIdle = knownInactivity(team);
  for (const map of ALL_MAP_IDS) {
    const score = mapMastery[map];
    if (!hasTacticalLayout(map) || score === undefined || !Number.isFinite(score)) continue;
    if (gains.has(map)) {
      mapMastery[map] = Math.min(100, roundMastery(score + (gains.get(map) ?? 0)));
      mapMasteryIdle[map] = 0;
    } else {
      const idle = Math.min(4, inactivity(team,map)+1);
      mapMasteryIdle[map] = idle;
      if (idle >= idleTrigger && loss && score > floor) mapMastery[map] = roundMastery(Math.max(floor, score - loss));
    }
  }
  return { ...team, mapMastery, mapMasteryIdle };
}

// A practice booking refreshes the chosen maps but never consumes a competition block.
// Two official series form one block; any map seen anywhere in it is exempt.
export function recordMapUse(team: Team, gains: ReadonlyMap<MapId,number>, official: boolean, level: CareerDifficulty = 'standard'): Team {
  const mapMastery = { ...team.mapMastery };
  const mapMasteryIdle = knownInactivity(team);
  const block = team.mapMasteryBlock;
  const used = new Set<MapId>(Array.isArray(block?.used) ? block.used.filter(map=>ALL_MAP_IDS.includes(map)) : []);
  for (const [map,gain] of gains) {
    const score = mapMastery[map];
    if (score === undefined || !Number.isFinite(score)) continue;
    used.add(map);
    mapMastery[map] = Math.min(100, roundMastery(score+gain));
    mapMasteryIdle[map]=0;
  }
  const updated={...team,mapMastery,mapMasteryIdle};
  if (official && block?.official===1) {
    return { ...advanceMapMastery(updated,new Map([...used].map(id=>[id,0])),level), mapMasteryBlock:undefined };
  }
  return { ...updated, mapMasteryBlock:{official:official || block?.official===1 ? 1 : 0, used:[...used]} };
}

/** In an incomplete block, a map already seen in this block can't decay on the next result. */
export function masteryAtRisk(team:Team,map:MapId,level:CareerDifficulty){
  const {loss,floor,idleTrigger}=rules[level], score=team.mapMastery[map];
  return !!loss && (score??0)>floor && !team.mapMasteryBlock?.used?.includes(map) &&
    inactivity(team,map)>=idleTrigger-1;
}

export function masteryCondition(team: Team, map: MapId, level: CareerDifficulty = 'standard') {
  const { floor, loss,idleTrigger } = rules[level];
  const score = team.mapMastery[map];
  if (score === undefined || !Number.isFinite(score)) return '';
  return inactivity(team,map) >= idleTrigger
    ? (loss && score > floor ? 'STALE_DECAY' : 'STALE')
    : score >= 85 ? 'HOT' : '';
}

/** Regress the previous club value toward the neutral rated baseline, never rewrite historical evidence. */
export function seasonMapMastery(team: Team, level: CareerDifficulty = 'standard', previous = team): Team {
  const { reset } = rules[level];
  const mapMastery = { ...team.mapMastery };
  for (const map of ALL_MAP_IDS) {
    const score = previous.mapMastery[map];
    if (hasTacticalLayout(map) && score !== undefined && Number.isFinite(score)) {
      mapMastery[map] = roundMastery(score + (BASELINE - score) * reset);
    }
  }
  return { ...team, mapMastery, mapMasteryIdle: {}, mapMasteryBlock: undefined };
}

export function seasonMapMasteryTeams(teams: Record<string,Team>, level: CareerDifficulty = 'standard') {
  return Object.fromEntries(Object.entries(teams).map(([id,team])=>[id,seasonMapMastery(team,level)]));
}
