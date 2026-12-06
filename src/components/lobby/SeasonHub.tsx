import { useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Briefcase,
  Calendar,
  Crown,
  DollarSign,
  Eye,
  Save,
  Trophy,
  Users,
  X,
} from 'lucide-react';
import { REGIONS_BY_ID, getTeamAverageRating } from '../../data';
import { useCareerStore, useMatchStore } from '../../store';
import type { ScheduleMatch, Team } from '../../types';
import { PlayoffsBracketPanel } from './PlayoffsBracketPanel';
import { RegularSeasonPanel } from './RegularSeasonPanel';
import { TeamBadge } from './TeamBadge';

interface SeasonHubProps {
  onInspectTeam: (team: Team) => void;
  onWatchMatch?: (match: ScheduleMatch) => void;
  activeMatchId?: string | null;
}

type HubTab = 'REGULAR' | 'PLAYOFFS' | 'CLUB_OPS';

export function SeasonHub({
  onInspectTeam,
  onWatchMatch,
  activeMatchId,
}: SeasonHubProps) {
  const seasonYear = useCareerStore((s) => s.seasonYear);
  const userTeamId = useCareerStore((s) => s.userTeamId);
  const teams = useCareerStore((s) => s.teams);
  const phase = useCareerStore((s) => s.phase);
  const championshipHistory = useCareerStore((s) => s.championshipHistory);
  const migrationNotice = useCareerStore((s) => s.migrationNotice);
  const clubFinance = useCareerStore((s) => s.clubFinance);
  const scrimQuota = useCareerStore((s) => s.scrimQuota);
  const freeAgents = useCareerStore((s) => s.freeAgents);
  const lastSavedAt = useCareerStore((s) => s.lastSavedAt);
  const storageBackend = useCareerStore((s) => s.storageBackend);
  const returnToLobby = useCareerStore((s) => s.returnToLobby);
  const saveCurrentCareer = useCareerStore((s) => s.saveCurrentCareer);
  const dismissMigrationNotice = useCareerStore((s) => s.dismissMigrationNotice);
  const liveMatchId = useMatchStore((s) => s.matchId);

  const [activeTab, setActiveTab] = useState<HubTab>(
    phase === 'INTERNATIONAL_PLAYOFFS' || phase === 'COMPLETED'
      ? 'PLAYOFFS'
      : 'REGULAR',
  );
  const [saveFeedback, setSaveFeedback] = useState<string | null>(null);

  const userTeam = userTeamId ? teams[userTeamId] : undefined;
  const resolvedActiveMatchId = activeMatchId ?? liveMatchId;

  const handleSave = async () => {
    const backend = await saveCurrentCareer();
    setSaveFeedback(backend ? `已保存 (${backend})` : '已保存');
    setTimeout(() => setSaveFeedback(null), 2500);
  };

  return (
    <div className="broadcast-grid-bg min-h-screen px-4 py-5 sm:px-8">
      <div className="mx-auto max-w-7xl space-y-6">
        {/* Legacy Save Migration Banner */}
        {migrationNotice && (
          <div className="flex items-start justify-between gap-3 rounded-xl border border-amber-400/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
            <div className="flex items-center gap-2.5">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-300" />
              <span>{migrationNotice}</span>
            </div>
            <button
              type="button"
              onClick={dismissMigrationNotice}
              className="rounded p-1 text-amber-300 hover:bg-white/10"
              aria-label="关闭迁移提示"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Top Broadcast Club Header */}
        <header className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-white/10 bg-[#10161F] px-5 py-4">
          <div className="flex items-center gap-4">
            {userTeam && <TeamBadge team={userTeam} size="md" />}
            <div>
              <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold uppercase">
                <span className="text-[#FF4655]">VCT {seasonYear} 赛事中心</span>
                {userTeam && (
                  <>
                    <span
                      className="rounded px-1.5 py-0.5"
                      style={{
                        backgroundColor: `${REGIONS_BY_ID[userTeam.region].themeColor}22`,
                        color: REGIONS_BY_ID[userTeam.region].themeColor,
                      }}
                    >
                      {REGIONS_BY_ID[userTeam.region].nameZh}
                    </span>
                    <span className="rounded bg-[#00E5CC]/15 px-1.5 py-0.5 font-mono text-[#00E5CC]">
                      {userTeam.group} 组
                    </span>
                  </>
                )}
                <span className="rounded bg-white/10 px-1.5 py-0.5 text-slate-300">
                  {phase === 'REGULAR_SEASON'
                    ? '赛区常规赛阶段'
                    : phase === 'INTERNATIONAL_PLAYOFFS'
                      ? '8 强双败世界赛阶段'
                      : `${seasonYear} 赛季完结`}
                </span>
              </div>
              <h1 className="mt-0.5 text-xl font-black text-white">
                {userTeam?.name ?? 'VCT Club'}{' '}
                {userTeam && (
                  <span className="ml-2 font-mono text-sm font-semibold text-[#00E5CC]">
                    OVR {getTeamAverageRating(userTeam)}
                  </span>
                )}
              </h1>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {championshipHistory.length > 0 && (
              <div className="flex items-center gap-1.5 rounded-lg border border-amber-400/25 bg-amber-400/10 px-3 py-1.5 text-xs text-amber-200">
                <Crown className="h-3.5 w-3.5 text-amber-300" />
                <span>已记录 {championshipHistory.length} 届冠军</span>
              </div>
            )}

            <div className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-black/30 px-3 py-1.5 text-xs">
              <DollarSign className="h-3.5 w-3.5 text-emerald-400" />
              <span className="text-slate-400">资金</span>
              <span className="font-mono font-bold text-white tabular-nums">
                ${clubFinance.balance.toLocaleString()}
              </span>
            </div>

            {userTeam && (
              <button
                type="button"
                onClick={() => onInspectTeam(userTeam)}
                className="flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-white/10"
              >
                <Eye className="h-3.5 w-3.5 text-[#00E5CC]" />
                <span>我队阵容详情</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => void handleSave()}
              className="flex items-center gap-1.5 rounded-lg border border-[#00E5CC]/40 bg-[#00E5CC]/15 px-3 py-1.5 text-xs font-bold text-[#00E5CC] hover:bg-[#00E5CC]/25"
            >
              <Save className="h-3.5 w-3.5" />
              <span>{saveFeedback ?? '保存存档'}</span>
            </button>

            <button
              type="button"
              onClick={returnToLobby}
              className="flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-semibold text-slate-300 hover:bg-white/10 hover:text-white"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>选队大厅</span>
            </button>
          </div>
        </header>

        {/* Sub Navigation */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3">
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setActiveTab('REGULAR')}
              className={`flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-bold transition ${
                activeTab === 'REGULAR'
                  ? 'bg-[#FF4655] text-white'
                  : 'bg-[#10161F] text-slate-400 hover:text-white'
              }`}
            >
              <Calendar className="h-4 w-4" />
              <span>Alpha/Omega 常规赛</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('PLAYOFFS')}
              className={`flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-bold transition ${
                activeTab === 'PLAYOFFS'
                  ? 'bg-[#FF4655] text-white'
                  : 'bg-[#10161F] text-slate-400 hover:text-white'
              }`}
            >
              <Trophy className="h-4 w-4" />
              <span>8 强双败淘汰赛</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('CLUB_OPS')}
              className={`flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-bold transition ${
                activeTab === 'CLUB_OPS'
                  ? 'bg-[#FF4655] text-white'
                  : 'bg-[#10161F] text-slate-400 hover:text-white'
              }`}
            >
              <Briefcase className="h-4 w-4" />
              <span>俱乐部储备与自由人池</span>
            </button>
          </div>

          {lastSavedAt && (
            <span className="text-[11px] text-slate-500">
              存储后端: {storageBackend ?? 'indexeddb'} · 最近自动保存{' '}
              {new Date(lastSavedAt).toLocaleTimeString()}
            </span>
          )}
        </div>

        {/* Active View */}
        {activeTab === 'REGULAR' && (
          <RegularSeasonPanel
            onInspectTeam={onInspectTeam}
            onGoToPlayoffs={() => setActiveTab('PLAYOFFS')}
            onWatchMatch={onWatchMatch}
            activeMatchId={resolvedActiveMatchId}
          />
        )}

        {activeTab === 'PLAYOFFS' && (
          <PlayoffsBracketPanel
            onInspectTeam={onInspectTeam}
            onGoToRegular={() => setActiveTab('REGULAR')}
            onStartNextSeason={() => setActiveTab('REGULAR')}
            onWatchMatch={onWatchMatch}
            activeMatchId={resolvedActiveMatchId}
          />
        )}

        {activeTab === 'CLUB_OPS' && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            <div className="rounded-xl border border-white/10 bg-[#10161F] p-5">
              <div className="flex items-center gap-2 text-xs font-bold text-[#00E5CC] uppercase">
                <Briefcase className="h-4 w-4" />
                <span>赛间训练赛配额（Phase 5 扩展）</span>
              </div>
              <div className="mt-3 font-mono text-2xl font-black text-white tabular-nums">
                {scrimQuota.remainingThisWeek} / {scrimQuota.maxPerWeek} 场可用
              </div>
              <p className="mt-2 text-xs text-slate-400">
                已预留每周训练赛次数、历史记录与地图熟练度成长字段。
              </p>
            </div>

            <div className="rounded-xl border border-white/10 bg-[#10161F] p-5 lg:col-span-2">
              <div className="mb-3 flex items-center justify-between">
                <div className="flex items-center gap-2 text-xs font-bold text-amber-400 uppercase">
                  <Users className="h-4 w-4" />
                  <span>{seasonYear} 自由人转会市场池 ({freeAgents.length})</span>
                </div>
                <span className="text-[11px] text-slate-500">
                  Phase 5 支持奖金签约替换首发
                </span>
              </div>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                {freeAgents.map((fa) => (
                  <div
                    key={fa.id}
                    className="rounded-lg border border-white/10 bg-black/30 p-3"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-black text-white">{fa.handle}</span>
                      <span className="font-mono text-xs font-bold text-[#00E5CC]">
                        {fa.rating}
                      </span>
                    </div>
                    <div className="mt-1 text-[11px] text-slate-400">
                      {fa.role} · ${(Number(fa.marketValue ?? 0) / 1000).toFixed(0)}K
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
