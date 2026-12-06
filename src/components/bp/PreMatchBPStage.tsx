import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Ban,
  Check,
  CheckCircle2,
  Crown,
  Flame,
  Layers,
  Radio,
  Shield,
  Sparkles,
  Swords,
  Users,
  Wand2,
} from 'lucide-react';
import {
  AGENTS,
  AGENTS_BY_ID,
  ALL_MAP_IDS,
  MAPS_BY_ID,
  MAP_SIDE_BIAS,
  getMapMasteryTier,
  isMapActiveInPool,
} from '../../data';
import {
  MAP_META_AGENTS,
  applyBPVetoAction,
  autoCompleteBPVeto,
  buildAutoMatchDrafts,
  createInitialBPVetoState,
  diagnoseTeamComposition,
  draftAgentsForMap,
  evaluatePlayerAgentFit,
  stepAIIfNeeded,
  type BPVetoSessionState,
} from '../../engine';
import type {
  AgentRole,
  MapId,
  MatchMapDraftConfig,
  TacticalStance,
  Team,
  TeamSide,
} from '../../types';
import { TeamBadge } from '../lobby/TeamBadge';

export interface PreMatchBPResult {
  mapOrder: MapId[];
  mapDrafts: MatchMapDraftConfig[];
  controlledSide: TeamSide;
}

export interface PreMatchBPStageProps {
  matchId: string;
  teamA: Team;
  teamB: Team;
  bestOf: 3 | 5;
  userSide?: TeamSide;
  upperBracketAdvantageTeamA?: boolean;
  onComplete: (result: PreMatchBPResult) => void;
  onCancel?: () => void;
}

const ROLE_LABELS_ZH: Record<AgentRole, string> = {
  Duelist: '决斗 Duelist',
  Initiator: '先锋 Initiator',
  Controller: '控场 Controller',
  Sentinel: '哨位 Sentinel',
};

const ROLE_SHORT_ZH: Record<AgentRole, string> = {
  Duelist: '决斗',
  Initiator: '先锋',
  Controller: '控场',
  Sentinel: '哨位',
};

