import { describe, expect, it } from 'vitest';
import { TEAMS_2026 } from '../teams2026';
import { historicalEdition } from '../eras/historicalSeasons';
import type { HistoricalYear, MapId, Team } from '../../types';
import { SIMULATION_MAP_IDS, completeMapProfile, teamSideDelta } from './simulationProfiles';

// Independent recomputation of the documented derivation (spec constants).
const W = { fracture: 0.6, pearl: 0.35, split: 0.15 } as const;
const C = { fracture: 0.0016, pearl: 0.0011, split: 0.0007 } as const;
const LAYOUT8 = ['abyss', 'bind', 'corrode', 'haven', 'lotus', 'summit', 'sunset', 'ascent'] as const;
const OLD_MAPS: MapId[] = [
  'abyss', 'bind', 'corrode', 'haven', 'lotus', 'summit', 'sunset', 'ascent', 'icebox', 'breeze',
];

function expectedSim(team: Team, map: (typeof SIMULATION_MAP_IDS)[number]): number {
  const vals = LAYOUT8.map((id) => team.mapMastery[id]).filter((v): v is number => Number.isFinite(v));
  const mean = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : 75;
  return Math.max(0, Math.min(100, Math.round(mean + (team.attackRating - team.defenseRating) * W[map])));
}
function expectedDelta(team: Team, map: keyof typeof C): number {
  const raw = (team.attackRating - team.defenseRating) * C[map];
  return Math.round(Math.max(-0.015, Math.min(0.015, raw)) * 1e6) / 1e6;
}

const baseTeam = TEAMS_2026[0]!;
const histPlayable = ([2024, 2025, 2026] as HistoricalYear[]).flatMap((y) => historicalEdition(y).playableTeams);

describe('completeMapProfile — classic 48 teams × 3 maps (144 combos)', () => {
  it('fills simulated masteries and neutral values on classic saves', () => {
    expect(TEAMS_2026).toHaveLength(48);
    let combos = 0;
    for (const current of TEAMS_2026) {
      const team = structuredClone(current);
      for (const map of SIMULATION_MAP_IDS) delete team.mapMastery[map];
      delete team.mapMastery.icebox;
      delete team.mapMastery.breeze;
      const before = structuredClone(team.mapMastery);
      const out = completeMapProfile(team);
      expect(out.mapMastery).toEqual(current.mapMastery);

      expect(out).not.toBe(team);
      expect(out.mapMastery).not.toBe(team.mapMastery);
      expect(team.mapMastery).toEqual(before); // input not mutated
      for (const id of LAYOUT8) expect(out.mapMastery[id]).toBe(before[id]);
      expect(Object.keys(out.mapMastery).sort()).toEqual([...LAYOUT8, ...SIMULATION_MAP_IDS, 'icebox', 'breeze'].sort());
      expect(out.mapMastery.icebox).toBe(75);
      expect(out.mapMastery.breeze).toBe(75);
      // Ratings, economy and roster untouched.
      expect(out.attackRating).toBe(team.attackRating);
      expect(out.defenseRating).toBe(team.defenseRating);
      expect(out.budget).toBe(team.budget);
      expect(out.roster).toBe(team.roster);
      for (const map of SIMULATION_MAP_IDS) {
        combos += 1;
        const v = out.mapMastery[map];
        expect(Number.isInteger(v)).toBe(true);
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(100);
        expect(v).toBe(expectedSim(team, map));
      }
    }
    expect(combos).toBe(144);
  });

  it('retains given simulation values and is idempotent/deterministic', () => {
    const given: Team = {
      ...baseTeam,
      mapMastery: { ...baseTeam.mapMastery, fracture: 88, pearl: 61, split: 72, icebox: 82, breeze: 79 },
    };
    const out = completeMapProfile(given);
    expect(out.mapMastery.fracture).toBe(88);
    expect(out.mapMastery.pearl).toBe(61);
    expect(out.mapMastery.split).toBe(72);
    expect(out.mapMastery.icebox).toBe(82);
    expect(out.mapMastery.breeze).toBe(79);
    expect(Object.keys(out.mapMastery)).toHaveLength(13);

    const once = completeMapProfile(baseTeam);
    expect(completeMapProfile(once).mapMastery).toEqual(once.mapMastery);
    expect(completeMapProfile(baseTeam)).toEqual(once);
  });

  it('does not use name/id/budget hashing: identical ratings+mastery give identical output', () => {
    const renamed: Team = {
      ...baseTeam, id: 'totally-different-id', name: 'ZZZ Other Name', shortName: 'ZZZ', budget: 123456,
    };
    expect(completeMapProfile(renamed).mapMastery).toEqual(completeMapProfile(baseTeam).mapMastery);
    for (const map of SIMULATION_MAP_IDS) {
      expect(teamSideDelta(renamed, map)).toBe(teamSideDelta(baseTeam, map));
    }
  });
});

