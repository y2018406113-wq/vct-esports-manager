import { createSeededRng } from './SeededRng';
import { AGENTS_BY_ID, WEAPONS, WEAPONS_BY_ID } from '../data';
import { canonicalAgentId } from '../data/agentCatalog';
import { readyWeaponUlt } from './ProAbilities';
import type {
  ArmorTier,
  BuyStrategy,
  BuyTagLabel,
  BuyTier,
  CoachBuyOrder,
  CounterBuyRecord,
  LivePlayerState,
  MapId,
  Player,
  PlayerRole,
  PlayerBuyDetail,
  TeamEconomyState,
  TeamSide,
} from '../types';

const PRIMARY_SNIPER_AIM = 90; // Existing full-buy Duelist qualification.
const ELITE_SNIPER_AIM = 92; // Existing high sniper preference, additionally requires actual specialisation.

export const MAX_CREDITS = 9000;
export const PISTOL_ROUND_CREDITS = 800;
export const OVERTIME_ROUND_CREDITS = 5000;
export const WIN_ROUND_BONUS = 3000;
export const SPIKE_PLANT_BONUS = 300;
export const KILL_CREDIT_REWARD = 200;
export const LOSER_SAVE_BONUS = 1000;
export const LOSS_STREAK_BONUSES = [1900, 2400, 2900] as const;

export const LIGHT_ARMOR_COST = 400;
export const HEAVY_ARMOR_COST = 1000;

export const WEAPON_TIER_ORDER: Record<string, number> = {
  classic: 0,
  shorty: 1,
  frenzy: 1,
  ghost: 1,
  bandit: 2,
  stinger: 2,
  bucky: 3,
  marshal: 3,
  sheriff: 3,
  spectre: 4,
  ares: 4,
  judge: 4,
  bulldog: 5,
  guardian: 6,
  outlaw: 6,
  odin: 7,
  phantom: 8,
  vandal: 8,
  warden: 8,
  operator: 9,
};

export const HIGH_VALUE_WEAPONS = new Set<string>([
  'vandal',
  'phantom',
  'warden',
  'operator',
  'odin',
  'guardian',
  'outlaw',
  'bulldog',
]);

export const SIDEARM_WEAPON_IDS = new Set(WEAPONS.filter(w => w.category === 'Sidearm').map(w => w.id));

/** Chamber 兼容：canonical ID 为 'chamber'（中文名「尚勃勒」经 agentCatalog 归一）。 */
export function isChamberAgent(agentId: string): boolean {
  return canonicalAgentId(agentId) === 'chamber';
}

export interface KeyBuyRoundParams {
  roundNumber: number;
  ownScore: number;
  oppScore: number;
}

/**
 * 关键局（禁 ECO / 禁经济保枪）：第 12、24 回合、任一方赛点，以及所有加时回合。
 * 赛点定义：任一方已达 12 分（再赢一回合即可拿下地图，先下半场亦然），
 * 或双方 11:11（下一回合胜者即达赛点）。加时赛每回合均为赛点。
 */
export function isKeyBuyRound(params: KeyBuyRoundParams): boolean {
  const { roundNumber, ownScore, oppScore } = params;
  if (roundNumber === 12 || roundNumber === 24 || roundNumber >= 25) return true;
  if (ownScore >= 12 || oppScore >= 12) return true;
  if (ownScore === 11 && oppScore === 11) return true;
  return false;
}

export function mapBuyStrategyToBuyLabel(strategy: BuyStrategy): BuyTagLabel {
  switch (strategy) {
    case 'PISTOL':
      return 'PISTOL';
    case 'ECO':
      return 'ECO';
    case 'HALF_BUY':
      return 'SEMI';
    case 'FORCE_BUY':
      return 'FORCE BUY';
    case 'BONUS':
      return 'BONUS';
    case 'FULL_BUY':
    case 'OVERTIME':
      return 'FULL BUY';
  }
}

export function clampCredits(value: number): number {
  return Math.max(0, Math.min(MAX_CREDITS, Math.round(value)));
}

export function getLossStreakBonus(consecutiveLosses: number): number {
  if (consecutiveLosses <= 0) return LOSS_STREAK_BONUSES[0];
  const idx = Math.min(LOSS_STREAK_BONUSES.length - 1, consecutiveLosses - 1);
  return LOSS_STREAK_BONUSES[idx] ?? 2900;
}

export function getRoundStartCredits(
  roundNumber: number,
  carriedCredits: number,
): number {
  if (roundNumber === 1 || roundNumber === 13) {
    return PISTOL_ROUND_CREDITS;
  }
  if (roundNumber >= 25) {
    return OVERTIME_ROUND_CREDITS;
  }
  return clampCredits(carriedCredits);
}

export interface PostRoundCreditParams {
  currentCredits: number;
  wonRound: boolean;
  survived: boolean;
  lossStreakAfterRound: number;
  spikePlanted: boolean;
  isAttacking: boolean;
  killsInRound?: number;
}

/**
 * Pure Valorant economy calculation for end-of-round credit updates.
 * - Win: +3000
 * - Loss (died): +1900 / +2400 / +2900 based on loss streak
 * - Loss (survived / saved): +1000 flat
 * - Spike planted: +300 to all attackers regardless of round outcome
 * - Kill reward: +200 per kill (if not already awarded mid-round)
 * - Capped at 9000
 */
export function calculatePostRoundCredits(params: PostRoundCreditParams): number {
  const {
    currentCredits,
    wonRound,
    survived,
    lossStreakAfterRound,
    spikePlanted,
    isAttacking,
    killsInRound = 0,
  } = params;

  let delta = killsInRound * KILL_CREDIT_REWARD;

  if (wonRound) {
    delta += WIN_ROUND_BONUS;
  } else if (survived) {
    delta += LOSER_SAVE_BONUS;
  } else {
    delta += getLossStreakBonus(lossStreakAfterRound);
  }

  if (spikePlanted && isAttacking) {
    delta += SPIKE_PLANT_BONUS;
  }

  return clampCredits(currentCredits + delta);
}

