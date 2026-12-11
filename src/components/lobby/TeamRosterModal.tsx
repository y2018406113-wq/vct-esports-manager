import { AnimatePresence, motion } from 'framer-motion';
import { Award, Crown, MapPin, Shield, Sparkles, X } from 'lucide-react';
import {
  AGENTS_BY_ID,
  REGIONS_BY_ID,
  TRAIT_DEFINITIONS,
  getTeamAverageRating,
} from '../../data';
import { getTeamIglStats } from '../../engine/IglModifiers';
import { getPlayerTraits } from '../../engine/TraitModifiers';
import { useCareerStore } from '../../store';
import type { Player, PlayerRole, Team } from '../../types';
import { PlayerMoraleBadge, TeamChemistryPanel } from '../clubhouse';
import { TeamBadge } from './TeamBadge';
import { getTeamMapMastery } from './teamMapMastery';

interface TeamRosterModalProps {
  team: Team | null;
  onClose: () => void;
  onSelectTeam?: (teamId: string) => void;
  isUserTeam?: boolean;
}

const ROLE_STYLES: Record<PlayerRole, { label: string; colorClass: string }> = {
  Duelist: {
    label: '决斗 DUELIST',
    colorClass: 'border-rose-500/40 bg-rose-500/15 text-rose-300',
  },
  Initiator: {
    label: '先锋 INITIATOR',
    colorClass: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300',
  },
  Controller: {
    label: '控场 CONTROLLER',
    colorClass: 'border-indigo-500/40 bg-indigo-500/15 text-indigo-300',
  },
  Sentinel: {
    label: '哨位 SENTINEL',
    colorClass: 'border-amber-500/40 bg-amber-500/15 text-amber-300',
  },
  Flex: {
    label: '自由人 FLEX',
    colorClass: 'border-cyan-500/40 bg-cyan-500/15 text-cyan-300',
  },
};

function StatBar({ label, value }: { label: string; value: number }) {
  const barColor =
    value >= 90
      ? 'bg-[#00E5CC]'
      : value >= 84
        ? 'bg-[#38BDF8]'
        : 'bg-slate-400';

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-[11px]">
        <span className="text-slate-400">{label}</span>
        <span className="font-mono font-semibold text-slate-100 tabular-nums">{value}</span>
      </div>
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
        <div
          className={`h-full rounded-full transition-all ${barColor}`}
          style={{ width: `${value}%` }}
        />
      </div>
    </div>
  );
}

