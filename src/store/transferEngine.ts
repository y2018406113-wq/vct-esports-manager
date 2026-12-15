import type { Player, Team, RegionId, ScheduleMatch, ClubFinanceState } from '../types';
import type { ClubStyle, IncomingBid, MarketContract, Talk, Terms, TransferBook, TransferCommand, TransferResult, TransferNews } from '../types/transfer';
import { clubKey, moveDynastyPlayer } from './dynasty';
import { importCount, MAX_IMPORTS, playerKey, playerRegion } from './playerRegions';
import { carryEdits } from './playerEditor';
import { createClubhouseForRoster } from './moraleSystem';
import { sameTeamInReport, seasonLeaderboard } from './matchReports';
import { resolvePlayerTraits } from '../data/traits';
import { contractedPlayers } from '../data/teams2026';
import type { CareerState } from './useCareerStore';

type Pool = Pick<CareerState, 'teams' | 'freeAgents'> & Partial<Pick<CareerState, 'youthAcademy'>>;
type Outcome = TransferResult & { patch?: Partial<CareerState> };
const fail = (message: string): Outcome => ({ ok: false, message });
const ok = (message: string, transferMarket: TransferBook, patch: Partial<CareerState> = {}): Outcome =>
  ({ ok: true, message, patch: { ...patch, transferMarket } });
const money = (value: number) => Number.isSafeInteger(value) && value >= 0 && value <= 10_000_000;
const count = (value: number) => Number.isSafeInteger(value) && value >= 0;
const round100 = (amount: number) => 100 * Math.round(amount / 100);
const validRole = (role: string) => ['core', 'starter', 'rotation'].includes(role);
const oneToThree = (n: number) => Number.isInteger(n) && n >= 1 && n <= 3;
const kinds = ['cash', 'swap', 'clause', 'loan', 'free'];
const bonusDiscount: Record<ClubStyle, number> = { 豪门: .25, 务实: .45, 重建: .6 };
export const loanWages = (salary: number) => round100(salary * .15);

// Simulated free-agent registration, never inferred from nationality. Three of these
// also occur in published local edition rosters; the fourth is a game default.
const registrations: Record<string, RegionId> = {
  'fa-vo0kashu': 'CN', 'fa-yay': 'Americas', 'fa-marved': 'Americas', 'fa-cned': 'EMEA',
};
export function marketRegion(player: Player) {
  const key = playerKey(player);
  return playerRegion(player) ?? (Object.hasOwn(registrations, key) ? registrations[key] : undefined);
}

export function defaultContract(p: Player, free: boolean): MarketContract {
  const value = p.marketValue && money(p.marketValue) ? p.marketValue : p.rating * 1800;
  return {
    value, years: free ? 0 : p.rating >= 86 ? 3 : p.rating >= 79 ? 2 : 1,
    salary: round100(value * .12), promise: p.rating >= 88 ? 'core' : 'starter',
    clause: free ? 0 : round100(value * 1.55),
  };
}

export function contractOf(book: TransferBook, player: Player): MarketContract {
  const key = playerKey(player);
  return Object.hasOwn(book.contracts, key) ? book.contracts[key]! : defaultContract(player, player.teamId === 'free-agent');
}

// Additional registered substitutes never enter the five match slots until promoted.
export function reserves(team: Team) {
  return (team as Team & { reserves?: Player[] }).reserves ?? [];
}
export function clubPlayers(team: Team) {
  return [...team.roster, ...reserves(team)];
}
function withReserves(team: Team, players: Player[]) {
  return { ...team, reserves: players };
}
export function news(book: TransferBook, year: number, kind: TransferNews['kind'],
  clubs: Team[], players: Player[], headline: string): TransferBook {
  const entry = { year, window: book.window ?? 0, kind, clubs: clubs.map(t => clubKey(t.id)),
    players: players.map(playerKey), headline };
  return { ...book, news: [entry, ...(book.news ?? [])].slice(0, 36) };
}

