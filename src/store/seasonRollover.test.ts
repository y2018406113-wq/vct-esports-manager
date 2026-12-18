import { afterEach, expect, it } from 'vitest';
import { useCareerStore } from './useCareerStore';
import { contractOf } from './transferEngine';
import { playerKey } from './playerRegions';

const get = useCareerStore.getState;
afterEach(() => get().resetStore());

function finish() {
  for (let i = 0; i < 12 && get().phase !== 'COMPLETED'; i++) {
    const previous = get().phase;
    get().simulateCurrentStage(() => .42);
    expect(get().phase).not.toBe(previous);
  }
  expect(get().phase).toBe('COMPLETED');
}

function protectWolvesContracts() {
  const initial = get(), id = initial.userTeamId!;
  expect(id).toBe('hist-2026:wolves');
  const wolves = initial.teams[id]!;
  const contracts = { ...initial.transferMarket.contracts };
  [...wolves.roster, ...(wolves.reserves ?? [])].forEach((p, i) => {
    const years = (2 + i % 2) as 2 | 3;
    contracts[playerKey(p)] = { ...contractOf(initial.transferMarket, p), years, expiresAfter: 2026 + years - 1 };
  });
  useCareerStore.setState({ transferMarket: { ...initial.transferMarket, contracts } });
  return wolves;
}

it('starts Wolves first 2027 game after completing the actual 2026 schedule with multi-year contracts', { timeout: 60000 }, () => {
  get().startNewCareer('hist-2026:wolves', 'hist-2026:wolves:career:v423');
  const wolves = protectWolvesContracts();
  finish();
  expect(get().openDynastyOffseason()).toBe(true);
  expect(get().seasonYear).toBe(2027);
  expect(get().teams['hist-2027:wolves']?.roster.map(playerKey)).toEqual(wolves.roster.map(playerKey));
  expect(get().completeDynastyOffseason()).toBe(true);
  for (let i = 0; i < 4 && !get().getNextUserMatch(); i++) get().simulateCurrentRound(() => .42);
  const first = get().getNextUserMatch();
  expect(first).toBeTruthy();
  expect(get().prepareLeagueMatch(first!.id).ok).toBe(true);
  expect(get().simulateNextUserMatch(() => .42)?.status).toBe('COMPLETED');
});

it('does not deadlock Wolves when a closed-window legacy save leaves an unrelated AI starter vacancy', { timeout: 60000 }, async () => {
  const slot = 'hist-2026:wolves:career:closed-window';
  get().startNewCareer('hist-2026:wolves', slot);
  const wolves = protectWolvesContracts();
  finish();
  const before = get(), rival = before.teams['hist-2026:prx']!, released = rival.roster[4]!;
  useCareerStore.setState({
    teams: { ...before.teams, [rival.id]: { ...rival, roster: rival.roster.slice(0, 4), reserves: [] } },
    freeAgents: [...before.freeAgents, { ...released, teamId: 'free-agent' }],
    transferMarket: { ...before.transferMarket, rosterFormat: 'flexible-v1', closedWindow: '2026:after-season' },
  });
  await get().saveCurrentCareer();
  get().returnToLobby();
  expect(await get().loadCareerFromSlot(slot)).toBe(true);
  expect(get().teams[rival.id]!.roster).toHaveLength(4);
  const original = get();
  expect(original.openDynastyOffseason()).toBe(true);
  expect(get().teams['hist-2027:prx']!.roster).toHaveLength(5);
  expect(get().clubFinance).toEqual(original.clubFinance);
  const keys = Object.values(get().teams).flatMap(t => [...t.roster, ...(t.reserves ?? [])].map(playerKey));
  expect(new Set(keys).size).toBe(keys.length);
  expect(get().freeAgents.every(p => !keys.includes(playerKey(p)))).toBe(true);
  expect(get().teams['hist-2027:wolves']!.roster.map(playerKey)).toEqual(wolves.roster.map(playerKey));
});

it('reports the precise roster blocker without changing the career', () => {
  get().startNewCareer('hist-2026:wolves', 'hist-2026:wolves:career:roster-message');
  const before = get();
  const id = before.userTeamId!, team = before.teams[id]!;
  useCareerStore.setState({ phase: 'COMPLETED', teams: {...before.teams, [id]: {...team, roster: team.roster.slice(0, 4)}} });
  const insufficient = get();
  const messages: string[] = [];
  expect(insufficient.openDynastyOffseason(undefined, message => messages.push(message))).toBe(false);
  expect(messages).toEqual([expect.stringContaining(team.shortName + '：首发仅 4/5 人')]);
  expect(get()).toBe(insufficient);
});
