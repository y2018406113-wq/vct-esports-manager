import { normalizeCareerDifficulty } from '../data/careerDifficulty';
import type { FinanceEntry, Player, Team } from '../types';
import type { ContractRenewal, MarketContract, PromiseRole, Terms, TransferResult } from '../types/transfer';
import { requestFor } from './departureRequests';
import { clubKey } from './dynasty';
import { isFinanceCrisis } from './financeCrisis';
import { metric, newestReport } from './matchReports';
import { playerKey, registeredPlayers } from './playerRegions';
import { lockerRenewalModifier } from './lockerPromises';
import { contractOf, defaultContract, news } from './transferEngine';
import type { CareerState } from './useCareerStore';

export function renewalRoster(state:CareerState, team:Team) {
  return registeredPlayers(team, [
    ...state.youthAcademy.reserves.map(({player})=>player),
    ...state.youthAcademy.players,
  ]);
}

/** Academy contracts are reviewed at rollover rather than released at the final whistle. */
export function academyRenewalPlayer(s:CareerState, team:Team, p:Player) {
  const key=playerKey(p);
  return team.id===s.userTeamId && p.teamId===team.id &&
    !team.roster.some(q=>playerKey(q)===key) && !(team.reserves??[]).some(q=>playerKey(q)===key) &&
    (s.youthAcademy.players.some(q=>q.teamId===team.id&&playerKey(q)===key) ||
     s.youthAcademy.reserves.some(({player:q})=>q.teamId===team.id&&playerKey(q)===key));
}

export function expiringAcademy(s:CareerState, team:Team) {
  return renewalRoster(s,team).filter(p=>{
    const c=contractOf(s.transferMarket,p);
    return !p.emergencyCallUp && academyRenewalPlayer(s,team,p) && !c.renewal &&
      c.expiresAfter!==undefined && c.expiresAfter<=s.seasonYear;
  });
}

/** Lower-division first team and bench use the same review as academy at rollover. */
export function expiringGrassroots(s:CareerState, team:Team) {
  if (s.userTeamId!==team.id || s.grassroots?.teamId!==team.id || s.grassroots.tier!=='challengers') return [];
  return renewalRoster(s,team).filter(p=>{
    const c=contractOf(s.transferMarket,p);
    return !p.emergencyCallUp && !academyRenewalPlayer(s,team,p) && !c.renewal &&
      c.expiresAfter!==undefined && c.expiresAfter<=s.seasonYear;
  });
}

export function developmentContract(s:CareerState, team:Team, p:Player) {
  return (s.grassroots?.tier==='challengers' && s.grassroots.teamId===team.id) ||
    (!team.roster.some(q=>playerKey(q)===playerKey(p)) && renewalRoster(s,team).some(q=>playerKey(q)===playerKey(p)) &&
      (s.youthAcademy.players.some(q=>playerKey(q)===playerKey(p)) || s.youthAcademy.reserves.some(slot=>playerKey(slot.player)===playerKey(p))));
}


export type RenewalRequest = Pick<Terms,'years'|'salary'|'promise'> & {playerId:string; quoteId:string};
const round100=(n:number)=>100*Math.round(n/100);
const money=(n:unknown): n is number=>typeof n==='number' && Number.isSafeInteger(n) && n>=0 && n<=10_000_000;
const term=(n:unknown): n is number=>n===1||n===2||n===3;
const validPromise=(value:unknown): value is PromiseRole=>value==='core'||value==='starter'||value==='rotation';
const year=(v:unknown): v is number=>typeof v==='number'&&Number.isInteger(v)&&v>=2024&&v<=9999;

export function validContractRenewal(raw:unknown, expiresAfter?:number): raw is ContractRenewal {
  if (!raw || typeof raw!=='object' || Array.isArray(raw)) return false;
  const r=raw as Partial<ContractRenewal>;
  return year(r.startsSeason) && typeof r.clubId==='string' && /^[\w.:-]{1,240}$/.test(r.clubId) &&
    validPromise(r.promise) && term(r.years) && money(r.salary) && r.salary>0 && money(r.clause) &&
    r.startsSeason+r.years-1===expiresAfter;
}

/** Import/rollover keeps the old wage and funding horizon until the extension actually starts. */
export function projectRenewal(c:MarketContract, playerTeamId:string, effectiveYear?:number, temporaryLoan=false): MarketContract {
  if (!c.renewal) return c;
  const {renewal,...base}=c;
  if (!validContractRenewal(renewal,c.expiresAfter)) return base;
  if (!temporaryLoan && playerTeamId==='free-agent') return {...base,years:0,expiresAfter:undefined,prepaidThrough:0};
  if (!temporaryLoan && clubKey(playerTeamId)!==renewal.clubId)
    return {...base,expiresAfter:renewal.startsSeason-1,prepaidThrough:0};
  if (effectiveYear===undefined || effectiveYear<renewal.startsSeason) return c;
  return {...base,salary:renewal.salary,promise:renewal.promise,clause:renewal.clause,
    years:Math.max(1,c.expiresAfter!-effectiveYear+1),prepaidThrough:c.expiresAfter};
}

