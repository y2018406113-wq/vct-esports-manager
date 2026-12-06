import { useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Coins,
  Crosshair,
  Shield,
  SkipForward,
  Sparkles,
  TrendingDown,
} from 'lucide-react';
import { AGENTS_BY_ID, WEAPONS_BY_ID } from '../../data';
import { LOSS_STREAK_BONUSES } from '../../engine';
import type {
  ArmorTier,
  BuyStrategy,
  CoachBuyOrder,
  LivePlayerState,
  LiveRoundState,
  Team,
  TeamEconomyState,
  TeamSide,
} from '../../types';
import { COACH_BUY_OPTIONS } from '../coach/CoachConsole';
import { TeamBadge } from '../lobby/TeamBadge';

export interface BuyPhasePanelProps {
  teamA: Team;
  teamB: Team;
  round: LiveRoundState;
  teamAPlayers: LivePlayerState[];
  teamBPlayers: LivePlayerState[];
  paused: boolean;
  povPlayerId: string | null;
  controlledSide?: TeamSide;
  coachBuyOrder?: CoachBuyOrder;
  onSetCoachBuyOrder?: (order: CoachBuyOrder) => void;
  onSelectPov?: (playerId: string) => void;
  onSkipBuyPhase?: () => void;
}

const BUY_LABEL_META: Record<
  BuyStrategy,
  { text: string; badgeCls: string }
> = {
  PISTOL: {
    text: 'PISTOL · 手枪局 ($800)',
    badgeCls: 'border-sky-400/50 bg-sky-500/20 text-sky-200',
  },
  ECO: {
    text: 'ECO',
    badgeCls: 'border-slate-400/40 bg-slate-500/20 text-slate-200',
  },
  HALF_BUY: {
    text: '半起 SEMI',
    badgeCls: 'border-amber-400/45 bg-amber-500/20 text-amber-200',
  },
  FORCE_BUY: {
    text: '强起 FORCE BUY',
    badgeCls: 'border-orange-400/50 bg-orange-500/20 text-orange-200',
  },
  BONUS: {
    text: '奖励局 BONUS',
    badgeCls: 'border-emerald-400/50 bg-emerald-500/20 text-emerald-200',
  },
  FULL_BUY: {
    text: '全起 FULL BUY',
    badgeCls: 'border-[#00E5CC]/50 bg-[#00E5CC]/20 text-[#00E5CC]',
  },
  OVERTIME: {
    text: '全起 FULL BUY · 加时 $5000',
    badgeCls: 'border-purple-400/55 bg-purple-500/20 text-purple-200',
  },
};

function formatArmorTier(tier: ArmorTier, amount: number): { label: string; cls: string } {
  const rounded = Math.round(amount);
  if (tier === 'HEAVY') {
    return { label: `全甲 (${rounded})`, cls: 'text-sky-300 border-sky-400/40 bg-sky-500/15' };
  }
  if (tier === 'LIGHT') {
    return { label: `轻甲 (${rounded})`, cls: 'text-cyan-300 border-cyan-400/35 bg-cyan-500/10' };
  }
  return { label: '无', cls: 'text-slate-500 border-white/10 bg-white/5' };
}

