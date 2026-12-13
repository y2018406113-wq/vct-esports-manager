import type { AbilitySlot, Agent, AgentAbility, MapId, UtilityType } from '../types';
import { AGENT_META_BY_ID } from './agentCatalog';

// The manager models the team effect, not frame-perfect live game abilities.
// Durations, costs, slot routing, preferred maps and coefficients are simulation parameters.
// Names/roles: https://playvalorant.com/en-us/agents/ ; Hush: patch 13.09, Veto: 11.07b.
interface AgentPlan {
  defaultSlot: Exclude<AbilitySlot, 'X'>;
  maps: readonly MapId[];
  bpPriority: number;
  quickUtility: number;
  kit: Record<AbilitySlot, readonly [string, string, UtilityType, number, number, number, number?]>;
}

export const EXTENDED_PLANS: Readonly<Record<string, AgentPlan>> = {
  phoenix: {
    defaultSlot: 'E', maps: ['haven', 'ascent', 'bind'], bpPriority: 2, quickUtility: 0.006,
    kit: {
      C: ['Blaze', '火墙', 'wall', 6, 1, 150],
      Q: ['Hot Hands', '火区', 'molly', 4, 1, 200],
      E: ['Curveball', '弧光', 'flash', 1.4, 1, 0],
      X: ['Run It Back', '再战', 'shield', 6, 1, 0, 6],
    },
  },
  reyna: {
    defaultSlot: 'C', maps: ['icebox', 'ascent', 'haven'], bpPriority: 2, quickUtility: 0.005,
    kit: {
      C: ['Leer', '睨视', 'flash', 1.3, 2, 200],
      Q: ['Devour', '吞噬', 'heal', 2, 1, 200],
      E: ['Dismiss', '消散', 'mobility', 1.2, 1, 0],
      X: ['Empress', '女皇', 'shield', 8, 1, 0, 6],
    },
  },
  waylay: {
    defaultSlot: 'C', maps: ['lotus', 'split', 'sunset'], bpPriority: 3, quickUtility: 0.006,
    kit: {
      C: ['Saturate', '光束迟滞', 'trap', 3, 1, 200],
      Q: ['Lightspeed', '光速疾驰', 'mobility', 1.2, 1, 250],
      E: ['Refract', '折光回位', 'mobility', 1, 1, 0],
      X: ['Convergent Paths', '光轨汇聚', 'trap', 5, 1, 0, 8],
    },
  },
  hush: {
    defaultSlot: 'E', maps: ['split', 'corrode', 'bind'], bpPriority: 2, quickUtility: 0.005,
    kit: {
      C: ['Flow', '念流', 'mobility', 1, 1, 150],
      Q: ['Flashbulb', '闪光', 'flash', 1.2, 1, 200],
      E: ['Displacement', '引力干扰', 'trap', 2.2, 1, 0],
      X: ['Suspension', '悬停', 'trap', 4, 1, 0, 8],
    },
  },
  tejo: {
    defaultSlot: 'C', maps: ['lotus', 'bind', 'fracture'], bpPriority: 3, quickUtility: 0.006,
    kit: {
      C: ['Stealth Drone', '隐形侦察', 'recon', 2.4, 1, 200],
      Q: ['Special Delivery', '震荡', 'trap', 1.6, 1, 200],
      E: ['Guided Salvo', '区域压制', 'molly', 2.5, 1, 0],
      X: ['Armageddon', '区域清场', 'molly', 4, 1, 0, 8],
    },
  },
  harbor: {
    defaultSlot: 'E', maps: ['pearl', 'breeze', 'abyss'], bpPriority: 3, quickUtility: 0.006,
    kit: {
      C: ['Storm Surge', '潮涌', 'trap', 2, 1, 150],
      Q: ['High Tide', '水幕', 'wall', 8, 1, 200],
      E: ['Cove', '水盾烟幕', 'smoke', 12, 1, 0],
      X: ['Reckoning', '怒涛', 'trap', 5, 1, 0, 7],
    },
  },
  miks: {
    defaultSlot: 'E', maps: ['haven', 'corrode', 'sunset'], bpPriority: 2, quickUtility: 0.005,
    kit: {
      C: ['M-pulse', '脉冲恢复', 'heal', 2, 1, 200],
      Q: ['Harmonize', '协奏', 'mobility', 1, 1, 150],
      E: ['Waveform', '声波烟幕', 'smoke', 11, 2, 0],
      X: ['Bassquake', '低频震荡', 'trap', 3.5, 1, 0, 8],
    },
  },
  sage: {
    defaultSlot: 'Q', maps: ['icebox', 'split', 'bind'], bpPriority: 3, quickUtility: 0.007,
    kit: {
      C: ['Barrier Orb', '屏障', 'wall', 12, 1, 300],
      Q: ['Slow Orb', '减速领域', 'trap', 6, 2, 100],
      E: ['Healing Orb', '治愈', 'heal', 2, 1, 0],
      X: ['Resurrection', '复苏支援', 'heal', 3, 1, 0, 8],
    },
  },
  deadlock: {
    defaultSlot: 'Q', maps: ['ascent', 'abyss', 'split'], bpPriority: 2, quickUtility: 0.006,
    kit: {
      C: ['Barrier Mesh', '防护网', 'wall', 10, 1, 300],
      Q: ['Sonic Sensor', '声波感应', 'trap', 90, 2, 200],
      E: ['GravNet', '重力网', 'trap', 4, 1, 0],
      X: ['Annihilation', '纳米束缚', 'trap', 5, 1, 0, 7],
    },
  },
  veto: {
    defaultSlot: 'Q', maps: ['corrode', 'haven', 'lotus'], bpPriority: 2, quickUtility: 0.005,
    kit: {
      C: ['Crosscut', '转位', 'mobility', 1.2, 1, 200],
      Q: ['Chokehold', '禁锢', 'trap', 90, 1, 200],
      E: ['Interceptor', '技能拦截', 'suppress', 3, 1, 0],
      X: ['Evolution', '进化', 'shield', 6, 1, 0, 7],
    },
  },
};

const radius: Partial<Record<UtilityType, number>> = { smoke: 4.5, flash: 9, recon: 13, molly: 4, trap: 5, suppress: 8 };
export const EXTENDED_AGENTS: Agent[] = Object.entries(EXTENDED_PLANS).map(([id, plan]) => {
  const abilities = (['C', 'Q', 'E', 'X'] as const).map((slot): AgentAbility => {
    const [name, nameZh, utilityType, durationSec, charges, cost, ultPoints] = plan.kit[slot];
    return {
      id: id + '-' + name.toLowerCase().replaceAll(' ', '-'), name, nameZh, slot, utilityType, durationSec, charges, cost,
      ...(ultPoints ? { ultPoints } : {}), radiusMeters: radius[utilityType] ?? 3, rangeMeters: 35, castTimeSec: 0.25,
      description: '经理模式简化效果：' + nameZh + '。参数仅用于本作模拟。',
    };
  });
  return { ...AGENT_META_BY_ID[id]!, abilities, counters: [] };
});

// No change to old map priorities. Only an agent in the player's own pool gets the new fit.
export function extendedMapFit(id: string, map: MapId) {
  const plan = EXTENDED_PLANS[id];
  return plan?.maps.includes(map) ? plan.bpPriority : 0;
}

export function extendedQuickFit(id: string, map: MapId, utility: number) {
  const plan = EXTENDED_PLANS[id];
  if (!plan) return 0;
  return plan.quickUtility * (plan.maps.includes(map) ? 1 : 0.5) * utility / 100;
}
