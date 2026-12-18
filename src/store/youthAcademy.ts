import { generationalPotential } from '../data/generationalProdigy';
import { balancedProspectRole,PROSPECT_ROLES,SCOUT_ROLE_LABELS } from '../data/prospectRoles';
import { proRegenId } from '../data/proRegenIds';
import { careerRegenIds } from './regenRegistry';
import { AGENT_CATALOG, canonicalAgentPool } from '../data/agentCatalog';
import { REGION_IDS } from '../data/regions';
import { playerResidency, withPlayerResidency } from '../data/residency';
import { computeLegacyPlayerRating, contractedPlayers } from '../data/teams2026';
import type { ClubFinanceState, MatchReport, Player, PlayerRole, RegionId, ReportPlayer, Team } from '../types';
import { clubKey, moveDynastyPlayer } from './dynasty';
import { metric, sameTeamInReport } from './matchReports';
import { getPlayerMorale, getTeamMorale, recomputeTeamChemistry } from './moraleSystem';
import { carryEdits, type PlayerEdit } from './playerEditor';
import { contractOf, registrationError, teamSales } from './transferEngine';
import { importCount, MAX_IMPORTS, playerKey } from './playerRegions';
import type { CareerState } from './useCareerStore';
import { createSeededRng } from '../engine/SeededRng';
import { profile } from './playerDevelopment';
import { TRAINING_FOCUS, TRAINING_FEE, recordSecondTeamGame, secondTeamStart, validSecondTeam,
  type SecondTeamAssignment, type TrainingFocus } from './secondTeam';

