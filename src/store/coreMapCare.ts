import { practiceTactics } from './tacticalGrowth';
import { ALL_MAP_IDS, hasTacticalLayout } from '../data/maps';
import type { CoreMapCare, MapId } from '../types';
import { masteryAtRisk, recordMapUse, roundMastery } from './mapMasteryForm';
import { trainingGain, type ScrimPlan } from './scrims';
import type { CareerState } from './useCareerStore';

export const MAX_CORE_MAPS=6;
export function readCoreMapCare(raw?:CoreMapCare):CoreMapCare{
 const core=Array.isArray(raw?.core)?[...new Set(raw.core.filter(id=>ALL_MAP_IDS.includes(id)&&hasTacticalLayout(id)))].slice(0,MAX_CORE_MAPS):[];
 const x=raw?.last;
 const last=x&&ALL_MAP_IDS.includes(x.mapId)&&Number.isSafeInteger(x.year)&&Number.isSafeInteger(x.week)&&
   x.points===1&&Number.isFinite(x.gain)&&x.gain>0&&x.gain<=2?x:undefined;
 return {core,auto:raw?.auto===true,...(last?{last}:{})};
}

export function autoCorePractice(s:CareerState,plan:ScrimPlan|{reason:string}):Partial<CareerState>{
 if('reason' in plan || s.preparation || s.activeChallengersMatch || s.activeLiveMatch)return {};
 const quota=s.scrimQuota,care=readCoreMapCare(quota.coreCare);
 if(!care.auto || !Number.isInteger(quota.remainingThisWeek) || quota.remainingThisWeek<1 ||
   quota.remainingThisWeek>quota.maxPerWeek)return {};
 const home=plan.team;
 const choice=care.core.filter(id=>plan.maps.includes(id)&&trainingGain(home,id,s.careerDifficulty)>0)
  .sort((a,b)=>Number(masteryAtRisk(home,b,s.careerDifficulty))-Number(masteryAtRisk(home,a,s.careerDifficulty))||
    home.mapMastery[a]!-home.mapMastery[b]!||a.localeCompare(b))[0];
 if(!choice)return {};
 const gain=trainingGain(home,choice,s.careerDifficulty);
 const team=practiceTactics(recordMapUse(home,new Map([[choice,gain]]),false,s.careerDifficulty),s.seasonYear,1,'both');
 return {teams:{...s.teams,[home.id]:team},scrimQuota:{...quota,remainingThisWeek:quota.remainingThisWeek-1,
   coreCare:{...care,last:{mapId:choice,year:s.seasonYear,week:s.currentWeek,points:1,
     gain:roundMastery(team.mapMastery[choice]!-home.mapMastery[choice]!)}}}};
}

export function updateCoreMapCare(s:CareerState,change:{mapId:MapId}|{auto:boolean}){
 const care=readCoreMapCare(s.scrimQuota.coreCare);
 if(!s.userTeamId||!s.activeSlotId||s.phase==='LOBBY')return {ok:false as const,message:'请先进入生涯。'};
 if('auto' in change) return {ok:true as const,coreCare:{...care,auto:change.auto},message:change.auto?'已开启自动维持强图。':'已关闭自动维持强图。'};
 const id=change.mapId,home=s.teams[s.userTeamId];
 if(!home||!ALL_MAP_IDS.includes(id)||!hasTacticalLayout(id)||!Number.isFinite(home.mapMastery[id]))
   return {ok:false as const,message:'该地图没有可维护的熟练度。'};
 if(care.core.includes(id))return {ok:true as const,coreCare:{...care,core:care.core.filter(m=>m!==id)},message:'已移出核心图。'};
 if(care.core.length>=MAX_CORE_MAPS)return {ok:false as const,message:'最多设为 6 张核心图，请先取消一张。'};
 return {ok:true as const,coreCare:{...care,core:[...care.core,id]},message:'已设为核心图。'};
}
