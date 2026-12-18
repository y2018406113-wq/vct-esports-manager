import { MAPS_BY_ID } from '../data/maps';
import { coachFor } from '../engine/HeadCoach';
import { getTeamIglStats } from '../engine/IglModifiers';
import { coachMapLineup, draftMapLineup, exactVctLineup } from '../engine/BPEngine';
import { resolveMapTeam } from '../engine/MapLineups';
import { vctComposition } from '../data/vctMapMeta';
import type { MapId, Player, PlayerRole, ScheduleMatch, Team, TeamTacticCommand } from '../types';
import type { SigningSeat } from '../types/transfer';
import { DEFAULT_ANNUAL_UPKEEP, vctPayroll } from './clubFinance';
import { rivalries } from './rivalryIndex';
import { sameClub } from './chronicleFacts';
import { labIntel } from './scrimLab';
import { readCoreMapCare } from './coreMapCare';
import { academyRenewalPlayer, contractYearsLeft, renewalQuote, renewalRoster } from './contractRenewal';
import { clubKey } from './dynasty';
import { metric, newestReport, sameTeamInReport } from './matchReports';
import { profile } from './playerDevelopment';
import { isImport } from './playerRegions';
import { clubPlayers, contractOf, scoutSigning, registrationSummary } from './transferEngine';
import { transferWindow } from './transferWindow';
import { getActiveStageMatches, type CareerState } from './useCareerStore';
import { nextChallengersFixture } from './challengers';

export const questions = [
  ['market','我现在最该买谁？'], ['match','下场怎么打赢对面？'], ['squad','我这队最大短板是什么？'],
  ['review','为什么最近老输？'], ['finance','预算怎么管才不破产？'], ['help','新手下一步该干嘛？'],
] as const;
type Question = typeof questions[number][0];
export type AdvisorTopic = Question|'contracts'|'academy'|'coach';
export type AdvisorTarget = 'contracts'|'lineup'|'market'|'finance'|'sponsor'|'coach'|'academy'|'match'|'review';
export type Signing = NonNullable<ReturnType<typeof scoutSigning>>;
export type AdvisorAdvice = { title:string; detail:string; facts?:string[]; action?:{target:AdvisorTarget; label:string}; signings?:Array<Signing & {reason:string;potential:number}> };
const roles:Record<PlayerRole,string>={Controller:'控场',Initiator:'先锋',Sentinel:'哨位',Duelist:'决斗',Flex:'自由人'};
export const advisorRole=(role:PlayerRole)=>roles[role];
export const credits=(n:number)=>n.toLocaleString('zh-CN');
const avg=(players:readonly Player[], f:(player:Player)=>number)=>players.length ? Math.round(players.reduce((n,p)=>n+f(p),0)/players.length*10)/10 : 0;
const own=(s:CareerState)=>s.userTeamId ? s.teams[s.userTeamId] : undefined;

export function advisorTopic(text:string):AdvisorTopic|undefined {
  if(/为什么.*输|连败|老输|复盘|战报|赛后/.test(text))return 'review';
  if(/续约|合同|到期|年薪/.test(text))return 'contracts';
  if(/青训|二队|培养/.test(text))return 'academy';
  if(/教练|委派|托管/.test(text))return 'coach';
  if(/买谁|引援|转会|签谁|外援|球探|补强|买人/.test(text))return 'market';
  if(/预算|财政|破产|赞助|钱包|资金/.test(text))return 'finance';
  if(/下场|下一场|战术|对手|打法|选图|阵容体系|bp/i.test(text))return 'match';
  if(/短板|缺烟|指挥|凝聚|磨合|战力/.test(text))return 'squad';
  if(/新手|下一步|怎么开始|先做/.test(text))return 'help';
}

export function squadRead(team:Team) {
  const {roster}=team, leader=getTeamIglStats(team);
  const igl=Math.round((leader.reading+leader.calling)/2);
  return {igl, leader:leader.iglPlayer?.handle, cohesion:team.lineupCohesion??100,
    missing:(['Controller','Initiator','Sentinel','Duelist'] as const).filter(r=>!roster.some(p=>p.role===r)),
    five:[avg(roster,p=>p.aim),avg(roster,p=>p.gameSense),avg(roster,p=>p.clutch),avg(roster,p=>p.utility),avg(roster,p=>p.composure)]};
}

