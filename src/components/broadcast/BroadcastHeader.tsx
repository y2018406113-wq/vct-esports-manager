import { Bomb, Clock, Shield, Skull, Swords, Wrench } from 'lucide-react';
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

interface BroadcastHeaderProps {
  teamA: Team;
  teamB: Team;
  map: TacticalMapData;
  bo3: Bo3ProgressState;
  round: LiveRoundState;
  teamARounds: number;
  teamBRounds: number;
  timeout?: TacticalTimeoutState;
}

const TIMEOUT_BUFF_LABELS: Record<TimeoutBuffType, string> = {
  ANTI_ECO_PROTOCOL: '复盘对手习惯',
  CLUTCH_COMPOSURE: '稳住队内心态',
  UTILITY_SYNC: '提速爆弹执行',
  PISTOL_EXECUTE_BOOST: '铁血回防纪律',
};

const BUY_STRATEGY_LABELS: Record<BuyStrategy, { text: string; color: string }> = {
  PISTOL: { text: 'PISTOL 手枪局', color: 'border-sky-400/40 bg-sky-500/15 text-sky-300' },
  ECO: { text: 'ECO', color: 'border-slate-400/30 bg-slate-500/15 text-slate-300' },
  HALF_BUY: { text: '半起 SEMI', color: 'border-amber-400/35 bg-amber-500/15 text-amber-300' },
  FORCE_BUY: { text: '强起 FORCE BUY', color: 'border-orange-400/40 bg-orange-500/15 text-orange-300' },
  BONUS: { text: '奖励局 BONUS', color: 'border-emerald-400/40 bg-emerald-500/15 text-emerald-300' },
  FULL_BUY: { text: '全起 FULL BUY', color: 'border-[#00E5CC]/40 bg-[#00E5CC]/15 text-[#00E5CC]' },
  OVERTIME: { text: '全起 FULL BUY · 加时', color: 'border-purple-400/45 bg-purple-500/15 text-purple-300' },
};

