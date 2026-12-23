import { canonicalAgentPool } from '../data/agentCatalog';
import { historicalEdition, parseHistoricalYear, SEASON_YEARS } from '../data/eras/historicalSeasons';
import { projectV23Edit, RATING_DIMENSIONS } from '../data/playerRatingsV23';
import { computeLegacyPlayerRating, CONTRACTED_PLAYERS_2026, contractedPlayers, FREE_AGENTS_2026 } from '../data/teams2026';
import type { Player, Team } from '../types';

export type EditorScope = 'slot' | 'global';
export type PlayerEdit = Pick<Player, 'aim' | 'gameSense' | 'clutch' | 'utility' | 'composure' | 'role' | 'agentPool'>;
export type PlayerPatches = Record<string, PlayerEdit>;
export interface PlayerLibrary {
  version: 1;
  players: (PlayerEdit & { id: string })[];
}

const attributes = RATING_DIMENSIONS;
const allowedFields = [...attributes, 'role', 'agentPool'];
const roles = ['Duelist', 'Initiator', 'Controller', 'Sentinel', 'Flex'];
const globalKey = 'vct_player_editor_v1';
export const MAX_PATCH_BYTES = 512 * 1024;

type Roster = { teams: Record<string, Team>; freeAgents: Player[] };
const playersIn = ({ teams, freeAgents }: Roster) =>
  Object.values(teams).flatMap(contractedPlayers).concat(freeAgents);

// Match the identity convention in dynasty.ts: a trade changes the club prefix, not the player.
const identity = (id: string) => id.split(':p:').at(-1)!;
const official = new Map<string, Player>();
const byYear = new Map<number, Map<string, Player>>();
function registerYear(year:number, teams:readonly Team[]) {
  const roster=new Map<string,Player>();
  for (const team of teams) for (const player of contractedPlayers(team)) {
    // Generated future placeholders deliberately have no published profile.
    if(year===2027 && !/^vlr-[1-9]\d*$/.test(identity(player.id))) continue;
    official.set(player.id,player);
    roster.set(identity(player.id),player);
  }
  byYear.set(year,roster);
}
let registered2027: readonly Team[]|undefined;
function sync2027() {
  const teams=historicalEdition(2027).playableTeams;
  if(!teams.length || teams===registered2027) return;
  registerYear(2027,teams);
  registered2027=teams;
}
for (const player of [...CONTRACTED_PLAYERS_2026, ...FREE_AGENTS_2026]) official.set(player.id, player);
for (const year of SEASON_YEARS) {
  if(year!==2027) registerYear(year,historicalEdition(year).playableTeams);
}

function sourcePlayer(id: string): Player | undefined {
  sync2027();
  const exact = official.get(id);
  if (exact || !id.includes(':p:')) return exact;
  const year = parseHistoricalYear(id);
  const key = identity(id);
  if (!year) return official.get(key);
  // A continuing dynasty can retain someone who left the next year's published roster.
  for (let y: number = year; y >= SEASON_YEARS[0]; y--) {
    const player = byYear.get(y)?.get(key);
    if (player) return player;
  }
}

export function officialPlayer(id: string): Player | undefined {
  const p = sourcePlayer(id);
  return p && { ...p, agentPool: [...p.agentPool], traits: [...p.traits] };
}

export function editOf({ aim, gameSense, clutch, utility, composure, role, agentPool }: PlayerEdit): PlayerEdit {
  return { aim, gameSense, clutch, utility, composure, role, agentPool: [...agentPool] };
}

const draftKey = (edit: PlayerEdit) => JSON.stringify([edit.role, edit.agentPool, ...attributes.map(k => edit[k])]);
function pairedGrowth(p: Player, edit: PlayerEdit) {
  const growth = p.development?.editorGrowth;
  return growth?.draft === draftKey(edit) && Array.isArray(growth.locks) &&
    growth.locks.every(k => attributes.includes(k)) &&
    [growth.rating, ...attributes.map(k => growth[k])].every(n => Number.isInteger(n) && n >= 1 && n <= 99)
    ? growth : undefined;
}

export function editedSkillLocks(p: Player, edit: PlayerEdit) {
  const previous = pairedGrowth(p, edit);
  if (previous) return previous.locks;
  const original = sourcePlayer(p.id);
  return original ? attributes.filter(k => original[k] !== edit[k]) : [];
}

export function rememberEditedGrowth(p: Player, edit: PlayerEdit, locks: ReturnType<typeof editedSkillLocks>): Player {
  if (!p.development) return p;
  const { rating, aim, gameSense, clutch, utility, composure } = p;
  return { ...p, development: { ...p.development,
    editorGrowth: { draft:draftKey(edit), locks, rating, aim, gameSense, clutch, utility, composure } } };
}

