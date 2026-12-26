import { legalMapLineup, resolveMapTeam } from './MapLineups';
import { coachSkill } from './HeadCoach';
import { VCT_MAP_META, vctComposition } from '../data/vctMapMeta';
import { extendedMapFit } from '../data/extendedAgents';
import { knownPresetAgent, mapPresetLocks } from '../data/mapAgentPresets';
import { CORE_AGENT_ROLES, practicedCoreCoverage, practicedMapController } from './AgentRoleCoverage';
import { teamSideDelta } from '../data/maps/simulationProfiles';
import { validateSeriesMapPool } from '../data/maps/seriesPool';
import { AGENTS, AGENTS_BY_ID, MAPS_BY_ID, getMapMasteryTier } from '../data';
import type {
  AgentRole,
  MapId,
  MatchMapDraftConfig,
  Player,
  TacticalStance,
  Team,
  TeamSide,
} from '../types';

export type BPStepKind =
  | 'BAN'
  | 'PICK'
  | 'SIDE'
  | 'DECIDER_BAN'
  | 'DECIDER_PICK';

export interface BPStepSpec {
  index: number;
  kind: BPStepKind;
  actor: TeamSide;
  mapSlotIndex?: number;
  labelZh: string;
}

export interface BPVetoLogEntry {
  stepIndex: number;
  actor: TeamSide;
  kind: BPStepKind;
  mapId?: MapId;
  stance?: TacticalStance;
  startingAttackSide?: TeamSide;
  reasonZh: string;
}

export function bansFromVeto(log:readonly BPVetoLogEntry[]) {
  const bans:Partial<Record<TeamSide,MapId[]>>={};
  for(const row of log) if((row.kind==='BAN'||row.kind==='DECIDER_BAN')&&row.mapId)
    (bans[row.actor]??=[]).push(row.mapId);
  return bans;
}

export const SCOUTED_BAN_HINT = '对手重点研究：针对封锁你队王牌图';
export type BpScoutTarget = { victim:TeamSide; maps:readonly MapId[]; weight:number };

export interface BPVetoSessionState {
  scoutTarget?: BpScoutTarget;
  bestOf: 1 | 3 | 5;
  teamA: Team;
  teamB: Team;
  userSide: TeamSide;
  upperBracketAdvantageTeamA: boolean;
  steps: BPStepSpec[];
  currentStepIndex: number;
  availableMaps: MapId[];
  bannedMaps: MapId[];
  deciderPool: MapId[];
  deciderBannedMaps: MapId[];
  pickedMaps: Array<{
    mapId: MapId;
    pickedBy: TeamSide | 'DECIDER';
    startingAttackSide: TeamSide | null;
    sidePickedBy?: TeamSide;
  }>;
  vetoLog: BPVetoLogEntry[];
  completed: boolean;
}

export const MAP_META_AGENTS: Record<MapId, string[]> = {
  icebox: ['jett', 'raze', 'viper', 'sova', 'kayo', 'killjoy', 'sage'],
  breeze: ['jett', 'yoru', 'viper', 'sova', 'kayo', 'cypher', 'skye'],
  split: ['raze', 'omen', 'viper', 'skye', 'breach', 'cypher', 'sage'],
  fracture: ['neon', 'raze', 'brimstone', 'breach', 'fade', 'cypher', 'killjoy'],
  pearl: ['jett', 'astra', 'viper', 'fade', 'kayo', 'killjoy', 'cypher'],
  abyss: ['jett', 'astra', 'omen', 'sova', 'breach', 'cypher', 'yoru'],
  ascent: ['jett', 'omen', 'sova', 'kayo', 'killjoy', 'cypher', 'astra'],
  bind: ['raze', 'brimstone', 'viper', 'skye', 'fade', 'cypher', 'vyse'],
  corrode: ['raze', 'neon', 'omen', 'viper', 'fade', 'sova', 'vyse'],
  haven: ['jett', 'neon', 'omen', 'sova', 'breach', 'cypher', 'killjoy'],
  lotus: ['raze', 'neon', 'omen', 'viper', 'fade', 'breach', 'vyse', 'killjoy'],
  summit: ['jett', 'raze', 'omen', 'viper', 'sova', 'killjoy', 'cypher'],
  sunset: ['raze', 'neon', 'omen', 'breach', 'fade', 'cypher', 'sage'],
};

export interface PlayerAgentFit {
  inPool: boolean;
  poolRank: number;
  isSignature: boolean;
  isMapMeta: boolean;
  bonusPercent: number;
  badgeText: string;
}

export interface CompositionDiagnostic {
  score: number;
  roleCounts: Record<AgentRole, number>;
  hasSmoke: boolean;
  hasRecon: boolean;
  hasFlash: boolean;
  warnings: string[];
  highlights: string[];
  summaryZh: string;
}

