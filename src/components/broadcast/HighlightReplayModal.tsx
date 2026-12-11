import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Crosshair,
  Eye,
  Film,
  Flame,
  Pause,
  Play,
  RotateCcw,
  SkipBack,
  SkipForward,
  Sparkles,
  Video,
  X,
} from 'lucide-react';
import { AGENTS_BY_ID, MAPS_BY_ID } from '../../data';
import {
  formatHighlightBadgeLabel,
  interpolateReplayFrame,
  type HighlightClip,
  type HighlightKillMoment,
} from '../../engine';
import type {
  RoundHistoryEntry,
  SimSpeed,
  TacticalMarker,
} from '../../types';
import { getKillFeedDisplayLabelZh } from '../../utils/killFeedLabels';
import { LazyTacticalMap } from '../canvas/LazyTacticalMap';
import type { DamagePopupEvent, WeaponTracerEvent } from '../canvas/TacticalMap';

interface HighlightReplayModalProps {
  clip: HighlightClip;
  onClose: () => void;
}

interface ActiveKillFlash {
  index: number;
  total: number;
  moment: HighlightKillMoment;
}

const REPLAY_SPEEDS: SimSpeed[] = [0.5, 1, 2];
const KILL_HIT_STOP_SEC = 0.85;
const KILL_EMPHASIS_WINDOW_SEC = 1.8;

const REASON_LABELS: Record<RoundHistoryEntry['reason'], string> = {
  ELIMINATION: '歼灭敌方全员',
  SPIKE_DETONATED: '爆能器引爆',
  SPIKE_DEFUSED: '爆能器拆除',
  TIME_EXPIRED: '防守时间耗尽',
};

function formatTimeSec(sec: number): string {
  const safe = Math.max(0, sec);
  const mins = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  const tenths = Math.floor((safe % 1) * 10);
  return `${mins}:${secs.toString().padStart(2, '0')}.${tenths}`;
}