function sameDraft(a: PlayerEdit, b: PlayerEdit) {
  return a.role === b.role && a.agentPool.length === b.agentPool.length &&
    a.agentPool.every((agent, i) => agent === b.agentPool[i]);
}

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype;
}

function requireFields(obj: Record<string, unknown>, fields: readonly string[]) {
  if (Object.keys(obj).length !== fields.length || fields.some(k => !Object.prototype.hasOwnProperty.call(obj, k))) {
    throw new Error('补丁字段缺失或包含不允许的字段。');
  }
}

function checkedEdit(value: unknown): PlayerEdit {
  if (!record(value)) throw new Error('选手数据应为对象。');
  requireFields(value, allowedFields);
  for (const key of attributes) {
    const score = value[key];
    if (typeof score !== 'number' || !Number.isInteger(score) || score < 50 || score > 99) {
      throw new Error('五维必须是 50 至 99 的整数。');
    }
  }
  if (typeof value.role !== 'string' || !roles.includes(value.role)) throw new Error('主定位不合法。');
  const pool = canonicalAgentPool(value.agentPool);
  if (!pool) {
    throw new Error('请至少选择一个招牌特工，特工不能重复或不存在。');
  }
  return { ...editOf(value as PlayerEdit), agentPool: pool };
}

export function libraryOf(patches: PlayerPatches): PlayerLibrary {
  return { version: 1, players: Object.keys(patches).sort().map(id => ({ id, ...editOf(patches[id]!) })) };
}

export function readLibrary(input: unknown, slot?: Roster, deferStored2027 = false): PlayerPatches {
  sync2027();
  if (typeof input === 'string') {
    if (input.length > MAX_PATCH_BYTES || new TextEncoder().encode(input).length > MAX_PATCH_BYTES) {
      throw new Error('补丁文件不能超过 512 KB。');
    }
    try { input = JSON.parse(input); } catch { throw new Error('无法读取 JSON 补丁，请检查文件格式。'); }
  }
  if (!record(input) || input.version !== 1 || !Array.isArray(input.players)) throw new Error('补丁版本或格式不支持。');
  requireFields(input, ['version', 'players']);
  const allowed = slot ? new Map(playersIn(slot).map(p => [p.id,p])) : official;
  const deferred=(id:unknown):id is string => deferStored2027 && !slot && !registered2027 &&
    typeof id==='string' && /^hist-2027:[a-z0-9_-]+:p:vlr-[1-9]\d*$/.test(id);
  // A previous session may have saved 2027 preferences before the lazy catalogue
  // is available. Keep structurally valid records; exact IDs are checked on use.
  if (input.players.length > allowed.size + (deferStored2027 && !registered2027 ? 300 : 0))
    throw new Error('补丁中的选手数超出当前范围。');
  const seen = new Set<string>();
  const patches: PlayerPatches = {};
  for (const entry of input.players) {
    if (!record(entry) || !Object.prototype.hasOwnProperty.call(entry, 'id')) throw new Error('补丁中缺少选手 ID。');
    const { id, ...raw } = entry;
    if (deferred(id)) {
      if(seen.has(id)) throw new Error('选手 ID 不存在或重复。');
      seen.add(id);
      patches[id]=checkedEdit(raw);
      continue;
    }
    if (typeof id !== 'string' || !allowed.has(id)) throw new Error('补丁含有不属于当前范围的选手，请确认赛季与存档。');
    const base = sourcePlayer(id);
    if (!base || seen.has(id)) throw new Error('选手 ID 不存在或重复。');
    seen.add(id);
    const edit = checkedEdit(raw);
    const player = allowed.get(id);
    if (!sameDraft(base, edit) || attributes.some(key => edit[key] !== base[key]) ||
        (slot && player && pairedGrowth(player, edit))) patches[id] = edit;
  }
  return patches;
}

export function readGlobalLibrary(): PlayerPatches {
  try {
    const raw = globalThis.localStorage?.getItem(globalKey);
    return raw ? readLibrary(raw,undefined,true) : {};
  } catch {
    // Bad preferences or blocked localStorage must not prevent old saves from opening.
    return {};
  }
}

export function writeGlobalLibrary(patches: PlayerPatches) {
  const raw = JSON.stringify(libraryOf(patches));
  if (new TextEncoder().encode(raw).length > MAX_PATCH_BYTES) throw new Error('默认库超出 512 KB，请先精简部分选手。');
  try {
    if (typeof window !== 'undefined' && !globalThis.localStorage) throw new Error();
    globalThis.localStorage?.setItem(globalKey, raw);
  } catch {
    throw new Error('个人默认库未保存，浏览器本地存储不可用或空间不足。');
  }
}