function PlayerCard({ player }: { player: Player }) {
  const roleMeta = ROLE_STYLES[player.role];
  const traits = getPlayerTraits(player);

  return (
    <div className="circuit-panel player-card flex flex-col justify-between p-4">
      <div>
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-1.5">
              <h4 className="player-handle text-white">
                {player.handle}
              </h4>
              {player.isIgl && (
                <span
                  title={`队内指挥 IGL · 阅读 ${player.iglReading ?? player.gameSense} / 战术 ${player.iglCalling ?? player.gameSense}`}
                  className="inline-flex items-center gap-1 rounded border border-amber-400/70 bg-amber-500/20 px-1.5 py-0.5 font-mono text-[10px] font-black text-amber-300"
                >
                  <Crown className="h-3 w-3" />
                  IGL
                </span>
              )}
              <span className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-300">
                {player.nationality}
              </span>
            </div>
            <p className="text-xs text-slate-400">{player.name}</p>
            {player.isIgl && (
              <div className="mt-1 inline-flex items-center gap-2 rounded bg-amber-500/10 px-2 py-0.5 font-mono text-[10px] text-amber-200">
                <span>阅读 {player.iglReading ?? player.gameSense}</span>
                <span className="text-amber-500/60">/</span>
                <span>战术 {player.iglCalling ?? player.gameSense}</span>
              </div>
            )}
          </div>
          <div className="flex flex-col items-end">
            <div className="rating-number rounded-md border border-[#FF4655]/35 bg-[#FF4655]/10 px-2 text-[#ff8992]">
              {player.rating}
            </div>
            <span className="mt-1 text-[10px] tracking-wider text-slate-500 uppercase">
              OVR
            </span>
          </div>
        </div>

        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          <span
            className={`inline-block rounded border px-2 py-0.5 text-[10px] font-bold tracking-wider uppercase ${roleMeta.colorClass}`}
          >
            {roleMeta.label}
          </span>
          {traits.map((traitId) => {
            const def = TRAIT_DEFINITIONS[traitId];
            return (
              <span
                key={traitId}
                title={def.description}
                className="cursor-help rounded border px-1.5 py-0.5 text-[10px] font-bold"
                style={{
                  borderColor: `${def.color}66`,
                  backgroundColor: `${def.color}20`,
                  color: def.color,
                }}
              >
                {def.name}
              </span>
            );
          })}
        </div>

        <PlayerMoraleBadge playerId={player.id} />

        <div className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2.5">
          <StatBar label="枪法 Aim" value={player.aim} />
          <StatBar label="意识 Sense" value={player.gameSense} />
          <StatBar label="残局 Clutch" value={player.clutch} />
          <StatBar label="道具 Utility" value={player.utility} />
          <div className="col-span-2">
            <StatBar label="抗压 Composure" value={player.composure} />
          </div>
        </div>
      </div>

      <div className="mt-4 border-t border-white/10 pt-3">
        <div className="mb-1.5 flex items-center gap-1 text-[10px] font-semibold tracking-wider text-slate-400 uppercase">
          <Sparkles className="h-3 w-3 text-[#00E5CC]" />
          <span>擅长特工池 Agent Pool</span>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {player.agentPool.map((agentId) => {
            const agent = AGENTS_BY_ID[agentId];
            return (
              <span
                key={agentId}
                className="inline-flex items-center gap-1.5 rounded border border-white/10 bg-black/30 px-2 py-0.5 text-[11px] text-slate-200"
              >
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: agent?.color ?? '#94A3B8' }}
                />
                <span>{agent?.nameZh ?? agentId}</span>
                <span className="text-[10px] text-slate-500">{agent?.name}</span>
              </span>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export function TeamRosterModal({
  team,
  onClose,
  onSelectTeam,
  isUserTeam,
}: TeamRosterModalProps) {
  const career = useCareerStore(state => team ? state : undefined);
  const mastery = team && getTeamMapMastery(team, career);
  return (
    <AnimatePresence>
      {team && mastery && (
        <motion.div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby="roster-team-title"
            className="roster-sheet max-h-[90dvh] w-full max-w-7xl overflow-y-auto"
            initial={{ opacity: 0, scale: 0.96, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 12 }}
            transition={{ duration: 0.2 }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div
              className="relative flex flex-wrap items-center justify-between gap-4 border-b border-white/10 px-6 py-5"
              style={{
                background: `linear-gradient(90deg, ${team.primaryColor}24 0%, #0D1219 55%)`,
              }}
            >
              <div className="flex items-center gap-4">
                <TeamBadge team={team} size="lg" />
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className="rounded px-2 py-0.5 text-[11px] font-bold tracking-wider uppercase"
                      style={{
                        backgroundColor: `${REGIONS_BY_ID[team.region].themeColor}22`,
                        color: REGIONS_BY_ID[team.region].themeColor,
                      }}
                    >
                      {REGIONS_BY_ID[team.region].nameZh}
                    </span>
                    <span className="rounded border border-white/15 bg-white/5 px-2 py-0.5 text-[11px] font-bold tracking-wider text-slate-300 uppercase">
                      {team.group} 组
                    </span>
                    {isUserTeam && (
                      <span className="rounded bg-[#FF4655] px-2 py-0.5 text-[11px] font-bold text-white">
                        当前执教战队
                      </span>
                    )}
                  </div>
                  <h2 id="roster-team-title" className="club-title mt-1 text-white">
                    {team.name}{' '}
                    <span className="font-mono text-base font-semibold text-slate-400">
                      [{team.shortName}]
                    </span>
                  </h2>
                  <div className="mt-1.5 flex flex-wrap items-center gap-2">
                    {team.transferNotes && (
                      <span className="rounded border border-amber-400/40 bg-amber-400/15 px-2 py-0.5 text-[11px] font-bold text-amber-200">
                        {team.transferNotes}
                      </span>
                    )}
                    <span className="rounded border border-white/10 bg-black/35 px-2 py-0.5 font-mono text-[11px] text-slate-300">
                      进攻火力 {team.attackRating} · 防守韧性 {team.defenseRating}
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-4">
                <div className="flex flex-wrap gap-4 text-right">
                  {(() => {
                    const iglStats = getTeamIglStats(team);
                    return (
                      <div>
                        <div className="text-[11px] text-amber-300/80">队伍指挥 IGL</div>
                        <div className="font-mono text-sm font-black text-amber-300 tabular-nums">
                          {iglStats.iglPlayer?.handle ?? '--'} · {iglStats.reading}/{iglStats.calling}
                        </div>
                      </div>
                    );
                  })()}
                  <div>
                    <div className="text-[11px] text-slate-400">阵容均评</div>
                    <div className="font-mono text-xl font-black text-[#00E5CC] tabular-nums">
                      {getTeamAverageRating(team)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-400">{mastery.historical ? '图池均熟' : '七图均熟'}</div>
                    <div className="font-mono text-xl font-black text-amber-400 tabular-nums">
                      {mastery.average ?? '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-400">初始预算</div>
                    <div className="font-mono text-xl font-black text-slate-100 tabular-nums">
                      ${(team.budget / 1000).toFixed(0)}K
                    </div>
                  </div>
                  <TeamChemistryPanel teamId={team.id} />
                </div>

                {onSelectTeam && (
                  <button
                    type="button"
                    onClick={() => {
                      onSelectTeam(team.id);
                      onClose();
                    }}
                    className="rounded-lg bg-[#FF4655] px-4 py-2 text-sm font-bold text-white transition hover:bg-[#ff5c69]"
                  >
                    选择执教该队
                  </button>
                )}

                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-lg border border-white/15 bg-white/5 p-2 text-slate-300 transition hover:bg-white/10 hover:text-white"
                  aria-label="关闭阵容详情"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            <div className="space-y-6 p-4 sm:p-6">
              {/* 5-Man Roster */}
              <section>
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-bold tracking-wider text-slate-300 uppercase">
                    <Shield className="h-4 w-4 text-[#00E5CC]" />
                    <span>首发五人名单 Starting Roster ({team.roster.length}/5)</span>
                  </div>
                  <div className="flex items-center gap-1.5 text-xs text-slate-400">
                    <Award className="h-3.5 w-3.5 text-amber-400" />
                    <span>数值范围 0-99 · 综合评分为五维加权派生</span>
                  </div>
                </div>
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
                  {team.roster.map((player) => (
                    <PlayerCard key={player.id} player={player} />
                  ))}
                </div>
              </section>

              {/* Map Pool */}
              <section className="circuit-panel p-4 sm:p-5" aria-label="地图熟练度">
                <div className="mb-3 flex items-center gap-2 text-xs font-bold tracking-wider text-slate-300 uppercase">
                  <MapPin className="h-4 w-4 text-[#FF4655]" />
                  <span>{mastery.title}{mastery.patch && ` · 补丁 ${mastery.patch}`}{!mastery.historical && ' Map Mastery'}</span>
                </div>
                {mastery.cards.length === 0 ? (
                  <p className="text-sm text-slate-400">当前赛程没有可确认的历史图池。</p>
                ) : mastery.historical && (
                  <p className="mb-3 text-xs text-slate-400">
                    年度实战熟练度 {mastery.recordedCount} / {mastery.cards.length} 图
                    {mastery.recordedCount < mastery.cards.length && ' · 图池均熟按有实战数值的地图计算'}
                    {mastery.version && ` · 数据版号 ${mastery.version}`}
                  </p>
                )}
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  {mastery.cards.map(({ map: mapMeta, score, samples, source, emptyReason, tier, active: activePool }) => {
                    return (
                      <div
                        key={mapMeta.id}
                        className={`rounded border p-3 ${
                          activePool
                            ? 'border-white/10 bg-black/25'
                            : 'border-white/5 bg-black/15 opacity-45 grayscale'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <div>
                            <div className="flex items-center gap-1.5">
                              <span className="text-sm font-bold text-white">
                                {mapMeta.nameZh}
                              </span>
                              {activePool ? (
                                <span
                                  className={`rounded px-1 py-0.5 text-[9px] font-bold ${
                                    tier === 'STRONG'
                                      ? 'bg-emerald-500/20 text-emerald-300'
                                      : tier === 'WEAK'
                                        ? 'bg-rose-500/20 text-rose-300'
                                        : 'bg-white/10 text-slate-400'
                                  }`}
                                >
                                  {tier === undefined ? '暂无数值' : tier === 'STRONG' ? '强图' : tier === 'WEAK' ? '弱图' : '均衡'}
                                </span>
                              ) : (
                                <span className="rounded bg-slate-700/80 px-1.5 py-0.5 text-[9px] font-bold text-slate-300">
                                  已下架
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {mapMeta.name}{mapMeta.scoreOnly ? ' · 比分模拟' : mapMeta.sideBiasLabel && ` · ${mapMeta.sideBiasLabel}`}
                            </div>
                          </div>
                          <span className="font-mono text-lg font-black text-[#00E5CC] tabular-nums">
                            {score ?? '—'}
                          </span>
                        </div>
                        {samples !== undefined && source && (
                          <div className="mt-1 flex flex-wrap items-center gap-x-2 text-[11px] text-slate-400">
                            <span>{samples} 张实战图</span>
                            {samples < 5 && <span className="text-amber-300">小样本</span>}
                            <a href={source} target="_blank" rel="noopener noreferrer" className="text-[#7CEEE0] underline">样本示例</a>
                          </div>
                        )}
                        {emptyReason && <p className="mt-1 text-[11px] text-slate-400">{emptyReason}</p>}
                        {score !== undefined && <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-white/10">
                          <div
                            className={`h-full rounded-full ${
                              tier === 'STRONG'
                                ? 'bg-emerald-400'
                                : tier === 'WEAK'
                                  ? 'bg-rose-400'
                                  : 'bg-gradient-to-r from-[#FF4655] to-[#00E5CC]'
                            }`}
                            style={{ width: `${score}%` }}
                          />
                        </div>}
                      </div>
                    );
                  })}
                </div>
              </section>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
