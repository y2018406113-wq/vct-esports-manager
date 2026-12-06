import type { Player, PlayerRole, PlayerTraitId } from '../types';

export interface TraitDefinition {
  id: PlayerTraitId;
  name: string;
  shortLabel: string;
  category: 'duel' | 'tempo' | 'mental' | 'tactical';
  color: string;
  description: string;
}

export const TRAIT_DEFINITIONS: Record<PlayerTraitId, TraitDefinition> = {
  entry_aggro: {
    id: 'entry_aggro',
    name: '干拉突破',
    shortLabel: '干拉突破',
    category: 'duel',
    color: '#ef4444',
    description:
      '首杀尝试率 +40%（主动先手探点/提速），首杀命中略降 (-2.5%)、回合首碰交火方差增大。',
  },
  operator_ace: {
    id: 'operator_ace',
    name: '大狙手',
    shortLabel: '大狙手',
    category: 'duel',
    color: '#f59e0b',
    description:
      '经济允许时冥驹 (Operator) 购入倾向大幅提高 (88%)，先手狙杀命中 +6.5%，转点移速略降 (-6%)。',
  },
  clutch_master: {
    id: 'clutch_master',
    name: '残局大师',
    shortLabel: '残局大师',
    category: 'mental',
    color: '#06b6d4',
    description: '1vX 残局时对枪精度与反应胜率加成 +11%，高压独活局面更为冷静。',
  },
  streaky: {
    id: 'streaky',
    name: '状态飘忽',
    shortLabel: '状态飘忽',
    category: 'mental',
    color: '#a855f7',
    description: '每张图开赛掷一次状态：30% 爆发（五维 +4）、30% 低迷（五维 -4）、40% 正常（0）。',
  },
  slow_starter: {
    id: 'slow_starter',
    name: '慢热型',
    shortLabel: '慢热型',
    category: 'tempo',
    color: '#3b82f6',
    description: '上半场 R1-R12 全分项 -2，下半场 R13-R24 全分项 +2，加时赛 R25+ 全分项 +4。',
  },
  big_game: {
    id: 'big_game',
    name: '大心脏',
    shortLabel: '大心脏',
    category: 'mental',
    color: '#eab308',
    description: '赛点局 (任意方 >=12)、加时赛或季后赛/国际大赛淘汰赛全分项 +3。',
  },
  refrag_specialist: {
    id: 'refrag_specialist',
    name: '补枪手',
    shortLabel: '补枪手',
    category: 'tactical',
    color: '#10b981',
    description: '与队友同点进攻或联防并在补枪窗口（Refrag）交火时，命中与补枪成功率 +10%。',
  },
  lurker: {
    id: 'lurker',
    name: '自由人',
    shortLabel: '自由人',
    category: 'tactical',
    color: '#8b5cf6',
    description: 'Default 控图单走抓单命中 +6.5%，同时独自深摸遭夹击暴露时受击风险 +3.5%。',
  },
  eco_hunter: {
    id: 'eco_hunter',
    name: '经济杀手',
    shortLabel: '经济杀手',
    category: 'tempo',
    color: '#f97316',
    description: '面对对手 Eco / 半起局时精准度 +8.5%、击杀效率飙升；对阵 Full Buy 零加成。',
  },
  save_instinct: {
    id: 'save_instinct',
    name: '保枪意识',
    shortLabel: '保枪意识',
    category: 'tactical',
    color: '#64748b',
    description: '必输劣势局提前果断退守保枪，撤离移速 +10%、主战武器结转率显著提高。',
  },
};

export const TRAIT_IDS: PlayerTraitId[] = Object.keys(TRAIT_DEFINITIONS) as PlayerTraitId[];

/**
 * Tunable simulation constants for all 10 player traits.
 * Centralized here so balance tuning never requires hunting through simulation code.
 */
