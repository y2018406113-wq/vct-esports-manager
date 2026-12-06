import { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import {
  ArrowDownUp,
  ChevronRight,
  Eye,
  FolderOpen,
  Globe2,
  Play,
  Search,
  Trash2,
  Trophy,
  Users,
  X,
} from 'lucide-react';
import {
  ALL_MAP_IDS,
  MAPS_BY_ID,
  REGIONS,
  REGIONS_BY_ID,
  TEAMS_2026,
  getMapMasteryTier,
  getTeamAverageMapMastery,
  getTeamAverageRating,
  isMapActiveInPool,
} from '../../data';
import { getTeamIglStats } from '../../engine';
import { useCareerStore } from '../../store';
import type { RegionId, SeasonGroup, Team } from '../../types';
import { TeamBadge } from './TeamBadge';

interface TeamSelectLobbyProps {
  onInspectTeam: (team: Team) => void;
}

type TeamSortMode = 'OVR_DESC' | 'OVR_ASC' | 'MASTERY_DESC' | 'DEFAULT';

export function TeamSelectLobby({ onInspectTeam }: TeamSelectLobbyProps) {
  const [regionFilter, setRegionFilter] = useState<RegionId | 'ALL'>('ALL');
  const [groupFilter, setGroupFilter] = useState<SeasonGroup | 'ALL'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortMode, setSortMode] = useState<TeamSortMode>('OVR_DESC');
  const [selectedTeamId, setSelectedTeamId] = useState<string>('xlg');

  const startNewCareer = useCareerStore((s) => s.startNewCareer);
  const saveSlots = useCareerStore((s) => s.saveSlots);
  const refreshSaveSlots = useCareerStore((s) => s.refreshSaveSlots);
  const loadCareerFromSlot = useCareerStore((s) => s.loadCareerFromSlot);
  const deleteSaveSlot = useCareerStore((s) => s.deleteSaveSlot);

  useEffect(() => {
    void refreshSaveSlots();
  }, [refreshSaveSlots]);

  const filteredTeams = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();

    const matched = TEAMS_2026.filter((team) => {
      if (regionFilter !== 'ALL' && team.region !== regionFilter) return false;
      if (groupFilter !== 'ALL' && team.group !== groupFilter) return false;
      if (!query) return true;

      return (
        team.name.toLowerCase().includes(query) ||
        team.shortName.toLowerCase().includes(query) ||
        team.id.toLowerCase().includes(query) ||
        (team.transferNotes?.toLowerCase().includes(query) ?? false) ||
        team.roster.some((p) => p.handle.toLowerCase().includes(query))
      );
    });

    if (sortMode === 'DEFAULT') return matched;

    return [...matched].sort((a, b) => {
      if (sortMode === 'OVR_DESC') {
        const diff = getTeamAverageRating(b) - getTeamAverageRating(a);
        return diff !== 0 ? diff : b.budget - a.budget;
      }
      if (sortMode === 'OVR_ASC') {
        const diff = getTeamAverageRating(a) - getTeamAverageRating(b);
        return diff !== 0 ? diff : a.budget - b.budget;
      }
      const diff = getTeamAverageMapMastery(b) - getTeamAverageMapMastery(a);
      return diff !== 0 ? diff : getTeamAverageRating(b) - getTeamAverageRating(a);
    });
  }, [regionFilter, groupFilter, searchQuery, sortMode]);

  const selectedTeam =
    TEAMS_2026.find((t) => t.id === selectedTeamId) ?? TEAMS_2026[0]!;

  return (
    <div className="broadcast-grid-bg min-h-screen px-4 py-6 sm:px-8">
      <div className="mx-auto max-w-7xl space-y-6">
        {/* Hero Broadcast Banner */}
        <header className="relative overflow-hidden rounded-2xl border border-white/10 bg-gradient-to-br from-[#131B26] via-[#0E141C] to-[#1A1016] p-6 sm:p-8">
          <div className="pointer-events-none absolute -top-24 -right-24 h-64 w-64 rounded-full bg-[#FF4655]/15 blur-3xl" />
          <div className="pointer-events-none absolute -bottom-24 left-1/3 h-56 w-56 rounded-full bg-[#00E5CC]/10 blur-3xl" />

          <div className="relative flex flex-col justify-between gap-6 lg:flex-row lg:items-center">
            <div className="space-y-2.5">
              <div className="inline-flex items-center gap-2 rounded-full border border-[#FF4655]/40 bg-[#FF4655]/15 px-3 py-1 text-xs font-bold tracking-widest text-[#FF7A85] uppercase">
                <span className="h-2 w-2 animate-pulse rounded-full bg-[#FF4655]" />
                <span>VALORANT CHAMPIONS TOUR 2026</span>
              </div>
              <h1 className="text-3xl font-black tracking-tight text-white sm:text-4xl">
                VCT 2026 无畏契约电竞经理
              </h1>
              <p className="max-w-2xl text-sm leading-relaxed text-slate-300">
                执教四大赛区 48 支俱乐部与 240 名 2026 年底转会洗牌现役选手，征战「启点赛 → 圣地亚哥大师赛
                → 第一赛段 → 伦敦大师赛 → 第二赛段 → 上海全球冠军赛」完整官方六阶段年度赛历！
              </p>
            </div>

            {/* Selected Team Quick Launch Card */}
            <div className="flex flex-col gap-3 rounded-xl border border-white/15 bg-black/40 p-4 backdrop-blur-sm sm:min-w-[340px]">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <TeamBadge team={selectedTeam} size="md" />
                  <div>
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-400">
                      <span>已选执教俱乐部</span>
                      <span className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
                        {selectedTeam.group}
                      </span>
                    </div>
                    <div className="text-base font-black text-white">
                      {selectedTeam.name}
                    </div>
                    {selectedTeam.transferNotes && (
                      <div className="mt-0.5 text-[11px] font-semibold text-amber-300">
                        {selectedTeam.transferNotes}
                      </div>
                    )}
                  </div>
                </div>
                <div className="text-right">
                  <span className="font-mono text-lg font-black text-[#00E5CC] tabular-nums">
                    OVR {getTeamAverageRating(selectedTeam)}
                  </span>
                  <div className="font-mono text-[10px] text-slate-400">
                    攻 {selectedTeam.attackRating} / 防 {selectedTeam.defenseRating}
                  </div>
                </div>
              </div>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => onInspectTeam(selectedTeam)}
                  className="flex items-center justify-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-xs font-semibold text-slate-200 transition hover:bg-white/10"
                >
                  <Eye className="h-3.5 w-3.5" />
                  <span>查看阵容</span>
                </button>
                <button
                  type="button"
                  onClick={() => startNewCareer(selectedTeam.id)}
                  className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-[#FF4655] px-4 py-2 text-sm font-black tracking-wide text-white shadow-lg shadow-[#FF4655]/25 transition hover:bg-[#ff5c69]"
                >
                  <Play className="h-4 w-4 fill-current" />
                  <span>开启 2026 执教生涯</span>
                </button>
              </div>
            </div>
          </div>

          {/* Season Stats Strip */}
          <div className="relative mt-6 grid grid-cols-2 gap-3 border-t border-white/10 pt-5 sm:grid-cols-4">
            <div className="flex items-center gap-2.5 text-xs text-slate-300">
              <Globe2 className="h-4 w-4 text-[#FF4655]" />
              <span>4 大赛区 48 队 · 240 名唯一转会新阵</span>
            </div>
            <div className="flex items-center gap-2.5 text-xs text-slate-300">
              <Users className="h-4 w-4 text-[#00E5CC]" />
              <span>启点赛 + 圣地亚哥/伦敦 12 队大师赛</span>
            </div>
            <div className="flex items-center gap-2.5 text-xs text-slate-300">
              <Trophy className="h-4 w-4 text-amber-400" />
              <span>Stage 1 & 2 常规赛 + 冠军赛积分总榜</span>
            </div>
            <div className="flex items-center gap-2.5 text-xs text-slate-300">
              <ChevronRight className="h-4 w-4 text-indigo-400" />
              <span>上海全球冠军赛 16 队 GSL + 8 强双败</span>
            </div>
          </div>
        </header>

        {/* Saved Careers Bar */}
        {saveSlots.length > 0 && (
          <section className="rounded-xl border border-white/10 bg-[#10161F] p-4">
            <div className="mb-3 flex items-center gap-2 text-xs font-bold tracking-wider text-slate-300 uppercase">
              <FolderOpen className="h-4 w-4 text-[#00E5CC]" />
              <span>本地历史生涯存档 ({saveSlots.length})</span>
            </div>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
              {saveSlots.slice(0, 6).map((slot) => (
                <div
                  key={slot.slotId}
                  className="flex items-center justify-between gap-3 rounded-lg border border-white/10 bg-black/30 px-3.5 py-2.5"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-sm font-black text-white">
                        {slot.teamShortName}
                      </span>
                      <span className="text-xs text-[#00E5CC]">
                        {slot.seasonYear} · {slot.summaryLabel}
                      </span>
                    </div>
                    <div className="truncate text-[11px] text-slate-500">
                      更新于 {new Date(slot.updatedAt).toLocaleString()}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void loadCareerFromSlot(slot.slotId)}
                      className="rounded bg-[#00E5CC]/15 px-2.5 py-1 text-xs font-bold text-[#00E5CC] transition hover:bg-[#00E5CC]/25"
                    >
                      读取
                    </button>
                    <button
                      type="button"
                      onClick={() => void deleteSaveSlot(slot.slotId)}
                      className="rounded p-1.5 text-slate-500 transition hover:bg-white/10 hover:text-rose-400"
                      title="删除存档"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Filter & Search Toolbar */}
        <section className="space-y-3 rounded-xl border border-white/10 bg-[#10161F]/90 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            {/* Region Filter Tabs */}
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setRegionFilter('ALL')}
                className={`rounded-lg border px-3.5 py-2 text-xs font-bold tracking-wider uppercase transition ${
                  regionFilter === 'ALL'
                    ? 'border-[#FF4655] bg-[#FF4655]/20 text-white'
                    : 'border-white/10 bg-[#111822] text-slate-400 hover:border-white/25 hover:text-white'
                }`}
              >
                全部赛区 ({TEAMS_2026.length})
              </button>
              {REGIONS.map((region) => {
                const active = regionFilter === region.id;
                const count = TEAMS_2026.filter((t) => t.region === region.id).length;
                return (
                  <button
                    key={region.id}
                    type="button"
                    onClick={() => setRegionFilter(region.id)}
                    className={`flex items-center gap-2 rounded-lg border px-3.5 py-2 text-xs font-bold tracking-wider uppercase transition ${
                      active
                        ? 'bg-white/10 text-white'
                        : 'border-white/10 bg-[#111822] text-slate-400 hover:border-white/25 hover:text-white'
                    }`}
                    style={active ? { borderColor: region.themeColor } : undefined}
                  >
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: region.themeColor }}
                    />
                    <span>
                      {region.nameZh} ({count})
                    </span>
                  </button>
                );
              })}
            </div>

            <span className="font-mono text-xs text-slate-400 tabular-nums">
              显示 {filteredTeams.length} / {TEAMS_2026.length} 支战队
            </span>
          </div>

          {/* Search, Group Pill, and Power Sort */}
          <div className="flex flex-col gap-3 border-t border-white/10 pt-3 md:flex-row md:items-center md:justify-between">
            <div className="relative flex-1 md:max-w-md">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="搜索战队名称、简称或选手 ID（如 XLG、ZmjjKK、aspas）..."
                className="w-full rounded-lg border border-white/15 bg-[#0B0F15] py-2 pr-8 pl-9 text-xs text-white placeholder-slate-500 transition outline-none focus:border-[#00E5CC]/60"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:text-white"
                  aria-label="清空搜索"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1 rounded-lg border border-white/10 bg-[#0B0F15] p-1">
                {(
                  [
                    { id: 'ALL', label: '全部分组' },
                    { id: 'Alpha', label: 'Alpha' },
                    { id: 'Omega', label: 'Omega' },
                  ] as const
                ).map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => setGroupFilter(g.id)}
                    className={`rounded px-2.5 py-1 text-[11px] font-bold transition ${
                      groupFilter === g.id
                        ? 'bg-white/15 text-white'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {g.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#0B0F15] px-2.5 py-1.5">
                <ArrowDownUp className="h-3.5 w-3.5 text-[#00E5CC]" />
                <select
                  value={sortMode}
                  onChange={(e) => setSortMode(e.target.value as TeamSortMode)}
                  aria-label="战队排序方式"
                  className="bg-transparent text-xs font-bold text-slate-200 outline-none"
                >
                  <option value="OVR_DESC" className="bg-[#0B0F15]">
                    战力 OVR 从高到低
                  </option>
                  <option value="OVR_ASC" className="bg-[#0B0F15]">
                    战力 OVR 从低到高
                  </option>
                  <option value="MASTERY_DESC" className="bg-[#0B0F15]">
                    图池均熟从高到低
                  </option>
                  <option value="DEFAULT" className="bg-[#0B0F15]">
                    默认赛区顺序
                  </option>
                </select>
              </div>
            </div>
          </div>
        </section>

        {/* Teams Grid */}
        {filteredTeams.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-xl border border-white/10 bg-[#10161F] py-14 text-center">
            <p className="text-sm font-bold text-slate-300">
              未找到匹配「{searchQuery}」的战队或选手
            </p>
            <button
              type="button"
              onClick={() => {
                setRegionFilter('ALL');
                setGroupFilter('ALL');
                setSearchQuery('');
              }}
              className="mt-3 rounded-lg border border-white/15 bg-white/5 px-4 py-1.5 text-xs font-bold text-[#00E5CC] hover:bg-white/10"
            >
              重置筛选条件
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {filteredTeams.map((team) => {
              const region = REGIONS_BY_ID[team.region];
              const isSelected = team.id === selectedTeamId;
              const avgRating = getTeamAverageRating(team);
              const avgMastery = getTeamAverageMapMastery(team);

              return (
                <motion.div
                  key={team.id}
                  layout="position"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.16 }}
                  onClick={() => setSelectedTeamId(team.id)}
                  className={`group flex cursor-pointer flex-col justify-between rounded-xl border p-4 transition-all ${
                    isSelected
                      ? 'border-[#FF4655] bg-[#161E2B] shadow-lg shadow-[#FF4655]/15'
                      : 'border-white/10 bg-[#10161F] hover:border-white/25 hover:bg-[#131B26]'
                  }`}
                >
                  <div>
                    {/* Top Row */}
                    <div className="flex items-start justify-between gap-2.5">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <TeamBadge team={team} size="md" />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className="rounded px-1.5 py-0.5 text-[10px] font-bold uppercase"
                              style={{
                                backgroundColor: `${region.themeColor}22`,
                                color: region.themeColor,
                              }}
                            >
                              {region.shortName}
                            </span>
                            <span
                              className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                                team.group === 'Alpha'
                                  ? 'bg-[#00E5CC]/12 text-[#00E5CC]'
                                  : 'bg-amber-400/12 text-amber-300'
                              }`}
                            >
                              {team.group}
                            </span>
                            <span className="font-mono text-[10px] text-slate-400">
                              ${(team.budget / 1000).toFixed(0)}K
                            </span>
                          </div>
                          <h3 className="mt-1 truncate text-sm font-black text-white">
                            {team.name}
                          </h3>
                        </div>
                      </div>

                      <div className="shrink-0 text-right">
                        <div className="font-mono text-lg font-black text-[#00E5CC] tabular-nums">
                          {avgRating}
                        </div>
                        <div className="text-[10px] text-slate-500">OVR</div>
                      </div>
                    </div>

                    {/* Transfer Notes & Attack/Defense Style */}
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      {team.transferNotes && (
                        <span className="rounded border border-amber-400/35 bg-amber-400/10 px-1.5 py-0.5 text-[10px] font-bold text-amber-300">
                          {team.transferNotes}
                        </span>
                      )}
                      <span
                        className={`rounded px-1.5 py-0.5 font-mono text-[9px] font-bold ${
                          team.isPartner
                            ? 'bg-emerald-500/15 text-emerald-300'
                            : 'bg-white/10 text-slate-400'
                        }`}
                      >
                        {team.isPartner ? '合作席位' : '客座/晋升'}
                      </span>
                      <span className="ml-auto font-mono text-[10px] text-slate-400">
                        攻{team.attackRating}/防{team.defenseRating}
                      </span>
                    </div>

                    {/* 5-Man Roster Handles */}
                    <div className="mt-3 flex flex-wrap gap-1">
                      {team.roster.map((player) => (
                        <span
                          key={player.id}
                          title={
                            player.isIgl
                              ? `队内指挥 IGL · 阅读 ${player.iglReading ?? player.gameSense} / 战术 ${player.iglCalling ?? player.gameSense}`
                              : undefined
                          }
                          className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] font-semibold ${
                            player.isIgl
                              ? 'border-amber-400/50 bg-amber-500/10 text-amber-100'
                              : 'border-white/10 bg-black/35 text-slate-200'
                          }`}
                        >
                          {player.isIgl && (
                            <span className="rounded bg-amber-400 px-1 py-0 text-[8px] font-black text-black">
                              IGL
                            </span>
                          )}
                          <span>{player.handle}</span>
                          <span className="font-mono text-[10px] text-[#00E5CC]">
                            {player.rating}
                          </span>
                        </span>
                      ))}
                    </div>

                    {/* Team IGL Rating Row */}
                    {(() => {
                      const iglStats = getTeamIglStats(team);
                      return (
                        <div className="mt-2 flex items-center justify-between rounded border border-amber-400/20 bg-amber-500/5 px-2 py-1 text-[10px]">
                          <span className="text-amber-300/90">
                            指挥 {iglStats.iglPlayer?.handle ?? '--'}
                          </span>
                          <span className="font-mono text-amber-200">
                            阅读 {iglStats.reading} / 战术 {iglStats.calling}
                          </span>
                        </div>
                      );
                    })()}

                    {/* V26 7-Map Mastery Compact Bars */}
                    <div className="mt-3 space-y-1.5 border-t border-white/10 pt-2.5">
                      <div className="flex items-center justify-between text-[10px] text-slate-400">
                        <span>V26 排位七图熟练度</span>
                        <span className="font-mono text-amber-400 tabular-nums">
                          AVG {avgMastery}
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-x-3 gap-y-1">
                        {ALL_MAP_IDS.map((mapId) => {
                          const val = team.mapMastery[mapId] ?? 75;
                          const tier = getMapMasteryTier(val);
                          const activePool = isMapActiveInPool(mapId);
                          return (
                            <div
                              key={mapId}
                              className={`space-y-0.5 ${activePool ? '' : 'opacity-40 grayscale'}`}
                            >
                              <div className="flex justify-between text-[10px]">
                                <span className="text-slate-400">
                                  {MAPS_BY_ID[mapId].nameZh}
                                  {!activePool && ' (下架)'}
                                </span>
                                <span
                                  className={`font-mono tabular-nums ${
                                    tier === 'STRONG'
                                      ? 'font-bold text-emerald-400'
                                      : tier === 'WEAK'
                                        ? 'text-rose-400'
                                        : 'text-slate-200'
                                  }`}
                                >
                                  {val}
                                  {activePool && (tier === 'STRONG' ? '★' : tier === 'WEAK' ? '!' : '')}
                                </span>
                              </div>
                              <div className="h-1 w-full overflow-hidden rounded-full bg-white/10">
                                <div
                                  className={`h-full rounded-full ${
                                    tier === 'STRONG'
                                      ? 'bg-emerald-400'
                                      : tier === 'WEAK'
                                        ? 'bg-rose-400'
                                        : 'bg-[#00E5CC]'
                                  }`}
                                  style={{ width: `${val}%` }}
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  {/* Card Actions */}
                  <div className="mt-3.5 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onInspectTeam(team);
                      }}
                      className="flex flex-1 items-center justify-center gap-1 rounded border border-white/15 bg-white/5 py-1.5 text-xs font-semibold text-slate-200 transition hover:bg-white/10"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      <span>阵容详情</span>
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        startNewCareer(team.id);
                      }}
                      className="flex flex-1 items-center justify-center gap-1 rounded bg-[#FF4655]/90 py-1.5 text-xs font-bold text-white transition hover:bg-[#FF4655]"
                    >
                      <Play className="h-3.5 w-3.5 fill-current" />
                      <span>选队开档</span>
                    </button>
                  </div>
                </motion.div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
