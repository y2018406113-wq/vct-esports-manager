import { canonicalAgentPool } from '../data/agentCatalog';
import { RATING_DIMENSIONS } from '../data/playerRatingsV23';
import { REGION_IDS } from '../data/regions';
import { NEUTRAL_SIDE_SKILL, projectCustomRating, sideSkillScore, validSkillScore } from '../data/playerSideSkills';
import { validStyle } from '../data/playerStyle';
import { TRAIT_IDS } from '../data/traits';
import type { MicroStyle, PersonalSideSkills, Player, PlayerAttributes, PlayerRole, ScheduleMatch, Team } from '../types';
import { clubKey, moveDynastyPlayer } from './dynasty';
import { isImport, MAX_IMPORTS, playerKey, playerRegion } from './playerRegions';
import type { CareerState } from './useCareerStore';
import { defaultContract, news, registrationError } from './transferEngine';
import { transferWindow } from './transferWindow';

export type CustomDraft = PlayerAttributes & PersonalSideSkills & Pick<Player, 'handle' | 'nationality' | 'role' | 'agentPool' | 'traits'> & {
  age: number;
  originRegion: NonNullable<Player['originRegion']>;
  leadership: number;
  microStyle?: MicroStyle | null; // null explicitly restores automatic calibration
};
export type Destination = { kind: 'market' } | { kind: 'starter'; outgoingId: string };
export type CustomRegistration = { draft: CustomDraft } | { freeAgentId: string };
export type RegistrationResult = { ok: false; reason: string } | { ok: true; player: Player };
export const customRoles: Record<PlayerRole, string> = {
  Duelist: '决斗', Initiator: '先锋', Controller: '控场', Sentinel: '哨位', Flex: '自由人',
};
export const templates = {
  rookie: { aim: 78, gameSense: 78, clutch: 76, utility: 79, composure: 77, leadership: 76 },
  star: { aim: 95, gameSense: 90, clutch: 91, utility: 86, composure: 92, leadership: 87 },
};

type Market = Pick<CareerState, 'teams' | 'freeAgents' | 'userTeamId'>;
const starters = (teams: Market['teams']) => Object.values(teams).flatMap(t => t.roster);
const clean = (s: string) => typeof s === 'string' ? s.normalize('NFKC').trim() : '';
const fail = (reason: string) => ({ ok: false as const, reason });

type PlayerPool = Pick<Market, 'teams' | 'freeAgents'> & Partial<Pick<CareerState, 'youthAcademy'>>;
type Club = Team & { reserves?: Player[] };
type Entry = { player: Player; team?: Club; source: 'roster' | 'reserves' | 'academy' | 'free' };

// The live containers are the index. No second registry to migrate, clone or desynchronise after a move.
function members(state: PlayerPool): Entry[] {
  const entries: Entry[] = [];
  for (const team of Object.values<Club>(state.teams)) {
    for (const player of team.roster) entries.push({ player, team, source: 'roster' });
    for (const player of team.reserves ?? []) entries.push({ player, team, source: 'reserves' });
  }
  for (const { player } of state.youthAcademy?.reserves ?? [])
    entries.push({ player, team: state.teams[player.teamId], source: 'academy' });
  for (const player of state.freeAgents) entries.push({ player, source: 'free' });
  return entries;
}

export function createdPlayers(state: PlayerPool) {
  return members(state).filter(({ player }) => player.customProfile);
}

export function customDraftOf(player: Player, year: number): CustomDraft {
  if (!player.customProfile || !player.originRegion) throw Error('未找到完整的自创资料。');
  const { attackSkill, defenseSkill, microStyle } = player.customProfile;
  return {
    ...(validStyle(microStyle) ? { microStyle: { ...microStyle } } : {}),
    ...(validSkillScore(attackSkill) ? { attackSkill } : {}),
    ...(validSkillScore(defenseSkill) ? { defenseSkill } : {}),
    handle: player.handle, nationality: player.nationality, age: year - player.customProfile.birthYear,
    originRegion: player.originRegion, role: player.role, agentPool: [...player.agentPool], traits: [...player.traits],
    aim: player.aim, gameSense: player.gameSense, clutch: player.clutch,
    utility: player.utility, composure: player.composure, leadership: player.iglCalling ?? player.iglReading ?? player.gameSense,
  };
}