export const TRAIT_CONFIG = {
  entry_aggro: {
    firstContactRateBonus: 0.4, // +40% (within +30%~+50% spec)
    openingAccuracyShift: -0.025,
    openingVarianceSpread: 0.24,
    paceBoost: 1.05,
  },
  operator_ace: {
    purchaseProbability: 0.88,
    minCreditsThreshold: 4700,
    sniperFirstShotAccuracyBonus: 0.065,
    rotateMoveSpeedFactor: 0.94,
  },
  clutch_master: {
    clutchAccuracyBonus: 0.11, // +11% (within +8%~+15% spec)
    clutchReactionBonus: 0.12,
  },
  streaky: {
    hotChance: 0.3,
    coldChance: 0.3,
    hotDelta: 4,
    coldDelta: -4,
  },
  slow_starter: {
    firstHalfDelta: -2,
    secondHalfDelta: 2,
    overtimeDelta: 4,
  },
  big_game: {
    clutchRoundAttributeBonus: 3,
  },
  refrag_specialist: {
    refragHitBonus: 0.1, // +10% spec
  },
  lurker: {
    lurkAssignWeightBonus: 0.45,
    isolatedPickBonus: 0.065,
    caughtFlankPenalty: 0.035,
  },
  eco_hunter: {
    antiEcoAccuracyBonus: 0.085,
    antiEcoDamageScale: 1.12,
  },
  save_instinct: {
    outnumberedThresholdShift: 1,
    saveMoveSpeedBonus: 0.1,
    evadeIncomingAccuracyReduction: 0.06,
  },
} as const;

