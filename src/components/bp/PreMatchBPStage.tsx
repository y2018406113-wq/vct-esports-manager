import { canLeaveDraft } from './canLeaveDraft';
export { canLeaveDraft };
import { managedByCoach } from '../../store/coachOffice';
import { VCT_MAP_META, vctComposition } from '../../data/vctMapMeta';
import { adaptVctLineup, bansFromVeto, exactVctLineup } from '../../engine/BPEngine';
import { useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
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
  MAPS_BY_ID,
  MAP_SIDE_BIAS,
} from '../../data';
import {
  MAP_META_AGENTS,
  applyBPVetoAction,
  autoCompleteBPVeto,
  buildAutoMatchDrafts,
  SCOUTED_BAN_HINT,
  buildBPSteps,
  createInitialBPVetoState,
  diagnoseTeamComposition,
  draftMapLineup,
  draftWithMapAgentPreset,
  evaluatePlayerAgentFit,
  recommendMapAgents,
  stepAIIfNeeded,
  type BPVetoSessionState,
} from '../../engine';
import type {
  AgentRole,
  CoachMapNote,
  MapId,
  MatchMapDraftConfig,
  MatchPreparation,
  ScheduleMatch,
  TacticalStance,
  Team,
  TeamSide,
  TeamTacticCommand,
} from '../../types';
import { hasUpperFinalist } from '../../store/tournamentEngine';
import { registeredPlayers } from '../../store/playerRegions';
import { presetPoolConflicts } from '../../data/mapAgentPresets';
import { getActiveStageMatches, liveMatchScope, useCareerStore } from '../../store/useCareerStore';
import { MatchRecovery } from '../broadcast/MatchErrorBoundary';
import { defaultFive, hasMapRotation, legalMapLineup, lineupField, resolveMapTeam, validDraftAgents } from '../../engine/MapLineups';
import { MapRosterEditor } from './MapRosterEditor';
import { RivalryEntry } from '../reports/ChronicleEntry';
import { LAB_CALLS, labIntel, legalLabAdoption, type LabArm } from '../../store/scrimLab';
import { packPreparation, preparationKey, restorePreparation } from './preparation';
import { BenchRotation } from '../lobby/BenchRotation';
import { LineupCohesion } from '../lobby/LineupCohesion';
import { TeamBadge } from '../lobby/TeamBadge';
import { OpeningPlan, OpponentFile, ScoutBrief } from './ScoutBrief';
import { VetoBoard } from './VetoBoard';
import './Matchdesk.css';

export interface PreMatchBPResult {
  bansBySide?: import('../../types').SeriesMapBans;
  mapOrder: MapId[];
  mapDrafts: MatchMapDraftConfig[];
  controlledSide: TeamSide;
  coachNotes: CoachMapNote[];
}

