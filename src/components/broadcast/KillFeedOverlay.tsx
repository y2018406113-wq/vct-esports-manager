import { AnimatePresence, motion } from 'framer-motion';
import { Cloud, Crosshair, EyeOff, Flame, Repeat } from 'lucide-react';
import type { KillFeedEvent, TeamSide, UltimateCastEvent } from '../../types';
import { recordedKillSource } from '../../utils/killFeedLabels';
import { KillFeedWeaponOrAbilityIcon } from './KillFeedIcons';

interface KillFeedOverlayProps {
  killFeed: KillFeedEvent[];
  attackingSide: TeamSide;
  replay?: boolean;
  compact?: boolean;
}

interface RoundKillFeedOverlayProps extends KillFeedOverlayProps {
  mapIndex: number;
  roundNumber: number;
}

export function LiveKillFeedDock({
  id,
  visible,ultimateCasts,
  ...props
}: Omit<RoundKillFeedOverlayProps, 'compact' | 'replay'> & { id: string; visible: boolean; ultimateCasts?: readonly UltimateCastEvent[] }) {
  return (
    <section id={id} aria-label="击杀播报" data-testid="live-killfeed-dock"
      className="mdm-kill-dock" hidden={!visible}>
      {visible && (
        <>
          <span className="mdm-kill-label">击杀播报</span>
          <div className="min-w-0">
            {ultimateCasts?.slice(-1).map(e=><span key={e.id} data-testid="live-ultimate-feed"
              className="vct-ult-chip" style={{opacity:Math.min(1,e.remainingSec/.42)}}>{e.handle} · 释放【{e.name}】</span>)}
            <RoundKillFeedOverlay {...props} compact />
          </div>
        </>
      )}
    </section>
  );
}

/** Keep the live overlay in sync with the snapshot even if playback skips rounds. */
export function RoundKillFeedOverlay({
  killFeed,
  attackingSide,
  mapIndex,
  roundNumber,
  compact,
}: RoundKillFeedOverlayProps) {
  return (
    <KillFeedOverlay
      // Unmount the previous AnimatePresence so old items cannot linger on exit.
      key={`${mapIndex}:${roundNumber}`}
      killFeed={killFeed.filter((event) => event.roundNumber === roundNumber)}
      attackingSide={attackingSide}
      compact={compact}
    />
  );
}

export function KillFeedOverlay({
  killFeed,
  attackingSide,
  replay = false,
  compact = false,
}: KillFeedOverlayProps) {
  const rows = killFeed.slice(0, compact ? 3 : 6).map(ev => {
    const killerAtk = ev.killerSide === attackingSide;
    const victimAtk = ev.victimSide === attackingSide;
    const attackerColor = 'text-[#FF8D95]';
    const defenderColor = 'text-[#7EF6DE]';
    return (
      <motion.div
        key={ev.id}
        data-testid={`kill-feed-item-${ev.id}`}
        initial={replay || compact ? false : { opacity: 0, x: 16 }}
        animate={{ opacity: 1, x: 0 }}
        exit={replay ? undefined : { opacity: 0, x: 12 }}
        transition={{ duration: replay ? 0 : 0.16 }}
        className={`mdm-kill-row flex max-w-full items-center gap-1.5 border border-white/15 border-s-[3px] px-2 py-1 text-[11px] shadow-lg sm:gap-2 sm:text-xs ${
          killerAtk
            ? 'border-s-[#FF6875] bg-linear-to-r from-[#351A25] to-[#101620]'
            : 'border-s-[#55ECD3] bg-linear-to-r from-[#10342F] to-[#101823]'
        }`}
      >
        {ev.isFirstBlood === true && (
          <span aria-label="首杀" title="首杀" className="inline-flex shrink-0 items-center gap-0.5 border border-amber-300/50 bg-amber-300/15 px-1 font-mono text-[9px] font-black tracking-wide text-amber-200">
            <Flame className="size-2.5" aria-hidden="true" />首杀
          </span>
        )}
        {ev.isRefrag === true && (
          <span className="inline-flex shrink-0 items-center text-sky-300"><Repeat className="size-3" aria-label="补枪" />补枪</span>
        )}

        <span className={`min-w-0 truncate font-black ${killerAtk ? attackerColor : defenderColor}`} title={ev.killerHandle}>
          {ev.killerHandle}
        </span>
        <div className="flex shrink-0 items-center gap-1 border-x border-white/10 px-1.5 text-slate-100">
          <KillFeedWeaponOrAbilityIcon
            weaponId={recordedKillSource(ev)}
            abilityId={ev.abilityId}
            abilityNameZh={ev.abilityNameZh}
            className="text-white"
          />
          {ev.headshot === true && <Crosshair className="size-3 text-amber-300" aria-label="爆头" />}
          {ev.throughSmoke === true && <Cloud className="size-3 text-slate-200" aria-label="穿烟" />}
          {ev.whileFlashed === true && <EyeOff className="size-3 text-yellow-200" aria-label="致盲击杀" />}
        </div>
        <span className={`min-w-0 truncate font-bold ${victimAtk ? attackerColor : defenderColor}`} title={ev.victimHandle}>
          {ev.victimHandle}
        </span>
      </motion.div>
    );
  });
  return (
    <div
      aria-label="淘汰记录"
      className="mdm-kill-list pointer-events-none flex flex-col items-end gap-1"
      data-testid="kill-feed-overlay"
    >
      {/* Live rows are replaced immediately so the dock never stacks a fourth row. */}
      {replay || compact ? rows : <AnimatePresence initial={false}>{rows}</AnimatePresence>}
    </div>
  );
}
