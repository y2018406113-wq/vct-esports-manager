import type { CareerState } from './useCareerStore';
import type { MatchReport, HonorPerson, PlayerHonorBook, ScheduleMatch, Team } from '../types';
import { playerKey } from '../utils/playerKey';

export const chronicleClub=(id:string)=>id.replace(/^hist-\d+:/,'');
export const sameClub=(id:string,other:string)=>chronicleClub(id)===chronicleClub(other);
export const TRIBUTE_LIMIT=12;
export const HIGHLIGHT_LIMIT=16;
export interface ChronicleMarks {
  tributes:Array<[club:string,player:string,shirt:number,year:number]>;
  highlights:Array<[club:string,reportKey:string]>;
}
type Youth={homegrownClub?:string};
export type MatchStory={event?:string;final?:true;elimination?:true;coach?:[id:string,name:string];academy?:[id:string,handle:string][];alumni?:string[]};
export const isPlayoff=(m:ScheduleMatch)=>m.stage==='MASTERS_PLAYOFFS'||m.stage==='CHAMPIONS_PLAYOFFS'||
  m.stage==='PLAYOFFS'||m.stage==='STAGE_PLAYOFFS'||m.stage==='KICKOFF';
export function matchStory(m:ScheduleMatch, winner:Team|undefined):MatchStory|undefined {
  if(!isPlayoff(m))return;
  const final=m.bracketSlot==='GF';
  const elimination=final||m.bracketSide==='LOWER';
  if(!elimination)return;
  // Only a declared final is evidence for a title, coach or title-winning academy player.
  const academy=final?winner?.roster.filter(p=>{
    const y=(p as typeof p & {youth?:Youth}).youth;
    return y?.homegrownClub&&sameClub(y.homegrownClub,winner.id);
  }).map((p):[string,string]=>[playerKey(p),p.handle]):undefined;
  const coach=final&&winner?.headCoach;
  return {...(m.tournamentId?{event:m.tournamentId}:{}),
    ...(final?{final:true}:{}),elimination:true,
    ...(coach?{coach:[coach.id,coach.name]}:{}),...(academy?.length?{academy}:{})};
}

const cleanText=(v:unknown,max=500):v is string=>typeof v==='string'&&v.length>0&&v.length<=max;
const own=(v:unknown): v is ChronicleMarks=>!!v&&typeof v==='object'&&!Array.isArray(v);
export function validChronicleStory(value:unknown):value is MatchStory {
  if(!value||typeof value!=='object'||Array.isArray(value))return false;
  const v=value as MatchStory;
  return (v.event===undefined||cleanText(v.event,100))&&(v.final===undefined||v.final===true)&&
    (v.elimination===undefined||v.elimination===true)&&
    (v.coach===undefined||(Array.isArray(v.coach)&&v.coach.length===2&&v.coach.every(x=>cleanText(x,160))))&&
    (v.alumni===undefined||(Array.isArray(v.alumni)&&v.alumni.length<=5&&v.alumni.every(x=>cleanText(x,160))))&&
    (v.academy===undefined||(Array.isArray(v.academy)&&v.academy.length<=5&&v.academy.every(x=>Array.isArray(x)&&x.length===2&&x.every(y=>cleanText(y,160)))));
}
export function readChronicleMarks(value:unknown):ChronicleMarks|undefined {
  if(!own(value))return;
  const tributes:ChronicleMarks['tributes']=[],highlights:ChronicleMarks['highlights']=[];
  for(const x of Array.isArray(value.tributes)?value.tributes.slice(0,TRIBUTE_LIMIT):[]){
    if(Array.isArray(x)&&x.length===4&&cleanText(x[0])&&cleanText(x[1])&&Number.isInteger(x[2])&&x[2]>=0&&x[2]<=99&&
       Number.isInteger(x[3])&&x[3]>=2024&&x[3]<=9999&&!tributes.some(y=>y[0]===x[0]&&(y[1]===x[1]||y[2]===x[2])))tributes.push(x);
  }
  for(const x of Array.isArray(value.highlights)?value.highlights.slice(0,HIGHLIGHT_LIMIT):[]){
    if(Array.isArray(x)&&x.length===2&&cleanText(x[0])&&cleanText(x[1])&&!highlights.some(y=>y[0]===x[0]&&y[1]===x[1]))highlights.push(x);
  }
  return tributes.length||highlights.length?{tributes,highlights}:undefined;
}

export function significantAlumni(players:readonly {id:string;handle:string}[],club:string,year:number,book:PlayerHonorBook|undefined){
  return players.filter(p=>book?.players[playerKey(p)]?.awards.some(a=>a.year<=year&&sameClub(a.club.id,club)&&
    (a.kind==='champions'||a.kind==='masters'||a.kind==='fmvp'||a.kind==='regionMvp'))).map(p=>p.handle).slice(0,5);
}
export function chronicleHonoree(p:HonorPerson|undefined,club:string){
  return !!p?.retirement&&(sameClub(p.retirement.club.id,club)||p.awards.some(a=>sameClub(a.club.id,club)));
}
export function managedReport(r:MatchReport,club:string){
  return r&&r.teamA&&r.teamB&&(sameClub(r.teamA.id,club)||sameClub(r.teamB.id,club));
}

export type ChronicleAction={kind:'honor';person:string;shirt:number|null}|{kind:'highlight';key:string};
export function updateChronicleMarks(state:CareerState,action:ChronicleAction):
 {ok:true;marks:ChronicleMarks|undefined}|{ok:false;message:string} {
  if(!state.userTeamId||!state.activeSlotId)return {ok:false,message:'请先读取俱乐部生涯。'};
  const club=chronicleClub(state.userTeamId);
  const marks=readChronicleMarks(state.chronicleMarks)??{tributes:[],highlights:[]};
  if(action.kind==='honor'){
    if(!chronicleHonoree(state.playerHonors?.players[action.person],club))return {ok:false,message:'只有有本队履历的退役选手可纪念。'};
    const remaining=marks.tributes.filter(r=>r[0]!==club||r[1]!==action.person);
    if(action.shirt!==null){
      if(!Number.isInteger(action.shirt)||action.shirt<0||action.shirt>99||remaining.some(x=>x[0]===club&&x[2]===action.shirt))
        return {ok:false,message:'号码须为 00–99，且不可与本队现有纪念号重复。'};
      if(remaining.length>=TRIBUTE_LIMIT)return {ok:false,message:'纪念席已满（12 位），请先撤下一席。'};
      remaining.push([club,action.person,action.shirt,state.seasonYear]);
    }
    marks.tributes=remaining;
  }else{
    const r=state.matchReports[action.key];
    if(!r||!managedReport(r,club))return {ok:false,message:'该战报没有本队的可核实记录。'};
    const before=marks.highlights.length;
    marks.highlights=marks.highlights.filter(x=>x[0]!==club||x[1]!==action.key);
    if(marks.highlights.length===before){
      if(before>=HIGHLIGHT_LIMIT)return {ok:false,message:'高光收藏已满（16 场），请先移除一场。'};
      marks.highlights.push([club,action.key]);
    }
  }
  return {ok:true,marks:readChronicleMarks(marks)};
}