/** Optional v3/v4 sidecar. Never rewrite a player, a frozen fixture or an existing ledger to seed it. */
export function transferBook(pool: Pool & Partial<Pick<CareerState, 'youthAcademy'>>, saved?: TransferBook, nextYear = false): TransferBook {
  const contracts: Record<string, MarketContract> = {};
  function add(p: Player, free: boolean) {
    const key = playerKey(p), fallback = defaultContract(p, free);
    const prev = saved?.contracts?.[key];
    const value = prev?.value && money(prev.value) ? prev.value : fallback.value;
    const years = prev && oneToThree(prev.years) ? prev.years : fallback.years;
    contracts[key] = {
      value, salary: prev?.salary && money(prev.salary) ? prev.salary : fallback.salary,
      promise: prev && validRole(prev.promise) ? prev.promise : fallback.promise,
      // A starter at expiry stays on a one-season rolling deal, never silently removed from the five.
      years: free ? 0 : nextYear ? Math.max(1, years - 1) : years,
      clause: free ? 0 : prev?.clause && money(prev.clause) ? prev.clause : fallback.clause,
    };
  }
  // Team-registered bench and academy replacements are distinct reserves.
  for (const team of Object.values(pool.teams)) for (const p of contractedPlayers(team)) add(p, false);
  for (const { player } of pool.youthAcademy?.reserves ?? []) add(player, false);
  for (const p of pool.freeAgents) add(p, true);
  const fresh: TransferBook = {
    serial: 0, round: 0, contracts, cooldowns: {}, declinedBuyers: {},
    window: saved && count(saved.window ?? -1) ? saved.window : 0,
    news: Array.isArray(saved?.news) ? saved.news.filter(n =>
      n && count(n.year) && count(n.window) && typeof n.headline === 'string'
      && ['sale', 'sign', 'free', 'swap'].includes(n.kind)
      && [n.clubs,n.players].every(list => Array.isArray(list) && list.every(k => typeof k === 'string'))).slice(0,36) : [],
    talk: null, inbox: [], loan: null, bonusReserve: 0, bonusClaims: {},
  };
  if (!saved || nextYear) return fresh;
  if (count(saved.round)) fresh.round = saved.round;
  if (count(saved.serial)) fresh.serial = saved.serial;
  for (const [id, amount] of Object.entries(saved.bonusClaims ?? {})) {
    if (!Object.hasOwn(pool.teams, id) || !money(amount) || !money(fresh.bonusReserve + amount)) continue;
    fresh.bonusReserve += amount;
    fresh.bonusClaims[id] = amount;
  }
  for (const [key, expiry] of Object.entries(saved.cooldowns ?? {})) {
    if (Object.hasOwn(contracts, key) && count(expiry) && expiry > fresh.round) fresh.cooldowns[key] = expiry;
  }
  for (const [id, expiry] of Object.entries(saved.declinedBuyers ?? {})) {
    if (Object.hasOwn(pool.teams, id) && count(expiry) && expiry > fresh.round) fresh.declinedBuyers[id] = expiry;
  }
  if (Array.isArray(saved.inbox)) fresh.inbox = saved.inbox.filter(b => b && typeof b.id === 'string'
    && typeof b.playerId === 'string' && typeof b.buyerId === 'string' && Object.hasOwn(pool.teams, b.buyerId)
    && count(b.expires) && b.expires > fresh.round && money(b.cash) && money(b.ceiling) && b.cash <= b.ceiling
    && (b.acs === undefined || (Number.isFinite(b.acs) && b.acs >= 0))).slice(0, 3);
  const loan = saved.loan;
  if (loan && Object.hasOwn(pool.teams, loan.partnerId) && count(loan.due) && loan.due > fresh.round &&
    typeof loan.targetId === 'string' && typeof loan.outgoingId === 'string') fresh.loan = loan;
  const t = saved.talk;
  if (!fresh.loan && t && typeof t.id === 'string' && ['club', 'personal'].includes(t.stage)
    && typeof t.outgoingId === 'string' && typeof t.targetId === 'string' && kinds.includes(t.kind)
    && (t.kind === 'free' ? t.sellerId === null : !!t.sellerId && Object.hasOwn(pool.teams, t.sellerId))
    && oneToThree(t.patience) && money(t.cash) && money(t.bonus) && money(t.asking)
    && (t.premium === undefined || money(t.premium)) && typeof t.message === 'string' && ['豪门', '务实', '重建'].includes(t.personality)) fresh.talk = t;
  return fresh;
}

export function clubStyle(team: Team): ClubStyle {
  return team.budget >= 800000 ? '豪门' : team.budget <= 550000 ? '重建' : '务实';
}

export function winRate(s: CareerState, team: Team) {
  let wins = 1, total = 2;
  for (const report of Object.values(s.matchReports)) {
    if (report.year !== s.seasonYear || !sameTeamInReport(report, team.id)) continue;
    total++;
    if ((report.score[0] > report.score[1] ? report.teamA.id : report.teamB.id) === team.id) wins++;
  }
  return wins / total;
}

export function salaryRequest(s: CareerState, target: Player, terms: Omit<Terms, 'salary'>) {
  const current = contractOf(s.transferMarket, target);
  const home = s.teams[s.userTeamId!]!;
  const region = marketRegion(target) === home.region ? 0 : .12;
  const record = (.5 - winRate(s, home)) * .45;
  const role = { core: -.10, starter: 0, rotation: .26 }[terms.promise];
  const lockIn = Math.max(0, terms.clause / current.value - 1.5) * .16;
  const minimum = round100(current.salary * (1 + region + record + role + lockIn + (2 - terms.years) * .04));
  return { minimum, region, record, role };
}

