import './ultimate-cast.css';
import { activeWeaponLabel } from '../../engine/ProAbilities';
import { Bomb, Crown, Crosshair, Eye, Shield, Sliders, Sparkles, VolumeX, Zap } from 'lucide-react';
import { AGENTS_BY_ID, TRAIT_DEFINITIONS, WEAPONS_BY_ID } from '../../data';
import { getPlayerTraits, getTeamIglStats } from '../../engine';
import type { LivePlayerState, MicroCommandType, Team, TeamSide, UltimateCastEvent } from '../../types';

const MICRO_BADGE_MAP: Record<MicroCommandType, { label: string; cls: string }> = {
  AUTO: { label: '', cls: '' },
  LURK: { label: '单摸 LURK', cls: 'bg-warn/20 text-warn border border-warn/40' },
  AGGRESSIVE_PEEK: { label: '前压 PEEK', cls: 'bg-key/25 text-attack border border-key/50' },
  HOLD_ANGLE: { label: '架枪 HOLD', cls: 'bg-sky-500/20 text-sky-200 border border-sky-400/45' },
  REFRAG: { label: '补枪 REFRAG', cls: 'bg-good/20 text-good border border-emerald-400/45' },
  FALL_BACK: { label: '撤退 BACK', cls: 'bg-slate-500/20 text-copy border border-slate-400/40' },
};

interface TeamRosterSidebarProps {
  team: Team;
  side: TeamSide;
  players: LivePlayerState[];
  ultimateCasts?: readonly UltimateCastEvent[];
  attackingSide: TeamSide;
  povPlayerId: string | null;
  manualPovOverride?: boolean;
  following?: boolean;
  isControlledSide?: boolean;
  selectedCoachPlayerId?: string | null;
  onSelectCoachPlayer?: (playerId: string | null) => void;
  onSelectPov: (playerId: string) => void;
  povLocked?: boolean;
  onUnlockPov?: () => void;
}

