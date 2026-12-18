import type { CareerPhase, ScheduleMatch, Team } from '../types';
import type { CareerState } from './useCareerStore';

const stages: Partial<Record<CareerPhase, readonly [string, string]>> = {
  CHALLENGERS: ['次级赛季开赛前', '下一次级赛季开赛前'],
  KICKOFF: ['启点赛前', '启点赛结束后'],
  MASTERS_SANTIAGO: ['启点赛结束 · 首届大师赛前', '首届大师赛结束后'],
  STAGE_1_REGULAR: ['第一赛段前', '第一赛段季后赛结束后'],
  STAGE_1_PLAYOFFS: ['第一赛段季后赛', '第一赛段季后赛结束后'],
  MASTERS_LONDON: ['第一赛段结束 · 第二届大师赛前', '第二届大师赛结束后'],
  STAGE_2_REGULAR: ['第二赛段前', '第二赛段季后赛结束后'],
  STAGE_2_PLAYOFFS: ['第二赛段季后赛', '第二赛段季后赛结束后'],
  CHAMPIONS_SHANGHAI: ['第二赛段结束 · 全球冠军赛前', '全球冠军赛结束后的休赛期'],
  REGULAR_SEASON: ['常规赛前', '本赛季结束后的休赛期'],
  INTERNATIONAL_PLAYOFFS: ['国际季后赛', '本赛季结束后的休赛期'],
};
const inStage = (s: CareerState): ScheduleMatch[] => {
  switch (s.phase) {
    case 'CHALLENGERS': return s.grassroots ? s.challengers?.regions[s.grassroots.region].fixtures??[] : [];
    case 'KICKOFF': return Object.values(s.kickoffBrackets ?? {}).flat();
    case 'MASTERS_SANTIAGO': return s.mastersSantiago ? [...s.mastersSantiago.swissMatches, ...s.mastersSantiago.playoffMatches] : [];
    case 'MASTERS_LONDON': return s.mastersLondon ? [...s.mastersLondon.swissMatches, ...s.mastersLondon.playoffMatches] : [];
    case 'STAGE_1_REGULAR': return s.stage1Regular;
    case 'STAGE_2_REGULAR': return s.stage2Regular;
    case 'CHAMPIONS_SHANGHAI': return s.championsShanghai ? [...s.championsShanghai.gslMatches, ...s.championsShanghai.playoffMatches] : [];
    case 'REGULAR_SEASON': return s.regularSchedule;
    default: return [];
  }
};

// Schedules, not local time, decide a window. Archived 020 slots need no
// format bump: a played official fixture (not a bye) locks its whole stage.
export function transferWindow(s: CareerState) {
  const offseason = s.phase === 'COMPLETED' || !!s.historical?.dynasty?.offseason;
  const label = offseason ? '休赛期' : stages[s.phase]?.[0] ?? '尚未开档';
  const key = s.seasonYear + ':' + (offseason ? (s.phase === 'COMPLETED' ? 'after-season' : 'before-season') : s.phase);
  const next = offseason ? '新赛季首场比赛前' : stages[s.phase]?.[1] ?? '开档首周';
  const schedule = offseason ? [] : inStage(s);
  const underway = !offseason && (s.activeLiveMatch?.isCareerMatch ||
    schedule.some(m => m.status === 'COMPLETED' && m.teamAId && m.teamBId));
  const open = !!s.activeSlotId && (!!offseason || !!schedule.length) && s.transferMarket.closedWindow !== key && !underway;
  return { key, open, label, next, offseason };
}

export const crossTeamLock = (s: CareerState) => {
  const window = transferWindow(s);
  return window.open ? '' : '当前名单锁定，跨队交易暂停。下次开窗：' + window.next + '。';
};
export const playableFive = (team: Team | undefined) =>
  !!team && Array.isArray(team.roster) && team.roster.length === 5 &&
  team.roster.every(p=>p && typeof p.id==='string' && p.id.trim()) && new Set(team.roster.map(p => p.id)).size === 5;
export function lineupNotice(s: Pick<CareerState, 'teams'|'userTeamId'>) {
  const home = s.userTeamId ? s.teams[s.userTeamId] : undefined;
  if (!home || playableFive(home)) return '';
  return '首发仅 ' + (home.roster?.length ?? 0) + '/5 人。请先去自由市场签约，或从青训营、我队替补提拔；系统不会替你买人。';
}