export function buildBPSteps(
  bestOf: 1 | 3 | 5,
  upperBracketAdvantageTeamA = false,
  firstPickSide: TeamSide = 'A',
): BPStepSpec[] {
  const deciderSideActor: TeamSide = upperBracketAdvantageTeamA ? 'A' : 'B';

  if (bestOf === 1) {
    const bans = Array.from({ length: 6 }, (_, index): BPStepSpec => ({
      index, kind: 'BAN', actor: index % 2 ? 'B' : 'A', labelZh: '禁图 ' + (index + 1),
    }));
    return [...bans, { index: 6, kind: 'SIDE', actor: 'A', mapSlotIndex: 0, labelZh: '余图选边' }];
  }

  if (bestOf === 3) {
    return [
      { index: 0, kind: 'BAN', actor: 'A', labelZh: '第一轮禁用 (Ban A)' },
      { index: 1, kind: 'BAN', actor: 'B', labelZh: '第一轮禁用 (Ban B)' },
      { index: 2, kind: 'PICK', actor: 'A', mapSlotIndex: 0, labelZh: '选图 Map 1 (Pick A)' },
      { index: 3, kind: 'SIDE', actor: 'B', mapSlotIndex: 0, labelZh: 'Map 1 选攻/守边 (Side B)' },
      { index: 4, kind: 'PICK', actor: 'B', mapSlotIndex: 1, labelZh: '选图 Map 2 (Pick B)' },
      { index: 5, kind: 'SIDE', actor: 'A', mapSlotIndex: 1, labelZh: 'Map 2 选攻/守边 (Side A)' },
      { index: 6, kind: 'BAN', actor: 'A', labelZh: '第二轮禁用 (Ban A)' },
      { index: 7, kind: 'BAN', actor: 'B', labelZh: '第二轮禁用 (Ban B)' },
      {
        index: 8,
        kind: 'SIDE',
        actor: deciderSideActor,
        mapSlotIndex: 2,
        labelZh: `决胜图 Decider 选边 (Side ${deciderSideActor})`,
      },
    ];
  }

  // VCT 2026 §4.6.10: fixture A is the upper finalist. Choosing pick order
  // changes veto roles only, never team IDs, the controlled side or the ban owner.
  const first = upperBracketAdvantageTeamA ? firstPickSide : 'A';
  const second = first === 'A' ? 'B' : 'A';
  const steps: BPStepSpec[] = [
    { index: 0, kind: 'BAN', actor: 'A', labelZh: upperBracketAdvantageTeamA ? '胜者组禁图 · 第 1 禁' : '第一轮禁用 (Ban A)' },
    { index: 1, kind: 'BAN', actor: upperBracketAdvantageTeamA ? 'A' : 'B',
      labelZh: upperBracketAdvantageTeamA ? '胜者组禁图 · 第 2 禁' : '第一轮禁用 (Ban B)' },
  ];
  for (let i = 0; i < 4; i++) {
    const picker = i % 2 === 0 ? first : second;
    const chooser = i % 2 === 0 ? second : first;
    steps.push({ index: steps.length, kind: 'PICK', actor: picker, mapSlotIndex: i,
      labelZh: `选图 Map ${i + 1} (Pick ${picker})` });
    steps.push({ index: steps.length, kind: 'SIDE', actor: chooser, mapSlotIndex: i,
      labelZh: `Map ${i + 1} 选攻/守边 (Side ${chooser})` });
  }
  steps.push({ index: steps.length, kind: 'SIDE', actor: second, mapSlotIndex: 4,
    labelZh: `决胜图 Map 5 选边 (Side ${second})` });
  return steps;
}

export function createInitialBPVetoState(params: {
  bestOf: 1 | 3 | 5;
  teamA: Team;
  teamB: Team;
  userSide?: TeamSide;
  mapPool?: readonly MapId[];
  upperBracketAdvantageTeamA?: boolean;
  firstPickSide?: TeamSide;
  /** 2027 Skirmish winner becomes veto side A without swapping fixture teams. */
  vetoFirstSide?: TeamSide;
}): BPVetoSessionState {
  const {
    bestOf,
    teamA,
    teamB,
    userSide = 'A',
    upperBracketAdvantageTeamA = false,
  } = params;

  const pool = validateSeriesMapPool(params.mapPool);
  const steps=buildBPSteps(bestOf,upperBracketAdvantageTeamA,params.firstPickSide);
  const ordered=params.vetoFirstSide==='B'&&!upperBracketAdvantageTeamA
    ? steps.map(step=>({...step,actor:step.actor==='A'?'B' as const:'A' as const,
        labelZh:step.labelZh.replace(/\b[AB]\b/g,side=>side==='A'?'B':'A')}))
    : steps;

  return {
    bestOf,
    teamA,
    teamB,
    userSide,
    upperBracketAdvantageTeamA,
    steps: ordered,
    currentStepIndex: 0,
    availableMaps: [...pool],
    bannedMaps: [],
    deciderPool: [...pool],
    deciderBannedMaps: [],
    pickedMaps: [],
    vetoLog: [],
    completed: false,
  };
}

