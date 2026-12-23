/** 2027 preseason scenario. Keep the roster manifest outside the initial module graph. */
import type { Player, PlayerRole, Team } from '../../types';
import type { HistoricalEditionStatus } from './historicalSeasons';
import { CN_2027_ROSTER } from './cn2027Roster';
import { playerKey } from '../../utils/playerKey';
import { AGENT_CATALOG } from '../agentCatalog';
import { normalizeCountryRegion, playerResidency, withPlayerResidency, localSimulationNationality } from '../residency';
import { defaultHeadCoach, type HeadCoach } from '../../engine/HeadCoach';
import coachCatalog from '../vct-head-coaches.json';

export const SCENARIO_2027 = '2027-preseason-cups-v1';
const bare = (id: string) => id.replace(/^hist-\d+:/, '');
const teamId = (club: string) => 'hist-2027:' + club;
const playerId = (club: string, key: string) => teamId(club) + ':p:' + key;
const roles: PlayerRole[] = ['Duelist','Initiator','Controller','Sentinel','Flex'];
// New profiles are explicitly modeled preseason estimates until real season statistics exist.
const projections: Record<number, [PlayerRole, number]> = {
  17770:['Flex',80],46532:['Duelist',78],22291:['Duelist',79],64849:['Sentinel',77],34181:['Sentinel',78],
  39060:['Initiator',76],47101:['Controller',77],58958:['Flex',76],56305:['Duelist',77],7107:['Sentinel',80],
  8240:['Duelist',78],14440:['Flex',77],42513:['Initiator',76],
};

function modeled(club: string, key: string, handle: string, nationality: string, role: PlayerRole, rating: number): Player {
  const agentPool = AGENT_CATALOG.filter(a => role === 'Flex' ? a.role === 'Initiator' || a.role === 'Controller' : a.role === role).slice(0, 3).map(a => a.id);
  return withPlayerResidency({id:playerId(club,key), teamId:teamId(club), handle, name:handle,
    nationality, role, rating, aim:rating, gameSense:rating, clutch:rating, utility:rating, composure:rating,
    agentPool, traits:[], marketValue:rating*1800});
}

