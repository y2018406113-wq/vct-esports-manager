import {
  ChevronDown,
  ChevronUp,
  Coins,
  Crosshair,
  Shield,
  SkipForward,
  Sparkles,
  Star,
  TrendingDown,
} from 'lucide-react';
import { AGENTS_BY_ID, WEAPONS_BY_ID } from '../../data';
import { LOSS_STREAK_BONUSES } from '../../engine';
import type {
  ArmorTier,
  BuyStrategy,
  CoachBuyOrder,
  CoachMapNote,
  LivePlayerState,
  LiveRoundState,
  Team,
  TeamEconomyState,
  TeamSide,
  TeamTacticCommand,
} from '../../types';
import { commandName, reasonName } from '../coach/matchday';
import { COACH_BUY_OPTIONS } from '../coach/CoachConsole';
import { TeamBadge } from '../lobby/TeamBadge';

export interface BuyPhasePanelProps {
  collapsed: boolean;
  onToggle: () => void;
  note?: CoachMapNote;
  teamTactic: TeamTacticCommand;
  onSetTeamTactic: (command: TeamTacticCommand) => void;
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
    badgeCls: 'border-slate-400/40 bg-slate-500/20 text-copy',
  },
  HALF_BUY: {
    text: '半起 SEMI',
    badgeCls: 'border-warn/45 bg-warn/20 text-warn',
  },
  FORCE_BUY: {
    text: '强起 FORCE BUY',
    badgeCls: 'border-orange-400/50 bg-orange-500/20 text-orange-200',
  },
  BONUS: {
    text: '奖励局 BONUS',
    badgeCls: 'border-emerald-400/50 bg-good/20 text-good',
  },
  FULL_BUY: {
    text: '全起 FULL BUY',
    badgeCls: 'border-good/50 bg-good/20 text-good',
  },
  OVERTIME: {
    text: '全起 FULL BUY · 加时 $5000',
    badgeCls: 'border-purple-400/55 bg-purple-500/20 text-purple-200',
  },
};

