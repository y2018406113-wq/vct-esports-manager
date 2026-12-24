/** 2027-only source bridge. VLR identities are exact, never handle-only guesses.
 * Published agent appearances inform role/pool; all five-dimensional ratings
 * are preseason game estimates, not official VLR scores.
 */
import type { Player, PlayerRole, PlayerTraitId } from '../../types';
import { CONTRACTED_PLAYERS_2026, computeLegacyPlayerRating } from '../teams2026';

type Profile = Pick<Player,'name'|'role'|'nationality'|'aim'|'gameSense'|'clutch'|'utility'|'composure'|'rating'|'agentPool'|'traits'|'marketValue'> & {allowInferredTraits?:boolean};
type Stats = readonly [number,number,number,number,number];
const make = (name:string,nationality:string,role:PlayerRole,stats:Stats,agentPool:string[],traits:PlayerTraitId[]=[]):Profile => {
  const [aim,gameSense,clutch,utility,composure]=stats;
  const ratings={aim,gameSense,clutch,utility,composure};
  const rating=computeLegacyPlayerRating(ratings);
  return {name,nationality,role,...ratings,rating,agentPool,traits,marketValue:rating*1800,allowInferredTraits:false};
};
// Explicit ID bridge to the existing classic profiles, leaving those source rows unchanged.
const classic:Record<number,string>={17770:'blg-alvinboy',46532:'wbg-satoshi',64849:'tyl-sharks',58958:'aq-yanggg'};
const supplements:Record<number,Profile>={
  // Manager-approved 2027 estimate; verified identity in playerBirthYears2026.json.
  47101:make('丁宣鹏','CN','Duelist',[82,76,76,75,74],['neon','jett','raze','yoru'],['entry_aggro','eco_hunter']),
  // https://www.vlr.gg/player/22291/razziss/?timespan=all
  22291:make('Timur Taisaev','RU','Duelist',[84,77,78,74,77],['jett','yoru','waylay','raze','neon']),
  // https://www.vlr.gg/player/34181/green/?timespan=all and recent Omen/Neon appearances.
  34181:make('邱建智','中国台湾','Flex',[80,77,76,81,76],['omen','raze','yoru','breach','jett','neon']),
  // https://www.vlr.gg/player/39060/kodeth/?timespan=all — primary duelist, Jett/Raze.
  39060:make('Bo Li','CN','Duelist',[80,74,75,72,76],['jett','raze','neon','killjoy']),
  // https://www.vlr.gg/player/56305/folykiki/?timespan=all — overwhelmingly Neon; name not published.
  56305:make('Folykiki','CN','Duelist',[82,75,75,75,75],['neon','waylay','yoru','jett','chamber']),
  // https://www.vlr.gg/player/7107/never — recent Chamber 68%; historically Jett/Raze.
  7107:make('Vsevolod Suslov','RU','Sentinel',[85,79,80,75,79],['chamber','jett','raze','phoenix','waylay','neon'],['operator_ace']),
  // https://www.vlr.gg/player/8240/layla/?timespan=all — Killjoy/Cypher, recent Cypher/Viper/Fade.
  8240:make('Hoàng Đức Hùng','VN','Sentinel',[78,79,77,82,76],['cypher','killjoy','viper','fade','omen','sage']),
  // https://www.vlr.gg/player/14440/chaos/?timespan=all — Raze/Jett and Omen/Brimstone.
  14440:make('陈俊霖','中国香港','Flex',[80,76,77,77,75],['raze','jett','omen','brimstone','iso','yoru']),
  // https://www.vlr.gg/player/42513/dingwei/?timespan=all — Sova/Fade/Breach, secondary smokes.
  42513:make('魏定伟','中国台湾','Initiator',[70,78,76,84,76],['sova','fade','breach','viper','skye','omen']),
};

export function cn2027Profile(id:number):Profile|undefined {
  const supplemental=supplements[id];
  if(supplemental) return supplemental;
  const classicId=classic[id];
  if(!classicId) return;
  const p=CONTRACTED_PLAYERS_2026.find(p=>p.id===classicId);
  if(!p) throw new Error('Missing verified classic profile '+classicId);
  const {name,nationality,role,aim,gameSense,clutch,utility,composure,rating,agentPool,traits,marketValue}=p;
  return {name,nationality,role,aim,gameSense,clutch,utility,composure,rating,agentPool:[...agentPool],traits:[...traits],marketValue,allowInferredTraits:false};
}
