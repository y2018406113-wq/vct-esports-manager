import { afterEach, describe, expect, it } from 'vitest';
import { internationalAwardLabel, internationalVenue, mastersEventName } from './internationalVenues';
import { useCareerStore } from '../../store';
import { matchCompetition } from '../../store/playerHonors';

const slots = ['MASTERS_SANTIAGO','MASTERS_LONDON','CHAMPIONS_SHANGHAI'] as const;
const get = useCareerStore.getState;
afterEach(() => get().resetStore());

describe('international venue calendar', () => {
  it.each([
    [2024,['马德里','上海','首尔']],
    [2025,['曼谷','多伦多','巴黎']],
    [2026,['圣地亚哥','伦敦','上海']],
  ] as const)('keeps official hosts for %i',(year,cities)=>{
    expect(slots.map(id=>internationalVenue(year,id).city)).toEqual(cities);
  });
  it('rotates three distinct cities per year, spanning 12 cities without RNG or event renaming', () => {
    const annual = Array.from({length:12},(_,i)=>slots.map(id=>internationalVenue(2027+i,id).city));
    expect(new Set(annual.map(cities=>cities.join(' / '))).size).toBe(12);
    expect(new Set(annual.flat()).size).toBe(12);
    annual.forEach(cities=>expect(new Set(cities).size).toBe(3));
    expect(slots.map(id=>internationalVenue(2039,id).city)).toEqual(annual[0]);
    expect(mastersEventName(2027,'MASTERS_SANTIAGO')).toBe('东京大师赛 Masters Tokyo');
    expect(internationalAwardLabel(2024,'上海大师赛冠军')).toBe('上海大师赛冠军');
    expect(internationalAwardLabel(2027,'上海全球冠军赛总冠军')).toBe('洛杉矶全球冠军赛总冠军');
  });
  it('produces rotated event names for Honors without changing competition IDs', () => {
    get().startNewCareer('edg','v320-masters');
    get().startNextSeason();
    expect(get().seasonYear).toBe(2027);
    const state = get();
    const final = {...state.kickoffBrackets!.CN[0]!,tournamentId:'CHAMPIONS_SHANGHAI' as const,stage:'CHAMPIONS_PLAYOFFS' as const};
    const event = matchCompetition({...state,championsShanghai:{qualifiers:[],gslGroups:{A:[],B:[],C:[],D:[]},
      gslMatches:[],playoffMatches:[final],championTeamId:null}},final);
    expect(event).toMatchObject({key:'worlds',name:'洛杉矶全球冠军赛',matches:[final]});
  });
});
