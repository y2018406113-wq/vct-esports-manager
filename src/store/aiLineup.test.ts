import { afterEach, expect, it } from 'vitest';
import { domesticTestRoster } from './residency.fixture';
import { loadCareerSnapshot, saveCareerSnapshot } from './storage';
import { playerKey } from './playerRegions';
import { clubPlayers, salePlan } from './transferEngine';
import { useCareerStore } from './useCareerStore';

const get = useCareerStore.getState;
afterEach(() => get().resetStore());

it('starts a sold 98 OVR custom core in place of a lower-rated same-role player, including from an old save', async () => {
  get().startNewCareer('xlg', 'ai-lineup-sale');
  const home = domesticTestRoster(get().teams.xlg!);
  const buyer = domesticTestRoster(get().teams.edg!);
  const lower = buyer.roster[0]!;
  const star = { ...home.roster[0]!, role: lower.role, rating: 98, isIgl: undefined,
    iglReading: undefined, iglCalling: undefined, customProfile: { birthYear: 2007 } };
  home.roster[0] = star;
  useCareerStore.setState({
    teams: { ...get().teams, xlg: home, edg: { ...buyer, budget: 1_000_000, roster: buyer.roster.map(p => ({ ...p, rating: p.id === lower.id ? 69 : 70 })) } },
  });
  const deal = salePlan(get(), star.id, buyer.id)!;
  expect(deal?.ceiling).toBeGreaterThan(0);
  expect(get().negotiateTransfer({ type: 'sell', playerId: star.id, buyerId: buyer.id,
    cash: deal.ceiling, serial: get().transferMarket.serial }).ok).toBe(true);
  const after = get().teams.edg!;
  const stars = (team: typeof after) => team.roster.map(playerKey);
  expect(stars(after)).toContain(playerKey(star));
  expect(stars(after)).not.toContain(playerKey(lower));
  expect(clubPlayers(after)).toHaveLength(6);
  expect(after.reserves?.map(playerKey)).toContain(playerKey(lower));
  expect(get().teams.xlg!.roster).toHaveLength(4);

  // Load a pre-fix save with the sold core incorrectly benched and a playable user roster.
  useCareerStore.setState({teams: { ...get().teams, xlg: { ...get().teams.xlg!,
    roster: [...get().teams.xlg!.roster, { ...lower, id: 'xlg-test-fifth', teamId: 'xlg' }] } }});
  await get().saveCurrentCareer();
  const slot = get().activeSlotId!;
  const snapshot = structuredClone((await loadCareerSnapshot(slot))!);
  const savedBuyer = snapshot.teams!.edg!;
  savedBuyer.reserves = savedBuyer.roster.filter(p => playerKey(p) === playerKey(star));
  savedBuyer.roster = buyer.roster.map(p => ({ ...p, rating: p.id === lower.id ? 69 : 70 }));
  await saveCareerSnapshot(snapshot);
  get().returnToLobby();
  expect(await get().loadCareerFromSlot(slot)).toBe(true);
  expect(get().teams.edg!.reserves?.map(playerKey)).toContain(playerKey(star));
  const match = Object.values(get().kickoffBrackets ?? {}).flat().find(f =>
    f.status === 'PENDING' && f.teamAId && f.teamBId && [f.teamAId, f.teamBId].includes('edg'))!;
  expect(match).toBeDefined();
  expect(get().prepareLeagueMatch(match.id).ok).toBe(true);
  expect(stars(get().teams.edg!)).toContain(playerKey(star));
  expect(get().simulateMatch(match.id, () => .42)?.status).toBe('COMPLETED');
  const report = Object.values(get().matchReports).find(r => r.id === match.id);
  expect(stars(get().teams.edg!)).toContain(playerKey(star));
  // Reports do not store rosters; verify the exact five who actually played for EDG.
  const side = report?.teamA.id === 'edg' ? 'A' : 'B';
  const played = report?.players.filter(([, , teamSide, rounds]) => teamSide === side && rounds > 0)
    .map(([id]) => id).sort();
  expect(played).toEqual(get().teams.edg!.roster.map(p => p.id).sort());
  expect(played).toHaveLength(5);
  const signed = get().teams.edg!.roster.find(p => playerKey(p) === playerKey(star))!;
  expect(played).toContain(signed.id);
});