export function contractYearsLeft(c:MarketContract, seasonYear:number) {
  return c.expiresAfter===undefined ? c.years : Math.max(0,c.expiresAfter-seasonYear+1);
}

const roster = renewalRoster;

export function renewalBlock(s:CareerState, team:Team, p:Player, c:MarketContract) {
  if (!s.activeSlotId || s.userTeamId!==team.id || p.teamId!==team.id) return '只能续约当前执教俱乐部的在册选手。';
  if (p.emergencyCallUp) return '临时青训不参加正式续约。';
  if (s.activeLiveMatch||s.preparation||s.activeChallengersMatch) return '本场备战或实况已开始，赛后可谈续约。';
  if ([s.transferMarket.loan?.targetId,s.transferMarket.loan?.outgoingId]
      .some(id=>id?.split(':p:').at(-1)===playerKey(p))) return '短租尚未结束，不能续约。';
  if (c.renewal) return '已确认续约，新合同在旧合同届满后生效。';
  if (c.expiresAfter===undefined) return '合同期限待旧档完成初始化。';
  if (!academyRenewalPlayer(s,team,p) && (c.expiresAfter<s.seasonYear ||
      s.phase==='COMPLETED' && c.expiresAfter===s.seasonYear)) return '合同已到期，可在自由市场重新谈判。';
  if (c.expiresAfter>s.seasonYear) return '进入合同最后一个赛季后可续约。';
  if (requestFor(s.transferMarket,p)?.reason==='expiry') return '选手已申请离队，拒绝续约。请在转会市场挂牌出售。';
  if (isFinanceCrisis(s.clubFinance.balance)) return '财政预警：请先恢复正余额，再提交预付续约。';
  return '';
}

export function expiringPlayers(s:CareerState, team:Team) {
  const held=new Set([...expiringAcademy(s,team),...expiringGrassroots(s,team)].map(p=>p.id));
  return renewalRoster(s,team).filter(p=>{
    const c=contractOf(s.transferMarket,p);
    return held.has(p.id) || (s.phase!=='COMPLETED' && !p.emergencyCallUp && !c.renewal && c.expiresAfter===s.seasonYear);
  });
}

export function championRenewalPremium(s:CareerState,team:Team,p:Player) {
  const difficulty=normalizeCareerDifficulty(s.careerDifficulty);
  if(difficulty==='relaxed' || developmentContract(s,team,p)) return 0;
  const titles=s.playerHonors?.players[playerKey(p)]?.awards.filter(a=>
    a.year<=s.seasonYear && clubKey(a.club.id)===clubKey(team.id) && (a.kind==='masters'||a.kind==='champions'))??[];
  return titles.length ? (difficulty==='hardcore'?25:15)
    + (titles.some(a=>a.kind==='champions')?5:0) + (titles.length>=2?5:0) : 0;
}

