import type { ClubFinanceState } from '../types';
import { clubKey } from './dynasty';

export const MIN_RESCUE_BALANCE = 30000;
export const CRISIS_SIGNING_MAX_SALARY = 6000;
export const CRISIS_REPUTATION_LOSS = 4;

export const isFinanceCrisis = (balance: number) => Number.isFinite(balance) && balance<=0;

export function accountedBalance(finance: ClubFinanceState) {
  if (Number.isSafeInteger(finance.balance)) return finance.balance;
  // Recover malformed legacy caches from the ledger without writing off debt.
  return finance.ledger.reduce((sum,row) => Number.isSafeInteger(row.amount) ? sum+row.amount : sum,0);
}

const rescueId = (year: number, clubId: string) => `rescue:${year}:${clubKey(clubId)}`;

export function isSeasonRescue(finance: ClubFinanceState, year: number, clubId: string) {
  const id=rescueId(year,clubId);
  return finance.ledger.some(row => row.id===id && row.kind==='crisisRescue');
}

export function rescueReputationLoss(finance: ClubFinanceState, year: number, clubId: string) {
  let points=0;
  for (let season=year-2; season<=year; season++) {
    if (isSeasonRescue(finance,season,clubId)) points+=CRISIS_REPUTATION_LOSS;
  }
  return points;
}

/** Call at the season boundary on the final finance state after transfer settlement. */
export function applySeasonRescue(finance: ClubFinanceState, year: number, clubId: string): ClubFinanceState {
  const balance=accountedBalance(finance);
  const amount=MIN_RESCUE_BALANCE-balance;
  if (!clubId || !Number.isSafeInteger(year) || amount<=0 || !Number.isSafeInteger(amount) ||
      isSeasonRescue(finance,year,clubId)) return finance;
  return {
    ...finance,
    balance:MIN_RESCUE_BALANCE,
    ledger:[...finance.ledger,{
      id:rescueId(year,clubId), date:new Date().toISOString(), seasonYear:year,
      category:'SPONSOR', kind:'crisisRescue', amount,
      note:`${year} · 母公司应急保底注资，补足至 ${MIN_RESCUE_BALANCE.toLocaleString('zh-CN')} · 声望 −${CRISIS_REPUTATION_LOSS}，本季仅可签保底赞助`,
    }],
  };
}