export function clubDemand(s: CareerState, seller: Team, target: Player, swap?: Player) {
  const contract = contractOf(s.transferMarket, target);
  const solo = seller.roster.filter(p => p.role === target.role).length === 1;
  const core = seller.designatedIglId === target.id || contract.promise === 'core'
    || target.rating >= Math.max(...seller.roster.map(p => p.rating));
  const rate = winRate(s, seller);
  const fit = swap && (swap.role === target.role || !seller.roster.some(p => p.role === swap.role));
  // Strong records and a scarce role add leverage, not a static "unsellable" flag.
  const premium = round100(contract.value * Math.max(0, .12 * rate
    + (solo ? .105 : .02) + (core ? .14 : 0) - (fit ? .09 : 0)));
  const factors = [contract.years + ' 年合同', core && '建队核心', solo && '位置稀缺',
    rate > .5 && '近期强势', fit && '互换补强'].filter(Boolean).join(' · ');
  return { premium, factors };
}

function askingPrice(book: TransferBook, kind: Talk['kind'], style: ClubStyle, target: Player, leaving: Player, premium = 0) {
  const contract = contractOf(book, target);
  if (kind === 'free') return 0;
  if (kind === 'clause') return contract.clause;
  const demand = contract.value * ({ 豪门: 1.21, 务实: 1.04, 重建: .92 }[style] + (contract.years - 1) * .045);
  if (kind === 'loan') return round100(demand * .14);
  const swap = kind === 'swap' ? contractOf(book, leaving).value * (style === '重建' ? .93 : .74) : 0;
  return Math.min(contract.clause, Math.max(5000, round100(demand + premium - swap)));
}

export function replace(team: Team, outgoing: Player, incoming: Player): Team {
  const player = moveDynastyPlayer({ ...incoming, originRegion: marketRegion(incoming) }, team.id);
  return { ...team, roster: team.roster.map(p => p.id === outgoing.id ? player : p) };
}

export function restriction(team: Team) {
  if (team.roster.length !== 5 || new Set(team.roster.map(playerKey)).size !== 5) return '首发名单异常，请重新选择。';
  const unknown = team.roster.find(p => !playerRegion(p));
  if (unknown) return `无法核实 ${unknown.handle} 的注册赛区。`;
  if (importCount(team) > MAX_IMPORTS) return `${team.shortName} 签约后超过外援上限，每队最多 2 名外援。`;
}

// Cash sales do not send the managed player's outgoing starter to the seller.
// Prefer an eligible unsigned pro. A depleted market (notably the historical
// five-player editions) uses a clearly fictional local stand-in, not a star clone.
function cover(s: CareerState, team: Team, departing: Player) {
  const eligible = s.freeAgents.filter(p => !restriction(replace(team, departing, p)) &&
    contractOf(s.transferMarket, p).salary <= team.budget);
  const replacement = eligible.sort((a, b) => Number(b.role === departing.role) - Number(a.role === departing.role)
    || b.rating - a.rating)[0];
  if (replacement) return replacement;
  const key = `standin-${clubKey(team.id)}-${s.seasonYear}-${s.transferMarket.serial}`;
  const youth: Player = {
    id: `${team.id}:p:${key}`, handle: `${team.shortName}-R${s.transferMarket.serial}`,
    name: '本区临时替补（模拟）', teamId: team.id, originRegion: team.region, nationality: '—',
    role: departing.role, rating: 70, aim: 70, gameSense: 70, utility: 70, clutch: 70, composure: 70,
    agentPool: [...departing.agentPool], traits: [], marketValue: 75000,
  };
  return { ...youth, traits: resolvePlayerTraits(youth) };
}

function plan(s: CareerState, t: Pick<Talk, 'targetId' | 'sellerId' | 'outgoingId' | 'kind'>) {
  const home = s.teams[s.userTeamId!];
  const seller = t.sellerId && Object.hasOwn(s.teams, t.sellerId) ? s.teams[t.sellerId] : undefined;
  if (!home || !kinds.includes(t.kind) || (t.kind === 'free' ? t.sellerId !== null : !seller || home.id === seller.id)) return;
  const target = (seller ? clubPlayers(seller) : s.freeAgents).find(p => p.id === t.targetId);
  const leaving = home.roster.find(p => p.id === t.outgoingId);
  if (!leaving || !target || playerKey(leaving) === playerKey(target)) return;
  const exchange = t.kind === 'swap' || t.kind === 'loan';
  const bench = seller && reserves(seller).some(p => p.id === target.id);
  if (bench && t.kind === 'loan') return; // loan return pairs two starting slots
  const fill = seller ? exchange ? leaving : bench ? undefined : cover(s, seller, target) : undefined;
  const mine = replace(home, leaving, target);
  const theirs = !seller ? undefined : bench
    ? withReserves(seller, reserves(seller).flatMap(p => p.id !== target.id ? [p] :
        fill ? [moveDynastyPlayer(fill, seller.id)] : []))
    : replace(seller, target, fill!);
  const error = restriction(mine) ?? (theirs && restriction(theirs));
  return { home, seller, target, leaving, fill, mine, theirs, exchange, error };
}

