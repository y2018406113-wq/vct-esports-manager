import { canonicalAgentPool } from '../data/agentCatalog';
import { RATING_DIMENSIONS } from '../data/playerRatingsV23';
import { REGION_IDS } from '../data/regions';
import { nationalityResidency, normalizeCountryRegion, playerResidency } from '../data/residency';
import { validAcademyPotential } from './customAcademyProgress';
import { AGENT_POOL_CAP } from './agentStudy';
import { NEUTRAL_SIDE_SKILL, projectCustomRating, sideSkillScore, validSkillScore } from '../data/playerSideSkills';
import { validStyle } from '../data/playerStyle';
import { TRAIT_IDS } from '../data/traits';
import type { MicroStyle, PersonalSideSkills, Player, PlayerAttributes, PlayerRole, RegionId, ScheduleMatch, Team } from '../types';
import { clubKey, moveDynastyPlayer } from './dynasty';
import { importCount, isImport, playerKey, playerRegion, quotaError, registeredPlayers, residencyError } from './playerRegions';
import type { CareerState } from './useCareerStore';
import { contractOf, defaultContract, MAX_REGISTERED, news, registrationError } from './transferEngine';
import { transferWindow } from './transferWindow';
import { academyIntake, isYouth } from './youthAcademy';

export type CustomDraft = PlayerAttributes & PersonalSideSkills & Pick<Player, 'handle' | 'nationality' | 'role' | 'agentPool' | 'traits'> & {
  age: number;
  originRegion: NonNullable<Player['originRegion']>;
  leadership: number;
  developmentMode?: 'free' | 'academy';
  potential?: number;
  microStyle?: MicroStyle | null; // null explicitly restores automatic calibration
};
export type Destination = { kind: 'market' | 'academy' } | { kind: 'starter'; outgoingId: string; confirmRelease?: string };
export type CustomRegistration = { draft: CustomDraft } | { freeAgentId: string };
export type RegistrationResult = { ok: false; reason: string } | { ok: true; player: Player };
export const customRoles: Record<PlayerRole, string> = {
  Duelist: '决斗', Initiator: '先锋', Controller: '控场', Sentinel: '哨位', Flex: '自由人',
};
export const templates = {
  rookie: { aim: 78, gameSense: 78, clutch: 76, utility: 79, composure: 77, leadership: 76 },
  academy: { aim: 68, gameSense: 68, clutch: 68, utility: 68, composure: 68, leadership: 68 },
  star: { aim: 95, gameSense: 90, clutch: 91, utility: 86, composure: 92, leadership: 87 },
};

type Market = Pick<CareerState, 'teams' | 'freeAgents' | 'userTeamId'>;
const starters = (teams: Market['teams']) => Object.values(teams).flatMap(t => t.roster);
const clean = (s: string) => typeof s === 'string' ? s.normalize('NFKC').trim() : '';
const fail = (reason: string) => ({ ok: false as const, reason });

type PlayerPool = Pick<Market, 'teams' | 'freeAgents'> & Partial<Pick<CareerState, 'youthAcademy'>>;
type Club = Team & { reserves?: Player[] };
type Entry = { player: Player; team?: Club; source: 'roster' | 'reserves' | 'academy' | 'camp' | 'free' };

// The live containers are the index. No second registry to migrate, clone or desynchronise after a move.
function members(state: PlayerPool): Entry[] {
  const entries: Entry[] = [];
  for (const team of Object.values<Club>(state.teams)) {
    for (const player of team.roster) entries.push({ player, team, source: 'roster' });
    for (const player of team.reserves ?? []) entries.push({ player, team, source: 'reserves' });
  }
  for (const { player } of state.youthAcademy?.reserves ?? [])
    entries.push({ player, team: state.teams[player.teamId], source: 'academy' });
  for (const player of state.youthAcademy?.players ?? [])
    entries.push({player,team:state.teams[player.teamId],source:'camp'});
  for (const player of state.freeAgents) entries.push({ player, source: 'free' });
  return entries;
}

export function createdPlayers(state: PlayerPool) {
  return members(state).filter(({ player }) => player.customProfile);
}