export function build2027Edition(prior: HistoricalEditionStatus, earlier: readonly HistoricalEditionStatus[]): HistoricalEditionStatus {
  const registry = new Map<string,Player>();
  for (const edition of [...earlier,prior]) for (const t of edition.playableTeams) for (const p of [...t.roster,...(t.reserves??[])]) registry.set(playerKey(p), p);
  const bases = new Map(prior.playableTeams.map(t => [bare(t.id),t]));
  const used = new Set<string>();
  const moved = (p:Player, club:string, nationality=p.nationality, handle=p.handle) => withPlayerResidency({
    ...p,id:playerId(club,playerKey(p)),teamId:teamId(club),handle,nationality:normalizeCountryRegion(nationality),
    agentPool:[...p.agentPool],traits:[...p.traits],
  });
  const coachProfiles = Object.entries(coachCatalog.profiles);
  const claimedCoaches = new Set(CN_2027_ROSTER.flatMap(c => c.coaches.map(([h]) => h.toLowerCase())));
  const cn = CN_2027_ROSTER.map((club,i): Team => {
    // New clubs inherit neutralized financial/map parameters, not the old club identity or roster.
    const base = bases.get(club.id) ?? bases.get('nova')!;
    const convert = (slot: typeof club.starters[number], index:number):Player => {
      const [handle,vlrId,country] = slot;
      const key = vlrId === null ? 'pending-2027-'+club.id : 'vlr-'+vlrId;
      if(used.has(key)) throw new Error('2027 duplicate player '+key);
      used.add(key);
      const existing=registry.get(key);
      if(existing) {
        const player=moved(existing,club.id,country??existing.nationality,handle);
        // Preserve the actual TS/Historical identity; XLG's 2027 signing is a transfer, not a generated prospect.
        if(vlrId===46135&&club.id==='xlg') return {...player,name:'Jhian Zeus Dela Vega',role:'Duelist',
          agentPool:[...new Set([...player.agentPool,'neon','jett','raze','yoru','waylay'])],
          development:{...player.development,birthYear:2008,potential:Math.max(player.rating,Math.min(96,player.development?.potential??96)),simulatedAge:false}};
        return player;
      }
      const [role,rating] = vlrId===null ? ['Sentinel',75] as const : projections[vlrId]??[roles[index%5]!,77];
      return modeled(club.id,key,handle,country??'CN',role,rating);
    };
    const roster=club.starters.map(convert);
    const reserves=(club.reserves??[]).map(convert);
    const [handle,country]=club.coaches[0]!;
    const profile=coachProfiles.find(([,p])=>p.name.toLowerCase()===handle.toLowerCase());
    const headCoach:HeadCoach={id:profile?'coach-vct:'+profile[0]:'coach-2027:'+club.id,name:handle,
      ...(country||profile?.[1].country?{nationality:normalizeCountryRegion(country??profile![1].country)}:{}),snapshotYear:2027,source:profile?'verified':'default',
      ...(profile?{profileId:Number(profile[0])}:{}),style:'体系',skills:{bp:72,timeout:72,training:72,locker:72},fee:profile?10000:0};
    return {...base,id:teamId(club.id),name:club.name,shortName:club.shortName,region:'CN',group:i<6?'Alpha':'Omega',
      ...(bases.has(club.id)?{}:{primaryColor:['#177bb0','#8c67d2','#d96938'][i%3]!,secondaryColor:'#f5f6fa'}),
      isPartner:club.qualification==='partner',registration2027:club.qualification,assistantCoaches2027:club.coaches.slice(1).map(([name,nationality])=>({name,nationality:normalizeCountryRegion(nationality??coachProfiles.find(([,p])=>p.name.toLowerCase()===name.toLowerCase())?.[1].country??'待核实')})),
      roster,reserves,headCoach,designatedIglId:undefined,mapAgentPresets:undefined,tacticScripts:undefined,
      transferNotes:'2027 赛前名单（玩家指定版本，评分为模拟估计；待官宣项保留合法临时席位）'};
  });
  // Reserve existing non-CN identities first, then fill the holes left by cross-region transfers.
  const others=prior.playableTeams.filter(t=>t.region!=='CN');
  const blocked=new Set([...used,...others.flatMap(t=>t.roster.map(playerKey))]);
  const nonCn=others.map((base):Team=>{
    const club=bare(base.id);
    const roster=base.roster.map((p,index)=>{
      const key=playerKey(p);
      if(!used.has(key)){
        used.add(key);
        return moved(p,club);
      }
      const replacement=[...registry.values()].filter(r=>!blocked.has(playerKey(r))&&playerResidency(r)===base.region)
        .sort((a,b)=>Number(b.role===p.role)-Number(a.role===p.role)||b.rating-a.rating||playerKey(a).localeCompare(playerKey(b)))[0];
      if(replacement){
        blocked.add(playerKey(replacement));used.add(playerKey(replacement));return moved(replacement,club);
      }
      const generated='projected-2027-'+club+'-'+index;
      used.add(generated);
      return modeled(club,generated,'临时补位-'+base.shortName+'-'+(index+1),localSimulationNationality[base.region],p.role,76);
    });
    const coach=base.headCoach??defaultHeadCoach(base,2026);
    return {...base,id:teamId(club),roster,reserves:undefined,headCoach:coach&&claimedCoaches.has(coach.name.toLowerCase())?undefined:coach,
      designatedIglId:undefined,mapAgentPresets:undefined,tacticScripts:undefined,
      transferNotes:'非 CN 赛区采用 2026 名单模拟投影，跨赛区转出选手由合法本地成员补位（非官方 2027 名单）'};
  });
  const teams=[...cn,...nonCn];
  return {year:2027,version:SCENARIO_2027,label:'2027 赛季：启点新纪元',regions:prior.regions.map(r=>{
    const regional=teams.filter(t=>t.region===r.region);
    const groups=Object.fromEntries(regional.map(t=>[t.id,t.group]));
    return {region:r.region,label:r.region==='CN'?'2027 指定赛前名单，含 1 月待官宣席位':'2026 基准模拟投影，待该赛区官宣',registration:'projected',reportedTeamCount:regional.length,
      expectedTeamCount:12,clubLabels:regional.map(t=>t.shortName),confirmedClubs:[],teams:regional,
      stage1:{fixtures:[],groups},stage2:{fixtures:[],groups}};
  }),playableTeams:teams};
}