function finance(funds: ClubFinanceState, amount: number, note: string): ClubFinanceState {
  return {
    ...funds, balance: funds.balance + amount, ledger: [...funds.ledger, {
      id: 'market-' + funds.ledger.length, category: 'TRANSFER', note, amount, date: new Date().toISOString(),
    }],
  };
}

function changeRoster(s: CareerState, mine: Team, theirs: Team | undefined, freeAgents: Player[]) {
  const teams = { ...s.teams, [mine.id]: mine };
  if (theirs) teams[theirs.id] = theirs;
  return {
    ...carryEdits({ teams, freeAgents }, s.playerPatches),
    clubhouse: createClubhouseForRoster(mine.id, mine.roster), preparation: undefined,
  };
}

// Closing a deal is one immutable store patch: the five, player edits, both budgets,
// available pool, season obligations and the human-readable ledger must agree.
function sign(s: CareerState, t: Talk, terms: Extract<TransferCommand, { type: 'personal' }>): Outcome {
  const book = s.transferMarket, offer = plan(s, t);
  if (!offer) return fail('名单已变动，请结束谈判重新选择。');
  if (offer.error) return fail(offer.error);
  const { target, leaving, fill, mine, theirs, exchange } = offer;
  // Release permission belongs to this final click, never to a saved quote.
  if (!exchange && terms.confirmReleaseId !== leaving.id) {
    return fail(`暂无替补席，请单独确认与 ${leaving.handle} 解约并将其转为自由身。`);
  }
  const previous = contractOf(book, target);
  const loan = t.kind === 'loan';
  const asking = askingPrice(book, t.kind, t.personality, target, leaving, t.premium);
  const direct = t.kind === 'free' || t.kind === 'clause';
  if (asking !== t.asking || (offer.seller && clubStyle(offer.seller) !== t.personality)
    || (direct && t.cash !== asking) || ((direct || loan) && t.bonus > 0)
    || t.cash + t.bonus * bonusDiscount[t.personality] < asking) return fail('报价已失效，请重新谈判。');
  if (!loan) {
    if (!money(terms.salary) || !terms.salary || !oneToThree(terms.years) || !validRole(terms.promise) ||
        !money(terms.clause) || terms.clause < previous.value) return fail('年薪须为正整数，合约 1–3 年，解约金不低于身价。');
    const { minimum } = salaryRequest(s, target, terms);
    if (terms.salary < minimum) return decline(s, t, `选手希望年薪至少 ${minimum}，可调整定位、年限或解约金。`);
  }
  const payroll = loan ? loanWages(previous.salary) : terms.salary * terms.years;
  const expense = payroll + t.cash + t.bonus;
  if (expense > s.clubFinance.balance) return fail(`余额不足，含薪资和预留奖金还差 ${expense - s.clubFinance.balance}。`);
  if (t.bonus && s.phase === 'COMPLETED') return fail('赛季已结束，不能再约定夺冠奖金。');
  if (loan && s.phase === 'COMPLETED') return fail('赛季已结束，下赛季再租借。');
  if (theirs) theirs.budget += t.cash;
  const freeAgents = s.freeAgents.filter(p => p.id !== target.id && p.id !== fill?.id);
  const contracts = { ...book.contracts };
  const released = { ...leaving, teamId: 'free-agent', originRegion: playerRegion(leaving) };
  if (!exchange) {
    freeAgents.push(released);
    contracts[playerKey(released)] = defaultContract(released, true);
    if (fill) {
      const replacementTerms = defaultContract(fill, false);
      contracts[playerKey(fill)] = replacementTerms;
      if (theirs && theirs.budget < replacementTerms.salary) return fail('对方暂无补位预算，请调整报价或改用互换。');
      if (theirs) theirs.budget -= replacementTerms.salary;
    }
  }
  if (!loan) contracts[playerKey(target)] = {
    value: previous.value, promise: terms.promise, clause: terms.clause, salary: terms.salary, years: terms.years,
  };
  if (!money(book.bonusReserve + t.bonus)) return fail('预留奖金超出总额度。');
  const bonusClaims = { ...book.bonusClaims };
  if (t.bonus && theirs) bonusClaims[theirs.id] = (bonusClaims[theirs.id] ?? 0) + t.bonus;
  const next: TransferBook = {
    ...book, talk: null, contracts, bonusClaims, bonusReserve: book.bonusReserve + t.bonus,
    inbox: loan ? [] : book.inbox.filter(b => b.playerId !== leaving.id && b.buyerId !== theirs?.id),
    loan: loan ? { partnerId: theirs!.id, targetId: target.id, outgoingId: leaving.id, due: book.round + 3 } : null,
  };
  const action = loan ? '双向租借 3 场' : exchange ? '互换' : '签约';
  const note = `${action} ${target.handle} · ${leaving.handle}${exchange ? ' 转出' : ' 解约为自由身'}；转会 ${t.cash}，锁定薪资 ${payroll}，预留冠军奖 ${t.bonus}`;
  return ok(note, news(next, s.seasonYear, 'sign', theirs ? [mine, theirs] : [mine], [target, leaving],
    mine.shortName + ' · ' + note), {
    ...changeRoster(s, mine, theirs, freeAgents),
    clubFinance: finance(s.clubFinance, -expense, note),
  });
}