export function mapBuyStrategyToBuyTier(strategy: BuyStrategy): BuyTier {
  switch (strategy) {
    case 'PISTOL':
    case 'ECO':
      return 'Eco';
    case 'HALF_BUY':
    case 'BONUS':
      return 'Half';
    case 'FORCE_BUY':
      return 'Force';
    case 'FULL_BUY':
    case 'OVERTIME':
      return 'Full';
  }
}

export function getWeaponCost(weaponId: string): number {
  return WEAPONS_BY_ID[weaponId]?.cost ?? 0;
}

export function getPlayerLoadoutValue(player: LivePlayerState): number {
  const weaponCost = getWeaponCost(player.weaponId) +
    (player.sidearmId && !SIDEARM_WEAPON_IDS.has(player.weaponId) ? getWeaponCost(player.sidearmId) : 0);
  const armorCost =
    player.armor >= 35 ? HEAVY_ARMOR_COST : player.armor > 0 ? LIGHT_ARMOR_COST : 0;

  let utilityValue = 0;
  const agent = AGENTS_BY_ID[player.agentId];
  if (agent && player.utilityCharges) {
    for (const ability of agent.abilities) {
      const charges = player.utilityCharges[ability.slot] ?? 0;
      utilityValue += charges * ability.cost;
    }
  }

  return weaponCost + armorCost + utilityValue;
}

export interface DetermineBuyStrategyParams {
  players: LivePlayerState[];
  roundNumber: number;
  ownScore: number;
  oppScore: number;
  lossStreak: number;
  wonPreviousRound: boolean;
  overrideOrder?: CoachBuyOrder;
}

export function determineTeamBuyStrategy(
  params: DetermineBuyStrategyParams,
): BuyStrategy {
  const {
    players,
    roundNumber,
    ownScore,
    oppScore,
    lossStreak,
    wonPreviousRound,
    overrideOrder = 'AUTO',
  } = params;

  const count = Math.max(1, players.length);
  const avgCredits =
    players.reduce((sum, p) => sum + p.credits, 0) / count;
  const carriedRifles = players.filter(
    (p) => (WEAPON_TIER_ORDER[p.weaponId] ?? 0) >= 5,
  ).length;
  const carriedMidTier = players.filter(
    (p) => (WEAPON_TIER_ORDER[p.weaponId] ?? 0) >= 4,
  ).length;
  const effectivePower =
    players.reduce(
      (sum, p) => sum + p.credits + getWeaponCost(p.weaponId) * 0.85,
      0,
    ) / count;
  const keyRound = isKeyBuyRound({ roundNumber, ownScore, oppScore });

  if (overrideOrder && overrideOrder !== 'AUTO') {
    if (roundNumber === 1 || roundNumber === 13) {
      if (overrideOrder === 'ECO') return 'ECO';
      if (overrideOrder === 'HALF_BUY') return 'HALF_BUY';
      return 'PISTOL';
    }
    if (roundNumber >= 25) {
      // 加时全回合禁 ECO / 半起，教练指令不得穿透
      if (overrideOrder === 'FORCE_BUY') return 'FORCE_BUY';
      return 'OVERTIME';
    }
    if (keyRound) {
      if (overrideOrder === 'FULL_BUY') return 'FULL_BUY';
      if (overrideOrder === 'FORCE_BUY') return 'FORCE_BUY';
      // ECO / HALF_BUY 在关键局被否决，落入下方关键局自动强起逻辑
    } else {
      return overrideOrder;
    }
  }

  if (roundNumber === 1 || roundNumber === 13) {
    return 'PISTOL';
  }
  if (roundNumber >= 25) {
    return 'OVERTIME';
  }

  // 关键局必须强起或全买（双方同理），禁止 ECO 与为下局留钱的半起保枪
  if (keyRound) {
    return avgCredits >= 3700 || carriedRifles >= 3 ? 'FULL_BUY' : 'FORCE_BUY';
  }

  // Post-pistol Round 2 / Round 14 anti-eco vs save
  if (roundNumber === 2 || roundNumber === 14) {
    if (wonPreviousRound) {
      return 'FORCE_BUY';
    }
    return avgCredits >= 2600 ? 'FORCE_BUY' : 'ECO';
  }

  // Round 3 / Round 15 Bonus if team kept SMGs/half weapons from Round 2 win
  if (
    (roundNumber === 3 || roundNumber === 15) &&
    wonPreviousRound &&
    carriedMidTier >= 3 &&
    avgCredits < 4300
  ) {
    return 'BONUS';
  }

  // Standard full buy check (avg credits >= 3900 or retained rifles reduce cost)
  //（赛点/关键局已在上方统一处理，不再单列）
  if (avgCredits >= 3900 || (effectivePower >= 4100 && avgCredits >= 2600)) {
    return 'FULL_BUY';
  }

  if (avgCredits >= 2950) {
    return lossStreak >= 2 ? 'HALF_BUY' : 'FORCE_BUY';
  }

  if (avgCredits >= 2100) {
    return 'HALF_BUY';
  }

  return 'ECO';
}

const CLOSE_BUY_MAPS = new Set<MapId>(['bind','lotus','sunset','split']);
const LONG_BUY_MAPS = new Set<MapId>(['abyss','haven','breeze','icebox']);
export const ODIN_BUY_MAPS: ReadonlySet<MapId> = new Set(['ascent','haven','lotus','corrode']);
export const OP_BUY_CHANCE = { attack:.29, defense:.65 } as const;

function selectPrimaryRifleForPlayer(
  role: PlayerRole, mapId: MapId | undefined, attacking: boolean, roll: number,
  fullCredits: number = 0, sniper = false,
) {
  const long = !!mapId && LONG_BUY_MAPS.has(mapId);
  const close = !!mapId && CLOSE_BUY_MAPS.has(mapId);
  // Small map and role shifts around the neutral 48:52 rifle target.
  const phantomShare = .515 + (close ? .067 : long ? -.064 : 0) +
    ({ Controller:.13, Sentinel:.084, Initiator:.019, Duelist:-.14, Flex:0 }[role]);
  const odin = fullCredits >= getWeaponCost('odin') + HEAVY_ARMOR_COST && !attacking &&
    mapId && ODIN_BUY_MAPS.has(mapId) && (role === 'Initiator' || role === 'Sentinel') ? .016 : 0;
  const warden = fullCredits >= 2900 && !attacking && long && !sniper && role !== 'Duelist' ? .008 : 0;
  if (roll < odin) return 'odin';
  if (roll < odin + warden) return 'warden';
  return roll < odin + warden + (1-odin-warden)*phantomShare ? 'phantom' : 'vandal';
}

