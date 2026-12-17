import type { Player, RegionId } from '../types';
import baseAliases from './country-region-aliases.json';

// In-game residency follows the passport regions requested for this career,
// not the active competition, a surname, ancestry or the club's registration.
// Territory codes: https://unstats.un.org/unsd/methodology/m49/overview/
const countries: Record<RegionId, string> = {
  CN: 'CN HK MO TW',
  Pacific: 'AU BD BN BT CC CK CX FJ FM GU ID IN IO JP KH KI KP KR LA LK MH MM MN MP MV MY NC NF NP NR NU NZ PF PG PH PK PN PW SB SG TH TL TO TV VN VU WF WS',
  Americas: 'AG AI AR AW BB BL BM BO BQ BR BS BZ CA CL CO CR CU CW DM DO EC FK GD GF GL GP GT GY HN HT JM KN KY LC MF MQ MS MX NI PA PE PM PR PY SR SV SX TC TT US UY VC VE VG VI',
  EMEA: 'AD AE AF AL AM AO AT AX AZ BA BE BF BG BH BI BJ BW BY CD CF CG CH CI CM CV CY CZ DE DJ DK DZ EE EG EH ER ES ET FI FO FR GA GB GE GG GH GI GM GN GQ GR HR HU IL IM IQ IR IS IT JE JO KE KG KM KW KZ LB LI LR LS LT LU LV LY MA MC MD ME MG MK ML MR MT MU MW MZ NA NE NG NL NO OM PL PS PT QA RE RO RS RU RW SA SC SD SE SH SI SJ SK SL SM SN SO SS ST SY SZ TD TG TJ TM TN TR TZ UA UG UZ VA XK YE YT ZA ZM ZW',
};
const names = new Map<string, RegionId>();
// Fixed aliases preserve the existing EN/CN lookup even on Safari 14.0–14.4.
const displays:Record<string,string[]> = baseAliases;
export const COUNTRY_REGION_LABEL = '国家/地区';
const TERRITORIES = {
  HK: ['中国香港', '香港', '中國香港', '香港特别行政区', '香港特別行政區', '中国香港特别行政区', '中國香港特別行政區',
    'HK', 'HKG', 'Hong Kong', 'Hong Kong SAR', 'Hong Kong SAR China', 'Hong Kong SAR, China', 'Hong Kong, China', 'China (Hong Kong)', 'Hong Kong (China)'],
  MO: ['中国澳门', '澳门', '澳門', '中國澳門', '澳门特别行政区', '澳門特別行政區', '中国澳门特别行政区', '中國澳門特別行政區',
    'MO', 'MAC', 'Macau', 'Macao', 'Macao SAR', 'Macau SAR', 'Macao SAR China', 'Macau SAR China', 'Macao SAR, China', 'Macau SAR, China', 'Macau, China', 'Macao, China',
    'China (Macau)', 'China (Macao)', 'Macau (China)', 'Macao (China)'],
  TW: ['中国台湾', '台湾', '台灣', '臺灣', '中国台灣', '中國台灣', '中國臺灣', '中国台湾省', '台湾省', '臺灣省', '台湾地区', '台灣地區',
    'TW', 'TWN', 'Taiwan', 'Taiwan, China', 'Taiwan (China)', 'Taiwan, Province of China', 'China (Taiwan)', 'Chinese Taipei', '中华台北', '中華台北'],
} as const;
const normalize = (s: string) => s.normalize('NFKC').trim().toUpperCase().replace(/[.\s]/gu, '');
for (const [region, codes] of Object.entries(countries) as [RegionId, string][]) {
  for (const code of codes.split(' ')) {
    names.set(code, region);
    for (const display of displays[code] ?? []) names.set(normalize(display), region);
  }
}
for (const [region, aliases] of Object.entries({
  CN: ['中国', '中国大陆', '大陆', '中华人民共和国', 'CHN', 'PRC'],
  Pacific: ['韩国', '韩', 'KOR', 'Korea', 'Republic of Korea', 'JPN', 'PHL', 'SGP', 'IDN', 'MYS', 'THA', 'VNM', 'IND', 'AUS', 'NZL'],
  Americas: ['USA', 'CAN', 'BRA', 'CHL', 'ARG', 'COL', 'MEX', 'U.S.A.', '美国', '加拿大'],
  EMEA: ['UK', 'GBR', 'Russian Federation', 'RUS', 'TUR', 'Turkey', 'Türkiye', '俄罗斯', '土耳其', 'DEU', 'FRA', 'POL', 'CZE', 'KAZ', 'United Arab Emirates', 'Kosovo'],
}) as [RegionId, string[]][]) for (const name of aliases) names.set(normalize(name), region);

const territorialLabels = new Map<string,string>();
for (const values of Object.values(TERRITORIES)) {
  for (const alias of values) {
    territorialLabels.set(normalize(alias),values[0]);
    names.set(normalize(alias),'CN');
  }
}
const separator = /[/|、,;+＆&]/u;

/** Normalize country/region field values, never team names, venues or free text. */
export function normalizeCountryRegion(value:string):string {
  const exact = territorialLabels.get(normalize(value));
  if(exact) return exact;
  let changed=false;
  const parts=value.normalize('NFKC').split(/[/|、;+＆&]/u).flatMap(segment=>
    territorialLabels.has(normalize(segment))?[segment]:segment.split(',')).map(raw=>{
    const label=territorialLabels.get(normalize(raw));
    if(label) changed=true;
    return label??raw.trim();
  });
  return changed?parts.join(' / '):value;
}

export function countryRegionLabel(value?:string):string {
  if(!value?.trim())return '待核实';
  const label=normalizeCountryRegion(value);
  return /^[A-Z]{2}$/.test(label)?(displays[label]?.[1]??label):label;
}

export const localSimulationNationality = { CN: 'CN', Pacific: 'KR', Americas: 'BR', EMEA: 'FR' } as const;

export function nationalityResidency(nationality: unknown): RegionId | null {
  if (typeof nationality !== 'string') return null;
  const pieces = normalizeCountryRegion(nationality).normalize('NFKC').split(separator).map(s => names.get(normalize(s)));
  // Two public nationalities in one region are unambiguous. Cross-region
  // dual citizenship needs a documented binding, not the club of the day.
  const first = pieces[0];
  return first && pieces.every(v => v === first) ? first : null;
}

export function playerResidency(p: Player): RegionId | null {
  // The archive's UN marker means these two players competed without a flag,
  // not that every club can declare them domestic. Keep the display marker.
  // https://navi.gg/en/tournaments/vct-2024-emea-stage-2/match/s-1374 (Shao)
  // https://navi.gg/en/tournaments/vct-2026-emea-stage-1/match/s-2355 (SUYGETSU)
  if (!p.customProfile && p.nationality === 'UN' && /^hist-20\d{2}:.+:p:vlr-(384|2858)$/.test(p.id)) return 'EMEA';
  return nationalityResidency(p.nationality);
}

/** Re-derive on load so a stale sidecar can never waive the nationality test. */
export function withPlayerResidency<T extends Player>(p: T): T {
  const nationality = typeof p.nationality === 'string' ? normalizeCountryRegion(p.nationality) : p.nationality;
  const residencyRegion = playerResidency(p);
  return p.residencyRegion === residencyRegion && p.nationality === nationality ? p : { ...p, nationality, residencyRegion };
}
