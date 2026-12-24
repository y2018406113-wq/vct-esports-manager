import { normalizeCareerDifficulty } from '../data/careerDifficulty';
import { clubKey } from './dynasty';
import { REGIONS_BY_ID } from '../data/regions';
import type { CareerPhase, ClubFinanceState, FinanceEntry, FinanceEntryKind, ScheduleMatch } from '../types';
import { matchCompetition } from './playerHonors';
import { playerKey } from './playerRegions';
import { contractOf, defaultContract, teamSales } from './transferEngine';
import { SCOUT_FEE } from './youthAcademy';
import { extractBracketTopPlacements } from './tournamentEngine';
import { settleSeasonSponsor, sponsorReputation } from './seasonSponsor';
import { accountedBalance } from './financeCrisis';
import type { CareerState } from './useCareerStore';

// Career-mode game currency, not real-world cash or tournament prize claims.
export const PRIZES = {
  regular:4000,
  regional:[42000,18000,11000,6500,3500],
  masters:[95000,38000,22000,14000,8000],
  champions:[220000,80000,45000,24000,14000,8000],
  kickoffSeeds:[18000,11000,6500,3500],
} as const;
export const SHARES = {
  stageLeague:18000, yearLeague:32000,
  stageBase:8000, stageWin:1250, stageWinCap:8, stageInternational:750, stageIntlCap:6,
  stageFirst:5500, stagePodium:3200,
  yearBase:16000, yearWin:1000, yearWinCap:16, yearInternational:1450, yearIntlCap:12,
  yearWorldTitle:22000, yearMastersTitle:9000,
} as const;
export const FINANCE_LABELS: Record<FinanceEntryKind,string> = {
  regularWin:'常规赛胜场奖', placement:'季后赛名次奖', regionalTitle:'赛区冠军奖',
  mastersTitle:'大师赛冠军奖', championsTitle:'全球冠军赛冠军奖',
  leagueShare:'联盟合作分成', sponsorShare:'赞助与周边分成',
  sponsorBase:'赛季赞助签约金', sponsorBonus:'赞助达标奖金', sponsorPenalty:'赞助违约扣款', crisisRescue:'母公司应急保底注资',
  sale:'卖人转会费', purchase:'买人转会费', salary:'选手薪资', squadSalary:'全队薪资', upkeep:'俱乐部维护费', luxuryTax:'薪资奢侈税',
  escrow:'合约奖金预留', escrowRefund:'合约奖金退回', escrowPaid:'合约奖金兑现',
};

const positionName=['冠军','亚军','季军','四强','五至六名','七至八名'] as const;
const titleKinds={regional:'regionalTitle',masters:'mastersTitle',champions:'championsTitle'} as const;
const teamWins = (matches: readonly ScheduleMatch[], team: string) =>
  new Set(matches.filter(m=>m.status==='COMPLETED' && m.teamAId && m.teamBId &&
    m.winnerId===team && (m.teamAId===team || m.teamBId===team)).map(m=>m.id)).size;

/** 仅标注本次追加的真实流水，保留原账本和一次性结算键。 */
export function withReceiptBalances(previous:ClubFinanceState,next:ClubFinanceState) {
  const start=previous.ledger.length;
  if(next.ledger.length<=start || (start && next.ledger[start-1]?.id!==previous.ledger[start-1]?.id))return next;
  const ledger=next.ledger.slice();
  let balance=previous.balance;
  const keep=ledger.length-64;
  for(let i=Math.max(0,start-64);i<keep;i++){
    if(ledger[i]?.balanceBefore===undefined)continue;
    const {balanceBefore,...entry}=ledger[i]!;
    ledger[i]=entry;
  }
  for(let i=start;i<ledger.length;i++){
    const row=ledger[i]!;
    if(i>=keep)ledger[i]={...row,balanceBefore:balance};
    balance+=row.amount;
  }
  return balance===next.balance?{...next,ledger}:next;
}

