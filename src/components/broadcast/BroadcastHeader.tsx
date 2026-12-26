import { motion, useReducedMotion } from 'framer-motion';
import { Bomb, ChevronDown, Clock, Pause, Skull, Wrench } from 'lucide-react';
import { MAP_SIDE_BIAS, getMapMasteryTier } from '../../data';
import type {
  Bo3ProgressState,
  BuyStrategy,
  LiveRoundState,
  TacticalMapData,
  TacticalPhase,
  TacticalTimeoutState,
  Team,
  TimeoutBuffType,
} from '../../types';
import { TeamBadge } from '../lobby/TeamBadge';
import { simulationMastery } from '../bp/scouting';
import { reasonName } from '../coach/matchday';
import { ClutchOverlay } from './RoundAndClutchOverlays';

interface BroadcastHeaderProps {
  teamA: Team;
  teamB: Team;
  map: TacticalMapData;
  bo3: Bo3ProgressState;
  round: LiveRoundState;
  iglCall?: string;
  teamARounds: number;
  teamBRounds: number;
  timeout?: TacticalTimeoutState;
  paused?: boolean;
  fog?: boolean;
}

const TIMEOUT_BUFF_LABELS: Record<TimeoutBuffType, string> = {
  ANTI_ECO_PROTOCOL: '复盘对手习惯',
  CLUTCH_COMPOSURE: '稳住队内心态',
  UTILITY_SYNC: '提速爆弹执行',
  PISTOL_EXECUTE_BOOST: '铁血回防纪律',
};

const BUY_STRATEGY_LABELS: Record<BuyStrategy, { text: string; color: string }> = {
  PISTOL: { text: 'PISTOL 手枪局', color: 'border-sky-400/35 bg-sky-500/12 text-info' },
  ECO: { text: 'ECO', color: 'border-slate-400/30 bg-slate-500/12 text-copy' },
  HALF_BUY: { text: '半起 SEMI', color: 'border-warn/35 bg-warn/12 text-warn' },
  FORCE_BUY: { text: '强起 FORCE BUY', color: 'border-orange-400/35 bg-orange-500/12 text-orange-300' },
  BONUS: { text: '奖励局 BONUS', color: 'border-emerald-400/35 bg-good/12 text-good' },
  FULL_BUY: { text: '全起 FULL BUY', color: 'border-good/35 bg-good/12 text-good' },
  OVERTIME: { text: '全起 FULL BUY · 加时', color: 'border-purple-400/40 bg-purple-500/12 text-purple-300' },
};

const TACTICAL_PHASE_LABELS: Record<TacticalPhase, { text: string; cls: string }> = {
  BUY: { text: 'BUY PHASE 备战期', cls: 'border-slate-500/35 bg-hover/25 text-copy' },
  DEFAULT: { text: 'DEFAULT 控图期', cls: 'border-sky-400/35 bg-sky-500/12 text-info' },
  EXECUTE: { text: 'EXECUTE 爆弹同步', cls: 'border-key/45 bg-key/16 text-attack' },
  POST_PLANT: { text: 'POST-PLANT 守包交叉', cls: 'border-warn/45 bg-warn/16 text-warn' },
  RETAKE: { text: 'RETAKE 集结回防', cls: 'border-good/45 bg-good/16 text-good' },
  CLUTCH: { text: 'CLUTCH 残局博弈', cls: 'border-rose-400/55 bg-rose-500/20 text-rose-200 motion-safe:animate-pulse' },
  SAVE: { text: 'SAVE 保枪撤离', cls: 'border-amber-500/35 bg-amber-900/25 text-warn' },
};

