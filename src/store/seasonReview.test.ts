import { afterEach, expect, it } from 'vitest';
import { normalizeSeasonReview, settleDevelopment } from './playerDevelopment';
import { loadCareerSnapshot, saveCareerSnapshot } from './storage';
import { createSnapshotFromState, useCareerStore } from './useCareerStore';

const get = useCareerStore.getState;
afterEach(() => get().resetStore());

it('keeps one latest report with one line per player without losing annual skill deltas', () => {
  get().startNewCareer('xlg', 'growth-latest');
  const report = settleDevelopment(get()).seasonReview;
  const previous = { ...report, year: report.year - 1, retiredKeys: ['prior'] };
  const duplicated = { ...report, players: [...report.players, ...report.players], retiredKeys: ['prior'] };
  const last = normalizeSeasonReview([previous, duplicated, report, previous]);
  expect(last).toEqual({ ...report, retiredKeys: ['prior'] });
  expect(normalizeSeasonReview(last)).toEqual(last);
  expect(normalizeSeasonReview(undefined)).toBeUndefined();
});

it('deduplicates a previously bloated grassroots review through load, save and reload', async () => {
  expect(get().startGrassrootsCareer({
    region:'CN', name:'晨曦电竞', shortName:'QA', primaryColor:'#194073', secondaryColor:'#E4A54D',
  }).ok).toBe(true);
  for (let i = 0; i < 50 && get().challengers!.regions.CN.phase !== 'complete'; ++i) {
    expect(get().advanceChallengersRound('CN').ok).toBe(true);
  }
  expect(get().advanceGrassrootsSeason().ok).toBe(true);
  const snapshot = createSnapshotFromState(get())!;
  const review = snapshot.seasonReview!;
  expect(review.year).toBe(2026);
  expect(review.players).toHaveLength(5);
  for (const player of review.players) {
    for (const key of ['aim','gameSense','clutch','utility','composure','leadership'] as const) {
      expect(Number.isFinite(player.after[key] - player.before[key])).toBe(true);
    }
  }
  await saveCareerSnapshot({ ...snapshot, seasonReview: { ...review, players: review.players.concat(review.players) } });
  get().returnToLobby();
  expect(await get().loadCareerFromSlot(snapshot.slotId)).toBe(true);
  expect(get().seasonReview).toEqual(review);
  await get().saveCurrentCareer();
  expect((await loadCareerSnapshot(snapshot.slotId))?.seasonReview).toEqual(review);
  get().returnToLobby();
  expect(await get().loadCareerFromSlot(snapshot.slotId)).toBe(true);
  expect(get().seasonReview).toEqual(review);
});