export function fundingLines(row:FinanceEntry) {
  if (Array.isArray(row.parts) && row.parts.length>0 &&
      row.parts.every(p=>p && Object.prototype.hasOwnProperty.call(FINANCE_LABELS,p.kind) && Number.isSafeInteger(p.amount) && typeof p.note==='string') &&
      row.parts.reduce((n,p)=>n+p.amount,0)===row.amount) return row.parts;
  return row.kind && Object.prototype.hasOwnProperty.call(FINANCE_LABELS,row.kind) ? [{kind:row.kind,amount:row.amount,note:row.note}] : [];
}

export const settlementIncome = (row:FinanceEntry) =>
  row.amount>0 && !!row.matchId && (row.category==='PRIZE' || row.kind==='leagueShare' ||
    row.kind==='sponsorShare' || row.kind==='sponsorBonus');

type Prize = {id:string;kind:FinanceEntryKind;amount:number;note:string};
export function matchPrize(s:CareerState,m:ScheduleMatch,owner:string):Prize|undefined {
  if (m.teamAId!==owner && m.teamBId!==owner) return;
  if (m.stage==='REGULAR_SEASON' && m.winnerId===owner) {
    const name=m.tournamentId==='STAGE_1_REGULAR'?'第一赛段':m.tournamentId==='STAGE_2_REGULAR'?'第二赛段':'常规赛';
    return {id:'win:'+m.id,kind:'regularWin',amount:PRIZES.regular,note:name+' · 常规赛获胜'};
  }
  const event=matchCompetition(s,m);
  if (!event || !event.matches.some(f=>f.id===m.id)) return;
  const id='final-place:'+event.key;
  const slot=m.bracketSlot;
  if (m.stage==='KICKOFF' && event.matches.some(g=>g.bracketSlot==='MB_F')) {
    // The three-ticket format has seed finals, not a grand final.
    const seed=m.winnerId===owner ? slot==='UB_F'?1:slot==='MB_F'?2:slot==='LB_F'?3:0 : slot==='LB_F'?4:0;
    if (seed) return {id,kind:'placement',amount:PRIZES.kickoffSeeds[seed-1]!,
      note:event.name+' · '+(seed===4?'第四名':'第 '+seed+' 号席位')};
    return;
  }
  const won=m.winnerId===owner;
  const rank=slot==='GF'?(won?1:2):won?0:slot==='LB_F'?3:slot==='LB_SF'?4:
    slot==='LB_QF1'||slot==='LB_QF2'?5:
    event.kind==='champions' && (slot==='LB_R1_1'||slot==='LB_R1_2') &&
      s.championsShanghai?.playoffMatches.some(g=>g.id===m.id)?6:0;
  if (rank) return {id,kind:rank===1?titleKinds[event.kind]:'placement',
    amount:PRIZES[event.kind][rank-1]!,note:event.name+' · '+positionName[rank-1]};
}

const stageBoundaries: Partial<Record<CareerPhase,{next:CareerPhase;name:string;key:string;period:number}>> = {
  KICKOFF:{next:'MASTERS_SANTIAGO',name:'启点赛',key:'kickoff',period:1},
  STAGE_1_PLAYOFFS:{next:'MASTERS_LONDON',name:'第一赛段',key:'stage1',period:2},
  STAGE_2_PLAYOFFS:{next:'CHAMPIONS_SHANGHAI',name:'第二赛段',key:'stage2',period:3},
};

