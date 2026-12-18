import { proRegenId } from '../data/proRegenIds';
import { careerRegenIds } from './regenRegistry';
import type { Player, Team, ScheduleMatch, ClubFinanceState, FinanceEntry, FinancePart } from '../types';
import { localSimulationNationality, playerResidency, withPlayerResidency } from '../data/residency';
import { currentRequests, isListed, requestFor, restorePressure } from './departureRequests';
import { createSeededRng } from '../engine/SeededRng';
import { isAiTransferActivity } from '../types/transfer';
import type { ClubStyle, IncomingBid, MarketContract, Talk, Terms, TransferBook, TransferCommand, TransferResult, TransferNews } from '../types/transfer';
import { clubKey, moveDynastyPlayer } from './dynasty';
import { importCount, playerKey, registeredPlayers, residencyError } from './playerRegions';
import { carryEdits } from './playerEditor';
import { createClubhouseForRoster } from './moraleSystem';
import { newestReport, sameTeamInReport, seasonLeaderboard } from './matchReports';
import { crossTeamLock, transferWindow } from './transferWindow';
import { sponsorReputation } from './seasonSponsor';
import { CRISIS_SIGNING_MAX_SALARY, isFinanceCrisis } from './financeCrisis';
import { missingCoreRole } from './rosterRoleBalance';
import { contractYearsLeft, projectRenewal } from './contractRenewal';
import type { CareerState } from './useCareerStore';

type Pool = Pick<CareerState, 'teams' | 'freeAgents'> & Partial<Pick<CareerState, 'youthAcademy'|'clubFinance'|'seasonYear'|'phase'|'userTeamId'>>;
type Outcome = TransferResult & { patch?: Partial<CareerState> };
const fail = (message: string): Outcome => ({ ok: false, message });
const ok = (message: string, transferMarket: TransferBook, patch: Partial<CareerState> = {}): Outcome =>
  ({ ok: true, message, patch: { ...patch, transferMarket } });
const money = (value: number) => Number.isSafeInteger(value) && value >= 0 && value <= 10_000_000;
const signedMoney = (value:number) => Number.isSafeInteger(value) && Math.abs(value)<=10_000_000;
const count = (value: number) => Number.isSafeInteger(value) && value >= 0;
const round100 = (amount: number) => 100 * Math.round(amount / 100);
const validRole = (role: string) => ['core', 'starter', 'rotation'].includes(role);
const oneToThree = (n: number) => Number.isInteger(n) && n >= 1 && n <= 3;
const kinds = ['cash', 'swap', 'clause', 'loan', 'free'];
const bonusDiscount: Record<ClubStyle, number> = { 豪门: .25, 务实: .45, 重建: .6 };
export const loanWages = (salary: number) => round100(salary * .15);
const purchaseFrozen = '资金危机：暂停买入、互换、违约金和租借。转会窗内仍可纯现金卖人。';
export const crisisContractNotice = '资金危机期间仅可免签低薪自由人：一年合同，年薪不超过 '+
  CRISIS_SIGNING_MAX_SALARY.toLocaleString('zh-CN')+'，不预付薪资。';

export const marketRegion = (player: Player) => playerResidency(player) ?? undefined;

export function homegrownWage(p: Player) {
  const y = (p as Player & { youth?: { homegrownClub?: string } }).youth;
  if (!y || p.teamId === 'free-agent') return false;
  const source = y.homegrownClub ?? /^academy-(.+)-\d+$/.exec(playerKey(p))?.[1];
  return source === clubKey(p.teamId);
}
// A listing remains negotiable; the club protects its starting stars, not its entire bench.
export function marqueeRate(team: Team, p: Player) {
  if (!team.roster.some(q => q.id === p.id)) return 0;
  const wealthy = clubStyle(team) === '豪门';
  const leader = p.isIgl || team.designatedIglId === p.id || team.roster.every(q => q.rating <= p.rating);
  return p.rating >= 90 || (wealthy && p.rating >= 86 && (leader || p.rating >= 88))
    ? (wealthy ? .85 : .65) : 0;
}

export function defaultContract(p: Player, free: boolean, employer?: Team): MarketContract {
  const value = p.marketValue && money(p.marketValue) ? p.marketValue : p.rating * 1800;
  return {
    value, years: free ? 0 : p.rating >= 86 ? 3 : p.rating >= 79 ? 2 : 1,
    salary: round100(value * .12 * (homegrownWage(p) && !free ? .72 : 1)), promise: p.rating >= 88 ? 'core' : 'starter',
    // Only new contracts get the higher release clause. Honour every negotiated or saved clause.
    clause: free ? 0 : round100(value * (employer && marqueeRate(employer, p) ? 2.6 : 1.55)),
  };
}

export function contractOf(book: TransferBook, player: Player): MarketContract {
  const key = playerKey(player);
  return Object.prototype.hasOwnProperty.call(book.contracts, key) ? book.contracts[key]! : defaultContract(player, player.teamId === 'free-agent');
}

// Additional registered substitutes never enter the five match slots until promoted.
export function reserves(team: Team) {
  return (team as Team & { reserves?: Player[] }).reserves ?? [];
}
export function clubPlayers(team: Team) {
  return [...team.roster, ...reserves(team)];
}
export function news(book: TransferBook, year: number, kind: TransferNews['kind'],
  clubs: Team[], players: Player[], headline: string, operation?: TransferNews['operation']): TransferBook {
  const entry = { year, window: book.window ?? 0, kind, clubs: clubs.map(t => clubKey(t.id)),
    players: players.map(playerKey), headline, ...(operation ? { operation } : {}) };
  return { ...book, news: [entry, ...(book.news ?? [])].slice(0, 36) };
}

