import { Crosshair, Radio, Shield, Sliders, Sparkles } from 'lucide-react';
import { AGENTS_BY_ID, WEAPONS_BY_ID } from '../../data';
import type { LivePlayerState, MicroCommandType, Team, TeamSide } from '../../types';

const POV_MICRO_LABELS: Record<MicroCommandType, string> = {
  AUTO: '',
  LURK: '教练微操 · 单摸 LURK',
  AGGRESSIVE_PEEK: '教练微操 · 前压 PEEK',
  HOLD_ANGLE: '教练微操 · 架枪 HOLD',
  REFRAG: '教练微操 · 补枪 REFRAG',
  FALL_BACK: '教练微操 · 后撤 SAVE',
};

interface PovFocusCardProps {
  player: LivePlayerState | null;
  team: Team | undefined;
  attackingSide: TeamSide;
  manualOverride: boolean;
  onResetAutoDirector: () => void;
}

export function PovFocusCard({
  player,
  team,
  attackingSide,
  manualOverride,
  onResetAutoDirector,
}: PovFocusCardProps) {
  if (!player) return null;
  const agent = AGENTS_BY_ID[player.agentId];
  const weapon = WEAPONS_BY_ID[player.weaponId];
  const isAtk = player.teamSide === attackingSide;
  const sideColor = isAtk ? '#FF4655' : '#00E5CC';
  const ultReady = player.ultPoints >= player.maxUltPoints;

  return (
    <div className="pointer-events-auto rounded-xl border border-white/15 bg-[#0C121B]/92 p-3 shadow-2xl backdrop-blur-md">
      <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-2">
        <div className="flex items-center gap-2">
          <span
            className="inline-flex h-7 w-7 items-center justify-center rounded-lg border font-mono text-[10px] font-black text-white"
            style={{
              borderColor: agent?.color ?? sideColor,
              backgroundColor: `${agent?.color ?? sideColor}28`,
            }}
          >
            {agent?.name.slice(0, 3).toUpperCase() ?? 'AGT'}
          </span>
          <div>
            <div className="flex items-center gap-1.5">
              <span className="text-sm font-black text-white">{player.handle}</span>
              {team && (
                <span
                  className="rounded px-1.5 py-0.5 font-mono text-[9px] font-black"
                  style={{
                    backgroundColor: `${sideColor}25`,
                    color: sideColor,
                  }}
                >
                  {team.shortName}
                </span>
              )}
            </div>
            <div className="text-[10px] text-slate-400">
              {agent?.nameZh} · {agent?.role}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={onResetAutoDirector}
          data-testid="pov-unlock-btn"
          className={`flex items-center gap-1 rounded px-2 py-1 font-mono text-[9px] font-bold transition ${
            manualOverride
              ? 'border border-amber-400/50 bg-amber-400/15 text-amber-300 hover:bg-amber-400/25'
              : 'bg-white/5 text-[#00E5CC]'
          }`}
          title={manualOverride ? '点击恢复自动导播视角' : '自动导播追踪中'}
        >
          <Radio className="h-2.5 w-2.5" />
          <span>{manualOverride ? '锁定视角 · 切回自动' : '自动导播 POV'}</span>
        </button>
      </div>

      {/* Stats Strip */}
      <div className="mt-2.5 grid grid-cols-4 gap-2 text-center">
        <div className="rounded-lg bg-black/35 px-2 py-1.5">
          <div
            className={`font-mono text-sm font-black tabular-nums ${
              !player.alive
                ? 'text-slate-500'
                : player.hp > 60
                  ? 'text-emerald-400'
                  : player.hp > 30
                    ? 'text-amber-400'
                    : 'text-rose-400'
            }`}
          >
            {player.alive ? Math.ceil(player.hp) : 0}
          </div>
          <div className="text-[9px] text-slate-400">生命</div>
        </div>
        <div className="rounded-lg bg-black/35 px-2 py-1.5">
          <div className="flex items-center justify-center gap-0.5 font-mono text-sm font-black text-sky-300 tabular-nums">
            <Shield className="h-3 w-3" />
            {player.alive ? Math.round(player.armor) : 0}
          </div>
          <div className="text-[9px] text-slate-400">护甲</div>
        </div>
        <div className="rounded-lg bg-black/35 px-2 py-1.5">
          <div className="font-mono text-sm font-black text-white tabular-nums">
            {player.kills}/{player.deaths}
          </div>
          <div className="text-[9px] text-slate-400">K / D</div>
        </div>
        <div className="rounded-lg bg-black/35 px-2 py-1.5">
          <div
            className={`flex items-center justify-center gap-0.5 font-mono text-xs font-black tabular-nums ${
              ultReady ? 'text-amber-300' : 'text-slate-200'
            }`}
          >
            <Sparkles className="h-3 w-3 text-amber-400" />
            {ultReady ? 'READY' : `${player.ultPoints}/${player.maxUltPoints}`}
          </div>
          <div className="text-[9px] text-slate-400">终极技能</div>
        </div>
      </div>

      {/* Weapon & AI Tactical Intent */}
      <div className="mt-2.5 flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-black/35 px-2.5 py-1.5 text-[11px]">
        <div className="flex items-center gap-1.5 font-bold text-white">
          <Crosshair className="h-3.5 w-3.5 text-[#00E5CC]" />
          <span>{weapon?.nameZh ?? player.weaponId}</span>
        </div>
        <span className="truncate font-medium text-amber-300">
          {player.alive ? player.intentLabel ?? '战术执行中' : '观战队友视角中'}
        </span>
      </div>
      {player.alive && player.microCommand !== 'AUTO' && (
        <div
          data-testid="pov-micro-badge"
          className="mt-1.5 inline-flex items-center gap-1 rounded border border-sky-400/50 bg-sky-500/20 px-2 py-0.5 font-mono text-[9px] font-black text-sky-200"
        >
          <Sliders className="h-2.5 w-2.5" />
          <span>{POV_MICRO_LABELS[player.microCommand]}</span>
        </div>
      )}
    </div>
  );
}
