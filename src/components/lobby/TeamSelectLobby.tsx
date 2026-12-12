import { useEffect, useMemo, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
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
  REGIONS,
  REGIONS_BY_ID,
  TEAMS_2026,
  getTeamAverageRating,
} from '../../data';
import { getTeamIglStats } from '../../engine/IglModifiers';
import { useCareerStore } from '../../store';
import type { RegionId, SeasonGroup, Team } from '../../types';
import { TeamBadge } from './TeamBadge';
import { getTeamMapMastery } from './teamMapMastery';
import { historicalEdition, SEASON_YEARS, type CoachingEdition } from '../../data/eras/historicalSeasons';

interface TeamSelectLobbyProps {
  onInspectTeam: (team: Team) => void;
}

type TeamSortMode = 'OVR_DESC' | 'OVR_ASC' | 'MASTERY_DESC' | 'DEFAULT';

export function TeamSelectLobby({ onInspectTeam }: TeamSelectLobbyProps) {
  const reduceMotion = useReducedMotion();
  const [edition, setEdition] = useState<CoachingEdition>('classic');
  const historical = edition === 'classic' ? null : historicalEdition(edition);
  const eraTeams = historical ? historical.playableTeams : TEAMS_2026;
  const masteryByTeam = useMemo(() => new Map(eraTeams.map(team => [team.id, getTeamMapMastery(team)])), [eraTeams]);
  const changeEdition = (next: CoachingEdition) => {
    setEdition(next); setRegionFilter('ALL'); setGroupFilter('ALL'); setSearchQuery(''); setSelectedTeamId(next==='classic'?'xlg':'');
  };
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

    const matched = eraTeams.filter((team) => {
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
      const diff = (masteryByTeam.get(b.id)?.average ?? -1) - (masteryByTeam.get(a.id)?.average ?? -1);
      return diff !== 0 ? diff : getTeamAverageRating(b) - getTeamAverageRating(a);
    });
  }, [eraTeams, masteryByTeam, regionFilter, groupFilter, searchQuery, sortMode]);

  const selectedTeam = eraTeams.find((t) => t.id === selectedTeamId);

  return (
    <motion.div initial={reduceMotion ? false : { opacity: 0.6 }} animate={{ opacity: 1 }} transition={{ duration: 0.16 }} className="broadcast-grid-bg min-h-screen px-gutter py-5">
      <div className="mx-auto max-w-7xl space-y-4">
        <header className="lobby-hero">
          <section className="hero-copy" aria-label="选择执教年份">
            <div className="circuit-eyebrow"><span aria-hidden="true" className="signal-line" />新建生涯 · 选择执教年份</div>
            <h1 className="hero-title">
              <motion.span key={edition} className="hero-season" initial={reduceMotion ? false : { opacity: 0.35 }}
                animate={{ opacity: 1 }} transition={{ duration: 0.18 }}>
                {historical ? historical.year : '2026'}
              </motion.span>
              {historical ? '历史赛季' : '经典模式'}
            </h1>
            <p className="hero-summary">
              {historical
                ? '查看当年阵容与赛历，已开放赛季从启点赛开档。'
                : '使用 2026 年底转会阵容，从启点赛一路执教到上海全球冠军赛。'}
            </p>
            <div className="year-rail" role="group" aria-label="执教年份">
              {(['classic', ...SEASON_YEARS] as const).map((id) => (
                <button key={id} type="button" aria-pressed={edition===id} onClick={()=>changeEdition(id)}
                  className="vct-display">
                  {id==='classic'?'经典数据库':id}
                </button>
              ))}
            </div>
          </section>
          <div className="launch-desk">
            {/* Saved Careers Bar */}
            {saveSlots.length > 0 && (
              <section className="save-strip" aria-labelledby="career-saves-title">
                <div className="vct-section-label mb-2 flex items-center gap-2 text-copy">
                  <FolderOpen className="h-4 w-4 text-muted" />
                  <h2 id="career-saves-title">本地生涯存档 ({saveSlots.length})</h2>
                </div>
                <div className="grid max-h-52 gap-2 overflow-y-auto">
                  {saveSlots.map((slot) => (
                    <div
                      key={slot.slotId}
                      className="flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-x-2">
                          <span className="vct-display text-base text-ink">
                            {slot.teamShortName}
                          </span>
                          <span className="text-xs font-semibold text-good">
                            {slot.seasonYear} · {slot.historical?.dynasty ? `王朝 · ${slot.historical.dynasty.openingYear} 开档 · ` : ''}{slot.summaryLabel}
                          </span>
                        </div>
                        <div className="text-[11px] text-muted">
                          更新于 {new Date(slot.updatedAt).toLocaleString()}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() => void loadCareerFromSlot(slot.slotId)}
                          className="circuit-cta min-h-11 px-5 text-sm"
                        >
                          读取
                        </button>
                        <button
                          type="button"
                          onClick={() => void deleteSaveSlot(slot.slotId)}
                          className="grid min-h-11 min-w-11 place-items-center rounded-control p-1.5 text-muted transition hover:bg-hover hover:text-attack"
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

            <div className="circuit-eyebrow">{historical ? historical.year : '2026'} · {historical ? '历史赛季' : '经典数据库'}</div>
            {/* Selected Team Quick Launch Card */}
            {selectedTeam ? <div className="launch-card">
              <div className="flex items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-3">
                  <TeamBadge team={selectedTeam} size="md" />
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold text-muted">
                      <span>已选执教俱乐部</span>
                      <span className="rounded border border-line bg-raised px-1.5 py-0.5 font-mono text-[11px] text-copy">
                        {selectedTeam.group}
                      </span>
                    </div>
                    <div className="club-name mt-0.5 text-ink">
                      {selectedTeam.name}
                    </div>
                    {selectedTeam.transferNotes && (
                      <div className="mt-0.5 text-[11px] font-semibold text-warn">
                        {selectedTeam.transferNotes}
                      </div>
                    )}
                  </div>
                </div>
                <div className="shrink-0 text-right">
                  <div className="rating-number text-ink">
                    {getTeamAverageRating(selectedTeam)}
                  </div>
                  <div className="mt-0.5 font-mono text-[11px] text-muted tabular-nums">
                    OVR · 攻{selectedTeam.attackRating}/防{selectedTeam.defenseRating}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => onInspectTeam(selectedTeam)}
                  className="flex min-h-11 items-center justify-center gap-1.5 rounded-board border border-rule bg-raised px-3 py-2 text-xs font-semibold text-copy transition hover:border-rule hover:bg-hover hover:text-ink"
                >
                  <Eye className="h-3.5 w-3.5" />
                  <span>查看阵容</span>
                </button>
                <button
                  type="button"
                  onClick={() => startNewCareer(selectedTeam.id)}
                  className="new-career flex min-h-11 flex-1 items-center justify-center gap-2 px-3 py-2.5 text-sm"
                >
                  <Play className="h-4 w-4 fill-current" />
                  <span>{historical ? `从 ${historical.year} 开启执教生涯` : '开启 2026 执教生涯'}</span>
                </button>
              </div>
            </div> : <div className="launch-card text-sm text-copy">
              {eraTeams.length > 0 ? '请在下方选择要执教的战队。' : '当年资料尚未达到开档要求。下方可查看分赛区状态。'}
            </div>}
          </div>
        </header>

        <section className="season-facts" aria-label="赛季资料">
          {!historical && <div className="hero-facts grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="flex items-center gap-2.5 text-xs text-copy">
              <Globe2 className="h-4 w-4 text-muted" />
              <span>4 大赛区 48 队 · 240 名唯一转会新阵</span>
            </div>
            <div className="flex items-center gap-2.5 text-xs text-copy">
              <Users className="h-4 w-4 text-good" />
              <span>启点赛 + 圣地亚哥/伦敦 12 队大师赛</span>
            </div>
            <div className="flex items-center gap-2.5 text-xs text-copy">
              <Trophy className="h-4 w-4 text-warn" />
              <span>Stage 1 & 2 常规赛 + 冠军赛积分总榜</span>
            </div>
            <div className="flex items-center gap-2.5 text-xs text-copy">
              <ChevronRight className="h-4 w-4 text-info" />
              <span>上海全球冠军赛 16 队 GSL + 8 强双败</span>
            </div>
          </div>}
          {historical ? <>
            <p className="text-sm text-copy">可开档：{historical.playableTeams.length} 支队伍 / {historical.regions.filter((r)=>r.stage1).length} 个赛区。{edition===2024?'从当年启点赛开档。大师赛资格由本档成绩决定，首尔冠军赛沿用实录 16 席。':historical.playableTeams.length>0?'从当年赛区启点赛开档，本档成绩决定晋级。':''}</p>
            <ul className="region-sheet grid gap-3 text-xs sm:grid-cols-2 xl:grid-cols-4">
              {historical.regions.map((r)=>(
                <li key={r.region} className="min-w-0 wrap-anywhere">
                  <span className="font-semibold text-ink">{REGIONS_BY_ID[r.region].nameZh}</span>
                  <p className="mt-1 text-copy">
                    {r.stage1 ? `可开档 · ${r.teams.length} 队 · 第一赛段 ${r.stage1.fixtures.length} 场${r.stage2 ? `，第二赛段 ${r.stage2.fixtures.length} 场` : '；第二赛段待核'}`
                      : `${r.registration==='projected'?'赛前资料（非已完赛）':r.registration==='verified'?'已核参赛名单':'资料核验中'} · 已录 ${r.confirmedClubs.length || r.reportedTeamCount}${r.expectedTeamCount ? ` / ${r.expectedTeamCount}` : ''} 队 · ${r.reason}`}
                  </p>
                  {!r.stage1 && r.clubLabels.length > 0 && <p className="mt-1 text-xs text-muted">已录入：{r.clubLabels.join('、')}</p>}
                  {r.confirmedClubs.length > 0 && (
                    <details className="mt-2">
                      <summary className="text-sm text-good">查看已确认资格 {r.confirmedClubs.length}{r.expectedTeamCount ? ` / ${r.expectedTeamCount}` : ''} 家</summary>
                      <ul className="mt-2 space-y-1.5 text-xs text-copy">
                        {r.confirmedClubs.map((club)=> <li key={club.id}>
                          <strong>{club.name}</strong> · {club.qualification === 'partner' ? '合作/直邀' : '已确认资格'}
                          {club.sourceUrl?.startsWith('https://') && <a href={club.sourceUrl} target="_blank" rel="noopener noreferrer" className="ml-1 text-good underline">资格来源</a>}
                          {club.announcedRoster?.length && <div className="mt-0.5 text-muted">
                            官宣名单（非首场锁定）：{club.announcedRoster.map((p)=>p.handle).join(' / ')}
                            {club.rosterSourceUrls?.[0]?.startsWith('https://') && <a href={club.rosterSourceUrls[0]} target="_blank" rel="noopener noreferrer" className="ml-1 text-good underline">查看公告</a>}
                            {club.announcedRoster.some((p)=>p.preseasonProjection) && <p>2026 数据的赛前参考（非 2027 实绩）：{club.announcedRoster.flatMap((p)=>p.preseasonProjection?.basedOnSeason===2026 ? [`${p.handle} ${p.preseasonProjection.estimateOVR}`] : []).join(' / ')}</p>}
                          </div>}
                        </li>)}
                      </ul>
                    </details>
                  )}
                  {r.label && <p className="mt-1 text-xs text-muted">{r.label}</p>}
                </li>
              ))}
            </ul>
          </> : <p className="text-sm text-copy">经典数据库保留原版内容和存档，原模拟年份不等于独立认证的历史年份。</p>}
        </section>

        {/* Filter & Search Toolbar */}
        {eraTeams.length > 0 && <>
        <section className="space-y-3 border-y border-line py-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            {/* Region Filter Tabs */}
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setRegionFilter('ALL')}
                className={`min-h-11 rounded-control border px-3 py-1.5 text-xs font-bold tracking-wider uppercase transition ${
                  regionFilter === 'ALL'
                    ? 'border-key/70 bg-key/16 text-ink'
                    : 'border-line bg-void text-muted hover:border-rule hover:text-ink'
                }`}
              >
                全部赛区 ({eraTeams.length})
              </button>
              {REGIONS.map((region) => {
                const active = regionFilter === region.id;
                const count = eraTeams.filter((t) => t.region === region.id).length;
                return (
                  <button
                    key={region.id}
                    type="button"
                    onClick={() => setRegionFilter(region.id)}
                    className={`flex items-center gap-2 min-h-11 rounded-control border px-3 py-1.5 text-xs font-bold tracking-wider uppercase transition ${
                      active
                        ? 'bg-hover text-ink'
                        : 'border-line bg-void text-muted hover:border-rule hover:text-ink'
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

            <span className="font-mono text-xs text-muted tabular-nums">
              显示 {filteredTeams.length} / {eraTeams.length} 支战队
            </span>
          </div>

          {/* Search, Group Pill, and Power Sort */}
          <div className="flex flex-col gap-3 border-t border-line pt-3 md:flex-row md:items-center md:justify-between">
            <div className="relative flex-1 md:max-w-md">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="搜索战队名称、简称或选手 ID（如 XLG、ZmjjKK、aspas）..."
                className="w-full min-h-11 rounded-board border border-line bg-void py-2 pr-8 pl-9 text-xs text-ink placeholder-muted transition focus:border-good/60"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded p-0.5 text-muted hover:text-ink"
                  aria-label="清空搜索"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="vct-inset flex items-center gap-1 rounded-board p-1">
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
                    className={`min-h-9 rounded-control px-2.5 py-1 text-xs font-bold transition ${
                      groupFilter === g.id
                        ? 'bg-white/14 text-ink'
                        : 'text-muted hover:text-ink'
                    }`}
                  >
                    {g.label}
                  </button>
                ))}
              </div>

              <div className="vct-inset flex items-center gap-1.5 rounded-board px-2.5 py-1.5">
                <ArrowDownUp className="h-3.5 w-3.5 text-good" />
                <select
                  value={sortMode}
                  onChange={(e) => setSortMode(e.target.value as TeamSortMode)}
                  aria-label="战队排序方式"
                  className="min-h-8 bg-transparent text-xs font-bold text-copy"
                >
                  <option value="OVR_DESC" className="bg-void">
                    战力 OVR 从高到低
                  </option>
                  <option value="OVR_ASC" className="bg-void">
                    战力 OVR 从低到高
                  </option>
                  <option value="MASTERY_DESC" className="bg-void">
                    图池均熟从高到低
                  </option>
                  <option value="DEFAULT" className="bg-void">
                    默认赛区顺序
                  </option>
                </select>
              </div>
            </div>
          </div>
        </section>

        {/* Teams Grid */}
        {filteredTeams.length === 0 ? (
          <div className="circuit-panel flex flex-col items-center justify-center py-14 text-center">
            <p className="text-sm font-bold text-copy">
              未找到匹配「{searchQuery}」的战队或选手
            </p>
            <button
              type="button"
              onClick={() => {
                setRegionFilter('ALL');
                setGroupFilter('ALL');
                setSearchQuery('');
              }}
              className="mt-3 rounded-board border border-rule bg-raised px-4 py-1.5 text-xs font-bold text-good transition hover:bg-hover"
            >
              重置筛选条件
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {filteredTeams.map((team) => {
              const region = REGIONS_BY_ID[team.region];
              const isSelected = team.id === selectedTeam?.id;
              const avgRating = getTeamAverageRating(team);
              const mastery = masteryByTeam.get(team.id)!;

              return (
                <motion.div
                  key={team.id}
                  data-team-id={team.id}
                  layout={reduceMotion ? false : "position"}
                  whileHover={reduceMotion ? undefined : { y: -2 }}
                  initial={reduceMotion ? false : { opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.16 }}
                  onClick={() => setSelectedTeamId(team.id)}
                  className={`team-card group flex cursor-pointer flex-col justify-between rounded-board border p-4 transition-colors ${
                    isSelected
                      ? 'border-key/85 bg-raised'
                      : 'border-line bg-panel hover:border-rule'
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
                              className="rounded px-1.5 py-0.5 text-[11px] font-bold uppercase"
                              style={{
                                backgroundColor: `${region.themeColor}20`,
                                color: region.themeColor,
                              }}
                            >
                              {region.shortName}
                            </span>
                            <span
                              className={`rounded px-1.5 py-0.5 font-mono text-[11px] font-bold ${
                                team.group === 'Alpha'
                                  ? 'bg-good/12 text-good'
                                  : 'bg-warn/12 text-warn'
                              }`}
                            >
                              {team.group}
                            </span>
                            <span className="font-mono text-[11px] text-muted tabular-nums">
                              ${(team.budget / 1000).toFixed(0)}K
                            </span>
                          </div>
                          <h3 className="club-name mt-1 text-ink">
                            {team.name}
                          </h3>
                        </div>
                      </div>

                      <div className="shrink-0 text-right">
                        <div className="rating-number text-ink">
                          {avgRating}
                        </div>
                        <div className="font-mono text-[11px] tracking-wider text-muted">
                          OVR
                        </div>
                      </div>
                    </div>

                    {/* Transfer Notes & Attack/Defense Style */}
                    <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                      {team.transferNotes && (
                        <span className="text-[11px] leading-5 text-muted">
                          {team.transferNotes}
                        </span>
                      )}
                      <span
                        className={`rounded px-1.5 py-0.5 font-mono text-[11px] font-bold ${
                          team.isPartner
                            ? 'text-good'
                            : 'bg-hover text-muted'
                        }`}
                      >
                        {team.isPartner ? '合作席位' : '客座/晋升'}
                      </span>
                      <span className="ml-auto font-mono text-[11px] text-muted tabular-nums">
                        攻{team.attackRating}/防{team.defenseRating}
                      </span>
                    </div>

                    {/* 5-Man Roster Handles */}
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {team.roster.map((player) => (
                        <span
                          key={player.id}
                          title={
                            player.isIgl
                              ? `队内指挥 IGL · 阅读 ${player.iglReading ?? player.gameSense} / 战术 ${player.iglCalling ?? player.gameSense}`
                              : undefined
                          }
                          className={`inline-flex items-center gap-1 pr-1.5 py-0.5 text-xs font-semibold ${
                            player.isIgl
                              ? 'text-warn'
                              : 'text-copy'
                          }`}
                        >
                          {player.isIgl && (
                            <span className="rounded bg-warn px-1 py-0 text-[8px] font-black text-void">
                              IGL
                            </span>
                          )}
                          <span>{player.handle}</span>
                          <span className="font-mono text-[11px] text-good tabular-nums">
                            {player.rating}
                          </span>
                        </span>
                      ))}
                    </div>

                    {/* Team IGL Rating Row */}
                    {(() => {
                      const iglStats = getTeamIglStats(team);
                      return (
                        <div className="mt-2 flex items-center justify-between border-t border-line pt-2 text-[11px]">
                          <span className="text-warn/90">
                            指挥 {iglStats.iglPlayer?.handle ?? '--'}
                          </span>
                          <span className="font-mono text-warn tabular-nums">
                            阅读 {iglStats.reading} / 战术 {iglStats.calling}
                          </span>
                        </div>
                      );
                    })()}

                    {/* Map Mastery Compact Bars */}
                    <div className="mt-3 space-y-1.5 border-t border-line pt-2.5">
                      <div className="flex items-center justify-between text-[11px] text-muted">
                        <span>{historical ? `${mastery.title} · 全年实战` : 'V26 排位七图熟练度'}</span>
                        <span className="font-mono text-warn tabular-nums">
                          {historical ? '图池均熟' : 'AVG'} {mastery.average ?? '—'}
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-x-3 gap-y-1">
                        {mastery.cards.map(({ map, score, samples, emptyReason, tier, active: activePool }) => {
                          return (
                            <div
                              key={map.id}
                              className={`space-y-0.5 ${activePool ? '' : 'opacity-40 grayscale'}`}
                              title={samples === undefined ? undefined : `${samples} 张实战图`}
                            >
                              <div className="flex justify-between text-[11px]">
                                <span className="text-muted">
                                  {map.nameZh}
                                  {!activePool && ' (下架)'}
                                </span>
                                <span
                                  className={`font-mono tabular-nums ${
                                    tier === 'STRONG'
                                      ? 'font-bold text-good'
                                      : tier === 'WEAK'
                                        ? 'text-attack'
                                        : 'text-copy'
                                  }`}
                                >
                                  {score ?? (historical ? '暂无数值' : '—')}
                                  {activePool && (tier === 'STRONG' ? '★' : tier === 'WEAK' ? '!' : '')}
                                </span>
                              </div>
                              {emptyReason && <div className="text-[11px] leading-tight text-muted">{emptyReason}</div>}
                              {samples !== undefined && samples < 5 && <div className="text-[11px] text-warn">小样本</div>}
                              {score !== undefined && <div className="h-1 w-full overflow-hidden rounded-full bg-hover">
                                <div
                                  className={`h-full rounded-full ${
                                    tier === 'STRONG'
                                      ? 'bg-good'
                                      : tier === 'WEAK'
                                        ? 'bg-attack'
                                        : 'bg-good'
                                  }`}
                                  style={{ width: `${score}%` }}
                                />
                              </div>}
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
                      className="flex min-h-11 flex-1 items-center justify-center gap-1 rounded-board border border-line bg-raised py-1.5 text-xs font-semibold text-copy transition hover:border-rule hover:bg-hover hover:text-ink"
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
                      className="flex min-h-11 flex-1 items-center justify-center gap-1 rounded-control border border-rule text-xs font-bold text-ink transition hover:bg-key hover:text-void"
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
        </>}
      </div>
    </motion.div>
  );
}