// The form and the actual registration share normalization and validation.
// Unlike planRegistration this is safe to run while typing: it allocates no IDs.
export function draftIssues(state: PlayerPool, d: Pick<CustomDraft,'handle'|'nationality'|'age'>, editing?: Player, year?: number) {
  const handle = clean(d.handle), nationality = clean(d.nationality);
  const issues: Partial<Record<'handle'|'nationality'|'age',string>> = {};
  if (!handle) issues.handle = '请先填写选手 ID。';
  else if (!/^[\p{L}\p{N}_.-]{1,16}$/u.test(handle) || !/[\p{L}\p{N}]/u.test(handle))
    issues.handle = 'ID 限 1–16 字，至少含一个文字或数字，可搭配下划线、点和短横线。';
  else if (members(state).some(({player:p}) => p.id !== editing?.id && clean(p.handle).toLowerCase() === handle.toLowerCase()))
    issues.handle = '该 ID 已在联盟或自由市场注册，请换一个。';
  if (!nationality) issues.nationality = '请填写国籍。';
  else if (!/^[\p{L}][\p{L}\p{M} ·.'-]{0,23}$/u.test(nationality))
    issues.nationality = '国籍须以文字开头，不含数字，限 24 字。';
  if (!d.age) issues.age = '请填写年龄。';
  else if (!Number.isInteger(d.age) || d.age < 16 || (d.age > 45 && (!editing?.customProfile ||
    !year || year - editing.customProfile.birthYear !== d.age))) {
    issues.age = '年龄需为 16–45 的整数。';
  }
  return issues;
}

function profile(state: CareerState, d: CustomDraft, editing?: Player) {
  const issue = Object.values(draftIssues(state, d, editing, state.seasonYear))[0];
  if (issue) return fail(issue);
  const handle = clean(d.handle), nationality = clean(d.nationality);
  if (!REGION_IDS.includes(d.originRegion) || !Object.hasOwn(customRoles, d.role)) return fail('请选择有效赛区与定位。');
  if ([...RATING_DIMENSIONS, 'leadership' as const].some(k => !validSkillScore(d[k])))
    return fail('六维需为 50–99 的整数。');
  const attackSkill = d.attackSkill === undefined ? sideSkillScore(editing?.customProfile?.attackSkill) : d.attackSkill;
  const defenseSkill = d.defenseSkill === undefined ? sideSkillScore(editing?.customProfile?.defenseSkill) : d.defenseSkill;
  if (!validSkillScore(attackSkill) || !validSkillScore(defenseSkill)) return fail('个人进攻和防守需为 50–99 的整数。');
  const microStyle = d.microStyle === undefined ? editing?.customProfile?.microStyle : d.microStyle;
  if (microStyle != null && !validStyle(microStyle)) return fail('四项行为倾向需为 0–100 的整数。');
  const agentPool = canonicalAgentPool(d.agentPool);
  if (!agentPool) return fail('请至少选择一名特工，不能重复。');
  if (!Array.isArray(d.traits) || !d.traits.length || d.traits.length > 2 ||
      new Set(d.traits).size !== d.traits.length || d.traits.some(id => !TRAIT_IDS.includes(id)))
    return fail('请选择 1–2 个不同的有效特质。');

  return { ok: true as const, fields: {
    handle, name: handle, nationality, originRegion: d.originRegion,
    role: d.role, agentPool, traits: [...d.traits], rating: projectCustomRating({ ...d, attackSkill, defenseSkill }, editing),
    aim: d.aim, gameSense: d.gameSense, clutch: d.clutch, utility: d.utility, composure: d.composure,
    iglReading: d.leadership, iglCalling: d.leadership,
    customProfile: { birthYear: state.seasonYear - d.age,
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
  if (d.originRegion !== previous.originRegion) return fail('注册赛区不可更改，国籍可单独编辑。');
  const data = profile(state, d, previous);
  if (!data.ok) return data;
  const customProfile = { ...previous.customProfile!, ...data.fields.customProfile };
  // Clearing a specialty to neutral must remove its old saved override.
  if (d.microStyle === null) delete customProfile.microStyle;
  if (data.fields.customProfile.attackSkill === undefined) delete customProfile.attackSkill;
  if (data.fields.customProfile.defenseSkill === undefined) delete customProfile.defenseSkill;
  const player = { ...previous, ...data.fields, customProfile };
  const replace = (p: Player) => p === previous ? player : p;
  const patch: Partial<CareerState> = {};
  if (source === 'free') patch.freeAgents = state.freeAgents.map(replace);
  else if (source === 'academy') {
    const academy = state.youthAcademy;
    patch.youthAcademy = { ...academy, reserves: academy.reserves.map(slot =>
      slot.player === previous ? { ...slot, player } : slot) };
  } else if (team) {
    const updated = { ...team, [source]: team[source]!.map(replace) };
    patch.teams = { ...state.teams, [team.id]: updated };
  } else return fail('原队伍不存在，请重新选择。');
  return { ok: true as const, player, previous, patch };
}

export function eligibility(team: Team, outgoingId: string, region: CustomDraft['originRegion']) {
  if (team.roster.length !== 5 || !team.roster.some(p => p.id === outgoingId)) return '请选择要替换的首发。';
  const kept = team.roster.filter(p => p.id !== outgoingId);
  if (kept.some(p => !playerRegion(p))) return '有选手所属赛区不明，暂时无法签约。';
  const count = kept.filter(p => isImport(p, team)).length + Number(region !== team.region);
  return count > MAX_IMPORTS ? '签约后将有 ' + count + ' 名外援，每队最多 ' + MAX_IMPORTS + ' 名。请调整替换人选。' : null;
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
  return { player, team: { ...team, roster }, freeAgents: [...freeAgents.filter(p => p.id !== entrant.id), released] };
}

export function planRegistration(state: CareerState, input: CustomRegistration, dest: Destination) {
  const team = state.userTeamId && state.teams[state.userTeamId];
  if (!team || !state.activeSlotId || state.phase === 'LOBBY') return fail('请先进入生涯。');
  if (state.activeLiveMatch || state.preparation) return fail('本场备战或比赛已开始，请在结束后调整。');
  let player: Player;
  if ('draft' in input) {
    const created = createPlayer(state, input.draft);
    if (!created.ok) return created;
    player = created.player;
    if (dest.kind === 'market') return { ok: true as const, player, freeAgents: [...state.freeAgents, player] };
  } else {
    const agent = state.freeAgents.find(p => p.id === input.freeAgentId && (p.customProfile || p.customRelease === clubKey(team.id)));
    if (!agent) return fail('自由选手已签约或不在当前存档。');
    player = agent;
  }
  if (dest.kind !== 'starter' || !player.originRegion) return fail('请选择有效去向。');
  const error = eligibility(team, dest.outgoingId, player.originRegion);
  if (error) return fail(error);
  return { ok: true as const, ...install(team, player, dest.outgoingId, state.freeAgents) };
}

/** AI clubs bid only for a genuine starter upgrade. No score RNG, no alteration of a match in progress. */
export function customSuitors(state: Market, player: Player) {
  if (!player.customProfile || !player.originRegion) return [];
  const bids: { team: Team; outgoingId: string; fit: number }[] = [];
  for (const team of Object.values(state.teams)) {
    if (team.id === state.userTeamId) continue;
    let best: typeof bids[number] | undefined;
    for (const p of team.roster) {
      const gain = player.rating - p.rating;
      if (gain <= 0 || (p.role !== player.role && p.role !== 'Flex' && player.role !== 'Flex')) continue;
      if (eligibility(team, p.id, player.originRegion)) continue;
      const fit = gain + (team.region === player.originRegion ? 3 : 0) + (p.role === player.role ? 2 : 0)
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
  const available = state.freeAgents.filter(p => p.customProfile).sort((a,b) => b.rating - a.rating);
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
    contracts[playerKey(player)] = terms;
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