export const teamSales = (s: CareerState, home: Team) =>
  [...clubPlayers(home), ...s.youthAcademy.reserves.map(slot => slot.player).filter(p => p.teamId === home.id)];

// An offer does not itself move players. Re-plan the buyer, registration, cost,
// departing slot and the named replacement again on explicit confirmation.
export function salePlan(s: CareerState, playerId: string, buyerId: string) {
  const home = s.userTeamId && s.teams[s.userTeamId], buyer = s.teams[buyerId];
  if (!home || !buyer || buyer.id === home.id || !Object.hasOwn(s.teams, buyer.id)) return;
  const player = teamSales(s, home).find(p => p.id === playerId);
  if (!player || !marketRegion(player) || clubPlayers(buyer).some(p => playerKey(p) === playerKey(player))) return;
  const starter = home.roster.some(p => p.id === player.id);
  const contract = contractOf(s.transferMarket, player);
  const salary = contract.salary;
  const reserve = Math.max(10000, Math.ceil(buyer.budget * .08));
  const buyerRoom = buyer.budget - salary - reserve;
  const vacancy = buyer.roster.filter(p => !restriction(replace(buyer, p, player))).map(p => {
    const short = !buyer.roster.some(other => other.role === player.role);
    const crowded = buyer.roster.filter(other => other.role === p.role).length > 1;
    const fit = p.role === player.role ? 5 : (short && crowded ? 10 : crowded ? 0 : -7);
    const score = player.rating - p.rating + fit - (buyer.designatedIglId === p.id ? 6 : 0);
    return { p, score, short };
  }).sort((a,b) => b.score - a.score)[0];
  if (!vacancy || buyerRoom <= 0) return;
  const value = contract.value * Math.min(1.35, .78 + .15 * (.5 - winRate(s,buyer))
    + .04 * Math.max(0, contract.years - 1) + .022 * vacancy.score);
  const ceiling = Math.min(buyerRoom, round100(value));
  if (ceiling <= 0) return;
  const coverPlayer = starter ? cover(s, home, player) : undefined;
  const coverCost = coverPlayer ? defaultContract(coverPlayer, false).salary : 0;
  return { home, buyer, player, starter, vacancy, coverPlayer, coverCost, ceiling, salary };
}

function sell(s: CareerState, cmd: Extract<TransferCommand, {type:'sell'}>): Outcome {
  const book = s.transferMarket, deal = salePlan(s, cmd.playerId, cmd.buyerId);
  if (!deal || cmd.serial !== book.serial || cmd.replaces !== deal.vacancy.p.id
    || cmd.coverId !== deal.coverPlayer?.id) return fail('报价或阵容已变化，请重新核对。');
  const { buyer, home, player, starter, vacancy, coverPlayer, coverCost, ceiling, salary } = deal;
  if (!money(cmd.cash) || !cmd.cash || cmd.cash > ceiling) return fail('对方拒绝了报价，最高接受 ' + ceiling + '。');
  if (s.clubFinance.balance + cmd.cash < coverCost) return fail('余额不足以签下补位选手。');
  const mine = coverPlayer ? replace(home, player, coverPlayer) : reserves(home).some(p => p.id === player.id)
    ? withReserves(home, reserves(home).filter(p => p.id !== player.id)) : home;
  const theirs = replace(buyer, vacancy.p, player);
  const error = restriction(mine) ?? restriction(theirs);
  if (error) return fail(error);
  theirs.budget -= cmd.cash + salary;
  const released = { ...vacancy.p, teamId: 'free-agent', originRegion: playerRegion(vacancy.p) };
  const freeAgents = [...s.freeAgents.filter(p => p.id !== coverPlayer?.id), released];
  const contracts = { ...book.contracts, [playerKey(released)]: defaultContract(released, true),
    [playerKey(player)]: { ...contractOf(book, player), salary, years: 1 } };
  if (coverPlayer) contracts[playerKey(coverPlayer)] = { ...defaultContract(coverPlayer, false), years: 1 };
  const slot = s.youthAcademy.reserves.find(x => x.player.id === player.id);
  const patches = slot?.edit ? { ...s.playerPatches, [player.id]: slot.edit } : s.playerPatches;
  const change = starter ? changeRoster(s, mine, theirs, freeAgents) : {
    ...carryEdits({ teams: { ...s.teams, [mine.id]: mine, [theirs.id]: theirs }, freeAgents }, patches),
    youthAcademy: { ...s.youthAcademy, reserves: s.youthAcademy.reserves.filter(x => x !== slot) },
  };
  const note = home.shortName + ' → ' + buyer.shortName + ' · ' + player.handle + ' 转会费 ' + cmd.cash
    + (coverPlayer ? '；' + coverPlayer.handle + ' 补位，薪资 ' + coverCost : '；首发不变');
  const next = { ...book, contracts, serial: book.serial + 1,
    inbox: book.inbox.filter(b => b.buyerId !== buyer.id && b.playerId !== player.id) };
  return ok(note, news(next, s.seasonYear, 'sale', [home, buyer], [player, released], note), {
    ...change, clubFinance: finance(s.clubFinance, cmd.cash - coverCost, note),
  });
}

