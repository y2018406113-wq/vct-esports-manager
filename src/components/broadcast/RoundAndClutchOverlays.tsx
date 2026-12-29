import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowLeftRight,
  Award,
  Film,
  Flame,
  HeartPulse,
  ShieldAlert,
} from 'lucide-react';
import type {
  ClutchState,
  RoundHistoryEntry,
  RoundMedalBadge,
  SideSwapBannerState,
  TeamSide,
} from '../../types';

interface ClutchOverlayProps {
  clutchState: ClutchState | null | undefined;
}

export function ClutchOverlay({ clutchState }: ClutchOverlayProps) {
  return (
    <AnimatePresence>
      {clutchState && clutchState.active && (
        <>
          {/* Breathing Crimson Vignette */}
          <motion.div
            key="clutch-vignette"
            initial={{ opacity: 0 }}
            animate={{ opacity: [0.35, 0.72, 0.35] }}
            exit={{ opacity: 0 }}
            transition={{ duration: 1.5, repeat: Infinity, ease: 'easeInOut' }}
            aria-hidden="true"
            className="pointer-events-none fixed inset-0 z-30 motion-reduce:hidden"
            style={{
              boxShadow: 'inset 0 0 120px rgba(255, 70, 85, 0.45)',
            }}
          />

          {/* Dedicated scoreboard row; never float over the clock or map. */}
          <motion.div
            key={`clutch-banner-${clutchState.playerId}-${clutchState.vsLabel}`}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            role="status"
            data-testid="live-clutch-status"
            className="flex min-w-0 justify-center border-t border-key/25 bg-key/8 px-2 py-1.5"
          >
            <div className="flex min-w-0 max-w-full items-center gap-2 rounded-full border border-key/55 bg-[#180C12] px-3 py-0.5">
              <HeartPulse className="size-4 shrink-0 text-key motion-safe:animate-pulse" aria-hidden="true" />
              <span className="shrink-0 font-mono text-xs font-black tracking-wider text-attack uppercase">
                CLUTCH {clutchState.vsLabel}
              </span>
              <span className="h-3 w-px shrink-0 bg-white/20" aria-hidden="true" />
              <span className="min-w-0 truncate text-xs font-black text-ink" title={clutchState.playerHandle}>
                {clutchState.playerHandle}
              </span>
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}

interface RoundBannerOverlayProps {
  banner: {
    coachTags?: string[];
    roundNumber: number;
    winnerSide: TeamSide;
    winnerShortName: string;
    reason: RoundHistoryEntry['reason'];
    badge?: RoundMedalBadge;
    clutchPlayerHandle?: string;
  } | null;
  highlightTags?: Array<{
    heroHandle: string;
    label: string;
  }>;
}

const REASON_TEXT: Record<RoundHistoryEntry['reason'], string> = {
  ELIMINATION: '歼灭敌方全员',
  SPIKE_DETONATED: '爆能器成功引爆',
  SPIKE_DEFUSED: '爆能器拆除成功',
  TIME_EXPIRED: '防守时间耗尽',
};

const MEDAL_LABELS: Record<RoundMedalBadge, { text: string; cls: string }> = {
  FLAWLESS: { text: 'FLAWLESS 无瑕胜局', cls: 'bg-sky-500/25 text-sky-300 border-sky-400/50' },
  CLUTCH: { text: 'CLUTCH 残局大师', cls: 'bg-rose-500/25 text-rose-200 border-rose-400/60' },
  THRIFTY: { text: 'THRIFTY 经济翻盘', cls: 'bg-amber-500/25 text-amber-200 border-amber-400/50' },
  ACE: { text: 'ACE 五杀清场', cls: 'bg-yellow-400/30 text-yellow-200 border-yellow-300/70' },
  TEAM_ACE: { text: 'TEAM ACE 团队协同', cls: 'bg-emerald-500/25 text-emerald-200 border-emerald-400/50' },
};

export function RoundBannerOverlay({
  banner,
  highlightTags,
}: RoundBannerOverlayProps) {
  return (
    <AnimatePresence>
      {banner && (
        <motion.div
          key={`round-banner-${banner.roundNumber}`}
          initial={{ opacity: 0, scale: 0.9, y: -12 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.94, y: -12 }}
          transition={{ duration: 0.25 }}
          className="pointer-events-none absolute inset-x-0 top-1/2 z-30 flex -translate-y-1/2 justify-center px-4"
        >
          <div
            className={`flex flex-col items-center rounded-2xl border px-8 py-4 shadow-2xl backdrop-blur-md ${
              banner.winnerSide === 'A'
                ? 'border-[#FF4655]/70 bg-[#1B1016]/90'
                : 'border-[#00E5CC]/70 bg-[#0D1A21]/90'
            }`}
          >
            <div className="flex items-center gap-2 font-mono text-[11px] font-bold tracking-widest text-slate-300 uppercase">
              <ShieldAlert className="h-3.5 w-3.5 text-amber-400" />
              <span>ROUND {banner.roundNumber} SETTLED</span>
            </div>
            <div className="mt-1 text-2xl font-black tracking-wide text-white sm:text-3xl">
              {banner.winnerShortName} WIN
            </div>
            <div className="mt-0.5 text-xs font-semibold text-slate-300">
              {REASON_TEXT[banner.reason]}
              {banner.clutchPlayerHandle ? ` · ${banner.clutchPlayerHandle}` : ''}
            </div>
            {banner.coachTags?.map(tag=><span key={tag} className="mx-1 rounded-full bg-teal-950 px-2 py-1 text-xs text-teal-200">{tag}</span>)}
            {banner.badge && (
              <div
                className={`mt-2.5 inline-flex items-center gap-1.5 rounded-full border px-3 py-0.5 font-mono text-[10px] font-black ${MEDAL_LABELS[banner.badge].cls}`}
              >
                {banner.badge === 'ACE' ? (
                  <Flame className="h-3 w-3" />
                ) : (
                  <Award className="h-3 w-3" />
                )}
                <span>{MEDAL_LABELS[banner.badge].text}</span>
              </div>
            )}
            {highlightTags && highlightTags.length > 0 && (
              <div
                data-testid="round-highlight-replay-badge"
                className="mt-2 flex flex-wrap items-center justify-center gap-1.5"
              >
                {highlightTags.map((tag, idx) => (
                  <span
                    key={`hl-tag-${idx}-${tag.heroHandle}`}
                    className="inline-flex items-center gap-1.5 rounded-full border border-amber-300/75 bg-amber-400/20 px-3 py-0.5 font-mono text-[10px] font-black text-amber-200 shadow-[0_0_12px_rgba(250,204,21,0.3)]"
                  >
                    <Film className="h-3 w-3 text-amber-300" />
                    <span>
                      精彩回放 · {tag.heroHandle} ({tag.label})
                    </span>
                  </span>
                ))}
              </div>
            )}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export function SideSwapBannerOverlay({
  banner,
}: {
  banner: SideSwapBannerState | null | undefined;
}) {
  return (
    <AnimatePresence>
      {banner && (
        <motion.div
          key={`sideswap-${banner.kind}-${banner.roundNumber}`}
          initial={{ opacity: 0, scale: 0.92, y: -10 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: -8 }}
          transition={{ duration: 0.25 }}
          data-testid="halftime-side-swap-banner"
          className="pointer-events-none absolute inset-x-0 top-14 z-30 flex justify-center px-4"
        >
          <div className="flex flex-col items-center rounded-2xl border border-amber-400/75 bg-gradient-to-r from-[#1E1217]/95 via-[#111826]/95 to-[#0D1E24]/95 px-7 py-3.5 text-center shadow-[0_0_32px_rgba(251,191,36,0.3)] backdrop-blur-md">
            <div className="flex items-center gap-2 font-mono text-xs font-black tracking-widest text-amber-300 uppercase">
              <ArrowLeftRight className="h-4 w-4 text-[#00E5CC]" />
              <span>
                {banner.kind === 'HALFTIME'
                  ? 'HALFTIME · 攻防互换 / SIDE SWAP'
                  : 'OVERTIME · 加时赛每回合换边'}
              </span>
            </div>
            <div className="mt-1 flex flex-wrap items-center justify-center gap-2 text-xs font-bold text-white">
              <span className="rounded bg-[#FF4655]/25 px-2 py-0.5 text-[#FF7A85]">
                ATK {banner.newAttackingShortName}
              </span>
              <span className="text-slate-400">VS</span>
              <span className="rounded bg-[#00E5CC]/20 px-2 py-0.5 text-[#00E5CC]">
                DEF {banner.newDefendingShortName}
              </span>
            </div>
            <div className="mt-1 font-mono text-[10px] text-slate-300">
              {banner.kind === 'HALFTIME'
                ? `上半场比分 ${banner.half1ScoreA} : ${banner.half1ScoreB} · 经济重置 $800 手枪局 · 大招清零`
                : `12-12 加时开启 · 全员固定 $5000 · 净胜 2 分决胜`}
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export function BarrierDropBannerOverlay({
  banner,
}: {
  banner: { roundNumber: number; remainingSec: number } | null | undefined;
}) {
  return (
    <AnimatePresence>
      {banner && banner.remainingSec > 0 && (
        <motion.div
          key={`barrier-drop-${banner.roundNumber}`}
          initial={{ opacity: 0, scale: 0.9, y: -8 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: -8 }}
          transition={{ duration: 0.2 }}
          data-testid="barrier-drop-banner"
          className="pointer-events-none absolute inset-x-0 top-12 z-30 flex justify-center px-4"
        >
          <div className="flex items-center gap-2.5 rounded-full border border-cyan-400/70 bg-[#0B1721]/92 px-5 py-1.5 shadow-[0_0_24px_rgba(34,211,238,0.35)] backdrop-blur-md">
            <span className="h-2 w-2 animate-ping rounded-full bg-cyan-300" />
            <span className="font-mono text-xs font-black tracking-widest text-cyan-200 uppercase">
              ROUND START · 屏障已降下
            </span>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