// The five starters remain the only match inputs. A graduate carries this
// contract through the same roster moves as any other player.
export interface YouthPlayer extends Player {
  youth: {
    birthplace: RegionId;
    birthYear: number;
    potential: number;
    salary: number;
    initialRating: number;
    homegrownClub?: string;
    prodigy?: true;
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
  secondTeam?: Record<string, SecondTeamAssignment>;
  realLeagueYear?: number;
  reserves: { player: Player; edit?: PlayerEdit }[];
}

export type AcademyAction =
  | { kind: 'callup' }
  | { kind: 'secondTeam' | 'recallSecondTeam'; id: string }
  | { kind: 'specialize'; id: string; focus: TrainingFocus }
  | { kind: 'scout'; region: RegionId; role?:PlayerRole }
  | { kind: 'bench' | 'demote'; id: string }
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

const talents = ['operator_ace', 'big_game', 'clutch_master', 'refrag_specialist', 'entry_aggro'] as const;
export const PRODIGY_RATE = 1 / 12;
const legacyRoles = ['Duelist', 'Controller', 'Initiator', 'Sentinel'] as const;

export function isYouth(p: Player): p is YouthPlayer {
  const y = (p as Partial<YouthPlayer>)?.youth;
  return !!y && REGION_IDS.includes(y.birthplace) && Number.isInteger(y.birthYear)
    && Number.isInteger(y.potential) && y.potential >= p.rating && y.potential <= 99
    && Number.isInteger(y.initialRating) && y.initialRating >= 0 && y.initialRating <= y.potential
    && Number.isInteger(y.salary) && y.salary > 0
    && Number.isInteger(y.xp) && y.xp >= 0 && y.xp < 100;
}


function discover(state: CareerState, team: Team, region: RegionId, serial: number, targetRole?:PlayerRole): YouthPlayer {
  // Save-local rolls, independent of the match RNG. Reloading cannot re-roll a trip.
  let seed = 0;
  for (const c of [state.careerId, team.id, state.seasonYear, serial, region].join('/')) {
    seed = (Math.imul(seed, 31) + c.charCodeAt(0)) >>> 0;
  }
  const roll = (n: number) => Math.floor(((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32) * n);
  const pick = <T,>(items: readonly T[]) => items[roll(items.length)]!;
  const trait = pick(talents);
  // Preserve the older skills/age/stipend RNG cursor. Role and heroes use an independent stream.
  const previousRole=trait==='entry_aggro'?'Duelist':trait==='operator_ace'?pick(['Duelist','Sentinel'] as const):pick(legacyRoles);
  if(trait!=='operator_ace')roll(AGENT_CATALOG.filter(a=>a.role===previousRole).length);
  const key=JSON.stringify([state.careerId,clubKey(team.id)]);
  const role=targetRole??balancedProspectRole(key,serial-1);
  const heroRng=createSeededRng(JSON.stringify(['scout-agents',key,state.seasonYear,serial,region,role]));
  const listFor=(r:string)=>AGENT_CATALOG.filter(a=>a.role===r).map(a=>a.id);
  const randomHero=(items:string[])=>items[Math.floor(heroRng()*items.length)]!;
  const agents=listFor(role);
  const offset=Math.floor(heroRng()*agents.length);
  const pool=role==='Flex'?['Initiator','Controller','Sentinel'].map(r=>randomHero(listFor(r))):
    [...agents.slice(offset),...agents.slice(0,offset)].slice(0,3);
  const op=role==='Duelist'?'jett':role==='Sentinel'?'chamber':undefined;
  if(op&&trait==='operator_ace'&&!pool.includes(op))pool[0]=op;
  const baseline = 65 + roll(10);
  // Even spreads keep the five-weight OVR off half-point rounding ties at every level.
  const stat = () => baseline + roll(3) * 2 - 2;
  let skills = {
    aim: trait === 'operator_ace' ? baseline + 4 : stat(),
    gameSense: stat(), utility: stat(),
    clutch: trait === 'clutch_master' ? baseline + 4 : stat(),
    composure: trait === 'big_game' ? baseline + 4 : stat(),
  };
  // Independent prospect stream: existing standard scout outcomes retain the same seed/cursor.
  const special = createSeededRng(JSON.stringify(['prodigy', state.careerId, team.id, state.seasonYear, serial, region]));
  const prodigy = special() < PRODIGY_RATE;
  if (prodigy) {
    const span = (lo: number, hi: number) => lo + Math.floor(special() * (hi - lo + 1));
    skills = { aim: 90, gameSense: 65, clutch: 66, utility: 66, composure: 86 };
    for (let i = 0; i < 12; i++) {
      const next = { aim: span(86,93), gameSense: span(58,68), clutch: span(58,68), utility: span(58,68), composure: span(79,94) };
      const ovr = computeLegacyPlayerRating(next);
      if (ovr >= 74 && ovr <= 78) { skills = next; break; }
    }
  }
  const rating = computeLegacyPlayerRating(skills);
  const ordinaryPotential = Math.min(94, 80 + roll(12) + roll(5));
  const baselinePotential = prodigy ? Math.max(ordinaryPotential, 89 + Math.floor(special() * 7)) : ordinaryPotential;
  const rare = generationalPotential(JSON.stringify(['academy',state.careerId,team.id,state.seasonYear,serial,region]));
  const potential=rare??baselinePotential;
  roll(12); // Keep nationality, age and stipend on the established scout stream.
  const handle = proRegenId(region,JSON.stringify(['academy',state.careerId,team.id,state.seasonYear,region,serial]),careerRegenIds(state)).handle;
  return withPlayerResidency<YouthPlayer>({
    id: team.id + ':p:academy-' + clubKey(team.id) + '-' + serial, handle, name: handle,
    teamId: team.id, originRegion: team.region, nationality: pick(locations[region]),
    ...(rare?{generationalProdigy:true as const}:{}),
    ...skills, rating, role, traits: [trait], agentPool: pool, marketValue: rating * 1800,
    youth: {
      birthplace: region, birthYear: state.seasonYear - (16 + roll(3)), potential,
      salary: 250 + roll(6) * 50, initialRating: rating, xp: 0, lastBonus: 0,
      homegrownClub: clubKey(team.id), ...(prodigy ? { prodigy: true } : {}),
    },
  });
}

function finance(state: CareerState, amount: number, note: string, category: 'UPKEEP' | 'TRANSFER' | 'SCRIM',
  kind?: 'salary'|'sale'): ClubFinanceState {
  const f = state.clubFinance;
  return { ...f, balance: f.balance + amount, ledger: [...f.ledger, {
    id: 'academy-' + state.seasonYear + '-' + f.ledger.length, date: new Date().toISOString(), category, amount, note, ...(kind?{kind}:{}),
  }] };
}

export function academyPlayers(a: YouthAcademyState, teamId: string) {
  return a.players.filter(p => p.teamId === teamId);
}

/** Academy slots are separate from the seven registered first-team seats. */
export function academyIntakeIssue(state: CareerState) {
  const team = state.userTeamId ? state.teams[state.userTeamId] : undefined;
  if (!state.activeSlotId || !team || state.phase === 'LOBBY') return '当前俱乐部没有可用的青训营。';
  if (state.activeLiveMatch || state.preparation || state.activeChallengersMatch) return '备战或比赛中，青训操作已锁定。';
  if (state.transferMarket.loan) return '短租到期前锁定阵容。';
  if (academyPlayers(state.youthAcademy,team.id).length + teamSales(state,team).filter(isYouth).length >= ACADEMY_CAPACITY)
    return '青训营已满（最多 6 人），请先腾出名额。';
  return '';
}

export function academyIntake(state: CareerState, player: Player, source: 'new' | 'free' | 'bench'): Change & { player?: YouthPlayer } {
  const issue = academyIntakeIssue(state);
  if (issue) return {message:issue};
  const team = state.teams[state.userTeamId!]!;
  const a = state.youthAcademy, key = playerKey(player);
  const {age,birthYear,potential} = profile(player,state.seasonYear);
  if (!Number.isInteger(age) || age < 16 || age > 20) return {message:'仅 16–20 岁选手可送入青训营。'};
  if (player.emergencyCallUp || a.listed.includes(player.id)) return {message:'临时补位或已挂牌的选手不能下放。'};
  if (a.players.some(p=>playerKey(p)===key)) return {message:'该选手已登记在青训营。'};
  if (source === 'bench' && (player.teamId!==team.id || team.roster.some(p=>playerKey(p)===key) ||
      ![...team.reserves ?? [],...a.reserves.map(r=>r.player)].some(p=>p.teamId===team.id&&playerKey(p)===key)))
    return {message:'仅本队非首发替补可下放青训营。'};
  if (source !== 'bench' && player.teamId !== 'free-agent') return {message:'只能送入新建选手或自由人。'};
  const moved = moveDynastyPlayer(player,team.id);
  const youth: YouthPlayer = {...moved,youth:isYouth(player) ? player.youth : {
    birthplace: playerResidency(player) ?? team.region,birthYear,potential:Math.min(99,Math.max(player.rating,potential)),
    salary:300,initialRating:player.rating,homegrownClub:clubKey(team.id),xp:0,lastBonus:0,
  }};
  const academy = {...a,players:[...a.players,youth],reserves:a.reserves.filter(r=>playerKey(r.player)!==key)};
  const next = {...team,reserves:team.reserves?.filter(p=>playerKey(p)!==key)};
  const transferMarket = state.transferMarket;
  const existing = contractOf(transferMarket,player);
  const contract = source === 'bench' ? {...existing,expiresAfter:existing.expiresAfter ?? state.seasonYear+existing.years-1}
    : {value:player.rating*1800,salary:3600,years:1,expiresAfter:state.seasonYear,promise:'rotation' as const,clause:player.rating*1800};
  return {message:player.handle+' 已送入本队青训营。',player:youth,patch:{
    youthAcademy:academy, teams:{...state.teams,[team.id]:next},
    ...(source==='free'?{freeAgents:state.freeAgents.filter(p=>playerKey(p)!==key)}:{}),
    transferMarket:{...transferMarket,contracts:{...transferMarket.contracts,[key]:contract},
      inbox:transferMarket.inbox.filter(b=>b.playerId!==player.id)},
  }};
}

export function secondTeamCandidates(a: YouthAcademyState, team: Team, year: number) {
  const rosterKeys = new Set(team.roster.map(playerKey));
  const offered = a.listed.map(id => id.split(':p:').at(-1)!);
  const seen = new Set<string>();
  return [...academyPlayers(a,team.id), ...team.reserves ?? [], ...a.reserves.map(slot => slot.player)]
    .filter(p => {
      const key = playerKey(p);
      const age=profile(p,year).age;
      if (seen.has(key) || rosterKeys.has(key) || p.teamId !== team.id || offered.includes(key) ||
          p.emergencyCallUp || !Number.isInteger(age) || age < 16 || age >= 20) return false;
      seen.add(key);
      return true;
    });
}
export function academyMentor(team: Team, pupil: Player, year: number) {
  return team.roster.filter(p => p.role === pupil.role && profile(p,year).age >= 25)
    .sort((a,b) => b.gameSense - a.gameSense || b.rating - a.rating)[0];
}

export const grassrootsFoundingStipend=(annual:number)=>Math.min(500,Math.max(250,Math.round(annual/600)*50));

export function academyStipend(p:YouthPlayer) {
  // Earlier grassroots saves stored the annual founding contract here. Never
  // charge that amount again for every match; actual annual terms stay in MarketContract.
  return p.youth.salary>500 && playerKey(p).startsWith('founding-grassroots-')
    ? grassrootsFoundingStipend(p.youth.salary) : p.youth.salary;
}

export function trainingCost(team: Team, a: YouthAcademyState) {
  return [...academyPlayers(a, team.id), ...contractedPlayers(team).filter(isYouth)]
    .reduce((sum, p) => sum + academyStipend(p), 0);
}

function train(p: YouthPlayer, season?: number, report?: MatchReport, academyRow?: ReportPlayer): YouthPlayer {
  const y = p.youth;
  if (season != null && season - y.birthYear > 21) return p;
  const { rating: opening, aim, utility, gameSense, clutch, composure } = p;
  const start = season == null ? undefined : y.seasonStart?.year === season ? y.seasonStart
    : { year: season, rating: opening, aim, utility, gameSense, clutch, composure };
  // Keep one in-season advance in the academy, two for graduates. More is
  // awarded at rollover using verified appearances, not number of team games.
  const limit = start ? Math.min(y.potential, start.rating + (report && !academyRow ? 2 : 1)) : y.potential;
  if (p.rating >= limit) return p;
  // Quick simulations are estimates; partial and pre-ACS saves earn no performance XP.
  const row = academyRow ?? report?.players.find(r => r[0] === p.id);
  const points = row && metric(row, 'acsPoints');
  const acs = report && row && points != null && row[3] > 0 &&
    report.maps.every(m => m[3] === 'live') && report.maps.reduce((sum, m) => sum + m[1] + m[2], 0) === row[3]
    ? points / row[3] : undefined;
  const bonus = acs === undefined ? 0 : acs >= 240 ? 60 : acs >= 200 ? 20 : 0;
  const xp = y.xp + (report && !academyRow ? 40 : 30) + bonus;
  const step = xp >= 100 && p.rating < y.potential ? 1 : 0;
  const weak = y.prodigy && step ? 2 : step;
  let next = { ...p, aim: Math.min(99, p.aim + step), gameSense: Math.min(99, p.gameSense + weak),
    utility: Math.min(99, p.utility + weak), clutch: Math.min(99, p.clutch + weak), composure: Math.min(99, p.composure + step) };
  if (y.prodigy && computeLegacyPlayerRating(next) > Math.min(limit, p.rating + 1)) {
    next = { ...p, gameSense: Math.min(99,p.gameSense + step), utility: Math.min(99,p.utility + step),
      clutch: Math.min(99,p.clutch + step), composure: Math.min(99,p.composure + step), aim: Math.min(99,p.aim + step) };
  }
  const rating = Math.min(y.potential, computeLegacyPlayerRating(next));
  return { ...next, rating, marketValue: rating * 1800, youth: {
    ...y, seasonStart: start, xp: rating === y.potential ? 0 : xp % 100, lastAcs: acs, lastBonus: p.rating === y.potential ? 0 : bonus,
  } };
}

export function trainFromChallengers(p: YouthPlayer, report: MatchReport, row: ReportPlayer) {
  return train(p, report.year, report, row);
}

/** Called once by the career result commit, not by views, playback or save hydration. */
export function academyAfterSeries(state: CareerState, report: MatchReport | undefined, season?: number): Partial<CareerState> {
  if (!report || !state.userTeamId) return {};
  const a = state.youthAcademy;
  const team = state.teams[state.userTeamId]!;
  const played = sameTeamInReport(report, team.id);
  const cost = played ? trainingCost(team, a) : 0;
  const paid = cost > 0 && state.clubFinance.balance >= cost;
  let secondTeam = a.secondTeam;
  if (played && secondTeam && a.realLeagueYear !== (season ?? state.seasonYear)) {
    const next = { ...secondTeam };
    for (const p of secondTeamCandidates(a,team,season ?? state.seasonYear)) {
      const key = playerKey(p), plan = secondTeam[key];
      if (plan?.club === clubKey(team.id) && plan.year === (season ?? state.seasonYear)) {
        next[key] = recordSecondTeamGame(plan,p,report.id,!!academyMentor(team,p,plan.year));
      }
    }
    secondTeam = next;
  }
  // Sold prospects continue training with their new club, at no cost to the seller.
  const soldPlaying = (p: YouthPlayer) => p.teamId !== team.id && sameTeamInReport(report, p.teamId);
  if (!paid && !(played && a.scouted) && !a.players.some(soldPlaying) && secondTeam === a.secondTeam) return {};
  const players = a.players.map(p => ((paid && p.teamId === team.id) || soldPlaying(p)) ? train(p, season) : p);
  const youthAcademy = { ...a, scouted: a.scouted && !played, players, ...(secondTeam ? { secondTeam } : {}) };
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
  const program = state.youthAcademy.secondTeam?.[playerKey(p)];
  const performance = program?.source === 'challengers' && program.year === state.seasonYear &&
    program.fixtures.length >= 2 && program.rounds > 0
    ? Math.min(8_000, 300 * program.wins + 30 * Math.max(0, Math.floor(program.points / program.rounds) - 155)) : 0;
  const base = 4500 + 300 * (y.potential - 80) + 2000 * (p.rating - y.initialRating) + performance;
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
    const recruit:YouthPlayer={...p,...ratings,emergencyCallUp:true,generationalProdigy:undefined,youth:{...p.youth,potential:Math.min(95,p.youth.potential),initialRating:68,prodigy:undefined}};
    const next={...team,roster:[...team.roster,recruit]};
    return register(next,{...a,serial},recruit,recruit.handle+' 已由本队青训临时提拔，未发生转会费或签约扣费。');
  }
  if (action.kind === 'scout') {
    if (action.role!==undefined&&!PROSPECT_ROLES.includes(action.role)) return {message:'未知寻访位置。'};
    if (!REGION_IDS.includes(action.region) || a.scouted) return { message: '请先完成一场我队正赛再派球探。' };
    if (own.length + teamSales(state,team).filter(isYouth).length >= ACADEMY_CAPACITY) return { message: '青训合约已满。' };
    if (state.clubFinance.balance < SCOUT_FEE) return { message: '预算不足，无法派出球探。' };
    const serial = a.serial + 1;
    const p = discover(state, team, action.region, serial,action.role);
    return { message: p.handle + ' 加入青训营。' + (p.generationalProdigy?' 发现世代天才 · POT '+p.youth.potential:'') + (action.role?' 定向寻访：'+SCOUT_ROLE_LABELS[action.role]+'。':''), patch: {
      youthAcademy: { ...a, serial, scouted: true, players: [...a.players, p] },
      clubFinance: finance(state, -SCOUT_FEE, '球探选材 · ' + action.region + ' · ' + p.handle, 'UPKEEP'),
    } };
  }

  if (action.kind === 'secondTeam' || action.kind === 'recallSecondTeam' || action.kind === 'specialize') {
    const player = secondTeamCandidates(a,team,state.seasonYear).find(p => p.id === action.id);
    if (!player) return { message: '仅未满 20 岁、未挂牌的本队替补或青训可参加二队。' };
    const key = playerKey(player), club = clubKey(team.id);
    const existing = a.secondTeam?.[key];
    const plan = existing?.year === state.seasonYear && existing.club === club ? existing
      : secondTeamStart(club,state.seasonYear);
    const update = (assignment: SecondTeamAssignment) => ({
      ...a, secondTeam: { ...a.secondTeam, [key]: assignment },
    });
    if (action.kind === 'secondTeam') {
      if (existing?.active && existing === plan) return { message: '该选手已在二队历练。' };
      return { message: player.handle + ' 已派往二队。不进入一队首发或战绩。', patch: { youthAcademy: update({...plan,active:true}) } };
    }
    if (!existing?.active || existing !== plan) return { message: '请先派往二队。' };
    if (action.kind === 'recallSecondTeam') return {
      message: player.handle + ' 已召回；已积累的二队场次保留。', patch: { youthAcademy: update({...plan,active:false}) },
    };
    if (!('focus' in action) || !Object.prototype.hasOwnProperty.call(TRAINING_FOCUS,action.focus)) return { message: '未知专项。' };
    if (plan.focus) return { message: '本赛季已安排专项，未重复扣费。' };
    if (!Number.isSafeInteger(state.clubFinance.balance) || state.clubFinance.balance < TRAINING_FEE)
      return { message: '俱乐部预算不足，未扣费。' };
    const note = player.handle + ' · 二队专项：' + TRAINING_FOCUS[action.focus];
    return {
      message: note + '（已扣款）。', patch: { youthAcademy: update({...plan,focus:action.focus}),
        clubFinance: finance(state,-TRAINING_FEE,note,'SCRIM') },
    };
  }

  const prospect = own.find(p => p.id === action.id);
  const slot = a.reserves.find(x => x.player.id === action.id);
  const listed = a.listed.includes(action.id);
  const unlisted = a.listed.filter(id => id !== action.id);
  if (action.kind === 'demote') {
    const p = team.reserves?.find(p=>p.id===action.id) ?? slot?.player;
    return p ? academyIntake(state,p,'bench') : {message:'仅本队非首发替补可下放青训营。'};
  }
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
  const home = teams[teamId];
  const retained = new Set([...(home?.roster ?? []), ...(home?.reserves ?? []), ...reserves.map(r => r.player),
    ...players.filter(p => p.teamId === teamId)].map(playerKey));
  const secondTeam = !newSeason && saved.secondTeam ? Object.fromEntries(Object.entries(saved.secondTeam).filter(([k,plan]) =>
    retained.has(k) && validSecondTeam(plan) && plan.club === clubKey(teamId))) : {};
  return {
    ...(Object.keys(secondTeam).length ? { secondTeam } : {}),
    ...(!newSeason && Number.isSafeInteger(saved.realLeagueYear) ? { realLeagueYear: saved.realLeagueYear } : {}),
    serial: saved.serial, scouted: !newSeason && saved.scouted === true, players, reserves,
    listed: newSeason ? [] : players.filter(p => p.teamId === teamId && saved.listed.includes(p.id)).map(p => p.id),
  };
}
