import type { ClubFinanceState, FinanceEntry } from '../types';
import { clubKey } from './dynasty';
import { CRISIS_REPUTATION_LOSS, isSeasonRescue, rescueReputationLoss } from './financeCrisis';
import { extractBracketTopPlacements } from './tournamentEngine';
import type { CareerState } from './useCareerStore';

// A season partnership is separate from the existing league / merchandise splits.
export const SPONSORS = [
  {id:'steady', name:'青杉出行', style:'稳健保底', goal:'任一赛段打进赛区四强', base:26000, bonus:10000, penalty:4000},
  {id:'balanced', name:'脉冲科技', style:'均衡发展', goal:'晋级全球冠军赛', base:19000, bonus:48000, penalty:15000},
  {id:'title', name:'赤焰竞速', style:'冲冠对赌', goal:'夺得大师赛或全球冠军赛冠军', base:12000, bonus:115000, penalty:35000},
] as const;
export type SponsorId = typeof SPONSORS[number]['id'];

// The signed receipt is the contract. A legacy ledger without it incurs no
// retroactive charge, and a restored save cannot claim a second signing fee.
const prefix = (s: CareerState, year=s.seasonYear) => `partner:${year}:${clubKey(s.userTeamId??'')}:`;

// Only the last three finished seasons count. A historical club's year prefix
// changes, but a takeover never inherits the former club's record.
export function sponsorReputation(s: CareerState) {
  if (!s.userTeamId) return 0;
  const end=s.phase==='COMPLETED' ? s.seasonYear : s.seasonYear-1;
  let points=0;
  for (const r of s.clubFinance.ledger) {
    if ((r.kind==='sponsorBonus'||r.kind==='sponsorPenalty') && r.seasonYear &&
        r.seasonYear<=end && r.seasonYear>end-3 && r.id===prefix(s,r.seasonYear)+'result') {
      points+=r.kind==='sponsorBonus' ? 2 : -3;
    }
  }
  points-=rescueReputationLoss(s.clubFinance,s.seasonYear,s.userTeamId);
  return Math.max(-9-3*CRISIS_REPUTATION_LOSS,Math.min(6,points));
}

export function currentSponsor(s: CareerState) {
  const key = prefix(s)+'base:';
  const receipt = s.clubFinance.ledger.find(r => r.kind==='sponsorBase' && r.id.startsWith(key));
  return receipt && SPONSORS.find(p => key+p.id===receipt.id);
}

export function sponsorResult(s: CareerState) {
  const key = prefix(s)+'result';
  return s.clubFinance.ledger.find(r => r.id===key);
}

export function canSignSponsor(s: CareerState) {
  const team = s.userTeamId && s.teams[s.userTeamId];
  if (!team || s.preparation || s.activeLiveMatch || currentSponsor(s) || sponsorResult(s)) return false;
  if (s.phase==='OFFSEASON') return true;
  if (s.phase!=='KICKOFF' && !(s.phase==='STAGE_1_REGULAR' && !s.kickoffBrackets)) return false;
  const fixtures = s.kickoffBrackets?.[team.region] ?? s.stage1Regular;
  return !fixtures.some(m => m.status==='COMPLETED' && m.teamAId && m.teamBId &&
    (m.teamAId===team.id || m.teamBId===team.id));
}

export function sponsorRestricted(s: CareerState) {
  return !!s.userTeamId && isSeasonRescue(s.clubFinance,s.seasonYear,s.userTeamId);
}

export function signSeasonSponsor(s: CareerState, id: SponsorId): ClubFinanceState | null {
  const p = SPONSORS.find(offer => offer.id===id);
  const f = s.clubFinance;
  if (!p || !canSignSponsor(s) || (id!=='steady' && sponsorRestricted(s)) ||
      !Number.isSafeInteger(f.balance+p.base)) return null;
  const receipt: FinanceEntry = {
    id:prefix(s)+'base:'+id, category:'SPONSOR', kind:'sponsorBase',
    seasonYear:s.seasonYear, date:new Date().toISOString(), amount:p.base,
    note:`${s.seasonYear} · ${p.name} · ${p.goal}，达标 +${p.bonus.toLocaleString('zh-CN')}，未达标 −${p.penalty.toLocaleString('zh-CN')}`,
  };
  return {...f, balance:f.balance+p.base, ledger:[...f.ledger,receipt]};
}

export function sponsorGoalMet(s: CareerState, id: SponsorId) {
  const owner = s.userTeamId, region = owner && s.teams[owner]?.region;
  if (!owner || !region) return false;
  switch (id) {
    case 'steady': return [s.stage1Playoffs,s.stage2Playoffs].some(stage => {
      if (!stage?.[region]) return false;
      const {first,second,third,fourth} = extractBracketTopPlacements(stage[region]);
      return [first,second,third,fourth].includes(owner);
    });
    case 'balanced': return !!s.championsShanghai?.qualifiers.some(q => q.teamId===owner);
    case 'title': return [s.mastersSantiago,s.mastersLondon,s.championsShanghai]
      .some(event => event?.championTeamId===owner);
  }
}

/** Called in the same transaction as the year-end share and payroll. */
export function settleSeasonSponsor(s: CareerState): Omit<FinanceEntry,'date'> | null {
  if (s.phase!=='COMPLETED' || !s.championsShanghai?.championTeamId) return null;
  const p = currentSponsor(s);
  if (!p || sponsorResult(s)) return null;
  const success = sponsorGoalMet(s,p.id);
  return {
    id:prefix(s)+'result', category:'SPONSOR', kind:success?'sponsorBonus':'sponsorPenalty',
    seasonYear:s.seasonYear, amount:success?p.bonus:-p.penalty,
    note:`${s.seasonYear} · ${p.name} · ${p.goal} · ${success?'已达标，声望 +2':'未达标，声望 −3'}`,
  };
}