export const PLAYER_TRAIT_OVERRIDES: Record<string, PlayerTraitId[]> = {
  // === CN Stars & Starters ===
  'xlg-zmjjkk': ['operator_ace', 'big_game'],
  'xlg-zeus': ['refrag_specialist', 'save_instinct'],
  'xlg-d4v41': ['refrag_specialist', 'clutch_master'],
  'xlg-happywei': ['lurker', 'clutch_master'],
  'xlg-wsleo': ['refrag_specialist'],
  'blg-whzy': ['entry_aggro', 'streaky'],
  'blg-smoggy': ['refrag_specialist', 'big_game'],
  'blg-knight': ['refrag_specialist'],
  'blg-nephh': ['save_instinct', 'slow_starter'],
  'blg-rushia': ['clutch_master'],
  'te-kai': ['operator_ace', 'eco_hunter'],
  'te-chichoo': ['clutch_master', 'save_instinct'],
  'te-nobody': ['lurker', 'streaky'],
  'te-nicc': ['refrag_specialist'],
  'te-delb': ['save_instinct'],
  'ag-jinggg': ['entry_aggro', 'streaky'],
  'ag-spring': ['refrag_specialist', 'eco_hunter'],
  'ag-f4ngeer': ['operator_ace', 'lurker'],
  'edg-stew': ['operator_ace', 'slow_starter'],
  'edg-jieni7': ['entry_aggro'],
  'wbg-fengf': ['entry_aggro', 'eco_hunter'],
  'wbg-lysoar': ['clutch_master', 'save_instinct'],
  'jdg-jkuro': ['save_instinct', 'refrag_specialist'],
  'tyl-splash': ['entry_aggro', 'streaky'],
  'tyl-siufatbb': ['big_game', 'save_instinct'],
  'wol-yuicaw': ['streaky', 'entry_aggro'],
  'wol-haodong': ['save_instinct'],
  'wol-levius': ['clutch_master'],
  'drg-life': ['entry_aggro', 'streaky'],
  'drg-aaaay': ['refrag_specialist', 'clutch_master'],
  'nova-guang': ['eco_hunter', 'entry_aggro'],

  // === Pacific Stars & Starters ===
  'prx-something': ['operator_ace', 'entry_aggro'],
  'prx-forsaken': ['big_game', 'refrag_specialist'],
  'prx-invy': ['clutch_master', 'refrag_specialist'],
  'prx-patmen': ['save_instinct', 'refrag_specialist'],
  'prx-primmie': ['entry_aggro', 'eco_hunter'],
  'gen-t3xture': ['operator_ace', 'entry_aggro'],
  'gen-mako': ['clutch_master', 'save_instinct'],
  'gen-munchkin': ['big_game', 'refrag_specialist'],
  'gen-karon': ['clutch_master', 'slow_starter'],
  'gen-dambi': ['entry_aggro', 'streaky'],
  't1-buzz': ['entry_aggro', 'big_game'],
  't1-stax': ['clutch_master', 'refrag_specialist'],
  't1-tenz': ['streaky', 'entry_aggro'],
  't1-izu': ['lurker', 'refrag_specialist'],
  't1-crashies': ['refrag_specialist', 'clutch_master'],
  'rrq-jemkin': ['operator_ace', 'entry_aggro'],
  'rrq-monyet': ['streaky'],
  'rrq-xffero': ['clutch_master'],
  'ts-jessievash': ['slow_starter', 'save_instinct'],
  'tln-jitboys': ['clutch_master', 'lurker'],
  'dfm-lakia': ['big_game', 'refrag_specialist'],

  // === Americas Stars & Starters ===
  'sen-oxy': ['entry_aggro', 'eco_hunter'],
  'sen-brawk': ['refrag_specialist', 'clutch_master'],
  'sen-keiko': ['operator_ace', 'refrag_specialist'],
  'sen-johnqt': ['clutch_master', 'save_instinct'],
  'sen-zellsis': ['big_game', 'refrag_specialist'],
  'g2-sato': ['entry_aggro', 'streaky'],
  'g2-trent': ['refrag_specialist', 'big_game'],
  'g2-kingg': ['clutch_master', 'refrag_specialist'],
  'g2-leaf': ['lurker', 'clutch_master'],
  'g2-hyunmin': ['entry_aggro'],
  'nrg-mada': ['entry_aggro', 'eco_hunter'],
  'nrg-s0m': ['refrag_specialist', 'clutch_master'],
  'nrg-eeiu': ['lurker', 'save_instinct'],
  'nrg-skuba': ['clutch_master'],
  'nrg-ethan': ['big_game', 'refrag_specialist'],
  'lev-aspas': ['operator_ace', 'big_game'],
  'lev-c0m': ['lurker', 'save_instinct'],
  'lev-tex': ['clutch_master'],
  'kru-keznit': ['entry_aggro', 'streaky'],
  'loud-pancada': ['clutch_master', 'slow_starter'],
  'loud-cauanzin': ['refrag_specialist', 'big_game'],
  'loud-dgzin': ['operator_ace', 'streaky'],
  '100t-asuna': ['entry_aggro', 'streaky'],
  '100t-cryocells': ['operator_ace', 'slow_starter'],
  '100t-n4rrate': ['entry_aggro', 'refrag_specialist'],
  '100t-boostio': ['big_game', 'eco_hunter'],
  'eg-derrek': ['clutch_master'],

  // === EMEA Stars & Starters ===
  'fnc-kaajak': ['operator_ace', 'entry_aggro'],
  'fnc-cloud': ['refrag_specialist', 'clutch_master'],
  'fnc-valyn': ['refrag_specialist', 'big_game'],
  'fnc-minny': ['lurker'],
  'fnc-marteen': ['streaky', 'entry_aggro'],
  'th-miniboo': ['entry_aggro', 'streaky'],
  'th-wo0t': ['big_game', 'refrag_specialist'],
  'th-riens': ['clutch_master', 'big_game'],
  'th-benjyfishy': ['lurker', 'clutch_master'],
  'th-boo': ['save_instinct', 'slow_starter'],
  'vit-jawgemo': ['entry_aggro', 'big_game'],
  'vit-sayonara': ['clutch_master'],
  'vit-chronicle': ['big_game', 'clutch_master'],
  'vit-jamppi': ['operator_ace', 'save_instinct'],
  'tl-nats': ['lurker', 'clutch_master'],
  'tl-kamo': ['entry_aggro', 'streaky'],
  'tl-patitek': ['refrag_specialist', 'big_game'],
  'fut-xeus': ['entry_aggro', 'eco_hunter'],
  'fut-mrfalin': ['save_instinct'],
  'fut-yetujey': ['lurker', 'clutch_master'],
  'navi-ange1': ['save_instinct', 'streaky'],
  'navi-shao': ['clutch_master', 'refrag_specialist'],
  'navi-koalanoob': ['operator_ace', 'eco_hunter'],
  'kc-saadhak': ['big_game', 'save_instinct'],
  'kc-sayf': ['operator_ace', 'streaky'],
  'kc-suygetsu': ['lurker', 'save_instinct'],
  'm8-alfajer': ['big_game', 'lurker'],
  'm8-boaster': ['save_instinct', 'refrag_specialist'],
  'apk-florescent': ['entry_aggro', 'eco_hunter'],

  // === Free Agents ===
  'fa-derke': ['entry_aggro', 'big_game'],
  'fa-vo0kashu': ['lurker', 'clutch_master'],
  'fa-less': ['lurker', 'clutch_master'],
  'fa-leo': ['clutch_master', 'big_game'],
  'fa-yay': ['operator_ace', 'slow_starter'],
  'fa-marved': ['clutch_master', 'lurker'],
  'fa-sacy': ['big_game', 'refrag_specialist'],
  'fa-scream': ['streaky', 'eco_hunter'],
  'fa-cned': ['operator_ace', 'streaky'],
  'fa-rb': ['refrag_specialist', 'save_instinct'],
};