export function chooseAIBanMap(
  aiTeam: Team,
  opponentTeam: Team,
  candidates: MapId[],
  scout?: BpScoutTarget,
): { mapId: MapId; reasonZh: string } {
  const scored = candidates.map((mapId) => {
    const oppM = opponentTeam.mapMastery[mapId] ?? 75;
    const aiM = aiTeam.mapMastery[mapId] ?? 75;
    const strongBonus = getMapMasteryTier(oppM) === 'STRONG' ? 8 : 0;
    const rank=scout?.maps.indexOf(mapId)??-1;
    const scoutBonus=rank<0?0:(scout?.weight??0)/(rank+1);
    const threatScore = oppM * 1.35 - aiM * 0.65 + strongBonus + scoutBonus;
    return { mapId, oppM, aiM, threatScore, scoutBonus };
  });
  scored.sort((a, b) => b.threatScore - a.threatScore);
  const chosen = scored[0]!;
  const mapName = MAPS_BY_ID[chosen.mapId].nameZh;
  return {
    mapId: chosen.mapId,
    reasonZh: chosen.scoutBonus>0?`${SCOUTED_BAN_HINT} ${mapName}`:
      `封锁对手强图 ${mapName}（对手熟练度 ${chosen.oppM} vs 我方 ${chosen.aiM}）`,
  };
}

export function chooseAIPickMap(
  aiTeam: Team,
  opponentTeam: Team,
  candidates: MapId[],
): { mapId: MapId; reasonZh: string } {
  const scored = candidates.map((mapId) => {
    const aiM = aiTeam.mapMastery[mapId] ?? 75;
    const oppM = opponentTeam.mapMastery[mapId] ?? 75;
    const strongBonus = getMapMasteryTier(aiM) === 'STRONG' ? 8 : 0;
    const pickScore = aiM * 1.3 - oppM * 0.55 + strongBonus;
    return { mapId, aiM, oppM, pickScore };
  });
  scored.sort((a, b) => b.pickScore - a.pickScore);
  const chosen = scored[0]!;
  const mapName = MAPS_BY_ID[chosen.mapId].nameZh;
  return {
    mapId: chosen.mapId,
    reasonZh: `锁定己方强势图 ${mapName}（熟练度 ${chosen.aiM} vs 对手 ${chosen.oppM}）`,
  };
}

export function chooseAISide(
  aiTeam: Team,
  mapId: MapId,
): { stance: TacticalStance; reasonZh: string } {
  const map = MAPS_BY_ID[mapId];
  const mapDefEdge = (map.defenseWinBias - map.attackWinBias - 2 * teamSideDelta(aiTeam, mapId)) * 100;
  const teamDefEdge = (aiTeam.defenseRating - aiTeam.attackRating) * 0.35;
  const stance: TacticalStance = mapDefEdge + teamDefEdge >= 0 ? 'DEFEND' : 'ATTACK';
  const sideBias = map.sideBiasLabel ?? (stance === 'DEFEND' ? '偏防守' : '偏进攻');
  return {
    stance,
    reasonZh: `${map.nameZh}（${sideBias}），AI 教练选择 ${stance === 'DEFEND' ? '先守 DEF' : '先攻 ATK'}`,
  };
}

export function stanceToStartingAttackSide(
  choosingActor: TeamSide,
  stance: TacticalStance,
): TeamSide {
  if (stance === 'ATTACK') {
    return choosingActor;
  }
  return choosingActor === 'A' ? 'B' : 'A';
}

