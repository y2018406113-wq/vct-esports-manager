import type { Player, PlayerRole } from '../types';
import { sameDraft } from './roleCalibration';
import verified from './playerBirthYears2026.json';

// Generated from the Dec 15 roster audit; every birth year is tied to a
// distinct VALORANT VLR player ID + Liquipedia profile, never display names alone.
// Physical date is needed only for the requested Zeus correction. Liquipedia
// and bo3.gg list April 19; the March 27 VLR article says April 18 (same 2008).
const birthByClassic = new Map(verified.map(row => [row.id, row]));
const birthByVlr = new Map(verified.map(row => [row.vlr, row]));
const zeusBirthDate = '2008-04-19';

function identityKey(player: Player) { return player.id.split(':p:').at(-1) ?? player.id; }
const matchHandle = (a: string, b: string) => a.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase() ===
  b.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();

export function publishedBirth(player: Player): { year: number; date?: string } | undefined {
  if (player.customProfile) return;
  const id = identityKey(player);
  // Edition JSON binds historical players to VLR numerical IDs, including
  // documented aliases and transfers carrying a different current handle.
  const archived = /^hist-20\d{2}:/.test(player.id);
  const source = archived ? birthByVlr.get(id) : birthByClassic.get(id);
  if (!source || (!archived && (typeof player.handle !== 'string' || !matchHandle(player.handle, source.handle)))) return;
  return { year: source.year, ...(source.vlr === 'vlr-46135' ? { date: zeusBirthDate } : {}) };
}

type Change = readonly [before: string, after: string] | null;
type DraftChange = readonly [before: PlayerRole, beforePool: string[], after: PlayerRole, afterPool: string[]];
type IdentityChange = readonly [handle: string, name: Change, nationality: Change, draft: DraftChange | null];

// Exact legacy values are the guards; a slot can retain individually edited fields.
// Nationality here is the profile label, not the game's import-seat registration.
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
  const id = identityKey(player);
  const change = Object.hasOwn(checked, id) ? checked[id] : undefined;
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
