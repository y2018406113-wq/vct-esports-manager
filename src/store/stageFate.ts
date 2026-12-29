import type { CareerPhase } from '../types';
import { clubKey } from './dynasty';
import type { LeagueNewsItem } from './leagueNews';
import type { CareerState } from './useCareerStore';

export type StageFateKind = 'CHAMPION' | 'QUALIFIED' | 'GROUP_OUT' | 'MISSED';

export interface StageFateSummary {
  kind: StageFateKind;
  badge: string;
  headline: string;
  nextGoal: string;
}

const PHASE_NAMES: Partial<Record<CareerPhase, string>> = {
  KICKOFF: '启点赛',
  MASTERS_SANTIAGO: '首站大师赛',
  STAGE_1_REGULAR: '第一赛段常规赛',
  STAGE_1_PLAYOFFS: '第一赛段季后赛',
  MASTERS_LONDON: '第二站大师赛',
  STAGE_2_REGULAR: '第二赛段常规赛',
  STAGE_2_PLAYOFFS: '第二赛段季后赛',
  CHAMPIONS_SHANGHAI: '全球冠军赛',
  COMPLETED: '赛季收官',
  OFFSEASON: '休赛期',
};

function matchesForPhase(s: CareerState, phase: CareerPhase, region?: string) {
  switch (phase) {
    case 'KICKOFF':
      return region && s.kickoffBrackets ? s.kickoffBrackets[region as keyof typeof s.kickoffBrackets] ?? [] : [];
    case 'MASTERS_SANTIAGO':
      return s.mastersSantiago ? [...s.mastersSantiago.swissMatches, ...s.mastersSantiago.playoffMatches] : [];
    case 'STAGE_1_PLAYOFFS':
      return region && s.stage1Playoffs ? s.stage1Playoffs[region as keyof typeof s.stage1Playoffs] ?? [] : [];
    case 'MASTERS_LONDON':
      return s.mastersLondon ? [...s.mastersLondon.swissMatches, ...s.mastersLondon.playoffMatches] : [];
    case 'STAGE_2_PLAYOFFS':
      return region && s.stage2Playoffs ? s.stage2Playoffs[region as keyof typeof s.stage2Playoffs] ?? [] : [];
    case 'CHAMPIONS_SHANGHAI':
      return s.championsShanghai ? [...s.championsShanghai.gslMatches, ...s.championsShanghai.playoffMatches] : [];
    default:
      return [];
  }
}

/**
 * Computes the user's factual cross-stage fate across all 4 narrative outcomes:
 * CHAMPION (夺冠) / QUALIFIED (晋级) / GROUP_OUT (小组出局/淘汰) / MISSED (无缘国际赛/季后赛).
 */
