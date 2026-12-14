import { AGENTS_BY_ID, WEAPONS_BY_ID } from '../data';

export type AbilityIconCategory =
  | 'smoke'
  | 'wall'
  | 'flash'
  | 'recon'
  | 'molly'
  | 'blast'
  | 'beam'
  | 'blade'
  | 'lockdown';

export const WEAPON_ZH_NAMES: Record<string, string> = {
  classic: '标配',
  shorty: '短炮',
  frenzy: '狂怒',
  ghost: '鬼魅',
  sheriff: '正义',
  stinger: '蜂刺',
  spectre: '骇灵',
  bucky: '雄鹿',
  judge: '判官',
  bulldog: '獠犬',
  guardian: '戍卫',
  phantom: '幻影',
  vandal: '狂徒',
  marshal: '飞将',
  outlaw: '莽侠',
  operator: '冥驹',
  ares: '战神',
  odin: '奥丁',
  melee: '近战',
};

export const ALL_19_WEAPON_IDS = [
  'classic',
  'shorty',
  'frenzy',
  'ghost',
  'sheriff',
  'stinger',
  'spectre',
  'bucky',
  'judge',
  'bulldog',
  'guardian',
  'phantom',
  'vandal',
  'marshal',
  'outlaw',
  'operator',
  'ares',
  'odin',
  'melee',
] as const;

const KNOWN_WEAPON_SET = new Set<string>(ALL_19_WEAPON_IDS);

export const ABILITY_BY_ID: Record<
  string,
  { nameZh: string; category: AbilityIconCategory }
> = (() => {
  const map: Record<string, { nameZh: string; category: AbilityIconCategory }> = {
    hunters_fury: { nameZh: '狂猎之怒', category: 'beam' },
    molly: { nameZh: '技能伤害', category: 'molly' },
    smoke: { nameZh: '战术烟幕', category: 'smoke' },
    wall: { nameZh: '能量屏障', category: 'wall' },
    flash: { nameZh: '闪光致盲', category: 'flash' },
    recon: { nameZh: '侦察扫描', category: 'recon' },
    trap: { nameZh: '战术陷阱', category: 'lockdown' },
    suppress: { nameZh: '沉默脉冲', category: 'lockdown' },
    lockdown: { nameZh: '领域禁锢', category: 'lockdown' },
    beam: { nameZh: '能量光束', category: 'beam' },
    projectile: { nameZh: '技能投射', category: 'blast' },
  };

  for (const agent of Object.values(AGENTS_BY_ID)) {
    for (const ab of agent.abilities) {
      let category: AbilityIconCategory = 'molly';
      if (
        ab.id === 'sova-huntersfury' ||
        ab.id === 'brimstone-orbitalstrike' ||
        ab.id === 'neon-overdrive'
      ) {
        category = 'beam';
      } else if (ab.id === 'jett-bladestorm') {
        category = 'blade';
      } else if (
        ab.id === 'raze-paintshells' ||
        ab.id === 'raze-showstopper' ||
        ab.id === 'kayo-fragment' ||
        ab.id === 'breach-aftershock' ||
        ab.id === 'sova-shockbolt' ||
        ab.id === 'killjoy-nanoswarm'
      ) {
        category = 'blast';
      } else if (ab.utilityType === 'smoke') {
        category = 'smoke';
      } else if (ab.utilityType === 'wall' || ab.utilityType === 'shield') {
        category = 'wall';
      } else if (ab.utilityType === 'flash') {
        category = 'flash';
      } else if (ab.utilityType === 'recon') {
        category = 'recon';
      } else if (ab.utilityType === 'molly') {
        category = 'molly';
      } else if (
        ab.utilityType === 'lockdown' ||
        ab.utilityType === 'suppress' ||
        ab.utilityType === 'trap'
      ) {
        category = 'lockdown';
      }
      map[ab.id] = { nameZh: ab.nameZh, category };
    }
  }
  return map;
})();

export function getWeaponZhName(weaponId: string): string {
  return (
    WEAPONS_BY_ID[weaponId]?.nameZh ??
    WEAPON_ZH_NAMES[weaponId] ??
    ABILITY_BY_ID[weaponId]?.nameZh ??
    '战术击杀'
  );
}

/** V2 导播只用事件自带的技能/武器 ID；不凭击杀者角色推断。 */
export function recordedKillSource(event: { weaponId: string; abilityId?: string }): string {
  return event.abilityId && Object.hasOwn(ABILITY_BY_ID, event.abilityId) ? event.abilityId : event.weaponId;
}

export function isKnownWeaponId(weaponId: string): boolean {
  return KNOWN_WEAPON_SET.has(weaponId);
}

export function resolveAbilityKillMeta(
  weaponId: string,
  killerAgentId?: string,
  abilityId?: string,
  abilityNameZh?: string,
): { nameZh: string; category: AbilityIconCategory } | null {
  if (isKnownWeaponId(weaponId)) return null;

  if (abilityId && ABILITY_BY_ID[abilityId]) {
    const meta = ABILITY_BY_ID[abilityId];
    return {
      nameZh: abilityNameZh ?? meta.nameZh,
      category: meta.category,
    };
  }

  if (ABILITY_BY_ID[weaponId]) {
    const base = ABILITY_BY_ID[weaponId];
    if (weaponId === 'molly' && killerAgentId && AGENTS_BY_ID[killerAgentId]) {
      const agent = AGENTS_BY_ID[killerAgentId];
      const mollyAb = agent.abilities.find((a) => a.utilityType === 'molly');
      if (mollyAb && ABILITY_BY_ID[mollyAb.id]) {
        return {
          nameZh: abilityNameZh ?? mollyAb.nameZh,
          category: ABILITY_BY_ID[mollyAb.id]!.category,
        };
      }
    }
    if (
      weaponId === 'projectile' &&
      killerAgentId &&
      AGENTS_BY_ID[killerAgentId]
    ) {
      const agent = AGENTS_BY_ID[killerAgentId];
      const ultAb = agent.abilities.find(
        (a) => a.slot === 'X' && a.utilityType === 'projectile',
      );
      if (ultAb && ABILITY_BY_ID[ultAb.id]) {
        return {
          nameZh: abilityNameZh ?? ultAb.nameZh,
          category: ABILITY_BY_ID[ultAb.id]!.category,
        };
      }
    }
    return {
      nameZh: abilityNameZh ?? base.nameZh,
      category: base.category,
    };
  }

  if (killerAgentId && AGENTS_BY_ID[killerAgentId]) {
    const agent = AGENTS_BY_ID[killerAgentId];
    const matched = agent.abilities.find(
      (a) => a.id === weaponId || a.utilityType === weaponId,
    );
    if (matched) {
      const cat = ABILITY_BY_ID[matched.id]?.category ?? 'molly';
      return { nameZh: abilityNameZh ?? matched.nameZh, category: cat };
    }
  }

  if (abilityNameZh) {
    return { nameZh: abilityNameZh, category: 'molly' };
  }
  return null;
}

export function getKillFeedDisplayLabelZh(
  weaponId: string,
  killerAgentId?: string,
  abilityId?: string,
  abilityNameZh?: string,
): string {
  if (isKnownWeaponId(weaponId)) {
    return getWeaponZhName(weaponId);
  }
  const abMeta = resolveAbilityKillMeta(
    weaponId,
    killerAgentId,
    abilityId,
    abilityNameZh,
  );
  return abMeta?.nameZh ?? getWeaponZhName(weaponId);
}
