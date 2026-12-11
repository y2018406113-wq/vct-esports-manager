import { useState } from 'react';
import { FastForward, Play, Radio, SkipForward, Trophy, Zap } from 'lucide-react';
import { REGIONS, REGION_IDS, REGIONS_BY_ID } from '../../data';
import { extractBracketTopPlacements, useCareerStore } from '../../store';
import type { RegionId, ScheduleMatch, Team } from '../../types';
import { BracketMatchCard } from './BracketMatchCard';
import { TeamBadge } from './TeamBadge';
import {
  CompletedStage,
  getKickoffRoundSections,
  getTeamStageRecord,
  isWaitingForKickoffByeOpponent,
  useScrollToTopOnStageChange,
} from './TournamentStagePresentation';

interface KickoffBracketPanelProps {
  onInspectTeam: (team: Team) => void;
  onWatchMatch?: (match: ScheduleMatch) => void;
  activeMatchId?: string | null;
  readOnly?: boolean;
}

export function KickoffBracketPanel({
  onInspectTeam,
  onWatchMatch,
  activeMatchId,
  readOnly = false,
}: KickoffBracketPanelProps) {
  const seasonYear = useCareerStore((s) => s.seasonYear);
  const historical = useCareerStore((s) => s.historical);
  const teams = useCareerStore((s) => s.teams);
  const userTeamId = useCareerStore((s) => s.userTeamId);
  const kickoffBrackets = useCareerStore((s) => s.kickoffBrackets);
  const simulateMatch = useCareerStore((s) => s.simulateMatch);
  const getNextUserMatch = useCareerStore((s) => s.getNextUserMatch);
  const simulateNextUserMatch = useCareerStore((s) => s.simulateNextUserMatch);
  const simulateCurrentRound = useCareerStore((s) => s.simulateCurrentRound);
  const skipNonUserRegionMatches = useCareerStore((s) => s.skipNonUserRegionMatches);
  const simulateCurrentStage = useCareerStore((s) => s.simulateCurrentStage);

  const userRegion: RegionId =
    (userTeamId && teams[userTeamId]?.region) || 'CN';
  const [selectedRegion, setSelectedRegion] = useState<RegionId>(userRegion);

  const regionMatches = kickoffBrackets?.[selectedRegion] ?? [];
  const { active, upcoming, history } = getKickoffRoundSections(regionMatches);
  useScrollToTopOnStageChange(
    selectedRegion,
    readOnly || !kickoffBrackets ? null : active ? String(active.round) : upcoming.length === 0 ? 'completed' : 'waiting',
  );

  if (!kickoffBrackets) return null;
  const triple = historical?.year === 2026;
  const bangkok = historical?.year === 2025;
  const placements = extractBracketTopPlacements(regionMatches);
  const totalCompleted = REGION_IDS.reduce(
    (sum, r) => sum + kickoffBrackets[r].filter((m) => m.status === 'COMPLETED').length,
    0,
  );
  const totalMatches = REGION_IDS.reduce(
    (sum, r) => sum + kickoffBrackets[r].length,
    0,
  );
  const nextUserMatch = !readOnly ? getNextUserMatch() : null;
  const waitingForByeOpponent = historical && !readOnly && !nextUserMatch &&
    isWaitingForKickoffByeOpponent(kickoffBrackets[userRegion], userTeamId);
  const opponentId = nextUserMatch && (nextUserMatch.teamAId === userTeamId ? nextUserMatch.teamBId : nextUserMatch.teamAId);
  const opponent = opponentId ? teams[opponentId] : undefined;
  const hasOtherRegionsPending = REGION_IDS.some(
    (r) =>
      r !== userRegion &&
      kickoffBrackets[r].some((m) => m.status === 'PENDING'),
  );

  const renderMatches = (matches: ScheduleMatch[]) => (
    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
      {matches.map((match) => (
        <BracketMatchCard
          key={match.id}
          match={match}
          teams={teams}
          userTeamId={userTeamId}
          activeMatchId={activeMatchId}
          onSimulate={(id) => !readOnly && simulateMatch(id)}
          onInspectTeam={onInspectTeam}
          onWatchMatch={readOnly ? undefined : onWatchMatch}
          locked={readOnly}
          labelOverride={triple ? `${match.bracketSide === 'UPPER' ? '胜者组' : match.bracketSide === 'MIDDLE' ? '中组' : '败者组'} · M${match.id.split('-m').at(-1)}${match.bestOf === 5 ? ' 决赛' : ''}` : undefined}
          championLabel={`${REGIONS_BY_ID[selectedRegion].shortName} 启点赛冠军`}
        />
      ))}
    </div>
  );

  return (
    <div className="space-y-5">
      {/* Control Header */}
      <div className="circuit-panel flex flex-wrap items-center justify-between gap-4 p-5">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Trophy className="h-4 w-4 text-[#FF4655]" />
            <h3 className="text-base font-black text-white">
              VCT {seasonYear} 赛区启点赛 · {triple ? '三败' : '双败'}
            </h3>
            <span className="rounded bg-white/10 px-2 py-0.5 font-mono text-xs font-bold text-[#00E5CC] tabular-nums">
              {totalCompleted} / {totalMatches} 场已完成
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-400">
            {triple
              ? '前三号种子由胜者组、中组、败者组的 BO5 决赛胜者依次取得，直通圣地亚哥大师赛。'
              : bangkok
                ? '各赛区 12 队双败，败者组决赛和总决赛为 BO5，冠亚军晋级曼谷大师赛。'
                : '各赛区前 4 种子首轮轮空，12 队双败角逐前 3 名直通圣地亚哥大师赛，启点赛积分 +4 / +3 / +2 / +1。'}
          </p>
          {historical && <p className="mt-1 text-xs text-slate-400">
            本档生成签表及赛果。首轮轮空按上季冠军赛席位安排，签位顺序简化。
            {triple && selectedRegion === 'EMEA' ? 'ULF 缺可用阵容，按 11 队实装。Eternal Fire 自常规赛起参加。' : ''}
          </p>}
          {waitingForByeOpponent && <p className="mt-2 text-sm text-slate-200">
            我队首轮轮空，对手待定。点击「推进当前轮次」推进。
          </p>}
          {historical && nextUserMatch && opponent && <p className="mt-2 text-sm font-semibold text-slate-200">
            我队下一场对阵 {opponent.shortName} · BO{nextUserMatch.bestOf}
          </p>}
        </div>

        {!readOnly && (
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
              <span>一键完成启点赛</span>
            </button>
          </div>
        )}
      </div>

      {/* Region Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {REGIONS.map((region) => {
            const active = selectedRegion === region.id;
            const regMatches = kickoffBrackets[region.id];
            const done = regMatches.filter((m) => m.status === 'COMPLETED').length;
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
                  ({done}/{regMatches.length})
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

        {/* Selected Region Masters Santiago Top 3 Slots */}
        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              { label: bangkok ? '#1 曼谷' : '#1 (+4分)', teamId: placements.first },
              { label: bangkok ? '#2 曼谷' : '#2 (+3分)', teamId: placements.second },
              { label: '#3 (+2分)', teamId: placements.third },
            ] as const
          ).slice(0, bangkok ? 2 : 3).map((slot, idx) => {
            const team = slot.teamId ? teams[slot.teamId] : undefined;
            return (
              <div
                key={`ko-qual-${idx}`}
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

      {active && (
        <section className="space-y-3 rounded-2xl border border-[#00E5CC]/20 bg-[#0D141D] p-4 sm:p-5">
          <h4 className="text-xs font-black text-[#00E5CC]">
            正在进行 · 第 {active.round} 轮（{active.completed}/{active.matches.length} 场）
          </h4>
          {renderMatches(active.matches)}
        </section>
      )}
      {upcoming.length > 0 && (
        <section className="space-y-4 rounded-2xl border border-white/10 bg-[#10161F] p-4 sm:p-5">
          <h4 className="text-xs font-black text-slate-300">后续轮次</h4>
          {upcoming.map(({ round, matches }) => (
            <div key={round} className="space-y-2">
              <h5 className="text-xs font-bold text-slate-400">第 {round} 轮</h5>
              {renderMatches(matches)}
            </div>
          ))}
        </section>
      )}
      {history.map(({ round, matches, completed }) => {
        const roundRecord = [`${completed}/${matches.length} 场`, getTeamStageRecord(matches, userTeamId)]
          .filter(Boolean).join(' · ');
        return (
          <CompletedStage key={`${selectedRegion}:${round}`} title={`第 ${round} 轮 · 已结束`} record={roundRecord}>
            {renderMatches(matches)}
          </CompletedStage>
        );
      })}
    </div>
  );
}
