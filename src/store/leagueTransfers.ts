import { createSeededRng } from '../engine/SeededRng';
import type { Player, ScheduleMatch, Team } from '../types';
import type { CareerState } from './useCareerStore';
import { clubKey } from './dynasty';
import { carryEdits } from './playerEditor';
import { playerKey, playerRegion } from './playerRegions';
import { contractOf, defaultContract, marketRegion, news, replace, restriction, winRate } from './transferEngine';

// Use the end of a league round, not a panel render / autosave / single fixture.
// This also advances the market when the managed team has a bye or is eliminated.
export function closesMarketRound(s: CareerState, match: ScheduleMatch, fixtures: ScheduleMatch[], nextPhase: CareerState['phase']) {
  // Keep the seeded knockout field intact until the whole Kickoff cup closes.
  if (s.phase === 'KICKOFF') return nextPhase !== s.phase;
  const regular = ['STAGE_1_REGULAR', 'STAGE_2_REGULAR', 'REGULAR_SEASON'].includes(s.phase);
  if (!regular || (match.round !== 1 && match.round % 3 !== 0)) return false;
  return fixtures.some(f => f.id === match.id) && !fixtures.some(f => f.id !== match.id && f.round === match.round
    && f.status === 'PENDING' && f.teamAId && f.teamBId);
}

const strengths = ['aim','gameSense','clutch','utility','composure'] as const;
type Strength = typeof strengths[number];
type Slot = { team:Team; player:Player; salary:number; value:number; loss:number; rate:number; gap:Strength };

// Five balanced roles can still hide a shared weakness in the other four players.
function lineGap(team:Team, leaving:Player) {
  const others = team.roster.filter(p => p !== leaving);
  const total = (key:Strength) => others.reduce((n,p) => n + p[key],0);
  return strengths.reduce((weak,key) => total(key) < total(weak) ? key : weak);
}
function need(slot: Slot, player: Player) {
  const { team, player: outgoing, rate } = slot;
  const newRole = !team.roster.some(p => p.role === player.role);
  const gain = .7 * (player.rating - outgoing.rating) + .3 * (player[slot.gap] - outgoing[slot.gap]);
  return gain * (1.18 - .36 * rate) + (player.role === outgoing.role ? 0
    : (newRole ? 7 : 0) - slot.loss) - (outgoing.id === team.designatedIglId ? 5 : 0);
}
function afford(team: Team, expense: number) {
  // Keep a reserve for operations even after the replacement's first annual payroll.
  return Number.isSafeInteger(expense) && expense >= 0 && team.budget - expense >= Math.max(10000, .08 * team.budget);
}

export function runLeagueWindow(s: CareerState, key: string): Partial<CareerState> {
  if (!s.activeSlotId || !s.userTeamId || s.activeLiveMatch || s.preparation) return {};
  const window = (s.transferMarket.window ?? 0) + 1;
  let book = { ...s.transferMarket, window };
  const blocked = new Set([s.userTeamId, book.loan?.partnerId, book.talk?.sellerId, ...book.inbox.map(b => b.buyerId)]);
  const cooling = (book.news ?? []).filter(n => window - n.window <= 2);
  const clubs = new Set(cooling.flatMap(n => n.clubs)), players = new Set(cooling.flatMap(n => n.players));
  const roll = createSeededRng('market:' + s.seasonYear + ':' + key + ':' + window);
  const slots: Slot[] = [];
  const teams = { ...s.teams };
  const contracts = { ...book.contracts };
  for (const team of Object.values(teams)) {
    if (blocked.has(team.id) || clubs.has(clubKey(team.id)) || restriction(team)) continue;
    const rate = winRate(s, team);
    for (const player of team.roster) {
      if (players.has(playerKey(player))) continue;
      const { salary, value } = contractOf(book, player);
      const loss = team.roster.filter(p => p.role === player.role).length > 1 ? 0 : 7;
      slots.push({team, player, salary, value, loss, rate, gap:lineGap(team,player)});
    }
  }

  // Only make a two-way move when both managers improve their fit. Teams with a
  // surplus at a role can trade a stronger player for coverage and a cash top-up.
  let best: { a:Slot; b:Slot; cash:number; score:number } | undefined;
  for (const [i, a] of slots.entries()) {
    for (let k = 0; k < i; k++) {
      const b = slots[k]!;
      if (a.team === b.team) continue;
      const left = need(a,b.player), right = need(b,a.player);
      if (left < .5 || right < .5) continue;
      const cash = Math.round((b.value - a.value) * .7 / 100) * 100; // positive: A pays B
      if (!afford(a.team, b.salary + Math.max(0, cash)) || !afford(b.team, a.salary + Math.max(0,-cash))) continue;
      if (restriction(replace(a.team,a.player,b.player)) || restriction(replace(b.team,b.player,a.player))) continue;
      const score = Math.min(left,right) + (left+right)*.3 - Math.abs(cash)/85000 + roll()*1.8;
      if (!best || best.score < score) best = { a,b,cash,score };
    }
  }
  if (best) {
    const { a,b,cash } = best;
    teams[a.team.id] = { ...replace(a.team,a.player,b.player), budget:a.team.budget - cash - b.salary };
    teams[b.team.id] = { ...replace(b.team,b.player,a.player), budget:b.team.budget + cash - a.salary };
    blocked.add(a.team.id); blocked.add(b.team.id);
    const fee = cash ? ' · ' + (cash > 0 ? a : b).team.shortName + ' 补差 $' + Math.abs(cash).toLocaleString('zh-CN') : '';
    book = { ...news(book,s.seasonYear,'swap',[a.team,b.team],[a.player,b.player],
      a.team.shortName + ' 签入 ' + b.player.handle + '，' + b.team.shortName + ' 换入 ' + a.player.handle + fee), window };
  }

  let pick: { slot:Slot; incoming:Player; score:number } | undefined;
  for (const incoming of s.freeAgents) {
    // Custom-player auctions have their own settlement; never poach a promised
    // free signing, a custom-creator return option, or a just-released player.
    if (incoming.customProfile || incoming.customRelease || incoming.id === book.talk?.targetId
      || !marketRegion(incoming) || players.has(playerKey(incoming))) continue;
    const salary = defaultContract(incoming,false).salary;
    for (const slot of slots) {
      if (blocked.has(slot.team.id) || !afford(slot.team,salary)) continue;
      const gain = need(slot,incoming);
      if (gain < 2 || restriction(replace(slot.team,slot.player,incoming))) continue;
      const score = gain + 3*(1-slot.rate) + roll() - salary/slot.team.budget*10;
      if (!pick || pick.score < score) pick = { slot,incoming,score };
    }
  }
  let freeAgents = s.freeAgents;
  if (pick) {
    const { slot: {team,player}, incoming } = pick;
    const released = { ...player, originRegion:playerRegion(player), teamId:'free-agent' };
    const terms = { ...defaultContract(incoming,false), years:1 };
    teams[team.id] = { ...replace(team,player,incoming), budget:team.budget-terms.salary };
    contracts[playerKey(incoming)] = terms;
    contracts[playerKey(player)] = defaultContract(released,true);
    freeAgents = [...freeAgents.filter(p => p.id !== incoming.id), released];
    book = { ...news(book,s.seasonYear,'free',[team],[incoming,player],
      team.shortName + ' 免签 ' + incoming.handle + ' · ' + player.handle + ' 转为自由身'), window };
  }
  const moved = best || pick;
  return {
    ...(moved ? carryEdits({teams,freeAgents},s.playerPatches) : {}),
    transferMarket:{ ...book, contracts },
  };
}
