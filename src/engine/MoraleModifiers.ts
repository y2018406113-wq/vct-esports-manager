import type { Player } from '../types/vct';

/**
 * 士气 / 状态 / 化学反应 → 本场运行时属性修正。
 *
 * 关键约束：修正只作用于「本场构建的运行时对象」，绝不写回 Player 基础属性或
 * teams2026.ts 数据；引擎其他逻辑（经济、击杀奖励、伤害公式）一律不动。
 */

export interface MoraleAttributeModifiers {
  aim: number;
  gameSense: number;
  clutch: number;
  utility: number;
  composure: number;
}

export interface MoraleModifierInput {
  /** 士气 0-100 */
  morale: number;
  /** 近期状态 -10…+10 */
  form: number;
  /** 队内化学反应 0-100 */
  chemistry: number;
}

export const MORALE_MODIFIER_RULES = {
  /** morale 修正基准值与除数：(morale - 70) / 30 */
  moraleBaseline: 70,
  moraleDivisor: 30,
  /** morale 单项封顶 ±3 */
  moraleCap: 3,
  /** form 修正：form / 3 */
  formDivisor: 3,
  /** form 单项封顶 ±3 */
  formCap: 3,
  /** chemistry 修正：(chemistry - 60) / 40 */
  chemistryBaseline: 60,
  chemistryDivisor: 40,
  /** chemistry 单项封顶 ±2 */
  chemistryCap: 2,
  /** 有效属性安全区间（与 TraitModifiers.clampStat 保持一致） */
  attributeFloor: 45,
  attributeCeil: 99,
} as const;

const ZERO_MODIFIERS: MoraleAttributeModifiers = {
  aim: 0,
  gameSense: 0,
  clutch: 0,
  utility: 0,
  composure: 0,
};

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(min, Math.min(max, value));
}

function roundToTenth(value: number): number {
  return Math.round(value * 10) / 10;
}

/**
 * 计算三项修正（单位：属性点）。
 * - morale → aim / gameSense / composure，单项封顶 ±3
 * - form   → aim / clutch，单项封顶 ±3
 * - chemistry → gameSense / utility，单项封顶 ±2
 */
export function computeMoraleAttributeModifiers(
  input: MoraleModifierInput,
): MoraleAttributeModifiers {
  const moraleDelta = clamp(
    (input.morale - MORALE_MODIFIER_RULES.moraleBaseline) /
      MORALE_MODIFIER_RULES.moraleDivisor,
    -MORALE_MODIFIER_RULES.moraleCap,
    MORALE_MODIFIER_RULES.moraleCap,
  );
  const formDelta = clamp(
    input.form / MORALE_MODIFIER_RULES.formDivisor,
    -MORALE_MODIFIER_RULES.formCap,
    MORALE_MODIFIER_RULES.formCap,
  );
  const chemistryDelta = clamp(
    (input.chemistry - MORALE_MODIFIER_RULES.chemistryBaseline) /
      MORALE_MODIFIER_RULES.chemistryDivisor,
    -MORALE_MODIFIER_RULES.chemistryCap,
    MORALE_MODIFIER_RULES.chemistryCap,
  );

  return {
    aim: roundToTenth(moraleDelta + formDelta),
    gameSense: roundToTenth(moraleDelta + chemistryDelta),
    clutch: roundToTenth(formDelta),
    utility: roundToTenth(chemistryDelta),
    composure: roundToTenth(moraleDelta),
  };
}

export function isZeroModifiers(mods?: MoraleAttributeModifiers | null): boolean {
  if (!mods) return true;
  return (
    mods.aim === 0 &&
    mods.gameSense === 0 &&
    mods.clutch === 0 &&
    mods.utility === 0 &&
    mods.composure === 0
  );
}

/**
 * 返回带修正的运行时副本；修正全为 0 时原样返回同一个对象，
 * 保证未接入士气系统时引擎行为与现状逐字节一致。
 */
export function applyMoraleModifiersToPlayer(
  player: Player,
  mods?: MoraleAttributeModifiers | null,
): Player {
  if (isZeroModifiers(mods)) return player;
  const m = mods!;
  const clampAttr = (value: number): number =>
    clamp(
      roundToTenth(value),
      MORALE_MODIFIER_RULES.attributeFloor,
      MORALE_MODIFIER_RULES.attributeCeil,
    );

  return {
    ...player,
    aim: clampAttr(player.aim + m.aim),
    gameSense: clampAttr(player.gameSense + m.gameSense),
    clutch: clampAttr(player.clutch + m.clutch),
    utility: clampAttr(player.utility + m.utility),
    composure: clampAttr(player.composure + m.composure),
  };
}

export interface MoraleModifierContext {
  matchId: string;
  teamId: string;
  playerIds: string[];
}

export type MoraleModifierProvider = (
  ctx: MoraleModifierContext,
) => Record<string, MoraleAttributeModifiers> | null | undefined;

let activeProvider: MoraleModifierProvider | null = null;

/**
 * 由生涯层注入的修正来源。引擎本身不依赖 store，避免循环依赖；
 * 未注入时（例如单元测试、canvas 像素回归、表演赛）一律返回空修正。
 */
export function setMoraleModifierProvider(provider: MoraleModifierProvider | null): void {
  activeProvider = provider;
}

export function resolveTeamMoraleModifiers(
  ctx: MoraleModifierContext,
): Record<string, MoraleAttributeModifiers> {
  if (!activeProvider) return {};
  try {
    return activeProvider(ctx) ?? {};
  } catch {
    return {};
  }
}

export { ZERO_MODIFIERS };
