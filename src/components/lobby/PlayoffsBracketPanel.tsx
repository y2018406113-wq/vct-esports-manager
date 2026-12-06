import { motion } from 'framer-motion';
import {
  ArrowRightCircle,
  Crown,
  FastForward,
  Lock,
  Play,
  Radio,
  ShieldCheck,
  SkipForward,
  Trophy,
} from 'lucide-react';
import { MAPS_BY_ID, REGIONS_BY_ID } from '../../data';
import { isDoubleEliminationBracket, useCareerStore } from '../../store';
import type { BracketSlotId, ScheduleMatch, Team } from '../../types';
import { TeamBadge } from './TeamBadge';

interface PlayoffsBracketPanelProps {
  onInspectTeam: (team: Team) => void;
  onGoToRegular: () => void;
  onStartNextSeason?: () => void;
  onWatchMatch?: (match: ScheduleMatch) => void;
  activeMatchId?: string | null;
}

const SLOT_LABELS: Record<
  BracketSlotId,
  { title: string; winHint: string; loseHint: string }
> = {
  UB_QF1: { title: 'UB QF1', winHint: '胜者 → UB SF1', loseHint: '败者 → LB R1' },
  UB_QF2: { title: 'UB QF2', winHint: '胜者 → UB SF1', loseHint: '败者 → LB R1' },
  UB_QF3: { title: 'UB QF3', winHint: '胜者 → UB SF2', loseHint: '败者 → LB R1' },
  UB_QF4: { title: 'UB QF4', winHint: '胜者 → UB SF2', loseHint: '败者 → LB R1' },
  UB_SF1: { title: 'UB SF1', winHint: '胜者 → UB Final', loseHint: '败者交叉 → LB QF2' },
  UB_SF2: { title: 'UB SF2', winHint: '胜者 → UB Final', loseHint: '败者交叉 → LB QF1' },
  UB_F: { title: 'UB Final', winHint: '直通总决赛(BP优先)', loseHint: '败者 → LB Final' },
  LB_R1_1: { title: 'LB R1-1', winHint: '胜者 → LB QF1', loseHint: '淘汰 (7–8名)' },
  LB_R1_2: { title: 'LB R1-2', winHint: '胜者 → LB QF2', loseHint: '淘汰 (7–8名)' },
  LB_QF1: { title: 'LB QF1', winHint: '胜者 → LB SF', loseHint: '淘汰 (5–6名)' },
  LB_QF2: { title: 'LB QF2', winHint: '胜者 → LB SF', loseHint: '淘汰 (5–6名)' },
  LB_SF: { title: 'LB SF', winHint: '胜者 → LB Final', loseHint: '淘汰 (第4名)' },
  LB_F: { title: 'LB Final', winHint: '胜者 → Grand Final', loseHint: '季军 (第3名)' },
  GF: { title: 'Grand Final', winHint: '世界总冠军', loseHint: '亚军 (第2名)' },
};