function TeamBuyCard({
  team,
  side,
  players,
  economy,
  attackingSide,
  povPlayerId,
  isControlled,
  coachBuyOrder,
  onSetCoachBuyOrder,
  onSelectPov,
}: {
  team: Team;
  side: TeamSide;
  players: LivePlayerState[];
  economy: TeamEconomyState | undefined;
  attackingSide: TeamSide;
  povPlayerId: string | null;
  isControlled?: boolean;
  coachBuyOrder?: CoachBuyOrder;
  onSetCoachBuyOrder?: (order: CoachBuyOrder) => void;
  onSelectPov?: (playerId: string) => void;
}) {
  const isAtk = side === attackingSide;
  const accentColor = isAtk ? '#FF4655' : '#00E5CC';
  const buyMeta = economy
    ? BUY_LABEL_META[economy.buyStrategy]
    : BUY_LABEL_META.PISTOL;
  const lossStreak = economy?.lossStreak ?? 0;
  const earnedTiers = Math.min(3, lossStreak);
  const nextLossBonus = economy?.nextLossBonusTier ?? 1900;
  const currentLossBonus = economy?.lossBonusTier ?? 1900;

  return (
    <div
      className="rounded-xl border border-white/10 bg-[#0B1018]/90 p-3"
      data-testid={`buy-team-section-${side}`}
    >
      {/* Team Summary Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2.5">
        <div className="flex items-center gap-2">
          <TeamBadge team={team} size="sm" />
          <div>
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-black tracking-wide text-white uppercase">
                {team.shortName}
              </span>
              <span
                className="rounded px-1.5 py-0.5 font-mono text-[9px] font-black uppercase"
                style={{
                  backgroundColor: `${accentColor}25`,
                  color: accentColor,
                }}
              >
                {isAtk ? 'ATK 进攻' : 'DEF 防守'}
              </span>
              <span
                data-testid={`buy-tag-${side}`}
                className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-black ${buyMeta.badgeCls}`}
              >
                {buyMeta.text}
              </span>
            </div>
          </div>
        </div>

        {/* Team Economy Totals */}
        <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
          <div className="rounded-md border border-white/10 bg-black/40 px-2 py-1">
            <span className="text-[9px] text-slate-400">本回合花费 </span>
            <span
              data-testid={`buy-team-spent-${side}`}
              className="font-black text-amber-300 tabular-nums"
            >
              ${(economy?.totalSpent ?? 0).toLocaleString()}
            </span>
          </div>
          <div className="rounded-md border border-white/10 bg-black/40 px-2 py-1">
            <span className="text-[9px] text-slate-400">全队剩余 </span>
            <span
              data-testid={`buy-team-credits-${side}`}
              className="font-black text-emerald-300 tabular-nums"
            >
              ${(economy?.totalCredits ?? 0).toLocaleString()}
            </span>
          </div>
        </div>
      </div>

      {/* Loss Streak Bonus 1900 / 2400 / 2900 Tier Indicator */}
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/5 bg-black/30 px-2.5 py-1.5">
        <div className="flex items-center gap-1.5 text-[10px]">
          <TrendingDown className="h-3.5 w-3.5 text-amber-400" />
          <span
            data-testid={`loss-streak-${side}`}
            className="font-bold text-slate-200"
          >
            连败 {lossStreak} 场
          </span>
          <span className="text-slate-500">·</span>
          <span className="font-mono text-[10px] text-slate-300">
            {lossStreak === 0
              ? `若本回合失利补偿 $${nextLossBonus}`
              : `当前档位 $${currentLossBonus} · 下档若负 $${nextLossBonus}`}
          </span>
        </div>

        <div
          className="flex items-center gap-1"
          data-testid={`loss-bonus-tiers-${side}`}
        >
          {LOSS_STREAK_BONUSES.map((tier, idx) => {
            const isEarned = idx < earnedTiers;
            const isNext = nextLossBonus === tier;
            return (
              <span
                key={`${side}-loss-${tier}`}
                data-tier={tier}
                data-earned={isEarned ? 'true' : 'false'}
                data-next={isNext ? 'true' : 'false'}
                className={`rounded border px-1.5 py-0.5 font-mono text-[9px] font-black tabular-nums transition ${
                  isEarned && isNext
                    ? 'border-amber-300 bg-amber-500/30 text-amber-100 ring-1 ring-amber-300/60'
                    : isEarned
                      ? 'border-amber-400/60 bg-amber-500/20 text-amber-200'
                      : isNext
                        ? 'border-cyan-400/70 bg-cyan-500/20 text-cyan-200 ring-1 ring-cyan-400/45'
                        : 'border-white/10 bg-white/5 text-slate-500'
                }`}
                title={
                  isEarned && isNext
                    ? `已达最高连败补偿 $${tier}`
                    : isEarned
                      ? `已触发连败补偿 $${tier}`
                      : isNext
                        ? `本回合若失利将获 $${tier} 连败补偿`
                        : `连败 ${idx + 1} 场补偿 $${tier}`
                }
              >
                ${tier}
                {isNext ? '★' : ''}
              </span>
            );
          })}
        </div>
      </div>

      {/* Inline Coach Economy Override Controls for Controlled Team */}
      {isControlled && onSetCoachBuyOrder && (
        <div
          data-testid={`buy-panel-coach-controls-${side}`}
          className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#00E5CC]/30 bg-[#00E5CC]/8 px-2.5 py-1.5"
        >
          <span className="font-mono text-[10px] font-black text-[#00E5CC]">
            教练经济干预：
          </span>
          <div className="flex flex-wrap items-center gap-1">
            {COACH_BUY_OPTIONS.map((opt) => {
              const active = coachBuyOrder === opt.id;
              return (
                <button
                  key={`bp-buy-${opt.id}`}
                  type="button"
                  onClick={() => onSetCoachBuyOrder(opt.id)}
                  data-testid={`buy-panel-order-${opt.id}`}
                  className={`rounded-md border px-2 py-0.5 font-mono text-[10px] font-black transition ${
                    active
                      ? 'border-[#00E5CC] bg-[#00E5CC] text-[#080C12]'
                      : 'border-white/15 bg-black/35 text-slate-200 hover:border-white/35'
                  }`}
                >
                  {opt.shortLabel}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* 5-Player Authentic Purchase Table */}
      <div className="mt-2 overflow-x-auto">
        <table
          className="w-full text-left text-[11px]"
          data-testid={`buy-roster-table-${side}`}
        >
          <thead>
            <tr className="border-b border-white/10 font-mono text-[9px] text-slate-400 uppercase">
              <th className="py-1.5 pr-2">选手</th>
              <th className="px-1.5 py-1.5">主武器</th>
              <th className="px-1.5 py-1.5">副武器</th>
              <th className="px-1.5 py-1.5">护甲</th>
              <th className="px-1.5 py-1.5 text-center">技能购入</th>
              <th className="px-1.5 py-1.5 text-right">回合初</th>
              <th className="px-1.5 py-1.5 text-right">花费</th>
              <th className="py-1.5 pl-1.5 text-right">剩余</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/5">
            {players.map((p) => {
              const agent = AGENTS_BY_ID[p.agentId];
              const detail = p.buyDetail;
              const primaryId = detail?.primaryWeaponId ?? null;
              const sidearmId = detail?.sidearmId ?? p.sidearmId ?? 'classic';
              const primaryWeapon = primaryId ? WEAPONS_BY_ID[primaryId] : null;
              const sidearmWeapon = WEAPONS_BY_ID[sidearmId];
              const armorTier: ArmorTier =
                detail?.armorTier ??
                (p.armor >= 35 ? 'HEAVY' : p.armor > 0 ? 'LIGHT' : 'NONE');
              const armorAmount = detail?.armorAmount ?? p.armor;
              const armorMeta = formatArmorTier(armorTier, armorAmount);

              const headhunterQ = agent?.abilities.some(
                (a) => a.slot === 'Q' && a.id === 'chamber-headhunter',
              );
              const qBoughtDisplay = detail
                ? headhunterQ
                  ? detail.utilityPurchased.Q > 0
                    ? 1
                    : 0
                  : detail.utilityPurchased.Q
                : 0;
              const qTotalRaw = detail
                ? detail.utilityTotalCharges.Q
                : p.utilityCharges?.Q ?? 0;
              const qTotalDisplay = headhunterQ ? (qTotalRaw > 0 ? 1 : 0) : qTotalRaw;

              const utilBought = detail
                ? detail.utilityPurchased.C + qBoughtDisplay + detail.utilityPurchased.E
                : 0;
              const utilTotal = detail
                ? detail.utilityTotalCharges.C + qTotalDisplay + detail.utilityTotalCharges.E
                : (p.utilityCharges?.C ?? 0) + qTotalDisplay + (p.utilityCharges?.E ?? 0);

              const starting = detail?.startingCredits ?? p.credits;
              const spent = detail?.creditsSpent ?? 0;
              const remaining = detail?.creditsRemaining ?? p.credits;
              const isPov = povPlayerId === p.playerId;

              return (
                <tr
                  key={p.playerId}
                  data-testid={`buy-player-row-${p.playerId}`}
                  data-weapon-id={p.weaponId}
                  data-primary-weapon-id={primaryId ?? ''}
                  data-sidearm-id={sidearmId}
                  data-armor={Math.round(armorAmount)}
                  data-starting={starting}
                  data-credits={remaining}
                  data-spent={spent}
                  onClick={() => onSelectPov?.(p.playerId)}
                  className={`transition ${
                    onSelectPov ? 'cursor-pointer hover:bg-white/5' : ''
                  } ${isPov ? 'bg-amber-400/10' : ''}`}
                >
                  <td className="py-1.5 pr-2">
                    <div className="flex items-center gap-1.5">
                      <span
                        className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded border font-mono text-[8px] font-black text-white"
                        style={{
                          borderColor: `${agent?.color ?? accentColor}88`,
                          backgroundColor: `${agent?.color ?? accentColor}25`,
                        }}
                      >
                        {agent?.name.slice(0, 3).toUpperCase() ??
                          p.agentId.slice(0, 3).toUpperCase()}
                      </span>
                      <span className="truncate font-bold text-white">
                        {p.handle}
                      </span>
                    </div>
                  </td>

                  <td className="px-1.5 py-1.5">
                    {primaryWeapon ? (
                      <span className="inline-flex items-center gap-1 rounded bg-white/10 px-1.5 py-0.5 font-semibold text-white">
                        <Crosshair className="h-2.5 w-2.5 text-[#00E5CC]" />
                        {primaryWeapon.nameZh}
                      </span>
                    ) : (
                      <span className="font-mono text-slate-500">无主武器</span>
                    )}
                  </td>

                  <td className="px-1.5 py-1.5 font-medium text-slate-300">
                    {sidearmWeapon?.nameZh ?? sidearmId}
                  </td>

                  <td className="px-1.5 py-1.5">
                    <span
                      className={`inline-flex items-center gap-0.5 rounded border px-1.5 py-0.5 font-mono text-[10px] font-bold ${armorMeta.cls}`}
                    >
                      <Shield className="h-2.5 w-2.5" />
                      {armorMeta.label}
                    </span>
                  </td>

                  <td
                    className="px-1.5 py-1.5 text-center font-mono"
                    title={
                      detail
                        ? `本回合购入 C:${detail.utilityPurchased.C} Q:${detail.utilityPurchased.Q}${headhunterQ ? '发' : ''} E:${detail.utilityPurchased.E} (总充能 C:${detail.utilityTotalCharges.C} Q:${detail.utilityTotalCharges.Q}${headhunterQ ? '发' : ''} E:${detail.utilityTotalCharges.E})`
                        : undefined
                    }
                  >
                    <span
                      className={`inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-bold ${
                        utilBought > 0
                          ? 'bg-sky-500/15 text-sky-300'
                          : 'bg-white/5 text-slate-400'
                      }`}
                    >
                      <Sparkles className="h-2.5 w-2.5" />
                      {utilBought} 项
                      <span className="text-[9px] text-slate-400">
                        (共{utilTotal})
                      </span>
                    </span>
                  </td>

                  <td className="px-1.5 py-1.5 text-right font-mono text-slate-300 tabular-nums">
                    ${starting.toLocaleString()}
                  </td>

                  <td className="px-1.5 py-1.5 text-right font-mono font-bold text-amber-300 tabular-nums">
                    ${spent.toLocaleString()}
                  </td>

                  <td className="py-1.5 pl-1.5 text-right font-mono font-black text-emerald-300 tabular-nums">
                    ${remaining.toLocaleString()}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function BuyPhasePanel({
  teamA,
  teamB,
  round,
  teamAPlayers,
  teamBPlayers,
  paused,
  povPlayerId,
  controlledSide = 'A',
  coachBuyOrder = 'AUTO',
  onSetCoachBuyOrder,
  onSelectPov,
  onSkipBuyPhase,
}: BuyPhasePanelProps) {
  const [collapsed, setCollapsed] = useState(false);

  const buyRemaining = round.buyPhaseRemainingSec ?? 0;
  const buyTotal = Math.max(0.1, round.buyPhaseTotalSec ?? 10);
  const buyProgressPct = Math.max(
    0,
    Math.min(100, (buyRemaining / buyTotal) * 100),
  );

  const roundTag =
    round.roundNumber === 1
      ? 'R1 上半场手枪局 · $800'
      : round.roundNumber === 13
        ? 'R13 下半场手枪局 · $800'
        : round.roundNumber >= 25
          ? `OT ${round.roundNumber - 24} 加时回合 · $5000`
          : `ROUND ${round.roundNumber} · 备战采购`;

  return (
    <div
      data-testid="buy-phase-panel"
      className="overflow-hidden rounded-xl border border-cyan-400/35 bg-gradient-to-b from-[#0E1824]/95 to-[#0A1018]/95 shadow-[0_0_24px_rgba(0,229,204,0.12)]"
    >
      {/* Top Bar: BUY PHASE Title, Countdown, Progress Bar & Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 bg-black/30 px-3 py-2 sm:px-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-md border border-cyan-400/60 bg-cyan-500/20 px-2.5 py-1 font-mono text-[11px] font-black tracking-wider text-cyan-200 uppercase">
            <Coins className="h-3.5 w-3.5 text-[#00E5CC]" />
            <span>购买阶段 BUY PHASE</span>
          </span>
          <span className="rounded bg-white/10 px-2 py-0.5 font-mono text-[10px] font-bold text-slate-200">
            {roundTag}
          </span>
          <span className="hidden font-mono text-[10px] text-slate-400 md:inline">
            屏障后备战 · 回合 1:40 倒计时未开始
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Countdown & Progress */}
          <div className="flex items-center gap-2">
            <span
              data-testid="buy-phase-countdown"
              className={`font-mono text-sm font-black tabular-nums ${
                paused ? 'text-amber-300' : 'text-[#00E5CC]'
              }`}
            >
              {buyRemaining.toFixed(1)}s{paused ? ' (暂停)' : ''}
            </span>
            <div className="h-2 w-28 overflow-hidden rounded-full bg-white/10 sm:w-36">
              <div
                className="h-full bg-gradient-to-r from-[#00E5CC] to-sky-400 transition-all duration-75"
                style={{ width: `${buyProgressPct}%` }}
              />
            </div>
          </div>

          {onSkipBuyPhase && (
            <button
              type="button"
              onClick={onSkipBuyPhase}
              data-testid="buy-panel-skip-btn"
              className="flex items-center gap-1 rounded-lg border border-cyan-400/50 bg-cyan-500/20 px-2.5 py-1 text-[11px] font-bold text-cyan-200 hover:bg-cyan-500/30"
            >
              <SkipForward className="h-3 w-3" />
              <span>跳过购买</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setCollapsed((v) => !v)}
            className="flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2 py-1 text-[11px] font-semibold text-slate-300 hover:bg-white/10"
          >
            <span>{collapsed ? '展开买枪详情' : '收起'}</span>
            {collapsed ? (
              <ChevronDown className="h-3.5 w-3.5" />
            ) : (
              <ChevronUp className="h-3.5 w-3.5" />
            )}
          </button>
        </div>
      </div>

      {/* 5v5 Authentic Purchase Manifest Grid */}
      {!collapsed && (
        <div className="grid grid-cols-1 gap-3 p-3 lg:grid-cols-2">
          <TeamBuyCard
            team={teamA}
            side="A"
            players={teamAPlayers}
            economy={round.teamAEconomy}
            attackingSide={round.attackingSide}
            povPlayerId={povPlayerId}
            isControlled={controlledSide === 'A'}
            coachBuyOrder={coachBuyOrder}
            onSetCoachBuyOrder={onSetCoachBuyOrder}
            onSelectPov={onSelectPov}
          />
          <TeamBuyCard
            team={teamB}
            side="B"
            players={teamBPlayers}
            economy={round.teamBEconomy}
            attackingSide={round.attackingSide}
            povPlayerId={povPlayerId}
            isControlled={controlledSide === 'B'}
            coachBuyOrder={coachBuyOrder}
            onSetCoachBuyOrder={onSetCoachBuyOrder}
            onSelectPov={onSelectPov}
          />
        </div>
      )}
    </div>
  );
}
