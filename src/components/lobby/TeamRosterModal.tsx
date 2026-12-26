import { GenerationalBadge } from './AgentTraining';
import { countryRegionLabel } from '../../data/residency';
import { useRef, useState } from 'react';
import { BenchRotation } from './BenchRotation';
import { ContractDesk } from './ContractDesk';
import { LineupCohesion } from './LineupCohesion';
import { registrationSummary } from '../../store/transferEngine';
import { MapMasteryForm, MapPractice, MasteryTip } from './MapPractice';
import { MapAgentPresets } from './MapAgentPresets';
import { liveMatchScope } from '../../store/useCareerStore';
import { ageStage, profile, rosterAgeYear } from '../../store/playerDevelopment';
import { playerStyle, STYLE_AXES } from '../../data/playerStyle';
import { sideSkillScore } from '../../data/playerSideSkills';
import { publishedBirth } from '../../data/playerBiographies';
import { useCoachDialog } from './useCoachDialog';
import { Award, Crown, MapPin, Pencil, Shield, Sparkles, X } from 'lucide-react';
import {
  AGENTS_BY_ID,
  REGIONS_BY_ID,
  TRAIT_DEFINITIONS,
  getTeamAverageRating,
} from '../../data';
import { callStyle, getIglStats, getTeamIgl, getTeamIglStats } from '../../engine/IglModifiers';
import { getPlayerTraits } from '../../engine/TraitModifiers';
import { useCareerStore } from '../../store';
import type { Player, PlayerRole, Team } from '../../types';
import { PlayerSeasonAcs } from '../clubhouse/PlayerSeasonAcs';
import { PlayerMoraleBadge, TeamChemistryPanel } from '../clubhouse';
import { PlayerHonorsButton } from '../reports/PlayerHonors';
import { RosterEdit, useInspectedTeam } from './PlayerWorkshop';
import { ImportSlots, RegionBadge } from './PlayerRegion';
import { ClubMark } from './ClubMark';
import { getTeamMapMastery } from './teamMapMastery';

interface TeamRosterModalProps {
  team: Team | null;
  onClose: () => void;
  onSelectTeam?: (teamId: string) => void;
  isUserTeam?: boolean;
  onEditCustom?: (id: string) => void;
}

const ROLE_STYLES: Record<PlayerRole, { label: string; colorClass: string }> = {
  Duelist: {
    label: '决斗 DUELIST',
    colorClass: 'border-rose-500/40 bg-rose-500/15 text-attack',
  },
  Initiator: {
    label: '先锋 INITIATOR',
    colorClass: 'border-emerald-500/40 bg-emerald-500/15 text-good',
  },
  Controller: {
    label: '控场 CONTROLLER',
    colorClass: 'border-indigo-500/40 bg-indigo-500/15 text-indigo-300',
  },
  Sentinel: {
    label: '哨位 SENTINEL',
    colorClass: 'border-amber-500/40 bg-warn/15 text-warn',
  },
  Flex: {
    label: '自由人 FLEX',
    colorClass: 'border-cyan-500/40 bg-cyan-500/15 text-info',
  },
};

function StatBar({ label, value }: { label: string; value: number }) {
  const barColor =
    value >= 90
      ? 'bg-good'
      : value >= 84
        ? 'bg-info'
        : 'bg-slate-400';

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-[11px]">
        <span className="text-muted">{label}</span>
        <span className="font-mono font-semibold text-ink tabular-nums">{value}</span>
      </div>
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-hover">
        <div
          className={`h-full rounded-full transition-all ${barColor}`}
          style={{ width: `${value}%` }}
        />
      </div>
    </div>
  );
}

