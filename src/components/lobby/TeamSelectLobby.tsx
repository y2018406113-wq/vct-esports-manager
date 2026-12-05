import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import {
  ChevronRight,
  Eye,
  FolderOpen,
  Globe2,
  Play,
  Trash2,
  Trophy,
  Users,
} from 'lucide-react';
import {
  MAPS_BY_ID,
  MAP_IDS,
  REGIONS,
  REGIONS_BY_ID,
  TEAMS_2026,
  getTeamAverageMapMastery,
  getTeamAverageRating,
} from '../../data';
import { useCareerStore } from '../../store';
import type { RegionId, Team } from '../../types';
import { TeamBadge } from './TeamBadge';

interface TeamSelectLobbyProps {
  onInspectTeam: (team: Team) => void;
}

export function TeamSelectLobby({ onInspectTeam }: TeamSelectLobbyProps) {
  const [regionFilter, setRegionFilter] = useState<RegionId | 'ALL'>('ALL');
  const [selectedTeamId, setSelectedTeamId] = useState<string>('xlg');

  const startNewCareer = useCareerStore((s) => s.startNewCareer);
  const saveSlots = useCareerStore((s) => s.saveSlots);
  const refreshSaveSlots = useCareerStore((s) => s.refreshSaveSlots);
  const loadCareerFromSlot = useCareerStore((s) => s.loadCareerFromSlot);
  const deleteSaveSlot = useCareerStore((s) => s.deleteSaveSlot);

  useEffect(() => {
    void refreshSaveSlots();
  }, [refreshSaveSlots]);

  const filteredTeams =
    regionFilter === 'ALL'
      ? TEAMS_2026
      : TEAMS_2026.filter((t) => t.region === regionFilter);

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
                执教四大赛区 16 支官方合作俱乐部，统筹 80 位现役明星选手、图池熟练度与赛区常规赛积分冲刺，
                率队突围登顶 8 强世界赛冠军舞台。
              </p>
            </div>

            {/* Selected Team Quick Launch Card */}
            <div className="flex flex-col gap-3 rounded-xl border border-white/15 bg-black/40 p-4 backdrop-blur-sm sm:min-w-[330px]">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <TeamBadge team={selectedTeam} size="md" />
                  <div>
                    <div className="text-[11px] font-semibold text-slate-400">
                      已选执教俱乐部
                    </div>
                    <div className="text-base font-black text-white">
                      {selectedTeam.name}
                    </div>
                  </div>
                </div>
                <span className="font-mono text-lg font-black text-[#00E5CC] tabular-nums">
                  OVR {getTeamAverageRating(selectedTeam)}
                </span>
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
              <span>4 大赛区 · CN / APAC / AMER / EMEA</span>
            </div>
            <div className="flex items-center gap-2.5 text-xs text-slate-300">
              <Users className="h-4 w-4 text-[#00E5CC]" />
              <span>16 支俱乐部 · 80 名首发职业选手</span>
            </div>
            <div className="flex items-center gap-2.5 text-xs text-slate-300">
              <Trophy className="h-4 w-4 text-amber-400" />
              <span>24 场赛区常规赛 BO3 · 前 2 晋级世界赛</span>
            </div>
            <div className="flex items-center gap-2.5 text-xs text-slate-300">
              <ChevronRight className="h-4 w-4 text-indigo-400" />
              <span>8 强交叉淘汰赛直至世界总冠军</span>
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
                      <span className="text-xs text-[#00E5CC]">{slot.summaryLabel}</span>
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

        {/* Region Filter Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setRegionFilter('ALL')}
              className={`rounded-lg border px-4 py-2 text-xs font-bold tracking-wider uppercase transition ${
                regionFilter === 'ALL'
                  ? 'border-[#FF4655] bg-[#FF4655]/20 text-white'
                  : 'border-white/10 bg-[#111822] text-slate-400 hover:border-white/25 hover:text-white'
              }`}
            >
              全部赛区 (16)
            </button>
            {REGIONS.map((region) => {
              const active = regionFilter === region.id;
              return (
                <button
                  key={region.id}
                  type="button"
                  onClick={() => setRegionFilter(region.id)}
                  className={`flex items-center gap-2 rounded-lg border px-4 py-2 text-xs font-bold tracking-wider uppercase transition ${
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
                  <span>{region.nameZh}</span>
                </button>
              );
            })}
          </div>

          <span className="text-xs text-slate-400">
            点击卡片选中俱乐部 · 点击「详情」查看五维属性与特工池
          </span>
        </div>

        {/* 16 Teams Grid */}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
          {filteredTeams.map((team, idx) => {
            const region = REGIONS_BY_ID[team.region];
            const isSelected = team.id === selectedTeamId;
            const avgRating = getTeamAverageRating(team);
            const avgMastery = getTeamAverageMapMastery(team);

            return (
              <motion.div
                key={team.id}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: idx * 0.02 }}
                onClick={() => setSelectedTeamId(team.id)}
                className={`group cursor-pointer rounded-xl border p-4 transition-all ${
                  isSelected
                    ? 'border-[#FF4655] bg-[#161E2B] shadow-lg shadow-[#FF4655]/15'
                    : 'border-white/10 bg-[#10161F] hover:border-white/25 hover:bg-[#131B26]'
                }`}
              >
                {/* Top Row */}
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <TeamBadge team={team} size="md" />
                    <div>
                      <div className="flex items-center gap-1.5">
                        <span
                          className="rounded px-1.5 py-0.5 text-[10px] font-bold uppercase"
                          style={{
                            backgroundColor: `${region.themeColor}22`,
                            color: region.themeColor,
                          }}
                        >
                          {region.shortName}
                        </span>
                        <span className="font-mono text-[11px] text-slate-400">
                          ${(team.budget / 1000).toFixed(0)}K
                        </span>
                      </div>
                      <h3 className="mt-1 text-base font-black text-white">
                        {team.name}
                      </h3>
                    </div>
                  </div>

                  <div className="text-right">
                    <div className="font-mono text-lg font-black text-[#00E5CC] tabular-nums">
                      {avgRating}
                    </div>
                    <div className="text-[10px] text-slate-500">OVR</div>
                  </div>
                </div>

                {/* 5-Man Roster Handles */}
                <div className="mt-3.5 space-y-1.5">
                  <div className="text-[10px] font-semibold tracking-wider text-slate-500 uppercase">
                    首发五人
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {team.roster.map((player) => (
                      <span
                        key={player.id}
                        className="inline-flex items-center gap-1 rounded border border-white/10 bg-black/35 px-2 py-0.5 text-[11px] font-semibold text-slate-200"
                      >
                        <span>{player.handle}</span>
                        <span className="font-mono text-[10px] text-[#00E5CC]">
                          {player.rating}
                        </span>
                      </span>
                    ))}
                  </div>
                </div>

                {/* 4-Map Mastery Mini Bars */}
                <div className="mt-4 space-y-1.5 border-t border-white/10 pt-3">
                  <div className="flex items-center justify-between text-[10px] text-slate-400">
                    <span>四图熟练度</span>
                    <span className="font-mono text-amber-400 tabular-nums">
                      AVG {avgMastery}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-x-3 gap-y-1.5">
                    {MAP_IDS.map((mapId) => {
                      const val = team.mapMastery[mapId];
                      return (
                        <div key={mapId} className="space-y-0.5">
                          <div className="flex justify-between text-[10px]">
                            <span className="text-slate-400">
                              {MAPS_BY_ID[mapId].nameZh}
                            </span>
                            <span className="font-mono text-slate-200 tabular-nums">
                              {val}
                            </span>
                          </div>
                          <div className="h-1 w-full overflow-hidden rounded-full bg-white/10">
                            <div
                              className="h-full rounded-full bg-[#00E5CC]"
                              style={{ width: `${val}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Card Actions */}
                <div className="mt-4 flex items-center gap-2">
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
      </div>
    </div>
  );
}