function BracketMatchCard({
  match,
  teams,
  userTeamId,
  activeMatchId,
  onSimulate,
  onInspectTeam,
  onWatchMatch,
  seasonYear,
}: {
  match: ScheduleMatch;
  teams: Record<string, Team>;
  userTeamId: string | null;
  activeMatchId?: string | null;
  onSimulate: (matchId: string) => void;
  onInspectTeam: (team: Team) => void;
  onWatchMatch?: (match: ScheduleMatch) => void;
  seasonYear: number;
}) {
  const teamA = match.teamAId ? teams[match.teamAId] : undefined;
  const teamB = match.teamBId ? teams[match.teamBId] : undefined;
  const canSimulate =
    match.status === 'PENDING' && teamA !== undefined && teamB !== undefined;
  const isActiveLive = activeMatchId === match.id;
  const meta = match.bracketSlot ? SLOT_LABELS[match.bracketSlot] : undefined;
  const isLowerElimination = match.bracketSide === 'LOWER';
  const isGrandFinal = match.bracketSlot === 'GF';

  const renderSlot = (
    team: Team | undefined,
    mapsWon: number,
    seedLabel: string | undefined,
    isUpperAdvantageSlot: boolean,
  ) => {
    const isWinner = team !== undefined && match.winnerId === team.id;
    const isLoser =
      team !== undefined && match.status === 'COMPLETED' && match.winnerId !== team.id;
    const isUser = team !== undefined && team.id === userTeamId;

    return (
      <div
        onClick={() => team && onInspectTeam(team)}
        className={`flex items-center justify-between gap-2 rounded px-2.5 py-2 transition ${
          team ? 'cursor-pointer hover:bg-white/5' : ''
        } ${isWinner ? 'bg-[#00E5CC]/12' : ''} ${
          isLoser && isLowerElimination ? 'opacity-60' : ''
        } ${isUser ? 'ring-1 ring-[#FF4655]/70' : ''}`}
      >
        <div className="flex min-w-0 items-center gap-2">
          {team ? (
            <TeamBadge team={team} size="sm" />
          ) : (
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded border border-dashed border-white/15 bg-black/25 text-[10px] text-slate-500">
              TBD
            </div>
          )}
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1">
              <span
                className={`truncate text-xs font-black ${
                  isLoser ? 'text-slate-400 line-through decoration-slate-600' : 'text-white'
                }`}
              >
                {team ? team.shortName : '待定'}
              </span>
              {team && (
                <span
                  className="rounded px-1 py-0.5 text-[9px] font-bold"
                  style={{
                    backgroundColor: `${REGIONS_BY_ID[team.region].themeColor}22`,
                    color: REGIONS_BY_ID[team.region].themeColor,
                  }}
                >
                  {REGIONS_BY_ID[team.region].shortName}
                </span>
              )}
              {isUpperAdvantageSlot && (
                <span className="inline-flex items-center gap-0.5 rounded bg-amber-400/20 px-1 py-0.5 text-[9px] font-bold text-amber-300">
                  <ShieldCheck className="h-2.5 w-2.5" />
                  <span>BP优先</span>
                </span>
              )}
            </div>
            {seedLabel && (
              <div className="truncate text-[10px] text-slate-400">{seedLabel}</div>
            )}
          </div>
        </div>

        <span
          className={`font-mono text-sm font-black tabular-nums ${
            isWinner ? 'text-[#00E5CC]' : 'text-slate-400'
          }`}
        >
          {match.status === 'COMPLETED' ? mapsWon : '-'}
        </span>
      </div>
    );
  };

  return (
    <div
      className={`rounded-xl border p-3 shadow-lg transition ${
        isActiveLive
          ? 'border-[#00E5CC] bg-[#0D1E26] ring-1 ring-[#00E5CC]/50'
          : isGrandFinal
            ? 'border-amber-400/45 bg-gradient-to-b from-[#1A1610] to-[#10161F]'
            : match.bracketSide === 'LOWER'
              ? 'border-rose-500/20 bg-[#12141C]'
              : 'border-white/12 bg-[#10161F]'
      }`}
    >
      <div className="mb-2 flex flex-wrap items-center justify-between gap-1.5 text-[10px] font-bold tracking-wider uppercase">
        <div className="flex items-center gap-1.5">
          <span
            className={
              isGrandFinal
                ? 'text-amber-300'
                : match.bracketSide === 'LOWER'
                  ? 'text-rose-300'
                  : 'text-[#00E5CC]'
            }
          >
            {meta?.title ?? match.bracketSlot}
          </span>
          <span
            className={`rounded px-1 py-0.5 text-[9px] ${
              match.bestOf === 5
                ? 'bg-amber-400/20 text-amber-300'
                : 'bg-white/10 text-slate-300'
            }`}
          >
            BO{match.bestOf}
          </span>
          {isActiveLive && (
            <span className="rounded bg-[#00E5CC] px-1 py-0.5 text-[9px] text-[#080C12]">
              LIVE
            </span>
          )}
        </div>

        {canSimulate ? (
          <div className="flex items-center gap-1">
            {onWatchMatch && (
              <button
                type="button"
                onClick={() => onWatchMatch(match)}
                className="inline-flex items-center gap-1 rounded bg-[#00E5CC] px-2 py-0.5 text-[10px] font-black text-[#080C12] hover:brightness-110"
              >
                <Radio className="h-2.5 w-2.5" />
                <span>观赛</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => onSimulate(match.id)}
              className="inline-flex items-center gap-1 rounded bg-[#FF4655] px-2 py-0.5 text-[10px] font-bold text-white hover:bg-[#ff5c69]"
            >
              <Play className="h-2.5 w-2.5 fill-current" />
              <span>模拟</span>
            </button>
          </div>
        ) : match.status === 'COMPLETED' ? (
          <span className="text-[#00E5CC]">已完赛</span>
        ) : (
          <span className="text-slate-500">待晋级</span>
        )}
      </div>

      <div className="space-y-1">
        {renderSlot(
          teamA,
          match.teamAMapsWon,
          match.teamASeedLabel,
          Boolean(match.upperBracketAdvantage),
        )}
        <div className="border-t border-white/5" />
        {renderSlot(teamB, match.teamBMapsWon, match.teamBSeedLabel, false)}
      </div>

      {meta && (
        <div className="mt-2 flex items-center justify-between border-t border-white/5 pt-1.5 text-[10px] text-slate-400">
          <span className="text-[#00E5CC]/90">
            {isGrandFinal ? `${seasonYear} 世界冠军` : meta.winHint}
          </span>
          <span className={isLowerElimination ? 'text-rose-300/80' : 'text-amber-300/80'}>
            {meta.loseHint}
          </span>
        </div>
      )}

      {match.mapResults.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1 border-t border-white/5 pt-2">
          {match.mapResults.map((mr, i) => (
            <span
              key={`${match.id}-pm-${i}`}
              className="rounded bg-black/35 px-1.5 py-0.5 font-mono text-[9px] text-slate-300 tabular-nums"
            >
              {MAPS_BY_ID[mr.mapId].nameZh} {mr.teamAScore}-{mr.teamBScore}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

export function PlayoffsBracketPanel({
  onInspectTeam,
  onGoToRegular,
  onStartNextSeason,
  onWatchMatch,
  activeMatchId,
}: PlayoffsBracketPanelProps) {
  const seasonYear = useCareerStore((s) => s.seasonYear);
  const teams = useCareerStore((s) => s.teams);
  const userTeamId = useCareerStore((s) => s.userTeamId);
  const playoffsBracket = useCareerStore((s) => s.playoffsBracket);
  const championTeamId = useCareerStore((s) => s.championTeamId);
  const championshipHistory = useCareerStore((s) => s.championshipHistory);
  const simulateMatch = useCareerStore((s) => s.simulateMatch);
  const simulateNextPlayoffMatch = useCareerStore((s) => s.simulateNextPlayoffMatch);
  const simulateCurrentPlayoffRound = useCareerStore(
    (s) => s.simulateCurrentPlayoffRound,
  );
  const simulateAllPlayoffs = useCareerStore((s) => s.simulateAllPlayoffs);
  const startNextSeason = useCareerStore((s) => s.startNextSeason);

  if (playoffsBracket.length === 0) {
    return (
      <div className="space-y-6">
        <div className="flex flex-col items-center justify-center rounded-2xl border border-white/10 bg-[#10161F] px-6 py-16 text-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-full border border-white/15 bg-white/5 text-slate-400">
            <Lock className="h-6 w-6" />
          </div>
          <h3 className="mt-4 text-lg font-black text-white">
            {seasonYear} 世界赛 8 强双败淘汰赛尚未解锁
          </h3>
          <p className="mt-2 max-w-md text-xs leading-relaxed text-slate-400">
            请先完成四大赛区全部 120 场常规赛（Alpha/Omega 5 周单循环），系统将自动提取
            CN、Pacific、Americas、EMEA 各赛区 Alpha #1 与 Omega #1 共 8 支战队生成 14
            场双败淘汰对阵图。
          </p>
          <button
            type="button"
            onClick={onGoToRegular}
            className="mt-5 rounded-lg bg-[#FF4655] px-4 py-2 text-xs font-bold text-white hover:bg-[#ff5c69]"
          >
            返回常规赛面板
          </button>
        </div>

        {championshipHistory.length > 0 && (
          <section className="rounded-xl border border-amber-400/20 bg-[#10161F] p-4">
            <div className="mb-3 flex items-center gap-2 text-xs font-black tracking-wider text-amber-300 uppercase">
              <Crown className="h-4 w-4" />
              <span>生涯世界冠军历史荣誉 ({championshipHistory.length})</span>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {championshipHistory.map((rec) => {
                const champTeam = teams[rec.championTeamId];
                return (
                  <div
                    key={rec.seasonYear}
                    className="flex items-center gap-3 rounded-lg border border-white/10 bg-black/30 p-3"
                  >
                    {champTeam && <TeamBadge team={champTeam} size="sm" />}
                    <div>
                      <div className="font-mono text-xs font-black text-amber-300">
                        {rec.seasonYear} VCT CHAMPION
                      </div>
                      <div className="text-sm font-black text-white">
                        {rec.championName}
                      </div>
                      <div className="text-[10px] text-slate-400">
                        我队成绩: {rec.userPlacement}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}
      </div>
    );
  }

  if (!isDoubleEliminationBracket(playoffsBracket)) {
    return (
      <div className="flex flex-col items-center justify-center rounded-2xl border border-amber-500/30 bg-[#10161F] px-6 py-12 text-center">
        <h3 className="text-base font-black text-amber-300">
          当前淘汰赛结构需要刷新以适配 8 强双败赛制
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

  const slotMap = new Map<BracketSlotId, ScheduleMatch>();
  for (const m of playoffsBracket) {
    if (m.bracketSlot) slotMap.set(m.bracketSlot, m);
  }

  const ubQfMatches = (['UB_QF1', 'UB_QF2', 'UB_QF3', 'UB_QF4'] as const)
    .map((s) => slotMap.get(s))
    .filter((m): m is ScheduleMatch => Boolean(m));
  const ubSfMatches = (['UB_SF1', 'UB_SF2'] as const)
    .map((s) => slotMap.get(s))
    .filter((m): m is ScheduleMatch => Boolean(m));
  const ubFinal = slotMap.get('UB_F');

  const lbR1Matches = (['LB_R1_1', 'LB_R1_2'] as const)
    .map((s) => slotMap.get(s))
    .filter((m): m is ScheduleMatch => Boolean(m));
  const lbQfMatches = (['LB_QF1', 'LB_QF2'] as const)
    .map((s) => slotMap.get(s))
    .filter((m): m is ScheduleMatch => Boolean(m));
  const lbSf = slotMap.get('LB_SF');
  const lbFinal = slotMap.get('LB_F');
  const grandFinal = slotMap.get('GF');

  const completedPlayoffs = playoffsBracket.filter((m) => m.status === 'COMPLETED').length;
  const readyMatches = playoffsBracket.filter(
    (m) => m.status === 'PENDING' && m.teamAId !== null && m.teamBId !== null,
  );
  const currentRound =
    readyMatches.length > 0 ? Math.min(...readyMatches.map((m) => m.round)) : null;

  const championTeam = championTeamId ? teams[championTeamId] : undefined;
  const runnerUpId =
    grandFinal?.status === 'COMPLETED'
      ? grandFinal.loserId ??
        (grandFinal.winnerId === grandFinal.teamAId
          ? grandFinal.teamBId
          : grandFinal.teamAId)
      : null;
  const thirdPlaceId =
    lbFinal?.status === 'COMPLETED'
      ? lbFinal.loserId ??
        (lbFinal.winnerId === lbFinal.teamAId ? lbFinal.teamBId : lbFinal.teamAId)
      : null;

  const handleNextSeason = () => {
    startNextSeason();
    onStartNextSeason?.();
  };

  return (
    <div className="space-y-6">
      {/* Playoffs Header Controls */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-white/10 bg-[#10161F] p-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Trophy className="h-4 w-4 text-amber-400" />
            <h3 className="text-sm font-black text-white">
              VCT {seasonYear} 世界赛 8 强双败淘汰赛对阵图
            </h3>
            <span className="rounded bg-white/10 px-2 py-0.5 font-mono text-xs font-bold text-[#00E5CC] tabular-nums">
              {completedPlayoffs} / 14 场已完成
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-400">
            4 赛区 Alpha #1 对阵异区 Omega #1 · 胜者组半决赛交叉落位败者组 · 败决 & 总决赛为
            BO5（胜者组享 BP 优先权）
          </p>
        </div>

        {!championTeam && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => simulateNextPlayoffMatch()}
              className="flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3.5 py-2 text-xs font-bold text-white hover:bg-white/10"
            >
              <Play className="h-3.5 w-3.5 text-[#00E5CC]" />
              <span>模拟单场</span>
            </button>
            <button
              type="button"
              onClick={() => simulateCurrentPlayoffRound()}
              className="flex items-center gap-1.5 rounded-lg border border-[#00E5CC]/40 bg-[#00E5CC]/15 px-3.5 py-2 text-xs font-bold text-[#00E5CC] hover:bg-[#00E5CC]/25"
            >
              <SkipForward className="h-3.5 w-3.5" />
              <span>
                推进当前轮次{currentRound ? ` (R${currentRound})` : ''}
              </span>
            </button>
            <button
              type="button"
              onClick={() => simulateAllPlayoffs()}
              className="flex items-center gap-1.5 rounded-lg bg-[#FF4655] px-4 py-2 text-xs font-black text-white shadow shadow-[#FF4655]/25 hover:bg-[#ff5c69]"
            >
              <FastForward className="h-3.5 w-3.5" />
              <span>一键完成淘汰赛</span>
            </button>
          </div>
        )}
      </div>

      {/* Champion Banner */}
      {championTeam && (
        <motion.div
          initial={{ opacity: 0, scale: 0.97 }}
          animate={{ opacity: 1, scale: 1 }}
          className="relative overflow-hidden rounded-2xl border border-amber-400/50 bg-gradient-to-r from-[#22190D] via-[#131A24] to-[#231219] p-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <div className="flex h-14 w-14 items-center justify-center rounded-xl bg-amber-400/20 text-amber-300">
                <Crown className="h-8 w-8" />
              </div>
              <div>
                <div className="text-xs font-bold tracking-widest text-amber-300 uppercase">
                  {seasonYear} VCT WORLD CHAMPION
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-3">
                  <TeamBadge team={championTeam} size="md" />
                  <h2 className="text-2xl font-black text-white">
                    {championTeam.name} 夺得 {seasonYear} 世界赛总冠军！
                  </h2>
                </div>
                <div className="mt-1.5 flex flex-wrap gap-3 text-xs text-slate-300">
                  {runnerUpId && teams[runnerUpId] && (
                    <span>亚军: {teams[runnerUpId]!.name}</span>
                  )}
                  {thirdPlaceId && teams[thirdPlaceId] && (
                    <span>季军: {teams[thirdPlaceId]!.name}</span>
                  )}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => onInspectTeam(championTeam)}
                className="rounded-lg border border-amber-400/40 bg-amber-400/15 px-4 py-2 text-xs font-bold text-amber-200 hover:bg-amber-400/25"
              >
                查看冠军战队阵容
              </button>
              <button
                type="button"
                onClick={handleNextSeason}
                className="flex items-center gap-1.5 rounded-lg bg-[#00E5CC] px-4 py-2 text-xs font-black text-[#080C12] shadow-lg transition hover:brightness-110"
              >
                <ArrowRightCircle className="h-4 w-4" />
                <span>开启下一赛季（{seasonYear + 1} 赛季）</span>
              </button>
            </div>
          </div>
        </motion.div>
      )}

      {/* Upper Bracket + Grand Final */}
      <section className="space-y-3 rounded-2xl border border-[#00E5CC]/20 bg-[#0D141D] p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2.5">
          <div className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-sm bg-[#00E5CC]" />
            <h4 className="text-xs font-black tracking-widest text-[#00E5CC] uppercase">
              Upper Bracket 胜者组 & Grand Final 总决赛
            </h4>
          </div>
          <span className="text-[11px] text-slate-400">
            胜者组跌落拥有复活机会 · 胜者组冠军享总决赛图池 BP 优先权
          </span>
        </div>

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-4">
          {/* UB QF */}
          <div className="space-y-3">
            <div className="text-[11px] font-black tracking-widest text-slate-400 uppercase">
              胜者组 1/4 决赛 UB QF (BO3)
            </div>
            <div className="space-y-3">
              {ubQfMatches.map((match) => (
                <BracketMatchCard
                  key={match.id}
                  match={match}
                  teams={teams}
                  userTeamId={userTeamId}
                  activeMatchId={activeMatchId}
                  onSimulate={simulateMatch}
                  onInspectTeam={onInspectTeam}
                  onWatchMatch={onWatchMatch}
                  seasonYear={seasonYear}
                />
              ))}
            </div>
          </div>

          {/* UB SF */}
          <div className="space-y-3">
            <div className="text-[11px] font-black tracking-widest text-slate-400 uppercase">
              胜者组半决赛 UB SF (BO3)
            </div>
            <div className="flex flex-col justify-around gap-6 lg:h-[calc(100%-1.75rem)]">
              {ubSfMatches.map((match) => (
                <BracketMatchCard
                  key={match.id}
                  match={match}
                  teams={teams}
                  userTeamId={userTeamId}
                  activeMatchId={activeMatchId}
                  onSimulate={simulateMatch}
                  onInspectTeam={onInspectTeam}
                  onWatchMatch={onWatchMatch}
                  seasonYear={seasonYear}
                />
              ))}
            </div>
          </div>

          {/* UB Final */}
          <div className="space-y-3">
            <div className="text-[11px] font-black tracking-widest text-slate-400 uppercase">
              胜者组决赛 UB Final (BO3)
            </div>
            <div className="flex flex-col justify-center lg:h-[calc(100%-1.75rem)]">
              {ubFinal && (
                <BracketMatchCard
                  match={ubFinal}
                  teams={teams}
                  userTeamId={userTeamId}
                  activeMatchId={activeMatchId}
                  onSimulate={simulateMatch}
                  onInspectTeam={onInspectTeam}
                  onWatchMatch={onWatchMatch}
                  seasonYear={seasonYear}
                />
              )}
            </div>
          </div>

          {/* Grand Final */}
          <div className="space-y-3">
            <div className="text-[11px] font-black tracking-widest text-amber-400 uppercase">
              总决赛 Grand Final (BO5)
            </div>
            <div className="flex flex-col justify-center lg:h-[calc(100%-1.75rem)]">
              {grandFinal && (
                <BracketMatchCard
                  match={grandFinal}
                  teams={teams}
                  userTeamId={userTeamId}
                  activeMatchId={activeMatchId}
                  onSimulate={simulateMatch}
                  onInspectTeam={onInspectTeam}
                  onWatchMatch={onWatchMatch}
                  seasonYear={seasonYear}
                />
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Lower Bracket */}
      <section className="space-y-3 rounded-2xl border border-rose-500/20 bg-[#121017] p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2.5">
          <div className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-sm bg-[#FF4655]" />
            <h4 className="text-xs font-black tracking-widest text-[#FF7A85] uppercase">
              Lower Bracket 败者组生死战
            </h4>
          </div>
          <span className="text-[11px] text-slate-400">
            单败淘汰制 · UB SF 败者交叉落入 LB QF 避免首轮对手重逢 · LB Final 为 BO5
          </span>
        </div>

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-4">
          {/* LB R1 */}
          <div className="space-y-3">
            <div className="text-[11px] font-black tracking-widest text-slate-400 uppercase">
              败者组第 1 轮 LB R1 (BO3)
            </div>
            <div className="space-y-3">
              {lbR1Matches.map((match) => (
                <BracketMatchCard
                  key={match.id}
                  match={match}
                  teams={teams}
                  userTeamId={userTeamId}
                  activeMatchId={activeMatchId}
                  onSimulate={simulateMatch}
                  onInspectTeam={onInspectTeam}
                  onWatchMatch={onWatchMatch}
                  seasonYear={seasonYear}
                />
              ))}
            </div>
          </div>

          {/* LB QF */}
          <div className="space-y-3">
            <div className="text-[11px] font-black tracking-widest text-slate-400 uppercase">
              败者组 1/4 决赛 LB QF (BO3)
            </div>
            <div className="space-y-3">
              {lbQfMatches.map((match) => (
                <BracketMatchCard
                  key={match.id}
                  match={match}
                  teams={teams}
                  userTeamId={userTeamId}
                  activeMatchId={activeMatchId}
                  onSimulate={simulateMatch}
                  onInspectTeam={onInspectTeam}
                  onWatchMatch={onWatchMatch}
                  seasonYear={seasonYear}
                />
              ))}
            </div>
          </div>

          {/* LB SF */}
          <div className="space-y-3">
            <div className="text-[11px] font-black tracking-widest text-slate-400 uppercase">
              败者组半决赛 LB SF (BO3)
            </div>
            <div className="flex flex-col justify-center lg:h-[calc(100%-1.75rem)]">
              {lbSf && (
                <BracketMatchCard
                  match={lbSf}
                  teams={teams}
                  userTeamId={userTeamId}
                  activeMatchId={activeMatchId}
                  onSimulate={simulateMatch}
                  onInspectTeam={onInspectTeam}
                  onWatchMatch={onWatchMatch}
                  seasonYear={seasonYear}
                />
              )}
            </div>
          </div>

          {/* LB Final */}
          <div className="space-y-3">
            <div className="text-[11px] font-black tracking-widest text-amber-300 uppercase">
              败者组决赛 LB Final (BO5)
            </div>
            <div className="flex flex-col justify-center lg:h-[calc(100%-1.75rem)]">
              {lbFinal && (
                <BracketMatchCard
                  match={lbFinal}
                  teams={teams}
                  userTeamId={userTeamId}
                  activeMatchId={activeMatchId}
                  onSimulate={simulateMatch}
                  onInspectTeam={onInspectTeam}
                  onWatchMatch={onWatchMatch}
                  seasonYear={seasonYear}
                />
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Championship History Wall */}
      {championshipHistory.length > 0 && (
        <section className="rounded-xl border border-amber-400/20 bg-[#10161F] p-4">
          <div className="mb-3 flex items-center gap-2 text-xs font-black tracking-wider text-amber-300 uppercase">
            <Crown className="h-4 w-4" />
            <span>生涯历届世界冠军记录 ({championshipHistory.length})</span>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {championshipHistory.map((rec) => {
              const champTeam = teams[rec.championTeamId];
              return (
                <div
                  key={rec.seasonYear}
                  className="flex items-center gap-3 rounded-lg border border-white/10 bg-black/30 p-3"
                >
                  {champTeam && <TeamBadge team={champTeam} size="sm" />}
                  <div>
                    <div className="font-mono text-xs font-black text-amber-300">
                      {rec.seasonYear} VCT CHAMPION
                    </div>
                    <div className="text-sm font-black text-white">
                      {rec.championName}
                    </div>
                    <div className="text-[10px] text-slate-400">
                      我队成绩: {rec.userPlacement}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
