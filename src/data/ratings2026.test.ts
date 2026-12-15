import { describe, expect, it } from 'vitest';
import { editOf, ratingForEdit } from '../store/playerEditor';
import { FREE_AGENTS_2026, PLAYERS_2026, TEAMS_BY_ID } from './teams2026';
import { historicalEdition } from './eras/historicalSeasons';
import { projectV23Edit, schemeBRaw, starterRatingV23 } from './playerRatingsV23';
import type { Player } from '../types';
import { PRIOR_CLASSIC_DRAFTS } from './roleCalibration';

const player = (id: string) => PLAYERS_2026.find(p => p.id === id)!;

describe('frozen V2.3 classic ratings', () => {
  it('applies the verified source to exactly 199 classic starters, with original scoring roles and international caps', () => {
    const scored = PLAYERS_2026.filter(p => starterRatingV23(p.id)).map(p => [p, starterRatingV23(p.id)!] as const);
    expect(scored).toHaveLength(199);
    expect(PLAYERS_2026.length - scored.length).toBe(41);
    expect(FREE_AGENTS_2026.every(p => !starterRatingV23(p.id))).toBe(true);
    expect(player('aq-5cm')).toMatchObject({ aim: 67, rating: 74 }); // frozen snapshot could not score this player
    expect(FREE_AGENTS_2026.find(p => p.id === 'fa-yay')).toMatchObject({ aim: 91, marketValue: 185000 });
    for (const [p, source] of scored) {
      expect(p).toMatchObject({ handle: source.handle, ...source.stats, rating: source.overall, marketValue: source.overall * 1800 });
      // Updated tactical positions must not retroactively change the audited rating formula.
      const scoringRole = PRIOR_CLASSIC_DRAFTS[p.id]?.role ?? p.role;
      expect(schemeBRaw({ ...p, role: scoringRole }, !!p.isIgl)).toBe(source.raw);
      expect(p.rating).toBeLessThanOrEqual(source.intlRounds === 0 ? 90 : source.intlRounds < 100 ? 92 : 96);
    }
    const ordered = scored.slice().sort(([a, ra], [b, rb]) =>
      b.rating - a.rating || rb.raw - ra.raw || (a.handle < b.handle ? -1 : 1));
    expect(ordered.slice(0, 10).map(([p]) => [p.handle, p.rating])).toEqual([
      ['Neon',96], ['Sayonara',96], ['trent',95], ['N4RRATE',95], ['brawk',94],
      ['Primmie',94], ['Timotino',93], ['Jinggg',93], ['Sato',92], ['marteen',92],
    ]);
    expect(ordered.every(([p]) => Number.isInteger(p.rating) && p.rating >= 72 && p.rating <= 96)).toBe(true);
    expect([93, 88, 81, 72].map((lo, i, bands) => scored.filter(([p]) =>
      p.rating >= lo && p.rating < (bands[i - 1] ?? 97)).length)).toEqual([8,35,95,61]);
  });

  it('keeps 2024/2025 historical players year-specific while 2026 aligns with the classic V2.3 snapshot', () => {
    const classic = player('xlg-zmjjkk');
    expect(classic).toMatchObject({ rating: 87, aim: 93 });
    const prior: Player[] = [2024, 2025, 2026].flatMap(year =>
      historicalEdition(year as 2024 | 2025 | 2026).playableTeams.flatMap(team =>
        team.roster.filter(p => p.handle === classic.handle)));
    expect(prior).toHaveLength(3);
    expect(prior.every(p => /^hist-/.test(p.id) && starterRatingV23(p.id) === undefined)).toBe(true);
    // 2024/2025 are recomputed on the V2.3 pyramid from that year's data;
    // the 2026 historical entry is the frozen classic snapshot row itself.
    expect(prior.map(p => [p.rating, p.aim, p.utility])).toEqual([[94, 96, 82], [94, 96, 81], [87, 93, 77]]);
    const source = starterRatingV23(classic.id)!;
    expect(prior[2]).toMatchObject({ ...source.stats, rating: source.overall });
  });

  it('uses the role/IGL weights and the unchanged international caps for a single-player workshop edit', () => {
    const attrs = { aim: 99, gameSense: 50, clutch: 50, utility: 50, composure: 50, role: 'Duelist' } as const;
    expect([schemeBRaw(attrs, false), schemeBRaw(attrs, true)]).toEqual([7450, 6862]);
    const maximum = { aim: 99, gameSense: 99, clutch: 99, utility: 99, composure: 99 };
    const minimum = { aim: 50, gameSense: 50, clutch: 50, utility: 50, composure: 50 };
    for (const [id, max] of [['fut-aspas', 90], ['th-riens', 92], ['xlg-zmjjkk', 96]] as const) {
      const p = player(id);
      expect(ratingForEdit(p, { ...editOf(p), ...maximum })).toBe(max);
      expect(ratingForEdit(p, { ...editOf(p), ...minimum })).toBe(72);
      expect(ratingForEdit(p, { ...editOf(p), agentPool: ['sage'] })).toBe(p.rating);
      const ratings = Array.from({ length: 50 }, (_, i) => projectV23Edit(id, { ...p, aim: 50 + i }, !!p.isIgl)!);
      expect(ratings).toEqual([...ratings].sort((a, b) => a - b));
    }
    expect(TEAMS_BY_ID.xlg!.roster.find(p => p.id === 'xlg-zmjjkk')?.rating).toBe(87);
  });
});