export function renewalQuote(s:CareerState, playerId:string, years=1, promise:PromiseRole='starter') {
  const team=s.userTeamId ? s.teams[s.userTeamId] : undefined;
  const p=team && roster(s,team).find(row=>row.id===playerId);
  if (!team || !p || !term(years) || !validPromise(promise)) return;
  const c=contractOf(s.transferMarket,p);
  const blocked=renewalBlock(s,team,p,c);
  const start=Math.max(c.expiresAfter??s.seasonYear,s.seasonYear)+1, end=start+years-1;
  const development=developmentContract(s,team,p);
  const academyId='academy-'+clubKey(team.id);
  const withAcademy=development && s.grassroots?.tier!=='challengers';
  const inTeam=(id:string)=>clubKey(id)===clubKey(team.id) || (withAcademy && id===academyId);
  const fixtures=development ? s.challengers?.regions[team.region]?.reports : undefined;
  const recent=Object.values(fixtures ? {...s.matchReports,...fixtures} : s.matchReports).filter(r=>r.year===s.seasonYear && r.score[0]!==r.score[1] &&
    (inTeam(r.teamA.id)||inTeam(r.teamB.id))).sort(newestReport).slice(0,8);
  const wins=recent.filter(r=>inTeam(r.score[0]>r.score[1]?r.teamA.id:r.teamB.id)).length;
  const form=recent.length ? (wins-recent.length/2)/(recent.length+2) : 0;
  let points=0,rounds=0;
  for (const report of recent) {
    const row=report.players.find(r=>r[0]===p.id || (r[0].split(':p:').at(-1)===playerKey(p) &&
      inTeam(r[2]==='A'?report.teamA.id:report.teamB.id)));
    const value=row && metric(row,'acsPoints');
    if (row && value!==undefined && row[3]>0) {points+=value;rounds+=row[3];}
  }
  const acs=rounds?points/rounds:undefined;
  const bids=s.transferMarket.inbox.filter(b=>b.playerId===p.id && b.expires>s.transferMarket.round &&
    b.buyerId!==team.id && s.teams[b.buyerId]);
  const starting=team.roster.some(row=>row.id===p.id);
  const rival=bids.length ? Math.max(...bids.map(b=>b.cash)) : undefined;
  const rivalPressure=rival===undefined?0:Math.min(.14,.06+.08*rival/Math.max(1,c.value));
  const level=Math.max(0,Math.min(.13,(p.rating-78)*.01));
  const performance=acs===undefined?0:Math.max(-.05,Math.min(.09,(acs-190)/640));
  const promiseAdjustment=promise==='core'?-.08:promise==='rotation'?.14:0;
  const lockerMod=lockerRenewalModifier(s,p);
  const baseline=development
    ? Math.min(Math.max(c.salary*.86, p.rating*65), 5000+Math.max(0,p.rating-68)*330)
    : Math.max(c.salary*.90,defaultContract(p,false).salary*.92);
  const factor=1+level+performance+rivalPressure-form*.28+promiseAdjustment-lockerMod/100+
    (years-1)*(p.rating>=88?.035:-.025) - (development ? .10 : 0);
  const premiumPct=championRenewalPremium(s,team,p);
  const floor=Math.max(100,round100(baseline*factor*(1+premiumPct/100)));
  const roleRefusal=!development && p.rating>=87 && (!starting || promise==='rotation') ?
    (!starting?'球员要求先成为实际首发，不接受仅在纸面保证核心位置。':'球员不接受轮换承诺，至少需要首发定位。') : '';
  const notes=[
    recent.length ? '球队近 '+recent.length+' 场 '+wins+' 胜' : '本季尚无已记录战绩',
    acs!==undefined ? '近期 ACS '+acs.toFixed(1) : '',
    development ? '已计入母队培养与次级薪资优惠' : '',
    premiumPct ? '冠军身价溢价 +'+premiumPct+'%（随本队赢得大师赛或全球冠军赛）' : '',
    bids.length ? '收到 '+bids.length+' 份真实挖角报价' : '',
  ].filter(Boolean);
  const quoteId=JSON.stringify([s.activeSlotId,s.careerId,s.seasonYear,team.id,p.id,c.salary,c.clause,c.expiresAfter]);
  return {team,player:p,current:c,year:s.seasonYear,start,end,floor,notes,roleRefusal,quoteId,
    blocked:blocked || (end>9999?'续约期限超过游戏支持的赛季。':'')};
}

const receiptId=(key:string,club:string,start:number)=>'renewal:'+club+':'+start+':'+key;

type Outcome=TransferResult & {patch?:Pick<CareerState,'transferMarket'|'clubFinance'>};
const fail=(message:string):Outcome=>({ok:false,message});

export function signRenewal(s:CareerState, request:RenewalRequest): Outcome {
  if (!term(request.years)||!validPromise(request.promise)||!money(request.salary)||!request.salary)
    return fail('请输入有效年薪、1–3 年合同和定位承诺。');
  const quote=renewalQuote(s,request.playerId,request.years,request.promise);
  if (!quote || quote.quoteId!==request.quoteId) return fail('名单或合同已变化，请重新查看报价。');
  if (quote.blocked || quote.roleRefusal) return fail(quote.blocked || quote.roleRefusal);
  if (request.salary<quote.floor) return fail('球员拒绝：年薪至少需要 '+quote.floor.toLocaleString('zh-CN')+'。');
  const total=request.salary*request.years;
  if (!money(total)||total>s.clubFinance.balance) return fail('可用资金不足，不能预付续约期薪资。');
  const {player:p,team,current,start,end}=quote, key=playerKey(p), club=clubKey(team.id);
  const id=receiptId(key,club,start);
  if (s.clubFinance.ledger.some(row=>row.id===id)) return fail('这份续约已结算，不能重复扣款。');
  const renewal:ContractRenewal={startsSeason:start,clubId:club,salary:request.salary,years:request.years,promise:request.promise,
    clause:Math.max(current.clause,round100(current.value*1.55))};
  const message=p.handle+' 已续约至 '+end+' 赛季结束，'+start+' 赛季起生效。';
  const entry:FinanceEntry={id,category:'TRANSFER',kind:'salary',date:new Date().toISOString(),seasonYear:s.seasonYear,
    amount:-total,note:p.handle+' · '+start+'–'+end+' 赛季续约薪资预付（不含当前合同）'};
  const requests = {...s.transferMarket.requests};
  delete requests[key];
  const book=news({...s.transferMarket,...(s.transferMarket.requests ? {requests} : {}),
    contracts:{...s.transferMarket.contracts,[key]:{...current,expiresAfter:end,renewal}},
    inbox:s.transferMarket.inbox.filter(b=>b.playerId!==p.id),
  },s.seasonYear,'sign',[team],[p],team.shortName+' · '+message);
  return {ok:true,message,patch:{transferMarket:book,
    clubFinance:{...s.clubFinance,balance:s.clubFinance.balance-total,ledger:[...s.clubFinance.ledger,entry]}}};
}

