export type MatchSeed = number | string;

/** FNV-1a on UTF-16 code units, matching v1 live saves and quick reports. */
export function seedWord(seed: MatchSeed): number {
  if (typeof seed === 'number') return seed >>> 0;
  let word = 2166136261;
  for (let i = 0; i < seed.length; i++) word = Math.imul(word ^ seed.charCodeAt(i), 16777619);
  return word >>> 0;
}

/** One mutable cursor per stream. Zero is a valid Mulberry32 state, including on resume. */
export function createSeededRng(seed: MatchSeed) {
  let state = seedWord(seed);
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let x = Math.imul(state ^ (state >>> 15), 1 | state);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
  return Object.assign(next, { state: () => state });
}

/** A fixture has the same seed whether launched live, simulated alone, or in a batch. */
export function fixtureSeed(year: number, matchId: string, teamA: string, teamB: string): string {
  return JSON.stringify([year, matchId, teamA, teamB]);
}

/** Re-pricing the same purchase must not advance the match cursor or reroll the buy. */
export function roundBuyRng(seed: number, round: number) {
  return createSeededRng(seed ^ Math.imul(round, 2654435761));
}
