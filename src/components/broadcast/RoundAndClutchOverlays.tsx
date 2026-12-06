import { AnimatePresence, motion } from 'framer-motion';
import { Award, Flame, HeartPulse, ShieldAlert } from 'lucide-react';
import type { ClutchState, RoundHistoryEntry, RoundMedalBadge, TeamSide } from '../../types';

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
            className="pointer-events-none fixed inset-0 z-30"
            style={{
              boxShadow: 'inset 0 0 120px rgba(255, 70, 85, 0.45)',
            }}
          />

          {/* Top-Center Clutch Banner */}
          <motion.div
            key={`clutch-banner-${clutchState.playerId}-${clutchState.vsLabel}`}
            initial={{ opacity: 0, y: -20, scale: 0.94 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -12 }}
            className="pointer-events-none fixed top-20 left-1/2 z-40 -translate-x-1/2"
          >
            <div className="flex items-center gap-2.5 rounded-full border border-[#FF4655]/70 bg-[#180C12]/92 px-5 py-1.5 shadow-[0_0_24px_rgba(255,70,85,0.45)] backdrop-blur-md">
              <HeartPulse className="h-4 w-4 animate-pulse text-[#FF4655]" />
              <span className="font-mono text-xs font-black tracking-widest text-[#FF7A85] uppercase">
                CLUTCH {clutchState.vsLabel}
              </span>
              <span className="h-3 w-px bg-white/20" />
              <span className="text-xs font-black text-white">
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
    roundNumber: number;
    winnerSide: TeamSide;
    winnerShortName: string;
    reason: RoundHistoryEntry['reason'];
    badge?: RoundMedalBadge;
    clutchPlayerHandle?: string;
  } | null;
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

export function RoundBannerOverlay({ banner }: RoundBannerOverlayProps) {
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
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
