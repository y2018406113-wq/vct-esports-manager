import { AGENT_CATALOG, canonicalAgentPool } from '../data/agentCatalog';
import { REGION_IDS } from '../data/regions';
import { playerResidency, withPlayerResidency } from '../data/residency';
import { computeLegacyPlayerRating, contractedPlayers } from '../data/teams2026';
import type { ClubFinanceState, MatchReport, Player, RegionId, Team } from '../types';
import { clubKey, moveDynastyPlayer } from './dynasty';
import { metric, sameTeamInReport } from './matchReports';
import { getPlayerMorale, getTeamMorale, recomputeTeamChemistry } from './moraleSystem';
import { carryEdits, type PlayerEdit } from './playerEditor';
import { contractOf, registrationError, teamSales } from './transferEngine';
import { importCount, MAX_IMPORTS, playerKey } from './playerRegions';
import type { CareerState } from './useCareerStore';

// The five starters remain the only match inputs. A graduate carries this
// contract through the same roster moves as any other player.
export interface YouthPlayer extends Player {
  youth: {
    birthplace: RegionId;
    birthYear: number;
    potential: number;
    salary: number;
    initialRating: number;
    xp: number;
    lastBonus: number;
    lastAcs?: number;
    /** XP already paid out during this season counts toward the annual budget. */
    seasonStart?: { year: number; rating: number; aim: number; utility: number;
      gameSense: number; clutch: number; composure: number };
  };
}

export interface YouthAcademyState {
  serial: number;
  scouted: boolean;
  // Includes sold players under the purchasing club's id, never a sixth starter.
  players: YouthPlayer[];
  listed: string[];
  reserves: { player: Player; edit?: PlayerEdit }[];
}

export type AcademyAction =
  | { kind: 'callup' }
  | { kind: 'scout'; region: RegionId }
  | { kind: 'bench'; id: string }
  | { kind: 'promote' | 'restore'; id: string; outgoing: string; keepRegistered?: boolean }
  | { kind: 'list' | 'withdraw'; id: string }
  | { kind: 'sell'; id: string; buyer: string; price: number };

export const ACADEMY_CAPACITY = 6;
export const SCOUT_FEE = 8000;
export const emptyAcademy = (): YouthAcademyState => ({
  serial: 0, scouted: false, players: [], listed: [], reserves: [],
});

const locations = {
  CN: ['CN'], Pacific: ['JP', 'KR', 'TH', 'SG'], Americas: ['BR', 'US', 'CA', 'AR'], EMEA: ['FR', 'DE', 'TR', 'ES'],
};
const names = ['Flux', 'Beryl', 'Mica', 'Taro', 'Echo', 'Rune', 'Onyx', 'Nori', 'Tide', 'Mizu', 'Prism', 'Nyx'];
const talents = ['operator_ace', 'big_game', 'clutch_master', 'refrag_specialist', 'entry_aggro'] as const;
const roles = ['Duelist', 'Controller', 'Initiator', 'Sentinel'] as const;

export function isYouth(p: Player): p is YouthPlayer {
  const y = (p as Partial<YouthPlayer>)?.youth;
  return !!y && REGION_IDS.includes(y.birthplace) && Number.isInteger(y.birthYear)
    && Number.isInteger(y.potential) && y.potential >= p.rating && y.potential <= 99
    && Number.isInteger(y.initialRating) && y.initialRating >= 0 && y.initialRating <= y.potential
    && Number.isInteger(y.salary) && y.salary > 0
    && Number.isInteger(y.xp) && y.xp >= 0 && y.xp < 100;
}