export function applyBPVetoAction(
  state: BPVetoSessionState,
  action: { mapId?: MapId; stance?: TacticalStance },
): BPVetoSessionState {
  if (state.completed) return state;
  const step = state.steps[state.currentStepIndex];
  if (!step) return { ...state, completed: true };

  const nextAvailable = [...state.availableMaps];
  const nextBanned = [...state.bannedMaps];
  const nextDeciderPool = [...state.deciderPool];
  const nextDeciderBanned = [...state.deciderBannedMaps];
  const nextPicked = state.pickedMaps.map((p) => ({ ...p }));
  const nextLog = [...state.vetoLog];

  const actorTeam = step.actor === 'A' ? state.teamA : state.teamB;
  const oppTeam = step.actor === 'A' ? state.teamB : state.teamA;

  if (step.kind === 'BAN') {
    const mapId = action.mapId;
    if (!mapId || !nextAvailable.includes(mapId)) {
      throw new Error(`Invalid BAN mapId: ${String(mapId)}`);
    }
    const idx = nextAvailable.indexOf(mapId);
    nextAvailable.splice(idx, 1);
    nextBanned.push(mapId);
    nextLog.push({
      stepIndex: step.index,
      actor: step.actor,
      kind: 'BAN',
      mapId,
      reasonZh: `${actorTeam.shortName} 禁用 ${MAPS_BY_ID[mapId].nameZh}`,
    });

    // In 7-map BO3 (Ban A -> Ban B -> Pick A -> Pick B -> Ban A -> Ban B), the 1 remaining map automatically locks as Decider Map 3
    if (state.bestOf !== 5 && nextPicked.length === state.bestOf - 1 && nextAvailable.length === 1) {
      const autoMap = nextAvailable.shift()!;
      nextPicked.push({
        mapId: autoMap,
        pickedBy: 'DECIDER',
        startingAttackSide: null,
      });
      nextLog.push({
        stepIndex: step.index,
        actor: step.actor,
        kind: 'PICK',
        mapId: autoMap,
        reasonZh: `剩余地图 ${MAPS_BY_ID[autoMap].nameZh} 自动成为决胜图 Map ${state.bestOf}`,
      });
    }
  } else if (step.kind === 'PICK') {
    const mapId = action.mapId;
    if (!mapId || !nextAvailable.includes(mapId)) {
      throw new Error(`Invalid PICK mapId: ${String(mapId)}`);
    }
    const idx = nextAvailable.indexOf(mapId);
    nextAvailable.splice(idx, 1);
    nextPicked.push({
      mapId,
      pickedBy: step.actor,
      startingAttackSide: null,
    });
    nextLog.push({
      stepIndex: step.index,
      actor: step.actor,
      kind: 'PICK',
      mapId,
      reasonZh: `${actorTeam.shortName} 选出 ${MAPS_BY_ID[mapId].nameZh}`,
    });

    // Lock final remaining active map automatically as Decider once 4 maps in BO5 (or 2 in BO3) are picked
    if (
      (state.bestOf === 3 && nextPicked.length === 2 && nextAvailable.length === 1) ||
      (state.bestOf === 5 && nextPicked.length === 4 && nextAvailable.length === 1)
    ) {
      const autoMap = nextAvailable.shift()!;
      nextPicked.push({
        mapId: autoMap,
        pickedBy: 'DECIDER',
        startingAttackSide: null,
      });
      nextLog.push({
        stepIndex: step.index,
        actor: step.actor,
        kind: 'PICK',
        mapId: autoMap,
        reasonZh:
          state.bestOf === 3
            ? `剩余地图 ${MAPS_BY_ID[autoMap].nameZh} 自动成为决胜图 Map 3`
            : `剩余地图 ${MAPS_BY_ID[autoMap].nameZh} 自动成为决胜图 Map 5`,
      });
    }
  } else if (step.kind === 'DECIDER_BAN') {
    const mapId = action.mapId;
    if (!mapId || !nextDeciderPool.includes(mapId)) {
      throw new Error(`Invalid DECIDER_BAN mapId: ${String(mapId)}`);
    }
    const idx = nextDeciderPool.indexOf(mapId);
    nextDeciderPool.splice(idx, 1);
    nextDeciderBanned.push(mapId);
    nextLog.push({
      stepIndex: step.index,
      actor: step.actor,
      kind: 'DECIDER_BAN',
      mapId,
      reasonZh: `${actorTeam.shortName} 决胜图重排禁用 ${MAPS_BY_ID[mapId].nameZh}`,
    });
  } else if (step.kind === 'DECIDER_PICK') {
    const mapId = action.mapId;
    if (!mapId || !nextDeciderPool.includes(mapId)) {
      throw new Error(`Invalid DECIDER_PICK mapId: ${String(mapId)}`);
    }
    const idx = nextDeciderPool.indexOf(mapId);
    nextDeciderPool.splice(idx, 1);
    nextPicked.push({
      mapId,
      pickedBy: 'DECIDER',
      startingAttackSide: null,
    });
    nextLog.push({
      stepIndex: step.index,
      actor: step.actor,
      kind: 'DECIDER_PICK',
      mapId,
      reasonZh: `${actorTeam.shortName} 确定 BO5 决胜图 Map 5：${MAPS_BY_ID[mapId].nameZh}`,
    });
  } else if (step.kind === 'SIDE') {
    const stance = action.stance;
    const slotIdx = step.mapSlotIndex ?? nextPicked.length - 1;
    const targetEntry = nextPicked[slotIdx];
    if (!stance || !targetEntry) {
      throw new Error(`Invalid SIDE selection at slot ${slotIdx}`);
    }
    const startAtkSide = stanceToStartingAttackSide(step.actor, stance);
    targetEntry.startingAttackSide = startAtkSide;
    targetEntry.sidePickedBy = step.actor;
    const atkTeam = startAtkSide === 'A' ? state.teamA : state.teamB;
    const defTeam = startAtkSide === 'A' ? state.teamB : state.teamA;
    nextLog.push({
      stepIndex: step.index,
      actor: step.actor,
      kind: 'SIDE',
      mapId: targetEntry.mapId,
      stance,
      startingAttackSide: startAtkSide,
      reasonZh: `${actorTeam.shortName} 为 ${MAPS_BY_ID[targetEntry.mapId].nameZh} 选择 ${
        stance === 'ATTACK' ? '先攻' : '先守'
      }（${atkTeam.shortName} ATK vs ${defTeam.shortName} DEF）`,
    });
  }

  void oppTeam;
  const nextStepIndex = state.currentStepIndex + 1;
  const completed = nextStepIndex >= state.steps.length;

  return {
    ...state,
    currentStepIndex: nextStepIndex,
    availableMaps: nextAvailable,
    bannedMaps: nextBanned,
    deciderPool: nextDeciderPool,
    deciderBannedMaps: nextDeciderBanned,
    pickedMaps: nextPicked,
    vetoLog: nextLog,
    completed,
  };
}

