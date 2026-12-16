import { afterEach, expect, it } from 'vitest';
import { historicalEdition } from '../data/eras/historicalSeasons';
import { internationalVenue } from '../data/eras/internationalVenues';
import { playerKey } from './playerRegions';
import { exportSaveJson, parseSaveTransfer } from './saveTransfer';
import { loadCareerSnapshot } from './storage';
import { getScrimPlan, matchPoolForCareer, useCareerStore } from './useCareerStore';
import { isSimulatedDynasty } from './futureDynasty';

const get = useCareerStore.getState;
afterEach(() => get().resetStore());
function finish() {
  for (let n = 0; n < 12 && get().phase !== 'COMPLETED'; n++) {
    const before = get().phase;
    get().simulateCurrentStage(() => .42);
    expect(get().phase).not.toBe(before);
  }
  expect(get().phase).toBe('COMPLETED');
}

it('continues one EDG history save from 2024 through 2029 with playable schedules, a youth market and preserved trophies', {timeout:60_000}, async () => {
  const slot = 'hist-2024:edg:career:continuous-2029';
  expect(historicalEdition(2027).playableTeams).toHaveLength(0); // Not a fabricated official opening.
  get().startNewCareer('hist-2024:edg', slot);
  expect(get().teams[get().userTeamId!]!.roster.find(p => p.handle === 'ZmjjKK')?.rating).toBe(94);
  expect(get().signSponsor('title')).toBe(true);
  for (const year of [2025, 2026, 2027, 2028, 2029]) {
    finish();
    if (year === 2025) {
      expect(get().leagueNews.some(n => n.seasonYear === 2024 && n.kind === 'honor')).toBe(true);
      expect(get().leagueNews.some(n => n.seasonYear === 2024 && (n.kind === 'sponsor-bonus' || n.kind === 'sponsor-penalty'))).toBe(true);
    }
    expect(get().leagueNews.length).toBeLessThanOrEqual(80);
    const trophies = [...get().championshipHistory];
    expect(get().openDynastyOffseason()).toBe(true);
    const s = get();
    expect(s.seasonYear).toBe(year);
    expect(s.activeSlotId).toBe(slot);
    expect(s.championshipHistory).toEqual(trophies);
    expect(s.seasonReview?.year).toBe(year - 1);
    expect(s.stage1Regular.length).toBeGreaterThan(0);
    expect(s.stage2Regular.length).toBeGreaterThan(0);
    if (year >= 2027) {
      expect(isSimulatedDynasty(s.historical)).toBe(true);
      expect(Object.values(s.teams)).toHaveLength(48);
      for (const games of [s.stage1Regular, s.stage2Regular]) {
        expect(games).toHaveLength(120);
        expect(new Set(games.map(m => m.id)).size).toBe(games.length);
        expect(games.every(m => m.id.startsWith('hist-' + year + ':') && !!s.teams[m.teamAId!] && !!s.teams[m.teamBId!])).toBe(true);
      }
      const all = [...Object.values(s.teams).flatMap(t => [...t.roster, ...(t.reserves ?? [])]), ...s.freeAgents];
      expect(new Set(all.map(playerKey)).size).toBe(all.length);
      expect(s.freeAgents.filter(p => p.id.startsWith('market-prospect-' + year + '-'))).toHaveLength(8);
    }
    expect(s.completeDynastyOffseason()).toBe(true);
    if (year >= 2027) {
      for (let n = 0; n < 4 && !get().getNextUserMatch(); n++) get().simulateCurrentRound(() => .42);
      const fixture = get().getNextUserMatch()!;
      expect(fixture).not.toBeNull();
      expect(matchPoolForCareer(get(),fixture.id)).toMatchObject({kind:'ready'});
      expect('maps' in getScrimPlan(get())).toBe(true);
      expect(get().simulateNextUserMatch(() => .42)?.status).toBe('COMPLETED');
      get().simulateCurrentStage(() => .42);
      expect(get().phase).toBe('MASTERS_SANTIAGO');
      expect(get().mastersSantiago?.nameZh).toContain(internationalVenue(year,'MASTERS_SANTIAGO').city);
      expect(get().mastersSantiago?.swissMatches.every(m => m.id.startsWith('hist-' + year + ':'))).toBe(true);
      await get().saveCurrentCareer();
      const snapshot = (await loadCareerSnapshot(slot))!;
      expect((await parseSaveTransfer(await exportSaveJson(snapshot))).seasonYear).toBe(year);
      get().returnToLobby();
      expect(await get().loadCareerFromSlot(slot)).toBe(true);
      expect(get().phase).toBe('MASTERS_SANTIAGO');
    }
  }
  expect(get().championshipHistory.map(r => r.seasonYear)).toEqual([2024,2025,2026,2027,2028]);
  expect(new Set([2027,2028,2029].map(year => internationalVenue(year,'CHAMPIONS_SHANGHAI').city)).size).toBe(3);
});
