import type { MastersTournamentState } from '../../types';
import { historicalChampionsRule, historicalMastersRule } from './historicalTournamentRules';

type MastersEvent = MastersTournamentState['id'];
type InternationalEvent = MastersEvent | 'CHAMPIONS_SHANGHAI';

// Calendar only. Tournament IDs, seeding, format and scoring do not depend on city.
const rotation = [
  ['东京','Tokyo'], ['首尔','Seoul'], ['曼谷','Bangkok'], ['圣保罗','São Paulo'],
  ['柏林','Berlin'], ['马德里','Madrid'], ['新加坡','Singapore'], ['多伦多','Toronto'],
  ['洛杉矶','Los Angeles'], ['巴黎','Paris'], ['成都','Chengdu'], ['哥本哈根','Copenhagen'],
] as const;
const offset = { MASTERS_SANTIAGO:0, MASTERS_LONDON:4, CHAMPIONS_SHANGHAI:8 };

export function internationalVenue(year: number, event: InternationalEvent, cups2027=false) {
  if(year===2027 && cups2027) {
    return ({MASTERS_SANTIAGO:{city:'首尔',name:'Seoul'},MASTERS_LONDON:{city:'瓦伦西亚',name:'Valencia'},CHAMPIONS_SHANGHAI:{city:'奥斯汀',name:'Austin'}})[event];
  }
  if (Number.isInteger(year) && year >= 2027) {
    const [city, name] = rotation[(((year - 2027) % rotation.length) * 5 + offset[event]) % rotation.length]!;
    return { city, name };
  }
  const known = year === 2024 || year === 2025 ? year : 2026;
  const { city, name } = (event === 'CHAMPIONS_SHANGHAI'
    ? historicalChampionsRule(known) : historicalMastersRule(known,event))!;
  return { city, name };
}

export function mastersEventName(year: number, event: MastersEvent, cups2027=false) {
  const { city, name } = internationalVenue(year,event,cups2027);
  return `${city}大师赛 Masters ${name}`;
}

// Display names of legacy simulated-season trophies; never rewrite awards or results.
export function internationalAwardLabel(year: number, label: string) {
  if (year < 2027) return label;
  const past = [
    ['MASTERS_SANTIAGO','圣地亚哥大师赛冠军','圣地亚哥大师赛 Masters Santiago'],
    ['MASTERS_LONDON','伦敦大师赛冠军','伦敦大师赛 Masters London'],
  ] as const;
  for (const [id, trophy, event] of past) {
    if (label === trophy) return internationalVenue(year,id).city + '大师赛冠军';
    if (label === event) return mastersEventName(year,id);
  }
  if (label === '上海全球冠军赛' || label === '上海全球冠军赛总冠军')
    return internationalVenue(year,'CHAMPIONS_SHANGHAI').city + label.slice('上海'.length);
  return label;
}