const TACTICAL_PHASE_LABELS: Record<TacticalPhase, { text: string; cls: string }> = {
  BUY: { text: 'BUY PHASE 备战期', cls: 'border-slate-500/40 bg-slate-700/30 text-slate-200' },
  DEFAULT: { text: 'DEFAULT 控图期', cls: 'border-sky-400/40 bg-sky-500/15 text-sky-300' },
  EXECUTE: { text: 'EXECUTE 爆弹同步', cls: 'border-[#FF4655]/50 bg-[#FF4655]/20 text-[#FF7A85]' },
  POST_PLANT: { text: 'POST-PLANT 守包交叉', cls: 'border-amber-400/50 bg-amber-500/20 text-amber-300' },
  RETAKE: { text: 'RETAKE 集结回防', cls: 'border-[#00E5CC]/50 bg-[#00E5CC]/20 text-[#00E5CC]' },
  CLUTCH: { text: 'CLUTCH 残局博弈', cls: 'border-rose-400/60 bg-rose-500/25 text-rose-200 animate-pulse' },
  SAVE: { text: 'SAVE 保枪撤离', cls: 'border-amber-500/40 bg-amber-900/30 text-amber-300' },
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
  teamARounds,
  teamBRounds,
  timeout,
}: BroadcastHeaderProps) {
  const mapsNeeded = Math.ceil(bo3.bestOf / 2);
  const isTeamAAtk = round.attackingSide === 'A';
  const winProbA = Math.round(round.winProbabilityTeamA * 100);
  const winProbB = 100 - winProbA;

  const ecoA = round.teamAEconomy;
  const ecoB = round.teamBEconomy;
  const buyBadgeA = ecoA ? BUY_STRATEGY_LABELS[ecoA.buyStrategy] : BUY_STRATEGY_LABELS.PISTOL;
  const buyBadgeB = ecoB ? BUY_STRATEGY_LABELS[ecoB.buyStrategy] : BUY_STRATEGY_LABELS.PISTOL;
  const phaseMeta = TACTICAL_PHASE_LABELS[round.tacticalPhase ?? 'DEFAULT'];
  const buyRemaining = round.buyPhaseRemainingSec ?? 0;
  const buyTotal = Math.max(0.1, round.buyPhaseTotalSec ?? 10);
  const isBuyPhaseActive = round.tacticalPhase === 'BUY' && buyRemaining > 0;
  const buyProgressPct = Math.max(0, Math.min(100, (buyRemaining / buyTotal) * 100));

  const mapMasteryA = teamA.mapMastery[map.id] ?? 75;
  const mapMasteryB = teamB.mapMastery[map.id] ?? 75;
  const tierA = getMapMasteryTier(mapMasteryA);
  const tierB = getMapMasteryTier(mapMasteryB);
  const sideBiasLabel = map.sideBiasLabel ?? MAP_SIDE_BIAS[map.id].label;

  const atkRoundsA = round.roundHistory.filter((r) => (r.attackingSide ?? 'A') === 'A');
  const defRoundsA = round.roundHistory.filter((r) => r.attackingSide === 'B');
  const aAtkWins = atkRoundsA.filter((r) => r.winnerSide === 'A').length;
  const aAtkLoss = atkRoundsA.length - aAtkWins;
  const aDefWins = defRoundsA.filter((r) => r.winnerSide === 'A').length;
  const aDefLoss = defRoundsA.length - aDefWins;

  const masteryBadgeCls = (tier: 'STRONG' | 'WEAK' | 'NEUTRAL') =>
    tier === 'STRONG'
      ? 'border-emerald-400/45 bg-emerald-500/15 text-emerald-300'
      : tier === 'WEAK'
        ? 'border-rose-400/40 bg-rose-500/15 text-rose-300'
        : 'border-white/15 bg-white/5 text-slate-300';

  const masteryBadgeLabel = (tier: 'STRONG' | 'WEAK' | 'NEUTRAL', val: number) =>
    tier === 'STRONG' ? `强图 ${val}` : tier === 'WEAK' ? `弱图 ${val}` : `熟 ${val}`;

  return (
    <div className="space-y-2">
      {/* Main Broadcast Scoreboard Bar */}
      <div className="relative rounded-xl border border-white/15 bg-gradient-to-b from-[#131A26] to-[#0C1119] shadow-2xl">
        <div className="grid grid-cols-12 items-center gap-2 px-3 py-3 sm:px-5">
          {/* Team A Side */}
          <div className="col-span-5 flex items-center justify-between gap-2 sm:col-span-4">
            <div className="flex min-w-0 items-center gap-2.5">
              <TeamBadge team={teamA} size="md" />
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="truncate text-base font-black tracking-wide text-white sm:text-lg">
                    {teamA.shortName}
                  </span>
                  <span
                    className={`rounded px-1.5 py-0.5 font-mono text-[9px] font-black uppercase ${
                      isTeamAAtk
                        ? 'bg-[#FF4655]/25 text-[#FF7A85]'
                        : 'bg-[#00E5CC]/20 text-[#00E5CC]'
                    }`}
                  >
                    {isTeamAAtk ? 'ATK' : 'DEF'}
                  </span>
                  <span
                    className={`hidden rounded border px-1.5 py-0.5 font-mono text-[9px] font-bold sm:inline-block ${masteryBadgeCls(tierA)}`}
                  >
                    {masteryBadgeLabel(tierA, mapMasteryA)}
                  </span>
                </div>
                <div className="mt-0.5 font-mono text-[9px] text-slate-400 tabular-nums">
                  <span className="text-[#FF7A85]">
                    ATK {aAtkWins}-{aAtkLoss}
                  </span>
                  <span className="mx-1 text-slate-600">|</span>
                  <span className="text-[#00E5CC]">
                    DEF {aDefWins}-{aDefLoss}
                  </span>
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-1.5">
                  {/* BO3/BO5 Map Pips */}
                  <div className="flex items-center gap-1" title={`大比分 ${bo3.teamAMapsWon}`}>
                    {Array.from({ length: mapsNeeded }).map((_, idx) => (
                      <span
                        key={`pip-a-${idx}`}
                        className={`h-2 w-4 rounded-sm transition ${
                          idx < bo3.teamAMapsWon
                            ? 'bg-[#00E5CC] shadow-[0_0_8px_#00E5CC]'
                            : 'bg-white/15'
                        }`}
                      />
                    ))}
                  </div>
                  <span
                    className={`rounded border px-1.5 py-0.5 font-mono text-[9px] font-bold ${buyBadgeA.color}`}
                  >
                    {buyBadgeA.text}
                  </span>
                  {ecoA && (
                    <span
                      data-testid="header-equip-value-A"
                      title="全队当前持有的武器、护甲与剩余技能总估值（与下方购买面板「全队剩余」现金口径不同）"
                      className="hidden rounded border border-white/10 bg-white/5 px-1.5 py-0.5 font-mono text-[10px] text-slate-300 tabular-nums sm:inline"
                    >
                      装备价值 ${ecoA.equipmentValue.toLocaleString()}
                    </span>
                  )}
                  {timeout?.teamABuff && (
                    <span
                      data-testid="timeout-buff-badge-A"
                      className="rounded border border-purple-400/60 bg-purple-500/25 px-1.5 py-0.5 font-mono text-[9px] font-black text-purple-200"
                    >
                      ⏸ {TIMEOUT_BUFF_LABELS[timeout.teamABuff.buff]} · 剩{' '}
                      {timeout.teamABuff.remainingRounds} 回合
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div
              data-testid="team-a-rounds"
              className="font-mono text-3xl font-black tabular-nums sm:text-4xl"
              style={{ color: isTeamAAtk ? '#FF4655' : '#00E5CC' }}
            >
              {teamARounds}
            </div>
          </div>

          {/* Center Clock, Spike & Map Indicator */}
          <div className="col-span-2 flex flex-col items-center justify-center sm:col-span-4">
            <div className="flex flex-wrap items-center justify-center gap-1.5 text-[10px] font-bold tracking-wider uppercase">
              <span className="font-mono text-slate-300">
                MAP {bo3.currentMapIndex + 1}/{bo3.bestOf} · {map.nameZh}
              </span>
              <span className="rounded border border-white/15 bg-white/5 px-1.5 py-0.5 font-mono text-[9px] text-amber-300">
                {sideBiasLabel}
              </span>
              <span
                data-testid="round-badge"
                className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-slate-200"
              >
                {round.roundNumber >= 25
                  ? `OT ${round.roundNumber - 24}`
                  : `ROUND ${round.roundNumber}`}
              </span>
            </div>

            {round.spikePlanted ? (
              <div className="mt-1 flex flex-col items-center">
                <div
                  data-testid="spike-timer-badge"
                  className="flex items-center gap-1.5 rounded-lg border border-[#FF4655]/70 bg-[#FF4655]/20 px-3 py-0.5 shadow-[0_0_16px_rgba(255,70,85,0.35)]"
                >
                  <Bomb className="h-4 w-4 animate-pulse text-[#FF4655]" />
                  <span className="font-mono text-xl font-black text-[#FF7A85] tabular-nums">
                    {round.spikeTimerSec.toFixed(1)}s
                  </span>
                  {round.spikeSite && (
                    <span className="rounded bg-[#FF4655] px-1.5 py-0.5 font-mono text-[10px] font-black text-white">
                      {round.spikeSite}
                    </span>
                  )}
                </div>

                {/* Defuse Progress Bar */}
                {((round.defuseProgress ?? 0) > 0 || round.spikeHalfDefused || round.isFakeDefuse) && (
                  <div className="mt-1 flex w-36 flex-col items-center gap-0.5">
                    <div className="relative h-1.5 w-full overflow-hidden rounded-full bg-white/15">
                      <div
                        className={`h-full transition-all ${
                          round.isFakeDefuse ? 'bg-amber-400' : 'bg-[#00E5CC]'
                        }`}
                        style={{ width: `${Math.round((round.defuseProgress ?? 0) * 100)}%` }}
                      />
                      <span className="absolute top-0 left-1/2 h-full w-0.5 -translate-x-1/2 bg-white/70" />
                    </div>
                    <span className="font-mono text-[9px] font-bold text-[#00E5CC]">
                      {round.isFakeDefuse
                        ? '假拆博弈中…'
                        : round.spikeHalfDefused
                          ? '已拆过半 · 拆除中'
                          : '拆除爆能器中…'}
                    </span>
                  </div>
                )}
              </div>
            ) : isBuyPhaseActive ? (
              <div className="mt-1 flex flex-col items-center" data-testid="buy-phase-progress-bar">
                <div className="flex items-center gap-2">
                  <span
                    data-testid="round-clock"
                    className="font-mono text-2xl font-black text-slate-400 tabular-nums sm:text-3xl"
                    title="正式回合 100s 倒计时尚未开始"
                  >
                    {formatClock(round.phaseTimeRemainingSec)}
                  </span>
                  <span className="rounded border border-cyan-400/50 bg-cyan-500/20 px-2 py-0.5 font-mono text-xs font-black text-cyan-200 tabular-nums shadow-[0_0_12px_rgba(34,211,238,0.28)]">
                    BUY {buyRemaining.toFixed(1)}s
                  </span>
                </div>
                <div className="mt-1 flex w-48 flex-col items-center gap-0.5">
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                    <div
                      className="h-full bg-gradient-to-r from-[#00E5CC] via-cyan-300 to-sky-400 transition-all duration-75"
                      style={{ width: `${buyProgressPct}%` }}
                    />
                  </div>
                  <span className="font-mono text-[9px] font-bold tracking-wider text-cyan-300 uppercase">
                    购买阶段 BUY PHASE · 回合未计时
                  </span>
                </div>
              </div>
            ) : (
              <div className="mt-1 flex items-center gap-2">
                <span
                  data-testid="round-clock"
                  className="font-mono text-2xl font-black text-white tabular-nums sm:text-3xl"
                >
                  {formatClock(round.phaseTimeRemainingSec)}
                </span>
                {(round.plantingProgress ?? 0) > 0 && (
                  <span className="rounded bg-amber-400/20 px-1.5 py-0.5 font-mono text-[10px] font-bold text-amber-300">
                    安装 {Math.round((round.plantingProgress ?? 0) * 100)}%
                  </span>
                )}
              </div>
            )}

            <div className="mt-1 hidden sm:block">
              <span
                className={`inline-block rounded border px-2 py-0.5 font-mono text-[9px] font-bold ${phaseMeta.cls}`}
              >
                {phaseMeta.text}
                {round.targetSite ? ` · ${round.targetSite}区` : ''}
              </span>
            </div>
          </div>

          {/* Team B Side */}
          <div className="col-span-5 flex items-center justify-between gap-2 sm:col-span-4">
            <div
              data-testid="team-b-rounds"
              className="font-mono text-3xl font-black tabular-nums sm:text-4xl"
              style={{ color: !isTeamAAtk ? '#FF4655' : '#00E5CC' }}
            >
              {teamBRounds}
            </div>

            <div className="flex min-w-0 items-center justify-end gap-2.5 text-right">
              <div className="min-w-0">
                <div className="flex items-center justify-end gap-1.5">
                  <span
                    className={`hidden rounded border px-1.5 py-0.5 font-mono text-[9px] font-bold sm:inline-block ${masteryBadgeCls(tierB)}`}
                  >
                    {masteryBadgeLabel(tierB, mapMasteryB)}
                  </span>
                  <span
                    className={`rounded px-1.5 py-0.5 font-mono text-[9px] font-black uppercase ${
                      !isTeamAAtk
                        ? 'bg-[#FF4655]/25 text-[#FF7A85]'
                        : 'bg-[#00E5CC]/20 text-[#00E5CC]'
                    }`}
                  >
                    {!isTeamAAtk ? 'ATK' : 'DEF'}
                  </span>
                  <span className="truncate text-base font-black tracking-wide text-white sm:text-lg">
                    {teamB.shortName}
                  </span>
                </div>
                <div className="mt-0.5 font-mono text-[9px] text-slate-400 tabular-nums">
                  <span className="text-[#FF7A85]">
                    ATK {aDefLoss}-{aDefWins}
                  </span>
                  <span className="mx-1 text-slate-600">|</span>
                  <span className="text-[#00E5CC]">
                    DEF {aAtkLoss}-{aAtkWins}
                  </span>
                </div>
                <div className="mt-1 flex flex-wrap items-center justify-end gap-1.5">
                  {timeout?.teamBBuff && (
                    <span
                      data-testid="timeout-buff-badge-B"
                      className="rounded border border-purple-400/60 bg-purple-500/25 px-1.5 py-0.5 font-mono text-[9px] font-black text-purple-200"
                    >
                      ⏸ {TIMEOUT_BUFF_LABELS[timeout.teamBBuff.buff]} · 剩{' '}
                      {timeout.teamBBuff.remainingRounds} 回合
                    </span>
                  )}
                  {ecoB && (
                    <span
                      data-testid="header-equip-value-B"
                      title="全队当前持有的武器、护甲与剩余技能总估值（与下方购买面板「全队剩余」现金口径不同）"
                      className="hidden rounded border border-white/10 bg-white/5 px-1.5 py-0.5 font-mono text-[10px] text-slate-300 tabular-nums sm:inline"
                    >
                      装备价值 ${ecoB.equipmentValue.toLocaleString()}
                    </span>
                  )}
                  <span
                    className={`rounded border px-1.5 py-0.5 font-mono text-[9px] font-bold ${buyBadgeB.color}`}
                  >
                    {buyBadgeB.text}
                  </span>
                  <div className="flex items-center gap-1" title={`大比分 ${bo3.teamBMapsWon}`}>
                    {Array.from({ length: mapsNeeded }).map((_, idx) => (
                      <span
                        key={`pip-b-${idx}`}
                        className={`h-2 w-4 rounded-sm transition ${
                          idx < bo3.teamBMapsWon
                            ? 'bg-[#00E5CC] shadow-[0_0_8px_#00E5CC]'
                            : 'bg-white/15'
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

        {/* Live Win Probability Bar */}
        <div className="border-t border-white/10 bg-black/40 px-3 py-1.5 sm:px-5">
          <div className="flex items-center justify-between text-[10px] font-bold">
            <span className="font-mono text-white">
              {teamA.shortName} 实时胜率{' '}
              <span className="text-[#FF7A85]">{winProbA}%</span>
            </span>
            <span className="font-mono text-[9px] tracking-widest text-slate-400 uppercase">
              LIVE WIN PROBABILITY
            </span>
            <span className="font-mono text-white">
              <span className="text-[#00E5CC]">{winProbB}%</span>{' '}
              {teamB.shortName} 实时胜率
            </span>
          </div>
          <div className="mt-1 flex h-1.5 w-full overflow-hidden rounded-full bg-white/10">
            <div
              className="h-full bg-gradient-to-r from-[#FF4655] to-rose-400 transition-all duration-300"
              style={{ width: `${winProbA}%` }}
            />
            <div
              className="h-full bg-gradient-to-l from-[#00E5CC] to-cyan-400 transition-all duration-300"
              style={{ width: `${winProbB}%` }}
            />
          </div>
        </div>
      </div>

      {/* Round Win History Timeline */}
      <div className="flex items-center gap-1 overflow-x-auto rounded-lg border border-white/10 bg-[#0D131C] px-2.5 py-1.5">
        <span className="mr-1 shrink-0 font-mono text-[9px] font-bold tracking-wider text-slate-500 uppercase">
          TIMELINE
        </span>
        {round.roundHistory.length === 0 ? (
          <span className="text-[11px] text-slate-500">
            第 1 回合进行中，回合胜负图标将在此实时记录…
          </span>
        ) : (
          round.roundHistory.map((rh, idx) => {
            const isHalfSwap = rh.roundNumber === 13 || (rh.roundNumber >= 25 && rh.roundNumber === 25);
            const isWinA = rh.winnerSide === 'A';
            const Icon =
              rh.reason === 'SPIKE_DETONATED'
                ? Bomb
                : rh.reason === 'SPIKE_DEFUSED'
                  ? Wrench
                  : rh.reason === 'TIME_EXPIRED'
                    ? Clock
                    : Skull;

            return (
              <div key={`rh-${rh.roundNumber}-${idx}`} className="flex items-center gap-1">
                {isHalfSwap && (
                  <span className="mx-1 rounded bg-white/10 px-1 py-0.5 font-mono text-[8px] font-bold text-slate-300">
                    {rh.roundNumber === 13 ? 'SWAP' : 'OT'}
                  </span>
                )}
                <div
                  title={`R${rh.roundNumber}: ${isWinA ? teamA.shortName : teamB.shortName} (${rh.reason})${rh.badge ? ` [${rh.badge}]` : ''}`}
                  className={`relative flex h-6 w-6 shrink-0 items-center justify-center rounded border text-[10px] ${
                    isWinA
                      ? 'border-[#FF4655]/50 bg-[#FF4655]/20 text-[#FF7A85]'
                      : 'border-[#00E5CC]/50 bg-[#00E5CC]/20 text-[#00E5CC]'
                  }`}
                >
                  <Icon className="h-3 w-3" />
                  {rh.badge && (
                    <span className="absolute -top-1 -right-1 h-2 w-2 rounded-full bg-amber-400 ring-1 ring-[#0D131C]" />
                  )}
                </div>
              </div>
            );
          })
        )}

        {/* Map Series Breakdown Badges */}
        <div className="ml-auto flex shrink-0 items-center gap-1.5 pl-2">
          {bo3.mapScores.map((ms, idx) => (
            <span
              key={`bo3-m-${idx}`}
              className={`rounded px-1.5 py-0.5 font-mono text-[9px] font-bold ${
                idx === bo3.currentMapIndex
                  ? 'border border-[#00E5CC]/40 bg-[#00E5CC]/15 text-[#00E5CC]'
                  : 'bg-white/5 text-slate-400'
              }`}
            >
              M{idx + 1}: {ms.teamARounds}-{ms.teamBRounds}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

export { Swords, Shield };
