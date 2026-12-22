import { ArrowRightCircle, Crown, FastForward, Lock, Play, Radio, SkipForward, Trophy } from 'lucide-react';
import { REGION_IDS, REGIONS_BY_ID } from '../../data';
import { historicalChampionsRule } from '../../data/eras/historicalTournamentRules';
import { internationalVenue, internationalAwardLabel } from '../../data/eras/internationalVenues';
import { GSL_GROUPS, useCareerStore } from '../../store';
import type { ChampionsTournamentState, ScheduleMatch, Team } from '../../types';
import { BracketMatchCard, DoubleElim8View } from './BracketMatchCard';
import { SeasonRenewalGate } from './SeasonRenewalGate';
import { TeamBadge } from './TeamBadge';

interface ChampionsTournamentPanelProps {
  champions: ChampionsTournamentState;
  onInspectTeam: (team: Team) => void;
  onWatchMatch?: (match: ScheduleMatch) => void;
  onStartNextSeason?: () => void;
  activeMatchId?: string | null;
  readOnly?: boolean;
}

export function ChampionsTournamentPanel({
  champions,
  onInspectTeam,
  onWatchMatch,
  onStartNextSeason,
  activeMatchId,
  readOnly = false,
}: ChampionsTournamentPanelProps) {
  const cups2027=useCareerStore(s=>s.historical?.format==='cups-2027');
  const seasonYear = useCareerStore((s) => s.seasonYear);
  const historicalYear = useCareerStore((s) => s.historical?.year);
  const teams = useCareerStore((s) => s.teams);
  const userTeamId = useCareerStore((s) => s.userTeamId);
  const championshipHistory = useCareerStore((s) => s.championshipHistory);
  const simulateMatch = useCareerStore((s) => s.simulateMatch);
  const getNextUserMatch = useCareerStore((s) => s.getNextUserMatch);
  const simulateNextUserMatch = useCareerStore((s) => s.simulateNextUserMatch);
  const simulateCurrentRound = useCareerStore((s) => s.simulateCurrentRound);
  const simulateCurrentStage = useCareerStore((s) => s.simulateCurrentStage);
  const startNextSeason = useCareerStore((s) => s.startNextSeason);

  const rule = historicalChampionsRule(historicalYear);
  const { city, name:cityName } = internationalVenue(seasonYear,'CHAMPIONS_SHANGHAI',cups2027);
  const invitationReplay = historicalYear === 2024 && !champions.circuit2024;
  const nextUserMatch = !readOnly ? getNextUserMatch() : null;
  const gslDone = champions.gslMatches.filter((m) => m.status === 'COMPLETED').length;
  const poDone = champions.playoffMatches.filter((m) => m.status === 'COMPLETED').length;
  const championTeam = champions.championTeamId
    ? teams[champions.championTeamId]
    : undefined;

  const latestRecord = championshipHistory.find((r) => r.seasonYear === seasonYear);

  return (
    <div className="space-y-6">
      {/* Control Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-amber-400/25 bg-[#10161F] p-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Trophy className="h-4 w-4 text-amber-400" />
            <h3 className="text-sm font-black text-white">
              VCT {seasonYear} {city}全球冠军赛 (VALORANT Champions {cityName} · 16 强)
            </h3>
            <span className="rounded bg-white/10 px-2 py-0.5 font-mono text-xs font-bold text-[#00E5CC] tabular-nums">
              GSL 小组赛 {gslDone}/20 · 8 强双败 {poDone}/14
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-400">
            四大赛区各 4 队分入 A/B/C/D 四组（每组含四区各 1 队），GSL 双败取前 2 进 8 强双败淘汰赛争夺年度全球总冠军！
          </p>
          {rule && <p className="mt-1 text-xs text-slate-400">
            败决与总决赛 BO5，其余 BO3。{invitationReplay ? '首尔沿用实录席位和小组首战。' : '按本档资格生成分组，采用每组不同赛区及种子的抽签。'}
            赛果由本档游玩或模拟产生。 <a href={rule.source} target="_blank" rel="noreferrer" className="underline">赛事规则</a>
          </p>}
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
              <span>一键完成全球冠军赛</span>
            </button>
          </div>
        )}
      </div>

      {/* Grand Champion Banner + Next Season CTA */}
      {championTeam && (
        <div className="relative overflow-hidden rounded-2xl border border-amber-400/60 bg-gradient-to-r from-[#24180B] via-[#131A24] to-[#241019] p-6 shadow-2xl">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <div className="flex h-14 w-14 items-center justify-center rounded-xl bg-amber-400/20 text-amber-300">
                <Crown className="h-8 w-8" />
              </div>
              <div>
                <div className="font-mono text-xs font-black tracking-widest text-amber-300 uppercase">
                  {seasonYear} VALORANT CHAMPIONS {cityName} WINNER
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-3">
                  <TeamBadge team={championTeam} size="md" />
                  <h2 className="text-2xl font-black text-white">
                    {championTeam.name} 登顶 {seasonYear} {city}全球冠军赛总冠军！
                  </h2>
                </div>
                {latestRecord && (
                  <div className="mt-1.5 flex flex-wrap items-center gap-3 text-xs text-slate-300">
                    <span>我队成绩: <strong className="text-[#00E5CC]">{latestRecord.userPlacement}</strong></span>
                    {latestRecord.userSeasonTrophies && latestRecord.userSeasonTrophies.length > 0 && (
                      <span>
                        本季斩获荣誉: {latestRecord.userSeasonTrophies.map(trophy => internationalAwardLabel(latestRecord.seasonYear,trophy)).join(' · ')}
                      </span>
                    )}
                  </div>
                )}
              </div>
            </div>

            {!readOnly && (
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => onInspectTeam(championTeam)}
                  className="rounded-lg border border-amber-400/40 bg-amber-400/15 px-4 py-2 text-xs font-bold text-amber-200 hover:bg-amber-400/25"
                >
                  查看冠军阵容
                </button>
                {!historicalYear && <SeasonRenewalGate
                  onAdvance={() => {
                    startNextSeason();
                    onStartNextSeason?.();
                  }}
                  className="flex items-center gap-1.5 rounded-lg bg-[#00E5CC] px-4 py-2 text-xs font-black text-[#080C12] shadow-lg transition hover:brightness-110"
                >
                  <ArrowRightCircle className="h-4 w-4" />
                  <span>开启下一赛季（{seasonYear + 1} 赛季）</span>
                </SeasonRenewalGate>}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 16 Qualified Teams by Region */}
      <section className="rounded-xl border border-white/10 bg-[#10161F] p-4">
        <h4 className="mb-3 text-xs font-black tracking-wider text-slate-300 uppercase">
          16 强出征名单 {invitationReplay ? '（2024 实录席位）'
            : champions.qualifiers.some(q => q.seed === 3 && q.method === 'CHAMPIONSHIP_POINTS')
              ? '（旧档：每赛区 Stage 2 前 2 直通 + 其余队伍积分前 2）'
              : '（每赛区 Stage 2 前三直通 + 未直通积分第一）'}
        </h4>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {REGION_IDS.map((region) => {
            const regQuals = champions.qualifiers.filter((q) => q.region === region);
            const regMeta = REGIONS_BY_ID[region];
            return (
              <div
                key={`ch-reg-${region}`}
                className="space-y-2 rounded-lg border border-white/10 bg-black/30 p-3"
              >
                <div
                  className="text-xs font-black uppercase"
                  style={{ color: regMeta.themeColor }}
                >
                  {regMeta.nameZh}
                </div>
                {regQuals.map((q) => {
                  const team = teams[q.teamId];
                  if (!team) return null;
                  return (
                    <button
                      key={q.teamId}
                      type="button"
                      onClick={() => onInspectTeam(team)}
                      className={`flex w-full items-center justify-between gap-2 rounded px-2 py-1 text-left transition hover:bg-white/5 ${
                        team.id === userTeamId ? 'bg-[#FF4655]/15 ring-1 ring-[#FF4655]/50' : ''
                      }`}
                    >
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono text-[10px] text-slate-400">
                          #{q.seed}
                        </span>
                        <TeamBadge team={team} size="sm" />
                        <span className="text-xs font-black text-white">
                          {team.shortName}
                        </span>
                      </div>
                      <span
                        className={`rounded px-1.5 py-0.5 text-[9px] font-bold ${
                          q.method === 'STAGE_2_DIRECT'
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : 'bg-[#00E5CC]/15 text-[#00E5CC]'
                        }`}
                      >
                        {invitationReplay ? '实录席位' : q.method === 'STAGE_2_DIRECT'
                          ? 'S2直通'
                          : `积分(${q.totalPoints})`}
                      </span>
                    </button>
                  );
                })}
              </div>
            );
          })}
        </div>
      </section>

      {/* 4 GSL Groups (A / B / C / D) */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-xs font-black tracking-widest text-white uppercase">
            GSL 双败小组赛阶段 (4 组 × 4 队，每组取前 2 晋级 8 强)
          </h4>
          <span className="text-[11px] text-slate-400">
            每组严格包含 CN / Pacific / Americas / EMEA 各 1 支队伍
          </span>
        </div>

        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          {GSL_GROUPS.map((grp) => {
            const grpMatches = champions.gslMatches.filter((m) => m.gslGroup === grp);
            const grpTeamIds = champions.gslGroups[grp] ?? [];
            const winMatch = grpMatches.find((m) => m.bracketSlot === 'GSL_WIN');
            const decMatch = grpMatches.find((m) => m.bracketSlot === 'GSL_DEC');
            const adv1 = winMatch?.status === 'COMPLETED' ? winMatch.winnerId : null;
            const adv2 = decMatch?.status === 'COMPLETED' ? decMatch.winnerId : null;

            return (
              <div
                key={`gsl-grp-${grp}`}
                className="space-y-3 rounded-2xl border border-white/10 bg-[#10161F] p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2">
                  <span className="font-mono text-sm font-black text-[#00E5CC]">
                    GROUP {grp}
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {grpTeamIds.map((tid) => {
                      const t = teams[tid];
                      if (!t) return null;
                      const isFirst = adv1 === tid;
                      const isSecond = adv2 === tid;
                      return (
                        <span
                          key={tid}
                          className={`rounded px-2 py-0.5 text-[10px] font-bold ${
                            isFirst || isSecond
                              ? 'bg-emerald-500/25 text-emerald-300 ring-1 ring-emerald-400/50'
                              : 'bg-white/5 text-slate-300'
                          }`}
                        >
                          {t.shortName}
                          {isFirst ? ' (#1晋级)' : isSecond ? ' (#2晋级)' : ''}
                        </span>
                      );
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {grpMatches.map((m) => (
                    <BracketMatchCard
                      key={m.id}
                      match={invitationReplay && m.round === 1
                        ? { ...m, teamASeedLabel: undefined, teamBSeedLabel: undefined }
                        : m}
                      teams={teams}
                      userTeamId={userTeamId}
                      activeMatchId={activeMatchId}
                      onSimulate={(id) => !readOnly && simulateMatch(id)}
                      onInspectTeam={onInspectTeam}
                      onWatchMatch={readOnly ? undefined : onWatchMatch}
                    />
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Top 8 Double Elimination Playoffs */}
      {champions.playoffMatches.length > 0 ? (
        <DoubleElim8View
          matches={champions.playoffMatches}
          teams={teams}
          userTeamId={userTeamId}
          activeMatchId={activeMatchId}
          onSimulate={(id) => !readOnly && simulateMatch(id)}
          onInspectTeam={onInspectTeam}
          onWatchMatch={readOnly ? undefined : onWatchMatch}
          championLabel={`${city}全球冠军赛总冠军`}
        />
      ) : (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-white/15 bg-[#10161F] p-10 text-center">
          <Lock className="h-6 w-6 text-slate-500" />
          <p className="mt-2 text-xs font-bold text-slate-300">
            {city}全球冠军赛 8 强双败淘汰赛将在 A/B/C/D 四组 GSL 全部完赛后自动生成
          </p>
        </div>
      )}
    </div>
  );
}