export function advisorSignings(s:CareerState) {
  const home=own(s);
  if(!home)return [];
  const read=squadRead(home), registered=registrationSummary(s,home);
  const weakness=[...home.roster].sort((a,b)=>a.rating-b.rating)[0];
  const viable:(Signing & { merit:number; reason:string; potential:number })[]=[];
  for(const [seller,players] of [[null,s.freeAgents] as const,
      ...Object.values(s.teams).filter(t=>t.id!==home.id).map(t=>[t,clubPlayers(t)] as const)]) {
    for(const player of players){
      if(player.emergencyCallUp || (registered.imports>=2 && isImport(player,home)))continue;
      // Only recommend an actual improvement or a legal way to fill a vacant starter slot.
      const newIgl=Math.round(((player.iglReading??0)+(player.iglCalling??0))/2);
      const roleNeed=read.missing.some(r=>r===player.role), callingNeed=read.igl<72 && newIgl>=Math.max(74,read.igl+8);
      const same=home.roster.filter(p=>p.role===player.role).sort((a,b)=>a.rating-b.rating)[0];
      if(home.roster.length===5&&!roleNeed&&!callingNeed&&player.rating<=((same??weakness)?.rating??0))continue;
      const surplus=home.roster.filter(p=>home.roster.filter(x=>x.role===p.role).length>1).sort((a,b)=>a.rating-b.rating)[0];
      const replace=roleNeed?(surplus??weakness):(same??surplus??weakness);
      const seat:SigningSeat=home.roster.length<5?'vacancy':replace?{starterId:replace.id}:'bench';
      const quote=scoutSigning(s,player,seller,seat);
      if(!quote)continue;
      const reason=home.roster.length<5?'先补足开赛所需的首发人数':
        roleNeed?'补上首发缺少的'+roles[player.role]:callingNeed?'可考虑在阵容页指定为指挥，补读图和临场调度':'可提升'+roles[player.role]+'位战力';
      const potential=profile(player,s.seasonYear).potential;
      const seatLabel=seat==='vacancy'?'补入空缺首发':seat==='bench'?'签至替补席':
        '签入首发 · '+replace!.handle+' 转替补';
      viable.push({...quote,potential,merit:Number(roleNeed)*17+Number(callingNeed)*14+player.rating+
        (potential-player.rating)*.35-quote.initial/18000,reason:seatLabel+(quote.interest===undefined?'':' · 该定位预估加盟意愿 '+quote.interest+'/100')+'。'+reason});
    }
  }
  return viable.sort((a,b)=>b.merit-a.merit || a.initial-b.initial || a.player.id.localeCompare(b.player.id)).slice(0,3);
}

export function nextAdvisorMatch(s:CareerState) {
  const team=own(s);
  if(!team)return;
  if(s.grassroots?.tier==='challengers'&&s.challengers){
    const fixture=nextChallengersFixture(s.challengers,team.id);
    const other=fixture&&(fixture.teamAId===team.id?fixture.teamBId:fixture.teamAId);
    const opponent=other?s.challengers.regions[team.region]?.entries[other]?.team:undefined;
    if(fixture&&opponent)return {team,opponent,id:fixture.id,challengers:true};
    return;
  }
  const next=getActiveStageMatches(s).filter(m=>m.status==='PENDING' && m.teamAId && m.teamBId &&
    (m.teamAId===team.id || m.teamBId===team.id)).sort((a,b)=>a.round-b.round)[0];
  const other=next&&(next.teamAId===team.id?next.teamBId:next.teamAId), opponent=other?s.teams[other]:undefined;
  if(next&&opponent)return {team,opponent,id:next.id,fixture:next,challengers:false};
}

