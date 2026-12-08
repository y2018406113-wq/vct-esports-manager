import { AnimatePresence, motion } from 'framer-motion';
import { Cloud, Crosshair, EyeOff, Flame, Repeat } from 'lucide-react';
import type { KillFeedEvent, TeamSide } from '../../types';
import { KillFeedWeaponOrAbilityIcon } from './KillFeedIcons';

interface KillFeedOverlayProps {
  killFeed: KillFeedEvent[];
  attackingSide: TeamSide;
}

interface RoundKillFeedOverlayProps extends KillFeedOverlayProps {
  mapIndex: number;
  roundNumber: number;
}

/** Keep the live overlay in sync with the snapshot even if playback skips rounds. */
export function RoundKillFeedOverlay({
  killFeed,
  attackingSide,
  mapIndex,
  roundNumber,
}: RoundKillFeedOverlayProps) {
  return (
    <KillFeedOverlay
      // Unmount the previous AnimatePresence so old items cannot linger on exit.
      key={`${mapIndex}:${roundNumber}`}
      killFeed={killFeed.filter((event) => event.roundNumber === roundNumber)}
      attackingSide={attackingSide}
    />
  );
}

export function KillFeedOverlay({
  killFeed,
  attackingSide,
}: KillFeedOverlayProps) {
  const recentKills = killFeed.slice(0, 6);

  return (
    <div
      className="pointer-events-none flex flex-col items-end gap-1.5"
      data-testid="kill-feed-overlay"
    >
      <AnimatePresence initial={false}>
        {recentKills.map((ev) => {
          const killerAtk = ev.killerSide === attackingSide;
          const victimAtk = ev.victimSide === attackingSide;

          return (
            <motion.div
              key={ev.id}
              data-testid={`kill-feed-item-${ev.id}`}
              initial={{ opacity: 0, x: 36, scale: 0.95 }}
              animate={{ opacity: 1, x: 0, scale: 1 }}
              exit={{ opacity: 0, x: 24 }}
              transition={{ duration: 0.2 }}
              className={`flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs shadow-lg backdrop-blur-md ${
                killerAtk
                  ? 'border-[#FF4655]/50 bg-[#1B1117]/90'
                  : 'border-[#00E5CC]/50 bg-[#0D1A20]/90'
              }`}
            >
              {/* Badges */}
              {ev.isFirstBlood && (
                <span className="inline-flex items-center gap-0.5 rounded bg-amber-400/25 px-1 py-0.5 font-mono text-[9px] font-black text-amber-300">
                  <Flame className="h-2.5 w-2.5" />
                  FB
                </span>
              )}
              {ev.isRefrag && (
                <span className="inline-flex items-center gap-0.5 rounded bg-sky-400/25 px-1 py-0.5 font-mono text-[9px] font-black text-sky-300">
                  <Repeat className="h-2.5 w-2.5" />
                  补枪
                </span>
              )}

              {/* Killer */}
              <span
                className={`font-black ${
                  killerAtk ? 'text-[#FF7A85]' : 'text-[#00E5CC]'
                }`}
              >
                {ev.killerHandle}
              </span>

              {/* Weapon / Ability Inline SVG + Modifiers */}
              <div className="flex items-center gap-1 rounded bg-black/45 px-1.5 py-0.5 text-[10px] text-slate-100">
                <KillFeedWeaponOrAbilityIcon
                  weaponId={ev.weaponId}
                  killerAgentId={ev.killerAgentId}
                  abilityId={ev.abilityId}
                  abilityNameZh={ev.abilityNameZh}
                  className="text-white"
                />
                {ev.headshot && (
                  <Crosshair className="h-3 w-3 text-amber-400" aria-label="爆头" />
                )}
                {ev.throughSmoke && (
                  <Cloud className="h-3 w-3 text-slate-300" aria-label="穿烟" />
                )}
                {ev.whileFlashed && (
                  <EyeOff className="h-3 w-3 text-yellow-300" aria-label="致盲击杀" />
                )}
              </div>

              {/* Victim */}
              <span
                className={`font-bold ${
                  victimAtk ? 'text-[#FF7A85]/85' : 'text-[#00E5CC]/85'
                }`}
              >
                {ev.victimHandle}
              </span>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}