function decline(s: CareerState, t: Talk, message: string, walk = false): Outcome {
  const book = s.transferMarket;
  const patience = walk ? 0 : t.patience - 1;
  const key = t.targetId.split(':p:').at(-1)!;
  const result = patience > 0 ? message : '拍桌离席，谈判破裂。冷却期为 2 场我队比赛，之后可重谈。';
  return {
    ok: false, message: result, patch: { transferMarket: {
      ...book, talk: patience > 0 ? { ...t, patience, message: result } : null,
      cooldowns: patience > 0 ? book.cooldowns : { ...book.cooldowns, [key]: book.round + 2 },
    } },
  };
}

export function negotiate(s: CareerState, cmd: TransferCommand): Outcome {
  if (!s.userTeamId || !s.activeSlotId || !s.teams[s.userTeamId]) return fail('请先进入生涯。');
  if (s.activeLiveMatch || s.preparation) return fail('请先结束备战或比赛。');
  const book = s.transferMarket, t = book.talk;
  if (cmd.type === 'reply' && cmd.action === 'reject') return answer(s, cmd);
  if (book.loan) return fail('短租到期前锁定阵容。');
  if (cmd.type === 'sell') return t ? fail('请先结束当前谈判。') : sell(s, cmd);
  if (cmd.type === 'start') {
    if (t) return fail('请先结束当前谈判。');
    const offer = plan(s, cmd);
    if (!offer) return fail('请重新选择俱乐部、首发及目标。');
    if (offer.error) return fail(offer.error);
    if (cmd.kind === 'loan' && s.phase === 'COMPLETED') return fail('赛季已结束，下赛季再租借。');
    const { target, seller, leaving } = offer;
    const remaining = (book.cooldowns[playerKey(target)] ?? 0) - book.round;
    if (remaining > 0) return fail(`谈判冷却中，还需完成 ${remaining} 场我队比赛。`);
    const personality = seller ? clubStyle(seller) : '务实';
    const demand = seller && (cmd.kind === 'swap' || cmd.kind === 'cash')
      ? clubDemand(s, seller, target, cmd.kind === 'swap' ? leaving : undefined) : undefined;
    const asking = askingPrice(book, cmd.kind, personality, target, leaving, demand?.premium);
    const direct = cmd.kind === 'clause' || cmd.kind === 'free';
    if (direct && asking > s.clubFinance.balance) return fail('预算不足以支付违约金。');
    const message = direct
      ? cmd.kind === 'clause' ? '触发违约金，选手仍须同意个人条款。' : '自由身免转会费，直接谈个人条款。'
      : `${seller!.shortName} · ${personality}，对方期望 ${asking} 游戏币。${demand?.factors ?? ''}`;
    return ok(message, { ...book, serial: book.serial + 1, talk: {
      kind: cmd.kind, targetId: cmd.targetId, sellerId: cmd.sellerId, outgoingId: cmd.outgoingId,
      id: `${s.careerId}:${s.seasonYear}:${book.serial + 1}`, personality, asking, premium: demand?.premium,
      stage: direct ? 'personal' : 'club', cash: direct ? asking : 0, bonus: 0, patience: 3, message,
    } });
  }
  if (cmd.type === 'reply') return t ? fail('请先结束当前谈判。') : answer(s, cmd);
  if (!t || t.id !== cmd.id) return fail('这轮谈判已结束。');
  if (cmd.type === 'cancel') {
    if (t.patience < 3) return decline(s, t, '', true);
    return ok('已退出谈判，不影响阵容与余额。', { ...book, talk: null });
  }
  if (cmd.type === 'personal') {
    return t.stage === 'personal' ? sign(s, t, cmd) : fail('俱乐部尚未同意。');
  }
  if (cmd.type !== 'club' || t.stage !== 'club') return fail('当前不是俱乐部谈判阶段。');
  const { cash, bonus } = cmd;
  if (!money(cash) || !money(bonus) || cash + bonus > s.clubFinance.balance) return fail('金额须为非负整数且在预算内。');
  if (bonus && (s.phase === 'COMPLETED' || t.kind === 'loan')) return fail('休赛期已结算或短租，不支持本季夺冠奖。');
  const weight = bonusDiscount[t.personality];
  const effective = cash + bonus * weight;
  if (effective < t.asking) {
    const short = Math.ceil(t.asking - effective);
    return decline(s, t, `奖金按 ${Math.round(weight * 100)}% 折算，还差 ${short} 现金。`, effective < t.asking * .5);
  }
  const message = '俱乐部已放行。确认个人条款前不会扣款或转移选手。';
  return ok(message, { ...book, talk: { ...t, stage: 'personal', cash, bonus, message } });
}