function discover(state: CareerState, team: Team, region: RegionId, serial: number): YouthPlayer {
  // Save-local rolls, independent of the match RNG. Reloading cannot re-roll a trip.
  let seed = 0;
  for (const c of [state.careerId, team.id, state.seasonYear, serial, region].join('/')) {
    seed = (Math.imul(seed, 31) + c.charCodeAt(0)) >>> 0;
  }
  const roll = (n: number) => Math.floor(((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32) * n);
  const pick = <T,>(items: readonly T[]) => items[roll(items.length)]!;
  const trait = pick(talents);
  const role = trait === 'entry_aggro' ? 'Duelist' : trait === 'operator_ace' ? pick(['Duelist', 'Sentinel'] as const) : pick(roles);
  const agents = AGENT_CATALOG.filter(a => a.role === role).map(a => a.id);
  const offset = trait === 'operator_ace' ? agents.indexOf(role === 'Duelist' ? 'jett' : 'chamber') : roll(agents.length);
  const pool = [...agents.slice(offset), ...agents.slice(0, offset)].slice(0, 3);
  const baseline = 65 + roll(10);
  // Even spreads keep the five-weight OVR off half-point rounding ties at every level.
  const stat = () => baseline + roll(3) * 2 - 2;
  const skills = {
    aim: trait === 'operator_ace' ? baseline + 4 : stat(),
    gameSense: stat(), utility: stat(),
    clutch: trait === 'clutch_master' ? baseline + 4 : stat(),
    composure: trait === 'big_game' ? baseline + 4 : stat(),
  };
  const rating = computeLegacyPlayerRating(skills);
  const potential = Math.min(94, 80 + roll(12) + roll(5));
  const handle = pick(names) + String(serial).padStart(2, '0');
  return withPlayerResidency<YouthPlayer>({
    id: team.id + ':p:academy-' + clubKey(team.id) + '-' + serial, handle, name: handle,
    teamId: team.id, originRegion: team.region, nationality: pick(locations[region]),
    ...skills, rating, role, traits: [trait], agentPool: pool, marketValue: rating * 1800,
    youth: {
      birthplace: region, birthYear: state.seasonYear - (16 + roll(3)), potential,
      salary: 250 + roll(6) * 50, initialRating: rating, xp: 0, lastBonus: 0,
    },
  });
}

function finance(state: CareerState, amount: number, note: string, category: 'UPKEEP' | 'TRANSFER',
  kind?: 'salary'|'sale'): ClubFinanceState {
  const f = state.clubFinance;
  return { ...f, balance: f.balance + amount, ledger: [...f.ledger, {
    id: 'academy-' + state.seasonYear + '-' + f.ledger.length, date: new Date().toISOString(), category, amount, note, ...(kind?{kind}:{}),
  }] };
}

export function academyPlayers(a: YouthAcademyState, teamId: string) {
  return a.players.filter(p => p.teamId === teamId);
}

export function trainingCost(team: Team, a: YouthAcademyState) {
  return [...academyPlayers(a, team.id), ...contractedPlayers(team).filter(isYouth)]
    .reduce((sum, p) => sum + p.youth.salary, 0);
}

function train(p: YouthPlayer, season?: number, report?: MatchReport): YouthPlayer {
  const y = p.youth;
  if (season != null && season - y.birthYear > 21) return p;
  const { rating: opening, aim, utility, gameSense, clutch, composure } = p;
  const start = season == null ? undefined : y.seasonStart?.year === season ? y.seasonStart
    : { year: season, rating: opening, aim, utility, gameSense, clutch, composure };
  // Keep one in-season advance in the academy, two for graduates. More is
  // awarded at rollover using verified appearances, not number of team games.
  const limit = start ? Math.min(y.potential, start.rating + (report ? 2 : 1)) : y.potential;
  if (p.rating >= limit) return p;
  // Quick simulations are estimates; partial and pre-ACS saves earn no performance XP.
  const row = report?.players.find(r => r[0] === p.id);
  const points = row && metric(row, 'acsPoints');
  const acs = report && row && points != null && row[3] > 0 &&
    report.maps.every(m => m[3] === 'live') && report.maps.reduce((sum, m) => sum + m[1] + m[2], 0) === row[3]
    ? points / row[3] : undefined;
  const bonus = acs === undefined ? 0 : acs >= 240 ? 60 : acs >= 200 ? 20 : 0;
  const xp = y.xp + (report ? 40 : 30) + bonus;
  const step = xp >= 100 && p.rating < y.potential ? 1 : 0;
  const next = { ...p, aim: Math.min(99, p.aim + step), gameSense: Math.min(99, p.gameSense + step),
    utility: Math.min(99, p.utility + step), clutch: Math.min(99, p.clutch + step), composure: Math.min(99, p.composure + step) };
  const rating = Math.min(y.potential, computeLegacyPlayerRating(next));
  return { ...next, rating, marketValue: rating * 1800, youth: {
    ...y, seasonStart: start, xp: rating === y.potential ? 0 : xp % 100, lastAcs: acs, lastBonus: p.rating === y.potential ? 0 : bonus,
  } };
}

/** Called once by the career result commit, not by views, playback or save hydration. */
export function academyAfterSeries(state: CareerState, report: MatchReport | undefined, season?: number): Partial<CareerState> {
  if (!report || !state.userTeamId) return {};
  const a = state.youthAcademy;
  const team = state.teams[state.userTeamId]!;
  const played = sameTeamInReport(report, team.id);
  const cost = played ? trainingCost(team, a) : 0;
  const paid = cost > 0 && state.clubFinance.balance >= cost;
  // Sold prospects continue training with their new club, at no cost to the seller.
  const soldPlaying = (p: YouthPlayer) => p.teamId !== team.id && sameTeamInReport(report, p.teamId);
  if (!paid && !(played && a.scouted) && !a.players.some(soldPlaying)) return {};
  const players = a.players.map(p => ((paid && p.teamId === team.id) || soldPlaying(p)) ? train(p, season) : p);
  const youthAcademy = { ...a, scouted: a.scouted && !played, players };
  if (!paid) return { youthAcademy };
  const roster = team.roster.map(p => isYouth(p) ? train(p, season, report) : p);
  return {
    youthAcademy,
    teams: { ...state.teams, [team.id]: { ...team, roster,
      ...(team.reserves ? { reserves: team.reserves.map(p => isYouth(p) ? train(p, season) : p) } : {}),
    } },
    clubFinance: finance(state, -cost, '青训津贴 · ' + report.id, 'UPKEEP','salary'),
  };
}

/** Domestic academy bids only. The buying club actually owns and pays for the prospect. */
export function academyBid(state: CareerState, p: YouthPlayer) {
  if (p.teamId !== state.userTeamId || !state.youthAcademy.listed.includes(p.id)) return;
  const y = p.youth;
  const base = 4500 + 300 * (y.potential - 80) + 2000 * (p.rating - y.initialRating);
  return Object.values(state.teams).flatMap(team => {
    if (team.id === p.teamId || team.region !== playerResidency(p) ||
        importCount(team, state.youthAcademy.reserves.map(s => s.player)) > MAX_IMPORTS) return [];
    const others = academyPlayers(state.youthAcademy, team.id);
    if (others.length >= ACADEMY_CAPACITY) return [];
    const need = team.roster.some(s => s.role === p.role) ? 0 : 1200;
    const price = base + need + (ACADEMY_CAPACITY - others.length) * 100;
    return team.budget >= price ? [{ team, price }] : [];
  }).sort((x, y) => y.price - x.price || y.team.budget - x.team.budget)[0];
}

type Change = { message: string; patch?: Partial<CareerState> };

export function manageAcademy(state: CareerState, action: AcademyAction): Change {
  const team = state.userTeamId && state.teams[state.userTeamId];
  if (!team || !state.activeSlotId) return { message: '请先进入生涯。' };
  if (state.activeLiveMatch || state.preparation) return { message: '备战或比赛中，青训操作已锁定。' };
  const a = state.youthAcademy;
  const own = academyPlayers(a, team.id);
  function register(next: Team, academy: YouthAcademyState, incoming: Player, message: string,
    extras: Partial<CareerState> = {}): Change {
    const error = registrationError(state,next,[],academy);
    if (error) return {message:error};
    const book = state.transferMarket, key = playerKey(incoming);
    return { message, patch: {
      teams:{...state.teams,[next.id]:next}, youthAcademy:academy, ...extras,
      ...(!book.contracts[key] ? {transferMarket: {...book,contracts: {
        ...book.contracts, [key]:contractOf(book,incoming),
      }}} : {}),
    } };
  }
  if (action.kind === 'callup') {
    if (team.roster.length>=5) return {message:'首发已满 5 人。'};
    const serial=a.serial+1;
    const p=discover(state,team,team.region,serial);
    const ratings={rating:68,aim:68,gameSense:68,utility:68,clutch:68,composure:68};
    const recruit:YouthPlayer={...p,...ratings,emergencyCallUp:true,youth:{...p.youth,initialRating:68}};
    const next={...team,roster:[...team.roster,recruit]};
    return register(next,{...a,serial},recruit,recruit.handle+' 已由本队青训临时提拔，未发生转会费或签约扣费。');
  }
  if (action.kind === 'scout') {
    if (!REGION_IDS.includes(action.region) || a.scouted) return { message: '请先完成一场我队正赛再派球探。' };
    if (own.length + teamSales(state,team).filter(isYouth).length >= ACADEMY_CAPACITY) return { message: '青训合约已满。' };
    if (state.clubFinance.balance < SCOUT_FEE) return { message: '预算不足，无法派出球探。' };
    const serial = a.serial + 1;
    const p = discover(state, team, action.region, serial);
    return { message: p.handle + ' 加入青训营。', patch: {
      youthAcademy: { ...a, serial, scouted: true, players: [...a.players, p] },
      clubFinance: finance(state, -SCOUT_FEE, '球探选材 · ' + action.region + ' · ' + p.handle, 'UPKEEP'),
    } };
  }

  const prospect = own.find(p => p.id === action.id);
  const slot = a.reserves.find(x => x.player.id === action.id);
  const listed = a.listed.includes(action.id);
  const unlisted = a.listed.filter(id => id !== action.id);
  if (action.kind === 'bench') {
    if (!prospect || listed) return { message: '请先撤牌或重新选择本队青训选手。' };
    const next = {...team,reserves:[...team.reserves ?? [],prospect]};
    return register(next,{...a,players:a.players.filter(p=>p!==prospect)},prospect,
      prospect.handle + ' 已注册为替补，原首发不变。');
  }
  if (action.kind === 'promote' || action.kind === 'restore') {
    const reserve = action.kind === 'restore' && team.reserves?.find(p => p.id === action.id);
    const incoming = action.kind === 'promote' ? prospect : reserve || slot?.player;
    const leaving = team.roster.find(p => p.id === action.outgoing);
    const fill = !action.outgoing && team.roster.length<5;
    if (!incoming || (!fill&&!leaving) || listed || incoming.teamId !== team.id)
      return { message: '阵容或挂牌状态已变更，请重新选择。' };
    const after = { ...team, roster: fill ? [...team.roster,incoming] : team.roster.map(p => p.id === leaving?.id ? incoming : p) };
    const reserves = a.reserves.filter(x => x !== slot);
    const players = a.players.filter(p => p !== prospect);
    // A first-team rotation is not an academy demotion. Keep both players
    // registered, including a graduate who is giving up a starting place.
    const rotate = action.kind==='restore' && action.keepRegistered;
    const demote = leaving && !rotate && isYouth(leaving) ? leaving : undefined;
    if (demote) players.push(demote);
    if (reserve || rotate) {
      after.reserves = (team.reserves ?? []).filter(p => p.id !== incoming.id);
      if (leaving && !demote) after.reserves.push(leaving);
    } else if (leaving && !isYouth(leaving)) {
      reserves.push({ player: leaving, edit: state.playerPatches[leaving.id] });
    }
    const patches = slot?.edit ? { ...state.playerPatches, [incoming.id]: slot.edit } : state.playerPatches;
    // Only the line-up changed. Preserve the other four players' form, the
    // reserve's morale and the club's results instead of resetting the season.
    const room = state.clubhouse;
    const clubhouse = recomputeTeamChemistry({
      ...room,
      players: { ...room.players, [incoming.id]: getPlayerMorale(room, incoming.id) },
      teams: { ...room.teams, [team.id]: {
        ...getTeamMorale(room, team.id), lineupKey: '', lineupMatches: 0, rosterIds: after.roster.map(p => p.id),
      } },
    }, team.id);
    return register(after,{...a,players,reserves},incoming,
      incoming.handle + ' 已首发' + (leaving ? '，' + leaving.handle + (demote?' 回到青训。':' 转入替补。'):'，原队员全部保留。'), {
        ...carryEdits({ teams: { ...state.teams, [team.id]: after }, freeAgents: state.freeAgents }, patches),
        clubhouse,
      });
  }
  if (!prospect) return { message: '该选手不在本队青训营。' };
  if(prospect.emergencyCallUp && action.kind!=='withdraw') return {message:'临时青训补位只能为本队效力。'};
  if (action.kind === 'sell') {
    const bid = academyBid(state, prospect);
    if (!bid || bid.price !== action.price || bid.team.id !== action.buyer) return { message: '报价已变更，请重新核对。' };
    const buyer = bid.team;
    const moved = { ...moveDynastyPlayer(prospect, buyer.id), youth: prospect.youth };
    const note = prospect.handle + ' 已转入 ' + buyer.shortName + ' 青训营';
    return { message: note + '。', patch: {
      youthAcademy: { ...a, listed: unlisted, players: a.players.map(p => p === prospect ? moved : p) },
      teams: { ...state.teams, [buyer.id]: { ...buyer, budget: buyer.budget - bid.price } },
      clubFinance: finance(state, bid.price, note, 'TRANSFER','sale'),
    } };
  }
  if ((action.kind === 'list') === listed) return { message: '挂牌状态已变更。' };
  return { message: action.kind === 'list' ? '已挂牌，确认报价后才会出售。' : '已撤牌。', patch: {
    youthAcademy: { ...a, listed: listed ? unlisted : [...a.listed, action.id] },
  } };
}

// Older v1–v4 saves lack the extension. On historical rollover only the
// continuing club retains its reserves; never duplicate an auto-filled starter.
export function restoreAcademy(saved: YouthAcademyState | undefined, teams: Record<string, Team>,
  teamId: string | null, newSeason = false): YouthAcademyState {
  if (!saved || !teamId || !Number.isSafeInteger(saved.serial) || saved.serial < 0 || !Array.isArray(saved.players)
      || !Array.isArray(saved.listed) || !Array.isArray(saved.reserves)) return emptyAcademy();
  const clubs = new Map(Object.values(teams).map(t => [clubKey(t.id), t]));
  const used = new Set(Object.values(teams).flatMap(contractedPlayers).map(playerKey));
  function restore(p: Player): Player | undefined {
    if (!p || typeof p.teamId !== 'string' || typeof p.id !== 'string' || !canonicalAgentPool(p.agentPool) ||
        !Array.isArray(p.traits) || used.has(playerKey(p))) return;
    const club = clubs.get(clubKey(p.teamId));
    if (!club) return;
    used.add(playerKey(p));
    return p.teamId === club.id ? p : moveDynastyPlayer(p, club.id);
  }
  const players = saved.players.flatMap(p => {
    if (!isYouth(p)) return [];
    const player = restore(p);
    return player && isYouth(player) ? [player] : [];
  });
  const reserves = saved.reserves.flatMap(slot => {
    const player = restore(slot?.player);
    return player?.teamId === teamId ? [{ player, edit: slot.edit }] : [];
  });
  return {
    serial: saved.serial, scouted: !newSeason && saved.scouted === true, players, reserves,
    listed: newSeason ? [] : players.filter(p => p.teamId === teamId && saved.listed.includes(p.id)).map(p => p.id),
  };
}