export function customDraftOf(player: Player, year: number): CustomDraft {
  if (!player.customProfile || !player.originRegion) throw Error('未找到完整的自创资料。');
  const { attackSkill, defenseSkill, academy, microStyle } = player.customProfile;
  return {
    ...(validStyle(microStyle) ? { microStyle: { ...microStyle } } : {}),
    ...(validSkillScore(attackSkill) ? { attackSkill } : {}),
    ...(validSkillScore(defenseSkill) ? { defenseSkill } : {}),
    ...(academy ? { developmentMode: 'academy', potential: academy.potential } as const : {}),
    handle: player.handle, nationality: normalizeCountryRegion(player.nationality), age: year - player.customProfile.birthYear,
    originRegion: player.originRegion, role: player.role, agentPool: [...player.agentPool], traits: [...player.traits],
    aim: player.aim, gameSense: player.gameSense, clutch: player.clutch,
    utility: player.utility, composure: player.composure, leadership: player.iglCalling ?? player.iglReading ?? player.gameSense,
  };
}

// The form and the actual registration share normalization and validation.
// Unlike planRegistration this is safe to run while typing: it allocates no IDs.
export function draftIssues(state: PlayerPool, d: Pick<CustomDraft,'handle'|'nationality'|'age'|'developmentMode'|'potential'>, editing?: Player, year?: number) {
  const handle = clean(d.handle), nationality = normalizeCountryRegion(clean(d.nationality));
  const issues: Partial<Record<'handle'|'nationality'|'age'|'potential',string>> = {};
  if (!handle) issues.handle = '请先填写选手 ID。';
  else if (!/^[\p{L}\p{N}_.-]{1,16}$/u.test(handle) || !/[\p{L}\p{N}]/u.test(handle))
    issues.handle = 'ID 限 1–16 字，至少含一个文字或数字，可搭配下划线、点和短横线。';
  else if (members(state).some(({player:p}) => p.id !== editing?.id && clean(p.handle).toLowerCase() === handle.toLowerCase()))
    issues.handle = '该 ID 已在联盟或自由市场注册，请换一个。';
  if (!nationality) issues.nationality = '请填写国家/地区。';
  else if (!/^[\p{L}][\p{L}\p{M} ·.'-]{0,23}$/u.test(nationality))
    issues.nationality = '国家/地区须以文字开头，不含数字，限 24 字。';
  else if (!nationalityResidency(nationality) && nationality !== (editing ? normalizeCountryRegion(editing.nationality) : undefined))
    issues.nationality = '请填写可确定归属的国家/地区，如 CN、KR、US、TR。';
  if (!d.age) issues.age = '请填写年龄。';
  else if (!Number.isInteger(d.age) || d.age < 16 || (d.age > 45 && (!editing?.customProfile ||
    !year || year - editing.customProfile.birthYear !== d.age))) {
    issues.age = '年龄需为 16–45 的整数。';
  }
  if (!editing && d.developmentMode === 'academy') {
    if (d.age < 16 || d.age > 18) issues.age = '青训养成年龄须为 16–18 岁。';
    if (!validAcademyPotential(d.potential)) issues.potential = '青训潜力须为 86–99 的整数。';
  }
  return issues;
}

function profile(state: CareerState, d: CustomDraft, editing?: Player) {
  const issue = Object.values(draftIssues(state, d, editing, state.seasonYear))[0];
  if (issue) return fail(issue);
  const handle = clean(d.handle), nationality = normalizeCountryRegion(clean(d.nationality));
  if (!REGION_IDS.includes(d.originRegion) || !Object.prototype.hasOwnProperty.call(customRoles, d.role)) return fail('请选择有效赛区与定位。');
  if ([...RATING_DIMENSIONS, 'leadership' as const].some(k => !validSkillScore(d[k])))
    return fail('六维需为 50–99 的整数。');
  const attackSkill = d.attackSkill === undefined ? sideSkillScore(editing?.customProfile?.attackSkill) : d.attackSkill;
  const defenseSkill = d.defenseSkill === undefined ? sideSkillScore(editing?.customProfile?.defenseSkill) : d.defenseSkill;
  if (!validSkillScore(attackSkill) || !validSkillScore(defenseSkill)) return fail('个人进攻和防守需为 50–99 的整数。');
  const microStyle = d.microStyle === undefined ? editing?.customProfile?.microStyle : d.microStyle;
  if (microStyle != null && !validStyle(microStyle)) return fail('四项行为倾向需为 0–100 的整数。');
  const agentPool = canonicalAgentPool(d.agentPool);
  if (!agentPool) return fail('请至少选择一名特工，不能重复。');
  if(agentPool.length>AGENT_POOL_CAP&&(!editing||agentPool.length!==editing.agentPool.length||
    agentPool.some(id=>!editing.agentPool.includes(id))))return fail('绝活特工最多 6 名；旧档原有名单可保留。');
  if (!Array.isArray(d.traits) || !d.traits.length || d.traits.length > 2 ||
      new Set(d.traits).size !== d.traits.length || d.traits.some(id => !TRAIT_IDS.includes(id)))
    return fail('请选择 1–2 个不同的有效特质。');

  const academy = editing?.customProfile?.academy;
  if (editing && (d.developmentMode === 'academy') !== !!academy) return fail('创建后不能切换养成模式。');
  if (academy && (d.age !== state.seasonYear - editing!.customProfile!.birthYear || d.potential !== academy.potential ||
      RATING_DIMENSIONS.some(k => d[k] !== editing![k]) || d.leadership !== (editing!.iglCalling ?? editing!.iglReading ?? editing!.gameSense) ||
      attackSkill !== sideSkillScore(editing!.customProfile?.attackSkill) || defenseSkill !== sideSkillScore(editing!.customProfile?.defenseSkill)))
    return fail('青训年龄、潜力与数值由养成记录决定，不能手动改。');
  const rating = academy ? editing!.rating : projectCustomRating({ ...d, attackSkill, defenseSkill }, editing);
  if (!editing && d.developmentMode === 'academy' && (rating < 65 || rating > 72))
    return fail('青训初始综合评分须为 65–72。');
  const newAcademy = !editing && d.developmentMode === 'academy' ? {
    potential: d.potential!, initialRating: rating, points: 0, year: state.seasonYear, startRating: rating,
  } : academy;
  return { ok: true as const, fields: {
    handle, name: handle, nationality, originRegion: d.originRegion, residencyRegion: nationalityResidency(nationality),
    role: d.role, agentPool, traits: [...d.traits], rating,
    aim: d.aim, gameSense: d.gameSense, clutch: d.clutch, utility: d.utility, composure: d.composure,
    iglReading: d.leadership, iglCalling: d.leadership,
    customProfile: { birthYear: state.seasonYear - d.age,
      ...(newAcademy ? { academy: newAcademy } : {}),
      ...(microStyle ? { microStyle: { ...microStyle } } : {}),
      ...(attackSkill === NEUTRAL_SIDE_SKILL ? {} : { attackSkill }),
      ...(defenseSkill === NEUTRAL_SIDE_SKILL ? {} : { defenseSkill }) },
  } };
}

function createPlayer(state: CareerState, d: CustomDraft): RegistrationResult {
  const data = profile(state, d);
  if (!data.ok) return data;
  const key = globalThis.crypto?.randomUUID?.() ?? Date.now() + '-' + Math.random().toString(36).slice(2);
  return { ok: true, player: { id: 'created-' + key, teamId: 'free-agent',
    ...data.fields, marketValue: data.fields.rating * 1800 } };
}

// Never run install(), moveDynastyPlayer() or the official-player patch library on an edit.
// Require the current full ID too: a stale editor must not write through a transfer.
export function planCustomEdit(state: CareerState, id: string, d: CustomDraft) {
  if (!state.activeSlotId || !state.userTeamId || state.phase === 'LOBBY') return fail('请先进入生涯。');
  const entries = createdPlayers(state);
  const entry = entries.find(e => e.player.id === id);
  if (!entry) return fail('此自创选手已不在原名单，请重新选择。');
  const { player: previous, team, source } = entry;
  if (entries.some(e => e !== entry && playerKey(e.player) === playerKey(previous)))
    return fail('同一选手存在多份登记，未修改存档。');
  if (d.originRegion !== previous.originRegion) return fail('注册赛区不可更改，国家/地区可单独编辑。');
  const data = profile(state, d, previous);
  if (!data.ok) return data;
  const customProfile = { ...previous.customProfile!, ...data.fields.customProfile };
  // Clearing a specialty to neutral must remove its old saved override.
  if (d.microStyle === null) delete customProfile.microStyle;
  if (data.fields.customProfile.attackSkill === undefined) delete customProfile.attackSkill;
  if (data.fields.customProfile.defenseSkill === undefined) delete customProfile.defenseSkill;
  if (isYouth(previous) && (customProfile.birthYear!==previous.youth.birthYear || data.fields.rating>previous.youth.potential))
    return fail('不能修改青训出生年份，或将综合评分调过潜力上限。');
  const player = { ...previous, ...data.fields, customProfile };
  const replace = (p: Player) => p === previous ? player : p;
  const patch: Partial<CareerState> = {};
  if (source === 'free') patch.freeAgents = state.freeAgents.map(replace);
  else if (source === 'camp') {
    if (!isYouth(player)) return fail('无法保留青训合同与身份。');
    patch.youthAcademy = {...state.youthAcademy,players:state.youthAcademy.players.map(p=>p===previous ? player : p)};
  }
  else if (source === 'academy') {
    const academy = state.youthAcademy;
    patch.youthAcademy = { ...academy, reserves: academy.reserves.map(slot =>
      slot.player === previous ? { ...slot, player } : slot) };
  } else if (team) {
    const updated = { ...team, [source]: team[source]!.map(replace) };
    patch.teams = { ...state.teams, [team.id]: updated };
  } else return fail('原队伍不存在，请重新选择。');
  if (team && playerResidency(previous) !== playerResidency(player)) {
    const before = state.youthAcademy.reserves.map(s => s.player);
    const after = (patch.youthAcademy ?? state.youthAcademy).reserves.map(s => s.player);
    const issue = residencyError(team, patch.teams?.[team.id] ?? team, before, after);
    if (issue) return fail(issue);
  }
  return { ok: true as const, player, previous, patch };
}

export function eligibility(team: Team, outgoingId: string, residency: RegionId | null, academy: readonly Player[] = []) {
  const leaving = team.roster.find(p => p.id === outgoingId);
  if (outgoingId ? !leaving : team.roster.length>=5) return '请选择要替换的首发。';
  if (!leaving && registeredPlayers(team,academy).length>=MAX_REGISTERED) return rosterCapHint;
  if (!residency) return '国家/地区归属待核，暂不能注册。';
  const before=importCount(team,academy);
  return quotaError(team,before-Number(!!leaving&&isImport(leaving,team))+Number(residency!==team.region),before)??null;
}

export const rosterCapHint = '最多注册 7 人（5 首发 + 2 替补）';

export interface StarterReleaseReview {
  full: boolean; outgoing: string; incoming: string; key: string;
}
export function reviewStarterRelease(state: CareerState, input: CustomRegistration, outgoingId: string): StarterReleaseReview | null {
  if (!state.userTeamId || !state.activeSlotId) return null;
  const team = state.teams[state.userTeamId], player = team?.roster.find(p => p.id === outgoingId);
  if (!team || !player) return null;
  const agent = 'freeAgentId' in input ? state.freeAgents.find(p=>p.id===input.freeAgentId) : undefined;
  const incoming = 'draft' in input ? clean(input.draft.handle) : agent?.handle;
  if (!incoming) return null;
  const roster = registeredPlayers(team,state.youthAcademy.reserves.map(s=>s.player));
  const window = transferWindow(state);
  return { full:roster.length>=MAX_REGISTERED, outgoing:player.handle, incoming,
    key:JSON.stringify([state.activeSlotId,state.careerId,window.key,window.open,team.id,player.id,
      roster.map(p=>[p.id,p.handle,playerResidency(p)]),
      'draft' in input ? input.draft : [input.freeAgentId,agent!.handle,playerResidency(agent!)],
    ]) };
}

function install(team: Team, entrant: Player, outgoingId: string, freeAgents: Player[]) {
  const outgoing = team.roster.find(p => p.id === outgoingId)!;
  const player = moveDynastyPlayer(entrant, team.id);
  // A returning former captain may not displace a caller who is still starting.
  player.isIgl = !team.roster.some(p => p.id !== outgoingId && p.isIgl);
  delete player.customRelease;
  const roster = team.roster.map(p => p.id === outgoingId ? player : p);
  // Preserve released players' original IDs: old workshop edits may still be bound to this exact edition.
  const released = { ...outgoing, teamId: 'free-agent', originRegion: playerRegion(outgoing),
    customRelease: outgoing.customProfile ? undefined : clubKey(team.id) };
  return { player, released, team: { ...team, roster }, freeAgents: [...freeAgents.filter(p => p.id !== entrant.id), released] };
}

export function planWorkshopAcademyMove(state:CareerState,id:string,draft:CustomDraft) {
  const edited = planCustomEdit(state,id,draft);
  if (!edited.ok) return edited;
  const intake = academyIntake({...state,...edited.patch},edited.player,edited.previous.teamId==='free-agent'?'free':'bench');
  return intake.patch && intake.player
    ? {ok:true as const,player:intake.player,previous:edited.previous,patch:intake.patch} : fail(intake.message);
}

export function planRegistration(state: CareerState, input: CustomRegistration, dest: Destination) {
  const team = state.userTeamId && state.teams[state.userTeamId];
  if (!team || !state.activeSlotId || state.phase === 'LOBBY') return fail('请先进入生涯。');
  if (state.activeLiveMatch || state.preparation || state.activeChallengersMatch) return fail('本场备战或比赛已开始，请在结束后调整。');
  if (dest.kind === 'starter') {
    const review = reviewStarterRelease(state,input,dest.outgoingId);
    const full = registeredPlayers(team,state.youthAcademy.reserves.map(s=>s.player)).length >= MAX_REGISTERED;
    if ((full || dest.confirmRelease !== undefined) && (!review || dest.confirmRelease !== review.key))
      return fail(dest.confirmRelease === undefined ? '名单已满。请先确认原首发离队，或腾出一个替补位。' : '名单或选手已变化，请重新核对替换。');
  }
  let player: Player;
  if ('draft' in input) {
    if (dest.kind==='academy' && input.draft.developmentMode!=='academy')
      return fail('请选择青训养成模式，再送入青训营。');
    const created = createPlayer(state, input.draft);
    if (!created.ok) return created;
    player = created.player;
    if (dest.kind === 'market') return { ok: true as const, player, freeAgents: [...state.freeAgents, player] };
  } else {
    const agent = state.freeAgents.find(p => p.id === input.freeAgentId && (p.customProfile || p.customRelease === clubKey(team.id)));
    if (!agent) return fail('自由选手已签约或不在当前存档。');
    player = agent;
  }
  if (dest.kind === 'academy') {
    const result = academyIntake(state,player,'draft' in input?'new':'free');
    return result.patch && result.player
      ? {ok:true as const,player:result.player,academyPatch:result.patch} : fail(result.message);
  }
  if (dest.kind !== 'starter') return fail('请选择有效去向。');
  const error = eligibility(team, dest.outgoingId, playerResidency(player), state.youthAcademy.reserves.map(s => s.player));
  if (error) return fail(error);
  if (!dest.outgoingId) {
    const incoming=moveDynastyPlayer(player,team.id);
    incoming.isIgl=!team.roster.some(p=>p.isIgl);
    delete incoming.customRelease;
    const next={...team,roster:[...team.roster,incoming]};
    const book=state.transferMarket,custom=defaultContract(incoming,false);
    const terms={...custom,expiresAfter:state.seasonYear+custom.years-1};
    const transferMarket=news({...book,contracts:{...book.contracts,[playerKey(incoming)]:terms},
      inbox:book.inbox.filter(b=>b.playerId!==player.id)},state.seasonYear,'sign',[team],[incoming],incoming.handle+' 补入空缺首发');
    return {ok:true as const,player:incoming,team:next,freeAgents:state.freeAgents.filter(p=>p.id!==player.id),transferMarket};
  }
  const installed = install(team, player, dest.outgoingId, state.freeAgents);
  if (dest.confirmRelease === undefined) return { ok: true as const, ...installed };
  const outgoing = team.roster.find(p=>p.id===dest.outgoingId)!;
  const book = state.transferMarket, previous = contractOf(book,outgoing);
  const priorOffer = contractOf(book,player), signed = defaultContract(installed.player,false);
  const transferMarket = news({
    ...book,
    contracts:{
      ...book.contracts, [playerKey(outgoing)]:{...defaultContract(installed.released,true),value:previous.value,salary:previous.salary},
      [playerKey(installed.player)]:{...signed,value:priorOffer.value,salary:priorOffer.salary},
    },
    inbox:book.inbox.filter(b=>b.playerId!==outgoing.id),
  },state.seasonYear,'free',[team],[installed.player,outgoing],installed.player.handle + ' 加入首发 · ' + outgoing.handle + ' 转为自由身');
  return { ok: true as const, ...installed, transferMarket };
}

/** AI clubs bid only for a genuine starter upgrade. No score RNG, no alteration of a match in progress. */
export function customSuitors(state: Market & Partial<Pick<CareerState, 'youthAcademy'>>, player: Player) {
  const residency = playerResidency(player);
  if (!player.customProfile || !residency) return [];
  const bids: { team: Team; outgoingId: string; fit: number }[] = [];
  for (const team of Object.values(state.teams)) {
    if (team.id === state.userTeamId) continue;
    let best: typeof bids[number] | undefined;
    for (const p of team.roster) {
      const gain = player.rating - p.rating;
      if (gain <= 0 || (p.role !== player.role && p.role !== 'Flex' && player.role !== 'Flex')) continue;
      if (eligibility(team, p.id, residency, state.youthAcademy?.reserves.map(s => s.player))) continue;
      const fit = gain + (team.region === residency ? 3 : 0) + (p.role === player.role ? 2 : 0)
        + (p.isIgl ? ((player.iglCalling ?? 80) - (p.iglCalling ?? 80)) / 4 : 0);
      if (fit > (best?.fit ?? 0)) best = { team, outgoingId: p.id, fit };
    }
    if (best) bids.push(best);
  }
  return bids.sort((a,b) => b.fit - a.fit || a.team.id.localeCompare(b.team.id));
}

export function settleCustomMarket(state: CareerState, match?: ScheduleMatch): Partial<CareerState> {
  if (!state.userTeamId || !transferWindow(state).open ||
      (match && ![match.teamAId, match.teamBId].includes(state.userTeamId)) ||
      state.activeLiveMatch || state.preparation) return {};
  const released = new Set((state.transferMarket.news??[]).filter(n=>n.operation==='expiry' &&
    (state.transferMarket.window??0)-n.window<=2).flatMap(n=>n.players));
  const available = state.freeAgents.filter(p => p.customProfile && !released.has(playerKey(p))).sort((a,b) => b.rating - a.rating);
  if (!available.length) return {};
  const teams = { ...state.teams };
  const signed = new Set<string>();
  let transferMarket = state.transferMarket;
  const held = new Set([transferMarket.loan?.partnerId,transferMarket.talk?.sellerId,
    ...transferMarket.inbox.map(b => b.buyerId)]);
  const cooling = new Set((transferMarket.news ?? [])
    .filter(n => (transferMarket.window ?? 0) - n.window <= 2).flatMap(n => n.clubs));
  const contracts = { ...transferMarket.contracts };
  let freeAgents = state.freeAgents;
  for (const player of available) {
    if (player.id === transferMarket.talk?.targetId) continue;
    const terms = { ...defaultContract(player,false), years:1 };
    const bid = customSuitors(state, player).find(b => !held.has(b.team.id) && !signed.has(b.team.id)
      && !cooling.has(clubKey(b.team.id)) && b.team.budget >= terms.salary + Math.max(10000, .08 * b.team.budget));
    if (!bid) continue;
    const result = install(bid.team, player, bid.outgoingId, freeAgents);
    if (registrationError(state,result.team)) continue;
    const released = bid.team.roster.find(p => p.id === bid.outgoingId)!;
    contracts[playerKey(player)] = { ...terms, prepaidThrough:state.seasonYear+Number(state.phase==='COMPLETED') };
    contracts[playerKey(released)] = defaultContract(released,true);
    teams[bid.team.id] = { ...result.team, budget:bid.team.budget-terms.salary };
    transferMarket = news(transferMarket,state.seasonYear,'free',[bid.team],[player,released],
      bid.team.shortName + ' 免签 ' + player.handle + ' · ' + released.handle + ' 转为自由身');
    freeAgents = result.freeAgents;
    signed.add(bid.team.id);
  }
  return signed.size ? { teams, freeAgents, transferMarket:{...transferMarket, contracts} } : {};
}

// Dynasty rollover can re-register an official player or dissolve a club. Never duplicate a starter.
export function carryCustomMarket(previous: Pick<Market, 'teams' | 'freeAgents'>, teams: Market['teams']) {
  const active = new Set(starters(teams).map(playerKey));
  const displaced = starters(previous.teams).filter(p => p.customProfile && !active.has(playerKey(p)));
  return previous.freeAgents.filter(p => !active.has(playerKey(p))).concat(
    displaced.map(p => ({ ...p, teamId: 'free-agent' })),
  );
}
