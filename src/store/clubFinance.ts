import { REGIONS_BY_ID } from '../data/regions';
import type { CareerPhase, ClubFinanceState, FinanceEntry, FinanceEntryKind, ScheduleMatch } from '../types';
import { matchCompetition } from './playerHonors';
import { extractBracketTopPlacements } from './tournamentEngine';
import type { CareerState } from './useCareerStore';

// Career-mode game currency, not real-world cash or tournament prize claims.
export const PRIZES = {
  regular:4000,
  regional:[42000,18000,11000,6500,3500],
  masters:[95000,38000,22000,14000,8000],
  champions:[220000,80000,45000,24000,14000],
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
  sale:'卖人转会费', purchase:'买人转会费', salary:'选手薪资',
  escrow:'合约奖金预留', escrowRefund:'合约奖金退回', escrowPaid:'合约奖金兑现',
};

const positionName=['冠军','亚军','季军','四强','五至六名'] as const;
const titleKinds={regional:'regionalTitle',masters:'mastersTitle',champions:'championsTitle'} as const;
const teamWins = (matches: readonly ScheduleMatch[], team: string) =>
  matches.reduce((sum,m)=>sum+Number(m.status==='COMPLETED' && m.winnerId===team),0);

export function fundingLines(row:FinanceEntry) {
  if (Array.isArray(row.parts) && row.parts.length>0 &&
      row.parts.every(p=>p && Object.hasOwn(FINANCE_LABELS,p.kind) && Number.isSafeInteger(p.amount) && typeof p.note==='string') &&
      row.parts.reduce((n,p)=>n+p.amount,0)===row.amount) return row.parts;
  return row.kind && Object.hasOwn(FINANCE_LABELS,row.kind) ? [{kind:row.kind,amount:row.amount,note:row.note}] : [];
}

export const settlementIncome = (row:FinanceEntry) =>
  row.amount>0 && !!row.matchId && (row.category==='PRIZE' || row.kind==='leagueShare' || row.kind==='sponsorShare');

type Prize = {id:string;kind:FinanceEntryKind;amount:number;note:string};
function matchPrize(s:CareerState,m:ScheduleMatch,owner:string):Prize|undefined {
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
    slot==='LB_QF1'||slot==='LB_QF2'?5:0;
  if (rank) return {id,kind:rank===1?titleKinds[event.kind]:'placement',
    amount:PRIZES[event.kind][rank-1]!,note:event.name+' · '+positionName[rank-1]};
}

const stageBoundaries: Partial<Record<CareerPhase,{next:CareerPhase;name:string;key:string}>> = {
  KICKOFF:{next:'MASTERS_SANTIAGO',name:'启点赛',key:'kickoff'},
  STAGE_1_PLAYOFFS:{next:'MASTERS_LONDON',name:'第一赛段',key:'stage1'},
  STAGE_2_PLAYOFFS:{next:'CHAMPIONS_SHANGHAI',name:'第二赛段',key:'stage2'},
};

function commercialIncome(previous:CareerState,s:CareerState,owner:string):Prize[] {
  const r=s.teams[owner]?.region;
  if (!r || previous.phase===s.phase) return [];
  const stage=stageBoundaries[previous.phase];
  if(stage?.next===s.phase) {
    const bracket=(stage.key==='kickoff'?s.kickoffBrackets:stage.key==='stage1'?s.stage1Playoffs:s.stage2Playoffs)?.[r]??[];
    const played=bracket.some(m=>m.status==='COMPLETED' && (m.teamAId===owner||m.teamBId===owner));
    const { first, second, third }=extractBracketTopPlacements(bracket);
    const local=stage.key==='kickoff'?bracket:stage.key==='stage1'?s.stage1Regular:s.stage2Regular;
    const international=stage.key==='stage1'?s.mastersSantiago:stage.key==='stage2'?s.mastersLondon:null;
    const marketWins=international?teamWins([...international.swissMatches,...international.playoffMatches],owner):0;
    const podium=played && first===owner?SHARES.stageFirst:played && [second,third].includes(owner)?SHARES.stagePodium:0;
    const amount=SHARES.stageBase+Math.min(SHARES.stageWinCap,teamWins(local,owner))*SHARES.stageWin+
      Math.min(SHARES.stageIntlCap,marketWins)*SHARES.stageInternational+podium;
    const name=REGIONS_BY_ID[r].shortName+' '+stage.name;
    return [
      {id:stage.key+':league',kind:'leagueShare',amount:SHARES.stageLeague,note:name+' · 阶段固定分成'},
      {id:stage.key+':sponsor',kind:'sponsorShare',amount,note:name+' · 阶段商业分成'},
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

/** Called only by the active career's accepted result commit. Loading a save or
 * opening a report never calls this function, so an old trophy is not a receipt. */
export function settleClubFinance(previous:CareerState,s:CareerState,m:ScheduleMatch):ClubFinanceState {
  const f=s.clubFinance, owner=previous.userTeamId;
  if(!owner || m.status!=='COMPLETED' || !m.teamAId || !m.teamBId || !m.winnerId ||
      (m.winnerId!==m.teamAId && m.winnerId!==m.teamBId)) return f;
  const prize=matchPrize(s,m,owner);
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
  return entries.length ? {
    ...f,balance:f.balance+entries.reduce((n,row)=>n+row.amount,0),
    prizeMoneyEarned:(f.prizeMoneyEarned??0)+entries.reduce((n,row)=>n+(row.category==='PRIZE'?row.amount:0),0),
    ledger:[...f.ledger,...entries],
  } : f;
}