export interface PreMatchBPStageProps {
  matchId: string;
  isCareerMatch?: boolean;
  teamA: Team;
  teamB: Team;
  bestOf: 1 | 3 | 5;
  userSide?: TeamSide;
  mapPool?: readonly MapId[];
  upperBracketAdvantageTeamA?: boolean;
  onComplete: (result: PreMatchBPResult) => void;
  onQuickPrepared?: (draft:MatchPreparation)=>boolean;
  onCancel?: () => void;
  onDraftChange?: (dirty: boolean) => void;
  onLineupChange?: (team: Team) => void;
  preparationSlot?: {
    scope: string;
    fixture?: ScheduleMatch;
    firstBan?: TeamSide;
    scout?: import('../../engine/BPEngine').BpScoutTarget;
    draft?: MatchPreparation;
    save: (scope: string, draft?: MatchPreparation) => Promise<boolean>;
  };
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

import { mapAdvisor, squadRead } from '../../store/smartAdvisor';
import { careerBpScouting } from '../../store/bpScouting';
import { bestSkirmishPlayer } from '../../engine/Skirmish';

export function PreMatchBPStage(props:PreMatchBPStageProps){
  const required=useCareerStore(s=>props.isCareerMatch&&!props.preparationSlot&&s.historical?.format==='cups-2027'&&s.phase==='KICKOFF');
  const result=useCareerStore(s=>required?Object.values(s.kickoffBrackets??{}).flat().find(m=>m.id===props.matchId)?.skirmish:undefined);
  const lock=useCareerStore(s=>s.lockSkirmish);
  const own=props.userSide==='B'?props.teamB:props.teamA;
  const [selected,setSelected]=useState('');
  if(required&&!result)return <section className="mx-auto max-w-lg space-y-4 rounded-board border border-line bg-panel p-4" aria-label="Skirmish 1v1 选边">
    <h2 className="text-lg font-black text-ink">Skirmish 1v1 · 抢 5 选边</h2>
    <p className="text-sm text-copy">派出一名首发，先抢到 5 分的队伍获得 BP 先手。结果锁定后不可重抽。</p>
    <label className="block text-sm">出战选手<select className="block w-full rounded-control bg-raised p-2" value={selected} onChange={e=>setSelected(e.target.value)}>
      <option value="">自动派出枪法最高选手（{bestSkirmishPlayer(own)?.handle}）</option>
      {own.roster.map(p=><option key={p.id} value={p.id}>{p.handle} · 枪法 {p.aim}</option>)}
    </select></label>
    <button type="button" className="circuit-cta min-h-11 px-4" data-testid="skirmish-start" onClick={()=>lock(props.matchId,selected||undefined)}>开始 1v1（抢 5）</button>
    {props.onCancel&&<button type="button" className="circuit-link" onClick={props.onCancel}>返回赛程</button>}
  </section>;
  return <>{required&&result&&<p className="m-2 rounded-board border border-good/30 bg-panel p-2 text-sm">Skirmish · {result.a[1]} {result.score[0]}:{result.score[1]} {result.b[1]} · {result.winner==='A'?props.teamA.shortName:props.teamB.shortName} 获得 BP 先手</p>}
    <PreMatchBPStageInner {...props}/></>;
}

function PreMatchBPStageInner({
  matchId,
  isCareerMatch = false,
  teamA,
  teamB,
  bestOf,
  userSide = 'A',
  mapPool,
  upperBracketAdvantageTeamA = false,
  onComplete,
  onQuickPrepared,
  onCancel,
  onDraftChange,
  onLineupChange,
  preparationSlot,
}: PreMatchBPStageProps) {
  const {fail}=useContext(MatchRecovery);
  const guard=(action:()=>void)=>()=>{try {action();} catch(error){fail(error);}};
  const separateFixture = preparationSlot?.fixture;
  const games = useMemo(() => separateFixture ? [separateFixture] : preparationSlot ? [] : getActiveStageMatches(useCareerStore.getState()), [matchId, separateFixture, !!preparationSlot]);
  const fixture = separateFixture ?? (isCareerMatch ? games.find(game => game.id === matchId) : undefined);
  const upperFinal = !fixture?.skirmish && bestOf === 5 && (fixture && !separateFixture ? hasUpperFinalist(fixture, games) : upperBracketAdvantageTeamA);
  const [session,setSession] = useState(() => {
    const initial = createInitialBPVetoState({
      bestOf,
      teamA,
      teamB,
      userSide,
      mapPool,
      upperBracketAdvantageTeamA: fixture?.skirmish?false:bestOf === 5 ? upperFinal : upperBracketAdvantageTeamA,
      vetoFirstSide:preparationSlot?.firstBan ?? fixture?.skirmish?.winner,
    });
    const career = useCareerStore.getState();
    if(preparationSlot?.scout)initial.scoutTarget=preparationSlot.scout;
    if(fixture&&career.activeSlotId) {
      initial.scoutTarget=careerBpScouting(career,userSide==='A'?teamA:teamB,
        userSide==='A'?teamB:teamA,userSide,initial.availableMaps);
    }
    const scope = preparationSlot?.scope ?? liveMatchScope(career);
    // Use the original fixture flag in the key, including pre-2.3.1 four-team playoff saves.
    const signature = preparationKey({ ...initial, upperBracketAdvantageTeamA },
      preparationSlot ? 'CHALLENGERS' : career.phase, separateFixture?.round ?? (preparationSlot ? 1 : career.currentWeek));
    const saved = preparationSlot ? preparationSlot.draft : isCareerMatch && career.activeSlotId ? career.preparation : undefined;
    const restored = restorePreparation(initial, scope, matchId, signature, saved, upperBracketAdvantageTeamA);
    return { initial, scope, signature, restored };
  });
  const [veto, setVeto] = useState(session.restored?.veto ?? session.initial);

  const [stageMode, setStageMode] = useState<'VETO' | 'AGENT_DRAFT'>(veto.completed ? 'AGENT_DRAFT' : 'VETO');
  const [draftsByMapIndex, setDraftsByMapIndex] = useState<MatchPreparation['drafts']>(session.restored?.drafts ?? {});
  const [activeDraftMapIdx, setActiveDraftMapIdx] = useState(session.restored?.activeMap ?? 0);
  const [selectedSlotIdx, setSelectedSlotIdx] = useState(0);
  const [quickError,setQuickError] = useState(false);
  const [roleFilter, setRoleFilter] = useState<AgentRole | 'ALL'>('ALL');
  const [presetStatus, setPresetStatus] = useState<{ map: MapId; text: string; pending?: boolean; error?: boolean }>();
  const [trail, setTrail] = useState<BPVetoSessionState[]>(session.restored?.trail ?? []);
  const [openings, setOpenings] = useState<Partial<Record<MapId, TeamTacticCommand>>>(session.restored?.openings ?? {});

  const scoreOnly = mapPool?.filter(id => MAPS_BY_ID[id].scoreOnly) ?? [];
  const dirty = trail.length > 0;
  const canSave = (isCareerMatch || !!preparationSlot) && session.scope !== 'preview' && (fixture ? fixture.status === 'PENDING' : !!preparationSlot);
  const draft = useMemo(() => dirty && canSave ? packPreparation(session.scope, matchId, session.signature,
    veto, trail, draftsByMapIndex, openings, activeDraftMapIdx) : undefined,
  [session, matchId, dirty, canSave, veto, trail, draftsByMapIndex, openings, activeDraftMapIdx]);
  const previous = useRef(draft);
  const [saved, setSaved] = useState(draft);
  const [saveError, setSaveError] = useState(false);
  const saveSeparateDraft = preparationSlot?.save;
  const unsaved = dirty && (!canSave || saved !== draft || saveError);
  useEffect(() => {
    if (!canSave || previous.current === draft ||
      (veto.completed && Object.keys(draftsByMapIndex).length !== bestOf)) return;
    previous.current = draft;
    let current = true;
    setSaveError(false);
    const write = saveSeparateDraft ? saveSeparateDraft(session.scope, draft)
      : useCareerStore.getState().savePreparation(matchId, session.scope, draft);
    void write
      .then(ok => { if (current) { if (ok) setSaved(draft); else setSaveError(true); } })
      .catch(() => { if (current) setSaveError(true); });
    return () => { current = false; };
  }, [canSave, draft, matchId, session, veto.completed, bestOf, draftsByMapIndex, saveSeparateDraft]);
  useEffect(() => {
    if (!unsaved) return;
    onDraftChange?.(true);
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = true; };
    window.addEventListener('beforeunload', warn);
    return () => {
      onDraftChange?.(false);
      window.removeEventListener('beforeunload', warn);
    };
  }, [unsaved, onDraftChange]);