export function computeAIStepAction(state: BPVetoSessionState): {
  mapId?: MapId;
  stance?: TacticalStance;
  reasonZh: string;
} {
  const step = state.steps[state.currentStepIndex];
  if (!step) return { reasonZh: 'BP 已完成' };

  const aiTeam = step.actor === 'A' ? state.teamA : state.teamB;
  const oppTeam = step.actor === 'A' ? state.teamB : state.teamA;

  const scout=state.scoutTarget?.victim!==step.actor?state.scoutTarget:undefined;
  if (step.kind === 'BAN') {
    return chooseAIBanMap(aiTeam, oppTeam, state.availableMaps,scout);
  }
  if (step.kind === 'PICK') {
    return chooseAIPickMap(aiTeam, oppTeam, state.availableMaps);
  }
  if (step.kind === 'DECIDER_BAN') {
    return chooseAIBanMap(aiTeam, oppTeam, state.deciderPool,scout);
  }
  if (step.kind === 'DECIDER_PICK') {
    return chooseAIPickMap(aiTeam, oppTeam, state.deciderPool);
  }

  const slotIdx = step.mapSlotIndex ?? state.pickedMaps.length - 1;
  const targetEntry = state.pickedMaps[slotIdx];
  const mapId = targetEntry?.mapId ?? state.availableMaps[0] ?? 'abyss';
  return chooseAISide(aiTeam, mapId);
}

export function stepAIIfNeeded(state: BPVetoSessionState): BPVetoSessionState {
  if (state.completed) return state;
  const step = state.steps[state.currentStepIndex];
  if (!step || step.actor === state.userSide) return state;
  const aiAction = computeAIStepAction(state);
  const next = applyBPVetoAction(state, aiAction);
  // A single pick can also append an automatic decider. Only annotate the actual AI action.
  const action = next.vetoLog[state.vetoLog.length];
  if (action) action.reasonZh += ` · ${aiAction.reasonZh}`;
  return next;
}

export function autoCompleteBPVeto(state: BPVetoSessionState): BPVetoSessionState {
  let current = state;
  let guard = 0;
  while (!current.completed && guard < 32) {
    const step = current.steps[current.currentStepIndex];
    if (!step) break;
    const action = computeAIStepAction(current);
    current = applyBPVetoAction(current, action);
    guard += 1;
  }
  return current;
}

export function evaluatePlayerAgentFit(
  player: Player,
  agentId: string,
  mapId: MapId,
): PlayerAgentFit {
  const poolRank = player.agentPool.indexOf(agentId);
  const inPool = poolRank !== -1;
  const isSignature = poolRank === 0;
  const isMapMeta = MAP_META_AGENTS[mapId].includes(agentId) || extendedMapFit(agentId, mapId) > 0;

  if (isSignature) {
    return {
      inPool: true,
      poolRank,
      isSignature: true,
      isMapMeta,
      bonusPercent: 6,
      badgeText: '招牌绝活 +6%',
    };
  }
  if (inPool) {
    return {
      inPool: true,
      poolRank,
      isSignature: false,
      isMapMeta,
      bonusPercent: 3,
      badgeText: '绝活池 +3%',
    };
  }
  return {
    inPool: false,
    poolRank: -1,
    isSignature: false,
    isMapMeta,
    bonusPercent: -6,
    badgeText: '磨合惩罚 -6%',
  };
}

/** Actual simulation modifier; different from the BP screen's scouting badge. */
export function simulationAgentFit(player: Player, agentId: string, mapId: MapId): number {
  const fit = evaluatePlayerAgentFit(player, agentId, mapId);
  return fit.isSignature ? 0.025 : fit.inPool ? 0 : -0.06;
}

/** Complete a named pro composition without changing the selected five or their pools.
 * Five seats means only 5! assignments. Prefer in-pool matches, then signature/role fit. */
export function exactVctLineup(team:Team,map:MapId,setupName:string) {
  if(team.roster.length!==5 || new Set(team.roster.map(p=>p.id)).size!==5)return;
  const setup=VCT_MAP_META[map].setups.find(s=>s.name===setupName);
  if(!setup)return;
  const current:Record<string,string>={};
  let agents:Record<string,string>={}, best=-Infinity;
  const search=(seat:number, used:number, value:number)=>{
    const p=team.roster[seat];
    if(!p){
      if(value>best){best=value; agents={...current};}
      return;
    }
    setup.agents.forEach((id,i)=>{
      const bit=1<<i;
      if(used&bit)return;
      current[p.id]=id;
      const rank=p.agentPool?.indexOf(id)??-1;
      search(seat+1,used|bit,value+(rank<0?0:25+Math.max(0,6-rank))+
        Number(AGENTS_BY_ID[id]?.role===p.role)*2);
    });
  };
  search(0,0,0);
  return {agents,setup,score:vctComposition(setup.agents,map).score};
}