export function commercialIncome(previous:CareerState,s:CareerState,owner:string):Prize[] {
  const r=s.teams[owner]?.region;
  if (!r || previous.phase===s.phase) return [];
  const stage=stageBoundaries[previous.phase];
  if(stage?.next===s.phase) {
    const bracket=(stage.key==='kickoff'?s.kickoffBrackets:stage.key==='stage1'?s.stage1Playoffs:s.stage2Playoffs)?.[r]??[];
    const played=bracket.some(m=>m.status==='COMPLETED' && (m.teamAId===owner||m.teamBId===owner));
    const { first, second, third }=extractBracketTopPlacements(bracket);
    const regular=stage.key==='kickoff'?[]:stage.key==='stage1'?s.stage1Regular:s.stage2Regular;
    const wins=teamWins([...regular,...bracket],owner);
    const rewarded=Math.min(SHARES.stageWinCap,wins);
    const international=stage.key==='stage1'?s.mastersSantiago:stage.key==='stage2'?s.mastersLondon:null;
    const marketWins=international?teamWins([...international.swissMatches,...international.playoffMatches],owner):0;
    const podium=played && first===owner?SHARES.stageFirst:played && [second,third].includes(owner)?SHARES.stagePodium:0;
    const amount=SHARES.stageBase+rewarded*SHARES.stageWin+
      Math.min(SHARES.stageIntlCap,marketWins)*SHARES.stageInternational+podium;
    const name=REGIONS_BY_ID[r].shortName+' '+stage.name;
    return [
      {id:stage.key+':league',kind:'leagueShare',amount:SHARES.stageLeague,note:name+' · 阶段固定分成'},
      {id:stage.key+':sponsor',kind:'sponsorShare',amount,note:name+' · 阶段商业分成 · '+
        wins+' 胜，计 '+rewarded+' 胜 × '+SHARES.stageWin.toLocaleString('zh-CN')+
        (marketWins?' · 大师赛计 '+Math.min(marketWins,SHARES.stageIntlCap)+' 胜':'')+
        (podium?' · 前三奖励 '+podium.toLocaleString('zh-CN'):'')},
    ];
  }
  if (s.phase!=='COMPLETED' || !s.championsShanghai?.championTeamId) return [];
  const { mastersSantiago,mastersLondon,championsShanghai }=s;
  const domestic=teamWins([...s.stage1Regular,...s.stage2Regular],owner);
  const overseas=teamWins([...(mastersSantiago?.swissMatches??[]),...(mastersSantiago?.playoffMatches??[]),
    ...(mastersLondon?.swissMatches??[]),...(mastersLondon?.playoffMatches??[]),
    ...championsShanghai.gslMatches,...championsShanghai.playoffMatches],owner);
  const title=championsShanghai.championTeamId===owner?SHARES.yearWorldTitle:
    (mastersSantiago?.championTeamId===owner||mastersLondon?.championTeamId===owner)?SHARES.yearMastersTitle:0;
  const merch=SHARES.yearBase+Math.min(SHARES.yearWinCap,domestic)*SHARES.yearWin+
    Math.min(SHARES.yearIntlCap,overseas)*SHARES.yearInternational+title;
  return [
    {id:'year:league',kind:'leagueShare',amount:SHARES.yearLeague,note:s.seasonYear+' · 年度固定分成'},
    {id:'year:sponsor',kind:'sponsorShare',amount:merch,note:s.seasonYear+' · 年度商业与周边分成'},
  ];
}

// The pre-3.1 weeklyUpkeep field was never charged. It is retained as the
// annual maintenance envelope and split across the four actual pay periods.
export const DEFAULT_ANNUAL_UPKEEP = 28000;
export const CASH_RESERVE = SCOUT_FEE;
const money = (n:number, fallback=0) => Number.isSafeInteger(n) && n>=0 ? n : fallback;