export function mapAdvisor(team:Team, opponent:Team, map:MapId, attacking:boolean, canRotate=true){
  const plan=canRotate?coachMapLineup(team,map):{agents:draftMapLineup(team,map),ids:undefined}, lineup=resolveMapTeam(team,plan.ids);
  const fit=vctComposition(Object.values(plan.agents),map);
  const suggested=exactVctLineup(lineup,map,fit.setup);
  const ours=vctComposition(Object.values(suggested?.agents??plan.agents),map);
  const theirs=vctComposition(Object.values(draftMapLineup(opponent,map)),map);
  const difference=avg(lineup.roster,p=>p.rating)-avg(opponent.roster,p=>p.rating);
  const rush=attacking&&difference>=5&&ours.score>=theirs.score&&ours.missing.length===0&&(team.lineupCohesion??100)>=80;
  const opening:TeamTacticCommand|undefined=rush?'EXECUTE_A':undefined;
  const reserve=plan.ids?.find(id=>!team.roster.some(p=>p.id===id));
  const player=reserve?lineup.roster.find(p=>p.id===reserve):undefined;
  return {...plan,agents:suggested?.agents??plan.agents,suggested,opening, title:opponent.shortName+' · '+MAPS_BY_ID[map].nameZh,
    detail:(rush?'首回合可集中打 A：战力、体系和磨合都支持快攻。':attacking?'先默认控图拿信息，再决定提速，不急着撞点。':'先默认分守，等信息明确再补防，别先赌点。')+
      ' '+ours.tip,
    facts:['首发均分 '+avg(lineup.roster,p=>p.rating)+' / 对手 '+avg(opponent.roster,p=>p.rating),
      suggested?'建议体系「'+suggested.setup.name+'」满配 '+suggested.score+'/100；对手预计 '+theirs.score+'/100'
        :'首发不足五人，暂无法应用完整体系；对手预计 '+theirs.score+'/100',
      player?'第六人：本图轮换 '+player.handle:'第六人：本图保留当前首发']};
}

