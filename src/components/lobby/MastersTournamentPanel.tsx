import { Circuit2024Madrid } from './Circuit2024Cards';
import { Crown, FastForward, Lock, Play, Radio, ShieldCheck, SkipForward, Trophy } from 'lucide-react';
import { REGIONS_BY_ID } from '../../data';
import { useCareerStore } from '../../store';
import type { MastersTournamentState, ScheduleMatch, Team } from '../../types';
import { BracketMatchCard, DoubleElim8View } from './BracketMatchCard';
import { TeamBadge } from './TeamBadge';
import {
  CompletedStage,
  getTeamStageRecord,
  useScrollToTopOnStageChange,
} from './TournamentStagePresentation';

interface MastersTournamentPanelProps {
  masters: MastersTournamentState;
  onInspectTeam: (team: Team) => void;
  onWatchMatch?: (match: ScheduleMatch) => void;
  activeMatchId?: string | null;
  readOnly?: boolean;
}

export function MastersTournamentPanel({
  masters,
  onInspectTeam,
  onWatchMatch,
  activeMatchId,
  readOnly = false,
}: MastersTournamentPanelProps) {
  const teams = useCareerStore((s) => s.teams);
  const userTeamId = useCareerStore((s) => s.userTeamId);
  const simulateMatch = useCareerStore((s) => s.simulateMatch);
  const getNextUserMatch = useCareerStore((s) => s.getNextUserMatch);
  const simulateNextUserMatch = useCareerStore((s) => s.simulateNextUserMatch);
  const simulateCurrentRound = useCareerStore((s) => s.simulateCurrentRound);
  const simulateCurrentStage = useCareerStore((s) => s.simulateCurrentStage);

  const isSantiago = masters.id === 'MASTERS_SANTIAGO';
  const madrid=masters.format2024==='MADRID';
  const city=masters.format2024 ? madrid?'马德里':'上海' : isSantiago?'圣地亚哥':'伦敦';
  const pointsHint = masters.format2024 ? '冠军 +3' : isSantiago
    ? '冠军 +6 · 亚军 +4 · 季军 +3 · 殿军 +2 · 5-6名 +1'
    : '冠军 +8 · 亚军 +6 · 季军 +5 · 殿军 +4 · 5-6名 +3';

  const nextUserMatch = !readOnly ? getNextUserMatch() : null;
  const swissRecords = Object.values(masters.swissRecords).sort((a, b) => {
    if (b.wins !== a.wins) return b.wins - a.wins;
    if (a.losses !== b.losses) return a.losses - b.losses;
    return a.teamId.localeCompare(b.teamId);
  });

  const swissCompleted = masters.swissMatches.filter(
    (m) => m.status === 'COMPLETED',
  ).length;
  const playoffCompleted = masters.playoffMatches.filter(
    (m) => m.status === 'COMPLETED',
  ).length;

  const championTeam = masters.championTeamId
    ? teams[masters.championTeamId]
    : undefined;

  const swissFinished = masters.playoffMatches.length > 0;
  const playoffsFinished = Boolean(masters.championTeamId);
  const swissRecord = [
    `${swissCompleted}/${masters.swissMatches.length} 场 · ${swissRecords.filter((record) => record.status === 'QUALIFIED').length} 队晋级`,
    getTeamStageRecord(masters.swissMatches, userTeamId),
  ].filter(Boolean).join(' · ');
  const playoffRecord = [
    `${playoffCompleted}/${masters.playoffMatches.length} 场`,
    championTeam && `冠军 ${championTeam.shortName}`,
    getTeamStageRecord(masters.playoffMatches, userTeamId),
  ].filter(Boolean).join(' · ');
  useScrollToTopOnStageChange(
    masters.id,
    readOnly ? null : playoffsFinished ? 'completed' : swissFinished ? 'playoffs' : 'swiss',
  );

  const seedSection = madrid?null:(
    <section className="rounded-xl border border-[#00E5CC]/25 bg-[#0E161F] p-4">
      <div className="mb-3 flex items-center gap-2 text-xs font-black text-[#00E5CC] uppercase">
        <ShieldCheck className="h-4 w-4" />
        <span>4 支赛区 #1 种子（首阶段轮空 · 直入 8 强双败淘汰赛）</span>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {masters.topSeeds.map((entry) => {
          const team = teams[entry.teamId];
          if (!team) return null;
          const regMeta = REGIONS_BY_ID[entry.region];
          return (
            <button
              key={entry.teamId}
              type="button"
              onClick={() => onInspectTeam(team)}
              className={`flex items-center gap-2.5 rounded-xl border p-3 text-left transition hover:bg-white/5 ${
                team.id === userTeamId
                  ? 'border-[#FF4655] bg-[#1C141D]'
                  : 'border-white/10 bg-black/30'
              }`}
            >
              <TeamBadge team={team} size="sm" />
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="truncate text-sm font-black text-white">
                    {team.shortName}
                  </span>
                  {team.id === userTeamId && (
                    <span className="rounded bg-[#FF4655] px-1 text-[9px] font-bold text-white">
                      YOU
                    </span>
                  )}
                </div>
                <div className="text-[10px] font-bold" style={{ color: regMeta.themeColor }}>
                  {regMeta.shortName} #1 种子
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
  const swissSection = (
    <section className="space-y-4 rounded-2xl border border-white/10 bg-[#10161F] p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2.5">
        <h4 className="text-xs font-black tracking-widest text-white uppercase">
          瑞士轮阶段 Swiss Stage (8 队抢 4 席 · 2 胜晋级 / 2 败淘汰)
        </h4>
        <span className="text-[11px] text-slate-400">
          R1 为 #2 vs 异区 #3 · R2/R3 按同战绩分池抽签且全程避免重逢
        </span>
      </div>

      {/* Swiss Live Standings Pills */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-8">
        {swissRecords.map((rec) => {
          const team = teams[rec.teamId];
          if (!team) return null;
          const statusCls =
            rec.status === 'QUALIFIED'
              ? 'border-emerald-400/50 bg-emerald-500/10'
              : rec.status === 'ELIMINATED'
                ? 'border-rose-500/30 bg-rose-950/20 opacity-60'
                : 'border-white/15 bg-black/30';
          return (
            <button
              key={rec.teamId}
              type="button"
              onClick={() => onInspectTeam(team)}
              className={`flex flex-col items-center rounded-xl border p-2.5 text-center transition hover:brightness-110 ${statusCls} ${
                team.id === userTeamId ? 'ring-1 ring-[#FF4655]' : ''
              }`}
            >
              <TeamBadge team={team} size="sm" />
              <div className="mt-1.5 text-xs font-black text-white">{team.shortName}</div>
              <div className="font-mono text-xs font-black text-[#00E5CC]">
                {rec.wins} - {rec.losses}
              </div>
              <div
                className={`mt-1 rounded px-1.5 py-0.5 text-[9px] font-bold ${
                  rec.status === 'QUALIFIED'
                    ? 'bg-emerald-500/25 text-emerald-300'
                    : rec.status === 'ELIMINATED'
                      ? 'bg-rose-500/20 text-rose-300'
                      : 'bg-white/10 text-slate-300'
                }`}
              >
                {rec.status === 'QUALIFIED'
                  ? '晋级八强'
                  : rec.status === 'ELIMINATED'
                    ? '淘汰'
                    : '待赛'}
              </div>
            </button>
          );
        })}
      </div>

      {/* Swiss Matches by Round */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {([1, 2, 3] as const).map((r) => {
          const roundMatches = masters.swissMatches.filter((m) => m.round === r);
          return (
            <div key={`swiss-r-${r}`} className="space-y-2.5">
              <div className="flex items-center justify-between text-[11px] font-black tracking-wider text-slate-400 uppercase">
                <span>
                  瑞士轮第 {r} 轮{' '}
                  {r === 1 ? '(0-0)' : r === 2 ? '(1-0 & 0-1)' : '(1-1 生死战)'}
                </span>
                <span className="font-mono text-[10px]">
                  {roundMatches.length} 场
                </span>
              </div>
              {roundMatches.length === 0 ? (
                <div className="rounded-xl border border-dashed border-white/10 bg-black/20 p-6 text-center text-xs text-slate-500">
                  完成第 {r - 1} 轮后自动抽签生成
                </div>
              ) : (
                <div className="space-y-2.5">
                  {roundMatches.map((m) => (
                    <div key={m.id} className="space-y-1">
                      {m.swissPool && (
                        <div className="font-mono text-[10px] font-bold text-amber-300">
                          战绩池 {m.swissPool}
                        </div>
                      )}
                      <BracketMatchCard
                        match={m}
                        teams={teams}
                        userTeamId={userTeamId}
                        activeMatchId={activeMatchId}
                        onSimulate={(id) => !readOnly && simulateMatch(id)}
                        onInspectTeam={onInspectTeam}
                        onWatchMatch={readOnly ? undefined : onWatchMatch}
                      />
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
  const playoffSection = swissFinished ? madrid ? (
    <Circuit2024Madrid matches={masters.playoffMatches} onInspectTeam={onInspectTeam}
      onWatchMatch={onWatchMatch} activeMatchId={activeMatchId} readOnly={readOnly}/>
  ) : (
    <DoubleElim8View
      matches={masters.playoffMatches}
      teams={teams}
      userTeamId={userTeamId}
      activeMatchId={activeMatchId}
      onSimulate={(id) => !readOnly && simulateMatch(id)}
      onInspectTeam={onInspectTeam}
      onWatchMatch={readOnly ? undefined : onWatchMatch}
      championLabel={city+'大师赛冠军'}
    />
  ) : (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-white/15 bg-[#10161F] p-10 text-center">
      <Lock className="h-6 w-6 text-slate-500" />
      <p className="mt-2 text-xs font-bold text-slate-300">
        {madrid?4:8} 强双败淘汰赛将在瑞士轮决出 4 支晋级战队后自动开启
      </p>
    </div>
  );

  return (
    <div className="space-y-6">
      {/* Control Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-white/10 bg-[#10161F] p-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Trophy className="h-4 w-4 text-amber-400" />
            <h3 className="text-sm font-black text-white">
              {masters.nameZh} ({madrid?'8 支启点赛冠亚军':'12 支赛区前三强'})
            </h3>
            <span className="rounded bg-white/10 px-2 py-0.5 font-mono text-xs font-bold text-[#00E5CC] tabular-nums">
              瑞士轮 {swissCompleted}/{masters.swissMatches.length} · 淘汰赛 {playoffCompleted}/{madrid ? 6 : 14}
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-400">
            4 支赛区 #1 种子轮空直入八强，8 支 #2/#3 种子先打瑞士轮 (2胜晋级 / 2败淘汰) · 积分：{pointsHint}
          </p>
        </div>

        {!readOnly && !championTeam && (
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
            {nextUserMatch && (
              <button
                type="button"
                onClick={() => simulateNextUserMatch()}
                className="flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-xs font-bold text-white hover:bg-white/10"
              >
                <Play className="h-3.5 w-3.5 text-[#00E5CC]" />
                <span>模拟我队下场</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => simulateCurrentRound()}
              className="flex items-center gap-1.5 rounded-lg border border-[#00E5CC]/40 bg-[#00E5CC]/15 px-3.5 py-2 text-xs font-bold text-[#00E5CC] hover:bg-[#00E5CC]/25"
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
              <span>一键完成大师赛</span>
            </button>
          </div>
        )}
      </div>

      {/* Champion Banner */}
      {championTeam && (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-amber-400/50 bg-gradient-to-r from-[#22190D] via-[#131A24] to-[#1D1220] p-5">
          <div className="flex items-center gap-4">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-amber-400/20 text-amber-300">
              <Crown className="h-7 w-7" />
            </div>
            <div>
              <div className="font-mono text-[11px] font-black tracking-widest text-amber-300 uppercase">
                {masters.id.replace('_', ' ')} CHAMPION
              </div>
              <div className="mt-1 flex items-center gap-2.5">
                <TeamBadge team={championTeam} size="md" />
                <span className="text-xl font-black text-white">
                  {championTeam.name} 捧起{city}大师赛冠军奖杯！
                </span>
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onInspectTeam(championTeam)}
            className="rounded-lg border border-amber-400/40 bg-amber-400/15 px-3.5 py-1.5 text-xs font-bold text-amber-200 hover:bg-amber-400/25"
          >
            查看冠军阵容
          </button>
        </div>
      )}

      {!swissFinished ? (
        <>
          {seedSection}
          {swissSection}
          {playoffSection}
        </>
      ) : (
        <>
          {!playoffsFinished && playoffSection}
          {seedSection}
          {playoffsFinished && (
            <CompletedStage title="淘汰赛 · 已结束" record={playoffRecord}>
              {playoffSection}
            </CompletedStage>
          )}
          <CompletedStage title="瑞士轮 · 已结束" record={swissRecord}>
            {swissSection}
          </CompletedStage>
        </>
      )}
    </div>
  );
}