/** Improve only legal practiced choices. A player never changes club role/pool,
 * manual drafts or saved map locks. Local one/two-seat changes keep drafts stable. */
export function adaptVctLineup(team:Team,map:MapId, initial:Record<string,string>, eager=false) {
  if(team.roster.length!==5)return initial;
  let best={...initial};
  const score=(row:Record<string,string>)=>{
    const ids=team.roster.map(p=>row[p.id]??'');
    const familiarity=team.roster.reduce((sum,p,i)=>{
      const rank=p.agentPool.indexOf(ids[i]!);
      return sum+(rank<0?-13:rank===0?4:Math.max(0,3-rank))+
        Number(AGENTS_BY_ID[ids[i]!]?.role===p.role)*2.4;
    },0);
    return familiarity+vctComposition(ids,map).score*(eager?.68:.28);
  };
  const required=new Set(Object.values(best).map(id=>AGENTS_BY_ID[id]?.role));
  let value=score(best);
  for(let pass=0;pass<(eager?2:1);pass++){
    let next=best, peak=value+.06;
    for(const p of team.roster) for(const id of new Set(p.agentPool)){
      if(!AGENTS_BY_ID[id]||id===best[p.id])continue;
      const holder=team.roster.find(q=>q!==p && best[q.id]===id);
      const original=best[p.id];
      if(holder&&(!original||!holder.agentPool.includes(original)))continue;
      const row={...best,[p.id]:id,...holder&&{[holder.id]:original!}};
      const roles=new Set(Object.values(row).map(id=>AGENTS_BY_ID[id]?.role));
      if([...required].some(role=>!roles.has(role)))continue;
      // Lone Viper is natural on a wall map, not an automatic replacement for
      // the only point-smoke controller on Split/Lotus/Bind.
      const nextIds=Object.values(row),prevIds=Object.values(best);
      if(['split','lotus','bind'].includes(map)&&nextIds.includes('viper')&&!prevIds.includes('viper')&&
          nextIds.filter(a=>AGENTS_BY_ID[a]?.role==='Controller').length<2)continue;
      if(!eager && vctComposition(nextIds,map).score <= vctComposition(prevIds,map).score)continue;
      const n=score(row);
      if(n>peak){next=row;peak=n;}
    }
    if(next===best)break;
    best=next;value=peak;
  }
  return best;
}

export function draftAgentsForMap(team: Team, mapId: MapId): Record<string, string> {
  const metaList = MAP_META_AGENTS[mapId] ?? [];
  const usedAgents = new Set<string>();
  const result: Record<string, string> = {};
  const remainingPlayers = [...team.roster];

  const pickBestAgent = (player: Player, requiredRole?: AgentRole, trainedOnly = false): string => {
    const candidates = AGENTS.filter(
      (ag) => !usedAgents.has(ag.id) && (!requiredRole || ag.role === requiredRole) &&
        (!trainedOnly || player.agentPool.includes(ag.id)),
    );
    const pool = candidates.length > 0 ? candidates : AGENTS.filter((ag) => !usedAgents.has(ag.id));

    let bestId = pool[0]?.id ?? 'jett';
    let bestScore = -Infinity;
    for (const ag of pool) {
      const rank = player.agentPool.indexOf(ag.id);
      const poolScore = rank === 0 ? 30 : rank > 0 ? Math.max(3, 22 - rank * 2) : 0;
      const roleMatch = ag.role === player.role ? 12 : 0;
      const metaBonus = metaList.includes(ag.id) ? 14 - metaList.indexOf(ag.id) : 0;
      const total = poolScore + roleMatch + metaBonus + (rank >= 0 ? extendedMapFit(ag.id, mapId) : 0);
      if (total > bestScore) {
        bestScore = total;
        bestId = ag.id;
      }
    }
    usedAgents.add(bestId);
    return bestId;
  };

  const coverage = practicedCoreCoverage(team);
  for (const [slot, role] of CORE_AGENT_ROLES.entries()) {
    const idx = coverage ? remainingPlayers.indexOf(coverage[slot]!) : remainingPlayers.findIndex((p) => p.role === role);
    if (idx !== -1) {
      const player = remainingPlayers.splice(idx, 1)[0]!;
      const trainedSmoke = coverage && role === 'Controller' ? practicedMapController(player, metaList) : undefined;
      if (trainedSmoke && !usedAgents.has(trainedSmoke)) {
        usedAgents.add(trainedSmoke);
        result[player.id] = trainedSmoke;
      } else result[player.id] = pickBestAgent(player, role, !!coverage);
    }
  }
  for (const player of remainingPlayers) {
    result[player.id] = pickBestAgent(player);
  }

  return adaptVctLineup(team,mapId,result);
}

