// Shared, dependency-free roster for the manager and Match 2.0.
// English names and roles: https://playvalorant.com/en-us/agents/ ; CN names per approved roster.
// Glyphs are local, original position marks, not a CDN or hero portraits.
export interface AgentMeta {
  readonly id: string;
  readonly name: string;
  readonly nameZh: string;
  readonly role: 'Duelist' | 'Initiator' | 'Controller' | 'Sentinel';
  readonly color: string;
  readonly iconPath: string;
  readonly aliases: readonly string[];
}

const paths = {
  Duelist: 'M6 19 13 5l-1 6 6-3-7 11 1-6Z',
  Initiator: 'M5 7h7l6 5-6 5H5l6-5Z',
  Controller: 'M5 13a7 7 0 1 0 14 0l-3-6-4 5-4-5Z',
  Sentinel: 'M5 5h14v8l-7 7-7-7Zm4 4v3l3 3 3-3V9Z',
} as const;

function meta(name: string, nameZh: string, role: AgentMeta['role'], color: string, ...aliases: string[]): AgentMeta {
  const id = name.toLowerCase().replace('/', '');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect width="24" height="24" rx="5" fill="#111622"/><path fill="${color}" fill-rule="evenodd" d="${paths[role]}"/></svg>`;
  return Object.freeze({
    id, name, nameZh, role, color, aliases: Object.freeze(aliases),
    iconPath: 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent(svg),
  });
}

export const AGENT_CATALOG: readonly AgentMeta[] = Object.freeze([
  meta('Jett', '捷风', 'Duelist', '#38BDF8'),
  meta('Raze', '雷兹', 'Duelist', '#F97316'),
  meta('Phoenix', '不死鸟', 'Duelist', '#FFA45D'),
  meta('Reyna', '芮娜', 'Duelist', '#E879F9'),
  meta('Yoru', '夜露', 'Duelist', '#3B82F6'),
  meta('Neon', '霓虹', 'Duelist', '#22D3EE'),
  meta('Iso', '壹决', 'Duelist', '#A855F7'),
  meta('Waylay', '幻棱', 'Duelist', '#FDE68A'),
  meta('Hush', '遐思', 'Duelist', '#AF9DFB'),
  meta('Sova', '猎枭', 'Initiator', '#2563EB'),
  meta('Breach', '铁臂', 'Initiator', '#D97706'),
  meta('Skye', '斯凯', 'Initiator', '#22C55E'),
  meta('KAY/O', 'K/O', 'Initiator', '#0EA5E9'),
  meta('Fade', '黑梦', 'Initiator', '#4F46E5'),
  meta('Gekko', '盖可', 'Initiator', '#84CC16'),
  meta('Tejo', '钛狐', 'Initiator', '#F5A667'),
  meta('Brimstone', '炼狱', 'Controller', '#EA580C'),
  meta('Viper', '蝰蛇', 'Controller', '#10B981'),
  meta('Omen', '幽影', 'Controller', '#6366F1'),
  meta('Astra', '星礈', 'Controller', '#9333EA'),
  meta('Harbor', '海神', 'Controller', '#27C5BC'),
  meta('Clove', '暮蝶', 'Controller', '#EC4899'),
  meta('Miks', '迷核', 'Controller', '#55DFB9'),
  meta('Sage', '贤者', 'Sentinel', '#67E8D2'),
  meta('Cypher', '零', 'Sentinel', '#94A3B8', '瑟符'),
  meta('Killjoy', '奇乐', 'Sentinel', '#EAB308'),
  meta('Chamber', '尚勃勒', 'Sentinel', '#FBBF24', '尚博勒'),
  meta('Deadlock', '钢锁', 'Sentinel', '#B8D8FD'),
  meta('Vyse', '维斯', 'Sentinel', '#C084FC'),
  meta('Veto', '禁灭', 'Sentinel', '#8CD6AD'),
]);

export const AGENT_META_BY_ID: Readonly<Record<string, AgentMeta>> =
  Object.freeze(Object.fromEntries(AGENT_CATALOG.map(entry => [entry.id, entry])));
const lookup = new Map<string, string>();
for (const agent of AGENT_CATALOG) {
  for (const key of [agent.id, agent.name, agent.nameZh, ...agent.aliases]) lookup.set(key.toLowerCase(), agent.id);
}

export function canonicalAgentId(value: unknown): string | undefined {
  return typeof value === 'string' ? lookup.get(value.trim().toLowerCase()) : undefined;
}

/** Strict input: aliases for the same ID cannot occupy two slots. */
export function canonicalAgentPool(value: unknown): string[] | undefined {
  if (!Array.isArray(value) || !value.length || value.length > AGENT_CATALOG.length) return;
  const ids = new Set<string>();
  for (const item of value) {
    const id = canonicalAgentId(item);
    if (!id || ids.has(id)) return;
    ids.add(id);
  }
  return [...ids];
}