function formatClock(sec: number): string {
  const s = Math.max(0, Math.ceil(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${rem.toString().padStart(2, '0')}`;
}

export function BroadcastHeader({
  teamA,
  teamB,
  map,
  bo3,
  round,
  iglCall,
  teamARounds,
  teamBRounds,
  timeout,
  paused = false,
  fog=false,
}: BroadcastHeaderProps) {
  const reduceMotion = useReducedMotion();
  const mapsNeeded = Math.ceil(bo3.bestOf / 2);
  const isTeamAAtk = round.attackingSide === 'A';
  function orderName(buff:TimeoutBuffType,attacking:boolean,startsAt?:number){
    if((startsAt??0)<=round.roundNumber && (buff==='UTILITY_SYNC'||buff==='PISTOL_EXECUTE_BOOST'))
      return TIMEOUT_BUFF_LABELS[attacking?'UTILITY_SYNC':'PISTOL_EXECUTE_BOOST'];
    return TIMEOUT_BUFF_LABELS[buff];
  }
  const winProbA = Math.round(round.winProbabilityTeamA * 100);
  const winProbB = 100 - winProbA;

  const ecoA = round.teamAEconomy;
  const ecoB = round.teamBEconomy;
  const buyBadgeA = ecoA ? BUY_STRATEGY_LABELS[ecoA.buyStrategy] : fog?{text:'购买未公开',color:'border-line text-muted'}:BUY_STRATEGY_LABELS.PISTOL;
  const buyBadgeB = ecoB ? BUY_STRATEGY_LABELS[ecoB.buyStrategy] : fog?{text:'购买未公开',color:'border-line text-muted'}:BUY_STRATEGY_LABELS.PISTOL;
  const phaseMeta = TACTICAL_PHASE_LABELS[round.tacticalPhase ?? 'DEFAULT'];
  const buyRemaining = round.buyPhaseRemainingSec ?? 0;
  const buyTotal = Math.max(0.1, round.buyPhaseTotalSec ?? 10);
  const isBuyPhaseActive = round.tacticalPhase === 'BUY' && buyRemaining > 0;
  const buyProgressPct = Math.max(0, Math.min(100, (buyRemaining / buyTotal) * 100));

  const mapMasteryA = simulationMastery(teamA, map.id);
  const mapMasteryB = simulationMastery(teamB, map.id);
  const tierA = mapMasteryA === undefined ? 'NEUTRAL' : getMapMasteryTier(mapMasteryA);
  const tierB = mapMasteryB === undefined ? 'NEUTRAL' : getMapMasteryTier(mapMasteryB);
  const result = round.roundHistory.at(-1);
  const settled = result?.roundNumber === round.roundNumber;
  const defuse = round.defuseProgress ?? 0;
  const defusePercent = Math.floor(defuse * 100 + 1e-6);
  const defuseStatus = settled && defuse >= 1 ? '爆能器已拆除' :
    round.defuseCue?.label ?? (round.isFakeDefuse ? '假拆诱敌' :
      round.spikeHalfDefused ? '爆能器半拆已存（50%）' : '正在拆除爆能器');
  const sideBiasLabel = map.sideBiasLabel ?? MAP_SIDE_BIAS[map.id].label;

  const atkRoundsA = round.roundHistory.filter((r) => r.attackingSide === 'A');
  const defRoundsA = round.roundHistory.filter((r) => r.attackingSide === 'B');
  const aAtkWins = atkRoundsA.filter((r) => r.winnerSide === 'A').length;
  const aAtkLoss = atkRoundsA.length - aAtkWins;
  const aDefWins = defRoundsA.filter((r) => r.winnerSide === 'A').length;
  const aDefLoss = defRoundsA.length - aDefWins;

  const masteryBadgeCls = (tier: 'STRONG' | 'WEAK' | 'NEUTRAL') =>
    tier === 'STRONG'
      ? 'border-emerald-400/40 bg-good/12 text-good'
      : tier === 'WEAK'
        ? 'border-rose-400/35 bg-rose-500/12 text-attack'
        : 'border-line bg-raised text-copy';

  const masteryBadgeLabel = (tier: 'STRONG' | 'WEAK' | 'NEUTRAL', val?: number) =>
    val === undefined ? '模拟值未提供' : `模拟${tier === 'STRONG' ? '强图' : tier === 'WEAK' ? '弱图' : '熟练度'} ${val}`;

  return (
    <div className="mdm-scoreboard">
      {/* Main Broadcast Scoreboard Bar */}
      <div
        className="scoreboard circuit-panel relative"
        data-attacking-side={round.attackingSide}
      >
        <div className="score-grid">
          {/* Team A Side */}
          <div className="score-team flex min-w-0 items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-3">
              <TeamBadge team={teamA} size="md" />
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="match-team-name wrap-anywhere text-ink">
                    {teamA.shortName}
                  </span>
                  <span
                    className={`rounded px-1.5 py-0.5 font-mono text-[11px] font-black tracking-wider uppercase ${
                      isTeamAAtk
                        ? 'bg-key/20 text-attack'
                        : 'bg-good/16 text-good'
                    }`}
                  >
                    {isTeamAAtk ? 'ATK' : 'DEF'}
                  </span>
                  <span
                    className={`hidden rounded border px-1.5 py-0.5 font-mono text-[11px] font-bold sm:inline-block ${masteryBadgeCls(tierA)}`}
                  >
                    {masteryBadgeLabel(tierA, mapMasteryA)}
                  </span>
                </div>
                <div className="mt-0.5 hidden font-mono text-[11px] text-muted tabular-nums sm:block">
                  <span className="text-attack">
                    ATK {aAtkWins}-{aAtkLoss}
                  </span>
                  <span className="mx-1.5 text-muted">/</span>
                  <span className="text-good">
                    DEF {aDefWins}-{aDefLoss}
                  </span>
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5 max-lg:flex-col max-lg:items-start">
                  {/* BO3/BO5 Map Pips */}
                  <div className="flex items-center gap-1" title={`大比分 ${bo3.teamAMapsWon}`}>
                    {Array.from({ length: mapsNeeded }).map((_, idx) => (
                      <span
                        key={`pip-a-${idx}`}
                        className={`h-1.5 w-4 rounded-xs transition ${
                          idx < bo3.teamAMapsWon ? 'bg-good' : 'bg-white/12'
                        }`}
                      />
                    ))}
                  </div>
                  <span
                    className={`rounded border px-1.5 py-0.5 font-mono text-[11px] font-bold ${buyBadgeA.color}`}
                  >
                    {buyBadgeA.text}
                  </span>
                  {ecoA && (
                    <span
                      data-testid="header-equip-value-A"
                      title="全队当前持有的武器、护甲与剩余技能总估值（与下方购买面板「全队剩余」现金口径不同）"
                      className="font-mono text-[11px] text-copy tabular-nums"
                    >
                      装备价值 ${ecoA.equipmentValue.toLocaleString()}
                    </span>
                  )}
                  {timeout?.teamABuff && (
                    <span
                      data-testid="timeout-buff-badge-A"
                      className="rounded border border-purple-400/50 bg-purple-500/20 px-1.5 py-0.5 font-mono text-[11px] font-black text-purple-200"
                    >
                      <Pause className="inline size-3" /> {timeout.teamABuff.delegated?'托管 · ':''}{orderName(timeout.teamABuff.buff,isTeamAAtk,timeout.teamABuff.startsAt)} · {(timeout.teamABuff.startsAt??0)>round.roundNumber?'下回合起':'剩'}{' '}
                      {timeout.teamABuff.remainingRounds} 回合
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div
              data-testid="team-a-rounds"
              className="round-score pr-1"
              style={{ color: isTeamAAtk ? 'var(--color-attack)' : 'var(--color-good)' }}
            >
              <motion.span key={teamARounds} initial={reduceMotion ? false : { opacity: 0.4 }} animate={{ opacity: 1 }} transition={{ duration: 0.16 }}>
                {teamARounds}
              </motion.span>
            </div>
          </div>

          {/* Center Clock, Spike & Map Indicator */}
          <div className="score-clock flex flex-col items-center justify-center">
            <div data-testid="live-map-round" className="flex flex-wrap items-center justify-center gap-1 text-[11px] font-bold uppercase">
              <span className="font-mono text-copy">
                MAP {bo3.currentMapIndex + 1}/{bo3.bestOf} · {map.nameZh}
              </span>
              <span className="hidden font-mono text-[11px] text-muted sm:inline">
                {sideBiasLabel}
              </span>
              <span
                data-testid="round-badge"
                className="rounded border border-line bg-hover px-1.5 py-0.5 font-mono text-ink"
              >
                {round.roundNumber >= 25
                  ? `OT ${round.roundNumber - 24}`
                  : `ROUND ${round.roundNumber}`}
              </span>
            </div>

            {round.spikePlanted ? (
              <div className="mt-1.5 flex flex-col items-center">
                <div
                  data-testid="spike-timer-badge"
                  className="flex items-center gap-1.5 rounded-board border border-key/65 bg-key/18 px-3 py-0.5"
                >
                  <Bomb className="h-4 w-4 motion-safe:animate-pulse text-key" />
                  <span className="font-mono text-xl font-black text-attack tabular-nums">
                    {round.spikeTimerSec.toFixed(1)}s
                  </span>
                  {round.spikeSite && (
                    <span className="rounded bg-key px-1.5 py-0.5 font-mono text-[11px] font-black text-void">
                      {round.spikeSite}
                    </span>
                  )}
                </div>

                {/* Defuse Progress Bar */}
                {(defuse > 0 || round.spikeHalfDefused || round.isFakeDefuse) && (
                  <div className="mt-1 flex w-48 max-w-full flex-col gap-1">
                    <div className="flex justify-between gap-1 font-mono text-[11px] font-bold text-good">
                      <span data-testid="postplant-status" className={round.isFakeDefuse ? 'text-warn' : ''}>
                        {defuseStatus}
                      </span>
                      <span className="shrink-0 tabular-nums text-ink">{defusePercent}%</span>
                    </div>
                    <div className="relative h-1.5 w-full overflow-hidden rounded-full bg-white/15"
                      role="progressbar" aria-label="爆能器拆除进度" aria-valuenow={defusePercent}>
                      <div className={round.isFakeDefuse ? 'h-full bg-warn' : 'h-full bg-good'}
                        style={{ width: defuse * 100 + '%' }} />
                      {round.spikeHalfDefused && <span className="absolute inset-y-0 left-0 w-1/2 bg-white/25" />}
                      <span className="absolute top-0 left-1/2 h-full w-0.5 -translate-x-1/2 bg-white/75" />
                    </div>
                  </div>
                )}
              </div>
            ) : isBuyPhaseActive ? (
              <div className="mt-1 flex flex-col items-center" data-testid="buy-phase-progress-bar">
                <div className="flex items-center gap-2">
                  <span
                    data-testid="round-clock"
                    className="mdm-clock-waiting"
                    title="正式回合 100s 倒计时尚未开始"
                  >
                    {formatClock(round.phaseTimeRemainingSec)}
                  </span>
                  <span className="mdm-buy-clock" data-paused={paused}>
                    {paused ? '购买暂停' : '购买'} <strong>{buyRemaining.toFixed(1)}</strong>s
                  </span>
                </div>
                <div className="mt-1 hidden w-48 flex-col items-center gap-0.5 sm:flex">
                  <div className="h-1 w-full overflow-hidden rounded-full bg-hover">
                    <div
                      className="h-full bg-good motion-safe:transition-colors duration-75"
                      style={{ width: `${buyProgressPct}%` }}
                    />
                  </div>
                </div>
              </div>
            ) : (
              <div className="mt-1 flex items-center gap-2">
                <span
                  data-testid="round-clock"
                  className="font-mono text-2xl font-black text-ink tabular-nums sm:text-3xl"
                >
                  {formatClock(round.phaseTimeRemainingSec)}
                </span>
                {(round.plantingProgress ?? 0) > 0 && (
                  <span className="rounded bg-warn/20 px-1.5 py-0.5 font-mono text-[11px] font-bold text-warn">
                    安装 {Math.round((round.plantingProgress ?? 0) * 100)}%
                  </span>
                )}
              </div>
            )}

            <div className="mt-1 hidden sm:block">
              <span
                className={`inline-block rounded border px-2 py-0.5 font-mono text-[11px] font-bold ${phaseMeta.cls}`}
              >
                {phaseMeta.text}
                {round.targetSite ? ` · ${round.targetSite}区` : ''}
              </span>
            </div>
          </div>

          {/* Team B Side */}
          <div className="score-team flex min-w-0 items-center justify-between gap-2">
            <div
              data-testid="team-b-rounds"
              className="round-score pl-1"
              style={{ color: !isTeamAAtk ? 'var(--color-attack)' : 'var(--color-good)' }}
            >
              <motion.span key={teamBRounds} initial={reduceMotion ? false : { opacity: 0.4 }} animate={{ opacity: 1 }} transition={{ duration: 0.16 }}>
                {teamBRounds}
              </motion.span>
            </div>

            <div className="flex min-w-0 items-center justify-end gap-3 text-right">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center justify-end gap-1.5">
                  <span
                    className={`hidden rounded border px-1.5 py-0.5 font-mono text-[11px] font-bold sm:inline-block ${masteryBadgeCls(tierB)}`}
                  >
                    {masteryBadgeLabel(tierB, mapMasteryB)}
                  </span>
                  <span
                    className={`rounded px-1.5 py-0.5 font-mono text-[11px] font-black tracking-wider uppercase ${
                      !isTeamAAtk
                        ? 'bg-key/20 text-attack'
                        : 'bg-good/16 text-good'
                    }`}
                  >
                    {!isTeamAAtk ? 'ATK' : 'DEF'}
                  </span>
                  <span className="match-team-name wrap-anywhere text-ink">
                    {teamB.shortName}
                  </span>
                </div>
                <div className="mt-0.5 hidden font-mono text-[11px] text-muted tabular-nums sm:block">
                  <span className="text-attack">
                    ATK {aDefLoss}-{aDefWins}
                  </span>
                  <span className="mx-1.5 text-muted">/</span>
                  <span className="text-good">
                    DEF {aAtkLoss}-{aAtkWins}
                  </span>
                </div>
                <div className="mt-1.5 flex flex-wrap items-center justify-end gap-1.5 max-lg:flex-col-reverse max-lg:items-end">
                  {timeout?.teamBBuff && (
                    <span
                      data-testid="timeout-buff-badge-B"
                      className="rounded border border-purple-400/50 bg-purple-500/20 px-1.5 py-0.5 font-mono text-[11px] font-black text-purple-200"
                    >
                      <Pause className="inline size-3" /> {timeout.teamBBuff.delegated?'托管 · ':''}{orderName(timeout.teamBBuff.buff,!isTeamAAtk,timeout.teamBBuff.startsAt)} · {(timeout.teamBBuff.startsAt??0)>round.roundNumber?'下回合起':'剩'}{' '}
                      {timeout.teamBBuff.remainingRounds} 回合
                    </span>
                  )}
                  {ecoB && (
                    <span
                      data-testid="header-equip-value-B"
                      title="全队当前持有的武器、护甲与剩余技能总估值（与下方购买面板「全队剩余」现金口径不同）"
                      className="font-mono text-[11px] text-copy tabular-nums"
                    >
                      装备价值 ${ecoB.equipmentValue.toLocaleString()}
                    </span>
                  )}
                  <span
                    className={`rounded border px-1.5 py-0.5 font-mono text-[11px] font-bold ${buyBadgeB.color}`}
                  >
                    {buyBadgeB.text}
                  </span>
                  <div className="flex items-center gap-1" title={`大比分 ${bo3.teamBMapsWon}`}>
                    {Array.from({ length: mapsNeeded }).map((_, idx) => (
                      <span
                        key={`pip-b-${idx}`}
                        className={`h-1.5 w-4 rounded-xs transition ${
                          idx < bo3.teamBMapsWon ? 'bg-good' : 'bg-white/12'
                        }`}
                      />
                    ))}
                  </div>
                </div>
              </div>
              <TeamBadge team={teamB} size="md" />
            </div>
          </div>
        </div>

        <ClutchOverlay clutchState={settled ? null : round.clutchState} />
        {iglCall && !settled && (
          <div data-testid="igl-call" className="border-t border-amber-300/20 bg-gradient-to-r from-transparent via-amber-400/10 to-transparent px-3 py-1 text-center text-xs font-bold tracking-wide text-amber-200">
            {iglCall}
          </div>
        )}
        {/* Live Win Probability Bar */}
        <div className="mdm-odds border-t border-line bg-void px-3 py-1.5">
          {settled ? (
            <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-center text-xs font-bold text-ink">
              <span>R{result.roundNumber} · {result.winnerSide === 'A' ? teamA.shortName : teamB.shortName} 胜 · {reasonName[result.reason]}</span>
              {(round.weaponRecoveryRemainingSec ?? 0) > 0 && (
                <span data-testid="weapon-recovery-clock" className="font-mono text-good tabular-nums">
                  黄金捡枪 {round.weaponRecoveryRemainingSec!.toFixed(1)}s
                </span>
              )}
            </div>
          ) : fog?<div className="text-center text-xs text-muted">竞技迷雾 · 隐藏实时胜率</div>:<>
          <div className="flex items-center justify-between gap-2 wrap-anywhere text-[11px] font-bold">
            <span className="font-mono text-copy tabular-nums">
              {teamA.shortName}{' '}
              <span className={isTeamAAtk ? 'text-attack' : 'text-good'}>{winProbA}%</span>
            </span>
            <span className="text-caption text-muted" title="模拟态势估计，未校准。仅展示，不参与胜负判定。">
              {isBuyPhaseActive ? '开局模拟估计 · 未计购买调整' : '回合模拟估计 · 未校准'}
            </span>
            <span className="font-mono text-copy tabular-nums">
              <span className={isTeamAAtk ? 'text-good' : 'text-attack'}>{winProbB}%</span>{' '}
              {teamB.shortName}
            </span>
          </div>
          <div className="relative mt-1.5 flex h-1 w-full overflow-hidden bg-hover">
            <div
              className="h-full motion-safe:transition-colors duration-300"
              style={{ width: `${winProbA}%`, background: 'var(--left-side)' }}
            />
            <div
              className="h-full motion-safe:transition-colors duration-300"
              style={{ width: `${winProbB}%`, background: 'var(--right-side)' }}
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute top-0 left-1/2 h-full w-px -translate-x-1/2 bg-white/40"
            />
          </div>
          </>}
        </div>
      </div>

      {/* Compact ribbon first; every recorded round has text, not just an icon tooltip. */}
      <details key={bo3.currentMapIndex} className="mdm-history" data-testid="round-history">
        <summary>
          <span>回合记录 <b>{round.roundHistory.length}</b></span>
          <ChevronDown size={15} aria-hidden="true" />
          <span className="mdm-history-marks" aria-hidden="true">
            {round.roundHistory.map(rh => {
              const Icon = rh.reason === 'SPIKE_DETONATED' ? Bomb : rh.reason === 'SPIKE_DEFUSED' ? Wrench
                : rh.reason === 'TIME_EXPIRED' ? Clock : Skull;
              const winner = rh.winnerSide === 'A' ? teamA : teamB;
              const attacking = rh.winnerSide === rh.attackingSide;
              return (
                <span key={rh.roundNumber} data-attack={attacking} data-change={rh.roundNumber === 13 || rh.roundNumber === 25}
                  title={`R${rh.roundNumber} · ${winner.shortName} ${attacking ? '进攻' : '防守'}得分 · ${reasonName[rh.reason]}`}>
                  <Icon size={13} />
                  {rh.badge && <i />}
                </span>
              );
            })}
          </span>
          <span className="mdm-history-series">
            <b>大比分　{teamA.shortName} {bo3.teamAMapsWon} : {bo3.teamBMapsWon} {teamB.shortName}</b>
            {bo3.mapScores.map((ms, idx) => (
              <span key={idx} aria-current={idx === bo3.currentMapIndex ? 'step' : undefined}>
                M{idx + 1} {idx > bo3.currentMapIndex ? '待定' : `${ms.teamARounds}–${ms.teamBRounds}`}
              </span>
            ))}
          </span>
        </summary>
        {round.roundHistory.length ? (
          <ol className="mdm-history-ledger">
            {round.roundHistory.map(rh => (
              <li key={rh.roundNumber}>
                <b>R{rh.roundNumber}</b>
                <strong>{rh.winnerSide === 'A' ? teamA.shortName : teamB.shortName}</strong>
                <span className={rh.winnerSide === rh.attackingSide ? 'text-attack' : 'text-good'}>
                  {rh.winnerSide === rh.attackingSide ? '进攻' : '防守'}得分
                </span>
                <span>{reasonName[rh.reason]}{rh.clutchPlayerHandle && ` · ${rh.clutchPlayerHandle} 残局`}
                  {rh.savedWeapons?.map(line => <small className="block" key={line}>{line}</small>)}</span>
              </li>
            ))}
          </ol>
        ) : <p>本图首回合尚未结束。结算后可在这里查看得分方与回合结果。</p>}
      </details>
    </div>
  );
}
