import { AGENTS_BY_ID } from '../data';
import type { AgentAbility, CoachOrder, LivePlayerState } from '../types';

/**
 * 经理模式的战术意图，不复制游戏数值。具体技能名、点数、费用只读现有总表。
 * E 是本作的标志技能槽。以星礈 E 扣星，芮娜另按击杀决定使用 Q 还是 E。
 */
type Core = 'escape' | 'sprint' | 'self' | 'heal' | 'contact' | 'screen' | 'trap' | 'intel' | 'trade';
type Trigger = 'round' | 'fight' | 'objective' | 'down' | 'ownDeath' | 'enemyDown' | 'special';
interface ProKit {
  core: Core;
  trigger: Trigger;
  /** 不同于原通用道具分类时，改走专用结算。 */
  effect?: 'arm' | 'blast' | 'revive' | 'duel' | 'return' | 'stim' | 'warp' | 'mist'
    | 'seek' | 'scan' | 'jam' | 'seize' | 'stun' | 'decay' | 'hinder';
  replacePrimary?: boolean;
}

export const PRO_KITS: Readonly<Record<string, ProKit>> = {
  jett:      { core: 'escape', trigger: 'round', effect: 'arm', replacePrimary: true },
  chamber:   { core: 'escape', trigger: 'round', effect: 'arm', replacePrimary: true },
  raze:      { core: 'contact', trigger: 'fight', effect: 'blast' },
  neon:      { core: 'sprint', trigger: 'fight', effect: 'arm' },
  sage:      { core: 'heal', trigger: 'down', effect: 'revive' },
  iso:       { core: 'self', trigger: 'fight', effect: 'duel' },
  phoenix:   { core: 'contact', trigger: 'fight', effect: 'return' },
  reyna:     { core: 'trade', trigger: 'fight', effect: 'stim' },
  yoru:      { core: 'self', trigger: 'objective' },
  waylay:    { core: 'self', trigger: 'fight', effect: 'hinder' },
  hush:      { core: 'contact', trigger: 'fight', effect: 'stun' },
  sova:      { core: 'intel', trigger: 'special' },
  breach:    { core: 'contact', trigger: 'fight', effect: 'stun' },
  skye:      { core: 'contact', trigger: 'objective', effect: 'seek' },
  kayo:      { core: 'intel', trigger: 'special' },
  fade:      { core: 'intel', trigger: 'fight', effect: 'decay' },
  gekko:     { core: 'contact', trigger: 'fight', effect: 'seize' },
  tejo:      { core: 'contact', trigger: 'objective' },
  brimstone: { core: 'screen', trigger: 'objective' },
  viper:     { core: 'screen', trigger: 'objective', effect: 'mist' },
  omen:      { core: 'screen', trigger: 'objective', effect: 'warp' },
  astra:     { core: 'screen', trigger: 'objective' },
  harbor:    { core: 'screen', trigger: 'objective', effect: 'stun' },
  clove:     { core: 'screen', trigger: 'ownDeath', effect: 'revive' },
  miks:      { core: 'screen', trigger: 'objective', effect: 'stun' },
  cypher:    { core: 'intel', trigger: 'enemyDown', effect: 'scan' },
  killjoy:   { core: 'trap', trigger: 'special' },
  deadlock:  { core: 'contact', trigger: 'fight', effect: 'seize' },
  vyse:      { core: 'contact', trigger: 'fight', effect: 'jam' },
  veto:      { core: 'contact', trigger: 'fight', effect: 'stim' },
};

export function ultFor(agentId: string): AgentAbility | undefined {
  return AGENTS_BY_ID[agentId]?.abilities.find(a => a.slot === 'X');
}

export function readyWeaponUlt(p: LivePlayerState): boolean {
  return Boolean(PRO_KITS[p.agentId]?.replacePrimary && p.maxUltPoints > 0 && p.ultPoints >= p.maxUltPoints);
}

// 仅手动指定主武器时留大招；站位、单买甲或技能均不占用主武器指令。
// 同时用于落屏障和后续每次 AI 决策，避免下一帧或架枪结束后自动覆盖。
export function shouldUseWeaponUlt(p: LivePlayerState, orders?: readonly CoachOrder[]): boolean {
  return readyWeaponUlt(p) && !orders?.some(o => o.playerId === p.playerId && o.buy?.primaryWeaponId);
}

// 比赛中的临时攻击模式。命中判定沿用同一视线、反应、架点、致盲与伤害结算路径。
const ARMED: Record<string, {
  profile: string; interval: number; mobile: boolean;
  damage: Record<'head' | 'body' | 'leg', number>;
}> = {
  chamber: { profile: 'operator', interval: 1.25, mobile: false, damage: { head: 255, body: 155, leg: 85 } },
  jett: { profile: 'vandal', interval: 0.21, mobile: true, damage: { head: 150, body: 50, leg: 42 } },
  neon: { profile: 'phantom', interval: 0.10, mobile: true, damage: { head: 54, body: 23, leg: 18 } },
};

export function armedUltimate(p: LivePlayerState) {
  if (!p.alive || !p.ultimateSec || (p.silencedTimer ?? 0) > 0 || !p.ultimateAmmo) return undefined;
  return ARMED[p.agentId];
}

export function activeWeaponLabel(p: LivePlayerState) {
  if (armedUltimate(p)) return ultFor(p.agentId)?.nameZh;
  if (p.disarmedSec) return '副武器';
  return undefined;
}