export function advisor(s:CareerState, topic:AdvisorTopic):AdvisorAdvice|undefined {
  const team=own(s);
  if(!team)return;
  const {igl,leader,cohesion,missing,five}=squadRead(team), cash=s.clubFinance.balance;
  const contracts=()=>renewalRoster(s,team).filter(p=>{
    const c=contractOf(s.transferMarket,p);
    return !c.renewal&&contractYearsLeft(c,s.seasonYear)<=1;
  }).map(p=>({p,q:renewalQuote(s,p.id,1)}))
    .sort((a,b)=>profile(b.p,s.seasonYear).potential-profile(a.p,s.seasonYear).potential || b.p.rating-a.p.rating);
  const cashGuard=cash<=0;
  const shortage=team.roster.length<5;
  const wages=registrationSummary(s,team).salary;
  const payroll=topic==='finance'||topic==='contracts'?vctPayroll(s,team.id):undefined;
  const annual=wages+(payroll?.maintenance??s.clubFinance.weeklyUpkeep??DEFAULT_ANNUAL_UPKEEP)+(payroll?.tax??0);
  const action=(target:AdvisorTarget,label:string)=>({target,label});
  if(topic==='market'){
    const deals=advisorSignings(s);
    const registered=registrationSummary(s,team);
    return {title:deals.length?'这几笔现在谈得成':'现在没找到能成交的补强',
      detail:deals.length?'每位人选都单独核过报价、预付薪资、加盟意愿和报名规则，不代表能同时签下。':
        s.transferMarket.talk?'先结束已暂存的谈判再筛人。':
        registered.registered>=7?'已经满编，先腾出报名名额。':
        !transferWindow(s).open?'名单锁定，当前只评估可免签的人；没有合适就先留预算。':'别凑名单：没有同时满足预算、报名和补强条件的人。',
      facts:['现金 '+credits(cash)+' · 外援 '+registered.imports+'/2 · 注册 '+registered.registered+'/7'],
      signings:deals,action:action('market','打开转会市场')};
  }
  if(topic==='match'){
    const next=nextAdvisorMatch(s);
    if(!next)return {title:'下场对手还没排定',detail:'等当前赛段生成正式对阵后，我再对比双方。现在先核对首发和图池。',action:action('lineup','查看首发')};
    const us=avg(next.team.roster,p=>p.rating), them=avg(next.opponent.roster,p=>p.rating);
    const rival=rivalries(s,team.id).find(r=>sameClub(r.id,next.opponent.id));
    const intel=labIntel(s.scrimQuota.lab??[],s,team,next.opponent,next.id,undefined);
    const care=readCoreMapCare(s.scrimQuota.coreCare);
    return {title:'下一场：'+next.team.shortName+' vs '+next.opponent.shortName,
      detail:us<them-3?'纸面战力落后。先拿信息，打自己熟悉的图，别一开局就跟对手拼枪。':
        us>them+3?'枪线有优势，但先确保烟位和信息位齐全，再安排快攻。':'两队战力接近。先选自己熟练的体系，用信息和道具换进点空间。',
      facts:['首发均分 '+us+' / '+them,'图未锁定：完成 BP 后会按当前地图给出阵容、开局与第六人建议。',
        ...(rival&&rival.heat>=30?['对手宿敌热度 '+rival.heat+'/100；历史 '+rival.wins+' 胜 '+rival.losses+' 负，不改胜率。']:[]),
        ...(intel?['本场还有有效训练赛情报，选到 '+MAPS_BY_ID[intel.map].nameZh+' 时可在 BP 对照。']:[]),
        ...(care.auto?['已开启核心图托管，正在维护 '+care.core.length+' 张图。']:[])],
      action:action('match','去下场备战')};
  }
  if(topic==='review'){
    const normalize=(id:string)=>clubKey(id)===clubKey(team.id);
    const lower=s.grassroots?.tier==='challengers'&&s.challengers?.regions[team.region]?.reports;
    const reports=Object.values({...s.matchReports,...(lower||{})}).filter(r=>sameTeamInReport(r,team.id)||normalize(r.teamA.id)||normalize(r.teamB.id))
      .filter(r=>r.score[0]!==r.score[1]).sort((a,b)=>b.year-a.year||newestReport(a,b)).slice(0,5);
    if(!reports.length)return {title:'还没积累可复盘的赛果',detail:'完成一场比赛后再来。我不会把预计战力当成实战结果。',action:action('match','查看下场对阵')};
    let wins=0, mapsWon=0, mapsLost=0, attackWon=0, attackTotal=0;
    const fixtures=new Map<string,ScheduleMatch>([
      ...s.regularSchedule,...s.playoffsBracket,...s.stage1Regular,...s.stage2Regular,...getActiveStageMatches(s)
    ].filter(m=>m.status==='COMPLETED').map(m=>[m.id,m]));
    const totals=new Map<string,{points:number;rounds:number}>();
    for(const r of reports){
      const side=normalize(r.teamA.id)?'A':'B', i=side==='A'?0:1;
      const n=r.score[i], o=r.score[i===0?1:0]; wins+=Number(n>o); mapsWon+=n; mapsLost+=o;
      const fixture=r.year===s.seasonYear ? fixtures.get(r.id) : undefined;
      if(fixture?.teamAId===r.teamA.id&&fixture.teamBId===r.teamB.id)for(const m of fixture.mapResults){
        if(!m.startingAttackTeamId||!m.half1Score||!m.half2Score)continue;
        const half=m.startingAttackTeamId===team.id?m.half1Score:m.half2Score;
        attackWon+=side==='A'?half.teamA:half.teamB;
        attackTotal+=half.teamA+half.teamB;
      }
      for(const p of r.players){
        const points=metric(p,'acsPoints');
        if(p[2]!==side||points===undefined||p[3]<=0)continue;
        const old=totals.get(p[1])??{points:0,rounds:0};
        totals.set(p[1],{points:old.points+points,rounds:old.rounds+p[3]});
      }
    }
    const low=[...totals].filter(([,x])=>x.rounds>=12).sort((a,b)=>a[1].points/a[1].rounds-b[1].points/b[1].rounds)[0];
    const attackLow=attackTotal>=24 && attackWon/attackTotal<.42;
    // Report-only/archived results do not always retain half splits or buy logs.
    return {title:'近 '+reports.length+' 场 '+wins+' 胜 '+(reports.length-wins)+' 负',
      detail:attackLow?'能核对的进攻回合胜率偏低。先拿信息再交烟分割，避免没清近点就连续干拉。':
        mapsLost>mapsWon ? (missing.includes('Controller')?'地图净负，且当前首发缺控场。先补烟，再看下一场；不能仅凭结果断定过去每场都缺烟。':'地图净负。先查失分最多的地图，练一张薄弱图，再调整下一场 BP。'):
        '最近没有明显的地图失分趋势。先保住稳定阵容，别为一场小样本大换血。',
      facts:['地图 '+mapsWon+' 胜 '+mapsLost+' 负',low?low[0]+' 的样本均值最低：ACS '+(low[1].points/low[1].rounds).toFixed(1)+'（'+low[1].rounds+' 回合，别单看评分）':'可验证的选手回合样本不足。',attackTotal?'常规时间进攻 '+attackWon+'/'+attackTotal+' 回合（'+(attackWon/attackTotal*100).toFixed(1)+'%，仅计可核对地图）':'历史战报未完整记录攻防胜率或强起次数，不据此归因。'],
      action:action('review','打开赛季数据')};
  }
  if(topic==='contracts'||topic==='academy'||topic==='finance'){
    const due=contracts().filter(({p})=>topic!=='academy'||academyRenewalPlayer(s,team,p));
    const want=due.find(({q})=>q&&!q.roleRefusal&&!q.blocked), expensive=due.filter(({p})=>p.id!==want?.p.id&&profile(p,s.seasonYear).age>=27)
      .sort((a,b)=>(b.q?.floor??0)-(a.q?.floor??0))[0];
    const disposable=want&&want.q&&cash>=want.q.floor;
    const runway=cash-annual;
    return {title:cashGuard?'先止血，暂停付费引援':topic==='academy'?(due.length?'青训：'+due.length+' 份合同进入最后一年':'青训暂未发现到期漏续'):topic==='finance'?'现有现金能覆盖多少经营成本？':due.length?due.length+' 份合同进入最后一年':'暂时没有到期漏续',
      detail:cashGuard?'保留五人比赛阵容，优先免费提拔青训或免签合规低薪自由人。':
        want?.q? (disposable?'优先谈 '+want.p.handle+'：一年报价约 '+credits(want.q.floor)+'。先扣实体预算再决定下一位。':
        want.p.handle+' 值得留，但目前余额不足以一次预付续约。先开源或降薪。'):
        runway<0?'不把奖金和未确定赞助算进收入时，现有余额不足以覆盖一年的工资与维护。先留现金。':'现有余额可覆盖按当前阵容推算的年度固定成本，仍要给后续续约留余量。',
      facts:[...(payroll&&payroll.tax>0?['工资帽预警：预计奢侈税 '+credits(payroll.tax)+'；续约前先留这笔钱。']:[]),'账面 '+credits(cash)+' · 下季固定支出参考 '+credits(annual)+'（不含未确定收入；已预付合同实际依结算）',
        ...(payroll?['注册年薪 '+credits(payroll.payroll)+' / 薪资帽 '+credits(payroll.cap)+' · 预计年奢侈税 '+credits(payroll.tax)]:[]),
        ...(want?[want.p.handle+' · OVR '+want.p.rating+' / POT '+profile(want.p,s.seasonYear).potential]:[]),
        ...(expensive?.q?[expensive.p.handle+' · 续约要价 '+credits(expensive.q.floor)+'，可先评估窗口挂牌，合同到期后放走不收转会费。']:[]),
        ...(due.length&&!want?['目前没有可确认的续约报价；到合同台查看限制。']:[])],
      action:action(topic==='academy'?'academy':topic==='contracts'?'contracts':'finance',topic==='academy'?'打开青训':'查看'+(topic==='contracts'?'合同':'财务'))};
  }
  if(topic==='coach'){
    const coach=coachFor(team), count=Object.values(s.coachOffice.enabled).filter(Boolean).length;
    return {title:coach?coach.name+' · 已委派 '+count+'/4 项':'主教练席位空缺',
      detail:coach?'先把最费时的赛训交给教练。签约、续约与阵容的手动决策仍以你为准。':'先核对教练市场费用，不必一开始就花光转会预算。',
      action:action('coach','打开主教练办公室')};
  }
  const next=shortage?action('lineup','先补齐五名首发'):cashGuard?action('finance','先看现金流'):
    contracts().length&&topic==='help'?action('contracts','先检查到期合同'):
    missing.length?action('lineup','查看位置缺口'):igl<72?action('lineup','检查指挥人选'):
    cohesion<85?action('coach','打开教练组安排训练'):action('match','查看真实下场对手');
  const deficit=shortage?'还差 '+(5-team.roster.length)+' 名首发，先凑齐才能开赛。':cashGuard?'账面资金已见底，先保留正常经营能力。':
    missing.length?'首发缺 '+missing.map(r=>roles[r]).join('、')+'，先把关键职责补齐再追高 OVR。':
    igl<72?'目前 IGL '+igl+'，凝聚力 '+cohesion+'%。先找能读图和临场调度的人，不急着大换血。':
    cohesion<85?'凝聚力只有 '+cohesion+'%，别用连续换人再压低磨合。':
    '首发结构和指挥没有明显硬伤，先为下场对手做一次有针对性的 BP。';
  return {title:topic==='help'?'下一步：'+next.label:team.shortName+' · 首发诊断',
    detail:deficit,
    facts:['枪法 / 意识 / 残局 / 道具 / 抗压：'+five.join(' / '),
      'IGL '+igl+(leader?' · '+leader:'')+' · 凝聚力 '+cohesion+'% · 余额 '+credits(cash)],
    action:next};
}