export function bidReplacement(s: CareerState, bid: IncomingBid) {
  const team = s.teams[s.userTeamId!], buyer = s.teams[bid.buyerId];
  const player = team?.roster.find(p => p.id === bid.playerId);
  if (!team || !player || !buyer || buyer.id === team.id) return;
  const incoming = bid.swapId ? buyer.roster.find(p => p.id === bid.swapId) : cover(s, team, player);
  if (!incoming) return;
  const replacement = bid.swapId ? incoming : [...buyer.roster].sort((a, b) =>
    a.rating - b.rating + (a.role === player.role ? -5 : 0) - (b.role === player.role ? -5 : 0)).find(p => {
    const test = replace(buyer, p, player);
    return !restriction(test);
  });
  if (!replacement) return;
  const mine = replace(team, player, incoming), theirs = replace(buyer, replacement, player);
  if (restriction(mine) || restriction(theirs)) return;
  return { mine, theirs, incoming, player, replacement, salary: bid.swapId ? 0 : defaultContract(incoming, false).salary };
}

function answer(s: CareerState, cmd: Extract<TransferCommand, { type: 'reply' }>): Outcome {
  const book = s.transferMarket;
  const bid = book.inbox.find(b => b.id === cmd.id);
  if (!bid || bid.expires <= book.round) return fail('该报价已失效。');
  const rest = book.inbox.filter(b => b.id !== bid.id);
  if (cmd.action === 'reject') return ok('已谢绝报价。对方在接下来两场不会再来询价。', {
    ...book, inbox: rest, declinedBuyers: { ...book.declinedBuyers, [bid.buyerId]: book.round + 3 },
  });
  const counter = cmd.action === 'counter';
  const next = counter ? { ...bid, swapId: cmd.swapId } : bid;
  const deal = bidReplacement(s, next);
  if (!deal) return fail('我方或对方阵容已变化，或交易后外援将超过 2 名。');
  const { mine, theirs, incoming, player, replacement } = deal;
  const credit = next.swapId ? round100(contractOf(book, incoming).value * .8) : 0;
  const max = Math.min(bid.ceiling - credit, theirs.budget);
  if (counter) {
    const cash = cmd.cash ?? Math.max(0, bid.cash - credit);
    if (!money(cash)) return fail('还价必须是非负整数。');
    if (!next.swapId && (!cash || (!bid.swapId && cash <= bid.cash))) return fail('只收现金时，请提高原报价或直接接受。');
    if (cash > max) return fail(max < 0 ? '对方不同意送出这名选手。' : `对方最多愿付 ${max}，原报价保留。`);
    const serial = book.serial + 1;
    const revised = { ...next, cash, id: `${s.careerId}:${s.seasonYear}:counter:${serial}` };
    return ok('对方同意还价，确认前仍可拒绝。', { ...book, serial, inbox: [revised, ...rest] });
  }
  if (cmd.action !== 'accept' || !money(bid.cash) || (!bid.cash && !bid.swapId) || bid.cash > max) return fail('对方报价已失效或可用预算不足。');
  if (cmd.confirmReplacementId !== incoming.id) return fail('请重新核对并确认补位选手。');
  const contracts = { ...book.contracts };
  const salary = deal.salary;
  if (s.clubFinance.balance + bid.cash < salary) return fail('余额不足以签下补位选手。');
  const freeAgents = s.freeAgents.filter(p => p.id !== incoming.id);
  if (!bid.swapId) {
    const released = { ...replacement, teamId: 'free-agent', originRegion: playerRegion(replacement) };
    freeAgents.push(released);
    contracts[playerKey(released)] = defaultContract(released, true);
    contracts[playerKey(incoming)] = { ...defaultContract(incoming, false), years: 1 };
  }
  theirs.budget -= bid.cash;
  const note = `${theirs.shortName} 签入 ${player.handle}，收入 ${bid.cash}；${incoming.handle} ${bid.swapId ? '互换加盟' : '补位，薪资 ' + salary}`;
  return ok(note, news({
    ...book, serial: book.serial + 1, inbox: rest.filter(b => b.playerId !== player.id && b.buyerId !== theirs.id), contracts,
  }, s.seasonYear, 'sale', [mine, theirs], [player, incoming], note), { ...changeRoster(s, mine, theirs, freeAgents), clubFinance: finance(s.clubFinance, bid.cash - salary, note) });
}