function defaultPistol(roll: number) {
  if (roll < .42) return 'ghost';
  if (roll < .835) return 'classic';
  if (roll < .905) return 'sheriff';
  if (roll < .975) return 'bandit';
  if (roll < .995) return 'frenzy';
  return 'shorty';
}

function getBuyFloorForNextRound(
  roundNumber: number,
  strategy: BuyStrategy,
  lossStreak: number,
  overrideOrder: CoachBuyOrder = 'AUTO',
  ownScore = 0,
  oppScore = 0,
): number {
  // 关键局（含赛点/加时）不留钱：地板必须为 0，先于教练 ECO 判断
  if (isKeyBuyRound({ roundNumber, ownScore, oppScore })) return 0;
  if (overrideOrder === 'ECO') {
    if (roundNumber === 1 || roundNumber === 13) return PISTOL_ROUND_CREDITS;
    const guaranteedNext = getLossStreakBonus(lossStreak + 1);
    return Math.max(2600, 3900 - guaranteedNext);
  }
  if (roundNumber === 12 || roundNumber >= 24) return 0;
  if (strategy === 'ECO') {
    const guaranteedNext = getLossStreakBonus(lossStreak + 1);
    return Math.max(0, 3900 - guaranteedNext);
  }
  if (strategy === 'HALF_BUY' || strategy === 'BONUS') {
    const guaranteedNext = getLossStreakBonus(lossStreak + 1);
    return Math.max(0, 3900 - guaranteedNext);
  }
  return 0;
}

export function initializeAbilityCharges(agentId: string): Record<string, number> {
  const agent = AGENTS_BY_ID[agentId];
  const charges: Record<string, number> = { C: 0, Q: 0, E: 1 };
  if (!agent) return charges;

  for (const ab of agent.abilities) {
    if (ab.slot === 'X') continue;
    // Signature ability (E) starts with 1 free charge (or Astra starts with 1 free star)
    charges[ab.slot] = ab.cost === 0 ? ab.charges : 0;
  }
  return charges;
}

/**
 * 特工专属购买钩子（扩展点）：将来新特工的标志性武器/技能购买规则只需在此注册，
 * 不必改动 executeTeamBuyPhase 主流程。尚勃勒（chamber）为当前唯一实现。
 */
export interface AgentBuyHookContext {
  strategy: BuyStrategy;
  roundNumber: number;
  credits: number;
  startingCredits: number;
  hasPrimaryWeapon: boolean;
  canSpend: (cost: number) => boolean;
  isKeyRound: boolean;
}

export interface AgentBuyHookPlan {
  /** 标志性子弹数量（如猎头 Headhunter），在普通副武器之前优先购买 */
  signatureBullets?: number;
  bulletSlot?: 'Q';
  bulletCost?: number;
  /** 本回合不另行购买普通手枪（ghost/sheriff） */
  skipSidearmPurchase?: boolean;
}

export type AgentBuyHook = (
  player: LivePlayerState,
  ctx: AgentBuyHookContext,
) => AgentBuyHookPlan | null;

const HEADHUNTER_BULLET_COST = 100;

function chamberBuyHook(
  player: LivePlayerState,
  ctx: AgentBuyHookContext,
): AgentBuyHookPlan | null {
  if (!isChamberAgent(player.agentId)) return null;
  if (ctx.strategy === 'PISTOL') {
    // 手枪局 $800：4 发猎头（$400）+ 轻甲（$400），不另买普通手枪；
    // 余额不足 $800 时按可负担发数（上限 8 发整梭亦合法，购买阶段统一走护甲+子弹）
    const bullets =
      ctx.credits >= 800 ? 4 : Math.min(8, Math.floor(ctx.credits / HEADHUNTER_BULLET_COST));
    return {
      signatureBullets: bullets,
      bulletSlot: 'Q',
      bulletCost: HEADHUNTER_BULLET_COST,
      skipSidearmPurchase: true,
    };
  }
  if (ctx.strategy === 'ECO' && !ctx.hasPrimaryWeapon) {
    // 合适ECO：不破坏下局留钱地板时，猎头子弹优先于 sheriff/ghost
    let bullets = 0;
    while (bullets < 4 && ctx.canSpend((bullets + 1) * HEADHUNTER_BULLET_COST)) {
      bullets += 1;
    }
    return bullets > 0
      ? {
          signatureBullets: bullets,
          bulletSlot: 'Q',
          bulletCost: HEADHUNTER_BULLET_COST,
          skipSidearmPurchase: true,
        }
      : null;
  }
  if (
    (ctx.strategy === 'BONUS' || ctx.strategy === 'HALF_BUY') &&
    !ctx.hasPrimaryWeapon
  ) {
    // 半起/奖励局无主武器时同样优先猎头子弹而非普通手枪（发数由通用工具循环按地板购买）
    return {
      signatureBullets: 4,
      bulletSlot: 'Q',
      bulletCost: HEADHUNTER_BULLET_COST,
      skipSidearmPurchase: true,
    };
  }
  return null;
}

export const AGENT_BUY_HOOKS: Readonly<Partial<Record<string, AgentBuyHook>>> = {
  chamber: chamberBuyHook,
};

export function resolveAgentBuyHook(
  player: LivePlayerState,
  ctx: AgentBuyHookContext,
): AgentBuyHookPlan | null {
  const id = canonicalAgentId(player.agentId) ?? player.agentId;
  const hook = AGENT_BUY_HOOKS[id];
  return hook ? hook(player, ctx) : null;
}