function formatArmorTier(tier: ArmorTier, amount: number): { label: string; cls: string } {
  const rounded = Math.round(amount);
  if (tier === 'HEAVY') {
    return { label: `全甲 (${rounded})`, cls: 'text-info border-sky-400/40 bg-sky-500/15' };
  }
  if (tier === 'LIGHT') {
    return { label: `轻甲 (${rounded})`, cls: 'text-info border-info/35 bg-info/10' };
  }
  return { label: '无', cls: 'text-muted border-line bg-raised' };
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
  const accentColor = isAtk ? 'var(--color-attack)' : 'var(--color-good)';
  const buyMeta = economy
    ? BUY_LABEL_META[economy.buyStrategy]
    : BUY_LABEL_META.PISTOL;
  const lossStreak = economy?.lossStreak ?? 0;
  const earnedTiers = Math.min(3, lossStreak);
  const nextLossBonus = economy?.nextLossBonusTier ?? 1900;
  const currentLossBonus = economy?.lossBonusTier ?? 1900;

  return (
    <div
      className="rounded-board border border-line bg-void/90 p-3"
      data-testid={`buy-team-section-${side}`}
    >
      {/* Team Summary Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2.5">
        <div className="flex items-center gap-2">
          <TeamBadge team={team} size="sm" />
          <div>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-black tracking-wide text-ink uppercase">
                {team.shortName}
              </span>
              <span
                className="rounded px-1.5 py-0.5 font-mono text-[11px] font-black uppercase"
                style={{
                  backgroundColor: `color-mix(in srgb, ${accentColor} 15%, transparent)`,
                  color: accentColor,
                }}
              >
                {isAtk ? 'ATK 进攻' : 'DEF 防守'}
              </span>
              <span
                data-testid={`buy-tag-${side}`}
                className={`rounded border px-1.5 py-0.5 font-mono text-[11px] font-black ${buyMeta.badgeCls}`}
              >
                {buyMeta.text}
              </span>
            </div>
          </div>
        </div>

        {/* Team Economy Totals */}
        <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
          <div className="rounded-control border border-line bg-black/40 px-2 py-1">
            <span className="text-[11px] text-muted">本回合花费 </span>
            <span
              data-testid={`buy-team-spent-${side}`}
              className="font-black text-warn tabular-nums"
            >
              ${(economy?.totalSpent ?? 0).toLocaleString()}
            </span>
          </div>
          <div className="rounded-control border border-line bg-black/40 px-2 py-1">
            <span className="text-[11px] text-muted">全队剩余 </span>
            <span
              data-testid={`buy-team-credits-${side}`}
              className="font-black text-good tabular-nums"
            >
              ${(economy?.totalCredits ?? 0).toLocaleString()}
            </span>
          </div>
        </div>
      </div>

      {/* Loss Streak Bonus 1900 / 2400 / 2900 Tier Indicator */}
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-board border border-line bg-void px-2.5 py-1.5">
        <div className="flex items-center gap-1.5 text-[11px]">
          <TrendingDown className="h-3.5 w-3.5 text-warn" />
          <span
            data-testid={`loss-streak-${side}`}
            className="font-bold text-copy"
          >
            连败 {lossStreak} 场
          </span>
          <span className="text-muted">·</span>
          <span className="font-mono text-[11px] text-copy">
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
                className={`rounded border px-1.5 py-0.5 font-mono text-[11px] font-black tabular-nums transition ${
                  isEarned && isNext
                    ? 'border-amber-300 bg-warn/30 text-warn ring-1 ring-amber-300/60'
                    : isEarned
                      ? 'border-warn/60 bg-warn/20 text-warn'
                      : isNext
                        ? 'border-info/70 bg-info/20 text-info ring-1 ring-cyan-400/45'
                        : 'border-line bg-raised text-muted'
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
                {isNext && <Star className="inline size-3" aria-hidden="true" />}
              </span>
            );
          })}
        </div>
      </div>

      {/* Inline Coach Economy Override Controls for Controlled Team */}
      {isControlled && onSetCoachBuyOrder && (
        <div
          data-testid={`buy-panel-coach-controls-${side}`}
          className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-board border border-good/30 bg-good/8 px-2.5 py-1.5"
        >
          <span className="font-mono text-[11px] font-black text-good">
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
                  className={`rounded-control border px-2 py-0.5 font-mono text-[11px] font-black transition ${
                    active
                      ? 'border-good bg-good text-void'
                      : 'border-rule bg-black/35 text-copy hover:border-white/35'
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
      <div className="mt-2">
        <table
          className="live-table w-full text-left text-[11px]"
          data-testid={`buy-roster-table-${side}`}
        >
          <thead>
            <tr className="border-b border-line font-mono text-[11px] text-muted uppercase">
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
                    onSelectPov ? 'cursor-pointer hover:bg-raised' : ''
                  } ${isPov ? 'bg-warn/10' : ''}`}
                >
                  <td data-label="选手" className="py-1.5 pr-2">
                    <div className="flex items-center gap-1.5">
                      <span
                        className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded border font-mono text-[8px] font-black text-ink"
                        style={{
                          borderColor: `color-mix(in srgb, ${agent?.color ?? accentColor} 53%, transparent)`,
                          backgroundColor: `color-mix(in srgb, ${agent?.color ?? accentColor} 15%, transparent)`,
                        }}
                      >
                        {agent?.name.slice(0, 3).toUpperCase() ??
                          p.agentId.slice(0, 3).toUpperCase()}
                      </span>
                      <span className="wrap-anywhere font-bold text-ink">
                        {p.handle}
                      </span>
                    </div>
                  </td>

                  <td data-label="主武器" className="px-1.5 py-1.5">
                    {primaryWeapon ? (
                      <span className="inline-flex items-center gap-1 rounded bg-hover px-1.5 py-0.5 font-semibold text-ink">
                        <Crosshair className="h-2.5 w-2.5 text-good" />
                        {primaryWeapon.nameZh}
                      </span>
                    ) : (
                      <span className="font-mono text-muted">无主武器</span>
                    )}
                  </td>

                  <td data-label="副武器" className="px-1.5 py-1.5 font-medium text-copy">
                    {sidearmWeapon?.nameZh ?? sidearmId}
                  </td>

                  <td data-label="护甲" className="px-1.5 py-1.5">
                    <span
                      className={`inline-flex items-center gap-0.5 rounded border px-1.5 py-0.5 font-mono text-[11px] font-bold ${armorMeta.cls}`}
                    >
                      <Shield className="h-2.5 w-2.5" />
                      {armorMeta.label}
                    </span>
                  </td>

                  <td data-label="技能购入" className="px-1.5 py-1.5 text-center font-mono"
                    title={
                      detail
                        ? `本回合购入 C:${detail.utilityPurchased.C} Q:${detail.utilityPurchased.Q}${headhunterQ ? '发' : ''} E:${detail.utilityPurchased.E} (总充能 C:${detail.utilityTotalCharges.C} Q:${detail.utilityTotalCharges.Q}${headhunterQ ? '发' : ''} E:${detail.utilityTotalCharges.E})`
                        : undefined
                    }
                  >
                    <span
                      className={`inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[11px] font-bold ${
                        utilBought > 0
                          ? 'bg-sky-500/15 text-info'
                          : 'bg-raised text-muted'
                      }`}
                    >
                      <Sparkles className="h-2.5 w-2.5" />
                      {utilBought} 项
                      <span className="text-[11px] text-muted">
                        (共{utilTotal})
                      </span>
                    </span>
                  </td>

                  <td data-label="回合初" className="px-1.5 py-1.5 text-right font-mono text-copy tabular-nums">
                    ${starting.toLocaleString()}
                  </td>

                  <td data-label="花费" className="px-1.5 py-1.5 text-right font-mono font-bold text-warn tabular-nums">
                    ${spent.toLocaleString()}
                  </td>

                  <td data-label="剩余" className="py-1.5 pl-1.5 text-right font-mono font-black text-good tabular-nums">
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
  collapsed,
  onToggle,
  note,
  teamTactic,
  onSetTeamTactic,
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
  const last = round.roundHistory.at(-1);
  const order = note?.orders.find(o => o.round === last?.roundNumber);
  const attacking = round.attackingSide === controlledSide;
  const recent = round.roundHistory.slice(-5);
  const wins = recent.filter(r => r.winnerSide === controlledSide).length;
  const prior = last && (order ? commandName(order.command, order.attackingSide === controlledSide)
    : reasonName[last.reason]);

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
      className="circuit-panel"
    >
      {/* Top Bar: BUY PHASE Title, Countdown, Progress Bar & Controls */}
      <div className="flex items-center justify-between gap-1 border-b border-line bg-void px-2 py-1 sm:flex-wrap sm:gap-3 sm:px-4 sm:py-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="hidden items-center gap-1.5 rounded-control border border-info/60 bg-info/20 px-2 py-1 font-mono text-[11px] font-black tracking-wider text-info uppercase sm:inline-flex">
            <Coins className="h-3.5 w-3.5 text-good" />
            <span>购买阶段</span>
          </span>
          <span className="hidden rounded bg-hover px-2 py-0.5 font-mono text-[11px] font-bold text-copy sm:inline">
            {roundTag}
          </span>
          <div data-testid="round-brief" className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-semibold tabular-nums">
            {last && (
              <span className={last.winnerSide === controlledSide ? 'text-good' : 'text-attack'}>
                R{last.roundNumber} {prior} · {last.winnerSide === controlledSide ? '胜' : '负'}
              </span>
            )}
            {recent.length >= 3 && <span className="text-copy">近 {recent.length} 回合 {wins} 胜</span>}
            <span className="text-ink">
              {round.roundNumber === 13 ? '换边 · ' : ''}{attacking ? '攻' : '守'} · {commandName(teamTactic, attacking)}
              {teamTactic !== 'DEFAULT' && <span className="ml-1 text-good">已下达</span>}
            </span>
            {order && order.attackingSide === round.attackingSide && order.command !== 'DEFAULT' &&
              order.command !== 'SAVE' && teamTactic === 'DEFAULT' && (
                <button type="button" data-testid="repeat-order" onClick={() => onSetTeamTactic(order.command)}
                  className="min-h-11 rounded-control border border-good/40 px-2 text-good hover:bg-good/15 sm:min-h-7">
                  沿用上回合战术
                </button>
              )}
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2.5">
          {/* Countdown & Progress */}
          <div className="hidden items-center gap-2 sm:flex">
            <span
              data-testid="buy-phase-countdown"
              className={`font-mono text-sm font-black tabular-nums ${
                paused ? 'text-warn' : 'text-good'
              }`}
            >
              {buyRemaining.toFixed(1)}s{paused ? ' (暂停)' : ''}
            </span>
            <div className="h-2 w-28 overflow-hidden rounded-full bg-hover sm:w-36">
              <div
                className="h-full bg-gradient-to-r from-good to-sky-400 motion-safe:transition-colors duration-75"
                style={{ width: `${buyProgressPct}%` }}
              />
            </div>
          </div>

          {onSkipBuyPhase && (
            <button
              type="button"
              onClick={onSkipBuyPhase}
              data-testid="buy-panel-skip-btn"
              className="hidden items-center gap-1 rounded-board border border-info/50 bg-info/20 px-2.5 py-1 text-[11px] font-bold text-info hover:bg-info/30 xl:flex"
            >
              <SkipForward className="h-3 w-3" />
              <span>跳过购买</span>
            </button>
          )}

          <button
            type="button"
            onClick={onToggle}
            aria-expanded={!collapsed}
            data-testid="buy-details-toggle"
            className="flex min-h-11 items-center gap-1 rounded-board border border-line bg-raised px-2 py-1 text-[11px] font-semibold text-copy hover:bg-hover sm:min-h-7"
          >
            <span>{collapsed ? '购买详情' : '收起'}</span>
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