// Match players to distinct practiced agents before assigning any non-pool fallback.
export function recommendMapAgents(team: Team, mapId: MapId, locks: Record<string, string> = {}): Record<string, string> {
  if (Object.keys(locks).length === 0) {
    const balanced = draftAgentsForMap(team, mapId);
    if (team.roster.every(p => p.agentPool.includes(balanced[p.id] ?? ''))) return balanced;
  }
  const result: Record<string, string> = Object.assign(Object.create(null), locks);
  const used = new Set(Object.values(locks));
  const missing = team.roster.filter(p => !Object.prototype.hasOwnProperty.call(result, p.id));
  const meta = MAP_META_AGENTS[mapId] ?? [];
  const choices = new Map(missing.map(p => {
    const score = (id: string) => {
      const rank = p.agentPool.indexOf(id), metaRank = meta.indexOf(id);
      return (rank === 0 ? 30 : Math.max(3, 22 - rank * 2)) +
        (metaRank < 0 ? 0 : 14 - metaRank) + (AGENTS_BY_ID[id]?.role === p.role ? 12 : 0) + extendedMapFit(id, mapId);
    };
    return [p.id, [...new Set(p.agentPool)].filter(id => knownPresetAgent(id) && !used.has(id))
      .sort((a, b) => score(b) - score(a))] as const;
  }));
  const owners = new Map<string, string>();
  function place(pid: string, seen: Set<string>): boolean {
    const pool = choices.get(pid)!;
    const free = pool.find(id => !seen.has(id) && !owners.has(id));
    if (free) { owners.set(free, pid); return true; }
    for (const id of pool) {
      if (seen.has(id)) continue;
      seen.add(id);
      const holder = owners.get(id);
      if (holder && place(holder, seen)) { owners.set(id, pid); return true; }
    }
    return false;
  }
  for (const player of [...missing].sort((a, b) => choices.get(a.id)!.length - choices.get(b.id)!.length)) {
    place(player.id, new Set());
  }
  for (const [id, pid] of owners) { result[pid] = id; used.add(id); }
  let automatic: Record<string, string> | undefined;
  for (const p of missing) {
    if (Object.prototype.hasOwnProperty.call(result, p.id)) continue;
    // All practiced picks are occupied. Use the existing legal draft preference without moving saved locks.
    automatic ??= draftAgentsForMap(team, mapId);
    const fallback = automatic[p.id];
    const free = AGENTS.filter(a => !used.has(a.id));
    const fill = fallback && !used.has(fallback) ? fallback :
      (free.find(a => a.role === p.role && meta.includes(a.id)) ?? free.find(a => a.role === p.role) ?? free[0])?.id;
    if (fill) { result[p.id] = fill; used.add(fill); }
  }
  return result;
}

export function draftWithMapAgentPreset(team: Team, mapId: MapId, explicit?: Record<string, string>): Record<string, string> | undefined {
  const preset = mapPresetLocks(team, mapId);
  if (!preset) return;
  const locked: Record<string, string> = Object.create(null);
  const used = new Set<string>();
  for (const picks of [explicit, preset]) {
    if (!picks) continue;
    for (const p of team.roster) {
      const id = Object.prototype.hasOwnProperty.call(picks, p.id) ? picks[p.id] : undefined;
      if (knownPresetAgent(id) && !Object.prototype.hasOwnProperty.call(locked, p.id) && !used.has(id)) {
        locked[p.id] = id;
        used.add(id);
      }
    }
  }
  return recommendMapAgents(team, mapId, locked);
}

export function draftMapLineup(team: Team, mapId: MapId): Record<string, string> {
  return draftWithMapAgentPreset(team, mapId) ?? draftAgentsForMap(team, mapId);
}

