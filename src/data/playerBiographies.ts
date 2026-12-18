import type { Player, PlayerRole } from '../types';
import { playerKey } from '../utils/playerKey';
import { sameDraft } from './roleCalibration';
import verified from './playerBirthYears2026.json';
import audited from './playerBirthAuditV341.json';

// Generated from the Dec 15 roster audit; every birth year is tied to a
// distinct VALORANT VLR player ID + Liquipedia profile, never display names alone.
// Physical date is needed only for the requested Zeus correction. Liquipedia
// and bo3.gg list April 19; the March 27 VLR article says April 18 (same 2008).
type PublicBirth = { year: number; date?: string; birthSource?: string };
type AuditRow = PublicBirth & { vlr: string; handle: string; birthSource: string; ids?: string[]; aliases?: string[] };
const vlrId = /^vlr-[1-9]\d*$/;
const classicIds = new Map(verified.map(row => [row.id, row.vlr]));
const legacy = new Map(verified.map(row => [row.vlr, row]));
// The archive records his earlier match handle, before his spikeziN rename.
const aliases = new Map([['vlr-21661', 'spike']]);
const additions = new Map<string, AuditRow>();
const zeusBirthDate = '2008-04-19';

function validRow(row: AuditRow): boolean {
  if (!vlrId.test(row.vlr) || !row.handle?.trim() || !Number.isInteger(row.year) || row.year < 1900 || row.year > 2010)
    return false;
  try {
    const source = new URL(row.birthSource);
    if (source.protocol !== 'https:' || source.username || source.password) return false;
    if (!row.date) return true;
    return /^\d{4}-\d\d-\d\d$/.test(row.date) && row.date.startsWith(String(row.year) + '-') &&
      new Date(row.date).toISOString().slice(0, 10) === row.date;
  } catch {
    return false;
  }
}

for (const row of audited as AuditRow[]) {
  if (!validRow(row) || additions.has(row.vlr)) continue;
  additions.set(row.vlr, row);
  for (const id of row.ids ?? []) {
    if (/^[a-z0-9][a-z0-9_-]*$/i.test(id) && !classicIds.has(id)) classicIds.set(id, row.vlr);
  }
}

const normalizeHandle = (handle: string) => handle.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
const matchHandle = (a: string, b: string) => normalizeHandle(a) === normalizeHandle(b);

export function publishedBirth(player: Player): PublicBirth | undefined {
  if (player.customProfile || typeof player.handle !== 'string') return;
  const id = playerKey(player);
  const vlr = vlrId.test(id) ? id : classicIds.get(id);
  if (!vlr) return;
  const supplement = additions.get(vlr), previous = legacy.get(vlr);
  const source = supplement ?? previous;
  if (!source) return;
  // An exact source ID is necessary but not sufficient for aliases or an imported roster.
  if (!matchHandle(player.handle, source.handle) && !(previous && matchHandle(player.handle, previous.handle)) &&
      !(supplement?.aliases ?? []).some(handle => matchHandle(player.handle, handle)) &&
      aliases.get(vlr) !== normalizeHandle(player.handle)) return;
  const date = supplement?.date ?? (vlr === 'vlr-46135' && source.year === 2008 ? zeusBirthDate : undefined);
  return { year: source.year, ...(date ? { date } : {}), ...(supplement ? { birthSource: supplement.birthSource } : {}) };
}

type Change = readonly [before: string, after: string] | null;
type DraftChange = readonly [before: PlayerRole, beforePool: string[], after: PlayerRole, afterPool: string[]];
type IdentityChange = readonly [handle: string, name: Change, nationality: Change, draft: DraftChange | null];