function hashPlayerId(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

const ROLE_TRAIT_POOLS: Record<PlayerRole, PlayerTraitId[]> = {
  Duelist: ['entry_aggro', 'operator_ace', 'streaky', 'eco_hunter', 'big_game'],
  Initiator: ['refrag_specialist', 'clutch_master', 'slow_starter', 'big_game', 'save_instinct'],
  Controller: ['clutch_master', 'save_instinct', 'lurker', 'slow_starter', 'refrag_specialist'],
  Sentinel: ['lurker', 'clutch_master', 'save_instinct', 'slow_starter', 'big_game'],
  Flex: ['refrag_specialist', 'lurker', 'streaky', 'eco_hunter', 'slow_starter'],
};

/**
 * Resolves 1–2 traits per player deterministically: uses hand-curated overrides
 * for signature pros and playstyle-derived role templates for the full 250-player DB.
 */
export function resolvePlayerTraits(
  player: Pick<Player, 'id' | 'role' | 'aim' | 'clutch' | 'utility' | 'agentPool'>,
): PlayerTraitId[] {
  const override = PLAYER_TRAIT_OVERRIDES[player.id];
  if (override && override.length > 0) {
    return override.slice(0, 2);
  }

  const pool = ROLE_TRAIT_POOLS[player.role] ?? ROLE_TRAIT_POOLS.Flex;
  const seed = hashPlayerId(player.id);
  const picks: PlayerTraitId[] = [];

  // Role & stat bias for primary trait
  if (player.role === 'Duelist') {
    if (
      (player.agentPool.includes('jett') || player.agentPool.includes('chamber')) &&
      seed % 4 === 0
    ) {
      picks.push('operator_ace');
    } else if (player.aim >= 87 || seed % 2 === 0) {
      picks.push('entry_aggro');
    } else {
      picks.push(seed % 3 === 1 ? 'eco_hunter' : 'streaky');
    }
  } else if (player.role === 'Sentinel') {
    picks.push(player.clutch >= 84 || seed % 3 === 0 ? 'lurker' : 'save_instinct');
  } else if (player.role === 'Controller') {
    picks.push(player.clutch >= 85 ? 'clutch_master' : 'save_instinct');
  } else if (player.role === 'Initiator') {
    picks.push(player.utility >= 84 ? 'refrag_specialist' : 'slow_starter');
  } else {
    picks.push(pool[seed % pool.length]!);
  }

  // ~60% of remaining pros carry a complementary 2nd trait so average hovers around 1.6 traits
  const wantSecond = seed % 5 !== 0;
  if (wantSecond) {
    const candidate = pool[(seed >>> 3) % pool.length]!;
    if (!picks.includes(candidate)) {
      picks.push(candidate);
    } else {
      const alt = pool[((seed >>> 3) + 1) % pool.length]!;
      if (!picks.includes(alt)) picks.push(alt);
    }
  }

  return picks.slice(0, 2);
}