export function TeamRosterSidebar({
  team,
  side,
  players,ultimateCasts,
  attackingSide,
  povPlayerId,
  manualPovOverride = false,
  following = false,
  isControlledSide = false,
  selectedCoachPlayerId = null,
  onSelectCoachPlayer,
  onSelectPov,
  povLocked=false,
  onUnlockPov,
}: TeamRosterSidebarProps) {
  const iglStats = getTeamIglStats(team);
  const isAtk = side === attackingSide;
  const accentColor = isAtk ? 'var(--color-attack)' : 'var(--color-good)';
  const alignRight = side === 'B';

  return (
    <div className="mdm-team-roster border border-line bg-panel">
      {/* Team Sidebar Header */}
      <div
        className={`flex flex-wrap items-center justify-between gap-1 bg-raised px-3 py-2 ${
          alignRight ? 'flex-row-reverse' : ''
        }`}
      >
        <div className={`flex items-center gap-2 ${alignRight ? 'flex-row-reverse' : ''}`}>
          <span
            className="h-2.5 w-2.5 rounded-sm"
            style={{ backgroundColor: accentColor }}
          />
          <span className="map-name wrap-anywhere text-ink uppercase">
            {team.shortName}
          </span>
          {(() => {
            if (!iglStats.iglPlayer) return null;
            return (
              <span
                title={`队内指挥 ${iglStats.iglPlayer.handle} · 阅读 ${iglStats.reading} / 战术 ${iglStats.calling}`}
                className="rounded border border-warn/40 bg-warn/10 px-1 py-0.2 font-mono text-[11px] font-bold text-warn"
              >
                👑 {iglStats.iglPlayer.handle}
              </span>
            );
          })()}
        </div>
        <span
          className="font-mono text-[11px] font-bold uppercase"
          style={{ color: accentColor }}
        >
          {isAtk ? '进攻方 ATK' : '防守方 DEF'}
        </span>
      </div>

      {/* 5 Player Cards */}
      <div className="divide-y divide-line">
        {players.map((p) => {
          const ult = ultimateCasts?.find(e=>e.playerId===p.playerId && e.remainingSec>0);
          const agent = AGENTS_BY_ID[p.agentId];
          const weapon = WEAPONS_BY_ID[p.weaponId];
          const rosterProfile = team.roster.find((r) => r.id === p.playerId);
          const playerTraits = rosterProfile ? getPlayerTraits(rosterProfile) : [];
          const isIgl = p.playerId === iglStats.iglPlayer?.id;
          const isPov = povPlayerId === p.playerId;
          const isCoachSelected = isControlledSide && selectedCoachPlayerId === p.playerId;
          const microMeta = MICRO_BADGE_MAP[p.microCommand];
          const ultReady = p.ultPoints >= p.maxUltPoints;
          const isBlinded = (p.blindTimer ?? 0) > 0;
          const isSilenced = (p.silencedTimer ?? 0) > 0;
          const isRevealed = (p.revealedTimer ?? 0) > 0;

          return (
            <button
              key={p.playerId}
              type="button"
              data-testid={`roster-player-${p.playerId}`}
              disabled={povLocked}
              title={povLocked?'竞技迷雾：对手视角已锁定':undefined}
              data-igl={isIgl}
              data-pov={isPov}
              data-ult-emphasis={ult ? (ult.side===attackingSide?'gold':'mint') : undefined}
              data-weapon-id={p.weaponId}
              data-armor={Math.round(p.armor)}
              data-credits={p.credits}
              data-micro={p.microCommand}
              onClick={() => {
                onSelectPov(p.playerId);
                if (!following && isControlledSide && onSelectCoachPlayer && p.alive) {
                  onSelectCoachPlayer(p.playerId);
                }
              }}
              className={`block w-full border-l-2 p-2.5 text-left transition-colors ${
                !p.alive
                  ? 'border-l-transparent bg-void/70 opacity-50 hover:opacity-80'
                  : isPov
                    ? 'border-warn bg-hover'
                    : 'border-transparent bg-panel hover:bg-raised'
              }`}
            >
              {/* Top Row: Agent Badge + Handle + HP/Armor */}
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <div
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-board border font-mono text-[11px] font-black text-ink"
                    style={{
                      borderColor: `color-mix(in srgb, ${agent?.color ?? accentColor} 53%, transparent)`,
                      backgroundColor: `color-mix(in srgb, ${agent?.color ?? accentColor} 15%, transparent)`,
                    }}
                  >
                    {agent?.name.slice(0, 3).toUpperCase() ?? p.agentId.slice(0, 3).toUpperCase()}
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1">
                      <span className="live-handle wrap-anywhere text-sm font-bold text-ink">
                        {p.handle}
                      </span>
                      {isIgl && (
                        <span
                          role="img" aria-label="队内指挥 IGL" title={`队内指挥 IGL · 阅读 ${iglStats.reading} / 战术 ${iglStats.calling}`}
                          className="inline-flex shrink-0 items-center gap-0.5 rounded border border-warn/70 bg-warn/20 px-1 py-0.2 font-mono text-[10px] font-black text-warn"
                        >
                          <Crown className="h-2.5 w-2.5" />
                          IGL
                        </span>
                      )}
                      {isPov && (
                        <span className="rounded bg-warn px-1 py-0.2 font-mono text-[10px] font-black text-void">
                          {manualPovOverride ? 'POV 锁定' : 'POV'}
                        </span>
                      )}
                      {isPov && manualPovOverride && onUnlockPov && (
                        <span
                          role="button"
                          tabIndex={0}
                          data-testid={`sidebar-unlock-pov-${p.playerId}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            onUnlockPov();
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.stopPropagation();
                              e.preventDefault();
                              onUnlockPov();
                            }
                          }}
                          className="rounded border border-warn/50 bg-warn/15 px-1 py-0.2 font-mono text-[10px] font-bold text-warn hover:bg-warn/30"
                        >
                          解锁
                        </span>
                      )}
                      {p.hasSpike && (
                        <Bomb className="h-3 w-3 shrink-0 text-warn" />
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-1 text-[11px] text-muted">
                      {ult ? <span key={ult.id} data-testid="live-ultimate-player"
                        className="vct-ult-chip" title={'释放【'+ult.name+'】'}
                        style={{opacity:Math.min(1,ult.remainingSec/.42)}}>⚡ 释放【{ult.name}】</span>
                        : <span>{agent?.nameZh ?? p.agentId} · {p.kills}/{p.deaths}/{p.assists}</span>}
                      {!ult && playerTraits.map((tid) => {
                        const def = TRAIT_DEFINITIONS[tid];
                        return (
                          <span
                            key={tid}
                            title={`${def.name}: ${def.description}`}
                            className="mdm-density-detail rounded px-1 py-0 text-[10px] font-bold"
                            style={{
                              backgroundColor: `${def.color}22`,
                              color: def.color,
                            }}
                          >
                            {def.shortLabel}
                          </span>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* HP + Armor */}
                <div className="shrink-0 text-right font-mono">
                  {p.alive ? (
                    <div className="flex items-center justify-end gap-1.5">
                      {p.armor > 0 && (
                        <span className="inline-flex items-center gap-0.5 text-[11px] text-info">
                          <Shield className="h-2.5 w-2.5" />
                          {Math.round(p.armor)}
                        </span>
                      )}
                      <span
                        className={`text-sm font-black tabular-nums ${
                          p.hp > 60
                            ? 'text-good'
                            : p.hp > 30
                              ? 'text-warn'
                              : 'text-attack'
                        }`}
                      >
                        {Math.ceil(p.hp)}
                      </span>
                    </div>
                  ) : (
                    <span className="text-[11px] font-bold text-muted uppercase">
                      阵亡
                    </span>
                  )}
                </div>
              </div>

              {/* HP Bar */}
              <div className="mt-1.5 h-1 w-full overflow-hidden bg-hover">
                <div
                  className="h-full motion-safe:transition-colors duration-150"
                  style={{
                    width: p.alive ? `${Math.max(0, Math.min(100, p.hp))}%` : '0%',
                    backgroundColor:
                      p.hp > 60 ? 'var(--color-good)' : p.hp > 30 ? 'var(--color-warn)' : 'var(--color-key)',
                  }}
                />
              </div>

              {/* Bottom Row: Weapon, Credits, Ult Pips, Status Micro-Badges */}
              <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1 text-[11px]">
                <div className="flex items-center gap-1.5 wrap-anywhere">
                  <span className="inline-flex items-center gap-1 rounded bg-raised px-1.5 py-0.5 font-semibold text-copy">
                    <Crosshair className="h-2.5 w-2.5 text-muted" />
                    {activeWeaponLabel(p) ?? weapon?.nameZh ?? p.weaponId}
                  </span>
                  <span className="font-mono text-muted tabular-nums">
                    ${p.credits}
                  </span>
                </div>

                {/* Ult Pips */}
                <div
                  className="mdm-density-detail flex items-center gap-0.5"
                  title={`大招充能 ${p.ultPoints}/${p.maxUltPoints}`}
                >
                  {ultReady ? (
                    <span className="inline-flex items-center gap-0.5 rounded bg-warn/20 px-1.5 py-0.5 font-mono text-[11px] font-black text-warn ring-1 ring-amber-400/50">
                      <Sparkles className="h-2.5 w-2.5" />
                      ULT
                    </span>
                  ) : (
                    Array.from({ length: p.maxUltPoints }).map((_, idx) => (
                      <span
                        key={`${p.playerId}-ult-${idx}`}
                        className={`h-2 w-1 rounded-xs ${
                          idx < p.ultPoints ? 'bg-warn' : 'bg-white/15'
                        }`}
                      />
                    ))
                  )}
                </div>
              </div>

              {/* Status Badges (Blind / Silenced / Revealed / Saving / Coach Micro) */}
              {(isBlinded ||
                isSilenced ||
                isRevealed ||
                p.aiState === 'SAVE' ||
                p.microCommand !== 'AUTO' ||
                isCoachSelected) &&
                p.alive && (
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {isCoachSelected && (
                      <span
                        role="button"
                        tabIndex={0}
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectCoachPlayer?.(null);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.stopPropagation();
                            e.preventDefault();
                            onSelectCoachPlayer?.(null);
                          }
                        }}
                        className="inline-flex items-center gap-0.5 rounded border border-warn/60 bg-warn/20 px-1.5 py-0.5 font-mono text-[11px] font-black text-warn hover:bg-warn/35"
                      >
                        <Sliders className="h-2.5 w-2.5" />
                        指挥锁定 · 点此取消
                      </span>
                    )}
                    {p.microCommand !== 'AUTO' && (
                      <span
                        data-testid={`roster-micro-badge-${p.playerId}`}
                        className={`rounded px-1.5 py-0.5 font-mono text-[11px] font-black ${microMeta.cls}`}
                      >
                        {microMeta.label}
                      </span>
                    )}
                    {isSilenced && (
                      <span className="inline-flex items-center gap-0.5 rounded bg-purple-500/25 px-1.5 py-0.5 font-mono text-[11px] font-bold text-purple-200">
                        <VolumeX className="h-2.5 w-2.5" />
                        沉默
                      </span>
                    )}
                    {isBlinded && (
                      <span className="inline-flex items-center gap-0.5 rounded bg-yellow-400/25 px-1.5 py-0.5 font-mono text-[11px] font-bold text-yellow-200">
                        <Zap className="h-2.5 w-2.5" />
                        致盲
                      </span>
                    )}
                    {isRevealed && (
                      <span className="inline-flex items-center gap-0.5 rounded bg-rose-500/25 px-1.5 py-0.5 font-mono text-[11px] font-bold text-rose-200">
                        <Eye className="h-2.5 w-2.5" />
                        显形
                      </span>
                    )}
                    {p.aiState === 'SAVE' && (
                      <span className="rounded bg-warn/25 px-1.5 py-0.5 font-mono text-[11px] font-bold text-warn">
                        保枪
                      </span>
                    )}
                  </div>
                )}
            </button>
          );
        })}
        {povLocked&&team.roster.filter(p=>!players.some(v=>v.playerId===p.id)).map(p=><div key={p.id} className="border-l-2 border-l-transparent border-b border-line px-3 py-3 text-copy"><span className="font-semibold">{p.handle}</span><span className="ml-2 text-xs text-muted">未发现 · POV 锁定</span></div>)}
      </div>
    </div>
  );
}