export function PreMatchBPStage({
  teamA,
  teamB,
  bestOf,
  userSide = 'A',
  upperBracketAdvantageTeamA = false,
  onComplete,
  onCancel,
}: PreMatchBPStageProps) {
  const [veto, setVeto] = useState<BPVetoSessionState>(() =>
    createInitialBPVetoState({
      bestOf,
      teamA,
      teamB,
      userSide,
      upperBracketAdvantageTeamA,
    }),
  );

  const [stageMode, setStageMode] = useState<'VETO' | 'AGENT_DRAFT'>('VETO');
  const [draftsByMapIndex, setDraftsByMapIndex] = useState<
    Record<number, { teamAAgents: Record<string, string>; teamBAgents: Record<string, string> }>
  >({});
  const [activeDraftMapIdx, setActiveDraftMapIdx] = useState(0);
  const [selectedSlotIdx, setSelectedSlotIdx] = useState(0);
  const [roleFilter, setRoleFilter] = useState<AgentRole | 'ALL'>('ALL');

  const currentStep = veto.steps[veto.currentStepIndex] ?? null;
  const isUserTurn = Boolean(currentStep && currentStep.actor === veto.userSide);

  // Automatically execute AI BP decisions with brief readable cadence
  useEffect(() => {
    if (veto.completed) return;
    if (!currentStep || currentStep.actor === veto.userSide) return;
    const timer = window.setTimeout(() => {
      setVeto((prev) => stepAIIfNeeded(prev));
    }, 280);
    return () => window.clearTimeout(timer);
  }, [veto, currentStep]);

  // Seed default Agent Draft lineups once Map Veto completes
  useEffect(() => {
    if (!veto.completed) return;
    setDraftsByMapIndex((prev) => {
      if (Object.keys(prev).length === veto.pickedMaps.length) return prev;
      const seeded: Record<
        number,
        { teamAAgents: Record<string, string>; teamBAgents: Record<string, string> }
      > = {};
      veto.pickedMaps.forEach((entry, idx) => {
        seeded[idx] = {
          teamAAgents: draftAgentsForMap(teamA, entry.mapId),
          teamBAgents: draftAgentsForMap(teamB, entry.mapId),
        };
      });
      return seeded;
    });
    setStageMode('AGENT_DRAFT');
  }, [veto.completed, veto.pickedMaps, teamA, teamB]);

  const handleQuickAutoBP = () => {
    const completedVeto = autoCompleteBPVeto(veto);
    const mapDrafts = buildAutoMatchDrafts(completedVeto);
    onComplete({
      mapOrder: mapDrafts.map((d) => d.mapId),
      mapDrafts,
      controlledSide: userSide,
    });
  };

  const handleSelectMapAction = (mapId: MapId) => {
    if (!currentStep || !isUserTurn) return;
    if (
      currentStep.kind !== 'BAN' &&
      currentStep.kind !== 'PICK' &&
      currentStep.kind !== 'DECIDER_BAN' &&
      currentStep.kind !== 'DECIDER_PICK'
    ) {
      return;
    }
    setVeto((prev) => applyBPVetoAction(prev, { mapId }));
  };

  const handleSelectSideAction = (stance: TacticalStance) => {
    if (!currentStep || !isUserTurn || currentStep.kind !== 'SIDE') return;
    setVeto((prev) => applyBPVetoAction(prev, { stance }));
  };

  const userTeam = userSide === 'A' ? teamA : teamB;
  const aiTeam = userSide === 'A' ? teamB : teamA;

  const activeDraftEntry = veto.pickedMaps[activeDraftMapIdx];
  const activeDraftMapId: MapId = activeDraftEntry?.mapId ?? 'ascent';
  const activeDraftRow = draftsByMapIndex[activeDraftMapIdx] ?? {
    teamAAgents: draftAgentsForMap(teamA, activeDraftMapId),
    teamBAgents: draftAgentsForMap(teamB, activeDraftMapId),
  };
  const userAgentMap =
    userSide === 'A' ? activeDraftRow.teamAAgents : activeDraftRow.teamBAgents;
  const aiAgentMap =
    userSide === 'A' ? activeDraftRow.teamBAgents : activeDraftRow.teamAAgents;

  const selectedPlayer = userTeam.roster[selectedSlotIdx] ?? userTeam.roster[0]!;
  const selectedPlayerAgentId = userAgentMap[selectedPlayer.id] ?? 'jett';

  const handleAssignAgent = (agentId: string) => {
    const targetPlayer = selectedPlayer;
    if (!targetPlayer) return;

    setDraftsByMapIndex((prev) => {
      const curRow = prev[activeDraftMapIdx] ?? activeDraftRow;
      const curMap = {
        ...(userSide === 'A' ? curRow.teamAAgents : curRow.teamBAgents),
      };
      const prevAgentOfTarget = curMap[targetPlayer.id];
      if (prevAgentOfTarget === agentId) return prev;

      // If another teammate already holds this agent, swap cleanly to maintain 5 unique agents
      const holderId = Object.keys(curMap).find(
        (pid) => pid !== targetPlayer.id && curMap[pid] === agentId,
      );
      if (holderId && prevAgentOfTarget) {
        curMap[holderId] = prevAgentOfTarget;
      }
      curMap[targetPlayer.id] = agentId;

      return {
        ...prev,
        [activeDraftMapIdx]: {
          teamAAgents: userSide === 'A' ? curMap : curRow.teamAAgents,
          teamBAgents: userSide === 'B' ? curMap : curRow.teamBAgents,
        },
      };
    });
  };

  const handleResetRecommendedAgents = () => {
    const rec = draftAgentsForMap(userTeam, activeDraftMapId);
    setDraftsByMapIndex((prev) => {
      const curRow = prev[activeDraftMapIdx] ?? activeDraftRow;
      return {
        ...prev,
        [activeDraftMapIdx]: {
          teamAAgents: userSide === 'A' ? rec : curRow.teamAAgents,
          teamBAgents: userSide === 'B' ? rec : curRow.teamBAgents,
        },
      };
    });
  };

  const handleLockAndLaunch = () => {
    const mapDrafts: MatchMapDraftConfig[] = veto.pickedMaps.map((entry, idx) => {
      const row = draftsByMapIndex[idx] ?? {
        teamAAgents: draftAgentsForMap(teamA, entry.mapId),
        teamBAgents: draftAgentsForMap(teamB, entry.mapId),
      };
      return {
        mapId: entry.mapId,
        startingAttackSide: entry.startingAttackSide ?? 'A',
        teamAAgents: row.teamAAgents,
        teamBAgents: row.teamBAgents,
      };
    });
    onComplete({
      mapOrder: mapDrafts.map((d) => d.mapId),
      mapDrafts,
      controlledSide: userSide,
    });
  };

  const userSelectedAgentIds = userTeam.roster.map(
    (p) => userAgentMap[p.id] ?? 'jett',
  );
  const compDiag = useMemo(
    () => diagnoseTeamComposition(userSelectedAgentIds, activeDraftMapId),
    [userSelectedAgentIds, activeDraftMapId],
  );

  const filteredAgents = useMemo(
    () =>
      roleFilter === 'ALL'
        ? AGENTS
        : AGENTS.filter((a) => a.role === roleFilter),
    [roleFilter],
  );

  const isDeciderPhase =
    currentStep?.kind === 'DECIDER_BAN' || currentStep?.kind === 'DECIDER_PICK';

  return (
    <div
      className="broadcast-grid-bg min-h-[calc(100vh-52px)] px-4 py-5 sm:px-6"
      data-testid="pre-match-bp-stage"
    >
      <div className="mx-auto max-w-[1400px] space-y-4">
        {/* Top Broadcast BP Header */}
        <div className="rounded-2xl border border-white/15 bg-gradient-to-r from-[#171219] via-[#0F1622] to-[#0D1A21] p-4 shadow-2xl">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-4">
              {onCancel && (
                <button
                  type="button"
                  onClick={onCancel}
                  className="flex items-center gap-1 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-xs font-bold text-slate-300 hover:bg-white/10"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  <span>返回</span>
                </button>
              )}

              <div className="flex items-center gap-3">
                <TeamBadge team={teamA} size="md" />
                <div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-base font-black text-white">
                      {teamA.shortName}
                    </span>
                    {userSide === 'A' && (
                      <span className="rounded bg-[#FF4655]/25 px-1.5 py-0.5 font-mono text-[9px] font-black text-[#FF7A85]">
                        我方执教
                      </span>
                    )}
                    {upperBracketAdvantageTeamA && (
                      <span
                        data-testid="bp-ub-advantage-badge"
                        className="inline-flex items-center gap-1 rounded border border-amber-400/60 bg-amber-400/20 px-1.5 py-0.5 font-mono text-[9px] font-black text-amber-200"
                      >
                        <Crown className="h-2.5 w-2.5" />
                        胜者组冠军 · BP 优先权
                      </span>
                    )}
                  </div>
                  <div className="text-[10px] text-slate-400">{teamA.name}</div>
                </div>
              </div>

              <div className="flex flex-col items-center px-2">
                <span className="rounded border border-white/15 bg-white/10 px-2 py-0.5 font-mono text-[10px] font-black text-[#00E5CC]">
                  BO{bestOf} BP STAGE
                </span>
                <span className="mt-0.5 font-mono text-[10px] font-bold text-slate-400">
                  VS
                </span>
              </div>

              <div className="flex items-center gap-3">
                <TeamBadge team={teamB} size="md" />
                <div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-base font-black text-white">
                      {teamB.shortName}
                    </span>
                    {userSide === 'B' && (
                      <span className="rounded bg-[#00E5CC]/25 px-1.5 py-0.5 font-mono text-[9px] font-black text-[#00E5CC]">
                        我方执教
                      </span>
                    )}
                  </div>
                  <div className="text-[10px] text-slate-400">{teamB.name}</div>
                </div>
              </div>
            </div>

            {/* Stage Switcher & One-Click Auto BP */}
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="flex items-center gap-1 rounded-xl border border-white/10 bg-black/40 p-1">
                <button
                  type="button"
                  onClick={() => setStageMode('VETO')}
                  data-testid="bp-tab-veto"
                  className={`rounded-lg px-3 py-1.5 text-xs font-black transition ${
                    stageMode === 'VETO'
                      ? 'bg-[#FF4655] text-white'
                      : 'text-slate-300 hover:bg-white/5'
                  }`}
                >
                  1. Map Veto 选图选边
                </button>
                <button
                  type="button"
                  disabled={!veto.completed}
                  onClick={() => setStageMode('AGENT_DRAFT')}
                  data-testid="bp-tab-agent-draft"
                  className={`rounded-lg px-3 py-1.5 text-xs font-black transition ${
                    stageMode === 'AGENT_DRAFT'
                      ? 'bg-[#00E5CC] text-[#080C12]'
                      : 'text-slate-300 hover:bg-white/5 disabled:opacity-40'
                  }`}
                >
                  2. 5 人特工配阵
                </button>
              </div>

              <button
                type="button"
                onClick={handleQuickAutoBP}
                data-testid="quick-auto-bp-btn"
                className="flex items-center gap-1.5 rounded-xl border border-amber-400/50 bg-amber-400/15 px-3.5 py-2 text-xs font-black text-amber-200 transition hover:bg-amber-400/25"
              >
                <Wand2 className="h-3.5 w-3.5" />
                <span>一键自动 BP 快速进场</span>
              </button>
            </div>
          </div>

          {/* Series Map Order Ribbon */}
          <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-white/10 pt-3">
            <span className="font-mono text-[10px] font-bold text-slate-400 uppercase">
              SERIES ORDER:
            </span>
            {Array.from({ length: bestOf }).map((_, idx) => {
              const entry = veto.pickedMaps[idx];
              const mapMeta = entry ? MAPS_BY_ID[entry.mapId] : null;
              const atkTeam =
                entry?.startingAttackSide === 'A'
                  ? teamA
                  : entry?.startingAttackSide === 'B'
                    ? teamB
                    : null;
              return (
                <div
                  key={`series-slot-${idx}`}
                  data-testid={`bp-series-slot-${idx}`}
                  className={`flex items-center gap-2 rounded-lg border px-2.5 py-1 text-xs ${
                    entry
                      ? 'border-[#00E5CC]/40 bg-[#00E5CC]/10 text-white'
                      : 'border-white/10 bg-black/30 text-slate-500'
                  }`}
                >
                  <span className="font-mono text-[10px] font-black text-[#00E5CC]">
                    G{idx + 1}
                  </span>
                  <span className="font-bold">
                    {mapMeta ? mapMeta.nameZh : '待定'}
                  </span>
                  {entry?.pickedBy === 'DECIDER' && (
                    <span className="rounded bg-amber-400/20 px-1 font-mono text-[9px] font-bold text-amber-300">
                      DECIDER
                    </span>
                  )}
                  {atkTeam && (
                    <span className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[9px] font-bold text-slate-200">
                      {atkTeam.shortName} 先攻
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* ================================================================= */}
        {/* STAGE 1: MAP VETO & SIDE PICK                                     */}
        {/* ================================================================= */}
        {stageMode === 'VETO' && (
          <div className="space-y-4">
            {/* Stepper Guide */}
            <div className="rounded-xl border border-white/10 bg-[#101620] p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Layers className="h-4 w-4 text-[#FF4655]" />
                  <span className="text-sm font-black text-white">
                    {veto.completed
                      ? '地图 BP 已锁定！进入特工选人舞台'
                      : `当前步骤 (${veto.currentStepIndex + 1}/${veto.steps.length})：${currentStep?.labelZh}`}
                  </span>
                  {!veto.completed && currentStep && (
                    <span
                      data-testid="bp-turn-indicator"
                      className={`rounded-full px-2.5 py-0.5 font-mono text-[10px] font-black ${
                        isUserTurn
                          ? 'animate-pulse bg-[#00E5CC]/20 text-[#00E5CC] ring-1 ring-[#00E5CC]/50'
                          : 'bg-amber-400/20 text-amber-200'
                      }`}
                    >
                      {isUserTurn
                        ? `轮到我方 (${userTeam.shortName}) 操作`
                        : `AI 对手 (${aiTeam.shortName}) 教练决策中…`}
                    </span>
                  )}
                </div>

                {veto.completed && (
                  <button
                    type="button"
                    onClick={() => setStageMode('AGENT_DRAFT')}
                    data-testid="goto-agent-draft-btn"
                    className="rounded-lg bg-[#00E5CC] px-4 py-1.5 text-xs font-black text-[#080C12] hover:brightness-110"
                  >
                    进入 5 人特工选人 →
                  </button>
                )}
              </div>

              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {veto.steps.map((st, idx) => {
                  const done = idx < veto.currentStepIndex;
                  const active = idx === veto.currentStepIndex && !veto.completed;
                  return (
                    <span
                      key={`step-pill-${st.index}`}
                      className={`rounded border px-2 py-1 font-mono text-[10px] font-bold ${
                        done
                          ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-300'
                          : active
                            ? 'border-[#FF4655] bg-[#FF4655]/20 text-white'
                            : 'border-white/10 bg-black/30 text-slate-500'
                      }`}
                    >
                      {idx + 1}. {st.labelZh}
                    </span>
                  );
                })}
              </div>
            </div>

            {/* Side Selection Banner when currentStep.kind === 'SIDE' */}
            {!veto.completed && currentStep?.kind === 'SIDE' && (
              <div
                data-testid="bp-side-selection-bar"
                className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-amber-400/50 bg-gradient-to-r from-[#1D1519] via-[#111925] to-[#0D1E23] p-4 shadow-xl"
              >
                {(() => {
                  const slotIdx = currentStep.mapSlotIndex ?? veto.pickedMaps.length - 1;
                  const targetMapId = veto.pickedMaps[slotIdx]?.mapId ?? 'abyss';
                  const targetMap = MAPS_BY_ID[targetMapId];
                  const bias = targetMap.sideBiasLabel ?? MAP_SIDE_BIAS[targetMapId].label;
                  const choosingTeam = currentStep.actor === 'A' ? teamA : teamB;
                  return (
                    <>
                      <div>
                        <div className="font-mono text-[10px] font-black text-amber-300 uppercase">
                          MAP {slotIdx + 1} SIDE SELECTION · {choosingTeam.shortName} 选边权
                        </div>
                        <div className="mt-1 text-base font-black text-white">
                          {targetMap.nameZh} ({targetMap.name}) ·{' '}
                          <span className="text-[#00E5CC]">{bias}</span>
                        </div>
                      </div>
                      {isUserTurn ? (
                        <div className="flex items-center gap-3">
                          <button
                            type="button"
                            onClick={() => handleSelectSideAction('ATTACK')}
                            data-testid="bp-side-attack"
                            className="flex items-center gap-1.5 rounded-xl border border-[#FF4655]/60 bg-[#FF4655]/25 px-5 py-2.5 text-xs font-black text-white hover:bg-[#FF4655]/40"
                          >
                            <Swords className="h-4 w-4 text-[#FF7A85]" />
                            <span>选择先攻 ATTACK</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleSelectSideAction('DEFEND')}
                            data-testid="bp-side-defend"
                            className="flex items-center gap-1.5 rounded-xl border border-[#00E5CC]/60 bg-[#00E5CC]/20 px-5 py-2.5 text-xs font-black text-white hover:bg-[#00E5CC]/35"
                          >
                            <Shield className="h-4 w-4 text-[#00E5CC]" />
                            <span>选择先守 DEFEND</span>
                          </button>
                        </div>
                      ) : (
                        <div className="font-mono text-xs font-bold text-amber-200">
                          AI 教练正根据攻防倾向权衡先攻/先守…
                        </div>
                      )}
                    </>
                  );
                })()}
              </div>
            )}

            {/* V26 7-Map Active Pool + Retired Map Grid */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {ALL_MAP_IDS.map((mapId) => {
                const map = MAPS_BY_ID[mapId];
                const isRetired = !isMapActiveInPool(mapId);
                const masteryA = teamA.mapMastery[mapId] ?? 75;
                const masteryB = teamB.mapMastery[mapId] ?? 75;
                const tierA = getMapMasteryTier(masteryA);
                const tierB = getMapMasteryTier(masteryB);
                const sideBiasLabel = map.sideBiasLabel ?? MAP_SIDE_BIAS[mapId].label;

                const isBanned = !isRetired && !isDeciderPhase && veto.bannedMaps.includes(mapId);
                const isDeciderBanned =
                  !isRetired && isDeciderPhase && veto.deciderBannedMaps.includes(mapId);
                const pickedSlotIdx = isRetired
                  ? -1
                  : veto.pickedMaps.findIndex((p) => p.mapId === mapId);
                const isSelectable =
                  !isRetired &&
                  isUserTurn &&
                  currentStep &&
                  ((currentStep.kind === 'BAN' && veto.availableMaps.includes(mapId)) ||
                    (currentStep.kind === 'PICK' && veto.availableMaps.includes(mapId)) ||
                    (currentStep.kind === 'DECIDER_BAN' &&
                      veto.deciderPool.includes(mapId)) ||
                    (currentStep.kind === 'DECIDER_PICK' &&
                      veto.deciderPool.includes(mapId)));

                const actionLabel = isRetired
                  ? '本图已下架'
                  : currentStep?.kind === 'BAN' || currentStep?.kind === 'DECIDER_BAN'
                    ? '禁用此图 BAN'
                    : '选出此图 PICK';

                return (
                  <div
                    key={mapId}
                    data-testid={`bp-map-card-${mapId}`}
                    className={`group relative flex flex-col overflow-hidden rounded-2xl border bg-[#0E141E] transition ${
                      isRetired
                        ? 'border-white/5 opacity-40 grayscale'
                        : isBanned || isDeciderBanned
                          ? 'border-rose-500/35 opacity-55'
                          : isSelectable
                            ? 'border-[#00E5CC]/60 shadow-[0_0_24px_rgba(0,229,204,0.16)]'
                            : pickedSlotIdx !== -1 && !isDeciderPhase
                              ? 'border-amber-400/50'
                              : 'border-white/10'
                    }`}
                  >
                    {/* Minimap Thumbnail (Official PNG or Offline SVG Blueprint) */}
                    <div className="relative h-44 w-full overflow-hidden bg-[#080C12]">
                      {map.assetPath ? (
                        <img
                          src={map.assetPath}
                          alt={map.nameZh}
                          className={`h-full w-full object-contain p-2 transition duration-300 ${
                            isRetired || isBanned || isDeciderBanned
                              ? 'grayscale'
                              : 'group-hover:scale-105'
                          }`}
                        />
                      ) : (
                        <svg
                          viewBox="0 0 1000 1000"
                          aria-label={`${map.nameZh} 战术蓝图`}
                          className={`h-full w-full p-3 transition duration-300 ${
                            isRetired || isBanned || isDeciderBanned
                              ? 'grayscale'
                              : 'group-hover:scale-105'
                          }`}
                        >
                          <rect x="20" y="20" width="960" height="960" rx="18" fill="#0B131F" stroke="#1E293B" strokeWidth="6" />
                          {map.siteZones.map((sz) => {
                            const xs = sz.boundsPolygon.map((pt) => pt.x);
                            const ys = sz.boundsPolygon.map((pt) => pt.y);
                            const minX = Math.min(...xs);
                            const minY = Math.min(...ys);
                            return (
                              <g key={sz.site}>
                                <rect
                                  x={minX}
                                  y={minY}
                                  width={Math.max(...xs) - minX}
                                  height={Math.max(...ys) - minY}
                                  fill="rgba(255, 70, 85, 0.14)"
                                  stroke="rgba(255, 70, 85, 0.55)"
                                  strokeWidth="6"
                                  strokeDasharray="16 10"
                                />
                                <text
                                  x={sz.center.x}
                                  y={sz.center.y + 18}
                                  textAnchor="middle"
                                  fill="#FF8A94"
                                  fontSize="64"
                                  fontWeight="900"
                                  fontFamily="monospace"
                                >
                                  {sz.site}
                                </text>
                              </g>
                            );
                          })}
                          {map.collisionPolygons.map((poly) => (
                            <polygon
                              key={poly.id}
                              points={poly.points.map((pt) => `${pt.x},${pt.y}`).join(' ')}
                              fill={poly.kind === 'box' ? '#1E293B' : '#2D3C53'}
                              stroke="#475569"
                              strokeWidth="3"
                            />
                          ))}
                          <circle cx={map.attackerSpawn.x} cy={map.attackerSpawn.y} r="22" fill="#FF4655" opacity="0.85" />
                          <circle cx={map.defenderSpawn.x} cy={map.defenderSpawn.y} r="22" fill="#00E5CC" opacity="0.85" />
                        </svg>
                      )}
                      <div className="absolute inset-0 bg-gradient-to-t from-[#0E141E] via-transparent to-black/40" />

                      {/* Top Badges */}
                      <div className="absolute top-2.5 left-2.5 right-2.5 flex items-center justify-between gap-1.5">
                        <span
                          className={`rounded border px-2 py-0.5 font-mono text-[10px] font-black ${
                            isRetired
                              ? 'border-slate-500/40 bg-slate-800/80 text-slate-300'
                              : map.attackWinBias > map.defenseWinBias
                                ? 'border-[#FF4655]/50 bg-[#FF4655]/25 text-[#FF99A2]'
                                : 'border-[#00E5CC]/50 bg-[#00E5CC]/20 text-[#00E5CC]'
                          }`}
                        >
                          {isRetired ? '已下架 (V26移除)' : sideBiasLabel}
                        </span>
                        <span className="rounded bg-black/70 px-1.5 py-0.5 font-mono text-[9px] font-bold text-slate-300">
                          {map.sites.length} 包点
                        </span>
                      </div>

                      {/* Status Stamp */}
                      {isRetired && (
                        <div className="absolute inset-0 flex items-center justify-center bg-black/60">
                          <span className="flex items-center gap-1 rounded-lg border border-slate-400/50 bg-slate-800/90 px-3 py-1 font-mono text-xs font-black text-slate-200">
                            <Ban className="h-3.5 w-3.5" />
                            <span>已下架</span>
                          </span>
                        </div>
                      )}
                      {(isBanned || isDeciderBanned) && !isRetired && (
                        <div className="absolute inset-0 flex items-center justify-center bg-black/55">
                          <span className="flex items-center gap-1 rounded-lg border border-rose-400/70 bg-rose-600/35 px-3 py-1 font-mono text-xs font-black text-rose-100">
                            <Ban className="h-3.5 w-3.5" />
                            <span>BANNED 禁用</span>
                          </span>
                        </div>
                      )}

                      {!isDeciderPhase && pickedSlotIdx !== -1 && (
                        <div className="absolute bottom-2 right-2.5">
                          <span className="rounded-lg border border-amber-400/70 bg-amber-500/25 px-2 py-0.5 font-mono text-[10px] font-black text-amber-200">
                            MAP {pickedSlotIdx + 1}
                            {veto.pickedMaps[pickedSlotIdx]?.pickedBy === 'DECIDER'
                              ? ' · DECIDER'
                              : ''}
                          </span>
                        </div>
                      )}
                    </div>

                    {/* Card Details */}
                    <div className="flex flex-1 flex-col justify-between p-3.5">
                      <div>
                        <div className="flex items-baseline justify-between">
                          <h3 className="text-base font-black text-white">
                            {map.nameZh}
                          </h3>
                          <span className="font-mono text-[10px] font-bold text-slate-400 uppercase">
                            {map.name}
                          </span>
                        </div>

                        {/* Team Mastery Comparison */}
                        <div className="mt-2.5 space-y-2 rounded-xl border border-white/10 bg-black/35 p-2.5 text-[11px]">
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-1.5">
                              <span className="font-bold text-[#FF7A85]">
                                {teamA.shortName}
                              </span>
                              {tierA === 'STRONG' && (
                                <span className="rounded bg-emerald-500/20 px-1 py-0.2 font-mono text-[9px] font-black text-emerald-300">
                                  强图
                                </span>
                              )}
                              {tierA === 'WEAK' && (
                                <span className="rounded bg-rose-500/20 px-1 py-0.2 font-mono text-[9px] font-bold text-rose-300">
                                  弱图
                                </span>
                              )}
                            </div>
                            <span className="font-mono font-black text-white tabular-nums">
                              {masteryA}
                            </span>
                          </div>
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                            <div
                              className="h-full bg-[#FF4655]"
                              style={{ width: `${masteryA}%` }}
                            />
                          </div>

                          <div className="flex items-center justify-between pt-0.5">
                            <div className="flex items-center gap-1.5">
                              <span className="font-bold text-[#00E5CC]">
                                {teamB.shortName}
                              </span>
                              {tierB === 'STRONG' && (
                                <span className="rounded bg-emerald-500/20 px-1 py-0.2 font-mono text-[9px] font-black text-emerald-300">
                                  强图
                                </span>
                              )}
                              {tierB === 'WEAK' && (
                                <span className="rounded bg-rose-500/20 px-1 py-0.2 font-mono text-[9px] font-bold text-rose-300">
                                  弱图
                                </span>
                              )}
                            </div>
                            <span className="font-mono font-black text-white tabular-nums">
                              {masteryB}
                            </span>
                          </div>
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                            <div
                              className="h-full bg-[#00E5CC]"
                              style={{ width: `${masteryB}%` }}
                            />
                          </div>
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled={!isSelectable}
                        onClick={() => handleSelectMapAction(mapId)}
                        data-testid={`bp-map-action-${mapId}`}
                        className={`mt-3 w-full rounded-xl py-2 text-xs font-black transition ${
                          isSelectable
                            ? currentStep?.kind === 'BAN' ||
                              currentStep?.kind === 'DECIDER_BAN'
                              ? 'bg-[#FF4655] text-white hover:brightness-110'
                              : 'bg-[#00E5CC] text-[#080C12] hover:brightness-110'
                            : 'border border-white/10 bg-white/5 text-slate-500 disabled:cursor-not-allowed'
                        }`}
                      >
                        {isSelectable
                          ? actionLabel
                          : isBanned || isDeciderBanned
                            ? '已禁用'
                            : pickedSlotIdx !== -1 && !isDeciderPhase
                              ? `已选入 Map ${pickedSlotIdx + 1}`
                              : isUserTurn
                                ? '当前为选边阶段'
                                : '等待 AI 决策'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Live BP Feed Log */}
            <div className="rounded-xl border border-white/10 bg-[#0D131D] p-3">
              <div className="mb-1.5 font-mono text-[10px] font-bold text-slate-400 uppercase">
                LIVE VETO LOG · 教练 BP 博弈实录
              </div>
              {veto.vetoLog.length === 0 ? (
                <div className="text-xs text-slate-500">
                  等待双方教练做出第一轮地图禁用/选择…
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-1.5 md:grid-cols-2">
                  {veto.vetoLog.map((log, i) => (
                    <div
                      key={`vlog-${i}`}
                      className="flex items-center gap-2 rounded-lg border border-white/5 bg-black/30 px-2.5 py-1.5 text-xs"
                    >
                      <span
                        className={`rounded px-1.5 py-0.5 font-mono text-[9px] font-black ${
                          log.actor === 'A'
                            ? 'bg-[#FF4655]/25 text-[#FF7A85]'
                            : 'bg-[#00E5CC]/20 text-[#00E5CC]'
                        }`}
                      >
                        {log.actor === 'A' ? teamA.shortName : teamB.shortName}
                      </span>
                      <span className="text-slate-200">{log.reasonZh}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* ================================================================= */}
        {/* STAGE 2: 5-PLAYER FREE AGENT DRAFT STAGE                          */}
        {/* ================================================================= */}
        {stageMode === 'AGENT_DRAFT' && (
          <div className="space-y-4" data-testid="bp-agent-draft-stage">
            {/* Map Tabs within Series */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-[#101620] p-3">
              <div className="flex flex-wrap items-center gap-2">
                {veto.pickedMaps.map((entry, idx) => {
                  const m = MAPS_BY_ID[entry.mapId];
                  const isUserAtk = entry.startingAttackSide === userSide;
                  return (
                    <button
                      key={`draft-map-tab-${idx}`}
                      type="button"
                      onClick={() => setActiveDraftMapIdx(idx)}
                      data-testid={`draft-map-tab-${idx}`}
                      className={`flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-black transition ${
                        activeDraftMapIdx === idx
                          ? 'border-[#00E5CC] bg-[#00E5CC]/15 text-white shadow'
                          : 'border-white/10 bg-black/30 text-slate-400 hover:text-white'
                      }`}
                    >
                      <span className="font-mono text-[10px] text-[#00E5CC]">
                        MAP {idx + 1}
                      </span>
                      <span>{m.nameZh}</span>
                      <span
                        className={`rounded px-1.5 py-0.5 font-mono text-[9px] ${
                          isUserAtk
                            ? 'bg-[#FF4655]/25 text-[#FF7A85]'
                            : 'bg-[#00E5CC]/20 text-[#00E5CC]'
                        }`}
                      >
                        {isUserAtk ? '我方先攻' : '我方先守'}
                      </span>
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={handleResetRecommendedAgents}
                className="flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-bold text-slate-200 hover:bg-white/10"
              >
                <Sparkles className="h-3.5 w-3.5 text-amber-300" />
                <span>本图一键绝活推荐</span>
              </button>
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
              {/* Left: User 5 Starting Players */}
              <div className="space-y-2 lg:col-span-4">
                <div className="flex items-center justify-between rounded-lg border border-white/10 bg-[#10161F] px-3 py-2">
                  <div className="flex items-center gap-2">
                    <Users className="h-4 w-4 text-[#FF4655]" />
                    <span className="text-xs font-black text-white">
                      {userTeam.shortName} 首发五人 · 点击切换选人位
                    </span>
                  </div>
                  <span className="font-mono text-[10px] text-slate-400">
                    {MAPS_BY_ID[activeDraftMapId].nameZh}
                  </span>
                </div>

                {userTeam.roster.map((player, idx) => {
                  const chosenId = userAgentMap[player.id] ?? 'jett';
                  const chosenAgent = AGENTS_BY_ID[chosenId];
                  const fit = evaluatePlayerAgentFit(
                    player,
                    chosenId,
                    activeDraftMapId,
                  );
                  const isSelected = idx === selectedSlotIdx;

                  return (
                    <button
                      key={player.id}
                      type="button"
                      onClick={() => setSelectedSlotIdx(idx)}
                      data-testid={`draft-player-slot-${idx}`}
                      className={`w-full rounded-xl border p-3 text-left transition ${
                        isSelected
                          ? 'border-[#00E5CC] bg-[#13202B] shadow-[0_0_16px_rgba(0,229,204,0.2)]'
                          : 'border-white/10 bg-[#0E141E] hover:border-white/25'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5">
                          <div
                            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border font-mono text-[10px] font-black text-white"
                            style={{
                              borderColor: chosenAgent?.color ?? '#00E5CC',
                              backgroundColor: `${chosenAgent?.color ?? '#00E5CC'}26`,
                            }}
                          >
                            {chosenAgent?.name.slice(0, 3).toUpperCase()}
                          </div>
                          <div>
                            <div className="flex items-center gap-1.5">
                              <span className="text-sm font-black text-white">
                                {player.handle}
                              </span>
                              <span className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[9px] text-slate-300">
                                {player.role}
                              </span>
                            </div>
                            <div className="text-[11px] font-bold text-[#00E5CC]">
                              {chosenAgent?.nameZh} · {chosenAgent?.name}
                            </div>
                          </div>
                        </div>

                        <span
                          className={`rounded-md border px-2 py-0.5 font-mono text-[10px] font-black ${
                            fit.isSignature
                              ? 'border-amber-400/60 bg-amber-400/20 text-amber-200'
                              : fit.inPool
                                ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-300'
                                : 'border-rose-400/60 bg-rose-500/20 text-rose-200'
                          }`}
                        >
                          {fit.badgeText}
                        </span>
                      </div>

                      {/* Player's Agent Pool Highlight */}
                      <div className="mt-2 flex flex-wrap items-center gap-1 text-[10px]">
                        <span className="text-slate-500">绝活池：</span>
                        {player.agentPool.map((poolAgId, pRank) => {
                          const ag = AGENTS_BY_ID[poolAgId];
                          const active = chosenId === poolAgId;
                          return (
                            <span
                              key={`${player.id}-pool-${poolAgId}`}
                              className={`rounded px-1.5 py-0.5 font-medium ${
                                active
                                  ? 'bg-[#00E5CC] font-black text-[#080C12]'
                                  : pRank === 0
                                    ? 'border border-amber-400/40 bg-amber-400/10 text-amber-200'
                                    : 'bg-white/5 text-slate-300'
                              }`}
                            >
                              {ag?.nameZh ?? poolAgId}
                            </span>
                          );
                        })}
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Center: 20-Agent Roster Selector */}
              <div className="space-y-3 rounded-xl border border-white/10 bg-[#0F151F] p-4 lg:col-span-5">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2.5">
                  <div>
                    <div className="text-xs font-black text-white">
                      为 <span className="text-[#00E5CC]">{selectedPlayer.handle}</span>{' '}
                      指派特工（共 {AGENTS.length} 名）
                    </div>
                    <div className="text-[10px] text-slate-400">
                      金色星标为选手擅长绝活池；若选队友已用特工将自动互换
                    </div>
                  </div>
                </div>

                {/* Role Filter Pills */}
                <div className="flex flex-wrap gap-1.5">
                  {(['ALL', 'Duelist', 'Initiator', 'Controller', 'Sentinel'] as const).map(
                    (role) => (
                      <button
                        key={`filter-${role}`}
                        type="button"
                        onClick={() => setRoleFilter(role)}
                        className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${
                          roleFilter === role
                            ? 'bg-[#FF4655] text-white'
                            : 'border border-white/10 bg-black/35 text-slate-300 hover:text-white'
                        }`}
                      >
                        {role === 'ALL' ? `全部 (${AGENTS.length})` : ROLE_SHORT_ZH[role]}
                      </button>
                    ),
                  )}
                </div>

                {/* 20-Agent Grid */}
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {filteredAgents.map((agent) => {
                    const isCurrent = selectedPlayerAgentId === agent.id;
                    const teammateHolder = userTeam.roster.find(
                      (p) =>
                        p.id !== selectedPlayer.id && userAgentMap[p.id] === agent.id,
                    );
                    const poolRank = selectedPlayer.agentPool.indexOf(agent.id);
                    const isInPool = poolRank !== -1;
                    const isMeta = MAP_META_AGENTS[activeDraftMapId].includes(agent.id);

                    return (
                      <button
                        key={agent.id}
                        type="button"
                        onClick={() => handleAssignAgent(agent.id)}
                        data-testid={`agent-pick-${agent.id}`}
                        className={`relative flex flex-col justify-between rounded-xl border p-2.5 text-left transition ${
                          isCurrent
                            ? 'border-[#00E5CC] bg-[#00E5CC]/18 shadow-[0_0_14px_rgba(0,229,204,0.25)]'
                            : isInPool
                              ? 'border-amber-400/45 bg-amber-400/8 hover:border-amber-300'
                              : 'border-white/10 bg-black/35 hover:border-white/25'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span
                            className="inline-block h-2.5 w-2.5 rounded-full"
                            style={{ backgroundColor: agent.color }}
                          />
                          {isInPool && (
                            <span className="rounded bg-amber-400/20 px-1 font-mono text-[8px] font-black text-amber-200">
                              {poolRank === 0 ? '★绝活' : '擅长'}
                            </span>
                          )}
                          {!isInPool && isMeta && (
                            <span className="rounded bg-sky-500/20 px-1 font-mono text-[8px] font-bold text-sky-300">
                              Meta
                            </span>
                          )}
                        </div>
                        <div className="mt-1.5">
                          <div className="text-xs font-black text-white">
                            {agent.nameZh}
                          </div>
                          <div className="text-[9px] text-slate-400">
                            {ROLE_SHORT_ZH[agent.role]}
                          </div>
                        </div>
                        {teammateHolder && (
                          <div className="mt-1 truncate font-mono text-[8px] text-slate-400">
                            换:{teammateHolder.handle}
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Right: Synergy Diagnostic Bar & AI Lineup & Launch */}
              <div className="space-y-3 lg:col-span-3">
                {/* Team Synergy Diagnostic */}
                <div
                  data-testid="comp-synergy-diagnostic"
                  className="rounded-xl border border-white/15 bg-[#0F1622] p-4 shadow-xl"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[10px] font-black tracking-wider text-[#00E5CC] uppercase">
                      阵容协同诊断 · SYNERGY
                    </span>
                    <span
                      className={`font-mono text-lg font-black tabular-nums ${
                        compDiag.score >= 85
                          ? 'text-emerald-400'
                          : compDiag.score >= 72
                            ? 'text-amber-300'
                            : 'text-rose-400'
                      }`}
                    >
                      {compDiag.score}分
                    </span>
                  </div>
                  <div className="mt-1 text-xs font-bold text-white">
                    {compDiag.summaryZh}
                  </div>

                  {/* 4-Role Matrix */}
                  <div className="mt-3 grid grid-cols-2 gap-1.5">
                    {(
                      ['Duelist', 'Initiator', 'Controller', 'Sentinel'] as AgentRole[]
                    ).map((role) => {
                      const count = compDiag.roleCounts[role];
                      return (
                        <div
                          key={`diag-role-${role}`}
                          className={`flex items-center justify-between rounded-lg border px-2 py-1.5 text-[10px] font-bold ${
                            count > 0
                              ? 'border-emerald-400/35 bg-emerald-500/12 text-emerald-200'
                              : 'border-rose-400/45 bg-rose-500/15 text-rose-200'
                          }`}
                        >
                          <span>{ROLE_LABELS_ZH[role].split(' ')[0]}</span>
                          <span className="flex items-center gap-1 font-mono">
                            {count > 0 ? (
                              <>
                                <Check className="h-3 w-3" />
                                {count}
                              </>
                            ) : (
                              '缺'
                            )}
                          </span>
                        </div>
                      );
                    })}
                  </div>

                  {/* Warnings */}
                  {compDiag.warnings.length > 0 && (
                    <div className="mt-3 space-y-1.5">
                      {compDiag.warnings.map((w, idx) => (
                        <div
                          key={`warn-${idx}`}
                          className="flex items-start gap-1.5 rounded-lg border border-rose-400/35 bg-rose-500/12 p-2 text-[11px] text-rose-200"
                        >
                          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-400" />
                          <span>{w}</span>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Highlights */}
                  {compDiag.highlights.length > 0 && (
                    <div className="mt-3 space-y-1">
                      {compDiag.highlights.map((h, idx) => (
                        <div
                          key={`hl-${idx}`}
                          className="flex items-start gap-1.5 text-[11px] text-slate-300"
                        >
                          <CheckCircle2 className="mt-0.5 h-3 w-3 shrink-0 text-[#00E5CC]" />
                          <span>{h}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* AI Opponent Smart Draft Preview */}
                <div className="rounded-xl border border-white/10 bg-[#0D131D] p-3.5">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[10px] font-bold text-slate-400 uppercase">
                      对手锁阵 · {aiTeam.shortName}
                    </span>
                    <span className="flex items-center gap-1 text-[10px] text-amber-300">
                      <Flame className="h-3 w-3" />
                      Meta + 绝活锁阵
                    </span>
                  </div>
                  <div className="mt-2 space-y-1.5">
                    {aiTeam.roster.map((p) => {
                      const ag = AGENTS_BY_ID[aiAgentMap[p.id] ?? 'jett'];
                      return (
                        <div
                          key={`ai-draft-${p.id}`}
                          className="flex items-center justify-between rounded-lg bg-black/35 px-2.5 py-1.5 text-xs"
                        >
                          <span className="font-bold text-slate-200">{p.handle}</span>
                          <span className="font-semibold text-[#00E5CC]">
                            {ag?.nameZh ?? p.agentPool[0]}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Lock Roster & Enter Live Match */}
                <button
                  type="button"
                  onClick={handleLockAndLaunch}
                  data-testid="lock-draft-enter-live-btn"
                  className="flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-[#FF4655] to-[#00E5CC] px-5 py-3.5 text-sm font-black text-white shadow-xl transition hover:brightness-110"
                >
                  <Radio className="h-4 w-4" />
                  <span>锁定阵容 · 进入 VCT 直播间</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
