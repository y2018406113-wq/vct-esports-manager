import type { MicroStyle, Player, PlayerAttributes, PlayerRole, PlayerTraitId } from '../types';

export const STYLE_AXES = [
  ['aggression', '激进干拉', '抢前点，主动探信息'],
  ['lurk', '绕后嗅觉', '静步控边，伺机截回防'],
  ['clutchIQ', '残局博弈', '假拆、切角和拖时间'],
  ['discipline', '补枪保枪', '紧跟队友，劣势时保装备'],
] as const;

export function validStyle(value: unknown): value is MicroStyle {
  return !!value && typeof value === 'object' && STYLE_AXES.every(([key]) => {
    const n = (value as MicroStyle)[key];
    return Number.isInteger(n) && n >= 0 && n <= 100;
  });
}

type Source = PlayerAttributes & {
  role: PlayerRole; traits: PlayerTraitId[];
  isIgl?: boolean; id?: string; customProfile?: Player['customProfile'];
};

// [first contact, flank, team discipline]. The fourth axis is individual rather than role-led.
const bases: Record<PlayerRole, [number, number, number]> = {
  Duelist: [74, 24, 41], Sentinel: [36, 65, 58], Initiator: [52, 34, 65],
  Controller: [34, 52, 66], Flex: [55, 48, 52],
};

// Game-design priors, not measured percentages. See docs/player-micro.md.
// Stable registration IDs survive transfers. Never match arbitrary user handles.
const classics: Record<string, string> = {
  'xlg-zmjjkk': 'vlr-3520', 'fut-aspas': 'vlr-8480', 'kru-less': 'vlr-8447',
  'tl-nats': 'vlr-457', 'm8-boaster': 'vlr-438', 'fa-less': 'vlr-8447',
};
const anchors: Record<string, MicroStyle> = {
  'vlr-3520': { aggression: 100, lurk: 18, clutchIQ: 81, discipline: 43 },
  'vlr-8480': { aggression: 69, lurk: 35, clutchIQ: 96, discipline: 81 },
  'vlr-8447': { aggression: 45, lurk: 81, clutchIQ: 94, discipline: 88 },
  'vlr-457': { aggression: 35, lurk: 100, clutchIQ: 84, discipline: 71 },
  'vlr-438': { aggression: 20, lurk: 44, clutchIQ: 82, discipline: 100 },
};

export function playerStyle(p: Source): MicroStyle {
  if (validStyle(p.customProfile?.microStyle)) return { ...p.customProfile.microStyle };
  const [press, flank, team] = bases[p.role] ?? bases.Flex;
  const has = (trait: PlayerTraitId) => p.traits?.includes(trait) ? 1 : 0;
  const id = p.customProfile ? '' : p.id?.split(':p:').at(-1) ?? '';
  const anchor = anchors[classics[id] ?? id];
  const score = (key: keyof MicroStyle, raw: number) =>
    Math.round(Math.max(0, Math.min(100, anchor ? 0.75 * anchor[key] + 0.25 * raw : raw)));
  return {
    aggression: score('aggression', press + (p.aim - p.gameSense) * 0.7 +
      11 * has('entry_aggro') + 5 * has('eco_hunter') - 5 * has('save_instinct')),
    lurk: score('lurk', flank + (p.gameSense - 80) * 0.9 + 15 * has('lurker') - 5 * has('entry_aggro')),
    clutchIQ: score('clutchIQ', 60 + (p.clutch - 80) * 1.35 + (p.gameSense - 80) * 0.55 +
      (p.composure - 80) * 0.5 + 10 * has('clutch_master') + 4 * has('big_game')),
    discipline: score('discipline', team + (p.utility + p.composure - 160) * 0.5 +
      9 * has('refrag_specialist') + 9 * has('save_instinct') + (p.isIgl ? 5 : 0)),
  };
}