interface PublicOpponentOpening {
  /** Average available credits from the previous settlement, before either side buys. */
  averageCredits: number;
  wonPistolAndConversion: boolean;
  /** Side-local, independent of the normal buy and combat streams. */
  roll: number;
}

export interface ExecuteBuyPhaseParams {
  publicOpponentOpening?: PublicOpponentOpening;
  players: LivePlayerState[];
  rosterById: Record<string, Player>;
  side: TeamSide;
  roundNumber: number;
  ownScore: number;
  oppScore: number;
  lossStreak: number;
  wonPreviousRound: boolean;
  antiEcoBoost?: boolean;
  mapId?: MapId;
  attacking?: boolean;
  preferredSniper?: string;
  overrideOrder?: CoachBuyOrder;
  rng?: () => number;
}

// 自动购买与教练改购始终共用同一份开局库存；上回合保下的装备不折现。
export function openingInventory(p: LivePlayerState, roundNumber: number) {
  const keep = roundNumber !== 1 && roundNumber !== 13 && roundNumber < 25 && p.alive;
  const weaponId = keep ? p.weaponId : 'classic';
  const sidearmId = keep && p.sidearmId && SIDEARM_WEAPON_IDS.has(p.sidearmId)
    ? p.sidearmId : SIDEARM_WEAPON_IDS.has(weaponId) ? weaponId : 'classic';
  return {
    credits: getRoundStartCredits(roundNumber, p.credits),
    weaponId, sidearmId, armor: keep ? p.armor : 0,
  };
}

export function sniperFit(p: LivePlayerState, profile: Player | undefined) {
  const agent = canonicalAgentId(p.agentId) ?? p.agentId;
  const specialist = agent === 'jett' || isChamberAgent(agent);
  const trait = profile?.traits?.includes('operator_ace') ?? false;
  const aim = profile?.aim ?? 82;
  // Selecting a mobility/sniper agent alone doesn't establish player proficiency
  // for replacing somebody's saved weapon. Their ordinary buy preference still applies.
  const qualified = trait || (aim >= PRIMARY_SNIPER_AIM && (specialist || AGENTS_BY_ID[agent]?.role === 'Duelist'));
  return { p, aim, specialist, trait, qualified, elite: aim >= ELITE_SNIPER_AIM && (trait || specialist) };
}

/** At most one deliberate counter purchase; leave saved primaries and the coach's choice alone. */
function counterBuy(params: ExecuteBuyPhaseParams, stock: readonly LivePlayerState[], strategy: BuyStrategy,
  floor: number, automaticOperator?: string): { opportunity: CounterBuyRecord; selected?: string } | undefined {
  const read = params.publicOpponentOpening;
  if (!read || !Number.isFinite(read.averageCredits) || isKeyBuyRound(params) ||
      strategy === 'ECO' || strategy === 'PISTOL' || strategy === 'OVERTIME') return;
  const round = params.roundNumber, long = !!params.mapId && LONG_BUY_MAPS.has(params.mapId);
  const pistol = (round === 2 || round === 14) && params.wonPreviousRound && read.averageCredits <= 2800;
  const bonus = (round === 3 || round === 15) && read.wonPistolAndConversion &&
    read.averageCredits >= 2200 && read.averageCredits < 4300;
  const marginal = round > 2 && round !== 13 && round !== 14 &&
    read.averageCredits >= 2050 && read.averageCredits < 3550;
  const window = pistol ? 'pistol' : bonus ? 'bonus' : marginal ? 'light-armor' : undefined;
  if (!window) return;
  const weaponId = window === 'pistol' ? 'marshal' : 'outlaw';
  // A retained sniper already covers this role. Do not burn a second slot, or weaken an OP buy.
  if (automaticOperator || stock.some(p => p.weaponId === weaponId || p.weaponId === 'operator')) return;
  const cost = getWeaponCost(weaponId);
  const candidate = stock.map(p => sniperFit(p, params.rosterById[p.playerId]))
    .filter(({p, aim, specialist, qualified}) => !readyWeaponUlt(p) &&
      (qualified || specialist || p.playerId === params.preferredSniper || (pistol && aim >= 82)) &&
      (SIDEARM_WEAPON_IDS.has(p.weaponId) || (!HIGH_VALUE_WEAPONS.has(p.weaponId) &&
        (WEAPON_TIER_ORDER[p.weaponId] ?? 0) < WEAPON_TIER_ORDER[weaponId]!)) &&
      p.credits - floor >= cost + (p.armor < 25 ? LIGHT_ARMOR_COST : 0))
    .sort((a,b) => Number(b.p.playerId === params.preferredSniper) - Number(a.p.playerId === params.preferredSniper) ||
      Number(b.trait)-Number(a.trait) || Number(b.specialist)-Number(a.specialist) || b.aim-a.aim ||
      a.p.playerId.localeCompare(b.p.playerId))[0]?.p.playerId;
  if (!candidate) return;
  const chance = window === 'pistol' ? (long ? .38 : .26)
    : window === 'bonus' ? (long ? .29 : .21) : (long ? .18 : .12);
  return { opportunity:{window,weaponId}, selected:read.roll < chance ? candidate : undefined };
}

/** Regular AI gets at most one real Operator. Existing/manual inventory isn't erased. */
export function selectAutomaticOperator(
  stock: readonly LivePlayerState[], rosterById: Readonly<Record<string, Player>>, preferred?: string,
): string | undefined {
  if (stock.some(p=>p.weaponId==='operator')) return;
  return stock.map(p=>sniperFit(p,rosterById[p.playerId]))
    .filter(({p,qualified,specialist,trait})=> (qualified || specialist || p.playerId === preferred) && !readyWeaponUlt(p) &&
      (WEAPON_TIER_ORDER[p.weaponId] ?? 0)<8 &&
      (p.credits>=getWeaponCost('operator')+HEAVY_ARMOR_COST ||
        (trait && p.armor>=25 && p.credits>=getWeaponCost('operator'))))
    .sort((a,b)=> Number(b.p.playerId === preferred) - Number(a.p.playerId === preferred) ||
      Number(b.qualified)-Number(a.qualified) || Number(b.trait)-Number(a.trait) ||
      b.aim-a.aim || Number(b.specialist)-Number(a.specialist) || a.p.playerId.localeCompare(b.p.playerId))[0]?.p.playerId;
}