function PlayerCard({ player, team, onPin, locked, onEditCustom }: {
  onEditCustom?: TeamRosterModalProps['onEditCustom'];
  player: Player; team: Team; onPin?: (id: string) => void; locked: boolean;
}) {
  const isIgl = getTeamIgl(team)?.id === player.id;
  const stats = getIglStats(player);
  const style = { tempo: '快攻', patient: '运营', balanced: '均衡' }[callStyle(stats)];
  const profileYear = useCareerStore(s => rosterAgeYear(s,team.id));
  const life = profile(player, profileYear);
  const publicBirth = publishedBirth(player);
  const roleMeta = ROLE_STYLES[player.role];
  const traits = getPlayerTraits(player);
  const micro = playerStyle(player);

  return (
    <div data-captain={!!onPin && isIgl}
      className="player-card flex min-w-0 flex-col justify-between bg-panel p-3 data-[captain=true]:bg-linear-to-b data-[captain=true]:from-warn/10 data-[captain=true]:to-transparent data-[captain=true]:inset-ring-1 data-[captain=true]:inset-ring-warn/60">
      <div>
        <div className={onPin ? "flex min-h-20 items-start justify-between gap-2" : "flex items-start justify-between gap-3"}>
          <div>
            <div className="flex flex-wrap items-center gap-1.5">
              <h4 className="player-handle text-ink">
                {player.handle}
              </h4>
              {isIgl && (
                <span
                  role="img" aria-label="队内指挥 IGL" title={`队内指挥 IGL · 阅读 ${player.iglReading ?? player.gameSense} / 战术 ${player.iglCalling ?? player.gameSense}`}
                  className="inline-flex items-center gap-1 rounded border border-warn/70 bg-warn/20 px-1.5 py-0.5 font-mono text-[11px] font-black text-warn"
                >
                  <Crown className="h-3 w-3" />
                  IGL
                </span>
              )}
              <span className="rounded bg-hover px-1.5 py-0.5 font-mono text-[11px] font-semibold text-copy">
                {countryRegionLabel(player.nationality)}
              </span>
              <RegionBadge player={player} team={team} />
            </div>
            <p className="text-xs text-muted">{player.customProfile
              ? '自创选手 · 指挥 ' + player.iglCalling : player.name}</p>
            <div className="mt-1 flex flex-wrap items-center gap-1 text-xs">
              <span className={life.age < 22 ? 'text-good' : life.age < 27 ? 'text-info' : 'text-warn'}>
                {ageStage(life.age)}
              </span>
              <span className="text-muted" title={publicBirth && life.birthYear === publicBirth.year
                ? `公开出生资料：${publicBirth.date ?? publicBirth.year} · 按 ${profileYear} 赛季年末计龄`
                : life.simulatedAge ? '未查到可核实的公开出生年，显示游戏模拟年龄' : `按 ${profileYear} 赛季年末计龄`}>
                {life.simulatedAge ? '模拟 ' : ''}{life.age} 岁 · POT {life.potential} <GenerationalBadge player={player}/>
              </span>
              {publicBirth?.birthSource && <a className="text-info underline underline-offset-2"
                href={publicBirth.birthSource} target="_blank" rel="noreferrer" aria-label={player.handle + ' 的公开出生资料'}>出生资料</a>}
            </div>
            {isIgl && !onPin && (
              <div className="mt-1 inline-flex items-center gap-2 rounded bg-warn/10 px-2 py-0.5 font-mono text-[11px] text-warn">
                <span>阅读 {player.iglReading ?? player.gameSense}</span>
                <span className="text-amber-500/60">/</span>
                <span>战术 {player.iglCalling ?? player.gameSense}</span>
              </div>
            )}
          </div>
          <div className="flex flex-col items-end">
            <div className="rating-number text-ink">
              {player.rating}
            </div>
            <span className="mt-1 text-[11px] tracking-wider text-muted uppercase">
              OVR
            </span>
          </div>
        </div>

        {onPin && <div className="flex flex-wrap items-center justify-between gap-1 text-xs tabular-nums text-copy">
          <strong className="text-warn">{style}</strong>
          <span>阅读 {stats.reading}</span>
          <span>战术 {stats.calling}</span>
        </div>}
        {onPin && (
          <button type="button" data-testid={'pin-igl-' + player.id} aria-pressed={isIgl}
            aria-label={player.handle + (isIgl ? ' 已锁定指挥' : ' 设为指挥')}
            disabled={isIgl || locked} onClick={() => onPin(player.id)}
            className="mt-3 flex min-h-10 w-full items-center justify-center gap-2 rounded-control border border-rule bg-raised text-sm font-bold text-copy transition hover:enabled:border-warn hover:enabled:text-warn aria-pressed:border-warn/50 aria-pressed:bg-warn/10 aria-pressed:text-warn disabled:cursor-default">
            <Crown size={16} aria-hidden="true" fill={isIgl ? 'currentColor' : 'none'}/>
            {isIgl ? '已锁定指挥' : '设为指挥'}
          </button>
        )}
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          <span
            className={`inline-block rounded border px-2 py-0.5 text-[11px] font-bold tracking-wider uppercase ${roleMeta.colorClass}`}
          >
            {roleMeta.label}
          </span>
          {traits.map((traitId) => {
            const def = TRAIT_DEFINITIONS[traitId];
            return (
              <span
                key={traitId}
                title={def.description}
                className="cursor-help rounded border px-1.5 py-0.5 text-[11px] font-bold"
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

        {player.customProfile && onEditCustom ?
          <div className="pw-card-tools">
            <button type="button" aria-label={'编辑自创选手 ' + player.handle} onClick={() => onEditCustom(player.id)}>
              <Pencil size={13} aria-hidden="true" /> 编辑自创选手
            </button>
          </div> : <RosterEdit player={player} team={team} />}
        <PlayerHonorsButton player={player}/>
        <PlayerSeasonAcs player={player}/>
        <PlayerMoraleBadge playerId={player.id} />

        <div className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2.5">
          {player.customProfile && <>
            <StatBar label="个人进攻" value={sideSkillScore(player.customProfile.attackSkill)} />
            <StatBar label="个人防守" value={sideSkillScore(player.customProfile.defenseSkill)} />
          </>}
          <StatBar label="枪法 Aim" value={player.aim} />
          <StatBar label="意识 Sense" value={player.gameSense} />
          <StatBar label="残局 Clutch" value={player.clutch} />
          <StatBar label="道具 Utility" value={player.utility} />
          <div className="col-span-2">
            <StatBar label="抗压 Composure" value={player.composure} />
          </div>
          <div className="col-span-2 border-t border-line pt-2 text-xs text-muted">
            实战倾向 · {player.customProfile?.microStyle ? '手动设定' : '游戏推演'}
          </div>
          {STYLE_AXES.map(([axis, label]) => <StatBar key={axis} label={label} value={micro[axis]} />)}
        </div>
      </div>

      <div className="mt-4 border-t border-line pt-3">
        <div className="mb-1.5 flex items-center gap-1 text-[11px] font-semibold tracking-wider text-muted uppercase">
          <Sparkles className="h-3 w-3 text-good" />
          <span>擅长特工池 Agent Pool</span>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {player.agentPool.map((agentId) => {
            const agent = AGENTS_BY_ID[agentId];
            return (
              <span
                key={agentId}
                className="inline-flex items-center gap-1.5 rounded py-0.5 pr-2 text-[11px] text-copy"
              >
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: agent?.color ?? 'var(--color-muted)' }}
                />
                <span>{agent?.nameZh ?? agentId}</span>
                <span className="text-[11px] text-muted">{agent?.name}</span>
              </span>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export function TeamRosterModal({
  team: inspected,
  onClose,
  onSelectTeam,
  isUserTeam,
  onEditCustom,
}: TeamRosterModalProps) {
  const [error, setError] = useState('');
  const mapPool = useRef<HTMLElement>(null);
  const team = useInspectedTeam(inspected);
  const career = useCareerStore(state => team ? state : undefined);
  const mastery = team && getTeamMapMastery(team, career);
  const dialog = useCoachDialog(Boolean(team && mastery));
  if (!team || !mastery) return null;
  const onPin = isUserTeam && career?.activeSlotId && team.id === career.userTeamId
    ? (id: string) => setError(career.designateIgl(id) ? '' : '当前无法切换指挥，请确认本场已结束。')
    : undefined;
  const locked = Boolean(career?.activeLiveMatch || career?.preparation);
  const bench = onPin && career ? registrationSummary(career,team).bench : team.reserves;
  return (
    <dialog ref={dialog} aria-labelledby="roster-team-title" onCancel={onClose}
      onClick={e => { if (e.target === e.currentTarget) onClose(); }}
      className="roster-sheet fixed inset-0 m-auto max-h-[90dvh] w-[min(80rem,96vw)] max-w-none overflow-y-auto text-ink backdrop:bg-black/80">
      <div>
        <button type="button" data-dialog-start onClick={onClose}
          className="roster-close" aria-label="关闭阵容详情">
          <X size={20} />
        </button>
            {/* Header */}
            <div
              className="roster-head relative flex flex-wrap items-center justify-between gap-4 border-b border-line py-4 pr-16 pl-4"
              style={{
                background: `linear-gradient(90deg, ${team.primaryColor}24 0%, var(--color-panel) 55%)`,
              }}
            >
              <div className="flex items-center gap-4">
                <ClubMark team={team}/>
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
                    <span className="rounded border border-rule bg-raised px-2 py-0.5 text-[11px] font-bold tracking-wider text-copy uppercase">
                      {team.group} 组
                    </span>
                    {isUserTeam && (
                      <span className="rounded bg-key px-2 py-0.5 text-[11px] font-bold text-void">
                        当前执教战队
                      </span>
                    )}
                  </div>
                  <h2 id="roster-team-title" className="club-title mt-1 wrap-anywhere text-ink">
                    {team.name}{' '}
                    <span className="font-mono text-base font-semibold text-muted">
                      [{team.shortName}]
                    </span>
                  </h2>
                  <div className="mt-1.5 flex flex-wrap items-center gap-2">
                    {team.transferNotes && (
                      <span className="rounded border border-warn/40 bg-warn/15 px-2 py-0.5 text-[11px] font-bold text-warn">
                        {team.transferNotes}
                      </span>
                    )}
                    <span className="rounded border border-line bg-black/35 px-2 py-0.5 font-mono text-[11px] text-copy">
                      全队进攻火力 {team.attackRating.toFixed(1)} · 全队防守韧性 {team.defenseRating.toFixed(1)} · 训练/实战/荣誉成长（不足0.1累计，大换血回调）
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
                        <div className="text-[11px] text-warn/80">队伍指挥 IGL</div>
                        <div className="font-mono text-sm font-black text-warn tabular-nums">
                          {iglStats.iglPlayer?.handle ?? '未标注'} · {iglStats.iglPlayer ? `${iglStats.reading}/${iglStats.calling}` : '默认参数'}
                        </div>
                      </div>
                    );
                  })()}
                  <div>
                    <div className="text-[11px] text-muted">阵容均评</div>
                    <div className="font-mono text-xl font-black text-good tabular-nums">
                      {getTeamAverageRating(team)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-muted">{mastery.historical ? '图池均熟' : '七图均熟'}</div>
                    <div className="font-mono text-xl font-black text-warn tabular-nums">
                      {mastery.average ?? '—'}
                    </div>
                    {onPin && <button type="button" className="min-h-9 text-sm font-semibold text-good underline"
                      onClick={() => { mapPool.current?.focus({ preventScroll: true }); mapPool.current?.scrollIntoView({ block: 'start' }); }}>
                      去练图 ↓
                    </button>}
                  </div>
                  <div>
                    <div className="text-[11px] text-muted">初始预算</div>
                    <div className="font-mono text-xl font-black text-ink tabular-nums">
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
                    className="circuit-cta min-h-11 px-4 py-2 text-sm"
                  >
                    选择执教该队
                  </button>
                )}

              </div>
            </div>

            <div className="space-y-4 p-3 sm:p-4">
              {career?.activeSlotId && <LineupCohesion team={team} />}
              {onPin && <BenchRotation key={team.id} team={team}/>}
              {onPin && <ContractDesk key={'contracts:'+team.id} team={team}/>}
              {/* 5-Man Roster */}
              <section>
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2 text-xs font-bold tracking-wider text-copy uppercase">
                    <Shield className="h-4 w-4 text-good" />
                    <span>首发五人名单 Starting Roster ({Math.min(team.roster.length, 5)}/5)</span>
                    <ImportSlots team={team} />
                  </div>
                  <div className="flex items-center gap-1.5 text-xs text-muted">
                    <Award className="h-3.5 w-3.5 text-warn" />
                    <span>数值范围 0-99 · 综合评分为五维加权派生</span>
                  </div>
                </div>
                {onPin && <p role="status" className="mb-3 text-xs leading-5 text-muted">
                  <strong className="mr-2 text-warn">固定指挥 · {getTeamIglStats(team).iglPlayer?.handle}</strong>
                  {locked ? '本场已进入备战或实战，赛后可更换。' : error || '随存档锁定。阅读影响转点与回防，战术影响爆弹与补枪。教练接管仅限当回合。'}
                </p>}
                <div className="grid grid-cols-1 gap-px bg-line md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
                  {team.roster.map((player, index) => (
                    <PlayerCard key={player.id} player={player} team={team} onEditCustom={onEditCustom} onPin={index < 5 ? onPin : undefined} locked={locked} />
                  ))}
                </div>
              </section>

              {!!bench?.length && <section className="border-t border-rule pt-4" aria-label="签约替补">
                <h3 className="mb-2 text-xs font-bold text-copy">签约替补</h3>
                <div className="grid grid-cols-1 gap-px md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
                  {bench.map(player => (
                    <PlayerCard key={player.id} player={player} team={team} onEditCustom={onEditCustom} locked={locked} />
                  ))}
                </div>
              </section>}

              {/* Map Pool */}
              <section ref={mapPool} tabIndex={-1} className="border-t border-rule pt-4" aria-label="地图熟练度">
                <div className="relative mb-2 flex flex-wrap items-center gap-2 pr-12 text-xs font-bold tracking-wider text-copy uppercase">
                  <MapPin className="h-4 w-4 text-key" />
                  <span>{mastery.title}{mastery.patch && ` · 补丁 ${mastery.patch}`}{!mastery.historical && ' Map Mastery'}</span>
                  <MasteryTip />
                </div>
                {onPin && career && <>
                  <MapAgentPresets team={team} scope={liveMatchScope(career)} locked={!!career.activeLiveMatch}
                    maps={mastery.cards.filter(c => c.active && !c.map.scoreOnly).map(c => c.map.id)} />
                  <MapPractice key={career.careerId} career={career}
                    activeMaps={mastery.cards.filter(c => c.active).map(c => c.map.id)} />
                </>}
                {mastery.cards.length === 0 ? (
                  <p className="text-sm text-muted">当前赛程没有可确认的历史图池。</p>
                ) : mastery.historical && (
                  <p className="mb-3 text-xs text-muted">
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
                            ? 'border-line bg-black/25'
                            : 'border-white/5 bg-black/15 opacity-45 grayscale'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <div>
                            <div className="flex items-center gap-1.5">
                              <span className="text-sm font-bold text-ink">
                                {mapMeta.nameZh}
                              </span>
                              {activePool ? (
                                <span
                                  className={`rounded px-1 py-0.5 text-[11px] font-bold ${
                                    tier === 'STRONG'
                                      ? 'bg-emerald-500/20 text-good'
                                      : tier === 'WEAK'
                                        ? 'bg-rose-500/20 text-attack'
                                        : 'bg-hover text-muted'
                                  }`}
                                >
                                  {tier === undefined ? '暂无数值' : tier === 'STRONG' ? '强图' : tier === 'WEAK' ? '弱图' : '均衡'}
                                </span>
                              ) : (
                                <span className="rounded bg-hover/80 px-1.5 py-0.5 text-[11px] font-bold text-copy">
                                  已下架
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-muted">
                              {mapMeta.name}{mapMeta.scoreOnly ? ' · 比分模拟' : mapMeta.sideBiasLabel && ` · ${mapMeta.sideBiasLabel}`}
                            </div>
                          </div>
                          <span className="font-mono text-lg font-black text-good tabular-nums">
                            {score ?? '—'}
                          </span>
                        </div>
                        {samples !== undefined && source && (
                          <div className="mt-1 flex flex-wrap items-center gap-x-2 text-[11px] text-muted">
                            <span>{samples} 张实战图</span>
                            {samples < 5 && <span className="text-warn">小样本</span>}
                            <a href={source} target="_blank" rel="noopener noreferrer" className="text-good underline">样本示例</a>
                          </div>
                        )}
                        {emptyReason && <p className="mt-1 text-[11px] text-muted">{emptyReason}</p>}
                        {!mapMeta.scoreOnly && <MapMasteryForm team={team} mapId={mapMeta.id} level={career?.careerDifficulty} />}
                        {mastery.historical && !mapMeta.scoreOnly && typeof team.mapMastery[mapMeta.id] === 'number' && (
                          <p className="mt-1 text-[11px] text-muted">模拟熟练度 {team.mapMastery[mapMeta.id]}</p>
                        )}
                        {score !== undefined && <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-hover">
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
              </section>
            </div>
      </div>
    </dialog>
  );
}
