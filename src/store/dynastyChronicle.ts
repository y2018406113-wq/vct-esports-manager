import type { CareerState } from './useCareerStore';
import type { Team } from '../types';
import { chronicleClub, sameClub } from './chronicleFacts';
import { chronicleMatches, type StoryMatch } from './rivalryIndex';

type Cup={year:number;event:string;level:'global'|'masters'|'regional';match?:StoryMatch};
export function dynastyDigest(s:Pick<CareerState,'matchReports'|'playerHonors'|'championshipHistory'|'seasonYear'>,team:Team) {
  const rows=chronicleMatches(s.matchReports,team.id,s.playerHonors),club=chronicleClub(team.id),cups:Cup[]=[];
  const distinct=new Set<string>();
  const append=(year:number,key:string,event:string,level:Cup['level'])=>{
    const k=year+':'+key;if(distinct.has(k))return;
    distinct.add(k); cups.push({year,event,level});
  };
  for(const record of s.championshipHistory){
    const y=record.seasonYear, mine=(id:string|null|undefined)=>!!id&&sameClub(id,club);
    if(mine(record.kickoffChampions?.[team.region]))append(y,'KICKOFF','赛区启点赛','regional');
    if(mine(record.mastersSantiagoChampionId))append(y,'MASTERS_SANTIAGO','首站大师赛','masters');
    if(mine(record.stage1Champions?.[team.region]))append(y,'STAGE_1_PLAYOFFS','第一赛段季后赛','regional');
    if(mine(record.mastersLondonChampionId))append(y,'MASTERS_LONDON','第二站大师赛','masters');
    if(mine(record.stage2Champions?.[team.region]))append(y,'STAGE_2_PLAYOFFS','第二赛段季后赛','regional');
    if(mine(record.championTeamId)&&!record.invitationReplay)append(y,'CHAMPIONS_SHANGHAI','全球冠军赛','global');
  }
  const cupLinks=new Map<string,StoryMatch>();
  for(const m of rows){
    const {report:r}=m, event=r.story?.event;
    if(m.won&&m.final&&event){
      // Do not count a generic bracket final as a tier-one trophy.
      if(event==='MASTERS_SANTIAGO'||event==='MASTERS_LONDON'||event==='CHAMPIONS_SHANGHAI'||
        event==='KICKOFF'||event==='STAGE_1_PLAYOFFS'||event==='STAGE_2_PLAYOFFS'){
        const level=event==='CHAMPIONS_SHANGHAI'?'global':event.startsWith('MASTERS_')?'masters':'regional';
        append(r.year,event,event==='MASTERS_SANTIAGO'?'首站大师赛':event==='MASTERS_LONDON'?'第二站大师赛':
          event==='CHAMPIONS_SHANGHAI'?'全球冠军赛':event==='KICKOFF'?'赛区启点赛':event==='STAGE_1_PLAYOFFS'?'第一赛段季后赛':'第二赛段季后赛',level);
        // Link by the same event only; the report's index is not chronological within a year by trophy order.
        cupLinks.set(r.year+':'+event,m);
      }
    }
  }
  const slots=['KICKOFF','MASTERS_SANTIAGO','STAGE_1_PLAYOFFS','MASTERS_LONDON','STAGE_2_PLAYOFFS','CHAMPIONS_SHANGHAI'];
  const labels=['赛区启点赛','首站大师赛','第一赛段季后赛','第二站大师赛','第二赛段季后赛','全球冠军赛'];
  for(const c of cups)c.match=cupLinks.get(c.year+':'+slots[labels.indexOf(c.event)]);
  cups.sort((a,b)=>a.year-b.year||labels.indexOf(a.event)-labels.indexOf(b.event));
  const seasons=new Map<number,{year:number;wins:number;matches:number;cups:Cup[];loss?:StoryMatch}>();
  const node=(year:number)=>{
    let s=seasons.get(year);if(!s)seasons.set(year,s={year,wins:0,matches:0,cups:[]});return s;
  };
  let record=0,end=0,streak=0,pain:StoryMatch|undefined;
  const painRank=(m?:StoryMatch)=>m?(m.report.competition==='champions'?33:m.report.competition==='masters'?21:m.report.competition==='playoffs'?12:0)+
    Number(m.final)*26+Number(m.elim)*9+(m.score[1]-m.score[0])+(m.score[0]+m.score[1]>=5?3:0):-1;
  for(const [i,r] of rows.entries()){
    const y=node(r.report.year);y.matches++;
    if(r.won){y.wins++;streak++;if(streak>record){record=streak;end=i+1;}}
    else{if(painRank(r)>=painRank(pain))pain=r;if(painRank(r)>=painRank(y.loss))y.loss=r;streak=0;}
  }
  const best=rows.slice(end-record,end);
  for(const c of cups)node(c.year).cups.push(c);
  const eras=[...seasons.values()].sort((a,b)=>b.year-a.year);
  const weight=(y:(typeof eras)[number])=>y.cups.reduce((a,c)=>a+(c.level==='global'?15:c.level==='masters'?8:4),0);
  const golden=eras.slice().sort((a,b)=>weight(b)-weight(a)||b.wins-a.wins||b.year-a.year)[0];
  const core=new Map<string,{handle:string;awards:number;year:number}>();
  const youth:Array<{handle:string;year:number;match:StoryMatch}>=[];
  for(const p of Object.values(s.playerHonors?.players??{}))for(const a of p.awards){
    if(!sameClub(a.club.id,club)||!['fmvp','eventMvp','champions','masters','regional','regionMvp','firstTeam'].includes(a.kind))continue;
    let model=core.get(p.id);if(!model)core.set(p.id,model={handle:a.handle,year:a.year,awards:0});
    model.awards+=a.year===golden?.year?3:1;
    if(a.year>model.year){model.year=a.year;model.handle=a.handle;}
  }
  for(const c of cups)if(c.level==='global'&&c.match)for(const [,handle] of c.match.report.story?.academy??[])
    youth.push({handle,year:c.year,match:c.match});
  const firmGold=golden?.cups.length?golden:undefined;
  return {rows,cups,eras,golden:firmGold,firstInternational:cups.find(c=>c.level!=='regional'),
    wins:rows.filter(r=>r.won).length,best,pain,
    core:[...core.values()].sort((a,b)=>b.awards-a.awards||b.year-a.year).slice(0,8),youth:youth.slice(-8).reverse()};
}