export function computeStageFate(s: CareerState): StageFateSummary | undefined {
  const uid = s.userTeamId;
  const team = uid ? s.teams[uid] : undefined;
  if (!uid || !team || s.phase === 'LOBBY' || s.phase === 'CHALLENGERS') return undefined;

  const yearRecord = s.championshipHistory.find((r) => r.seasonYear === s.seasonYear);

  // 1. Season completed or offseason -> check season championship / trophies / placement
  if (s.phase === 'COMPLETED' || s.historical?.dynasty?.offseason) {
    const isWorldsChamp =
      (yearRecord && yearRecord.championTeamId && clubKey(yearRecord.championTeamId) === clubKey(uid)) ||
      (s.championsShanghai?.championTeamId && clubKey(s.championsShanghai.championTeamId) === clubKey(uid));
    if (isWorldsChamp) {
      return {
        kind: 'CHAMPION',
        badge: '年度总冠军',
        headline: `${team.shortName} 加冕 ${s.seasonYear} 全球冠军赛总冠军！`,
        nextGoal: '前往赛季荣誉夜回顾夺冠之旅，并在休赛期规划卫冕阵容。',
      };
    }
    const trophies = yearRecord?.userSeasonTrophies ?? [];
    if (trophies.length > 0) {
      return {
        kind: 'CHAMPION',
        badge: '赛季夺冠',
        headline: `${team.shortName} 本季斩获冠军荣誉（最终定格：${yearRecord?.userPlacement ?? '赛季收官'}）。`,
        nextGoal: '打开赛季荣誉夜查看六维成长与获奖名单，准备新赛季续约。',
      };
    }
    const qualifiedWorlds = s.championsShanghai?.qualifiers.some((q) => clubKey(q.teamId) === clubKey(uid));
    if (qualifiedWorlds) {
      return {
        kind: 'GROUP_OUT',
        badge: '止步全球赛',
        headline: `${team.shortName} 晋级 ${s.seasonYear} 全球冠军赛但遗憾出局（${yearRecord?.userPlacement ?? '淘汰'}）。`,
        nextGoal: '复盘关键失利战报与成长曲线，针对短板在休赛期补强。',
      };
    }
    return {
      kind: 'MISSED',
      badge: '无缘全球赛',
      headline: `${team.shortName} 未能锁定 ${s.seasonYear} 全球冠军赛席位（${yearRecord?.userPlacement ?? '常规赛/季后赛止步'}）。`,
      nextGoal: '核对到期合同与预算，通过自由市场与青训重整下季阵容。',
    };
  }

  // 2. Active international tournament (Masters / Champions)
  if (s.phase === 'MASTERS_SANTIAGO' || s.phase === 'MASTERS_LONDON' || s.phase === 'CHAMPIONS_SHANGHAI') {
    const event =
      s.phase === 'MASTERS_SANTIAGO'
        ? s.mastersSantiago
        : s.phase === 'MASTERS_LONDON'
          ? s.mastersLondon
          : s.championsShanghai;
    const label = PHASE_NAMES[s.phase] ?? '国际赛';
    if (!event) return undefined;
    const inEvent =
      'qualifiers' in event
        ? event.qualifiers.some((q) => clubKey(q.teamId) === clubKey(uid))
        : event.topSeeds.some((q) => clubKey(q.teamId) === clubKey(uid)) ||
          Object.keys(event.swissRecords).some((id) => clubKey(id) === clubKey(uid));
    if (!inEvent) {
      return {
        kind: 'MISSED',
        badge: '无缘国际赛',
        headline: `${team.shortName} 无缘本次 ${label} 参赛席位。`,
        nextGoal: '可快进观摩强队交手，同时安排约练与转会筹备下一赛段。',
      };
    }
    if (event.championTeamId && clubKey(event.championTeamId) === clubKey(uid)) {
      return {
        kind: 'CHAMPION',
        badge: '国际赛夺冠',
        headline: `${team.shortName} 夺得 ${label} 冠军！`,
        nextGoal: '带着冠军势头与高额积分迈向下一阶段。',
      };
    }
    const all = matchesForPhase(s, s.phase, team.region);
    const hasPending = all.some((m) => m.status === 'PENDING' && (m.teamAId === uid || m.teamBId === uid));
    const userPlayed = all.filter((m) => m.status === 'COMPLETED' && (m.teamAId === uid || m.teamBId === uid));
    const eliminated = !hasPending && userPlayed.length > 0 && !event.championTeamId &&
      all.some((m) => m.status === 'PENDING' && m.teamAId && m.teamBId);
    if (eliminated) {
      return {
        kind: 'GROUP_OUT',
        badge: '小组/淘汰出局',
        headline: `${team.shortName} 已止步 ${label}（本阶段 ${userPlayed.filter((m) => m.winnerId === uid).length} 胜 ${userPlayed.filter((m) => m.winnerId !== uid).length} 负）。`,
        nextGoal: '复盘本阶段失利地图，整理阵容迎战下阶段联赛。',
      };
    }
    return {
      kind: 'QUALIFIED',
      badge: '晋级出征',
      headline: `${team.shortName} 已晋级并正在征战 ${label}。`,
      nextGoal: '打好每一轮国际对决，争取冠军赛积分与奖杯。',
    };
  }

  // 3. Regional playoffs
  if (s.phase === 'STAGE_1_PLAYOFFS' || s.phase === 'STAGE_2_PLAYOFFS') {
    const label = PHASE_NAMES[s.phase] ?? '赛区季后赛';
    const matches = matchesForPhase(s, s.phase, team.region);
    const inPlayoffs = matches.some((m) => m.teamAId === uid || m.teamBId === uid);
    if (!inPlayoffs) {
      return {
        kind: 'MISSED',
        badge: '无缘季后赛',
        headline: `${team.shortName} 未能晋级 ${label}。`,
        nextGoal: '总结常规赛弱图并利用休整期补强，准备下一赛段反扑。',
      };
    }
    const wonFinal = matches.some((m) => m.status === 'COMPLETED' && m.bracketSlot === 'GF' && m.winnerId === uid);
    if (wonFinal) {
      return {
        kind: 'CHAMPION',
        badge: '赛区夺冠',
        headline: `${team.shortName} 捧起 ${label} 赛区冠军！`,
        nextGoal: '锁定头号种子出征国际赛舞台。',
      };
    }
    return {
      kind: 'QUALIFIED',
      badge: '晋级季后赛',
      headline: `${team.shortName} 已晋级 ${label}，正在争夺国际赛门票。`,
      nextGoal: '把握每场淘汰轮 BP 与暂停调整，冲击赛区决赛。',
    };
  }

  // 4. Regular season after previous trophy/stage
  const wonPrevMasters =
    (s.phase === 'STAGE_1_REGULAR' && s.mastersSantiago?.championTeamId && clubKey(s.mastersSantiago.championTeamId) === clubKey(uid)) ||
    (s.phase === 'STAGE_2_REGULAR' && s.mastersLondon?.championTeamId && clubKey(s.mastersLondon.championTeamId) === clubKey(uid));
  if (wonPrevMasters) {
    return {
      kind: 'CHAMPION',
      badge: '卫冕出征',
      headline: `${team.shortName} 携大师赛冠军余威进入 ${PHASE_NAMES[s.phase] ?? '常规赛'}。`,
      nextGoal: '稳居小组前 4 锁定季后赛席位，冲击年度全球赛。',
    };
  }

  return undefined;
}

/**
 * Ensures the user team's own fate, honors, rivalries, and match news always outrank
 * other clubs' routine transfer wire chatter in the headline reel.
 */
export function prioritizeHeadlines(
  entries: readonly LeagueNewsItem[],
  userTeamId: string | null,
  seenIds: readonly string[],
  limit = 5,
): LeagueNewsItem[] {
  if (!entries.length) return [];
  const mineKey = userTeamId ? clubKey(userTeamId) : null;
  const isMine = (item: LeagueNewsItem) =>
    mineKey !== null && item.teamIds.some((id) => clubKey(id) === mineKey);

  const score = (item: LeagueNewsItem, idx: number): number => {
    let s = 0;
    const mine = isMine(item);
    const unread = !seenIds.includes(item.id);
    if (mine) s += 100;
    if (mine && unread) s += 40;
    if (mine && (item.kind === 'chronicle' || item.kind === 'honor' || item.kind === 'hall-of-fame' || item.kind === 'rivalry')) {
      s += 60;
    }
    if (!mine && item.category === 'transfer') {
      s -= 40;
    }
    // Preserve chronological recency within the same priority tier
    return s - idx * 0.1;
  };

  return entries
    .map((item, idx) => ({ item, score: score(item, idx) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((x) => x.item);
}
