import { MatchdayDialog } from './MatchdayDialog';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Eye,
  Film,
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
  replayDefuseMoments,
  replaySmokeWindows,
  sampleReplayClip,
  type HighlightClip,
} from '../../engine';
import type { RoundHistoryEntry } from '../../types';
import { getKillFeedDisplayLabelZh, recordedKillSource } from '../../utils/killFeedLabels';
import { LazyTacticalMap } from '../canvas/LazyTacticalMap';
import { KillFeedOverlay } from './KillFeedOverlay';

interface HighlightReplayModalProps {
  turn?: boolean;
  clip: HighlightClip;
  onClose: () => void;
}

const REPLAY_SPEEDS = [0.25, 0.5, 1, 2] as const;
type ReplaySpeed = typeof REPLAY_SPEEDS[number];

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
  turn=false,
  onClose,
}: HighlightReplayModalProps) {
  const fullRound = clip.type === 'FULL_ROUND';
  const start = clip.frames[0]?.roundElapsedSec ?? 0;
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState<ReplaySpeed>(turn?0.5:1);
  const [followHero, setFollowHero] = useState(!fullRound);
  const [currentTimeSec, setCurrentTimeSec] = useState(start);
  const [seekRevision, setSeekRevision] = useState(0);
  const timeRef = useRef(start);
  const playingRef = useRef(true);
  const speedRef = useRef<ReplaySpeed>(1);
  speedRef.current = speed;

  const mapMeta = MAPS_BY_ID[clip.mapId];
  const heroAgent = AGENTS_BY_ID[clip.heroAgentId];
  const heroTeam = clip.heroSide === 'A' ? clip.teamA : clip.teamB;
  const badgeLabel = formatHighlightBadgeLabel(clip.type, clip.clutchVsCount, clip.tags);
  const ended = currentTimeSec >= clip.durationSec;
  const setTransport = useCallback((run: boolean) => {
    playingRef.current = run;
    setPlaying(run);
  }, []);

  const seekTo = useCallback((targetTimeSec: number, autoPlay = false) => {
    const clamped = Math.max(start, Math.min(clip.durationSec, targetTimeSec));
    timeRef.current = clamped;
    setCurrentTimeSec(clamped);
    setSeekRevision(value => value + 1);
    setTransport(autoPlay && clamped < clip.durationSec);
  }, [clip.durationSec, setTransport, start]);

  const handleRestart = useCallback(() => seekTo(start, true), [seekTo, start]);
  const handleTogglePlay = useCallback(() => {
    if (timeRef.current >= clip.durationSec) handleRestart();
    else setTransport(!playingRef.current);
  }, [clip.durationSec, handleRestart, setTransport]);

  const jumpToHeroKill = useCallback((i: number) => {
    const kill = clip.heroKills[i];
    if (kill) seekTo(kill.replayTimeSec);
  }, [clip.heroKills, seekTo]);

  const handlePrevKill = useCallback(() => {
    let i = clip.heroKills.length - 1;
    while (i > 0 && clip.heroKills[i]!.replayTimeSec >= timeRef.current - 0.01) i--;
    jumpToHeroKill(i);
  }, [clip.heroKills, jumpToHeroKill]);

  const handleNextKill = useCallback(() => {
    const i = clip.heroKills.findIndex(k => k.replayTimeSec > timeRef.current + 0.01);
    if (i >= 0) jumpToHeroKill(i);
  }, [clip.heroKills, jumpToHeroKill]);

  useEffect(() => {
    handleRestart();
    setFollowHero(!fullRound);
    setSpeed(turn?0.5:1);
  }, [clip.id, fullRound, handleRestart]);

  useEffect(() => {
    if (!playing) return;
    let rafId = 0;
    let previous = performance.now();
    const tick = (now: number) => {
      if (!playingRef.current) return;
      const delta = Math.max(0, Math.min(0.1, (now - previous) / 1000));
      previous = now;
      const time = Math.min(clip.durationSec, timeRef.current + delta * speedRef.current);
      timeRef.current = time;
      setCurrentTimeSec(time);
      if (time >= clip.durationSec) setTransport(false);
      else rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [clip.durationSec, playing, setTransport]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || (e.target instanceof HTMLElement &&
          e.target.closest('button, input, textarea, select, [contenteditable]'))) return;
      if (e.key === ' ') {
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
  }, [handleNextKill, handlePrevKill, handleTogglePlay]);

  const currentFrame = useMemo(() => sampleReplayClip(clip, currentTimeSec), [clip, currentTimeSec]);
  const defuseMoments = useMemo(() => replayDefuseMoments(clip.frames), [clip.frames]);
  const smokeWindows = useMemo(() => replaySmokeWindows(clip.frames), [clip.frames]);
  const percentAt = (time: number) => 100 * Math.max(0, Math.min(1, (time - start) / Math.max(0.01, clip.durationSec - start)));
  const visibleKillFeed = useMemo(
    () =>
      clip.allKills
        .filter((km) => km.replayTimeSec <= currentTimeSec)
        .map((km) => km.event)
        .reverse(),
    [clip.allKills, currentTimeSec],
  );

  if (!currentFrame) {
    return null;
  }

  return (
    <MatchdayDialog label={fullRound ? '单回合回看' : `精彩回放 · ${clip.heroHandle}`} replay onDismiss={onClose}>
      <div data-testid="broadcast-replay" className="flex max-h-[94dvh] w-full max-w-6xl flex-col overflow-auto rounded-lg border border-amber-400/35 bg-[#0B111B] shadow-2xl">
        {/* Top Replay Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 bg-gradient-to-r from-[#1D1318] via-[#111824] to-[#0D1A21] px-4 py-3">
          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/60 bg-amber-400/20 px-3 py-1 font-mono text-[11px] font-black text-amber-200">
              <Film className="h-3.5 w-3.5" />
              <span>{turn ? '回看转折 · '+speed+'×' : fullRound ? '战况回放' : `精彩回放 · ${badgeLabel}`}</span>
            </span>
            <div>
              {!fullRound && <div className="flex flex-wrap items-center gap-2 text-sm font-black text-white">
                <span className="text-amber-300">{clip.heroHandle}</span>
                <span className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[10px] text-slate-200">
                  {heroTeam.shortName}
                </span>
                {heroAgent && (
                  <span className="text-xs font-semibold text-slate-300">
                    {heroAgent.nameZh}
                  </span>
                )}
              </div>}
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
            <div className="mdm-kill-dock pointer-events-none absolute top-12 right-3 z-20 max-w-[93%] sm:top-3">
              <KillFeedOverlay killFeed={visibleKillFeed} attackingSide={clip.attackingSide} replay />
            </div>
            <LazyTacticalMap
              map={clip.map}
              players={currentFrame.players}
              activeUtilities={currentFrame.activeUtilities}
              droppedWeapons={currentFrame.droppedWeapons}
              tracers={currentFrame.tracers}
              damagePopups={currentFrame.damagePopups}
              positionCuts={currentFrame.positionCuts}
              replayClockSec={currentTimeSec}
              replayRevision={seekRevision}
              povPlayerId={clip.heroPlayerId || null}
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
              paused={!playing}
              pingModeEnabled={false}
            />


            {/* Replay Completed Overlay Bar */}
            {ended && (
              <div className="absolute inset-x-4 bottom-4 z-30 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-400/50 bg-[#0D131D]/95 px-4 py-3 shadow-2xl backdrop-blur-md">
                <div className="flex items-center gap-2 text-xs font-bold text-white">
                  <Sparkles className="h-4 w-4 text-amber-300" />
                  <span>
                    回放结束 · {clip.result.winnerShortName} 获胜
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
                    关闭回放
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
                  {fullRound ? '本回合淘汰时刻' : `主角击杀时刻 · ${clip.heroHandle}`}
                </span>
                <span className="font-mono text-[10px] text-slate-400">
                  点击定位
                </span>
              </div>

              {clip.heroKills.length === 0 ? (
                <p className="mt-2 text-xs text-slate-400">
                  此记录没有对应的击杀事件。
                </p>
              ) : (
                <div className="mt-2.5 space-y-1.5">
                  {clip.heroKills.map((km, idx) => {
                    const reached = currentTimeSec >= km.replayTimeSec;
                    const isActive =
                      reached && currentTimeSec - km.replayTimeSec < 0.6;
                    const weaponName = getKillFeedDisplayLabelZh(
                      recordedKillSource(km.event),
                      undefined,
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
                              {fullRound ? km.event.killerHandle + ' → ' : '击杀 '}{km.event.victimHandle}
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
            {!fullRound && <div className="flex-1 rounded-xl border border-white/10 bg-black/30 p-3">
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
            </div>}
          </div>
        </div>

        {/* Bottom Replay Controls Bar */}
        <div className="border-t border-white/10 bg-[#0E1520] px-4 py-3">
          {defuseMoments.length > 0 && (
            <div data-testid="replay-defuse-events" className="mb-2 flex flex-wrap items-center gap-2 text-xs">
              <span className="font-bold text-slate-400">拆包博弈</span>
              {defuseMoments.map(({ cue, timeSec }) => (
                <button key={timeSec} type="button" onClick={() => seekTo(timeSec)}
                  className={currentFrame.defuseCue?.atSec === cue.atSec
                    ? 'rounded bg-teal-300/15 px-2 py-1 text-teal-200'
                    : 'rounded bg-white/5 px-2 py-1 text-slate-300 hover:bg-white/10'}>
                  <span className="font-mono">{formatTimeSec(timeSec)}</span> · {cue.handle} · {cue.label}
                </button>
              ))}
            </div>
          )}
          {/* Timeline Scrubber with Hero Kill Markers */}
          <div className="relative mb-3 flex items-center gap-3">
            <span className="w-12 shrink-0 font-mono text-[11px] font-bold text-amber-300 tabular-nums">
              {formatTimeSec(currentTimeSec)}
            </span>
            <div className="relative flex-1">
              <input
                type="range"
                min={start}
                max={clip.durationSec}
                step={0.01}
                value={currentTimeSec}
                onPointerDown={() => setTransport(false)}
                onChange={(e) => seekTo(Number(e.target.value))}
                aria-label="回放时间轴"
                aria-valuetext={formatTimeSec(currentTimeSec)}
                data-testid="round-replay-slider"
                className="w-full cursor-pointer accent-amber-400"
              />
              {/* Hero kill diamond markers along scrubber */}
              <div className="pointer-events-none absolute inset-x-1 top-1/2 -translate-y-1/2">
                {clip.heroKills.map((km, idx) => (
                    <span
                      key={`pip-${km.event.id}`}
                      title={`击杀 #${idx + 1}: ${km.event.victimHandle}`}
                      style={{ left: `${percentAt(km.replayTimeSec)}%` }}
                      className="absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rotate-45 border border-[#080C12] bg-amber-300 shadow-[0_0_8px_rgba(250,204,21,0.9)]"
                    />
                ))}
              </div>
              {smokeWindows.length > 0 && (
                <div className="pointer-events-none absolute -bottom-1 inset-x-1 h-0.5 rounded bg-white/10" aria-label="青色区段为烟幕持续区间">
                  {smokeWindows.map(window => (
                    <span key={window.start} className="absolute h-full rounded bg-cyan-300/85"
                      style={{ left: `${percentAt(window.start)}%`, width: `${percentAt(window.end) - percentAt(window.start)}%` }} />
                  ))}
                </div>
              )}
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
                    aria-pressed={speed === spd}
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
              {!fullRound && <button
                type="button"
                aria-pressed={followHero}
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
              </button>}
            </div>
          </div>
        </div>
      </div>
    </MatchdayDialog>
  );
}