export const VCT_SALARY_CAP=180_000;
export function vctPayroll(s:CareerState,owner:string) {
  const team=s.teams[owner];
  if (!team || (s.grassroots?.teamId===owner && s.grassroots.tier==='challengers')) return;
  const difficulty=normalizeCareerDifficulty(s.careerDifficulty);
  const payroll=teamSales(s,team).reduce((sum,p)=>sum+money(contractOf(s.transferMarket,p).salary),0);
  const excess=Math.max(0,payroll-VCT_SALARY_CAP);
  const firstBand=Math.min(VCT_SALARY_CAP/4,excess), secondBand=excess-firstBand;
  const rates=difficulty==='hardcore'?[.75,1.5]:difficulty==='standard'?[.5,1]:[0,0];
  const tax=Math.round(firstBand*rates[0]!+secondBand*rates[1]!);
  const stars=team.roster.filter(p=>p.rating>=90).length;
  const key=clubKey(owner);
  const recentTitles=s.championshipHistory.filter(r=>r.seasonYear>=s.seasonYear-2&&r.seasonYear<s.seasonYear&&
    [r.championTeamId,r.mastersSantiagoChampionId,r.mastersLondonChampionId].some(id=>id&&clubKey(id)===key)).length;
  const reputation=owner===s.userTeamId ? (sponsorReputation(s)>=4?1:0) : (team.aiClub?.reputation??0)>=84?1:0;
  const eliteWeight=Math.max(0,stars-2)+Math.min(2,recentTitles)+reputation;
  const base=owner===s.userTeamId?money(s.clubFinance.weeklyUpkeep,DEFAULT_ANNUAL_UPKEEP):DEFAULT_ANNUAL_UPKEEP;
  const premium=difficulty==='relaxed'?0:Math.round(base*Math.min(.50,eliteWeight*(difficulty==='hardcore'?.12:.08)));
  return {payroll,cap:VCT_SALARY_CAP,excess,tax,rates,elitePremium:premium,maintenance:base+premium};
}

export function runningCosts(previous:CareerState,s:CareerState,owner:string,cash:number):Omit<FinanceEntry,'date'>[] {
  const stage=stageBoundaries[previous.phase], period=stage?.period??4;
  // Cumulative rounding keeps four instalments equal to the full annual sum.
  const due=(annual:number)=>Math.floor(annual*period/4)-Math.floor(annual*(period-1)/4);
  const roster=teamSales(s,s.teams[owner]!);
  const deal=s.transferMarket.loan;
  const loan=(owner===s.userTeamId ? deal?.targetId : owner===deal?.partnerId ? deal.outgoingId : undefined)?.split(':p:').at(-1);
  let wages=0, billed=0;
  for (const player of roster) {
    const contract=contractOf(s.transferMarket,player);
    if (playerKey(player)===loan || (contract.prepaidThrough??0)>=s.seasonYear) continue;
    const salary=money(contract.salary) || money(defaultContract(player,false).salary);
    wages+=due(salary);
    billed++;
  }
  const estimate=vctPayroll(s,owner);
  const maintenance=due(estimate?.maintenance??(owner===s.userTeamId ? money(s.clubFinance.weeklyUpkeep,DEFAULT_ANNUAL_UPKEEP) : DEFAULT_ANNUAL_UPKEEP));
  const tax=due(estimate?.tax??0);
  const total=wages+maintenance;
  if (!total && !tax) return [];
  // Never borrow against a future stage. Both bills share the same proportional
  // waiver if paying in full would use up the emergency scouting reserve.
  const payable=Math.min(total,Math.max(0,cash-CASH_RESERVE));
  const salaryPaid=total ? Math.round(payable*wages/total) : 0;
  const label=stage?.name??'年终';
  const rows:Omit<FinanceEntry,'date'>[]=[];
  function charge(category:'SALARY'|'UPKEEP',kind:'squadSalary'|'upkeep'|'luxuryTax',nominal:number,paid:number,detail:string) {
    if (!paid) return;
    const note=label+' · '+detail+(nominal>paid?' · 资金保护减免 '+(nominal-paid).toLocaleString('zh-CN'):'');
    rows.push({category,kind,amount:-paid,note,seasonYear:s.seasonYear,
      id:'expense:'+s.seasonYear+':'+owner+':'+(stage?.key??'year')+':'+kind});
  }
  charge('SALARY','squadSalary',wages,salaryPaid,
    '首发与替补 '+roster.length+' 人，计薪 '+billed+' 人'+(roster.length>billed?'（已预付免扣）':''));
  charge('UPKEEP','upkeep',maintenance,payable-salaryPaid,'俱乐部维护费'+(estimate?.elitePremium?' · 含豪门运营附加费':''));
  charge('UPKEEP','luxuryTax',tax,Math.min(tax,Math.max(0,cash-CASH_RESERVE-payable)),'超出薪资帽 · 累进奢侈税');
  return rows;
}

