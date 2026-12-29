import { useState } from 'react';
import {
  BookmarkPlus,
  Coins,
  Crosshair,
  Flag,
  MapPin,
  Play,
  Radio,
  Shield,
  Sliders,
  Swords,
  Timer,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import { getTacticExecutionMultiplier, getTeamIglStats } from '../../engine';
import type {
  CoachBuyOrder,
  LivePlayerState,
  MatchPhase,
  MicroCommandType,
  PlaybookPaceStyle,
  PlaybookRoleAssignment,
  SiteId,
  TacticalMapData,
  TacticalMarker,
  TacticalPlaybook,
  Team,
  TeamSide,
  TeamTacticCommand,
} from '../../types';

export interface CoachConsoleProps {
  controlledTeam: Team;
  controlledSide: TeamSide;
  attackingSide: TeamSide;
  phase: MatchPhase;
  roundNumber: number;
  map: TacticalMapData;
  players: LivePlayerState[];
  coachBuyOrder: CoachBuyOrder;
  nextRoundBuyOrder: CoachBuyOrder;
  teamTactic: TeamTacticCommand;
  timeoutsLeft: number;
  timeoutUnavailable?: boolean;
  selectedTargetPlayerId: string | null;
  pingModeEnabled: boolean;
  tacticalMarkers: TacticalMarker[];
  customPlaybooks: TacticalPlaybook[];
  onSetBuyOrder: (order: CoachBuyOrder) => void;
  onSetTeamTactic: (tactic: TeamTacticCommand, rounds?: number) => void;
  onSelectTargetPlayer: (playerId: string | null) => void;
  onSetPlayerMicro: (playerId: string, command: MicroCommandType) => void;
  onTogglePingMode: () => void;
  onClearMarkers: () => void;
  onRequestTimeout: () => void;
  onSavePlaybook: (
    pb: Omit<TacticalPlaybook, 'id'> & { id?: string },
  ) => void;
  onInvokePlaybook: (pb: TacticalPlaybook) => void;
  onDeletePlaybook: (id: string) => void;
}

export const COACH_BUY_OPTIONS: Array<{
  id: CoachBuyOrder;
  label: string;
  shortLabel: string;
}> = [
  { id: 'AUTO', label: '自动 AUTO', shortLabel: 'AUTO' },
  { id: 'FULL_BUY', label: '全起 FULL', shortLabel: '全起' },
  { id: 'FORCE_BUY', label: '强起 FORCE', shortLabel: '强起' },
  { id: 'HALF_BUY', label: '半起 SEMI', shortLabel: '半起' },
  { id: 'ECO', label: '存钱 ECO', shortLabel: 'ECO' },
];

export const MICRO_COMMAND_META: Array<{
  id: MicroCommandType;
  label: string;
  badge: string;
}> = [
  { id: 'AUTO', label: '恢复自动', badge: 'Auto' },
  { id: 'LURK', label: '单摸断后', badge: 'Lurk' },
  { id: 'AGGRESSIVE_PEEK', label: '前压探点', badge: 'Peek' },
  { id: 'HOLD_ANGLE', label: '稳健架枪', badge: 'Hold' },
  { id: 'REFRAG', label: '跟团补枪', badge: 'Refrag' },
];

const PACE_LABELS: Array<{ id: PlaybookPaceStyle; label: string }> = [
  { id: 'FAST_EXEC', label: '闪电爆弹提速' },
  { id: 'DEFAULT_SPLIT', label: '默认控图夹击' },
  { id: 'FAKE_SLOW', label: '假打慢摸转点' },
  { id: 'AGGRO_CONTROL', label: '前压抢控信息' },
];

export function CoachConsole({
  controlledTeam,
  controlledSide,
  attackingSide,
  phase,
  roundNumber,
  map,
  players,
  coachBuyOrder,
  nextRoundBuyOrder,
  teamTactic,
  timeoutsLeft, timeoutUnavailable,
  selectedTargetPlayerId,
  pingModeEnabled,
  tacticalMarkers,
  customPlaybooks,
  onSetBuyOrder,
  onSetTeamTactic,
  onSelectTargetPlayer,
  onSetPlayerMicro,
  onTogglePingMode,
  onClearMarkers,
  onRequestTimeout,
  onSavePlaybook,
  onInvokePlaybook,
  onDeletePlaybook,
}: CoachConsoleProps) {
  const [showPlaybookModal, setShowPlaybookModal] = useState(false);

  const isUserAttacking = controlledSide === attackingSide;
  const isBuyPhase = phase === 'BUY_PHASE';
  const activeBuyOrder = isBuyPhase ? coachBuyOrder : nextRoundBuyOrder;

  const [pbName, setPbName] = useState(`${map.nameZh} 绝活爆弹`);
  const [pbSide, setPbSide] = useState<'Attack' | 'Defense'>(
    isUserAttacking ? 'Attack' : 'Defense',
  );
  const [pbSite, setPbSite] = useState<SiteId>('A');
  const [pbPace, setPbPace] = useState<PlaybookPaceStyle>('FAST_EXEC');
  const [pbRoles, setPbRoles] = useState<Record<string, MicroCommandType>>({});

  const selectedPlayer =
    players.find((p) => p.playerId === selectedTargetPlayerId) ??
    players.find((p) => p.alive) ??
    players[0] ??
    null;

  const teamMarkersCount = tacticalMarkers.filter(
    (m) => (m.teamSide ?? 'A') === controlledSide,
  ).length;

  const [repeat,setRepeat] = useState(false);
  const tacticButtons: Array<{ id: TeamTacticCommand; label: string }> = [
    { id: 'DEFAULT', label: '默认控图 Default' },
    { id: 'EXECUTE_A', label: isUserAttacking ? 'A 区爆弹' : '重防 A 区' },
    { id: 'EXECUTE_B', label: isUserAttacking ? 'B 区爆弹' : '重防 B 区' },
    ...(map.sites.includes('C')
      ? [
          {
            id: 'EXECUTE_C' as TeamTacticCommand,
            label: isUserAttacking ? 'C 区爆弹' : '重防 C 区',
          },
        ]
      : []),
    ...(isUserAttacking ? [{ id: 'FAKE_ROTATE' as const, label: '假打转点' }] : []),
    { id: 'AGGRO_INFO', label: isUserAttacking ? '前压抢信息' : '双人前顶探查' },
    { id: 'SAVE', label: '保枪 Save' },
  ];

  const mapPlaybooks = customPlaybooks.filter((pb) => pb.mapId === map.id);
  const otherPlaybooks = customPlaybooks.filter((pb) => pb.mapId !== map.id);

  const handleOpenSaveModal = () => {
    const initialRoles: Record<string, MicroCommandType> = {};
    players.forEach((p) => {
      initialRoles[p.playerId] = p.microCommand;
    });
    setPbName(
      `${map.nameZh} ${isUserAttacking ? '进攻' : '防守'} ${pbSite}区战术`,
    );
    setPbSide(isUserAttacking ? 'Attack' : 'Defense');
    setPbRoles(initialRoles);
    setShowPlaybookModal(true);
  };

  const handleConfirmSavePlaybook = () => {
    const cleanName = pbName.trim() || `${map.nameZh} 自定义战术`;
    const derivedTactic: TeamTacticCommand =
      pbSide === 'Attack' && pbPace === 'FAKE_SLOW'
        ? 'FAKE_ROTATE'
        : pbPace === 'AGGRO_CONTROL'
          ? 'AGGRO_INFO'
          : pbSite === 'C'
            ? 'EXECUTE_C'
            : pbSite === 'B'
              ? 'EXECUTE_B'
              : 'EXECUTE_A';

    const roleAssignments: PlaybookRoleAssignment[] = players.map((p, idx) => ({
      slotIndex: idx,
      playerId: p.playerId,
      handle: p.handle,
      microCommand: pbRoles[p.playerId] ?? p.microCommand ?? 'AUTO',
    }));

    onSavePlaybook({
      name: cleanName,
      mapId: map.id,
      side: pbSide,
      targetSite: pbSite,
      teamTactic: derivedTactic,
      paceStyle: pbPace,
      roleAssignments,
      description: `${pbSide === 'Attack' ? '进攻' : '防守'} ${pbSite}区 · ${
        PACE_LABELS.find((p) => p.id === pbPace)?.label ?? pbPace
      }`,
      waypoints: [],
      preferredAgents: players.map((p) => p.agentId),
    });
    setShowPlaybookModal(false);
  };

  const halfText =
    roundNumber <= 12 ? '上半场' : roundNumber <= 24 ? '下半场' : '加时赛';

  return (
    <section
      data-testid="coach-console"
      className="rounded-xl border border-white/15 bg-gradient-to-b from-[#111824] to-[#0B1018] p-3 shadow-2xl"
    >
      {/* Coach Console Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded bg-[#00E5CC]/18 px-2 py-0.5 font-mono text-[10px] font-black text-[#00E5CC]">
            <Radio className="h-3 w-3" />
            <span>COACH CONSOLE · 实时主教练指挥台</span>
          </span>
          <span className="text-xs font-black text-white">
            执教战队：{controlledTeam.shortName}
          </span>
          {(() => {
            const iglStats = getTeamIglStats(controlledTeam);
            const execMult = getTacticExecutionMultiplier(iglStats.calling, teamTactic);
            return (
              <span
                title="指挥阅读/战术决定暂停增益放大、防翻盘协同与教练台指令执行效率"
                className="rounded border border-amber-400/40 bg-amber-500/15 px-1.5 py-0.5 font-mono text-[10px] font-bold text-amber-200"
              >
                IGL {iglStats.iglPlayer?.handle ?? '--'} · 阅读{iglStats.reading}/战术{iglStats.calling} · 执行×{execMult.toFixed(2)}
              </span>
            );
          })()}
          <span
            className={`rounded px-1.5 py-0.5 font-mono text-[9px] font-black ${
              isUserAttacking
                ? 'bg-[#FF4655]/25 text-[#FF7A85]'
                : 'bg-[#00E5CC]/20 text-[#00E5CC]'
            }`}
          >
            {isUserAttacking ? '当前进攻方 ATK' : '当前防守方 DEF'}
          </span>
        </div>

        {/* Timeout Request Button */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={
              timeoutUnavailable || timeoutsLeft <= 0 ||
              phase === 'MATCH_END' ||
              phase === 'TACTICAL_TIMEOUT'
            }
            onClick={onRequestTimeout}
            data-testid="request-timeout-btn"
            className="flex items-center gap-1.5 rounded-lg border border-purple-400/55 bg-purple-500/20 px-3 py-1 text-xs font-black text-purple-100 transition hover:bg-purple-500/35 disabled:cursor-not-allowed disabled:opacity-45"
          >
            <Timer className="h-3.5 w-3.5 text-purple-300" />
            <span>请求战术暂停</span>
            <span className="rounded bg-black/40 px-1.5 py-0.2 font-mono text-[10px] text-amber-300">
              {halfText} {timeoutsLeft}次
            </span>
          </button>
        </div>
      </div>

      {/* 4-Column Compact Tactical Modules */}
      <div className="mt-2.5 grid grid-cols-1 gap-2.5 md:grid-cols-2 xl:grid-cols-12">
        {/* 1. Economy Intervention (3 cols) */}
        <div className="rounded-xl border border-white/10 bg-black/30 p-2.5 xl:col-span-3">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1 font-mono text-[10px] font-black text-amber-300 uppercase">
              <Coins className="h-3 w-3" />
              <span>经济干预 BUY ORDER</span>
            </span>
            <span className="font-mono text-[9px] text-slate-400">
              {isBuyPhase ? '备战即时生效' : '预设下回合'}
            </span>
          </div>
          <div className="mt-2 grid grid-cols-5 gap-1">
            {COACH_BUY_OPTIONS.map((opt) => {
              const active = activeBuyOrder === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onSetBuyOrder(opt.id)}
                  data-testid={`coach-buy-${opt.id}`}
                  aria-pressed={active}
                  className={`rounded-lg border px-1 py-1.5 font-mono text-[10px] font-black transition ${
                    active
                      ? 'border-[#00E5CC] bg-[#00E5CC]/22 text-white shadow'
                      : 'border-white/10 bg-white/5 text-slate-300 hover:border-white/25 hover:text-white'
                  }`}
                >
                  {opt.shortLabel}
                </button>
              );
            })}
          </div>
        </div>

        {/* 2. Team Real-Time Tactics & Map Ping (4 cols) */}
        <div className="rounded-xl border border-white/10 bg-black/30 p-2.5 xl:col-span-4">
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1 font-mono text-[10px] font-black text-[#FF7A85] uppercase">
              {isUserAttacking ? (
                <Swords className="h-3 w-3" />
              ) : (
                <Shield className="h-3 w-3" />
              )}
              <span>全队实时战术 & 打标</span>
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={onTogglePingMode}
                data-testid="toggle-ping-mode-btn"
                aria-pressed={pingModeEnabled}
                className={`flex items-center gap-1 rounded px-2 py-0.5 font-mono text-[9px] font-black transition ${
                  pingModeEnabled
                    ? 'bg-[#00E5CC] text-[#080C12]'
                    : 'border border-white/15 bg-white/5 text-slate-300 hover:text-white'
                }`}
              >
                <MapPin className="h-2.5 w-2.5" />
                <span>
                  {pingModeEnabled
                    ? selectedTargetPlayerId
                      ? `打标: ${selectedPlayer?.handle}`
                      : '打标: 全队'
                    : '打标指挥 OFF'}
                </span>
              </button>
              {teamMarkersCount > 0 && (
                <button
                  type="button"
                  onClick={onClearMarkers}
                  data-testid="clear-markers-btn"
                  className="rounded border border-white/15 bg-white/5 px-1.5 py-0.5 font-mono text-[9px] text-slate-300 hover:bg-rose-500/20 hover:text-rose-200"
                >
                  清标({teamMarkersCount})
                </button>
              )}
            </div>
          </div>

          <div className="mt-2 flex flex-wrap gap-1">
            <button type="button" data-testid="tactic-duration" aria-pressed={repeat}
              onClick={()=>setRepeat(!repeat)} className="w-full rounded border border-cyan-400/40 p-1 text-xs text-cyan-200">
              {repeat ? '持续 3 回合 · 换边结束' : '本回合生效'} ⇄
            </button>
            {tacticButtons.map((tb) => {
              const active = teamTactic === tb.id;
              return (
                <button
                  key={tb.id}
                  type="button"
                  onClick={() => onSetTeamTactic(tb.id,repeat ? 3 : 1)}
                  data-testid={`coach-tactic-${tb.id}`}
                  disabled={phase === 'ROUND_END' || phase === 'MATCH_END'}
                  aria-pressed={active}
                  className={`min-h-11 rounded-lg border px-2 py-1 text-xs font-bold transition disabled:opacity-50 sm:min-h-8 ${
                    active
                      ? 'border-[#FF4655] bg-[#FF4655]/25 text-white'
                      : 'border-white/10 bg-white/5 text-slate-300 hover:border-white/25 hover:text-white'
                  }`}
                >
                  {tb.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* 3. Single-Player Micro Orders (3 cols) */}
        <div className="mdm-density-detail rounded-xl border border-white/10 bg-black/30 p-2.5 xl:col-span-3">
          <div className="flex items-center justify-between gap-1">
            <span className="flex items-center gap-1 font-mono text-[10px] font-black text-sky-300 uppercase">
              <Sliders className="h-3 w-3" />
              <span>单人微操 & 标点锁定</span>
            </span>
            <button
              type="button"
              onClick={() => onSelectTargetPlayer(null)}
              data-testid="coach-target-team-btn"
              className={`rounded px-1.5 py-0.5 font-mono text-[9px] font-bold ${
                selectedTargetPlayerId === null
                  ? 'bg-[#00E5CC]/25 text-[#00E5CC]'
                  : 'bg-white/5 text-slate-400 hover:text-white'
              }`}
            >
              {selectedTargetPlayerId === null ? '已选:全队打标' : '切回全队打标'}
            </button>
          </div>

          {/* 5 Friendly Player Chips */}
          <div className="mt-1.5 flex flex-wrap gap-1">
            {players.map((p) => {
              const isLocked = selectedTargetPlayerId === p.playerId;
              const isActiveMicro = p.microCommand !== 'AUTO';
              return (
                <button
                  key={`coach-p-${p.playerId}`}
                  type="button"
                  disabled={!p.alive}
                  onClick={() =>
                    onSelectTargetPlayer(isLocked ? null : p.playerId)
                  }
                  data-testid={`coach-player-select-${p.playerId}`}
                  className={`flex items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[10px] font-bold transition ${
                    !p.alive
                      ? 'bg-white/5 text-slate-600 line-through'
                      : isLocked
                        ? 'bg-amber-400 text-[#080C12]'
                        : isActiveMicro
                          ? 'border border-sky-400/50 bg-sky-500/20 text-sky-200'
                          : 'border border-white/10 bg-white/5 text-slate-300 hover:text-white'
                  }`}
                >
                  <span>{p.handle}</span>
                  {isActiveMicro && p.alive && (
                    <span className="h-1.5 w-1.5 rounded-full bg-current" />
                  )}
                </button>
              );
            })}
          </div>

          {/* 5 Micro Commands for selected player */}
          <div className="mt-1.5 grid grid-cols-5 gap-1">
            {MICRO_COMMAND_META.map((mc) => {
              const target = selectedPlayer;
              const isActive = Boolean(
                target && target.microCommand === mc.id,
              );
              return (
                <button
                  key={mc.id}
                  type="button"
                  disabled={!target || !target.alive}
                  onClick={() => {
                    if (!target) return;
                    if (!selectedTargetPlayerId) {
                      onSelectTargetPlayer(target.playerId);
                    }
                    onSetPlayerMicro(target.playerId, mc.id);
                  }}
                  data-testid={`micro-cmd-${mc.id}`}
                  title={`${mc.label} (${mc.badge})`}
                  className={`rounded-lg border px-1 py-1 text-center font-mono text-[9px] font-black transition disabled:opacity-40 ${
                    isActive
                      ? 'border-amber-400 bg-amber-400/25 text-amber-200'
                      : 'border-white/10 bg-white/5 text-slate-300 hover:border-white/25 hover:text-white'
                  }`}
                >
                  {mc.badge}
                </button>
              );
            })}
          </div>
        </div>

        {/* 4. Custom Playbook (2 cols) */}
        <div className="mdm-density-detail rounded-xl border border-white/10 bg-black/30 p-2.5 xl:col-span-2">
          <div className="flex items-center justify-between gap-1">
            <span className="flex items-center gap-1 font-mono text-[10px] font-black text-emerald-300 uppercase">
              <Flag className="h-3 w-3" />
              <span>绝活战术本</span>
            </span>
            <button
              type="button"
              onClick={handleOpenSaveModal}
              data-testid="open-save-playbook-btn"
              className="flex items-center gap-0.5 rounded border border-emerald-400/50 bg-emerald-500/20 px-1.5 py-0.5 font-mono text-[9px] font-black text-emerald-200 hover:bg-emerald-500/30"
            >
              <BookmarkPlus className="h-2.5 w-2.5" />
              <span>保存</span>
            </button>
          </div>

          <div className="mt-2 max-h-14 space-y-1 overflow-y-auto pr-0.5">
            {mapPlaybooks.length === 0 && otherPlaybooks.length === 0 ? (
              <div className="text-[10px] text-slate-500">
                暂无保存战术，点击右上保存当前绝活套路
              </div>
            ) : (
              [...mapPlaybooks, ...otherPlaybooks].map((pb) => (
                <div
                  key={pb.id}
                  className="flex items-center justify-between gap-1 rounded border border-white/10 bg-white/5 px-1.5 py-1 text-[10px]"
                >
                  <button
                    type="button"
                    onClick={() => onInvokePlaybook(pb)}
                    data-testid={`invoke-playbook-${pb.id}`}
                    className="flex min-w-0 flex-1 items-center gap-1 text-left font-bold text-white hover:text-[#00E5CC]"
                  >
                    <Play className="h-2.5 w-2.5 shrink-0 text-[#00E5CC]" />
                    <span className="truncate">{pb.whiteboard ? '画板 · ' : ''}{pb.name}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeletePlaybook(pb.id)}
                    aria-label="删除战术"
                    className="text-slate-500 hover:text-rose-400"
                  >
                    <Trash2 className="h-2.5 w-2.5" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Save Custom Playbook Modal */}
      {showPlaybookModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          onClick={() => setShowPlaybookModal(false)}
          data-testid="save-playbook-modal"
        >
          <div
            className="w-full max-w-lg rounded-2xl border border-white/15 bg-[#0E1520] p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <div className="flex items-center gap-2">
                <BookmarkPlus className="h-4 w-4 text-emerald-400" />
                <h3 className="text-base font-black text-white">
                  保存绝活战术本 · {map.nameZh}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowPlaybookModal(false)}
                className="rounded p-1 text-slate-400 hover:bg-white/10"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-3 text-xs">
              <div>
                <label className="mb-1 block font-bold text-slate-300">
                  战术名称
                </label>
                <input
                  type="text"
                  value={pbName}
                  onChange={(e) => setPbName(e.target.value)}
                  data-testid="playbook-name-input"
                  className="w-full rounded-lg border border-white/15 bg-black/40 px-3 py-2 text-sm font-bold text-white"
                  placeholder="例如：亚海悬城 A 区假B真A闪击"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block font-bold text-slate-300">
                    适用攻/防边
                  </label>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(['Attack', 'Defense'] as const).map((s) => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => setPbSide(s)}
                        className={`rounded-lg border py-1.5 font-bold ${
                          pbSide === s
                            ? 'border-[#FF4655] bg-[#FF4655]/25 text-white'
                            : 'border-white/10 bg-black/30 text-slate-400'
                        }`}
                      >
                        {s === 'Attack' ? '进攻 Attack' : '防守 Defense'}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="mb-1 block font-bold text-slate-300">
                    主攻 / 主防包点
                  </label>
                  <div className="flex gap-1.5">
                    {map.sites.map((site) => (
                      <button
                        key={site}
                        type="button"
                        onClick={() => setPbSite(site)}
                        className={`flex-1 rounded-lg border py-1.5 font-mono font-black ${
                          pbSite === site
                            ? 'border-[#00E5CC] bg-[#00E5CC]/20 text-[#00E5CC]'
                            : 'border-white/10 bg-black/30 text-slate-400'
                        }`}
                      >
                        {site} 区
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div>
                <label className="mb-1 block font-bold text-slate-300">
                  节奏风格
                </label>
                <div className="grid grid-cols-2 gap-1.5">
                  {PACE_LABELS.filter(p => pbSide === 'Attack' || p.id !== 'FAKE_SLOW').map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setPbPace(p.id)}
                      className={`rounded-lg border px-2.5 py-1.5 text-left font-bold ${
                        pbPace === p.id
                          ? 'border-amber-400 bg-amber-400/20 text-amber-200'
                          : 'border-white/10 bg-black/30 text-slate-400'
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="mb-1 block font-bold text-slate-300">
                  关键单人角色职责预设
                </label>
                <div className="space-y-1.5 rounded-xl border border-white/10 bg-black/30 p-2.5">
                  {players.map((p) => (
                    <div
                      key={`pb-role-${p.playerId}`}
                      className="flex items-center justify-between gap-2"
                    >
                      <span className="flex items-center gap-1.5 font-bold text-white">
                        <UserCheck className="h-3.5 w-3.5 text-[#00E5CC]" />
                        {p.handle}
                      </span>
                      <select
                        value={pbRoles[p.playerId] ?? 'AUTO'}
                        onChange={(e) =>
                          setPbRoles((prev) => ({
                            ...prev,
                            [p.playerId]: e.target.value as MicroCommandType,
                          }))
                        }
                        className="rounded border border-white/15 bg-[#121A26] px-2 py-1 text-[11px] font-bold text-slate-200"
                      >
                        {MICRO_COMMAND_META.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.label} ({m.badge})
                          </option>
                        ))}
                      </select>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowPlaybookModal(false)}
                className="rounded-xl border border-white/15 bg-white/5 px-4 py-2 text-xs font-bold text-slate-300"
              >
                取消
              </button>
              <button
                type="button"
                onClick={handleConfirmSavePlaybook}
                data-testid="confirm-save-playbook-btn"
                className="flex items-center gap-1.5 rounded-xl bg-emerald-500 px-5 py-2 text-xs font-black text-[#080C12] hover:brightness-110"
              >
                <Crosshair className="h-3.5 w-3.5" />
                <span>保存至绝活战术本</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