export function HighlightReplayModal({
  clip,
  onClose,
}: HighlightReplayModalProps) {
  const [playing, setPlaying] = useState(true);
  const [ended, setEnded] = useState(false);
  const [speed, setSpeed] = useState<SimSpeed>(1);
  const [followHero, setFollowHero] = useState(true);
  const [currentTimeSec, setCurrentTimeSec] = useState(0);
  const [isHitStop, setIsHitStop] = useState(false);
  const [activeKillFlash, setActiveKillFlash] =
    useState<ActiveKillFlash | null>(null);

  const timeRef = useRef(0);
  const playingRef = useRef(true);
  const speedRef = useRef<SimSpeed>(1);
  const hitStopRemainingRef = useRef(0);
  const lastTriggeredKillIdxRef = useRef(-1);

  playingRef.current = playing;
  speedRef.current = speed;

  const mapMeta = MAPS_BY_ID[clip.mapId];
  const heroAgent = AGENTS_BY_ID[clip.heroAgentId];
  const heroTeam = clip.heroSide === 'A' ? clip.teamA : clip.teamB;
  const badgeLabel = formatHighlightBadgeLabel(clip.type, clip.clutchVsCount);

  const syncTriggeredKillPointer = useCallback(
    (targetTimeSec: number) => {
      let lastIdx = -1;
      for (let i = 0; i < clip.heroKills.length; i++) {
        const km = clip.heroKills[i]!;
        if (km.replayTimeSec <= targetTimeSec) {
          lastIdx = i;
        }
      }
      lastTriggeredKillIdxRef.current = lastIdx;
    },
    [clip.heroKills],
  );

  const seekTo = useCallback(
    (targetTimeSec: number, autoPlay?: boolean) => {
      const clamped = Math.max(0, Math.min(clip.durationSec, targetTimeSec));
      timeRef.current = clamped;
      hitStopRemainingRef.current = 0;
      setIsHitStop(false);
      setActiveKillFlash(null);
      setCurrentTimeSec(clamped);
      setEnded(clamped >= clip.durationSec);
      syncTriggeredKillPointer(clamped);
      if (typeof autoPlay === 'boolean') {
        setPlaying(autoPlay);
      }
    },
    [clip.durationSec, syncTriggeredKillPointer],
  );

  const handleRestart = useCallback(() => {
    timeRef.current = 0;
    hitStopRemainingRef.current = 0;
    lastTriggeredKillIdxRef.current = -1;
    setIsHitStop(false);
    setActiveKillFlash(null);
    setCurrentTimeSec(0);
    setEnded(false);
    setPlaying(true);
  }, []);

  const handleTogglePlay = useCallback(() => {
    if (ended) {
      handleRestart();
      return;
    }
    if (hitStopRemainingRef.current > 0) {
      hitStopRemainingRef.current = 0;
      setIsHitStop(false);
      return;
    }
    setPlaying((prev) => !prev);
  }, [ended, handleRestart]);

  const jumpToHeroKill = useCallback(
    (killIdx: number) => {
      const km = clip.heroKills[killIdx];
      if (!km) return;
      const leadInSec = Math.max(0, km.replayTimeSec - 1.2);
      timeRef.current = leadInSec;
      hitStopRemainingRef.current = 0;
      lastTriggeredKillIdxRef.current = killIdx - 1;
      setIsHitStop(false);
      setActiveKillFlash(null);
      setCurrentTimeSec(leadInSec);
      setEnded(false);
      setPlaying(true);
    },
    [clip.heroKills],
  );

  const handlePrevKill = useCallback(() => {
    if (clip.heroKills.length === 0) return;
    const t = timeRef.current;
    let targetIdx = 0;
    for (let i = clip.heroKills.length - 1; i >= 0; i--) {
      if (clip.heroKills[i]!.replayTimeSec < t - 1.5) {
        targetIdx = i;
        break;
      }
    }
    jumpToHeroKill(targetIdx);
  }, [clip.heroKills, jumpToHeroKill]);

  const handleNextKill = useCallback(() => {
    if (clip.heroKills.length === 0) return;
    const t = timeRef.current;
    const nextIdx = clip.heroKills.findIndex(
      (km) => km.replayTimeSec > t + 0.15,
    );
    if (nextIdx >= 0) {
      jumpToHeroKill(nextIdx);
    }
  }, [clip.heroKills, jumpToHeroKill]);

  // Reset playback state if clip changes
  useEffect(() => {
    handleRestart();
  }, [clip.id, handleRestart]);

  // 60fps replay clock with dramatic hit-stop pause on every hero kill
  useEffect(() => {
    let rafId = 0;
    let lastPerf = performance.now();

    const tick = (nowPerf: number) => {
      const realDt = Math.min(0.05, Math.max(0, (nowPerf - lastPerf) / 1000));
      lastPerf = nowPerf;

      if (playingRef.current) {
        if (hitStopRemainingRef.current > 0) {
          hitStopRemainingRef.current = Math.max(
            0,
            hitStopRemainingRef.current - realDt,
          );
          if (hitStopRemainingRef.current <= 0) {
            setIsHitStop(false);
          }
        } else {
          const prevTime = timeRef.current;
          let nextTime = Math.min(
            clip.durationSec,
            prevTime + realDt * speedRef.current,
          );

          // Check if playback crossed a hero kill moment
          const nextKillIdx = lastTriggeredKillIdxRef.current + 1;
          const nextKill = clip.heroKills[nextKillIdx];
          if (
            nextKill &&
            nextKill.replayTimeSec >= prevTime &&
            nextKill.replayTimeSec <= nextTime
          ) {
            nextTime = nextKill.replayTimeSec;
            lastTriggeredKillIdxRef.current = nextKillIdx;
            hitStopRemainingRef.current = KILL_HIT_STOP_SEC;
            setIsHitStop(true);
            setActiveKillFlash({
              index: nextKillIdx + 1,
              total: clip.heroKills.length,
              moment: nextKill,
            });
          }

          timeRef.current = nextTime;
          setCurrentTimeSec(nextTime);

          if (nextTime >= clip.durationSec) {
            playingRef.current = false;
            setPlaying(false);
            setEnded(true);
          }
        }
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
    };
  }, [clip.durationSec, clip.heroKills]);

  // Clear kill flash banner once playback moves past the emphasis window
  useEffect(() => {
    if (!activeKillFlash) return;
    if (
      currentTimeSec >
        activeKillFlash.moment.replayTimeSec + KILL_EMPHASIS_WINDOW_SEC ||
      currentTimeSec < activeKillFlash.moment.replayTimeSec - 0.05
    ) {
      setActiveKillFlash(null);
    }
  }, [activeKillFlash, currentTimeSec]);

  // Keyboard shortcuts: Esc to exit, Space to play/pause, Left/Right to jump kills
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === ' ') {
        e.preventDefault();
        handleTogglePlay();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        handlePrevKill();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        handleNextKill();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleNextKill, handlePrevKill, handleTogglePlay, onClose]);

  const currentFrame = useMemo(
    () => interpolateReplayFrame(clip.frames, currentTimeSec),
    [clip.frames, currentTimeSec],
  );

  // Build emphasized hero kill overlays (markers, golden tracers, floating popups)
  const { emphasizedMarkers, emphasizedTracers, emphasizedPopups } =
    useMemo(() => {
      const markers: TacticalMarker[] = [];
      const tracers: WeaponTracerEvent[] = [];
      const popups: DamagePopupEvent[] = [];

      for (let i = 0; i < clip.heroKills.length; i++) {
        const km = clip.heroKills[i]!;
        const age = currentTimeSec - km.replayTimeSec;
        if (age >= 0 && age <= KILL_EMPHASIS_WINDOW_SEC) {
          if (km.victimPosition) {
            markers.push({
              id: `hl-mk-${km.event.id}`,
              teamSide: clip.heroSide,
              targetPlayerId: clip.heroPlayerId,
              position: km.victimPosition,
              label: `KILL #${i + 1}`,
              createdAtMs: 0,
            });
            popups.push({
              id: `hl-pop-${km.event.id}`,
              position: km.victimPosition,
              amount: 150,
              headshot: true,
              label: `★ KILL #${i + 1} · ${km.event.victimHandle}`,
              createdAtMs: 0,
              durationMs: 1400,
            });
          }
          if (km.killerPosition && km.victimPosition && age <= 0.9) {
            tracers.push({
              id: `hl-tr-${km.event.id}`,
              from: km.killerPosition,
              to: km.victimPosition,
              color: '#FACC15',
              headshot: true,
              createdAtMs: 0,
              durationMs: 650,
            });
          }
        }
      }

      return {
        emphasizedMarkers: markers,
        emphasizedTracers: tracers,
        emphasizedPopups: popups,
      };
    }, [clip.heroKills, clip.heroPlayerId, clip.heroSide, currentTimeSec]);

  const visibleKillFeed = useMemo(
    () =>
      clip.allKills
        .filter((km) => km.replayTimeSec <= currentTimeSec)
        .map((km) => km.event)
        .reverse(),
    [clip.allKills, currentTimeSec],
  );

  const heroKillsSoFar = useMemo(
    () =>
      clip.heroKills.filter((km) => km.replayTimeSec <= currentTimeSec).length,
    [clip.heroKills, currentTimeSec],
  );

  if (!currentFrame) {
    return null;
  }

  return (
    <div
      data-testid="highlight-replay-modal"
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/85 p-3 backdrop-blur-md sm:p-5"
    >
      <div className="flex max-h-[94vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-amber-400/35 bg-[#0B111B] shadow-2xl">
        {/* Top Replay Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 bg-gradient-to-r from-[#1D1318] via-[#111824] to-[#0D1A21] px-4 py-3">
          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/60 bg-amber-400/20 px-3 py-1 font-mono text-[11px] font-black text-amber-200">
              <Film className="h-3.5 w-3.5" />
              <span>精彩回放 · {badgeLabel}</span>
            </span>
            <div>
              <div className="flex flex-wrap items-center gap-2 text-sm font-black text-white">
                <span className="text-amber-300">{clip.heroHandle}</span>
                <span className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[10px] text-slate-200">
                  {heroTeam.shortName}
                </span>
                {heroAgent && (
                  <span className="text-xs font-semibold text-slate-300">
                    {heroAgent.nameZh}
                  </span>
                )}
              </div>
              <div className="mt-0.5 font-mono text-[11px] text-slate-400">
                MAP {clip.mapIndex + 1} · {mapMeta.nameZh} ·{' '}
                {clip.half === 'OT' ? `OT 第 ${clip.roundNumber} 回合` : `第 ${clip.roundNumber} 回合`}{' '}
                · {clip.result.winnerShortName} 胜（{REASON_LABELS[clip.result.reason]}）
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            data-testid="close-highlight-replay-btn"
            className="flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-bold text-slate-200 transition hover:bg-white/15"
          >
            <X className="h-4 w-4" />
            <span>退出回放</span>
          </button>
        </div>

        {/* Main Body: Reused TacticalMap Canvas + Hero Kill Timeline Sidebar */}
        <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 overflow-y-auto p-3 lg:grid-cols-12">
          {/* Left/Center: Reused PixiJS TacticalMap */}
          <div className="relative lg:col-span-8">
            <LazyTacticalMap
              map={clip.map}
              players={currentFrame.players}
              activeUtilities={currentFrame.activeUtilities}
              droppedWeapons={currentFrame.droppedWeapons}
              tacticalMarkers={emphasizedMarkers}
              tracers={emphasizedTracers}
              damagePopups={emphasizedPopups}
              povPlayerId={clip.heroPlayerId}
              attackingSide={clip.attackingSide}
              teamAColor="#FF4655"
              teamBColor="#00E5CC"
              spikePlanted={currentFrame.spikePlanted}
              spikePosition={currentFrame.spikePosition}
              defuseProgress={currentFrame.defuseProgress}
              isFakeDefuse={currentFrame.isFakeDefuse}
              isBuyPhase={false}
              showCallouts={true}
              showTelestrator={false}
              cameraDirectorEnabled={followHero}
              cameraManualPovLocked={followHero}
              roundPhase={currentFrame.phase}
              roundNumber={clip.roundNumber}
              roundElapsedSec={currentFrame.roundElapsedSec}
              killFeed={visibleKillFeed}
              simSpeed={speed}
              paused={!playing || isHitStop}
              pingModeEnabled={false}
            />

            {/* Top-Left Hero Focus Pill */}
            <div className="pointer-events-none absolute top-3 left-3 z-20 flex items-center gap-2 rounded-full border border-amber-400/60 bg-[#0D131D]/90 px-3 py-1 text-[11px] font-black text-amber-200 shadow-lg backdrop-blur-sm">
              <Crosshair className="h-3.5 w-3.5 text-amber-300" />
              <span>主角视角：{clip.heroHandle}</span>
              <span className="h-3 w-px bg-white/20" />
              <span className="font-mono text-white">
                击杀 {heroKillsSoFar}/{clip.heroKills.length}
              </span>
            </div>

            {/* Hero Kill Moment Flash Banner (with hit-stop indicator) */}
            {activeKillFlash && (
              <div
                data-testid="replay-kill-flash-banner"
                className="pointer-events-none absolute top-14 left-1/2 z-30 -translate-x-1/2"
              >
                <div className="flex items-center gap-2.5 rounded-xl border border-amber-300/80 bg-[#1B120C]/95 px-4 py-2 shadow-[0_0_28px_rgba(250,204,21,0.45)] backdrop-blur-md">
                  <Flame className="h-4 w-4 animate-pulse text-amber-300" />
                  <span className="rounded bg-amber-400 px-1.5 py-0.5 font-mono text-[10px] font-black text-[#080C12]">
                    KILL #{activeKillFlash.index}/{activeKillFlash.total}
                  </span>
                  <span className="text-xs font-black text-amber-200">
                    {clip.heroHandle}
                  </span>
                  <span className="font-mono text-[11px] text-slate-300">
                    [
                    {getKillFeedDisplayLabelZh(
                      activeKillFlash.moment.event.weaponId,
                      activeKillFlash.moment.event.killerAgentId,
                      activeKillFlash.moment.event.abilityId,
                      activeKillFlash.moment.event.abilityNameZh,
                    )}
                    ]
                  </span>
                  <span className="text-xs font-black text-rose-300">
                    {activeKillFlash.moment.event.victimHandle}
                  </span>
                  {activeKillFlash.moment.event.headshot && (
                    <span className="rounded bg-rose-500/25 px-1.5 py-0.5 font-mono text-[10px] font-bold text-rose-200">
                      爆头
                    </span>
                  )}
                </div>
              </div>
            )}

            {/* Replay Completed Overlay Bar */}
            {ended && (
              <div className="absolute inset-x-4 bottom-4 z-30 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-400/50 bg-[#0D131D]/95 px-4 py-3 shadow-2xl backdrop-blur-md">
                <div className="flex items-center gap-2 text-xs font-bold text-white">
                  <Sparkles className="h-4 w-4 text-amber-300" />
                  <span>
                    本回合精彩回放已播完 · {clip.result.winnerShortName} 获胜
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleRestart}
                    className="flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/10 px-3 py-1.5 text-xs font-bold text-white hover:bg-white/20"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>重新播放</span>
                  </button>
                  <button
                    type="button"
                    onClick={onClose}
                    className="rounded-lg bg-[#00E5CC] px-3.5 py-1.5 text-xs font-black text-[#080C12] hover:brightness-110"
                  >
                    返回赛后结算
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Right Sidebar: Focused Hero Kill List + Dimmed Round Context */}
          <div className="flex flex-col gap-3 lg:col-span-4">
            <div className="rounded-xl border border-amber-400/30 bg-black/35 p-3">
              <div className="flex items-center justify-between">
                <span className="font-mono text-[11px] font-black tracking-wider text-amber-300 uppercase">
                  主角击杀时刻 · {clip.heroHandle}
                </span>
                <span className="font-mono text-[10px] text-slate-400">
                  点击跳转击杀前
                </span>
              </div>

              {clip.heroKills.length === 0 ? (
                <p className="mt-2 text-xs text-slate-400">
                  本回合通过爆能器或时间策略赢下残局，无直接击杀记录。
                </p>
              ) : (
                <div className="mt-2.5 space-y-1.5">
                  {clip.heroKills.map((km, idx) => {
                    const reached = currentTimeSec >= km.replayTimeSec;
                    const isActive =
                      activeKillFlash?.moment.event.id === km.event.id;
                    const weaponName = getKillFeedDisplayLabelZh(
                      km.event.weaponId,
                      km.event.killerAgentId,
                      km.event.abilityId,
                      km.event.abilityNameZh,
                    );
                    return (
                      <button
                        key={km.event.id}
                        type="button"
                        onClick={() => jumpToHeroKill(idx)}
                        className={`flex w-full items-center justify-between rounded-lg border px-3 py-2 text-left transition ${
                          isActive
                            ? 'border-amber-300 bg-amber-400/20 shadow-[0_0_16px_rgba(250,204,21,0.25)]'
                            : reached
                              ? 'border-amber-400/35 bg-amber-400/10 hover:bg-amber-400/15'
                              : 'border-white/10 bg-white/5 hover:bg-white/10'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 text-xs font-black text-white">
                            <span className="rounded bg-amber-400/25 px-1.5 py-0.5 font-mono text-[10px] text-amber-200">
                              #{idx + 1}
                            </span>
                            <span className="truncate">
                              击杀 {km.event.victimHandle}
                            </span>
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 font-mono text-[10px] text-slate-300">
                            <span>{weaponName}</span>
                            {km.event.headshot && (
                              <span className="text-rose-300">· 爆头</span>
                            )}
                            {km.event.throughSmoke && (
                              <span className="text-cyan-300">· 穿烟</span>
                            )}
                          </div>
                        </div>
                        <span className="shrink-0 font-mono text-[11px] font-bold text-amber-300">
                          {formatTimeSec(km.replayTimeSec)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Full Round Kill Context (Non-Hero Kills Dimmed) */}
            <div className="flex-1 rounded-xl border border-white/10 bg-black/30 p-3">
              <div className="font-mono text-[10px] font-bold tracking-wider text-slate-400 uppercase">
                本回合完整击杀进程（其他选手已弱化）
              </div>
              <div className="mt-2 max-h-52 space-y-1 overflow-y-auto pr-1">
                {clip.allKills.map((km) => {
                  const isHeroKill = km.event.killerId === clip.heroPlayerId;
                  const reached = currentTimeSec >= km.replayTimeSec;
                  return (
                    <div
                      key={`ctx-${km.event.id}`}
                      className={`flex items-center justify-between rounded px-2 py-1 text-[11px] transition ${
                        isHeroKill
                          ? 'border border-amber-400/35 bg-amber-400/12 font-bold text-amber-100'
                          : 'text-slate-400 opacity-50'
                      } ${reached ? '' : 'opacity-30'}`}
                    >
                      <span className="truncate">
                        {km.event.killerHandle} → {km.event.victimHandle}
                      </span>
                      <span className="ml-2 shrink-0 font-mono text-[10px]">
                        {formatTimeSec(km.replayTimeSec)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>

        {/* Bottom Replay Controls Bar */}
        <div className="border-t border-white/10 bg-[#0E1520] px-4 py-3">
          {/* Timeline Scrubber with Hero Kill Markers */}
          <div className="relative mb-3 flex items-center gap-3">
            <span className="w-12 shrink-0 font-mono text-[11px] font-bold text-amber-300 tabular-nums">
              {formatTimeSec(currentTimeSec)}
            </span>
            <div className="relative flex-1">
              <input
                type="range"
                min={0}
                max={clip.durationSec}
                step={0.05}
                value={currentTimeSec}
                onChange={(e) => seekTo(Number(e.target.value))}
                aria-label="回放时间轴"
                className="w-full cursor-pointer accent-amber-400"
              />
              {/* Hero kill diamond markers along scrubber */}
              <div className="pointer-events-none absolute inset-x-1 top-1/2 -translate-y-1/2">
                {clip.heroKills.map((km, idx) => {
                  const pct =
                    clip.durationSec > 0
                      ? (km.replayTimeSec / clip.durationSec) * 100
                      : 0;
                  return (
                    <span
                      key={`pip-${km.event.id}`}
                      title={`击杀 #${idx + 1}: ${km.event.victimHandle}`}
                      style={{ left: `${Math.max(0, Math.min(100, pct))}%` }}
                      className="absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rotate-45 border border-[#080C12] bg-amber-300 shadow-[0_0_8px_rgba(250,204,21,0.9)]"
                    />
                  );
                })}
              </div>
            </div>
            <span className="w-12 shrink-0 text-right font-mono text-[11px] text-slate-400 tabular-nums">
              {formatTimeSec(clip.durationSec)}
            </span>
          </div>

          {/* Transport + Speed + Camera Controls */}
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleTogglePlay}
                data-testid="replay-play-pause-btn"
                className="flex items-center gap-1.5 rounded-lg bg-amber-400 px-3.5 py-1.5 text-xs font-black text-[#080C12] transition hover:brightness-110"
              >
                {playing ? (
                  <>
                    <Pause className="h-3.5 w-3.5 fill-current" />
                    <span>暂停</span>
                  </>
                ) : (
                  <>
                    <Play className="h-3.5 w-3.5 fill-current" />
                    <span>{ended ? '重播' : '播放'}</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={handleRestart}
                className="flex items-center gap-1 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-xs font-bold text-slate-200 hover:bg-white/10"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>重头看</span>
              </button>

              {clip.heroKills.length > 0 && (
                <>
                  <button
                    type="button"
                    onClick={handlePrevKill}
                    className="flex items-center gap-1 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-xs font-bold text-slate-200 hover:bg-white/10"
                  >
                    <SkipBack className="h-3.5 w-3.5" />
                    <span>上一击杀</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleNextKill}
                    className="flex items-center gap-1 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-xs font-bold text-slate-200 hover:bg-white/10"
                  >
                    <SkipForward className="h-3.5 w-3.5" />
                    <span>下一击杀</span>
                  </button>
                </>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {/* Speed Selector */}
              <div className="flex items-center gap-1 rounded-lg border border-white/10 bg-black/35 p-1">
                {REPLAY_SPEEDS.map((spd) => (
                  <button
                    key={`rspd-${spd}`}
                    type="button"
                    onClick={() => setSpeed(spd)}
                    className={`rounded px-2 py-1 font-mono text-[11px] font-black transition ${
                      speed === spd
                        ? 'bg-[#00E5CC] text-[#080C12]'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {spd}x
                  </button>
                ))}
              </div>

              {/* Camera Focus Toggle */}
              <button
                type="button"
                onClick={() => setFollowHero((v) => !v)}
                className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-bold transition ${
                  followHero
                    ? 'border-amber-400/50 bg-amber-400/15 text-amber-200'
                    : 'border-white/15 bg-white/5 text-slate-300 hover:bg-white/10'
                }`}
              >
                {followHero ? (
                  <>
                    <Video className="h-3.5 w-3.5" />
                    <span>镜头跟随主角</span>
                  </>
                ) : (
                  <>
                    <Eye className="h-3.5 w-3.5" />
                    <span>全景视角</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}