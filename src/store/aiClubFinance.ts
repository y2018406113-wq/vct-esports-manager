import type { AiClubSeason, Player, ScheduleMatch, Team } from '../types';
import type { CareerState } from './useCareerStore';
import { commercialIncome, matchPrize, runningCosts } from './clubFinance';
import { contractOf } from './transferEngine';
import { playerKey } from './playerRegions';
import { profile } from './playerDevelopment';
import { seasonLeaderboard } from './matchReports';

export const goalLabels = { title:'国际赛夺冠', international:'国际赛拿到胜场', playoffs:'打入赛区季后赛', develop:'赛季胜率达到四成' };

const clamp = (n:number) => Math.max(0, Math.min(100, Math.round(n)));

/** Migrate in place on the timeline, never replay old prize money or reroll a roster. */
export function withAiClub(team:Team, year:number):Team {
  const old = team.aiClub;
  if (old?.year === year) return team;
  const rating = team.roster.reduce((n,p)=>n+p.rating,0) / Math.max(1,team.roster.length);
  const reputation = old?.reputation ?? clamp(48 + (rating-78)*2 + (team.budget-600000)/18000);
  const goal = reputation>=79 ? 'title' : reputation>=64 ? 'international' : reputation>=50 ? 'playoffs' : 'develop';
  return { ...team, aiClub:{ year, reputation, goal, openingBudget:team.budget,
    played:0, wins:0, internationalWins:0, prize:0, sponsor:0, expenses:0, settled:[],
    ...(old?.recap ? {recap:old.recap} : {}) } };
}

// Only called from the accepted fixture transaction (both live and fast simulation).
export function payAiFixture(s:CareerState, m:ScheduleMatch) {
  if (m.status!=='COMPLETED' || !m.teamAId || !m.teamBId ||
      (m.winnerId!==m.teamAId && m.winnerId!==m.teamBId)) return s.teams;
  const teams = {...s.teams};
  const international = m.tournamentId?.startsWith('MASTERS_') || m.tournamentId==='CHAMPIONS_SHANGHAI' ||
    m.stage==='CHAMPIONS_PLAYOFFS' || m.stage==='MASTERS_PLAYOFFS';
  for (const id of [m.teamAId,m.teamBId]) {
    if (id===s.userTeamId || !teams[id]) continue;
    const team = withAiClub(teams[id]!,s.seasonYear), a = team.aiClub!;
    const amount = matchPrize(s,m,id)?.amount ?? 0, won = m.winnerId===id;
    teams[id] = {...team,budget:team.budget + amount,aiClub:{
      ...a, played:a.played+1, wins:a.wins+Number(won),
      internationalWins:a.internationalWins+Number(international && won), prize:a.prize+amount,
    }};
  }
  return teams;
}

function review(s:CareerState, t:Team, a:AiClubSeason, acs:Map<string,number | undefined>):AiClubSeason {
  const id = t.id;
  const title = [s.mastersSantiago,s.mastersLondon,s.championsShanghai].some(c=>c?.championTeamId===id);
  const playoffs = [s.stage1Playoffs,s.stage2Playoffs].some(b=>b?.[t.region]?.some(m=>m.teamAId===id || m.teamBId===id));
  const rate = a.played ? a.wins/a.played : .5;
  const met = title || (a.goal==='international' ? a.internationalWins>0 : a.goal==='playoffs' ? playoffs :
    a.goal==='develop' && rate>=.4);
  const reputation = clamp(a.reputation + (met ? 3 : -4) + (rate-.5)*14 + Math.min(5,a.internationalWins) + (title ? 5 : 0));
  const trading = t.budget-a.openingBudget-a.prize-a.sponsor+a.expenses;
  const challenge = title || a.internationalWins>=2 || rate>=.62 || (trading>=100000 && rate>=.48);
  const rebuild = t.budget < 110000 || (!title && a.played>=6 && (rate<.4 || (!met && rate<.48)));
  const plan = rebuild ? 'rebuild' : challenge ? 'challenge' : 'hold';
  const salePriority = (p:Player) => {
    const age = profile(p,a.year).age;
    const shortfall = Math.max(0, (p.rating*2.35)-(acs.get(playerKey(p)) ?? p.rating*2.35));
    // Wage burden and declining, underperforming veterans first. If none, cash in on an expensive star.
    return contractOf(s.transferMarket,p).salary/2000 + Math.max(0,age-25)*1.5 + shortfall/7 + (p.rating-80)*.42;
  };
  const listed = plan==='rebuild' ? t.roster.filter(p=>!p.emergencyCallUp && profile(p,a.year).age>=22)
    .sort((p,q)=>salePriority(q)-salePriority(p))[0] : undefined;
  return {...a,reputation,recap:{ year:a.year, plan, met, ...(listed ? {listed:playerKey(listed)} : {}) }};
}

/** Shares and payroll close at the same four boundaries as the manager's ledger.
 * A period stamp survives save/load and prevents a second close on the same season.
 */
export function settleAiPeriod(previous:CareerState,s:CareerState) {
  if (previous.seasonYear!==s.seasonYear || previous.phase===s.phase) return s.teams;
  const yearly = s.phase==='COMPLETED';
  const acs = new Map(yearly ? seasonLeaderboard(Object.values(s.matchReports),s.seasonYear).map(p=>[p.id,p.acs]) : []);
  const teams = {...s.teams};
  for (const [id,team] of Object.entries(teams)) {
    if (id===s.userTeamId) continue;
    const credits = commercialIncome(previous,s,id);
    const period = credits[0]?.id;
    if (!period) continue;
    const a = withAiClub(team,s.seasonYear).aiClub!;
    if (a.settled.includes(period)) continue;
    const income = credits.reduce((n,c)=>n+c.amount,0);
    const expenses = -runningCosts(previous,s,id,team.budget+income).reduce((n,c)=>n+c.amount,0);
    const next = {...team,budget:team.budget+income-expenses};
    const updated = {...a, sponsor:a.sponsor+income, expenses:a.expenses+expenses, settled:[...a.settled,period]};
    teams[id] = {...next, aiClub:yearly ? review(s,next,updated,acs) : updated};
  }
  return teams;
}
