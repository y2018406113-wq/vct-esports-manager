import { useState } from 'react';
import { FastForward, Lock, Play, Radio, SkipForward, Trophy, Zap } from 'lucide-react';
import { REGIONS, REGION_IDS, REGIONS_BY_ID } from '../../data';
import { internationalVenue } from '../../data/eras/internationalVenues';
import {
  extractBracketTopPlacements,
  isDoubleEliminationBracket,
  isKickoff12Bracket,
  useCareerStore,
} from '../../store';
import type { RegionId, ScheduleMatch, Team } from '../../types';
import { DoubleElim8View, DoubleElim12View } from './BracketMatchCard';
import { TeamBadge } from './TeamBadge';

interface PlayoffsBracketPanelProps {
  stageType?: 'STAGE_1_PLAYOFFS' | 'STAGE_2_PLAYOFFS';
  bracketsOverride?: Record<RegionId, ScheduleMatch[]> | null;
  readOnly?: boolean;
  onInspectTeam: (team: Team) => void;
  onGoToRegular: () => void;
  onWatchMatch?: (match: ScheduleMatch) => void;
  activeMatchId?: string | null;
}

export function PlayoffsBracketPanel({
  stageType = 'STAGE_1_PLAYOFFS',
  bracketsOverride,
  readOnly = false,
  onInspectTeam,
  onGoToRegular,
  onWatchMatch,
  activeMatchId,
}: PlayoffsBracketPanelProps) {
  const seasonYear = useCareerStore((s) => s.seasonYear);
  const historicalYear = useCareerStore((s) => s.historical?.year);
  const cups2027=useCareerStore(s=>s.historical?.format==='cups-2027');
  const legacyTwo = useCareerStore(s => s.championsShanghai?.qualifiers.some(q =>
    q.seed === 3 && q.method === 'CHAMPIONSHIP_POINTS'));
  const teams = useCareerStore((s) => s.teams);
  const userTeamId = useCareerStore((s) => s.userTeamId);
  const stage1Playoffs = useCareerStore((s) => s.stage1Playoffs);
  const stage2Playoffs = useCareerStore((s) => s.stage2Playoffs);
  const simulateMatch = useCareerStore((s) => s.simulateMatch);
  const getNextUserMatch = useCareerStore((s) => s.getNextUserMatch);
  const simulateNextUserMatch = useCareerStore((s) => s.simulateNextUserMatch);
  const simulateCurrentRound = useCareerStore((s) => s.simulateCurrentRound);
  const skipNonUserRegionMatches = useCareerStore((s) => s.skipNonUserRegionMatches);
  const simulateCurrentStage = useCareerStore((s) => s.simulateCurrentStage);

  const userRegion: RegionId =
    (userTeamId && teams[userTeamId]?.region) || 'CN';
  const [selectedRegion, setSelectedRegion] = useState<RegionId>(userRegion);

  const regionalBrackets =
    bracketsOverride !== undefined
      ? bracketsOverride
      : stageType === 'STAGE_2_PLAYOFFS'
        ? stage2Playoffs
        : stage1Playoffs;

  if (!regionalBrackets) {
    return (
      <div className="flex flex-col items-center justify-center rounded-2xl border border-white/10 bg-[#10161F] px-6 py-16 text-center">
        <div className="flex h-14 w-14 items-center justify-center rounded-full border border-white/15 bg-white/5 text-slate-400">
          <Lock className="h-6 w-6" />
        </div>
        <h3 className="mt-4 text-lg font-black text-white">
          {seasonYear} {stageType === 'STAGE_2_PLAYOFFS' ? '第二赛段' : '第一赛段'} 赛区季后赛尚未解锁
        </h3>
        <p className="mt-2 max-w-md text-xs leading-relaxed text-slate-400">
          请先完成当前赛段全部 120 场常规赛（Alpha/Omega 5 周单循环），系统将自动提取各赛区 Alpha 前 4 与 Omega 前 4 共 8 支战队生成 14 场双败季后赛。
        </p>
        <button
          type="button"
          onClick={onGoToRegular}
          className="mt-5 rounded-lg bg-[#FF4655] px-4 py-2 text-xs font-bold text-white hover:bg-[#ff5c69]"
        >
          返回常规赛面板
        </button>
      </div>
    );
  }

  const regionMatches = regionalBrackets[selectedRegion] ?? [];
  if (!isDoubleEliminationBracket(regionMatches) && !(cups2027&&isKickoff12Bracket(regionMatches))) {
    return (
      <div className="flex flex-col items-center justify-center rounded-2xl border border-amber-500/30 bg-[#10161F] px-6 py-12 text-center">
        <h3 className="text-base font-black text-amber-300">
          赛区季后赛对阵数据未就绪
        </h3>
        <button
          type="button"
          onClick={onGoToRegular}
          className="mt-4 rounded-lg bg-[#FF4655] px-4 py-2 text-xs font-bold text-white"
        >
          返回常规赛面板
        </button>
      </div>
    );
  }

  const isStage2 = stageType === 'STAGE_2_PLAYOFFS';
  const mastersCity = internationalVenue(seasonYear,'MASTERS_LONDON',cups2027).city;
  const championsCity = internationalVenue(seasonYear,'CHAMPIONS_SHANGHAI',cups2027).city;
  const totalCompleted = REGION_IDS.reduce(
    (sum, r) =>
      sum + regionalBrackets[r].filter((m) => m.status === 'COMPLETED').length,
    0,
  );
  const totalMatches = REGION_IDS.reduce(
    (sum, r) => sum + regionalBrackets[r].length,
    0,
  );

  const placements = extractBracketTopPlacements(regionMatches);
  const nextUserMatch = !readOnly ? getNextUserMatch() : null;
  const userQualified = regionalBrackets[userRegion].some((m) => m.teamAId === userTeamId || m.teamBId === userTeamId);
  const groupSeeds = regionMatches.length === 12;
  const BracketView=cups2027?DoubleElim12View:DoubleElim8View;
  const hasOtherRegionsPending = REGION_IDS.some(
    (r) =>
      r !== userRegion &&
      regionalBrackets[r].some((m) => m.status === 'PENDING'),
  );

  return (
    <div className="space-y-5">
      {/* Control Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-white/10 bg-[#10161F] p-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Trophy className="h-4 w-4 text-amber-400" />
            <h3 className="text-sm font-black text-white">
              VCT {seasonYear} {cups2027?(isStage2?'Cup 2 第二杯赛':'Cup 1 第一杯赛'):(isStage2 ? '第二赛段 Stage 2' : '第一赛段 Stage 1')} {cups2027?'12 队双败':'赛区 8 强季后赛'}
            </h3>
            <span className="rounded bg-white/10 px-2 py-0.5 font-mono text-xs font-bold text-[#00E5CC] tabular-nums">
              {totalCompleted} / {totalMatches} 场已完成
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-400">
            {cups2027?(isStage2?`前二直通${championsCity}，其余积分前二晋级。`:`前 4 种子轮空，前三晋级${mastersCity}大师赛。`):historicalYear
              ? `本档常规赛生成签表，赛果来自游玩或模拟。两组各取前四。${groupSeeds ? '小组第一轮空，第二、第三名交叉对阵，小组第四从败者组打起。' : '八队从胜者组打起。'}`
              : isStage2
              ? legacyTwo ? '旧档：冠亚军直通，另取未直通队伍中全年积分前两名。'
              : `各赛区前三直通「${championsCity}全球冠军赛」，其余队伍中全年积分最高者递补 · 积分：+8 / +6 / +5 / +4`
              : `各赛区前 3 名晋级「${mastersCity}大师赛」 · 积分：+6 / +4 / +3 / +2`}
          </p>
          {historicalYear && !userQualified && <p className="mt-1 text-xs text-amber-300">我队未晋级，可观赛或快速模拟。</p>}
        </div>

        {!readOnly && totalCompleted < totalMatches && (
          <div className="flex flex-wrap items-center gap-2">
            {nextUserMatch && onWatchMatch && (
              <button
                type="button"
                onClick={() => onWatchMatch(nextUserMatch)}
                data-testid={
                  activeMatchId === nextUserMatch.id
                    ? `resume-match-btn-${nextUserMatch.id}`
                    : `watch-match-btn-${nextUserMatch.id}`
                }
                className="flex items-center gap-1.5 rounded-lg bg-[#00E5CC] px-3.5 py-2 text-xs font-black text-[#080C12] hover:brightness-110"
              >
                <Radio className="h-3.5 w-3.5" />
                <span>
                  {activeMatchId === nextUserMatch.id ? '返回观赛' : '进入我队下场直播'}
                </span>
              </button>
            )}
            <button
              type="button"
              disabled={!nextUserMatch}
              onClick={() => simulateNextUserMatch()}
              className="flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-xs font-bold text-white hover:bg-white/10 disabled:opacity-45"
            >
              <Play className="h-3.5 w-3.5 text-[#00E5CC]" />
              <span>模拟我队下场</span>
            </button>
            {hasOtherRegionsPending && (
              <button
                type="button"
                onClick={() => skipNonUserRegionMatches()}
                className="flex items-center gap-1.5 rounded-lg border border-amber-400/40 bg-amber-500/15 px-3 py-2 text-xs font-bold text-amber-200 hover:bg-amber-500/25"
              >
                <Zap className="h-3.5 w-3.5" />
                <span>跳过非己方赛区</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => simulateCurrentRound()}
              className="flex items-center gap-1.5 rounded-lg border border-[#00E5CC]/40 bg-[#00E5CC]/15 px-3 py-2 text-xs font-bold text-[#00E5CC] hover:bg-[#00E5CC]/25"
            >
              <SkipForward className="h-3.5 w-3.5" />
              <span>推进当前轮次</span>
            </button>
            <button
              type="button"
              onClick={() => simulateCurrentStage()}
              className="flex items-center gap-1.5 rounded-lg bg-[#FF4655] px-4 py-2 text-xs font-black text-white shadow shadow-[#FF4655]/25 hover:bg-[#ff5c69]"
            >
              <FastForward className="h-3.5 w-3.5" />
              <span>一键完成赛区季后赛</span>
            </button>
          </div>
        )}
      </div>

      {/* Region Tabs & Qualification Summary */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {REGIONS.map((region) => {
            const active = selectedRegion === region.id;
            const matches = regionalBrackets[region.id];
            const done = matches.filter((m) => m.status === 'COMPLETED').length;
            return (
              <button
                key={region.id}
                type="button"
                onClick={() => setSelectedRegion(region.id)}
                className={`flex items-center gap-2 rounded-lg border px-4 py-2 text-xs font-bold transition ${
                  active
                    ? 'bg-white/10 text-white'
                    : 'border-white/10 bg-[#10161F] text-slate-400 hover:text-white'
                }`}
                style={active ? { borderColor: region.themeColor } : undefined}
              >
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: region.themeColor }}
                />
                <span>{region.nameZh}</span>
                <span className="font-mono text-[10px] text-slate-400">
                  ({done}/{matches.length})
                </span>
                {region.id === userRegion && (
                  <span className="rounded bg-[#FF4655] px-1.5 py-0.2 text-[9px] text-white">
                    我队赛区
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              {
                label: historicalYear ? '#1 冠军' : isStage2 ? '#1 直通 (+8分)' : `#1 ${mastersCity} (+6分)`,
                teamId: placements.first,
              },
              {
                label: historicalYear ? '#2 亚军' : isStage2 ? '#2 直通 (+6分)' : `#2 ${mastersCity} (+4分)`,
                teamId: placements.second,
              },
              {
                label: historicalYear ? '#3 季军' : isStage2 ? (legacyTwo ? '#3 (+5分)' : '#3 直通 (+5分)') : `#3 ${mastersCity} (+3分)`,
                teamId: placements.third,
              },
            ] as const
          ).map((slot, idx) => {
            const team = slot.teamId ? teams[slot.teamId] : undefined;
            return (
              <div
                key={`po-qual-${idx}`}
                className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-black/35 px-2.5 py-1 text-[11px]"
              >
                <span className="font-mono font-bold text-amber-300">{slot.label}</span>
                {team ? (
                  <button
                    type="button"
                    onClick={() => onInspectTeam(team)}
                    className="flex items-center gap-1 font-black text-white hover:underline"
                  >
                    <TeamBadge team={team} size="sm" />
                    <span>{team.shortName}</span>
                  </button>
                ) : (
                  <span className="text-slate-500">待定</span>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* 8-Team Double Elimination Bracket */}
      <BracketView
        matches={regionMatches}
        teams={teams}
        userTeamId={userTeamId}
        activeMatchId={activeMatchId}
        onSimulate={(id) => !readOnly && simulateMatch(id)}
        onInspectTeam={onInspectTeam}
        onWatchMatch={readOnly ? undefined : onWatchMatch}
        championLabel={`${REGIONS_BY_ID[selectedRegion].shortName} ${isStage2 ? 'Stage 2' : 'Stage 1'} 冠军`}
      />
    </div>
  );
}