describe('completeMapProfile — historical year teams', () => {
  it('fills the same three fields for 2024/2025/2026 playable teams, season counts unchanged', () => {
    expect(historicalEdition(2024).playableTeams).toHaveLength(44);
    expect(historicalEdition(2025).playableTeams).toHaveLength(48);
    expect(historicalEdition(2026).playableTeams).toHaveLength(48);
    expect(historicalEdition(2027).playableTeams).toHaveLength(0);
    expect(histPlayable).toHaveLength(140);

    for (const team of histPlayable) {
      const before = structuredClone(team.mapMastery);
      const out = completeMapProfile(team);
      expect(team.mapMastery).toEqual(before);
      for (const map of SIMULATION_MAP_IDS) {
        expect(out.mapMastery[map]).toBe(expectedSim(team, map));
        expect(out.mapMastery[map]).toBeGreaterThanOrEqual(0);
        expect(out.mapMastery[map]).toBeLessThanOrEqual(100);
      }
      for (const id of LAYOUT8) expect(out.mapMastery[id]).toBe(before[id]);
      expect(out.attackRating).toBe(team.attackRating);
      expect(out.defenseRating).toBe(team.defenseRating);
      expect(out.budget).toBe(team.budget);
    }
  });
});

describe('teamSideDelta', () => {
  it('returns 0 for every old map (8 layout + icebox/breeze)', () => {
    for (const team of [...TEAMS_2026.slice(0, 3), ...histPlayable.slice(0, 3)]) {
      for (const map of OLD_MAPS) expect(teamSideDelta(team, map)).toBe(0);
    }
  });

  it('matches the style-derived formula, stays within ±0.015, sign follows attack−defense', () => {
    let sawPositive = false;
    let sawNegative = false;
    let sawZero = false;
    for (const team of [...TEAMS_2026, ...histPlayable]) {
      const diff = team.attackRating - team.defenseRating;
      for (const map of SIMULATION_MAP_IDS) {
        const d = teamSideDelta(team, map);
        expect(d).toBe(expectedDelta(team, map));
        expect(Math.abs(d)).toBeLessThanOrEqual(0.015);
        if (diff > 0) { expect(d).toBeGreaterThan(0); sawPositive = true; }
        else if (diff < 0) { expect(d).toBeLessThan(0); sawNegative = true; }
        else { expect(d).toBe(0); sawZero = true; }
      }
      // Per-map magnitudes differ (fracture amplifies style most, split least).
      if (diff !== 0) {
        const [f, p, s] = SIMULATION_MAP_IDS.map((m) => Math.abs(teamSideDelta(team, m)));
        expect(f).toBeGreaterThan(p!);
        expect(p!).toBeGreaterThan(s!);
        expect(s).toBeGreaterThan(0);
      }
    }
    expect(sawPositive && sawNegative && sawZero).toBe(true);
  });

  it('clamps extreme synthetic ratings to the 0.015 cap', () => {
    const extreme: Team = { ...baseTeam, attackRating: 99, defenseRating: 0 };
    for (const map of SIMULATION_MAP_IDS) expect(Math.abs(teamSideDelta(extreme, map))).toBeLessThanOrEqual(0.015);
    expect(teamSideDelta(extreme, 'fracture')).toBe(0.015);
    const reverse: Team = { ...baseTeam, attackRating: 0, defenseRating: 99 };
    expect(teamSideDelta(reverse, 'fracture')).toBe(-0.015);
    const balanced: Team = { ...baseTeam, attackRating: 80, defenseRating: 80 };
    for (const map of SIMULATION_MAP_IDS) expect(teamSideDelta(balanced, map)).toBe(0);
  });
});