export interface OperatorBuyPolicy {
  cap: 1 | 2;
  saved: string[];
  elite: string[];
}

/** Count real catalogue Operators in opening stock, never Chamber's temporary ability. */
export function operatorBuyPolicy(
  stock: readonly LivePlayerState[], rosterById: Readonly<Record<string, Player>>,
): OperatorBuyPolicy {
  const elite = stock.filter(p => sniperFit(p, rosterById[p.playerId]).elite).map(p => p.playerId);
  return {
    cap: elite.length >= 2 ? 2 : 1,
    saved: stock.filter(p => p.weaponId === 'operator').map(p => p.playerId),
    elite,
  };
}

export function canAcquireOperators(policy: OperatorBuyPolicy, bought: readonly string[]): boolean {
  // Legacy stock can be above the cap. No new purchases in that case; never strip free saved guns.
  if (!bought.length) return true;
  const owners = [...policy.saved, ...bought];
  return owners.length <= policy.cap && new Set(owners).size === owners.length &&
    (owners.length === 1 || owners.every(id => policy.elite.includes(id)));
}

// Both automatic and coach buys start from the same physical inventory after free handovers.
export function shareSavedPrimaries(
  prepared: (LivePlayerState & { sidearmId: string })[], rosterById: Readonly<Record<string, Player>>, preferred?: string,
) {
  const ranked = prepared.map(p => sniperFit(p, rosterById[p.playerId]))
    .filter(({p, qualified}) => (qualified || p.playerId === preferred) && !readyWeaponUlt(p))
    .sort((a, b) => Number(b.p.playerId === preferred) - Number(a.p.playerId === preferred) ||
      Number(b.trait) - Number(a.trait) || b.aim - a.aim ||
      Number(b.specialist) - Number(a.specialist) ||
      (a.p.playerId < b.p.playerId ? -1 : a.p.playerId > b.p.playerId ? 1 : 0))
    .map(({p}) => p);
  const rank = new Map(ranked.map((p, index) => [p.playerId, index]));
  const exchanged = new Set<string>();
  for (const donor of prepared.filter(p => p.weaponId === 'operator')) {
    const receiver = ranked.find(p => p.teamSide === donor.teamSide && p.weaponId !== 'operator' &&
      (rank.get(p.playerId) ?? Infinity) < (rank.get(donor.playerId) ?? Infinity) &&
      !!WEAPONS_BY_ID[p.weaponId]);
    if (!receiver) continue;
    const swapped = receiver.weaponId;
    receiver.weaponId = 'operator';
    donor.weaponId = SIDEARM_WEAPON_IDS.has(swapped) ? donor.sidearmId : swapped;
    exchanged.add(donor.playerId);
  }

  // Preserve the existing ready-ultimate economy fallback for an otherwise
  // unused real primary. A gun already swapped above isn't shared a second time.
  for (const donor of prepared) {
    if (exchanged.has(donor.playerId) || !readyWeaponUlt(donor) ||
        SIDEARM_WEAPON_IDS.has(donor.weaponId)) continue;
    const receiver = prepared.filter(t => t.teamSide === donor.teamSide && !readyWeaponUlt(t) &&
      t.credits < 2900 && SIDEARM_WEAPON_IDS.has(t.weaponId)).sort((a, b) => a.credits - b.credits)[0];
    if (receiver) {
      receiver.weaponId = donor.weaponId;
      donor.weaponId = donor.sidearmId;
    }
  }
}

// 发枪只改变付款人的支出，不把钱转给收枪人，也不改付款人的实际持枪。
export function withDropCost(detail: PlayerBuyDetail, cost: number): PlayerBuyDetail {
  return {
    ...detail, weaponSpent: detail.weaponSpent + cost,
    creditsSpent: detail.creditsSpent + cost, creditsRemaining: detail.creditsRemaining - cost,
  };
}

export function teamBuyTotals(players: LivePlayerState[]) {
  const totalCredits = players.reduce((sum, p) => sum + p.credits, 0);
  return {
    totalCredits,
    avgCredits: Math.round(totalCredits / Math.max(1, players.length)),
    totalSpent: players.reduce((sum, p) => sum + (p.buyDetail?.creditsSpent ?? 0), 0),
    equipmentValue: players.reduce((sum, p) => sum + getPlayerLoadoutValue(p), 0),
  };
}