export function ratingForEdit(player: Player, edit: PlayerEdit): number {
  const sameRatingInputs = (base: Player) => base.role === edit.role && attributes.every(key => base[key] === edit[key]);
  if (sameRatingInputs(player)) return player.rating;
  const source = sourcePlayer(player.id);
  if (source && sameRatingInputs(source)) return source.rating;
  return (source && projectV23Edit(source.id, edit, player.isIgl ?? false)) ?? computeLegacyPlayerRating(edit);
}

export function editedPlayer(player: Player, patches: PlayerPatches): Player {
  const edit = patches[player.id];
  if (!edit) return player;
  const growth = pairedGrowth(player, edit);
  if (!growth) return { ...player, ...editOf(edit), rating: ratingForEdit(player, edit) };
  const { rating, aim, gameSense, clutch, utility, composure } = growth;
  return { ...player, ...editOf(edit), rating, aim, gameSense, clutch, utility, composure };
}

function updatePatched(team: Team, patches: PlayerPatches, update: (player: Player) => Player): Team {
  if (!contractedPlayers(team).some(p => patches[p.id])) return team;
  return {
    ...team, roster: team.roster.map(update),
    ...(team.reserves ? { reserves: team.reserves.map(update) } : {}),
  };
}

export function projectTeam(team: Team, patches: PlayerPatches): Team {
  return updatePatched(team, patches, p => editedPlayer(p, patches));
}

// Strip only editable fields. Club membership, traits, prices, and all historical records stay intact.
function originalPlayer(player: Player): Player {
  const source = sourcePlayer(player.id);
  return source ? { ...player, ...editOf(source), rating: source.rating } : player;
}

export function baseRoster({ teams, freeAgents, playerPatches }: Roster & { playerPatches: PlayerPatches },
  editedAgain?: PlayerPatches): Roster {
  if (!Object.keys(playerPatches).length) return { teams, freeAgents };
  const restore = (p: Player) => {
    if (!playerPatches[p.id]) return p;
    const original = originalPlayer(p);
    // Saving/transfer keeps growth; deliberately replacing/resetting the draft reopens its baseline.
    if (editedAgain && original.development?.editorGrowth &&
        (!editedAgain[p.id] || !pairedGrowth(original, editedAgain[p.id]!))) {
      const { editorGrowth:_, ...development } = original.development;
      return { ...original, development };
    }
    return original;
  };
  const base = { ...teams };
  for (const team of Object.values(teams)) {
    base[team.id] = updatePatched(team, playerPatches, restore);
  }
  return { teams: base, freeAgents: freeAgents.map(restore) };
}

export function applyLibrary({ teams, freeAgents }: Roster, patches: PlayerPatches) {
  if (!Object.keys(patches).length) return { teams, freeAgents, playerPatches: {} as PlayerPatches };
  const playerPatches: PlayerPatches = {};
  for (const p of playersIn({ teams, freeAgents })) {
    if (patches[p.id]) playerPatches[p.id] = editOf(patches[p.id]!);
  }
  return {
    playerPatches,
    teams: Object.fromEntries(Object.entries(teams).map(([id, team]) => [id, projectTeam(team, playerPatches)])),
    freeAgents: freeAgents.map(p => editedPlayer(p, playerPatches)),
  };
}

export function carryEdits(roster: Roster, previous: PlayerPatches) {
  if (!Object.keys(previous).length) return applyLibrary(roster, previous);
  const byPlayer = new Map(Object.entries(previous).map(([id, edit]) => [identity(id), edit]));
  const patches: PlayerPatches = {};
  for (const p of playersIn(roster)) {
    const edit = byPlayer.get(identity(p.id));
    if (edit) patches[p.id] = edit;
  }
  return applyLibrary(roster, patches);
}

// The fast engine already reads roster OVR. Only changed drafts need the 2D fit delta.
export function originalDraft(team: Team): Team | undefined {
  if (!team.roster.some(p => {
    const source = sourcePlayer(p.id);
    return source && !sameDraft(p, source);
  })) return;
  return { ...team, roster: team.roster.map(originalPlayer) };
}

export function changeEdit(current: PlayerPatches, id: string, edit: PlayerEdit | null, slot?: Roster) {
  sync2027();
  const allowed = slot ? playersIn(slot).some(p => p.id === id) : official.has(id);
  const source = sourcePlayer(id);
  if (!allowed || !source) throw new Error('该选手不属于当前范围，请重新选择。');
  const next = { ...current };
  if (edit !== null) {
    const checked = checkedEdit(edit);
    if (!sameDraft(source, checked) || attributes.some(key => checked[key] !== source[key])) {
      next[id] = checked;
      return next;
    }
  }
  delete next[id];
  return next;
}