// Do not consume the match simulator's RNG. Series reports use the exact same
// round-weighted ACS as the leaderboard; missing stats never become fake zeros.
function incoming(s: CareerState, book: TransferBook, fixture: string): IncomingBid | null {
  const team = s.teams[s.userTeamId!]!;
  const ranking = seasonLeaderboard(Object.values(s.matchReports), s.seasonYear);
  const candidates = team.roster.filter(p => !book.inbox.some(b => b.playerId === p.id) &&
    (!book.talk || book.talk.outgoingId !== p.id)).map(player => {
    const row = ranking.find(r => r.id === playerKey(player));
    const acs = row?.acs;
    const form = acs === undefined ? 0 : Math.max(-.16, Math.min(.28, (acs - 190) / 420));
    return { player, acs, form, estimated: !!row?.sources.has('quick'), score: player.rating + form * 80 };
  }).sort((a, b) => b.score - a.score);
  const record = winRate(s, team);
  for (const { player, acs, form, estimated } of candidates) {
    const contract = contractOf(book, player);
    const price = round100(contract.value * (.94 + form + .15 * record + .03 * (contract.years - 1)));
    const buyers = Object.values(s.teams)
      .filter(t => t.id !== team.id && t.budget >= price && !book.declinedBuyers[t.id]
        && !book.inbox.some(b => b.buyerId === t.id))
      .map(t => {
        const fit = t.roster.filter(p => !restriction(replace(t, p, player)));
        const vacancy = Math.min(...fit.map(p => p.rating + (p.role === player.role ? 0 : 5)));
        return { t, score: player.rating - vacancy + Math.min(8, t.budget / 120000) };
      }).filter(item => Number.isFinite(item.score)).sort((a, b) => b.score - a.score);
    const buyer = buyers[0]?.t;
    if (buyer) return {
      id: `${s.careerId}:${s.seasonYear}:${fixture}:${player.id}`, buyerId: buyer.id, playerId: player.id,
      cash: price, ceiling: Math.min(buyer.budget, round100(price * 1.25)), acs, estimated, expires: book.round + 3,
    };
  }
  return null;
}

function returnLoan(s: CareerState, loan: NonNullable<TransferBook['loan']>): Partial<CareerState> {
  const mine = s.teams[s.userTeamId!]!, seller = s.teams[loan.partnerId]!;
  const target = mine.roster.find(p => playerKey(p) === loan.targetId.split(':p:').at(-1));
  const leaving = seller.roster.find(p => playerKey(p) === loan.outgoingId.split(':p:').at(-1));
  if (!target || !leaving) return {};
  function restore(team: Team, remove: Player, add: Player, id: string) {
    return { ...team, roster: team.roster.map(p => p.id === remove.id ? { ...add, teamId: team.id, id } : p) };
  }
  return changeRoster(s, restore(mine, target, leaving, loan.outgoingId),
    restore(seller, leaving, target, loan.targetId), s.freeAgents);
}

/** Called after archiving the old lineup's match and before its one autosave.
 * No match argument means a forced season transition (also closes very late loans). */
export function advanceTransfers(s: CareerState, match?: ScheduleMatch): Partial<CareerState> {
  const managed = !!match && (match.teamAId === s.userTeamId || match.teamBId === s.userTeamId);
  const ending = !match || s.phase === 'COMPLETED';
  if (!s.userTeamId || (!managed && !ending)) return {};
  const round = s.transferMarket.round + Number(managed);
  const book: TransferBook = {
    ...s.transferMarket, round, inbox: s.transferMarket.inbox.filter(b => b.expires > round),
    cooldowns: Object.fromEntries(Object.entries(s.transferMarket.cooldowns).filter(([, due]) => due > round)),
    declinedBuyers: Object.fromEntries(Object.entries(s.transferMarket.declinedBuyers).filter(([, due]) => due > round)),
  };
  const patch: Partial<CareerState> = { transferMarket: book };
  if (book.loan && (ending || book.loan.due <= round)) {
    Object.assign(patch, returnLoan(s, book.loan));
    book.loan = null;
    book.inbox = [];
  }
  if (ending) {
    book.talk = null;
    if (book.bonusReserve) {
      if (s.championTeamId === s.userTeamId) {
        const teams = { ...(patch.teams ?? s.teams) };
        for (const [id, amount] of Object.entries(book.bonusClaims)) {
          const club = teams[id];
          if (club) teams[id] = { ...club, budget: club.budget + amount };
        }
        patch.teams = teams;
        patch.clubFinance = finance(s.clubFinance, 0, `年度夺冠，已支付预留奖金 ${book.bonusReserve}`);
      } else patch.clubFinance = finance(s.clubFinance, book.bonusReserve, '未获年度冠军，预留奖金退回');
      book.bonusReserve = 0;
      book.bonusClaims = {};
    }
  } else if (!book.loan && !patch.teams && book.inbox.length < 3) {
    const bid = incoming(s, book, match.id);
    if (bid) book.inbox.unshift(bid);
  }
  return patch;
}
