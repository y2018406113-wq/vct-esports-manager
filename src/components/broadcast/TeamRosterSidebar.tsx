import { Bomb, Crown, Crosshair, Eye, Shield, Sliders, Sparkles, VolumeX, Zap } from 'lucide-react';
import { AGENTS_BY_ID, TRAIT_DEFINITIONS, WEAPONS_BY_ID } from '../../data';
import { getPlayerTraits, getTeamIglStats } from '../../engine';
import type { LivePlayerState, MicroCommandType, Team, TeamSide } from '../../types';

const MICRO_BADGE_MAP: Record<MicroCommandType, { label: string; cls: string }> = {
  AUTO: { label: '', cls: '' },
  LURK: { label: '单摸 LURK', cls: 'bg-amber-400/20 text-amber-200 border border-amber-400/40' },
  AGGRESSIVE_PEEK: { label: '前压 PEEK', cls: 'bg-[#FF4655]/25 text-[#FF8A94] border border-[#FF4655]/50' },
  HOLD_ANGLE: { label: '架枪 HOLD', cls: 'bg-sky-500/20 text-sky-200 border border-sky-400/45' },
  REFRAG: { label: '补枪 REFRAG', cls: 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/45' },
  FALL_BACK: { label: '撤退 BACK', cls: 'bg-slate-500/20 text-slate-300 border border-slate-400/40' },
};

interface TeamRosterSidebarProps {
  team: Team;
  side: TeamSide;
  players: LivePlayerState[];
  attackingSide: TeamSide;
  povPlayerId: string | null;
  manualPovOverride?: boolean;
  isControlledSide?: boolean;
  selectedCoachPlayerId?: string | null;
  onSelectCoachPlayer?: (playerId: string | null) => void;
  onSelectPov: (playerId: string) => void;
  onUnlockPov?: () => void;
}

export function TeamRosterSidebar({
  team,
  side,
  players,
  attackingSide,
  povPlayerId,
  manualPovOverride = false,
  isControlledSide = false,
  selectedCoachPlayerId = null,
  onSelectCoachPlayer,
  onSelectPov,
  onUnlockPov,
}: TeamRosterSidebarProps) {
  const isAtk = side === attackingSide;
  const accentColor = isAtk ? '#FF4655' : '#00E5CC';
  const alignRight = side === 'B';

  return (
    <div className="space-y-2">
      {/* Team Sidebar Header */}
      <div
        className={`flex items-center justify-between rounded-lg border border-white/10 bg-[#10161F] px-3 py-2 ${
          alignRight ? 'flex-row-reverse' : ''
        }`}
      >
        <div className={`flex items-center gap-2 ${alignRight ? 'flex-row-reverse' : ''}`}>
          <span
            className="h-2.5 w-2.5 rounded-sm"
            style={{ backgroundColor: accentColor }}
          />
          <span className="text-xs font-black tracking-wider text-white uppercase">
            {team.shortName}
          </span>
          {(() => {
            const iglStats = getTeamIglStats(team);
            if (!iglStats.iglPlayer) return null;
            return (
              <span
                title={`队内指挥 ${iglStats.iglPlayer.handle} · 阅读 ${iglStats.reading} / 战术 ${iglStats.calling}`}
                className="rounded border border-amber-400/40 bg-amber-500/10 px-1 py-0.2 font-mono text-[9px] font-bold text-amber-200"
              >
                IGL {iglStats.reading}/{iglStats.calling}
              </span>
            );
          })()}
        </div>
        <span
          className="font-mono text-[10px] font-bold uppercase"
          style={{ color: accentColor }}
        >
          {isAtk ? '进攻方 ATK' : '防守方 DEF'}
        </span>
      </div>

      {/* 5 Player Cards */}
      <div className="space-y-1.5">
        {players.map((p) => {
          const agent = AGENTS_BY_ID[p.agentId];
          const weapon = WEAPONS_BY_ID[p.weaponId];
          const rosterProfile = team.roster.find((r) => r.id === p.playerId);
          const playerTraits = rosterProfile ? getPlayerTraits(rosterProfile) : [];
          const isIgl = Boolean(rosterProfile?.isIgl);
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
              data-weapon-id={p.weaponId}
              data-armor={Math.round(p.armor)}
              data-credits={p.credits}
              data-micro={p.microCommand}
              onClick={() => {
                onSelectPov(p.playerId);
                if (isControlledSide && onSelectCoachPlayer && p.alive) {
                  onSelectCoachPlayer(p.playerId);
                }
              }}
              className={`w-full rounded-xl border p-2.5 text-left transition ${
                !p.alive
                  ? 'border-white/5 bg-[#0C1017]/70 opacity-50 hover:opacity-80'
                  : isPov
                    ? 'border-amber-400/80 bg-[#161F2D] shadow-[0_0_16px_rgba(250,204,21,0.18)]'
                    : 'border-white/10 bg-[#10161F] hover:border-white/25 hover:bg-[#141D29]'
              }`}
            >
              {/* Top Row: Agent Badge + Handle + HP/Armor */}
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <div
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border font-mono text-[9px] font-black text-white"
                    style={{
                      borderColor: `${agent?.color ?? accentColor}88`,
                      backgroundColor: `${agent?.color ?? accentColor}25`,
                    }}
                  >
                    {agent?.name.slice(0, 3).toUpperCase() ?? p.agentId.slice(0, 3).toUpperCase()}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1">
                      <span className="truncate text-xs font-black text-white">
                        {p.handle}
                      </span>
                      {isIgl && (
                        <span
                          title={`队内指挥 IGL · 阅读 ${rosterProfile?.iglReading ?? 80} / 战术 ${rosterProfile?.iglCalling ?? 80}`}
                          className="inline-flex shrink-0 items-center gap-0.5 rounded border border-amber-400/70 bg-amber-500/20 px-1 py-0.2 font-mono text-[8px] font-black text-amber-300"
                        >
                          <Crown className="h-2.5 w-2.5" />
                          IGL
                        </span>
                      )}
                      {isPov && (
                        <span className="rounded bg-amber-400 px-1 py-0.2 font-mono text-[8px] font-black text-[#080C12]">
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
                          className="rounded border border-amber-400/50 bg-amber-500/15 px-1 py-0.2 font-mono text-[8px] font-bold text-amber-200 hover:bg-amber-500/30"
                        >
                          解锁
                        </span>
                      )}
                      {p.hasSpike && (
                        <Bomb className="h-3 w-3 shrink-0 text-amber-400" />
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-1 text-[10px] text-slate-400">
                      <span>
                        {agent?.nameZh ?? p.agentId} · {p.kills}/{p.deaths}/{p.assists}
                      </span>
                      {playerTraits.map((tid) => {
                        const def = TRAIT_DEFINITIONS[tid];
                        return (
                          <span
                            key={tid}
                            title={`${def.name}: ${def.description}`}
                            className="rounded px-1 py-0 text-[8px] font-bold"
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
                        <span className="inline-flex items-center gap-0.5 text-[10px] text-sky-300">
                          <Shield className="h-2.5 w-2.5" />
                          {Math.round(p.armor)}
                        </span>
                      )}
                      <span
                        className={`text-sm font-black tabular-nums ${
                          p.hp > 60
                            ? 'text-emerald-400'
                            : p.hp > 30
                              ? 'text-amber-400'
                              : 'text-rose-400'
                        }`}
                      >
                        {Math.ceil(p.hp)}
                      </span>
                    </div>
                  ) : (
                    <span className="text-[10px] font-bold text-slate-500 uppercase">
                      阵亡
                    </span>
                  )}
                </div>
              </div>

              {/* HP Bar */}
              <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full transition-all duration-150"
                  style={{
                    width: p.alive ? `${Math.max(0, Math.min(100, p.hp))}%` : '0%',
                    backgroundColor:
                      p.hp > 60 ? '#22C55E' : p.hp > 30 ? '#F59E0B' : '#EF4444',
                  }}
                />
              </div>

              {/* Bottom Row: Weapon, Credits, Ult Pips, Status Micro-Badges */}
              <div className="mt-2 flex items-center justify-between gap-1 text-[10px]">
                <div className="flex items-center gap-1.5 truncate">
                  <span className="inline-flex items-center gap-1 rounded bg-white/5 px-1.5 py-0.5 font-semibold text-slate-200">
                    <Crosshair className="h-2.5 w-2.5 text-slate-400" />
                    {weapon?.nameZh ?? p.weaponId}
                  </span>
                  <span className="font-mono text-slate-400 tabular-nums">
                    ${p.credits}
                  </span>
                </div>

                {/* Ult Pips */}
                <div
                  className="flex items-center gap-0.5"
                  title={`大招充能 ${p.ultPoints}/${p.maxUltPoints}`}
                >
                  {ultReady ? (
                    <span className="inline-flex items-center gap-0.5 rounded bg-amber-400/20 px-1.5 py-0.5 font-mono text-[9px] font-black text-amber-300 ring-1 ring-amber-400/50">
                      <Sparkles className="h-2.5 w-2.5" />
                      ULT
                    </span>
                  ) : (
                    Array.from({ length: p.maxUltPoints }).map((_, idx) => (
                      <span
                        key={`${p.playerId}-ult-${idx}`}
                        className={`h-2 w-1 rounded-xs ${
                          idx < p.ultPoints ? 'bg-amber-400' : 'bg-white/15'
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
                        className="inline-flex items-center gap-0.5 rounded border border-amber-400/60 bg-amber-400/20 px-1.5 py-0.5 font-mono text-[9px] font-black text-amber-200 hover:bg-amber-400/35"
                      >
                        <Sliders className="h-2.5 w-2.5" />
                        指挥锁定 · 点此取消
                      </span>
                    )}
                    {p.microCommand !== 'AUTO' && (
                      <span
                        data-testid={`roster-micro-badge-${p.playerId}`}
                        className={`rounded px-1.5 py-0.5 font-mono text-[9px] font-black ${microMeta.cls}`}
                      >
                        {microMeta.label}
                      </span>
                    )}
                    {isSilenced && (
                      <span className="inline-flex items-center gap-0.5 rounded bg-purple-500/25 px-1.5 py-0.5 font-mono text-[9px] font-bold text-purple-200">
                        <VolumeX className="h-2.5 w-2.5" />
                        沉默
                      </span>
                    )}
                    {isBlinded && (
                      <span className="inline-flex items-center gap-0.5 rounded bg-yellow-400/25 px-1.5 py-0.5 font-mono text-[9px] font-bold text-yellow-200">
                        <Zap className="h-2.5 w-2.5" />
                        致盲
                      </span>
                    )}
                    {isRevealed && (
                      <span className="inline-flex items-center gap-0.5 rounded bg-rose-500/25 px-1.5 py-0.5 font-mono text-[9px] font-bold text-rose-200">
                        <Eye className="h-2.5 w-2.5" />
                        显形
                      </span>
                    )}
                    {p.aiState === 'SAVE' && (
                      <span className="rounded bg-amber-500/25 px-1.5 py-0.5 font-mono text-[9px] font-bold text-amber-200">
                        保枪
                      </span>
                    )}
                  </div>
                )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