/** Optional v3/v4 sidecar. Never rewrite a player, a frozen fixture or an existing ledger to seed it. */
export function transferBook(pool: Pool, saved?: TransferBook, nextYear = false): TransferBook {
  const contracts: Record<string, MarketContract> = {};
  // v3.0 receipts included the whole salary but no expiry. Reconstruct only
  // from an explicit full-term receipt; never infer payment from a wage alone.
  function paidUntil(p:Player, prev:MarketContract|undefined) {
    if (!prev) return;
    if (Number.isSafeInteger(prev.prepaidThrough)) return prev.prepaidThrough;
    if (!pool.clubFinance || !pool.seasonYear || pool.userTeamId!==p.teamId) return;
    let end=pool.seasonYear+Number(pool.phase==='COMPLETED');
    for (let i=pool.clubFinance.ledger.length-1;i>=0;i--) {
      const row=pool.clubFinance.ledger[i]!;
      if (row.kind==='leagueShare' && row.id.endsWith(':year:league')) { end--; continue; }
      if (row.category!=='TRANSFER' || !Array.isArray(row.parts)) continue;
      const wage=row.parts.find(r=>r?.kind==='salary' && r.amount<0 && r.note?.endsWith(' · 签约时预付全期薪资'));
      if (!wage) continue;
      const names=wage.note.split(' · ')[0]!.split('、');
      const news=Array.isArray(saved?.news) && saved.news.find(n=>n?.kind==='sign' && n.headline?.endsWith(' · '+row.note));
      if (news && Array.isArray(news.players) ? !news.players.slice(0,names.length).includes(playerKey(p)) : !names.includes(p.handle)) continue;
      const years=-wage.amount/prev.salary;
      return names.length===1 && oneToThree(years) ? end+years-1 : Math.min(end+2,pool.seasonYear+prev.years-1);
    }
  }
  function add(p: Player, free: boolean, employer?: Team) {
    const key = playerKey(p), fallback = defaultContract(p, free, employer);
    const prev = saved?.contracts?.[key];
    const value = prev?.value && money(prev.value) ? prev.value : fallback.value;
    const years = prev && oneToThree(prev.years) ? prev.years : fallback.years;
    const prepaidThrough = paidUntil(p, prev);
    const expiry = !free && Number.isSafeInteger(prev?.expiresAfter) ? prev?.expiresAfter : undefined;
    const c:MarketContract = {
      value, salary: prev?.salary && money(prev.salary) ? prev.salary : fallback.salary,
      ...(prepaidThrough!==undefined ? {prepaidThrough} : {}),
      promise: prev && validRole(prev.promise) ? prev.promise : fallback.promise,
      ...(expiry!==undefined ? {expiresAfter:expiry} : {}),
      // Real departures settle before rollover. Reading a save never moves a player.
      years: free ? 0 : !nextYear ? years : expiry && pool.seasonYear
        ? Math.min(3,Math.max(1,expiry-pool.seasonYear+1)) : Math.max(1, years-1),
      clause: free ? 0 : prev?.clause && money(prev.clause) ? prev.clause : fallback.clause,
    };
    // Follow the active contract while the prepaid extension is waiting for its first eligible season.
    contracts[key]=projectRenewal({...c,...(!free && prev?.renewal ? {renewal:prev.renewal} : {})},p.teamId,pool.seasonYear);
  }
  const academy = pool.youthAcademy?.reserves.map(({player}) => player);
  for (const team of Object.values(pool.teams)) for (const p of registeredPlayers(team, academy)) add(p, false, team);
  for (const p of pool.youthAcademy?.players ?? []) {
    const employer = pool.teams[p.teamId];
    if (employer && !Object.prototype.hasOwnProperty.call(contracts,playerKey(p))) add(p,false,employer);
  }
  for (const p of pool.freeAgents) add(p, true);
  const fresh: TransferBook = {
    serial: 0, round: 0, contracts, cooldowns: {}, declinedBuyers: {},
    ...(isAiTransferActivity(saved?.aiActivity) ? { aiActivity: saved.aiActivity } : {}),
    ...(Array.isArray(saved?.freeAuctions) ? {freeAuctions:saved.freeAuctions.filter(a=>
      typeof a?.origin==='string' && contracts[a.playerKey]?.years===0 && Array.isArray(a.bids) &&
      a.bids.every(b=>typeof b?.club==='string' && money(b.salary)))} : {}),
    ...(saved?.rosterFormat === 'flexible-v1' ? { rosterFormat: saved.rosterFormat } : {}),
    ...(!nextYear && typeof saved?.closedWindow==='string' ? {closedWindow:saved.closedWindow} : {}),
    window: saved && count(saved.window ?? -1) ? saved.window : 0,
    news: Array.isArray(saved?.news) ? saved.news.filter(n =>
      n && count(n.year) && count(n.window) && typeof n.headline === 'string'
      && ['sale', 'sign', 'free', 'swap'].includes(n.kind)
      && [n.clubs,n.players].every(list => Array.isArray(list) && list.every(k => typeof k === 'string'))).slice(0,36) : [],
    talk: null, inbox: [], loan: null, bonusReserve: 0, bonusClaims: {},
  };
  const requests = currentRequests(pool,fresh,saved?.requests);
  if (requests) fresh.requests = requests;
  if (!saved || nextYear) return fresh;
  const pressure = restorePressure(pool,saved.pressure);
  if (pressure) fresh.pressure = pressure;
  if (count(saved.round)) fresh.round = saved.round;
  if (count(saved.serial)) fresh.serial = saved.serial;
  for (const [id, amount] of Object.entries(saved.bonusClaims ?? {})) {
    if (!Object.prototype.hasOwnProperty.call(pool.teams, id) || !money(amount) || !money(fresh.bonusReserve + amount)) continue;
    fresh.bonusReserve += amount;
    fresh.bonusClaims[id] = amount;
  }
  for (const [key, expiry] of Object.entries(saved.cooldowns ?? {})) {
    if (Object.prototype.hasOwnProperty.call(contracts, key) && count(expiry) && expiry > fresh.round) fresh.cooldowns[key] = expiry;
  }
  for (const [id, expiry] of Object.entries(saved.declinedBuyers ?? {})) {
    if (Object.prototype.hasOwnProperty.call(pool.teams, id) && count(expiry) && expiry > fresh.round) fresh.declinedBuyers[id] = expiry;
  }
  if (Array.isArray(saved.inbox)) fresh.inbox = saved.inbox.filter(b => b && typeof b.id === 'string'
    && typeof b.playerId === 'string' && typeof b.buyerId === 'string' && Object.prototype.hasOwnProperty.call(pool.teams, b.buyerId)
    && count(b.expires) && b.expires > fresh.round && money(b.cash) && money(b.ceiling) && b.cash <= b.ceiling
    && (b.acs === undefined || (Number.isFinite(b.acs) && b.acs >= 0))).slice(0, 3);
  const loan = saved.loan;
  if (loan && Object.prototype.hasOwnProperty.call(pool.teams, loan.partnerId) && count(loan.due) && loan.due > fresh.round &&
    typeof loan.targetId === 'string' && typeof loan.outgoingId === 'string') fresh.loan = loan;
  const t = saved.talk;
  if (!fresh.loan && t && (t.seat === undefined || t.seat === 'bench' || t.seat === 'vacancy'
      || (t.seat && typeof t.seat.starterId === 'string')) && typeof t.id === 'string' && ['club', 'personal'].includes(t.stage)
    && (t.outgoingId === undefined || typeof t.outgoingId === 'string')
    && [t.targetIds,t.outgoingIds].every(ids=>ids===undefined||(Array.isArray(ids)&&unique(ids)&&ids.every(id=>typeof id==='string')))
    && typeof t.targetId === 'string' && kinds.includes(t.kind)
    && (t.kind === 'free' ? t.sellerId === null : !!t.sellerId && Object.prototype.hasOwnProperty.call(pool.teams, t.sellerId))
    && oneToThree(t.patience) && (t.kind==='swap'?signedMoney(t.cash)&&signedMoney(t.asking):money(t.cash)&&money(t.asking)) && money(t.bonus)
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

// A shirt number in the actual post-deal five, not a promise made to a bench signing.
function grassrootsOpportunity(s: CareerState, target: Player, projected: Team | undefined) {
  const club = s.grassroots;
  if (!club || club.teamId !== s.userTeamId || projected?.id !== club.teamId ||
    !projected.roster.some(p => playerKey(p) === playerKey(target))) return;
  if (target.teamId === 'free-agent') return '自由身';
  const seller = s.teams[target.teamId];
  if (!seller) return;
  if (reserves(seller).some(p => p.id === target.id)) return '替补转首发';
  if (target.rating >= 88 || marqueeRate(seller,target)) return;
  const contract = contractOf(s.transferMarket,target);
  if (!contract.renewal && contractYearsLeft(contract,s.seasonYear) <= 1) return '合同将到期';
  if (target.rating >= 75 && target.rating <= 85) return '稳定出场机会';
}

export function salaryRequest(s: CareerState, target: Player, terms: Omit<Terms, 'salary'>, projected?:Team) {
  const current = contractOf(s.transferMarket, target);
  const home = s.teams[s.userTeamId!]!;
  const region = marketRegion(target) === home.region ? 0 : .12;
  const opportunity = terms.promise !== 'rotation' && grassrootsOpportunity(s,target,projected);
  // Cap only the losing-record surcharge. Keep the real contract, buyout and competing bids.
  const record = Math.min((.5 - winRate(s, home)) * .45, opportunity ? (s.grassroots?.tier==='vct' ? 0 : .04) : Infinity);
  const role = { core: -.10, starter: 0, rotation: .26 }[terms.promise];
  const lockIn = Math.max(0, terms.clause / current.value - 1.5) * .16;
  const bids = s.transferMarket.freeAuctions?.find(a=>a.playerKey===playerKey(target))?.bids ?? [];
  const minimum = Math.max(round100(current.salary * (1 + region + record + role + lockIn + (2 - terms.years) * .04)),
    ...bids.map(b=>b.salary));
  return { minimum, region, record, role };
}

function crisisFreeTerms(s:CareerState, target:Player): Terms {
  const clause=contractOf(s.transferMarket,target).value;
  const starter={years:1,clause,promise:'starter' as const};
  const salary=Math.max(1,salaryRequest(s,target,starter).minimum);
  if (salary<=CRISIS_SIGNING_MAX_SALARY) return {...starter,salary};
  const core={...starter,promise:'core' as const};
  return {...core,salary:Math.max(1,salaryRequest(s,target,core).minimum)};
}

export function transferCrisisError(s:CareerState, kind:Talk['kind'], player?:Player) {
  if (!isFinanceCrisis(s.clubFinance.balance)) return '';
  if (kind!=='free') return purchaseFrozen;
  if (player && (player.teamId!=='free-agent' || crisisFreeTerms(s,player).salary>CRISIS_SIGNING_MAX_SALARY))
    return '该选手不符合低薪免签条件。'+crisisContractNotice;
  return '';
}

/** In a debt-bound save, make a real, modest, domestic FA choice available
 * without changing the classic pool or forcing any signing. */

export function ensureCrisisFreeAgents(s:CareerState): Partial<CareerState> {
  const team=s.userTeamId ? s.teams[s.userTeamId] : undefined;
  if (!s.activeSlotId || !team || !isFinanceCrisis(s.clubFinance.balance)) return {};
  const academy=s.youthAcademy.reserves.map(slot=>slot.player);
  const keys=new Set([...Object.keys(s.transferMarket.contracts),
    ...Object.values(s.teams).flatMap(t=>registeredPlayers(t,academy)).map(playerKey),...s.freeAgents.map(playerKey)]);
  const affordable=s.freeAgents.filter(p=>!p.emergencyCallUp && marketRegion(p)===team.region && !transferCrisisError(s,'free',p));
  const additions:Player[]=[];
  let names:Set<string>|undefined;
  const agents={Duelist:'jett', Initiator:'sova', Controller:'omen', Sentinel:'killjoy', Flex:'sage'} as const;
  const contracts={...s.transferMarket.contracts};
  for (let i=1;i<=2 && affordable.length+additions.length<2;i++) {
    const id=`crisis-fa-${s.seasonYear}-${clubKey(team.id)}-${i}`;
    if (keys.has(id)) continue;
    const rng=createSeededRng(id);
    const rating=65+Math.floor(rng()*5), age=25+Math.floor(rng()*5);
    const role=missingCoreRole([...team.roster,...affordable,...additions])??(i===1?'Controller':'Initiator');
    const player=withPlayerResidency<Player>({id,teamId:'free-agent',handle:proRegenId(team.region,id,names??=careerRegenIds(s)).handle,
      name:'本区应急自由人（模拟）',nationality:localSimulationNationality[team.region],originRegion:team.region,role,
      agentPool:[agents[role]],traits:[],rating,aim:rating,gameSense:rating,clutch:rating,utility:rating,composure:rating,
      marketValue:35_000,development:{birthYear:s.seasonYear-age,potential:rating+2,simulatedAge:true}});
    additions.push(player);
    contracts[id]=defaultContract(player,true);
  }
  return additions.length ? {freeAgents:[...s.freeAgents,...additions],transferMarket:{...s.transferMarket,contracts}} : {};
}

/** The agent judges the real post-deal five, not the label on a contract.
 * Transfers that carry the existing wage (loans and incoming counters) cannot
 * use an invented salary or promise to buy extra points. */
export function starInterest(s: CareerState, target: Player, projected: Team, terms?: Terms) {
  const seller = s.teams[target.teamId];
  const opportunity = terms && terms.promise !== 'rotation' && grassrootsOpportunity(s,target,projected);
  if (!opportunity && target.rating < 88 && !(seller && marqueeRate(seller,target))) return;
  const key = playerKey(target);
  const starting = projected.roster.some(p => playerKey(p) === key);
  // Count the other players in the post-deal five; a double-role lineup is normal.
  const sameRole = projected.roster.filter(p => playerKey(p) !== key && p.role === target.role);
  const rival = (sameRole.length >= 2 || !starting) && sameRole.sort((a,b) => b.rating-a.rating)[0];
  const playsHere = (id?: string | null) => !!id && clubKey(id) === clubKey(projected.id);
  const recent = Object.values(s.matchReports)
    .filter(r => r.year >= s.seasonYear-1 && r.year <= s.seasonYear && r.score[0] !== r.score[1]
      && (playsHere(r.teamA.id) || playsHere(r.teamB.id)))
    .sort((a,b) => b.year-a.year || newestReport(a,b)).slice(0,8);
  const wins = recent.filter(r => playsHere(r.score[0] > r.score[1] ? r.teamA.id : r.teamB.id)).length;
  const contender = [s.championTeamId,s.mastersLondon?.championTeamId,s.mastersSantiago?.championTeamId].some(playsHere)
    || s.championshipHistory.some(row => row.seasonYear >= s.seasonYear-1 &&
      [row.championTeamId,row.runnerUpTeamId,row.mastersLondonChampionId,row.mastersSantiagoChampionId].some(playsHere));
  // A fresh save is neutral. Smooth short streaks; cash only buys ten points.
  const form = Math.round((wins - recent.length/2) * 75 / (recent.length + 2));
  const minimum = terms ? salaryRequest(s,target,terms,projected).minimum : 0;
  const wage = terms && minimum > 0 ? Math.min(10,Math.round(25*(terms.salary/minimum - 1))) : 0;
  const promise = terms?.promise === 'core' ? 6 : terms?.promise === 'rotation' ? -10 : 0;
  // An unsigned player is more open to returning to the league as a substitute.
  const benchPenalty = starting ? 0 : seller ? 16 : 8;
  const reputation = sponsorReputation(s);
  const grassroots = s.grassroots?.teamId===projected.id ? s.grassroots : undefined;
  const protectedCore = grassroots && seller && target.rating>=88 && seller.roster.some(p=>p.id===target.id)
    && (marqueeRate(seller,target) || contractOf(s.transferMarket,target).promise==='core');
  const tierRefusal = protectedCore && (grassroots.tier==='challengers'
    ? '母队核心暂不考虑次级联赛'
    : !contender && (form<0 || (form===0 && grassroots.seat?.enteredYear===s.seasonYear)) && '核心选手希望先看到一线联赛竞争力');
  const opportunityBonus = opportunity ? (grassroots?.tier==='vct' ? 10 : 5) : 0;
  const motivated = starting && !!seller && isListed(s,seller,target);
  const standing = opportunity ? Math.max(-8, form + reputation) : form + reputation;
  const score = Math.max(0,Math.min(tierRefusal ? 54 : 100,62 + wage + promise + standing + opportunityBonus + (motivated ? 6 : 0) + (contender ? 9 : 0)
    - (rival ? 31 : 0) - benchPenalty));
  const reasons = [
    tierRefusal,
    motivated && '母队已挂牌，愿意争取新东家的首发位置',
    opportunity && opportunity+' · '+(grassroots?.tier==='vct'?'VCT 首发席位':'次级联赛首发承诺')+'，降低战绩要求',
    rival && '队内同位置竞争激烈（'+rival.handle+' · '+rival.rating+'）',
    !starting && '签入后只能坐替补席',
    recent.length && (form < 0 ? '近期战绩吸引力不足' : '近期战绩')+'（近 '+recent.length+' 场 '+wins+' 胜）',
    contender && '看好俱乐部争冠前景',
    reputation !== 0 && '俱乐部赞助声望 '+(reputation>0?'+':'')+reputation,
    terms?.promise === 'rotation' && '不满意轮换定位',
  ].filter(Boolean).join(' · ');
  const refusal = terms && terms.salary < minimum ? '年薪低于预期' :
    score < 55 ? reasons || '暂不考虑加盟' : '';
  return {score, reasons, refusal};
}

export function clubDemand(s: CareerState, seller: Team, target: Player, swap?: Player) {
  const contract = contractOf(s.transferMarket, target);
  if (isListed(s,seller,target))
    return { premium: 0, factors: requestFor(s.transferMarket,target)?.listed ? '已挂牌 · 免核心溢价' : '重建挂牌 · 免核心溢价' };
  const solo = seller.roster.filter(p => p.role === target.role).length === 1;
  const core = seller.designatedIglId === target.id || contract.promise === 'core'
    || target.rating >= Math.max(...seller.roster.map(p => p.rating));
  const rate = winRate(s, seller);
  const fit = swap && (swap.role === target.role || !seller.roster.some(p => p.role === swap.role));
  const marquee = marqueeRate(seller,target);
  const premium = round100(contract.value * Math.max(0, marquee + .12 * rate
    + (solo ? .105 : .02) + (core ? .14 : 0) - (fit ? .09 : 0)));
  const factors = [marquee && '母队非卖品溢价', contract.years + ' 年合同', core && '建队核心', solo && '位置稀缺',
    rate > .5 && '近期强势', fit && '互换补强'].filter(Boolean).join(' · ');
  return { premium, factors };
}

export function replace(team: Team, outgoing: Player, incoming: Player): Team {
  const player = moveDynastyPlayer(incoming, team.id);
  return { ...team, roster: team.roster.map(p => p.id === outgoing.id ? player : p) };
}

export function restriction(team: Team) {
  if (team.roster.length !== 5 || new Set(team.roster.map(playerKey)).size !== 5) return '首发名单异常，请重新选择。';
}

// A bundle changes registration, not the sim. Vacancies go to incoming
// players in offer order; surplus signs for the bench, never as a sixth starter.
export function moveRoster(team: Team, departing: Player[], arriving: Player[]): Team {
  const ids = new Set(departing.map(p=>p.id));
  const arrivals = arriving.map(p => moveDynastyPlayer(p, team.id));
  const roster = team.roster.flatMap(p=>!ids.has(p.id) ? [p] : arrivals.length ? [arrivals.shift()!] : []);
  while (roster.length < 5 && arrivals.length) roster.push(arrivals.shift()!);
  const bench = [...reserves(team).filter(p=>!ids.has(p.id)), ...arrivals];
  return { ...team, roster, ...(team.reserves || bench.length ? {reserves:bench} : {}) };
}
export const MAX_BENCH = 2;
export const MAX_REGISTERED = 5 + MAX_BENCH;

// Some older saves store displaced starters in the academy. Count a registration
// once by its permanent identity, preferring the current club record.
export function teamSales(s: CareerState, home: Team) {
  return registeredPlayers(home, s.youthAcademy.reserves.map(slot => slot.player));
}

export function registrationSummary(s: CareerState, team: Team) {
  const academy = s.youthAcademy.reserves.map(slot => slot.player);
  const all = registeredPlayers(team, academy), bench = all.slice(team.roster.length);
  const payroll = (players: Player[]) => players.reduce((sum,p) => sum + contractOf(s.transferMarket,p).salary,0);
  return {
    bench, registered: all.length, imports: importCount(team, academy),
    salary: payroll(all), benchSalary: payroll(bench),
  };
}

export function registrationError(s:CareerState, team:Team, departing:Player[] = [], academy = s.youthAcademy) {
  const ids = new Set(departing.map(playerKey));
  const beforeBench = s.youthAcademy.reserves.map(slot => slot.player);
  const afterBench = academy.reserves.map(slot => slot.player).filter(p => !ids.has(playerKey(p)));
  const used = clubPlayers(team).map(playerKey);
  if (team.roster.length > 5 || new Set(used).size !== used.length) return '球员重复或首发槽位异常，请重新选择。';
  const previous = s.teams[team.id];
  const residency = residencyError(previous, team, beforeBench, afterBench);
  if (residency) return residency;
  const counts = registeredPlayers(team, afterBench);
  const before = previous ? registeredPlayers(previous, beforeBench) : [];
  const bench = counts.length - team.roster.length;
  // Preserve readable legacy lists that exceed today's limits, but allow only fixes.
  if ((counts.length > MAX_REGISTERED && counts.length >= before.length)
        || (bench > MAX_BENCH && bench >= before.length - (previous?.roster.length ?? 0)))
    return team.shortName + ' 最多注册 7 人（5 名首发、2 名替补）。请先转出选手或补入首发空位。';

}

type Proposal = Pick<Talk, 'targetId'|'targetIds'|'outgoingIds'|'sellerId'|'outgoingId'|'kind'|'seat'>;
const bundleLimit = 3;
const unique = (ids: string[]) => ids.length <= bundleLimit && new Set(ids).size === ids.length;
export function planDeal(s: CareerState, t: Proposal) {
  const home = s.userTeamId && s.teams[s.userTeamId];
  const seller = t.sellerId && Object.prototype.hasOwnProperty.call(s.teams,t.sellerId) ? s.teams[t.sellerId] : undefined;
  if (!home || !kinds.includes(t.kind) || (t.kind === 'free' ? t.sellerId !== null : !seller || home.id === seller.id)) return;
  const exchange = t.kind === 'swap' || t.kind === 'loan';
  const targetIds = t.targetIds ?? [t.targetId];
  const outgoingIds = exchange ? t.outgoingIds ?? (t.outgoingId ? [t.outgoingId] : []) : [];
  if (targetIds[0] !== t.targetId || !unique(targetIds) || !unique(outgoingIds) || (exchange && !outgoingIds.length)
    || (t.kind !== 'swap' && targetIds.length !== 1) || (t.kind === 'loan' && outgoingIds.length !== 1)) return;
  const source = seller ? clubPlayers(seller) : s.freeAgents;
  const targets = targetIds.map(id=>source.find(p=>p.id===id)).filter((p):p is Player=>!!p);
  const outgoing = outgoingIds.map(id=>teamSales(s,home).find(p=>p.id===id)).filter((p):p is Player=>!!p);
  if (targets.length !== targetIds.length || outgoing.length !== outgoingIds.length
    || [...targets,...outgoing].some(p=>p.emergencyCallUp) || targets.some(p=>outgoing.some(q=>playerKey(q)===playerKey(p)))) return;
  if (t.kind==='loan' && (!seller?.roster.some(p=>p.id===t.targetId) || !home.roster.some(p=>p.id===outgoingIds[0])
    || home.roster.length!==5 || seller.roster.length!==5)) return;
  let mine = moveRoster(home,outgoing,targets);
  const seat = t.seat;
  if (seat !== undefined) {
    if (exchange) return;
    const p = targets[0]!;
    if (seat === 'bench') {
      const signed = moveDynastyPlayer(p,home.id);
      mine = { ...home, reserves: [...reserves(home),signed] };
    } else if (seat === 'vacancy') {
      if (home.roster.length >= 5) return;
    } else {
      const leaving = home.roster.find(q => q.id === seat?.starterId);
      if (!leaving || home.roster.length !== 5) return;
      mine = { ...replace(home,leaving,p), reserves: [...reserves(home),leaving] };
    }
  }
  const theirs = seller ? moveRoster(seller,targets,outgoing) : undefined;
  const pendingLoan=t.kind==='loan' && [...targets,...outgoing].some(p=>contractOf(s.transferMarket,p).renewal);
  const error = pendingLoan ? '已预付下季续约薪资的球员暂不参与短租。'
    : registrationError(s,mine,outgoing) ?? (theirs && registrationError(s,theirs,targets));
  return { home, seller, targets, outgoing, mine, theirs, error };
}

function bundleQuote(s: CareerState, t: Proposal, plan: NonNullable<ReturnType<typeof planDeal>>) {
  const book = s.transferMarket, seller = plan.seller;
  const personality = seller ? clubStyle(seller) : '务实';
  const details = seller && (t.kind==='swap' || t.kind==='cash') ? plan.targets.map(p=>{
    const demand = clubDemand(s,seller,p,plan.outgoing.find(q=>q.role===p.role) ?? plan.outgoing[0]);
    if (requestFor(book,p)?.listed) return {...demand,rate:.90};
    const chance = grassrootsOpportunity(s,p,plan.mine);
    // A seller can cash in before expiry or free a bench slot. Do not discount
    // elite starters, loans or contractual release clauses.
    if (chance==='替补转首发' || chance==='合同将到期')
      return {premium:0, factors:chance+' · 母队让价', rate:chance==='替补转首发' ? .90 : .95};
    return {...demand,rate:undefined};
  }) : [];
  const premium = details.reduce((n,p)=>n+p.premium,0);
  if (!seller || t.kind==='free') return {personality, asking:0,premium};
  const target=plan.targets[0]!, contract=contractOf(book,target);
  if (t.kind==='clause') return {personality,asking:contract.clause,premium};
  const scale = { 豪门:1.21, 务实:1.04, 重建:.92 }[personality];
  const price = (p:Player, rate?:number) => {
    const terms = contractOf(book,p);
    const standard = scale + (terms.years-1)*.045;
    return Math.min(terms.clause, terms.value * Math.min(standard,rate??standard));
  };
  if (t.kind==='loan') {
    const rate=isListed(s,seller,target)?0:marqueeRate(seller,target);
    return {personality,asking:round100(price(target)*.14*(1+rate)),premium,factors:rate?'母队非卖品溢价':''};
  }
  const sellerValue=plan.targets.reduce((n,p,i)=>n+Math.min(contractOf(book,p).clause,price(p,details[i]!.rate)+details[i]!.premium),0);
  const buyerValue=plan.outgoing.reduce((n,p)=>n+contractOf(book,p).value*(personality==='重建'?.93:.74),0);
  const wages=plan.outgoing.reduce((n,p)=>n+contractOf(book,p).salary,0);
  const minCash=t.kind==='swap' ? -Math.max(0,seller.budget-wages-Math.max(10000,Math.floor(seller.budget*.08))) : 0;
  const asking=Math.max(minCash,round100(sellerValue-buyerValue));
  return {personality,asking,premium,factors:[...new Set(details.map(p=>p.factors))].join(' / ')};
}

function finance(funds: ClubFinanceState, amount: number, note: string,
  detail: Pick<FinanceEntry,'kind'|'parts'> = {}): ClubFinanceState {
  return {
    ...funds, balance: funds.balance + amount, ledger: [...funds.ledger, {
      id: 'market-' + funds.ledger.length, category: 'TRANSFER', note, amount, date: new Date().toISOString(), ...detail,
    }],
  };
}

function changeRoster(s: CareerState, mine: Team, theirs: Team | undefined, freeAgents: Player[], outgoing:Player[] = []) {
  const teams = { ...s.teams, [mine.id]: mine };
  if (theirs) teams[theirs.id] = theirs;
  const removed = new Set(outgoing.map(playerKey));
  const slots = s.youthAcademy.reserves.filter(x=>removed.has(playerKey(x.player)));
  const patches = { ...s.playerPatches };
  for (const slot of slots) {
    const current = outgoing.find(p => playerKey(p) === playerKey(slot.player));
    if (slot.edit && current && !patches[current.id]) patches[current.id] = slot.edit;
  }
  return {
    ...carryEdits({ teams, freeAgents }, patches),
    ...(slots.length ? {youthAcademy:{...s.youthAcademy,reserves:s.youthAcademy.reserves.filter(x=>!removed.has(playerKey(x.player)))}} : {}),
    // A bench signing or sale does not erase the active five's chemistry.
    ...(mine.roster.length === s.teams[mine.id]?.roster.length &&
      mine.roster.every((p,i) => p.id === s.teams[mine.id]!.roster[i]?.id) ? {} :
      {clubhouse: createClubhouseForRoster(mine.id, mine.roster)}), preparation: undefined,
  };
}

export function dealTerms(s: CareerState, target:Player, seat?: Talk['seat']): Terms {
  if (target.teamId==='free-agent' && isFinanceCrisis(s.clubFinance.balance) && seat!=='bench') return crisisFreeTerms(s,target);
  const c = contractOf(s.transferMarket,target);
  const terms = { years: target.teamId==='free-agent' && isFinanceCrisis(s.clubFinance.balance)?1:2, clause: Math.max(c.clause,round100(c.value*1.55)), promise: seat==='bench'?'rotation' as const:'starter' as const };
  return {...terms,salary:Math.max(round100(c.salary*1.25),salaryRequest(s,target,terms).minimum)};
}

/** Cash and free-agent preview; shares the actual transaction's rules and initial quote. */
export function scoutSigning(s:CareerState, player:Player, seller:Team|null, seat:import('../types/transfer').SigningSeat) {
  const kind: 'cash'|'free'=seller?'cash':'free';
  const start=negotiate(s,{type:'start',targetId:player.id,sellerId:seller?.id??null,kind,seat});
  const talk=start.patch?.transferMarket?.talk;
  const plan=talk&&planDeal(s,talk);
  if(!start.ok||!talk||!plan||plan.error)return;
  const deferred=!seller&&isFinanceCrisis(s.clubFinance.balance);
  if(seller&&seller.budget+talk.asking<0)return;
  const clause=contractOf(s.transferMarket,player).value;
  const promises: Terms['promise'][] = seat==='bench'?['rotation']:['starter','core'];
  for (const promise of promises) {
    const base={years:1,promise,clause};
    const minimum=Math.max(1,salaryRequest(s,player,base,plan.mine).minimum);
    for (const salary of [minimum,round100(minimum*1.4)]) {
      const terms={...base,salary}, initial=talk.asking+(deferred?0:salary);
      if ((!deferred&&initial>s.clubFinance.balance)||(deferred&&salary>CRISIS_SIGNING_MAX_SALARY)||
        !money(initial)||!money(salary)||!money(clause)||!salary||
        !money(s.transferMarket.bonusReserve)||starInterest(s,player,plan.mine,terms)?.refusal)continue;
      return {interest:starInterest(s,player,plan.mine,terms)?.score,player,sellerId:seller?.id??null,sellerName:seller?.shortName??'自由市场',fee:talk.asking,initial,seat,terms,deferred};
    }
  }
}

function sign(s: CareerState, t: Talk, cmd: Extract<TransferCommand, { type:'personal' }>): Outcome {
  const book=s.transferMarket, offer=planDeal(s,t);
  if (!offer) return fail('名单已变动，请结束谈判重新选择。');
  if (offer.error) return fail(offer.error);
  const {targets,outgoing,mine,theirs,seller}=offer;
  const freeze=transferCrisisError(s,t.kind,targets[0]);
  if (freeze) return fail(freeze);
  const deferred=t.kind==='free' && isFinanceCrisis(s.clubFinance.balance);
  if (deferred && (t.cash!==0 || t.bonus!==0)) return fail(crisisContractNotice);
  const loan=t.kind==='loan', direct=t.kind==='free'||t.kind==='clause';
  if ((direct && (t.cash!==t.asking || t.bonus)) || (loan && t.bonus) ||
    t.cash+t.bonus*bonusDiscount[t.personality]<t.asking) return fail('报价已失效，请重新谈判。');
  if (t.bonus && (s.phase==='COMPLETED'||transferWindow(s).offseason)) return fail('休赛期已结算，不能再约定本季夺冠奖金。');
  if (loan && transferWindow(s).offseason) return fail('休赛期不支持租借。');
  const contracts={...book.contracts};
  let payroll=loan ? loanWages(contractOf(book,targets[0]!).salary) : 0;
  if (loan) {
    const interest=starInterest(s,targets[0]!,mine);
    if (interest?.refusal) return decline(s,t,targets[0]!.handle+' 拒绝短租：'+interest.refusal+'。');
  }
  if (!loan) for (const [i,p] of targets.entries()) {
    const terms=i===0 ? cmd : cmd.extraTerms?.[p.id] ?? dealTerms(s,p);
    const previous=contractOf(book,p);
    if(t.seat==='bench' && terms.promise!=='rotation') return fail('签至替补席时，定位承诺只能选轮换/替补。');
    if (!money(terms.salary)||!terms.salary||!oneToThree(terms.years)||!validRole(terms.promise)||
      !money(terms.clause)||terms.clause<previous.value)
      return fail(p.handle+'：年薪须为正整数，合约 1–3 年，解约金不低于身价。');
    if (deferred && (terms.years!==1 || terms.salary>CRISIS_SIGNING_MAX_SALARY)) return fail(crisisContractNotice);
    const minimum=salaryRequest(s,p,terms,mine).minimum;
    if (terms.salary<minimum) return decline(s,t,p.handle+' 希望年薪至少 '+minimum+'，可调整定位、年限或解约金。');
    const interest=starInterest(s,p,mine,terms);
    if (interest?.refusal) return decline(s,t,p.handle+' 拒绝加盟：'+interest.refusal+'。');
    if (!deferred) payroll+=terms.salary*terms.years;
    contracts[playerKey(p)]={value:previous.value,salary:terms.salary,years:terms.years,promise:terms.promise,clause:terms.clause,
      expiresAfter:s.seasonYear+Number(s.phase==='COMPLETED')+terms.years-1,
      prepaidThrough:deferred ? 0 : s.seasonYear+Number(s.phase==='COMPLETED')+terms.years-1};
  }
  const expense=payroll+t.cash+t.bonus;
  if (!deferred && expense>s.clubFinance.balance) return fail('余额不足：含全部球员薪资及已预留奖励。');
  if (theirs && seller) {
    const wage=loan ? 0 : outgoing.reduce((n,p)=>n+contractOf(book,p).salary,0);
    if (seller.budget+t.cash<wage) return fail('对方预算不足以支付差价及承接合同。');
    theirs.budget=seller.budget+t.cash-wage;
    if (!loan) for (const p of outgoing)
      contracts[playerKey(p)] = { ...contractOf(book,p), prepaidThrough:s.seasonYear+Number(s.phase==='COMPLETED') };
  }
  if (!money(book.bonusReserve+t.bonus)) return fail('预留奖金超出总额度。');
  const bonusClaims={...book.bonusClaims};
  if (t.bonus&&theirs) bonusClaims[theirs.id]=(bonusClaims[theirs.id]??0)+t.bonus;
  const keys=new Set(outgoing.map(p=>p.id));
  const next:TransferBook={...book,rosterFormat:'flexible-v1',talk:null,contracts,bonusClaims,
    freeAuctions:book.freeAuctions?.filter(a=>!targets.some(p=>playerKey(p)===a.playerKey)),
    bonusReserve:book.bonusReserve+t.bonus,inbox:book.inbox.filter(b=>!keys.has(b.playerId)&&b.buyerId!==theirs?.id),
    loan:loan?{partnerId:theirs!.id,targetId:targets[0]!.id,outgoingId:outgoing[0]!.id,due:book.round+3}:null};
  const note=(loan?'双向租借 3 场':outgoing.length?'组合互换':'签约')+' '+targets.map(p=>p.handle).join('、')
    +(outgoing.length?' · 送出 '+outgoing.map(p=>p.handle).join('、'):'；原队员全部保留')
    +(!outgoing.length ? (mine.roster.some(p=>playerKey(p)===playerKey(targets[0]!))?'，加入首发':'，加入替补席') : '')
    +(deferred?'；签约不扣款，一年期年薪 '+cmd.salary+' 纳入常规薪资结算'
      :'；现金 '+(t.cash>=0?'付 '+t.cash:'收 '+(-t.cash))+'，新合同薪资 '+payroll+(t.bonus?'，预留冠军奖 '+t.bonus:''));
  const names=targets.map(p=>p.handle).join('、');
  const parts:FinancePart[]=[];
  if (t.cash) parts.push({kind:t.cash<0?'sale':'purchase',amount:-t.cash,note:names+(outgoing.length?' · 互换现金差额':' · 签约转会费')});
  if (payroll) parts.push({kind:'salary',amount:-payroll,note:names+(loan?' · 3 场短租薪资':' · 签约时预付全期薪资')});
  if (t.bonus) parts.push({kind:'escrow',amount:-t.bonus,note:names+' · 合约夺冠条款已预留'});
  const targetsIds=new Set(targets.map(p=>p.id));
  return ok(note,news(next,s.seasonYear,'sign',theirs?[mine,theirs]:[mine],[...targets,...outgoing],mine.shortName+' · '+note),{
    ...changeRoster(s,mine,theirs,s.freeAgents.filter(p=>!targetsIds.has(p.id)),outgoing),
    ...(deferred?{}:{clubFinance:finance(s.clubFinance,-expense,note,{parts})}),
  });
}

export function salePlan(s: CareerState, playerId: string, buyerId: string, swap?:Player) {
  const home=s.userTeamId&&s.teams[s.userTeamId], buyer=Object.prototype.hasOwnProperty.call(s.teams,buyerId)?s.teams[buyerId]:undefined;
  if (!home||!buyer||home.id===buyer.id) return;
  const player=teamSales(s,home).find(p=>p.id===playerId);
  if (!player||player.emergencyCallUp||!marketRegion(player)) return;
  const mine=moveRoster(home,[player],swap?[swap]:[]), theirs=moveRoster(buyer,swap?[swap]:[],[player]);
  const error=registrationError(s,mine,[player])??registrationError(s,theirs,swap?[swap]:[]);
  if (error) return;
  const contract=contractOf(s.transferMarket,player),salary=contract.salary;
  const room=buyer.budget-salary-Math.max(10000,Math.ceil(buyer.budget*.08));
  const short=!buyer.roster.some(p=>p.role===player.role);
  const same=buyer.roster.filter(p=>p.role===player.role);
  const improvement=player.rating-Math.min(...(same.length?same:buyer.roster).map(p=>p.rating),player.rating);
  const value=contract.value*Math.min(1.35,.76+.15*(.5-winRate(s,buyer))+.04*Math.max(0,contract.years-1)+
    (short?.19:0)+.016*improvement+(buyer.roster.length<5?.18:0));
  const ceiling=Math.min(room,round100(value));
  if (ceiling<=0) return;
  return { player,home,buyer,mine,theirs,ceiling,salary,short };
}

function settleSale(s: CareerState, deal:NonNullable<ReturnType<typeof salePlan>>, cash:number, incoming?:Player) {
  const {player,home,buyer}=deal, book=s.transferMarket;
  const mine=incoming?moveRoster(home,[player],[incoming]):deal.mine;
  const theirs=incoming?moveRoster(buyer,[incoming],[player]):deal.theirs;
  const error=registrationError(s,mine,[player])??registrationError(s,theirs,incoming?[incoming]:[]);
  if(error) return fail(error);
  theirs.budget=buyer.budget-cash-deal.salary;
  if(theirs.budget<0) return fail('对方预算不足。');
  const note=home.shortName+' → '+buyer.shortName+' · '+player.handle+' 转会费 '+cash+
    (incoming?' · 换入 '+incoming.handle:'；不自动买人或扣费');
  const paid={...contractOf(book,player),prepaidThrough:s.seasonYear+Number(s.phase==='COMPLETED')};
  const next={...book,contracts:{...book.contracts,[playerKey(player)]:paid},rosterFormat:'flexible-v1' as const,serial:book.serial+1,
    inbox:book.inbox.filter(b=>b.buyerId!==buyer.id&&b.playerId!==player.id)};
  return ok(note,news(next,s.seasonYear,'sale',[home,buyer],incoming?[player,incoming]:[player],note),{
    ...changeRoster(s,mine,theirs,s.freeAgents,[player]),clubFinance:finance(s.clubFinance,cash,note,{kind:'sale'}),
  });
}

function sell(s: CareerState, cmd:Extract<TransferCommand,{type:'sell'}>): Outcome {
  const deal=salePlan(s,cmd.playerId,cmd.buyerId);
  if (!deal||cmd.serial!==s.transferMarket.serial) return fail('报价或阵容已变化，请重新核对。');
  if (!money(cmd.cash)||!cmd.cash||cmd.cash>deal.ceiling)
    return fail('对方拒绝了报价，最高接受 '+deal.ceiling+'。');
  return settleSale(s,deal,cmd.cash);
}

function decline(s: CareerState, t: Talk, message: string, walk = false): Outcome {
  const book = s.transferMarket;
  const patience = walk ? 0 : t.patience - 1;
  const key = t.targetId.split(':p:').at(-1)!;
  const result = patience > 0 ? message : message+'拍桌离席，谈判破裂。冷却期为 2 场我队比赛，之后可重谈。';
  return {
    ok: false, message: result, patch: { transferMarket: {
      ...book, talk: patience > 0 ? { ...t, patience, message: result } : null,
      cooldowns: patience > 0 ? book.cooldowns : { ...book.cooldowns, [key]: book.round + 2 },
    } },
  };
}

export function negotiate(s: CareerState, cmd: TransferCommand): Outcome {
  if (!s.userTeamId||!s.activeSlotId||!s.teams[s.userTeamId]) return fail('请先进入生涯。');
  if (s.activeLiveMatch||s.preparation) return fail('请先结束备战或比赛。');
  const book=s.transferMarket,t=book.talk;
  if (cmd.type==='list') {
    if (s.activeChallengersMatch || book.loan || t) return fail('请先结束本场次级比赛、短租或当前谈判。');
    const player = teamSales(s,s.teams[s.userTeamId]!).find(p=>p.id===cmd.playerId);
    const request = player && requestFor(book,player);
    if (!player || !request || typeof cmd.listed!=='boolean' || cmd.listed===request.listed)
      return fail('转会申请已变化，请重新核对。');
    const requests = {...book.requests,[playerKey(player)]:{...request,listed:cmd.listed}};
    const next = {...book,requests};
    return ok(player.handle+(cmd.listed?' 已挂牌，不会自动成交。':' 已撤牌，继续留队将影响士气。'),
      cmd.listed ? openWindowOffers({...s,transferMarket:next}) : next);
  }
  if (cmd.type==='reply'&&cmd.action==='reject') return answer(s,cmd);
  if (cmd.type==='cancel') {
    if(!t||t.id!==cmd.id) return fail('这轮谈判已结束。');
    if(t.patience<3) return decline(s,t,'',true);
    return ok('已退出谈判，不影响阵容与余额。',{...book,talk:null});
  }
  const kind=cmd.type==='start'?cmd.kind:t?.kind;
  if (kind && (cmd.type==='start'||cmd.type==='personal'||cmd.type==='club')) {
    const freeze=transferCrisisError(s,kind);
    if (freeze) return fail(freeze);
  }
  const lock=crossTeamLock(s);
  if (lock&&((cmd.type==='start'||cmd.type==='personal'||cmd.type==='club')?kind!=='free':true)) return fail(lock);
  if (book.loan) return fail('短租到期前锁定阵容。');
  if (cmd.type==='sell') return t?fail('请先结束当前谈判。'):sell(s,cmd);
  if (cmd.type==='start') {
    if(t) return fail('请先结束当前谈判。');
    // Never let stale bundle selections override a new single-player request.
    // Existing saved talks keep both fields for backwards compatibility.
    if((cmd.kind==='swap'||cmd.kind==='loan') && cmd.outgoingId && cmd.outgoingIds
      && (cmd.outgoingIds.length!==1||cmd.outgoingIds[0]!==cmd.outgoingId))
      return fail('送出名单与所选选手不一致，请重新核对。');
    const plan=planDeal(s,cmd);
    if(!plan) return fail('请选择有效的俱乐部与选手组合（每方最多 3 名）。');
    if(plan.error) return fail(plan.error);
    const freeze=transferCrisisError(s,cmd.kind,plan.targets[0]);
    if(freeze) return fail(freeze);
    if(cmd.kind==='loan'&&transferWindow(s).offseason) return fail('休赛期不支持租借。');
    const remaining=Math.max(...plan.targets.map(p=>(book.cooldowns[playerKey(p)]??0)-book.round));
    if(remaining>0) return fail('谈判冷却中，还需完成 '+remaining+' 场我队比赛。');
    const {personality,asking,premium,factors}=bundleQuote(s,cmd,plan);
    const direct=cmd.kind==='clause'||cmd.kind==='free';
    if(cmd.kind==='clause'&&asking>s.clubFinance.balance) return fail('预算不足以支付违约金。');
    const message=direct?(cmd.kind==='clause'?'触发违约金，选手仍须同意个人条款。':'自由身免转会费，直接谈个人条款。')
      : plan.seller!.shortName+' · '+personality+'，'+(asking<0?'对方愿付补差 '+(-asking):'对方期望 '+asking)+' 游戏币。'+(factors??'');
    return ok(message,{...book,serial:book.serial+1,talk:{
      kind:cmd.kind,targetId:cmd.targetId,sellerId:cmd.sellerId,...(cmd.seat ? {seat:cmd.seat} : {}),
      targetIds:plan.targets.map(p=>p.id),outgoingIds:plan.outgoing.map(p=>p.id),outgoingId:plan.outgoing[0]?.id,
      id:s.careerId+':'+s.seasonYear+':'+(book.serial+1),personality,asking,premium,
      stage:direct?'personal':'club',cash:direct?asking:0,bonus:0,patience:3,message,
    }});
  }
  if (cmd.type==='reply') return t?fail('请先结束当前谈判。'):answer(s,cmd);
  if(!t||t.id!==cmd.id) return fail('这轮谈判已结束。');
  if(cmd.type==='personal') return t.stage==='personal'?sign(s,t,cmd):fail('俱乐部尚未同意。');
  if(t.stage!=='club') return fail('当前不是俱乐部谈判阶段。');
  const {cash,bonus}=cmd;
  const funds=t.kind==='swap'?signedMoney(cash):money(cash);
  if(!funds||!money(bonus)||cash+bonus>s.clubFinance.balance)
    return fail('金额须为整数且在预算内，只有互换可以收取现金差价。');
  if(bonus&&(transferWindow(s).offseason||t.kind==='loan')) return fail('休赛期或短租不支持本季夺冠奖。');
  const weight=bonusDiscount[t.personality],effective=cash+bonus*weight;
  if(effective<t.asking) {
    const plan=planDeal(s,t);
    const protectedTargets=plan?.targets.filter(p=>plan.seller && !isListed(s,plan.seller,p) && marqueeRate(plan.seller,p)) ?? [];
    const prefix=protectedTargets.length?'母队非卖品溢价：'+protectedTargets.map(p=>p.handle).join('、')+' 不接受普通报价。':'';
    return decline(s,t,prefix+'奖金按 '+Math.round(weight*100)+'% 折算，还差 '+Math.ceil(t.asking-effective)+' 现金。',
      t.asking>0&&effective<t.asking*.5);
  }
  const message='俱乐部已放行。确认全部个人条款前，不扣款、不转移选手。';
  return ok(message,{...book,talk:{...t,stage:'personal',cash,bonus,message}});
}

export function bidReplacement(s: CareerState, bid: IncomingBid) {
  const buyer=s.teams[bid.buyerId];
  const incoming=bid.swapId&&buyer?clubPlayers(buyer).find(p=>p.id===bid.swapId):undefined;
  if(bid.swapId&&!incoming) return;
  const deal=salePlan(s,bid.playerId,bid.buyerId,incoming);
  if(!deal) return;
  const mine=incoming?moveRoster(deal.home,[deal.player],[incoming]):deal.mine;
  const theirs=incoming?moveRoster(deal.buyer,[incoming],[deal.player]):deal.theirs;
  if(registrationError(s,mine,[deal.player])||registrationError(s,theirs,incoming?[incoming]:[])) return;
  return {...deal,mine,theirs,incoming,reviewId:incoming?.id??deal.player.id};
}

function answer(s: CareerState, cmd:Extract<TransferCommand,{type:'reply'}>):Outcome {
  const book=s.transferMarket,bid=book.inbox.find(b=>b.id===cmd.id);
  if(!bid||bid.expires<=book.round) return fail('该报价已失效。');
  const rest=book.inbox.filter(b=>b.id!==bid.id);
  if(cmd.action==='reject') return ok('已谢绝报价。',{...book,inbox:rest,
    declinedBuyers:{...book.declinedBuyers,[bid.buyerId]:book.round+3}});
  const counter=cmd.action==='counter',choice=counter?{...bid,swapId:cmd.swapId}:bid;
  if (choice.swapId && isFinanceCrisis(s.clubFinance.balance)) return fail(purchaseFrozen);
  const deal=bidReplacement(s,choice);
  if(!deal) return fail('阵容已变或外援超限，请重新选择。');
  // Already accepted counter-offers, including pre-v3.3 saves, keep their agreed terms.
  // In a club-initiated star-for-star trade the selling club is also getting a marquee asset.
  const rate=counter&&deal.incoming&&!isListed(s,deal.buyer,deal.incoming)
    ? Math.max(0,marqueeRate(deal.buyer,deal.incoming)-marqueeRate(deal.home,deal.player)) : 0;
  const credit=deal.incoming?round100(contractOf(book,deal.incoming).value*(.8+rate)):0;
  const max=Math.min(bid.ceiling-credit,deal.buyer.budget-deal.salary);
  if(counter){
    if(deal.incoming) {
      if(rate && max<0) return fail('母队非卖品溢价：对方不愿用 '+deal.incoming.handle+' 互换。');
      const interest=starInterest(s,deal.incoming,deal.mine);
      if(interest?.refusal) return fail(deal.incoming.handle+' 拒绝互换：'+interest.refusal+'。');
    }
    const cash=cmd.cash??Math.max(0,bid.cash-credit);
    if(!money(cash)||(!choice.swapId&&!cash)) return fail('还价须为有效整数。');
    if(!choice.swapId&&!bid.swapId&&cash<=bid.cash) return fail('只收现金时请提高原报价，或直接接受。');
    if(cash>max) return fail(max<0?'对方不同意送出这名选手。':'对方最多愿付 '+max+'，原报价保留。');
    const serial=book.serial+1,revised={...choice,cash,id:s.careerId+':'+s.seasonYear+':counter:'+serial};
    return ok('对方同意还价，确认前仍可拒绝。',{...book,serial,inbox:[revised,...rest]});
  }
  if(cmd.action!=='accept'||!money(bid.cash)||(!bid.cash&&!bid.swapId)||bid.cash>max) return fail('报价已失效或对方余额不足。');
  if(cmd.confirmReplacementId!==deal.reviewId) return fail('请重新核对并确认交易。');
  return settleSale(s,deal,bid.cash,deal.incoming);
}

function incoming(s: CareerState, book: TransferBook, fixture: string): IncomingBid | null {
  const team = s.teams[s.userTeamId!]!;
  const ranking = seasonLeaderboard(Object.values(s.matchReports), s.seasonYear);
  const candidates = teamSales(s,team).filter(p => (team.roster.includes(p) || requestFor(book,p)?.listed) &&
    !book.inbox.some(b => b.playerId === p.id) &&
    (!book.talk || book.talk.outgoingId !== p.id)).map(player => {
    const row = ranking.find(r => r.id === playerKey(player));
    const acs = row?.acs;
    const form = acs === undefined ? 0 : Math.max(-.16, Math.min(.28, (acs - 190) / 420));
    return { player, acs, form, estimated: !!row?.sources.has('quick'), score: player.rating + form * 80 + (requestFor(book,player)?.listed ? 35 : 0) };
  }).sort((a, b) => b.score - a.score);
  const record = winRate(s, team);
  for (const { player, acs, form, estimated } of candidates) {
    const contract = contractOf(book, player);
    const price = round100(contract.value * (.94 + form + .15 * record + .03 * (contract.years - 1)));
    const buyers = Object.values(s.teams)
      .filter(t => t.id !== team.id && !book.declinedBuyers[t.id]
        && !book.inbox.some(b => b.buyerId === t.id))
      .map(t => {
        const deal=salePlan(s,player.id,t.id);
        const vacancy=Math.min(...t.roster.map(p=>p.rating+(p.role===player.role?0:5)),player.rating);
        return { t, score: deal ? player.rating - vacancy + Math.min(8, t.budget / 120000) + (deal.short?3:0) : -Infinity,
          ceiling:deal?Math.min(t.budget-deal.salary,round100(Math.max(price,deal.ceiling)*1.15)):0 };
      }).filter(item => Number.isFinite(item.score)&&item.ceiling>=5000).sort((a,b)=>b.score-a.score);
    const offer=buyers[0];
    if (offer) return {
      id:s.careerId+':'+s.seasonYear+':'+fixture+':'+player.id,buyerId:offer.t.id,playerId:player.id,
      cash:Math.min(price,round100(offer.ceiling*.82)),ceiling:offer.ceiling,acs,estimated,expires:book.round+3,
    };
  }
  return null;
}

export function openWindowOffers(s:CareerState) {
  const book=s.transferMarket;
  if (!s.userTeamId || !transferWindow(s).open || book.loan || book.inbox.length) return book;
  const bid=incoming(s,book,transferWindow(s).key);
  return bid ? {...book,inbox:[bid]} : book;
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
        patch.clubFinance = finance(s.clubFinance, 0, `年度夺冠，已支付预留奖金 ${book.bonusReserve}（此前已预扣）`,{kind:'escrowPaid'});
      } else patch.clubFinance = finance(s.clubFinance, book.bonusReserve, '未获年度冠军，预留奖金退回',{kind:'escrowRefund'});
      book.bonusReserve = 0;
      book.bonusClaims = {};
    }
  } else if (transferWindow(s).open && !book.loan && !patch.teams && book.inbox.length < 3) {
    const bid = incoming(s, book, match.id);
    if (bid) book.inbox.unshift(bid);
  }
  return patch;
}
