import { motion } from 'framer-motion';
import { Crown, FastForward, Lock, Play, Trophy } from 'lucide-react';
import { MAPS_BY_ID, REGIONS_BY_ID } from '../../data';
import { useCareerStore } from '../../store';
import type { ScheduleMatch, Team } from '../../types';
import { TeamBadge } from './TeamBadge';

interface PlayoffsBracketPanelProps {
  onInspectTeam: (team: Team) => void;
  onGoToRegular: () => void;
}

function BracketMatchCard({
  match,
  teams,
  userTeamId,
  onSimulate,
  onInspectTeam,
}: {
  match: ScheduleMatch;
  teams: Record<string, Team>;
  userTeamId: string | null;
  onSimulate: (matchId: string) => void;
  onInspectTeam: (team: Team) => void;
}) {
  const teamA = match.teamAId ? teams[match.teamAId] : undefined;
  const teamB = match.teamBId ? teams[match.teamBId] : undefined;
  const canSimulate =
    match.status === 'PENDING' && teamA !== undefined && teamB !== undefined;

  const renderSlot = (
    team: Team | undefined,
    mapsWon: number,
    seedLabel: string | undefined,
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
        } ${isWinner ? 'bg-[#00E5CC]/12' : ''} ${isUser ? 'ring-1 ring-[#FF4655]/60' : ''}`}
      >
        <div className="flex min-w-0 items-center gap-2">
          {team ? (
            <TeamBadge team={team} size="sm" />
          ) : (
            <div className="flex h-8 w-8 items-center justify-center rounded border border-dashed border-white/15 bg-black/25 text-[10px] text-slate-500">
              TBD
            </div>
          )}
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span
                className={`truncate text-xs font-black ${
                  isLoser ? 'text-slate-500' : 'text-white'
                }`}
              >
                {team ? team.shortName : '待晋级'}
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
            </div>
            {seedLabel && (
              <div className="text-[10px] text-slate-400">{seedLabel}</div>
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
    <div className="rounded-xl border border-white/12 bg-[#10161F] p-3 shadow-lg">
      <div className="mb-2 flex items-center justify-between text-[10px] font-bold tracking-wider uppercase">
        <span className="text-slate-400">
          {match.bracketSlot} · BO{match.bestOf}
        </span>
        {canSimulate ? (
          <button
            type="button"
            onClick={() => onSimulate(match.id)}
            className="inline-flex items-center gap-1 rounded bg-[#FF4655] px-2 py-0.5 text-[10px] font-bold text-white hover:bg-[#ff5c69]"
          >
            <Play className="h-2.5 w-2.5 fill-current" />
            <span>模拟</span>
          </button>
        ) : match.status === 'COMPLETED' ? (
          <span className="text-[#00E5CC]">已定胜负</span>
        ) : (
          <span className="text-slate-500">等待晋级</span>
        )}
      </div>

      <div className="space-y-1.5">
        {renderSlot(teamA, match.teamAMapsWon, match.teamASeedLabel)}
        <div className="border-t border-white/5" />
        {renderSlot(teamB, match.teamBMapsWon, match.teamBSeedLabel)}
      </div>

      {match.mapResults.length > 0 && (
        <div className="mt-2.5 flex flex-wrap gap-1 border-t border-white/5 pt-2">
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
}: PlayoffsBracketPanelProps) {
  const teams = useCareerStore((s) => s.teams);
  const userTeamId = useCareerStore((s) => s.userTeamId);
  const playoffsBracket = useCareerStore((s) => s.playoffsBracket);
  const championTeamId = useCareerStore((s) => s.championTeamId);
  const simulateMatch = useCareerStore((s) => s.simulateMatch);
  const simulateNextPlayoffMatch = useCareerStore((s) => s.simulateNextPlayoffMatch);
  const simulateAllPlayoffs = useCareerStore((s) => s.simulateAllPlayoffs);

  if (playoffsBracket.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-2xl border border-white/10 bg-[#10161F] px-6 py-16 text-center">
        <div className="flex h-14 w-14 items-center justify-center rounded-full border border-white/15 bg-white/5 text-slate-400">
          <Lock className="h-6 w-6" />
        </div>
        <h3 className="mt-4 text-lg font-black text-white">
          8 强世界赛淘汰赛尚未解锁
        </h3>
        <p className="mt-2 max-w-md text-xs leading-relaxed text-slate-400">
          请先完成四大赛区全部 24 场常规赛，系统将自动提取 CN、Pacific、Americas、EMEA
          各赛区前 2 名共 8 支战队生成交叉淘汰赛对阵图。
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

  const qfMatches = playoffsBracket.filter((m) => m.round === 1);
  const sfMatches = playoffsBracket.filter((m) => m.round === 2);
  const finalMatch = playoffsBracket.find((m) => m.round === 3);
  const championTeam = championTeamId ? teams[championTeamId] : undefined;

  return (
    <div className="space-y-6">
      {/* Playoffs Header Controls */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-white/10 bg-[#10161F] p-4">
        <div>
          <div className="flex items-center gap-2">
            <Trophy className="h-4 w-4 text-amber-400" />
            <h3 className="text-sm font-black text-white">
              VCT 2026 世界赛 8 强淘汰赛对阵图
            </h3>
          </div>
          <p className="mt-0.5 text-xs text-slate-400">
            四大赛区前 2 名同区回避交叉对阵 · QF/SF 为 BO3 · 总决赛 BO5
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
              <span>推进下一场</span>
            </button>
            <button
              type="button"
              onClick={() => simulateAllPlayoffs()}
              className="flex items-center gap-1.5 rounded-lg bg-[#FF4655] px-4 py-2 text-xs font-black text-white shadow shadow-[#FF4655]/25 hover:bg-[#ff5c69]"
            >
              <FastForward className="h-3.5 w-3.5" />
              <span>一键决出世界冠军</span>
            </button>
          </div>
        )}
      </div>

      {/* Champion Banner */}
      {championTeam && (
        <motion.div
          initial={{ opacity: 0, scale: 0.96 }}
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
                  2026 VCT WORLD CHAMPION
                </div>
                <div className="mt-1 flex items-center gap-3">
                  <TeamBadge team={championTeam} size="md" />
                  <h2 className="text-2xl font-black text-white">
                    {championTeam.name} 夺得 2026 世界赛总冠军！
                  </h2>
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => onInspectTeam(championTeam)}
              className="rounded-lg border border-amber-400/40 bg-amber-400/15 px-4 py-2 text-xs font-bold text-amber-200 hover:bg-amber-400/25"
            >
              查看冠军战队阵容
            </button>
          </div>
        </motion.div>
      )}

      {/* Bracket Tree */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Quarterfinals */}
        <div className="space-y-4">
          <div className="text-xs font-black tracking-widest text-slate-400 uppercase">
            四分之一决赛 Quarterfinals (4)
          </div>
          <div className="space-y-3">
            {qfMatches.map((match) => (
              <BracketMatchCard
                key={match.id}
                match={match}
                teams={teams}
                userTeamId={userTeamId}
                onSimulate={simulateMatch}
                onInspectTeam={onInspectTeam}
              />
            ))}
          </div>
        </div>

        {/* Semifinals */}
        <div className="space-y-4">
          <div className="text-xs font-black tracking-widest text-slate-400 uppercase">
            半决赛 Semifinals (2)
          </div>
          <div className="flex flex-col justify-around gap-6 lg:h-[calc(100%-2rem)]">
            {sfMatches.map((match) => (
              <BracketMatchCard
                key={match.id}
                match={match}
                teams={teams}
                userTeamId={userTeamId}
                onSimulate={simulateMatch}
                onInspectTeam={onInspectTeam}
              />
            ))}
          </div>
        </div>

        {/* Grand Final */}
        <div className="space-y-4">
          <div className="text-xs font-black tracking-widest text-amber-400 uppercase">
            世界总决赛 Grand Final (BO5)
          </div>
          <div className="flex flex-col justify-center lg:h-[calc(100%-2rem)]">
            {finalMatch && (
              <BracketMatchCard
                match={finalMatch}
                teams={teams}
                userTeamId={userTeamId}
                onSimulate={simulateMatch}
                onInspectTeam={onInspectTeam}
              />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