// Exact legacy values are the guards; a slot can retain individually edited fields.
// Keep the public profile label; the game derives import residency separately.
const checked: Readonly<Record<string, IdentityChange>> = {
  'xlg-zeus': ['Zeus', ['Zhang Hao', 'Jhian Zeus Dela Vega'], ['CN', 'PH'],
    // https://www.vlr.gg/player/46135/zeus/?timespan=all
    ['Controller', ['omen', 'viper', 'brimstone', 'astra'], 'Duelist', ['neon', 'jett', 'raze', 'yoru', 'waylay']]],
  // https://www.vlr.gg/player/9803/d4v41/?timespan=all — Viper 120, Omen 12.
  // Both are practiced secondary picks; the published player stays Flex.
  'xlg-d4v41': ['d4v41', null, null,
    ['Flex', ['skye', 'viper', 'fade', 'vyse'], 'Flex', ['skye', 'viper', 'fade', 'vyse', 'omen']]],
  'xlg-happywei': ["happywei",null,["CN","TW"],null],
  'xlg-wsleo': ["WsLeo",["Wu Sheng","Huang Pinwei"],["CN","TW"],null],
  'wbg-yoyo': ["Yoyo",null,["CN","TW"],null],
  'drg-flex1n': ["Flex1n",["Loong Sze-man","Luo Rui"],["HK","CN"],null],
  'drg-spiritz1': ["SpiritZ1",null,["CN","TW"],null],
  'nova-qiutian': ["qiutiaN",null,["CN","TW"],null],
  'fpx-coconut': ["coconut",null,["US","HK"],null],
  'fpx-setrod': ["Setrod",null,["CN","TW"],null],
  '100t-vora': ["vora",null,["US","CA"],null],
  'prx-primmie': ["Primmie",["Papaphat Srichan","Papaphat Sriprapha"],null,null],
  'tyl-sharks': ["Sharks",["Sharks","Qiu Ge"],null,["Flex",["jett","phoenix","raze","skye","fade"],"Duelist",["raze","jett","phoenix","yoru","waylay"]]],
  'm8-ruxic': ["Ruxic",["Ugur Guney","Uğur Güç"],null,null],
  'srb-smoke': ["Smoke",["Smoke","Dylan Taplin"],null,["Duelist",["yoru","vyse","chamber","raze"],"Flex",["yoru","vyse","chamber","viper","cypher"]]],
  'mibr-turkish': ["turkish",["turkish","João Pedro Osorio"],null,null],
  'mibr-kring': ["Kring",["Kring","Cristopher Rhuan Pastorio"],null,null],
  'mmm-tr0ma': ["Tr0mA",["Tr0mA","Adam Hamzaoui"],null,null],
  't1-tenz': ["TenZ",null,null,["Controller",["omen","astra","yoru","jett"],"Controller",["omen","hush","chamber","phoenix","jett"]]],
  'cr-clz': ["CLZ",null,null,["Sentinel",["skye","viper","cypher","gekko"],"Sentinel",["cypher","viper","kayo","astra","jett"]]],
  'zeta-ken': ["KEN",null,null,["Sentinel",["sage","iso","neon","jett","cypher"],"Sentinel",["sage","viper","neon","raze","jett"]]],
  'cr-aace': ["Aace",null,null,["Flex",["yoru","sova","phoenix","omen","raze"],"Flex",["yoru","sova","phoenix","omen","sage"]]],
  'bbl-oroni': ["oroni",["Omer Acar","Ömer Açar"],null,["Sentinel",["chamber","vyse","cypher","viper","astra"],"Sentinel",["cypher","vyse","viper","omen","chamber"]]],
  'gen-ray': ["Ray",null,null,["Controller",["omen","neon","astra","waylay","yoru"],"Controller",["omen","astra","waylay","brimstone","harbor"]]],
};

export function restorePublishedIdentity(player: Player): Player {
  if (player.customProfile) return player;
  const id = playerKey(player);
  const change = Object.prototype.hasOwnProperty.call(checked, id) ? checked[id] : undefined;
  if (!change || typeof player.handle !== 'string' || !matchHandle(player.handle, change[0])) return player;
  const [, name, nation, currentDraft] = change;
  const next = name && player.name === name[0] ? name[1] : player.name;
  const nationality = nation && player.nationality === nation[0] ? nation[1] : player.nationality;
  const fixDraft = currentDraft && sameDraft(player, { role: currentDraft[0], agentPool: currentDraft[1] });
  if (next === player.name && nationality === player.nationality && !fixDraft) return player;
  return { ...player, name: next, nationality,
    ...(fixDraft && currentDraft ? { role: currentDraft[2], agentPool: [...currentDraft[3]] } : {}),
  };
}
