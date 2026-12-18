import type { MapId, Team } from '../types';
import { playerKey } from '../utils/playerKey';

export const openingChoices = {
  auto: '交给指挥', rush: '抢占前点', mid: '控制中路', info: '前探拿信息', hold: '保守防前压',
};
export const midChoices = { auto: '交给指挥', rotate: '遇重防转点', burst: '交道具提速', contact: '慢摸找突破' };
export const postChoices = { auto: '交给指挥', cross: '借掩体交叉架枪 · 拖包', hunt: '主动抓回防', flank: '外围单摸断后' };
export const defOpening = { ...openingChoices, rush: '多人前顶', hold: '收缩固守' };
export const defMid = { ...midChoices, rotate: '见人快速补防', burst: '交道具反清', contact: '静守等信息' };
export const defPost = { ...postChoices, cross: '集结交叉掩护', hunt: '抢先回防', flank: '分人绕后' };
export const riskChoices = { auto: '指挥判断', force: '倾向强起', eco: '倾向节约' };
export const dutyChoices = { entry: '突破', lurk: '单摸', anchor: '殿后' };
export type ScriptSide = 'attack' | 'defense';
export type TacticBook = Partial<Record<MapId, Partial<Record<ScriptSide, TacticScript>>>>;
export interface TacticScript {
  opening: keyof typeof openingChoices;
  mid: keyof typeof midChoices;
  post: keyof typeof postChoices;
  risk: keyof typeof riskChoices;
  sniper?: string;
  duties: Record<string, keyof typeof dutyChoices>;
}

export const defaultScript: TacticScript = { opening: 'auto', mid: 'auto', post: 'auto', risk: 'auto', duties: {} };

export function validScript(value: unknown): value is TacticScript {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const s = value as TacticScript;
  return typeof s.opening === 'string' && Object.prototype.hasOwnProperty.call(openingChoices, s.opening) &&
    typeof s.mid === 'string' && Object.prototype.hasOwnProperty.call(midChoices, s.mid) &&
    typeof s.post === 'string' && Object.prototype.hasOwnProperty.call(postChoices, s.post) &&
    typeof s.risk === 'string' && Object.prototype.hasOwnProperty.call(riskChoices, s.risk) &&
    (s.sniper === undefined || (typeof s.sniper === 'string' && !!s.sniper)) &&
    !!s.duties && typeof s.duties === 'object' && !Array.isArray(s.duties) &&
    Object.keys(s.duties).length <= 5 && Object.entries(s.duties).every(([id, v]) =>
      !!id && typeof v === 'string' && Object.prototype.hasOwnProperty.call(dutyChoices, v));
}

// Store stable career identities. Live assignments use only the current starters' IDs:
// a transfer or bench swap must never transfer an individual's instruction to a replacement.
export function storeScript(team: Team, script: TacticScript): TacticScript | undefined {
  if (!validScript(script)) return;
  const ids = new Map(team.roster.map(p => [p.id, playerKey(p)]));
  if ((script.sniper && !ids.has(script.sniper)) || Object.keys(script.duties).some(id => !ids.has(id))) return;
  return { ...script, sniper: script.sniper && ids.get(script.sniper),
    duties: Object.fromEntries(Object.entries(script.duties).map(([id, duty]) => [ids.get(id)!, duty])) };
}

export function scriptFor(team: Team, map: MapId, side: ScriptSide): TacticScript | undefined {
  const stored = team.tacticScripts?.[map]?.[side];
  if (!stored || !validScript(stored)) return;
  const duties: TacticScript['duties'] = {};
  let sniper: string | undefined;
  for (const p of team.roster) {
    const key = playerKey(p);
    if (stored.sniper === key) sniper = p.id;
    if (Object.prototype.hasOwnProperty.call(stored.duties, key)) duties[p.id] = stored.duties[key]!;
  }
  return { ...stored, duties, sniper };
}