  const twoBans = upperFinal && veto.steps[1]?.actor === 'A';
  const firstPick = veto.steps[2]!.actor;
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
      const seeded: MatchPreparation['drafts'] = {};
      veto.pickedMaps.forEach((entry, idx) => {
        seeded[idx] = {
          teamAAgents: draftMapLineup(teamA, entry.mapId),
          teamBAgents: draftMapLineup(teamB, entry.mapId),
        };
      });
      return seeded;
    });
    setStageMode('AGENT_DRAFT');
  }, [veto.completed, veto.pickedMaps, teamA, teamB]);

  const notesFor = (bp: BPVetoSessionState): CoachMapNote[] =>
    bp.pickedMaps.map(({ mapId, pickedBy }) => ({
      mapId, pickedBy, side: userSide, orders: [],
      opening: MAPS_BY_ID[mapId].scoreOnly ? undefined : openings[mapId],
    }));

  function confirmTemporaryAgents(maps: MatchMapDraftConfig[]) {
    const original = userSide === 'A' ? teamA : teamB;
    const conflicts = maps.flatMap(row => {
      const team=resolveMapTeam(original,row[lineupField(userSide)]);
      const players = presetPoolConflicts(team, row.mapId, (userSide === 'A' ? row.teamAAgents : row.teamBAgents) ?? {});
      return players.length ? [MAPS_BY_ID[row.mapId].nameZh + '：' + players.map(p => p.handle).join('、')] : [];
    });
    return !conflicts.length || window.confirm(conflicts.join('；') + ' 的熟练英雄已被队友占用。确认临时补位进场？取消可手动改选，预设不变。');
  }

  const delegated=useCareerStore(s=>isCareerMatch&&managedByCoach(s,'bp'));
  const [manualOverride,setManualOverride]=useState(false);
  const handleQuickAutoBP = () => {
    const completedVeto = autoCompleteBPVeto(veto);
    const mapDrafts = buildAutoMatchDrafts(completedVeto,delegated&&!manualOverride&&!separateFixture&&!useCareerStore.getState().transferMarket.loan?userSide:undefined);
    if (!confirmTemporaryAgents(mapDrafts)) {
      setTrail([...trail, veto]);
      setVeto(completedVeto);
      return;
    }
    onComplete({
      mapOrder: mapDrafts.map((d) => d.mapId),
      mapDrafts,
      controlledSide: userSide,
      coachNotes: notesFor(completedVeto),
      bansBySide:bansFromVeto(completedVeto.vetoLog),
    });
  };

  useEffect(()=>{
    if(!delegated||manualOverride||session.restored||trail.length||veto.completed)return;
    // Brief review window so the manager can take over before a fresh draft starts.
    const timer=window.setTimeout(handleQuickAutoBP,900);
    return ()=>window.clearTimeout(timer);
    // handleQuickAutoBP intentionally tracks the current veto and explicit override.
  },[delegated,manualOverride,session.restored,trail.length,veto,teamA,teamB]);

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
    setTrail([...trail, veto]);
    setVeto(applyBPVetoAction(veto, { mapId }));
  };

  const handleSelectSideAction = (stance: TacticalStance) => {
    if (!currentStep || !isUserTurn || currentStep.kind !== 'SIDE') return;
    setTrail([...trail, veto]);
    setVeto(applyBPVetoAction(veto, { stance }));
  };

  const baseUserTeam = userSide === 'A' ? teamA : teamB;
  const aiTeam = userSide === 'A' ? teamB : teamA;

  // Keep undo/restart and quick-launch on the same five as the live match.
  const syncRotation = (team: Team) => {
    const current = useCareerStore.getState();
    const withTeam = (bp: BPVetoSessionState) => ({...bp, [userSide==='A'?'teamA':'teamB']:team});
    const initial = withTeam(session.initial);
    const signature = preparationKey({...initial,upperBracketAdvantageTeamA},current.phase,current.currentWeek);
    setSession({...session,initial,signature});
    setVeto(withTeam);
    setTrail(steps=>steps.map(withTeam));
    if (current.preparation) setDraftsByMapIndex(current.preparation.drafts);
    onLineupChange?.(team);
  };

  const activeDraftEntry = veto.pickedMaps[activeDraftMapIdx];
  const activeDraftMapId: MapId = activeDraftEntry?.mapId ?? 'abyss';
  const activeDraftRow = useMemo(() => draftsByMapIndex[activeDraftMapIdx] ?? (stageMode === 'AGENT_DRAFT' ? {
    teamAAgents: draftMapLineup(teamA, activeDraftMapId),
    teamBAgents: draftMapLineup(teamB, activeDraftMapId),
  } : {teamAAgents:{},teamBAgents:{}}), [draftsByMapIndex,activeDraftMapIdx,stageMode,teamA,teamB,activeDraftMapId]);
  const userTeam=resolveMapTeam(baseUserTeam,activeDraftRow[lineupField(userSide)]);
  const rotation=Object.values(draftsByMapIndex).some(hasMapRotation);
  const userAgentMap =
    userSide === 'A' ? activeDraftRow.teamAAgents : activeDraftRow.teamBAgents;
  const aiAgentMap =
    userSide === 'A' ? activeDraftRow.teamBAgents : activeDraftRow.teamAAgents;

  const managed = useCareerStore(s => !preparationSlot && s.userTeamId === baseUserTeam.id ? s.teams[baseUserTeam.id] : undefined);
  const rosterLocked = useCareerStore(s=>!!s.transferMarket.loan || !!s.activeLiveMatch ||
    registeredPlayers(baseUserTeam,s.youthAcademy.reserves.map(r=>r.player)).length>7);
  const canRotate = canSave && isCareerMatch && !separateFixture && !rosterLocked && !!managed;
  const advisorVisible=useCareerStore(s=>!s.coachOffice?.hidden && Boolean(s.activeSlotId) && (isCareerMatch || !!separateFixture));
  const opponent=userSide==='A'?teamB:teamA;
  const adviceTeam=canRotate?baseUserTeam:userTeam;
  const advice=useMemo(()=>advisorVisible&&activeDraftEntry&&stageMode==='AGENT_DRAFT'
    ?mapAdvisor(adviceTeam,opponent,activeDraftMapId,activeDraftEntry.startingAttackSide===userSide,canRotate):undefined,
    [advisorVisible,adviceTeam,opponent,activeDraftEntry,activeDraftMapId,stageMode,userSide,canRotate]);
  function applyAdvisor(){
    if(!advice?.suggested||!activeDraftEntry||stageMode!=='AGENT_DRAFT')return;
    const field=lineupField(userSide), agentField=userSide==='A'?'teamAAgents':'teamBAgents';
    const ids=canRotate?advice.ids:activeDraftRow[field];
    if(ids&&!legalMapLineup(baseUserTeam,ids))return;
    const selected=resolveMapTeam(baseUserTeam,ids);
    if(!validDraftAgents(selected,advice.agents))return;
    setDraftsByMapIndex(prev=>{
      const row={...(prev[activeDraftMapIdx]??activeDraftRow),[agentField]:advice.agents};
      if(ids)row[field]=ids;else delete row[field];
      return {...prev,[activeDraftMapIdx]:row};
    });
    setOpenings(prev=>({...prev,[activeDraftMapId]:advice.opening}));
  }
  const labState=useCareerStore(s=>s.scrimQuota.lab);
  const freshLab=(isCareerMatch||!!separateFixture)&&labState ? labIntel(labState,useCareerStore.getState(),baseUserTeam,opponent,
    fixture?.id,activeDraftEntry?.mapId) : undefined;
  function useLabArm(a:LabArm){
    if(!activeDraftEntry||!freshLab||stageMode!=='AGENT_DRAFT')return;
    const next=legalLabAdoption(baseUserTeam,a);
    if(!next||next.ids&&!canRotate)return;
    const field=lineupField(userSide), agentField=userSide==='A'?'teamAAgents':'teamBAgents';
    setDraftsByMapIndex(prev=>{
      const row={...(prev[activeDraftMapIdx]??activeDraftRow),[agentField]:next.agents};
      if(next.ids)row[field]=next.ids;else delete row[field];
      return {...prev,[activeDraftMapIdx]:row};
    });
    // An attack-only call must not get applied to a defensive pistol opening.
    const matchesSide=(freshLab.start==='attack')===(activeDraftEntry.startingAttackSide===userSide);
    if(matchesSide)setOpenings(prev=>({...prev,[activeDraftMapId]:next.call}));
  }
  function changeMapRoster(ids?:string[]) {
    if (!canRotate || !activeDraftEntry || (ids && !legalMapLineup(baseUserTeam,ids))) return;
    const field=lineupField(userSide);
    const agentField=userSide==='A'?'teamAAgents':'teamBAgents';
    setDraftsByMapIndex(prev=>{
      const next={...(prev[activeDraftMapIdx]??activeDraftRow)};
      const mapTeam=resolveMapTeam(baseUserTeam,ids);
      if (mapTeam===baseUserTeam) delete next[field];
      else next[field]=ids;
      const recommended=draftMapLineup(mapTeam,activeDraftMapId);
      const previous=next[agentField];
      const agents:Record<string,string>={};
      if (ids) for (const p of mapTeam.roster) if (previous[p.id]) agents[p.id]=previous[p.id]!;
      const taken=new Set(Object.values(agents));
      for (const p of mapTeam.roster) if (!agents[p.id]) {
        const best=[recommended[p.id],...p.agentPool,...AGENTS.map(agent=>agent.id)]
          .find(id=>id && Object.prototype.hasOwnProperty.call(AGENTS_BY_ID,id) && !taken.has(id));
        if (!best) return prev;
        agents[p.id]=best;
        taken.add(best);
      }
      return validDraftAgents(mapTeam,agents) ? {...prev,[activeDraftMapIdx]:{...next,[agentField]:agents}} : prev;
    });
  }
  const savedForMap = stageMode === 'AGENT_DRAFT' && managed && userTeam===baseUserTeam
    ? draftWithMapAgentPreset(managed, activeDraftMapId) : undefined;
  const unmet = savedForMap && managed ? presetPoolConflicts(managed, activeDraftMapId, userAgentMap) : [];
  const presetApplied = !!savedForMap && userTeam.roster.every(p => savedForMap[p.id] === userAgentMap[p.id]);
  // A preview of our current five can set club defaults without saving a preview match.
  const canSavePreset = session.scope !== 'preview' && !!managed && !!activeDraftEntry && userTeam.roster.length === 5 &&
    managed.roster.length === 5 && userTeam.roster.every(p => managed.roster.some(q => q.id === p.id));
  const feedback = presetStatus?.map === activeDraftMapId ? presetStatus : undefined;
  async function saveDraftAsPreset() {
    if (!canSavePreset || presetStatus?.pending) return;
    const unfamiliar = userTeam.roster.filter(p => !p.agentPool.includes(userAgentMap[p.id] ?? ''));
    if (unfamiliar.length && !window.confirm(unfamiliar.map(p => p.handle).join('、') + ' 当前选的是非熟练英雄。确认写入默认阵容？')) return;
    const map = activeDraftMapId;
    setPresetStatus({ map, text: '保存中…', pending: true });
    const ok = await useCareerStore.getState().saveMapAgentPreset(session.scope, userTeam.id, map, userAgentMap).catch(() => false);
    setPresetStatus({ map, text: ok ? '该图默认阵容已保存' : '未能保存，请核对首发名单或本机存储。', error: !ok });
  }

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
          ...curRow,
          teamAAgents: userSide === 'A' ? curMap : curRow.teamAAgents,
          teamBAgents: userSide === 'B' ? curMap : curRow.teamBAgents,
        },
      };
    });
  };

  const handleResetRecommendedAgents = () => {
    if (!proRecommendation || !validDraftAgents(userTeam,proRecommendation.agents)) return;
    const rec=proRecommendation.agents;
    setDraftsByMapIndex((prev) => {
      const curRow = prev[activeDraftMapIdx] ?? activeDraftRow;
      return {
        ...prev,
        [activeDraftMapIdx]: {
          ...curRow,
          teamAAgents: userSide === 'A' ? rec : curRow.teamAAgents,
          teamBAgents: userSide === 'B' ? rec : curRow.teamBAgents,
        },
      };
    });
  };

  const handleLockAndLaunch = () => {
    const mapDrafts: MatchMapDraftConfig[] = veto.pickedMaps.map((entry, idx) => {
      const row = draftsByMapIndex[idx] ?? {
        teamAAgents: draftMapLineup(teamA, entry.mapId),
        teamBAgents: draftMapLineup(teamB, entry.mapId),
      };
      return {
        mapId: entry.mapId,
        startingAttackSide: entry.startingAttackSide ?? 'A',
        ...row,
      };
    });
    if (!confirmTemporaryAgents(mapDrafts)) return;
    onComplete({
      mapOrder: mapDrafts.map((d) => d.mapId),
      mapDrafts,
      controlledSide: userSide,
      coachNotes: notesFor(veto),
      bansBySide:bansFromVeto(veto.vetoLog),
    });
  };

  const userSelectedAgentIds = userTeam.roster.map(
    (p) => userAgentMap[p.id] ?? 'jett',
  );
  const compDiag = useMemo(
    () => diagnoseTeamComposition(userSelectedAgentIds, activeDraftMapId),
    [userSelectedAgentIds, activeDraftMapId],
  );

  const proMeta = vctComposition(userSelectedAgentIds, activeDraftMapId);
  const proSetups = VCT_MAP_META[activeDraftMapId].setups;
  const proRecommendation = useMemo(()=>{
    if(userTeam.roster.length!==5)return;
    const anchor=adaptVctLineup(userTeam,activeDraftMapId,recommendMapAgents(userTeam,activeDraftMapId),true);
    const setup=advice?.suggested?.setup.name??vctComposition(Object.values(anchor),activeDraftMapId).setup;
    return exactVctLineup(userTeam,activeDraftMapId,setup);
  },[userTeam,activeDraftMapId,advice]);

  const filteredAgents = useMemo(
    () =>
      roleFilter === 'ALL'
        ? AGENTS
        : AGENTS.filter((a) => a.role === roleFilter),
    [roleFilter],
  );


  const scoreOnlyDraft = veto.completed && veto.pickedMaps.every(({ mapId }) => MAPS_BY_ID[mapId].scoreOnly);
  const draftMode = stageMode === 'AGENT_DRAFT';
  const decisionRef = useRef<HTMLDivElement>(null);
  const deskRef = useRef<HTMLDivElement>(null);
  const previousStep = useRef({ stageMode, index: veto.currentStepIndex });

  // A hand-picked map can be several screens below the next decision. Restore the
  // coach's place only after a transition, never on initial load or while browsing elsewhere.
  useEffect(() => {
    const previous = previousStep.current;
    previousStep.current = { stageMode, index: veto.currentStepIndex };
    if (previous.stageMode === stageMode && previous.index === veto.currentStepIndex) return;
    if (!draftMode && !isUserTurn && !veto.completed) return;
    if (document.activeElement !== document.body && !deskRef.current?.contains(document.activeElement)) return;
    const section = decisionRef.current;
    if (!section) return;
    if (section.getBoundingClientRect().top < 60) section.scrollIntoView({ block: 'start' });
    section.focus({ preventScroll: true });
  }, [draftMode, stageMode, isUserTurn, veto.currentStepIndex, veto.completed]);

  return (
    <div ref={deskRef} className="mdm-desk broadcast-grid-bg min-h-[calc(100vh-52px)]"
      data-testid="pre-match-bp-stage">
      <div className="mx-auto max-w-[1400px]">
        {veto.scoutTarget&&<p className="circuit-panel mb-3 p-3 text-sm text-warn" data-testid="bp-scouted-ban-hint">
          {SCOUTED_BAN_HINT} · {veto.scoutTarget.maps.map(id=>MAPS_BY_ID[id].nameZh).join('、')}
        </p>}
        {advisorVisible&&!draftMode&&<section className="circuit-panel mb-3 p-3" data-testid="advisor-opponent">
          <p className="circuit-eyebrow">俱乐部秘书 · 对阵预览</p>
          <p className="text-sm text-copy">对手 {opponent.shortName} · IGL {squadRead(opponent).igl} · 凝聚力 {squadRead(opponent).cohesion}%。完成选图后按图给出可采纳的建议。</p>
        </section>}
        {(isCareerMatch||!!separateFixture)&&<RivalryEntry home={baseUserTeam} foe={opponent}/>}
        <div className="mdm-banner">
          <div className="mdm-banner-row">
            <div className="mdm-matchup">
              {onCancel && (
                <button type="button" className="mdm-low" aria-label="返回"
                  onClick={() => { if (canLeaveDraft(unsaved)) onCancel(); }}>
                  <ArrowLeft size={17} /><span>返回</span>
                </button>
              )}
              <div className="mdm-team">
                <TeamBadge team={teamA} size="md" />
                <div>
                  <strong>{teamA.shortName}</strong>
                  {userSide === 'A' && <span>我方执教</span>}
                  <small>{teamA.name}</small>
                </div>
              </div>
              <div className="mdm-series">BO{bestOf}<span>VS</span></div>
              <div className="mdm-team">
                <TeamBadge team={teamB} size="md" />
                <div>
                  <strong>{teamB.shortName}</strong>
                  {userSide === 'B' && <span>我方执教</span>}
                  <small>{teamB.name}</small>
                </div>
              </div>
            </div>
            <div className="mdm-stage" role="group" aria-label="赛前备战阶段">
              <div>
                <button type="button" onClick={() => setStageMode('VETO')}
                  data-testid="bp-tab-veto" aria-pressed={!draftMode}>01 选图选边</button>
                <button type="button" disabled={!veto.completed} onClick={() => setStageMode('AGENT_DRAFT')}
                  data-testid="bp-tab-agent-draft" aria-pressed={draftMode}>
                  02 {scoreOnlyDraft ? '核对顺序' : '特工配阵'}
                </button>
              </div>
              <button type="button" onClick={guard(veto.completed ? handleLockAndLaunch : handleQuickAutoBP)}
                data-testid="quick-auto-bp-btn" className={veto.completed ? 'circuit-cta' : 'mdm-secondary'}>
                <Wand2 size={15} />
                <span>{veto.completed ? scoreOnlyDraft ? '前往比分模拟' : '按当前配阵进场' : '一键自动进场'}</span>
              </button>
            </div>
          </div>
          {delegated&&!manualOverride&&!session.restored&&<p className="flex flex-wrap items-center gap-2 px-3 text-sm text-good" role="status">
            主教练正在接管选图与特工配阵。<button type="button" className="circuit-link min-h-11" onClick={()=>setManualOverride(true)}>本场手动</button>
          </p>}
          {upperFinal && (
            <div className="mdm-final-veto" data-testid="bp-ub-advantage-badge">
              <strong><Crown size={15} />{teamA.shortName} · {twoBans ? '胜者组 2 Ban 优势' : '旧档 · 沿用已提交的禁图'}</strong>
              {twoBans && (
                <>
                  <div className="mdm-ban-pair" aria-label="胜者组连续禁图">
                    {[0, 1].map(n => {
                      const map = veto.bannedMaps[n];
                      return <span key={n} data-banned={!!map} aria-current={veto.currentStepIndex === n ? 'step' : undefined}>
                        <b>BAN {n + 1}</b>{map ? MAPS_BY_ID[map].nameZh : '待禁用'}
                      </span>;
                    })}
                  </div>
                  <span>双方轮选 4 图 · 余图决胜</span>
                  {veto.currentStepIndex === 0 && userSide === 'A' ? (
                    <div role="group" aria-label="胜者组选图顺序" className="mdm-pick-order">
                      {(['A', 'B'] as const).map(side =>
                        <button key={side} type="button" aria-pressed={firstPick === side}
                          onClick={() => setVeto({ ...veto, steps: buildBPSteps(5, true, side) })}>
                          {side === 'A' ? '我方先选图' : '我方后选图'}
                        </button>)}
                    </div>
                  ) : (
                    <span>{(firstPick === 'A' ? teamA : teamB).shortName} 先选图 · {(firstPick === 'A' ? teamB : teamA).shortName} 决胜图选边</span>
                  )}
                </>
              )}
            </div>
          )}
          <div className="mdm-series-row">
            {!draftMode && (
              <div className="mdm-ribbon">
                <span>对局顺序</span>
                {Array.from({ length: bestOf }).map((_, idx) => {
                  const entry = veto.pickedMaps[idx];
                  const map = entry ? MAPS_BY_ID[entry.mapId] : null;
                  const attack = entry?.startingAttackSide === 'A' ? teamA : entry?.startingAttackSide === 'B' ? teamB : null;
                  return (
                    <span key={idx} data-testid={`bp-series-slot-${idx}`} data-selected={!!entry}>
                      <b>G{idx + 1}</b>{map ? map.nameZh + (map.scoreOnly ? ' · 仅比分' : '') : '待定'}
                      {entry?.pickedBy === 'DECIDER' && <span className="text-warn">决胜图</span>}
                      {attack && <span>{attack.shortName} 先攻</span>}
                    </span>
                  );
                })}
              </div>
            )}
            {!dirty && canSave && <span>开始选图后自动保存本场备战</span>}
            {!canSave && <span>开赛前不存档，离开需重新备战</span>}
            {dirty && canSave && (
              <div className="mdm-save">
                <span role="status" data-testid="prep-status" className={saveError ? 'text-attack' : ''}>
                  {saveError ? '备战未能保存，离开前请检查本机存储。' : unsaved ? '正在保存备战…' :
                    '备战已保存 · 回到本场可继续'}
                </span>
                <button type="button" className="mdm-low" onClick={() => {
                  if (!window.confirm('重新选图会清除本场的选边、配阵和首回合部署，确定重来？')) return;
                  setVeto(session.initial);
                  setTrail([]);
                  setStageMode('VETO');
                  setDraftsByMapIndex({});
                  setActiveDraftMapIdx(0);
                  setOpenings({});
                }}>重新备战</button>
              </div>
            )}
          </div>
          {scoreOnly.length > 0 && (
            <p data-testid="score-only-guide" className="mdm-score-guide">
              {scoreOnly.map(id => MAPS_BY_ID[id].nameZh).join('、')}仅模拟比分，保留选图与选边，特工阵容和临场指令不生效。
            </p>
          )}
        </div>
        {canSave && fixture && <LineupCohesion team={userTeam} />}
        {canSave && onLineupChange && !rotation && <BenchRotation team={baseUserTeam} pending={unsaved} onChange={syncRotation}
          session={{scope:session.scope,matchId,initial:{...session.initial,upperBracketAdvantageTeamA},
            maps:veto.completed?veto.pickedMaps.map(p=>p.mapId):[]}}/>}
        {/* ================================================================ */}
        {/* STAGE 1: MAP VETO & SIDE PICK                                    */}
        {/* ================================================================ */}
        {stageMode === 'VETO' && (
          <div className="space-y-3">
            <div ref={decisionRef} tabIndex={-1} className="mdm-guide" aria-label="教练选图决策" role="region">
              <div className="mdm-step" aria-live="polite" aria-atomic="true">
                <Layers size={17} className="text-key" />
                <h2>
                  {veto.completed ? '选图选边已完成' : (
                    <>
                      <span>{String(veto.currentStepIndex + 1).padStart(2, '0')} / {String(veto.steps.length).padStart(2, '0')}</span>
                      {currentStep?.labelZh.replace(/\s*\(.*?\)$/, '')}
                    </>
                  )}
                </h2>
                {!veto.completed && currentStep && (
                  <strong data-testid="bp-turn-indicator" className={isUserTurn ? 'text-good' : 'text-warn'}>
                    {isUserTurn ? `轮到我方 (${userTeam.shortName}) 操作` : `对方 (${aiTeam.shortName}) 决策中…`}
                  </strong>
                )}
                {veto.completed && (
                  <button type="button" onClick={() => setStageMode('AGENT_DRAFT')} data-testid="goto-agent-draft-btn"
                    className="mdm-secondary">
                    {scoreOnlyDraft ? '核对地图顺序' : '进入特工配阵'} →
                  </button>
                )}
              </div>
              <ol className="mdm-step-track" aria-label="选图选边进度">
                {veto.steps.map((step, idx) => (
                  <li key={step.index} title={step.labelZh} aria-label={step.labelZh}
                    aria-current={!veto.completed && idx === veto.currentStepIndex ? 'step' : undefined}
                    data-done={idx < veto.currentStepIndex || veto.completed}>
                    <span>{step.actor === userSide ? '我方' : '对方'}{step.kind === 'SIDE' ? '选边' : step.kind.endsWith('BAN') ? '禁用' : '选图'}</span>
                  </li>
                ))}
              </ol>
              {!veto.completed && (
                <ScoutBrief veto={veto} onChoose={handleSelectMapAction} games={games} fixture={preparationSlot?undefined:fixture}
                  onAuto={() => { setTrail([...trail, veto]); setVeto(autoCompleteBPVeto(veto)); }}
                  onUndo={dirty ? () => {
                    setVeto(trail[trail.length - 1]!);
                    setTrail(trail.slice(0, -1));
                  } : undefined}
                />
              )}
              <OpponentFile us={userTeam} them={aiTeam} historical={!!mapPool} hasFixture={!!fixture} />
            </div>

            {/* Side Selection Banner when currentStep.kind === 'SIDE' */}
            {!veto.completed && currentStep?.kind === 'SIDE' && (
              <div
                data-testid="bp-side-selection-bar"
                className="circuit-panel flex flex-wrap items-center justify-between gap-4 border-l-2 border-l-amber-400 p-4"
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
                        <div className="vct-section-label text-amber-300">
                          MAP {slotIdx + 1} · {choosingTeam.shortName} 选边权
                        </div>
                        <div className="vct-display mt-1 text-lg text-white">
                          {targetMap.nameZh} ({targetMap.name}) ·{' '}
                          <span className="text-[#7CEEE0]">{bias}</span>
                        </div>
                      </div>
                      {isUserTurn ? (
                        <div className="flex items-center gap-2.5">
                          <button
                            type="button"
                            onClick={() => handleSelectSideAction('ATTACK')}
                            data-testid="bp-side-attack"
                            className="flex items-center gap-1.5 rounded-lg border border-[#FF4655]/60 bg-[#FF4655]/20 px-4 py-2 text-xs font-black text-white transition hover:bg-[#FF4655]/35"
                          >
                            <Swords className="h-4 w-4 text-[#FF8A94]" />
                            <span>选择先攻</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleSelectSideAction('DEFEND')}
                            data-testid="bp-side-defend"
                            className="flex items-center gap-1.5 rounded-lg border border-[#00E5CC]/55 bg-[#00E5CC]/16 px-4 py-2 text-xs font-black text-white transition hover:bg-[#00E5CC]/30"
                          >
                            <Shield className="h-4 w-4 text-[#7CEEE0]" />
                            <span>选择先守</span>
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

            <VetoBoard veto={veto} mapPool={mapPool} matchId={matchId} games={games}
              fixture={fixture} isCareerMatch={isCareerMatch} onChoose={handleSelectMapAction} />

            {/* Live BP Feed Log */}
            <div className="circuit-panel p-4">
              <div className="vct-section-label mb-2 text-slate-400">
                选图记录
              </div>
              {veto.vetoLog.length === 0 ? (
                <div className="text-xs text-slate-500">
                  首轮禁用后，这里会记录双方的选图和选边。
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-1.5 md:grid-cols-2">
                  {veto.vetoLog.map((log, i) => (
                    <div
                      key={`vlog-${i}`}
                      className="vct-inset flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs"
                    >
                      <span
                        className={`rounded px-1.5 py-0.5 font-mono text-[9px] font-black ${
                          log.actor === 'A'
                            ? 'bg-[#FF4655]/20 text-[#FF8A94]'
                            : 'bg-[#00E5CC]/16 text-[#7CEEE0]'
                        }`}
                      >
                        {log.actor === 'A' ? teamA.shortName : teamB.shortName}
                      </span>
                      <span className="text-slate-200">{log.reasonZh.split(' · ')[0]}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* ================================================================ */}
        {/* STAGE 2: 5-PLAYER FREE AGENT DRAFT STAGE                         */}
        {/* ================================================================ */}
        {stageMode === 'AGENT_DRAFT' && (
          <div className="mdm-draft space-y-3" data-testid="bp-agent-draft-stage">
            <div className="mdm-draft-maps" tabIndex={-1} role="region" aria-label="已选地图" ref={decisionRef}>
              <div className="mdm-draft-tabs" role="group" aria-label="选择部署地图">
                {veto.pickedMaps.map((entry, idx) => {
                  const map = MAPS_BY_ID[entry.mapId];
                  const isUserAtk = entry.startingAttackSide === userSide;
                  return (
                    <div key={entry.mapId} data-testid={`bp-series-slot-${idx}`}>
                      <button type="button" onClick={() => setActiveDraftMapIdx(idx)}
                        data-testid={`draft-map-tab-${idx}`} aria-pressed={activeDraftMapIdx === idx}>
                        <span>G{idx + 1}</span>
                        <strong>{map.nameZh}</strong>
                        <small className={isUserAtk ? 'text-attack' : 'text-good'}>{isUserAtk ? '我方先攻' : '我方先守'}</small>
                        {map.scoreOnly ? <small className="text-warn">仅比分</small> : openings[map.id] && <small className="text-good">已部署</small>}
                        {hasMapRotation(draftsByMapIndex[idx]) && <small className="text-good">已轮换</small>}
                        {entry.pickedBy === 'DECIDER' && <small>决胜图</small>}
                      </button>
                    </div>
                  );
                })}
              </div>
              {!MAPS_BY_ID[activeDraftMapId].scoreOnly && (
                <div className="flex flex-wrap items-center gap-2">
                  <button type="button" onClick={handleResetRecommendedAgents} disabled={!proRecommendation} className="mdm-low">
                    <Sparkles size={15} className="text-warn" />按本图 VCT 体系一键推荐
                  </button>
                  {canSavePreset && <button type="button" className="mdm-secondary"
                    disabled={!!presetStatus?.pending} onClick={saveDraftAsPreset}>设为该图默认阵容</button>}
                  {(feedback || savedForMap) && <span role={feedback?.error ? 'alert' : 'status'}
                    className={feedback?.error ? 'text-caption text-warn' : 'text-caption text-good'}>
                    {feedback?.text ?? (presetApplied ? '已套用该图默认阵容' : '已存默认 · 本场可调整')}
                  </span>}
                  {unmet.length > 0 && <p role="status" className="basis-full text-caption text-warn">
                    {unmet.map(p => p.handle).join('、')} 的熟练英雄已被队友占用，临时补位需确认，或手动改选。
                  </p>}
                </div>
              )}
            </div>

            {canRotate && !MAPS_BY_ID[activeDraftMapId].scoreOnly && <MapRosterEditor
              team={baseUserTeam} ids={activeDraftRow[lineupField(userSide)]??defaultFive(baseUserTeam)} onChange={changeMapRoster}/>}
            {MAPS_BY_ID[activeDraftMapId].scoreOnly ? (
              <p className="circuit-panel p-5 text-sm text-copy">
                {MAPS_BY_ID[activeDraftMapId].nameZh}保留双方选边，仅模拟比分。无需配阵，可切换到有战术画面的地图部署。
              </p>
            ) : <>
            <section data-testid="vct-meta-draft" aria-label="本图 VCT 体系" className="circuit-panel mb-3 min-w-0 space-y-1.5 p-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="text-sm font-bold text-ink">{MAPS_BY_ID[activeDraftMapId].nameZh} · {proMeta.match===5?proMeta.setup:'当前未配齐标准体系'}</p>
                <p className="font-mono text-sm font-bold text-good" aria-live="polite">当前阵容契合度 {proMeta.score}/100</p>
              </div>
              <p className="break-words text-xs text-copy">{proMeta.tip}</p>
              {proRecommendation&&<p className="text-xs text-good">建议体系「{proRecommendation.setup.name}」满配 {proRecommendation.score}/100</p>}
              {proMeta.missing.length > 0 && <p className="text-xs text-warn">缺少：{proMeta.missing.map(r=>({
                Controller:'控场烟位',Duelist:'突破位',Initiator:'信息先锋',Sentinel:'后点哨位'
              })[r]).join('、')}</p>}
              {!proMeta.anchorOk && proMeta.anchor && <p className="text-xs text-warn">本图长墙参考：{AGENTS_BY_ID[proMeta.anchor]?.nameZh ?? proMeta.anchor}</p>}
              <div className="grid gap-1 text-xs text-muted sm:grid-cols-2">
                {proSetups.map(s=><p key={s.name} className="break-words"><b className="text-copy">{s.name}</b>{' · '}
                  {s.agents.map(id=>AGENTS_BY_ID[id]?.nameZh ?? id).join(' / ')}</p>)}
              </div>
              <p className="text-xs text-muted">一键推荐会配齐所列体系的五名特工；非熟练特工会在选手行标出磨合惩罚，仍可手动调整。</p>
            </section>
            {freshLab&&<section className="circuit-panel mb-3 min-w-0 space-y-2 p-3" aria-label="本图训练赛情报" data-testid="lab-bp-intel">
              <h3 className="font-bold">本图训练赛情报 · {freshLab.foeName}</h3>
              <p className="break-words text-xs text-copy">对手实测特工：{freshLab.results[0]?.enemy.map(id=>AGENTS_BY_ID[id]?.nameZh??id).join(' / ')}</p>
              {freshLab.results.some(r=>r.plants.length>0)&&<p className="text-xs text-copy">观察到的对手落包点：{[...new Set(freshLab.results.flatMap(r=>r.plants))].join(' / ')}</p>}
              <div className="flex flex-wrap gap-2">{freshLab.arms.map((a,i)=>{
                const legal=legalLabAdoption(baseUserTeam,a);
                const ready=!!legal&&(!legal.ids||canRotate);
                return <button key={i} type="button" className="circuit-link min-h-11" disabled={!ready}
                  onClick={guard(()=>useLabArm(a))}>采纳训练方案 {i===0?'A':'B'} · {LAB_CALLS[a.call]}</button>;
              })}</div>
              <p className="text-xs text-muted">以已登记阵容为准，青训需先提拔。正式赛起始攻守与实验不同，则只同步特工与合法轮换。</p>
            </section>}
            {advice&&<section className="circuit-panel mb-3 min-w-0 space-y-1.5 p-3" data-testid="advisor-match-map" aria-label="秘书对手分析">
              <p className="circuit-eyebrow">俱乐部秘书 · 本图对手分析</p>
              <h3 className="break-words font-bold text-good">{advice.title}</h3>
              <p className="text-sm text-copy">{advice.detail}</p>
              {advice.suggested&&<p className="text-xs text-copy" data-testid="advisor-map-agents" data-agent-ids={advice.suggested.setup.agents.join(" ")}>{advice.suggested.setup.agents.map(id=>AGENTS_BY_ID[id]?.nameZh??id).join(' / ')}</p>}
              {advice.facts.map(fact=><p key={fact} className="text-xs text-copy">{fact}</p>)}
              <button type="button" className="circuit-link min-h-11" onClick={guard(applyAdvisor)}
                disabled={!advice.suggested}>一键采纳本图建议</button>
              <small className="block text-muted">只应用当前图的特工、合法轮换和首回合部署；不会开赛或改俱乐部默认阵容。</small>
            </section>}
            <OpeningPlan mapId={activeDraftMapId} attacking={activeDraftEntry?.startingAttackSide === userSide}
              selected={openings[activeDraftMapId]}
              onSelect={command => setOpenings({ ...openings, [activeDraftMapId]: command })} />
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
              {/* Left: User 5 Starting Players */}
              <div className="mdm-starters lg:col-span-4">
                <div className="circuit-panel flex items-center justify-between px-3 py-2">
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
                      data-agent-id={chosenId}
                      aria-pressed={isSelected}
                      className={`w-full rounded-lg border p-3 text-left transition ${
                        isSelected
                          ? 'border-[#00E5CC]/70 bg-[#131F2B] shadow-[inset_2px_0_0_#00E5CC]'
                          : 'border-white/[0.09] bg-[#10161F] hover:border-white/22'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5">
                          <div
                            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border font-mono text-[10px] font-black text-white"
                            style={{
                              borderColor: `${chosenAgent?.color ?? '#00E5CC'}99`,
                              backgroundColor: `${chosenAgent?.color ?? '#00E5CC'}24`,
                            }}
                          >
                            {chosenAgent?.name.slice(0, 3).toUpperCase()}
                          </div>
                          <div>
                            <div className="flex items-center gap-1.5">
                              <span className="vct-display text-base leading-none text-white">
                                {player.handle}
                              </span>
                              <span className="rounded bg-white/[0.08] px-1.5 py-0.5 font-mono text-[9px] text-slate-300">
                                {player.role}
                              </span>
                            </div>
                            <div className="mt-0.5 text-[11px] font-bold text-[#7CEEE0]">
                              {chosenAgent?.nameZh} · {chosenAgent?.name}
                            </div>
                          </div>
                        </div>

                        <span
                          className={`rounded-md border px-2 py-0.5 font-mono text-[10px] font-black ${
                            fit.isSignature
                              ? 'border-amber-400/50 bg-amber-400/16 text-amber-200'
                              : fit.inPool
                                ? 'border-emerald-400/45 bg-emerald-500/14 text-emerald-300'
                                : 'border-rose-400/50 bg-rose-500/16 text-rose-200'
                          }`}
                        >
                          {fit.badgeText}
                        </span>
                      </div>

                      {/* Player's Agent Pool Highlight */}
                      <div className="mdm-player-pool mt-2 flex flex-wrap items-center gap-1 text-[11px]">
                        <span className="text-muted">绝活池：</span>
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
                                    ? 'border border-amber-400/35 bg-amber-400/10 text-amber-200'
                                    : 'bg-white/[0.05] text-slate-300'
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
              <div className="mdm-selector circuit-panel space-y-3 p-3 lg:col-span-5">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] pb-2.5">
                  <div>
                    <div className="text-sm font-black text-white" aria-live="polite">
                      为 <span className="text-[#7CEEE0]">{selectedPlayer.handle}</span>{' '}
                      指派特工 (共 {AGENTS.length} 名)
                    </div>
                    <div className="mt-1 text-xs text-muted">
                      金色星标为选手擅长绝活池；若选队友已用特工将自动互换
                    </div>
                  </div>
                </div>

                {/* Role Filter Pills */}
                <div className="mdm-role-tabs" aria-label="特工定位" role="group">
                  {(['ALL', 'Duelist', 'Initiator', 'Controller', 'Sentinel'] as const).map(
                    (role) => (
                      <button
                        key={`filter-${role}`}
                        type="button"
                        onClick={() => setRoleFilter(role)}
                        aria-pressed={roleFilter === role}
                        className={`rounded-md px-2.5 py-1 text-[11px] font-bold transition ${
                          roleFilter === role
                            ? 'bg-key text-void'
                            : 'border border-white/10 bg-[#0B1017]/70 text-slate-300 hover:border-white/20 hover:text-white'
                        }`}
                      >
                        {role === 'ALL' ? `全部 (${AGENTS.length})` : ROLE_SHORT_ZH[role]}
                      </button>
                    ),
                  )}
                </div>

                {/* 20-Agent Grid */}
                <div className="mdm-agents grid grid-cols-3 gap-1.5 sm:grid-cols-4">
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
                        aria-pressed={isCurrent}
                        className={`relative flex flex-col justify-between rounded-lg border p-2.5 text-left transition ${
                          isCurrent
                            ? 'border-[#00E5CC] bg-[#00E5CC]/16'
                            : isInPool
                              ? 'border-amber-400/40 bg-amber-400/[0.07] hover:border-amber-300/70'
                              : 'border-white/[0.09] bg-[#0B1017]/65 hover:border-white/25'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span
                            className="inline-block h-2.5 w-2.5 rounded-full"
                            style={{ backgroundColor: agent.color }}
                          />
                          {isInPool && (
                            <span className="rounded bg-amber-400/18 px-1 font-mono text-[11px] font-black text-amber-200">
                              {poolRank === 0 ? '★绝活' : '擅长'}
                            </span>
                          )}
                          {!isInPool && isMeta && (
                            <span className="rounded bg-sky-500/18 px-1 font-mono text-[11px] font-bold text-sky-300">
                              Meta
                            </span>
                          )}
                        </div>
                        <div className="mt-1.5">
                          <div className="text-xs font-black text-white">
                            {agent.nameZh}
                          </div>
                          <div className="text-[11px] text-muted">
                            {ROLE_SHORT_ZH[agent.role]}
                          </div>
                        </div>
                        {teammateHolder && (
                          <div className="mt-1 wrap-anywhere text-[11px] text-copy">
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
                  className="circuit-panel p-4"
                >
                  <div className="flex items-center justify-between">
                    <span className="vct-section-label text-[#7CEEE0]">
                      阵容协同诊断 · SYNERGY
                    </span>
                    <span
                      className={`vct-display text-2xl tabular-nums ${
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
                          className={`flex items-center justify-between rounded-md border px-2 py-1.5 text-[10px] font-bold ${
                            count > 0
                              ? 'border-emerald-400/30 bg-emerald-500/10 text-emerald-200'
                              : 'border-rose-400/40 bg-rose-500/12 text-rose-200'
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
                          className="flex items-start gap-1.5 rounded-lg border border-rose-400/30 bg-rose-500/10 p-2 text-[11px] text-rose-200"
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
                <div className="circuit-panel p-3.5">
                  <div className="flex items-center justify-between">
                    <span className="vct-section-label text-slate-400">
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
                          className="vct-inset flex items-center justify-between rounded-md px-2.5 py-1.5 text-xs"
                        >
                          <span className="font-bold text-slate-200">{p.handle}</span>
                          <span className="font-semibold text-[#7CEEE0]">
                            {ag?.nameZh ?? p.agentPool[0]}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>

              </div>
            </div>
            </>}
            {quickError && <p role="alert" className="text-warn">未完成快算：请核对赛程和本图五人名单。</p>}
            <div className="mdm-launch">
                {onQuickPrepared && draft && rotation && !scoreOnlyDraft && <button type="button"
                  className="mdm-secondary min-h-11" data-testid="quick-prepared-series"
                  onClick={guard(()=>setQuickError(!onQuickPrepared(draft)))}>按本套配阵快算</button>}
                <span>{scoreOnlyDraft ? '本系列仅模拟比分，配阵与战术均不生效' : `首回合已部署 ${veto.pickedMaps.filter(entry => openings[entry.mapId] && !MAPS_BY_ID[entry.mapId].scoreOnly).length} / ${veto.pickedMaps.filter(entry => !MAPS_BY_ID[entry.mapId].scoreOnly).length} 图 · 未部署的沿用默认安排`}</span>
                <button
                  type="button"
                  onClick={guard(handleLockAndLaunch)}
                  data-testid="lock-draft-enter-live-btn"
                  className="circuit-cta flex min-h-11 w-full items-center justify-center gap-2 px-5 py-3 text-sm sm:w-auto"
                >
                  <Radio className="h-4 w-4" />
                  <span>{scoreOnlyDraft ? '确认选图 · 前往比分模拟' : '锁定阵容 · 进入实况直播间'}</span>
                </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