export function executeTeamBuyPhase(params: ExecuteBuyPhaseParams): {
  players: LivePlayerState[];
  economy: TeamEconomyState;
} {
  const {
    players,
    rosterById,
    side,
    roundNumber,
    ownScore,
    oppScore,
    lossStreak,
    wonPreviousRound,
    antiEcoBoost = false,
    mapId,
    attacking = side === 'A',
    overrideOrder = 'AUTO',
    rng = createSeededRng(`buy:${side}:${roundNumber}:${ownScore}:${oppScore}`),
  } = params;

  const shouldClearUlt =
    roundNumber === 1 || roundNumber === 13 || roundNumber === 25;

  // Normalize start-of-round retention / resets
  const prepared = players.map((p) => {
    // 特工 ID 归一：'尚勃勒' / '尚博勒' 等别名统一为 canonical 'chamber'，保证技能表可查
    const agentId = canonicalAgentId(p.agentId) ?? p.agentId;
    const stock = openingInventory(p, roundNumber);
    const baseCharges = initializeAbilityCharges(agentId);

    return {
      ...p,
      agentId,
      alive: true,
      hp: 100,
      ...stock,
      maxArmor: stock.armor > 25 ? 50 : stock.armor > 0 ? 25 : 0,
      ultPoints: shouldClearUlt ? 0 : p.ultPoints,
      ultimateSec: undefined,
      ultimateAmmo: undefined,
      duelAgainst: undefined,
      disarmedSec: undefined,
      focusShieldSec: undefined,
      damageRecoverySec: undefined,
      utilityCharges: baseCharges,
      blindTimer: 0,
      revealedTimer: 0,
      silencedTimer: 0,
      holdingAngle: false,
    };
  });

  const strategy = determineTeamBuyStrategy({
    players: prepared,
    roundNumber,
    ownScore,
    oppScore,
    lossStreak,
    wonPreviousRound,
    overrideOrder,
  });
  const buyTier = mapBuyStrategyToBuyTier(strategy);
  const buyLabel = mapBuyStrategyToBuyLabel(strategy);
  const reserveFloor = getBuyFloorForNextRound(
    roundNumber,
    strategy,
    lossStreak,
    overrideOrder,
    ownScore,
    oppScore,
  );

  shareSavedPrimaries(prepared, rosterById, params.preferredSniper);
  const full = strategy === 'FULL_BUY' || strategy === 'OVERTIME';
  const op = full ? selectAutomaticOperator(prepared,rosterById,params.preferredSniper) : undefined;
  const automaticOperator = op && rng() < (attacking ? OP_BUY_CHANCE.attack : OP_BUY_CHANCE.defense) ? op : undefined;
  const counterMode = overrideOrder === 'AUTO' && !!params.publicOpponentOpening;
  const counter = counterMode ? counterBuy(params, prepared, strategy, reserveFloor, automaticOperator) : undefined;
  const autoPostPistol = counterMode && wonPreviousRound && (roundNumber === 2 || roundNumber === 14);
  const legacyOutlaw = !counterMode;

  const buyPlayer = (p: typeof prepared[number], gift?: string, wantOperator = false, rifleRoll?: number) => {
    const profile = rosterById[p.playerId];
    const startingCredits = p.credits;
    let credits = p.credits;
    let weaponId = gift ?? p.weaponId;
    let sidearmId = p.sidearmId ?? 'classic';
    let armor = p.armor;
    const charges: Record<'C' | 'Q' | 'E', number> = {
      C: p.utilityCharges?.C ?? 0,
      Q: p.utilityCharges?.Q ?? 0,
      E: p.utilityCharges?.E ?? 1,
    };
    const utilityPurchased: Record<'C' | 'Q' | 'E', number> = {
      C: 0,
      Q: 0,
      E: 0,
    };
    let weaponSpent = 0;
    let armorSpent = 0;
    let utilitySpent = 0;
    let chosenCounter: CounterBuyRecord['window'] | undefined;
    const agent = AGENTS_BY_ID[p.agentId];

    const canSpend = (cost: number, ignoreReserve = false): boolean => {
      if (cost <= 0) return true;
      const floor = ignoreReserve ? 0 : reserveFloor;
      return credits - cost >= floor;
    };

    const spend = (cost: number) => {
      credits = Math.max(0, credits - cost);
    };

    const buyWeapon = (nextWeaponId: string, cost: number) => {
      if (SIDEARM_WEAPON_IDS.has(nextWeaponId)) {
        if (sidearmId === nextWeaponId) return;
        sidearmId = nextWeaponId;
        if (SIDEARM_WEAPON_IDS.has(weaponId)) {
          weaponId = nextWeaponId;
        }
      } else {
        if (weaponId === nextWeaponId) return;
        weaponId = nextWeaponId;
      }
      weaponSpent += cost;
      spend(cost);
    };
    const buyCatalogWeapon = (id: string) => buyWeapon(id, getWeaponCost(id));
    const role = agent?.role ?? 'Flex';
    const aim = profile?.aim ?? 80;
    const sniper = profile?.traits?.includes('operator_ace') || (role === 'Duelist' && aim >= ELITE_SNIPER_AIM);
    const heavySupport = (role === 'Controller' || role === 'Sentinel') && (profile?.utility ?? 80) >= 87;
    const supportPrimary = heavySupport ? 'ares' : 'spectre';
    const buyEconomySidearm = () => {
      if (canSpend(800)) buyWeapon('sheriff', 800);
      else if (aim >= 85 && canSpend(getWeaponCost('bandit'))) buyCatalogWeapon('bandit');
      else if (canSpend(500)) buyWeapon('ghost', 500);
      else if (role === 'Duelist' && canSpend(getWeaponCost('frenzy'))) buyCatalogWeapon('frenzy');
      else if (role === 'Sentinel' && heavySupport && canSpend(getWeaponCost('shorty'))) buyCatalogWeapon('shorty');
    };

    const buyArmor = (nextArmor: number, cost: number) => {
      armor = nextArmor;
      armorSpent += cost;
      spend(cost);
    };

    const hookPlan = resolveAgentBuyHook(p, {
      strategy,
      roundNumber,
      credits,
      startingCredits,
      hasPrimaryWeapon: !SIDEARM_WEAPON_IDS.has(weaponId),
      canSpend,
      isKeyRound: isKeyBuyRound({ roundNumber, ownScore, oppScore }),
    });

    const buyHookBullets = (count: number, costPer: number, respectFloor: boolean) => {
      for (let i = 0; i < count; i++) {
        if (respectFloor ? !canSpend(costPer) : credits < costPer) break;
        charges.Q = (charges.Q ?? 0) + 1;
        utilityPurchased.Q += 1;
        utilitySpent += costPer;
        spend(costPer);
      }
    };

    if (readyWeaponUlt(p)) {
      // 已有免费主战技能；仍保留教练 ECO 的下回合底线和下方技能计费。
      if (armor < 45 && canSpend(HEAVY_ARMOR_COST)) buyArmor(50, HEAVY_ARMOR_COST);
      else if (armor < 25 && canSpend(LIGHT_ARMOR_COST)) buyArmor(25, LIGHT_ARMOR_COST);
    } else if (!gift && counter?.selected === p.playerId) {
      buyCatalogWeapon(counter.opportunity.weaponId);
      chosenCounter = counter.opportunity.window;
      const topUp = strategy === 'FULL_BUY' || strategy === 'FORCE_BUY';
      if (topUp && armor < 45 && canSpend(HEAVY_ARMOR_COST)) buyArmor(50, HEAVY_ARMOR_COST);
      else if (armor < 25 && canSpend(LIGHT_ARMOR_COST)) buyArmor(25, LIGHT_ARMOR_COST);
    } else if (strategy === 'PISTOL') {
      const aggressivePistol =
        overrideOrder === 'FULL_BUY' || overrideOrder === 'FORCE_BUY';
      const rRoll = rng();
      if (hookPlan?.signatureBullets) {
        // 尚勃勒手枪局：猎头子弹搭轻甲（$800 = 4 发 $400 + 轻甲 $400），不另买普通手枪
        const bulletTotal = (hookPlan.bulletCost ?? 100) * hookPlan.signatureBullets;
        if (armor < 25 && credits >= LIGHT_ARMOR_COST + bulletTotal) {
          buyArmor(25, LIGHT_ARMOR_COST);
        }
        buyHookBullets(hookPlan.signatureBullets, hookPlan.bulletCost ?? 100, false);
      } else if (aggressivePistol && credits >= 800) {
        if (role === 'Duelist' || rRoll < 0.35) {
          buyWeapon('sheriff', 800);
        } else {
          buyWeapon('ghost', 500);
        }
      } else {
        const pistol = defaultPistol(rRoll);
        if (pistol !== 'classic' && canSpend(getWeaponCost(pistol))) buyCatalogWeapon(pistol);
        // Classic leaves room for utility, with light shields picked more often
        // on contact roles and not at the expense of a preferred setup.
        else if (rRoll < (role === 'Duelist' || role === 'Sentinel' ? .71 : .58) &&
          armor < 25 && canSpend(LIGHT_ARMOR_COST)) buyArmor(25,LIGHT_ARMOR_COST);
      }
    } else if (strategy === 'FULL_BUY' || strategy === 'OVERTIME') {
      const currentTier = WEAPON_TIER_ORDER[weaponId] ?? 0;
      if (currentTier < 8) {
        if (wantOperator) {
          buyCatalogWeapon('operator'); // candidacy already checked exact budget and team stocking
        } else if (credits >= 2900) {
          buyCatalogWeapon(selectPrimaryRifleForPlayer(role,mapId,attacking,rifleRoll!,credits,
            sniper || p.agentId === 'jett' || isChamberAgent(p.agentId)));
        } else if (legacyOutlaw && sniper && credits >= getWeaponCost('outlaw') + LIGHT_ARMOR_COST && currentTier < 6) {
          buyCatalogWeapon('outlaw');
        } else if (credits >= 2250 && currentTier < 6) {
          buyWeapon('guardian', 2250);
        } else if (credits >= 2050 && currentTier < 5) {
          buyWeapon('bulldog', 2050);
        } else if (credits >= 1600 && currentTier < 4) {
          buyCatalogWeapon(supportPrimary);
        }
      }

      // Armor purchase / replenish
      if (armor < 45 && credits >= HEAVY_ARMOR_COST) {
        buyArmor(50, HEAVY_ARMOR_COST);
      } else if (armor < 25 && credits >= LIGHT_ARMOR_COST) {
        buyArmor(25, LIGHT_ARMOR_COST);
      }
    } else if (strategy === 'FORCE_BUY') {
      const currentTier = WEAPON_TIER_ORDER[weaponId] ?? 0;
      if (currentTier < 4) {
        if (credits >= 2900 + LIGHT_ARMOR_COST && (!antiEcoBoost || overrideOrder === 'FORCE_BUY')) {
          buyCatalogWeapon(selectPrimaryRifleForPlayer(role,mapId,attacking,rng()));
        } else if (legacyOutlaw && sniper && credits >= getWeaponCost('outlaw') + LIGHT_ARMOR_COST && (antiEcoBoost || rng()<.76)) {
          buyCatalogWeapon('outlaw');
        } else if (!autoPostPistol && sniper && credits >= getWeaponCost('marshal') + LIGHT_ARMOR_COST &&
          (credits<2050 + LIGHT_ARMOR_COST || antiEcoBoost) && rng()<.62) {
          buyCatalogWeapon('marshal');
        } else if (credits >= 2050 + LIGHT_ARMOR_COST) {
          buyWeapon('bulldog', 2050);
        } else if (credits >= 1600) {
          buyCatalogWeapon(supportPrimary);
        } else if (credits >= 1100) {
          buyWeapon('stinger', 1100);
        } else if (role === 'Sentinel' && credits >= getWeaponCost('bucky')) {
          buyCatalogWeapon('bucky');
        } else if (credits >= 800) {
          buyWeapon('sheriff', 800);
        } else if (aim >= 85 && credits >= getWeaponCost('bandit')) {
          buyCatalogWeapon('bandit');
        }
      }
      if (armor < 45 && credits >= HEAVY_ARMOR_COST) {
        buyArmor(50, HEAVY_ARMOR_COST);
      } else if (armor < 25 && credits >= LIGHT_ARMOR_COST) {
        buyArmor(25, LIGHT_ARMOR_COST);
      }
    } else if (strategy === 'BONUS' || strategy === 'HALF_BUY') {
      const currentTier = WEAPON_TIER_ORDER[weaponId] ?? 0;
      if (currentTier < 3 && !hookPlan?.signatureBullets) {
        if (legacyOutlaw && sniper && canSpend(getWeaponCost('outlaw') + LIGHT_ARMOR_COST)) {
          buyCatalogWeapon('outlaw');
        } else if (canSpend(2050 + LIGHT_ARMOR_COST)) {
          buyWeapon('bulldog', 2050);
        } else if (!autoPostPistol && sniper && canSpend(getWeaponCost('marshal') + LIGHT_ARMOR_COST) && rng()<.60) {
          buyCatalogWeapon('marshal');
        } else if (canSpend(1600)) {
          buyCatalogWeapon(supportPrimary);
        } else if (canSpend(1100) && role==='Duelist' && rng()<.42) {
          buyCatalogWeapon('stinger');
        } else {
          buyEconomySidearm();
        }
      }
      if (armor < 25 && canSpend(LIGHT_ARMOR_COST)) {
        buyArmor(25, LIGHT_ARMOR_COST);
      }
    } else {
      // ECO: stay above reserveFloor for next round Full Buy
      const currentTier = WEAPON_TIER_ORDER[weaponId] ?? 0;
      if (hookPlan?.signatureBullets) {
        // 尚勃勒合适ECO优先猎头子弹（不破坏留钱地板时），不另买 sheriff/ghost 与护甲
        buyHookBullets(hookPlan.signatureBullets, hookPlan.bulletCost ?? 100, true);
      } else if (overrideOrder !== 'ECO' && currentTier < 1) {
        buyEconomySidearm();
      } else if (overrideOrder === 'ECO' && currentTier < 1 && canSpend(500) && startingCredits >= 4400) {
        buyWeapon('ghost', 500);
      }
      if (!hookPlan?.signatureBullets && armor === 0 && overrideOrder !== 'ECO' && canSpend(LIGHT_ARMOR_COST)) {
        buyArmor(25, LIGHT_ARMOR_COST);
      }
    }

    // Buy essential utility charges (Q, C, E) within remaining safe credits
    if (agent) {
      const hasPrimaryWeapon = !SIDEARM_WEAPON_IDS.has(weaponId);
      const slotOrder: Array<'E' | 'Q' | 'C'> = ['E', 'Q', 'C'];
      for (const slot of slotOrder) {
        const ab = agent.abilities.find((a) => a.slot === slot);
        if (!ab) continue;
        // Chamber Headhunter has up to 8 bullets total; pro buys 2-4 bullets, not all 8 alongside a rifle.
        const maxChargesToOwn =
          ab.id === 'chamber-headhunter'
            ? hasPrimaryWeapon
              ? strategy === 'FULL_BUY' || strategy === 'OVERTIME'
                ? 3
                : 2
              : 4
            : ab.charges;
        while ((charges[slot] ?? 0) < maxChargesToOwn && ab.cost > 0 && canSpend(ab.cost)) {
          charges[slot] = (charges[slot] ?? 0) + 1;
          utilityPurchased[slot] += 1;
          utilitySpent += ab.cost;
          spend(ab.cost);
        }
      }
    }

    const creditsRemaining = clampCredits(credits);
    const creditsSpent = Math.max(0, startingCredits - creditsRemaining);
    const armorTier: ArmorTier =
      armor >= 35 ? 'HEAVY' : armor > 0 ? 'LIGHT' : 'NONE';
    const primaryWeaponId = SIDEARM_WEAPON_IDS.has(weaponId) ? null : weaponId;

    const buyDetail: PlayerBuyDetail = {
      ...(chosenCounter ? {counterBuy:chosenCounter} : {}),
      startingCredits,
      primaryWeaponId,
      sidearmId,
      armorTier,
      armorAmount: armor,
      utilityPurchased,
      utilityTotalCharges: { ...charges },
      weaponSpent,
      armorSpent,
      utilitySpent,
      creditsSpent,
      creditsRemaining,
    };

    return {
      ...p,
      credits: creditsRemaining,
      weaponId,
      sidearmId,
      armor,
      maxArmor: armor > 25 ? 50 : armor > 0 ? 25 : 0,
      utilityCharges: charges,
      buyDetail,
    };
  };

  const boughtPlayers = prepared.map(p => {
    const pick = full && !readyWeaponUlt(p) && (WEAPON_TIER_ORDER[p.weaponId] ?? 0)<8 && p.credits>=2900
      ? rng() : undefined;
    const buysOperator = automaticOperator === p.playerId;
    const bought = buyPlayer(p,undefined,buysOperator,pick);
    if (buysOperator) {
      // Reuse the exact same roll for a no-Operator quote if a coach takes the slot.
      bought.buyDetail.operatorFallback = buyPlayer(p,undefined,false,pick).buyDetail;
    }
    return bought;
  });
  // 先配齐自己再用余款补枪。穷队友从原始库存重算甲/技能，不为淘汰的过渡枪付费。
  if (strategy === 'FULL_BUY' || (strategy === 'FORCE_BUY' && (!antiEcoBoost || overrideOrder === 'FORCE_BUY'))) {
    const targets = prepared.filter(p => p.credits < 2900 && !readyWeaponUlt(p) &&
      !HIGH_VALUE_WEAPONS.has(p.weaponId)).sort((a, b) => a.credits - b.credits);
    for (const p of targets) {
      const rifle = selectPrimaryRifleForPlayer(AGENTS_BY_ID[p.agentId]?.role ?? 'Flex',mapId,attacking,rng());
      const price = getWeaponCost(rifle);
      const payer = boughtPlayers.filter(d => d.teamSide === p.teamSide && d.playerId !== p.playerId &&
        d.armor >= 45 && !readyWeaponUlt(d) && getWeaponCost(d.weaponId) >= 2900 &&
        d.credits >= price + reserveFloor).sort((a, b) => b.credits - a.credits)[0];
      if (!payer) continue;
      const index = prepared.indexOf(p);
      const gift = buyPlayer(p, rifle);
      gift.buyDetail.primaryPayerId = payer.playerId;
      gift.buyDetail.autoBuyFallback = boughtPlayers[index]!.buyDetail;
      payer.buyDetail = withDropCost(payer.buyDetail, price);
      payer.credits = payer.buyDetail.creditsRemaining;
      boughtPlayers[index] = gift;
    }
  }

  const lossBonusTier = getLossStreakBonus(lossStreak) as 1900 | 2400 | 2900;
  const nextLossBonusTier = getLossStreakBonus(lossStreak + 1) as 1900 | 2400 | 2900;

  return {
    players: boughtPlayers,
    economy: {
      side,
      ...teamBuyTotals(boughtPlayers),
      ...(counter ? { counterBuy: {...counter.opportunity,
        purchased:boughtPlayers.find(p => p.buyDetail.counterBuy === counter.opportunity.window)?.playerId,
      } } : {}),
      buyStrategy: strategy,
      buyLabel,
      buyTier,
      lossStreak,
      lossBonusTier,
      nextLossBonusTier,
    },
  };
}