/** Only an accepted result may pay its own prize. A legacy stage advancement
 * can close the books but cannot re-award the already played fixture. */
function postSettlement(previous:CareerState,s:CareerState,m:ScheduleMatch,award:boolean):ClubFinanceState {
  const f=s.clubFinance, owner=previous.userTeamId;
  if(!owner || m.status!=='COMPLETED' || !m.teamAId || !m.teamBId || !m.winnerId ||
      (m.winnerId!==m.teamAId && m.winnerId!==m.teamBId)) return f;
  const prize=award?matchPrize(s,m,owner):undefined;
  const credits=[...(prize?[prize]:[]),...commercialIncome(previous,s,owner)];
  if(!credits.length) return f;
  const keys=new Set(f.ledger.map(row=>row.id));
  const date=m.completedAt??new Date().toISOString();
  const entries=credits.flatMap(({id,kind,note,amount}):FinanceEntry[]=>{
    const key='income:'+s.seasonYear+':'+owner+':'+id;
    if (keys.has(key)) return [];
    keys.add(key);
    return [{id:key, date, category:kind==='leagueShare'||kind==='sponsorShare'?'SPONSOR':'PRIZE',
      amount,note,kind,seasonYear:s.seasonYear,matchId:m.id}];
  });
  if (!entries.length) return f;
  const opening=accountedBalance(f);
  // The sponsorship receipt is also the durable once-only boundary marker.
  // Existing old receipts never collect retrospective expenses.
  if (entries.some(row=>row.kind==='sponsorShare')) {
    const cash=opening+entries.reduce((n,row)=>n+row.amount,0);
    for (const row of runningCosts(previous,s,owner,cash)) {
      if (!keys.has(row.id)) entries.push({...row,date,matchId:m.id});
    }
    if (s.phase==='COMPLETED') {
      const sponsor=settleSeasonSponsor(s);
      if (sponsor) entries.push({...sponsor,date,matchId:m.id});
    }
  }
  return {
    ...f,balance:opening+entries.reduce((n,row)=>n+row.amount,0),
    weeklyUpkeep:money(f.weeklyUpkeep,DEFAULT_ANNUAL_UPKEEP),
    prizeMoneyEarned:money(f.prizeMoneyEarned)+entries.reduce((n,row)=>n+(row.category==='PRIZE'?row.amount:0),0),
    ledger:[...f.ledger,...entries],
  };
}

export function settleClubFinance(previous:CareerState,s:CareerState,m:ScheduleMatch):ClubFinanceState {
  return postSettlement(previous,s,m,true);
}

export function settleHistoricalBoundary(s:CareerState,next:'MASTERS_LONDON'|'CHAMPIONS_SHANGHAI') {
  const playoff=next==='MASTERS_LONDON'?s.stage1Playoffs:s.stage2Playoffs;
  if (!s.historical || !playoff || stageBoundaries[s.phase]?.next!==next) return s.clubFinance;
  const last=Object.values(playoff).flat().filter(m=>m.status==='COMPLETED' && m.teamAId && m.teamBId && m.winnerId)
    .sort((a,b)=>(a.completedAt??'').localeCompare(b.completedAt??'')).at(-1);
  return last ? postSettlement(s,{...s,phase:next},last,false) : s.clubFinance;
}
