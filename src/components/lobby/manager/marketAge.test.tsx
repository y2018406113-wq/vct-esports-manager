import { describe, expect, it, vi, afterEach } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { historicalEdition, load2027Edition } from '../../../data/eras/historicalSeasons';
import { publishedBirth } from '../../../data/playerBiographies';
import { useCareerStore } from '../../../store';
import { playerKey } from '../../../utils/playerKey';
import { profile, rookie, settleDevelopment } from '../../../store/playerDevelopment';
import { marketAge, marketAgeLabel, filterMarketAge } from './marketAge';
import { MarketAgeBadge } from './MarketAgeBadge';
import TransferHub from './TransferHub';
import { listPlayers } from './market';

const get = useCareerStore.getState;
afterEach(()=>get().resetStore());

describe('market age uses the same season-year profile as growth and roster details',()=>{
  it('uses actual birth-year evidence, custom/academy dates, and labelled deterministic fallback',async()=>{
    const old = historicalEdition(2024).playableTeams;
    const next = (await load2027Edition()).playableTeams;
    const all = (teams:typeof next)=>teams.flatMap(t=>[...t.roster,...(t.reserves??[])]);
    const p = all(old).find(p=>p.handle==='ZmjjKK')!;
    const later = all(next).find(q=>playerKey(q)===playerKey(p))!;
    expect(marketAge(p,2024).age).toBe(20);
    expect(marketAge(later,2027).age).toBe(23);
    for(const oldPlayer of all(old)){
      const newer=all(next).find(q=>playerKey(q)===playerKey(oldPlayer));
      if(newer&&publishedBirth(newer)&&publishedBirth(oldPlayer))
        expect(marketAge(newer,2027).age).toBe(marketAge(oldPlayer,2024).age+3);
    }
    const cm=all(next).find(p=>p.handle==='5CM')!;
    expect(marketAge(cm,2027)).toMatchObject({age:21,simulatedAge:false});
    const missing={...p,id:'vlr-999999999',development:undefined};
    expect(marketAgeLabel(missing,2024)).toMatch(/^模拟 \d+岁$/);
    expect(marketAge(missing,2024)).toEqual(marketAge(missing,2024));
    expect(marketAge({...p,customProfile:{birthYear:2009}},2027).age).toBe(18);
    for(const [year,teams] of [[2024,old],[2027,next]] as const){
      const players=all(teams);
      const known=players.filter(p=>!!publishedBirth(p));
      const inferred=players.filter(p=>marketAge(p,year).simulatedAge);
      expect(players.every(p=>Number.isInteger(marketAge(p,year).age)&&marketAge(p,year).age>=15)).toBe(true);
      console.log('age audit',year,{registrations:players.length,publicBirth:known.length,simulated:inferred.length,unknown:inferred.map(p=>p.handle)});
    }
  });

  it('partitions ages at 20/21 and 24/25, supports both directions and preserves equal-age order',()=>{
    const p=historicalEdition(2024).playableTeams[0]!.roster[0]!;
    const rows=[25,21,20,24,18,30,21].map((age,i)=>({i,player:{...p,customProfile:{birthYear:2027-age}}}));
    const original=JSON.stringify(rows);
    const ages=(r:typeof rows)=>r.map(x=>marketAge(x.player,2027).age);
    expect(ages(filterMarketAge(rows,2027,'u20','age'))).toEqual([18,20]);
    expect(ages(filterMarketAge(rows,2027,'21-24','age-desc'))).toEqual([24,21,21]);
    expect(ages(filterMarketAge(rows,2027,'25+','age-desc'))).toEqual([30,25]);
    expect(ages(filterMarketAge(rows,2027,'all','age'))).toEqual([18,20,21,21,24,25,30]);
    expect(filterMarketAge(rows,2027,'all','age-desc').filter(r=>marketAge(r.player,2027).age===21).map(r=>r.i)).toEqual([1,6]);
    expect(JSON.stringify(rows)).toBe(original);
  });

  it('covers youth and yearly rollover without mutating the active save merely by reading ages',()=>{
    get().startNewCareer('hist-2024:edg','hist-2024:edg:career:age-market');
    expect(get().academyAction({kind:'scout',region:'CN'}).ok).toBe(true);
    const state=get();
    const youth=state.youthAcademy.players[0]!;
    expect(marketAge(youth,2024).age).toBeGreaterThanOrEqual(16);
    expect(marketAge(youth,2024).age).toBeLessThanOrEqual(18);
    const r=rookie(state.teams[state.userTeamId!]!,'Duelist',2024,90);
    expect(marketAge(r,2024).age).toBeGreaterThanOrEqual(16);
    expect(marketAge(r,2024).age).toBeLessThanOrEqual(19);
    const listed=listPlayers(state,'ALL','ALL','');
    const before=JSON.stringify(state);
    filterMarketAge(listed,2024,'all','age-desc');
    renderToStaticMarkup(<TransferHub onExit={vi.fn()}/>);
    expect(JSON.stringify(get())).toEqual(before);
    const next=settleDevelopment(state);
    for(const p of Object.values(next.teams).flatMap(t=>t.roster).concat(next.freeAgents)){
      const previous=listed.find(r=>playerKey(r.player)===playerKey(p))?.player;
      if(previous) expect(marketAge(p,2025).age).toBe(marketAge(previous,2024).age+1);
    }
  });

  it('renders distinct badges and controls for free agents/other clubs and profile',()=>{
    get().startNewCareer('xlg','market-age-ui');
    const s=get(),p=s.teams.edg!.roster[0]!;
    const mark=renderToStaticMarkup(<MarketAgeBadge player={p} year={s.seasonYear} detailed/>);
    expect(mark).toContain(profile(p,s.seasonYear).age+'岁');
    expect(mark).toContain('data-testid="market-player-age"');
    expect(listPlayers(s,'ALL','ALL','','FREE').every(r=>r.seller===null)).toBe(true);
    expect(listPlayers(s,'ALL','ALL','').some(r=>r.seller!==null)).toBe(true);
    for(const focus of [undefined,'free'] as const){
      const html=renderToStaticMarkup(<TransferHub onExit={vi.fn()} focus={focus}/>);
      expect(html).toContain('aria-label="年龄段"');
      expect(html).toContain('年龄降序');
    }
  });
});