/** Atomic preflight: only displayed, signable academy offers may be accepted.
 * Quotes and balances are rechecked against the current career before committing. */
export function signAcademyRenewals(s:CareerState, requests:RenewalRequest[], group:'academy'|'grassroots'='academy'):Outcome {
  const team=s.userTeamId ? s.teams[s.userTeamId] : undefined;
  const label=group==='grassroots'?'草根队':'青训';
  if (!team || !requests.length) return fail('没有可续约的到期'+label+'选手。');
  const eligible=new Set((group==='grassroots'?expiringGrassroots(s,team):expiringAcademy(s,team)).map(p=>p.id));
  const seen=new Set<string>();
  let state=s;
  for (const request of requests) {
    if (!eligible.has(request.playerId) || seen.has(request.playerId))
      return fail('青训名单或合同已变化，请重新核对。');
    seen.add(request.playerId);
    const result=signRenewal(state,request);
    if (!result.ok || !result.patch) return fail(result.message);
    state={...state,...result.patch};
  }
  return {ok:true,message:'已续约 '+seen.size+' 名'+label+'选手。',patch:{
    transferMarket:state.transferMarket,clubFinance:state.clubFinance,
  }};
}

/** A permanent departure before activation cancels the unused future deal.
 * The original club receives at most its own verified prepayment, once. */
export function cancelledRenewals(before:CareerState, patch:Partial<CareerState>): Partial<CareerState> {
  if ((!patch.teams && !patch.youthAcademy) || !before.userTeamId || (patch.seasonYear!==undefined && patch.seasonYear!==before.seasonYear)) return {};
  const team=before.teams[before.userTeamId], nextTeam=(patch.teams??before.teams)[before.userTeamId];
  if (!team || !nextTeam || team.roster===nextTeam.roster && team.reserves===nextTeam.reserves && !patch.youthAcademy) return {};
  const latest={...before,...patch}, book=latest.transferMarket, finance=latest.clubFinance;
  const after=new Set(roster(latest,nextTeam).map(playerKey));
  const loan=book.loan?.outgoingId.split(':p:').at(-1);
  const departures=roster(before,team).flatMap(p=>{
    const key=playerKey(p), c=contractOf(before.transferMarket,p), r=c.renewal;
    return r && r.startsSeason>before.seasonYear && r.clubId===clubKey(team.id) && !after.has(key) && loan!==key
      ? [{p,key,c,r}] : [];
  });
  if (!departures.length) return {};
  const moves=new Map(Object.values(patch.teams??before.teams).filter(t=>t.id!==team.id).flatMap(t=>
    [...t.roster,...(t.reserves??[])].map(p=>[playerKey(p),p.teamId] as const)));
  for(const p of latest.youthAcademy.players) if(p.teamId!==team.id) moves.set(playerKey(p),p.teamId);
  const changes:Record<string,MarketContract>={}, entries:FinanceEntry[]=[];
  for (const {p,key,c,r} of departures) {
    const target=book.contracts[key] ?? c;
    if (target.renewal) changes[key]=projectRenewal(target,moves.get(key)??'free-agent',before.seasonYear);
    const id=receiptId(key,r.clubId,r.startsSeason), refundId=id+':refund';
    const paid=finance.ledger.find(row=>row.id===id && row.kind==='salary' && row.amount===-r.salary*r.years);
    if (paid && !finance.ledger.some(row=>row.id===refundId)) entries.push({
      id:refundId,category:'TRANSFER',date:new Date().toISOString(),seasonYear:before.seasonYear,
      amount:-paid.amount,note:p.handle+' 离队 · 退回尚未生效的续约预付薪资',
    });
  }
  return {
    ...(Object.keys(changes).length?{transferMarket:{...book,contracts:{...book.contracts,...changes}}}:{}),
    ...(entries.length?{clubFinance:{...finance,balance:finance.balance+entries.reduce((n,e)=>n+e.amount,0),ledger:[...finance.ledger,...entries]}}:{}),
  };
}
