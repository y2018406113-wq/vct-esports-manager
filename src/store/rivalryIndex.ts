import type { CareerState } from './useCareerStore';
import type { MatchReport, PlayerHonorBook } from '../types';
import { chronicleClub, sameClub } from './chronicleFacts';

export const STAGE_LABEL={league:'常规赛',playoffs:'赛区季后赛',masters:'大师赛',champions:'全球冠军赛'} as const;
const major=(r:MatchReport)=>r.competition==='champions'||r.competition==='masters';
const seriesValid=(r:MatchReport)=>r?.teamA&&r?.teamB&&Array.isArray(r.score)&&r.score.length===2&&
  r.score.every(n=>Number.isInteger(n)&&n>=0&&n<=5)&&r.score[0]!==r.score[1];

export type StoryMatch={key:string;report:MatchReport;foe:string;foeName:string;won:boolean;score:[number,number];final:boolean;elim:boolean};
export type Rival={id:string; name:string; wins:number; losses:number; heat:number; title:string;
  internationalFinals:number; exchanges:number; moments:StoryMatch[]; recent:StoryMatch[]; eliminations:number; years:number};

const memo=new WeakMap<CareerState['matchReports'],Map<string,{book:PlayerHonorBook|undefined;rows:StoryMatch[]}>>();
export function chronicleMatches(archive:CareerState['matchReports'],team:string,book:PlayerHonorBook|undefined) {
  const club=chronicleClub(team);
  let byClub=memo.get(archive);
  if(!byClub)memo.set(archive,byClub=new Map());
  const hit=byClub.get(club);
  if(hit?.book===book&&hit)return hit.rows;
  const knownFinals=new Set<string>();
  for(const p of Object.values(book?.players??{}))for(const a of p.awards)
    if(a.kind==='fmvp'&&a.matchId)knownFinals.add(a.year+':'+a.matchId);
  const out:StoryMatch[]=[];
  for(const [k,r] of Object.entries(archive)){
    if(!seriesValid(r))continue;
    const a=sameClub(r.teamA.id,club), b=sameClub(r.teamB.id,club);
    if(a===b)continue;
    const foe=a?r.teamB:r.teamA, score:[number,number]=a?[r.score[0],r.score[1]]:[r.score[1],r.score[0]];
    const final=r.story?.final===true||knownFinals.has(r.year+':'+r.id);
    out.push({key:k,report:r,foe:chronicleClub(foe.id),foeName:foe.shortName,score,won:score[0]>score[1],
      final,elim:final||r.story?.elimination===true});
  }
  out.sort((a,b)=>a.report.year-b.report.year);
  byClub.set(club,{book,rows:out});
  return out;
}

export function rivalryRecord(id:string,rows:StoryMatch[],now:number):Rival {
  const wins=rows.filter(r=>r.won).length, losses=rows.length-wins;
  const finals=rows.filter(r=>major(r.report)&&r.final).length;
  const elim=rows.filter(r=>r.elim);
  let exchanges=0;
  for(let i=1;i<elim.length;i++)if(elim[i]!.won!==elim[i-1]!.won)exchanges++;
  const years=new Set(rows.map(r=>r.report.year)).size;
  const current=rows.filter(r=>r.report.year>=now-3);
  const currentElim=current.filter(r=>r.elim).length;
  const recentAlumni=current.filter(r=>r.report.story?.alumni?.length).length;
  const regional=rows.filter(r=>r.final&&r.report.competition==='playoffs').length;
  const heat=Math.min(100,Math.min(18,rows.length*2)+Math.min(14,years*2)+Math.min(15,current.length*3)+
    Math.min(20,finals*9)+Math.min(10,regional*4)+Math.min(9,currentElim*3)+Math.min(8,exchanges*3)+
    Math.min(6,recentAlumni*3)+(wins>0&&losses>0?7:0));
  const moments=rows.filter(r=>r.final||r.elim||r.report.story?.alumni?.length).slice().reverse().slice(0,9);
  return {id,name:rows[rows.length-1]?.foeName??id,wins,losses,heat,
    title:heat>=67?'传奇宿敌':heat>=42?'赛场宿敌':rows.length>=3?'老对手':'交锋记录',
    internationalFinals:finals,exchanges,moments,recent:rows.slice(-5).reverse(),eliminations:elim.length,years};
}

export function rivalries(s:Pick<CareerState,'matchReports'|'playerHonors'|'seasonYear'>,club:string) {
  const map=new Map<string,StoryMatch[]>();
  for(const row of chronicleMatches(s.matchReports,club,s.playerHonors)){
    const set=map.get(row.foe);
    if(set)set.push(row);else map.set(row.foe,[row]);
  }
  return [...map].map(([id,rows])=>rivalryRecord(id,rows,s.seasonYear))
    .sort((a,b)=>b.heat-a.heat||b.wins+b.losses-a.wins-a.losses||a.name.localeCompare(b.name));
}

export function storyMatchLabel(m:StoryMatch) {
  return [m.report.year,m.report.story?.event==='CHALLENGERS'?'挑战者联赛':m.report.competition?STAGE_LABEL[m.report.competition]:'赛事未注明',
    m.final?'决赛':m.elim?'淘汰战':'',m.report.story?.alumni?.length?'旧将重逢':''].filter(Boolean).join(' · ');
}