export function diagnoseTeamComposition(
  agentIds: string[],
  mapId: MapId,
): CompositionDiagnostic {
  const roleCounts: Record<AgentRole, number> = {
    Duelist: 0,
    Initiator: 0,
    Controller: 0,
    Sentinel: 0,
  };
  let hasSmoke = false;
  let hasRecon = false;
  let hasFlash = false;
  let metaMatches = 0;
  const metaList = MAP_META_AGENTS[mapId] ?? [];

  for (const id of agentIds) {
    const agent = AGENTS_BY_ID[id];
    if (!agent) continue;
    roleCounts[agent.role] += 1;
    if (metaList.includes(id) || extendedMapFit(id, mapId) > 0) metaMatches += 1;
    for (const ab of agent.abilities) {
      if (
        (ab.utilityType === 'smoke' || ab.utilityType === 'wall') &&
        (agent.role === 'Controller' || ab.durationSec >= 10)
      ) {
        hasSmoke = true;
      }
      if (
        ab.utilityType === 'recon' &&
        (agent.role === 'Initiator' || agent.id === 'cypher')
      ) {
        hasRecon = true;
      }
      if (ab.utilityType === 'flash') hasFlash = true;
    }
  }

  const warnings: string[] = [];
  const highlights: string[] = [];

  if (roleCounts.Controller === 0 || !hasSmoke) {
    warnings.push('缺少控场烟位（Controller）：进点爆弹与防守封烟切割能力严重不足');
  } else {
    highlights.push(
      roleCounts.Controller >= 2
        ? '双控体系（Double Controller）：全图封烟覆盖极强'
        : '控场烟位完备：具备标准进点封烟能力',
    );
  }

  if (roleCounts.Initiator === 0 || !hasRecon) {
    warnings.push('缺少先锋信息位（Initiator）：默认控图探测与闪光协同偏弱');
  } else {
    highlights.push(
      hasFlash
        ? '先锋信息+闪光齐全：适合烟闪同步爆弹'
        : '具备先锋探测信息能力',
    );
  }

  if (roleCounts.Duelist === 0) {
    warnings.push('缺少决斗突破位（Duelist）：第一身位拉枪线进点阻力较大');
  } else if (roleCounts.Duelist >= 2) {
    highlights.push('双决斗侵略阵型：突破火力与补枪节奏拉满');
  } else {
    highlights.push('标准单决斗突破核心');
  }

  if (roleCounts.Sentinel === 0) {
    warnings.push('缺少哨位断后（Sentinel）：防侧翼绕后与守包防线风险较高');
  } else {
    highlights.push('哨位防线稳固：边路防绕后与守包安全系数高');
  }

  if (metaMatches >= 3) {
    highlights.push(`契合 ${MAPS_BY_ID[mapId].nameZh} 赛事版本 Meta（${metaMatches}/5 名推荐特工）`);
  }

  let score = 60;
  if (roleCounts.Duelist >= 1) score += 8;
  if (roleCounts.Initiator >= 1) score += 8;
  if (roleCounts.Controller >= 1) score += 10;
  if (roleCounts.Sentinel >= 1) score += 7;
  if (hasSmoke) score += 3;
  if (hasRecon) score += 2;
  score += Math.min(4, metaMatches);
  score -= warnings.length * 6;
  score = Math.max(35, Math.min(100, score));

  const summaryZh =
    warnings.length === 0
      ? '四大定位齐全 · VCT 冠军级协同阵容'
      : `存在 ${warnings.length} 项战术短板，建议补齐缺失职能`;

  return {
    score,
    roleCounts,
    hasSmoke,
    hasRecon,
    hasFlash,
    warnings,
    highlights,
    summaryZh,
  };
}

/** One measured reserve rotation at a time. Preserve user-authored map presets,
 * residency, player identity and the actual rookie/bench weapon data. */
export function coachMapLineup(team:Team,map:MapId){
  const anchor=draftMapLineup(team,map);
  if(team.mapAgentPresets?.[map]||team.roster.length!==5)return {agents:anchor,ids:undefined};
  const base=team.roster.map(p=>p.id), coach=coachSkill(team,'bp');
  const rate=(t:Team,agents:Record<string,string>)=>vctComposition(Object.values(agents),map).score*.54+
    t.roster.reduce((sum,p)=>sum+p.rating*.18+(p.agentPool.includes(agents[p.id]??'')?3.2:0),0);
  const pick=(t:Team)=>adaptVctLineup(t,map,draftMapLineup(t,map),true);
  let agents=pick(team), choice:string[]|undefined;
  let best=rate(team,agents)+Math.max(1,4-(coach-70)*.15);
  for(const player of team.reserves??[]){
    for(const [i,outgoing] of team.roster.entries()){
      if(outgoing.id===team.designatedIglId||player.rating<outgoing.rating-8)continue;
      const ids=[...base]; ids[i]=player.id;
      if(!legalMapLineup(team,ids))continue;
      const t=resolveMapTeam(team,ids), draft=pick(t);
      const score=rate(t,draft);
      if(score>best+1e-6){best=score;choice=ids; agents=draft;}
    }
  }
  return {agents,ids:choice};
}
export function buildAutoMatchDrafts(
  vetoState: BPVetoSessionState, delegatedSide?:TeamSide,
): MatchMapDraftConfig[] {
  return vetoState.pickedMaps.map((entry) => {
    const a=delegatedSide==='A'?coachMapLineup(vetoState.teamA,entry.mapId):undefined;
    const b=delegatedSide==='B'?coachMapLineup(vetoState.teamB,entry.mapId):undefined;
    return {
      mapId:entry.mapId,startingAttackSide:entry.startingAttackSide??'A',
      teamAAgents:a?.agents??draftMapLineup(vetoState.teamA,entry.mapId),
      teamBAgents:b?.agents??draftMapLineup(vetoState.teamB,entry.mapId),
      ...(a?.ids?{teamALineup:a.ids}:{}),...(b?.ids?{teamBLineup:b.ids}:{}),
    };
  });
}
