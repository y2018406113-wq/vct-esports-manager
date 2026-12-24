import type { CareerPhase, MatchReport, ReportTeam } from '../types';
import { metric } from './matchReports';

export const LEAGUE_NEWS_LIMIT = 80;
export const LEAGUE_NEWS_META = {
  'transfer-rumor': {label:'转会风声', category:'transfer', source:'transfer', comment:'报价好看是一回事，阵容合不合又是另一回事。'},
  'transfer-official': {label:'转会官宣', category:'transfer', source:'transfer', comment:'转会窗里的大动作，赛场上才见真章。'},
  rivalry: {label:'宿敌焦点', category:'results', source:'match', comment:'把双方几场交锋连起来看，比只看这一张比分更有味道。'},
  chronicle: {label:'王朝里程碑', category:'club', source:'match', comment:'这一页值得留着，阵容会变，队史不会。'},
  result: {label:'赛后速报', category:'results', source:'match', comment:'比分先记下，下一场才知道这股势头能不能接住。'},
  upset: {label:'以下克上', category:'results', source:'match', comment:'纸面战力不是赛果，这场打出来了。'},
  'win-streak': {label:'连胜追踪', category:'results', source:'match', comment:'开局可能是惊喜，连着赢就是实力了。'},
  'star-acs': {label:'单场爆发', category:'results', source:'match', comment:'这份数据值得打开战报再看一遍。'},
  'cohesion-loss': {label:'磨合遇挫', category:'results', source:'match', comment:'名字都很响，先把队伍打成一个整体。'},
  'sponsor-signed': {label:'赞助签约', category:'club', source:'finance', comment:'基础款已经到账了，赛季目标才是大考。'},
  'sponsor-bonus': {label:'赞助兑现', category:'club', source:'finance', comment:'目标兑现，账本和成绩单一起交卷。'},
  'sponsor-penalty': {label:'赞助承压', category:'club', source:'finance', comment:'下赛季别光看奖金，先掂量一下这目标有多难。'},
  'youth-promoted': {label:'青训提拔', category:'club', source:'academy', comment:'机会来了，先看能不能在一队站稳。'},
  honor: {label:'颁奖礼', category:'club', source:'honors', comment:'能把名字留在荣誉柜里，这赛季就没白打。'},
  'hall-of-fame': {label:'名人堂', category:'club', source:'honors', comment:'退役归退役，留在队史里的那几页还在。'},
} as const;

export type LeagueNewsKind = keyof typeof LEAGUE_NEWS_META;
export type LeagueNewsCategory = (typeof LEAGUE_NEWS_META)[LeagueNewsKind]['category'];
export type NewsTeam = Pick<ReportTeam, 'id'|'shortName'>;

export interface LeagueNewsItem {
  id: string;
  kind: LeagueNewsKind;
  category: LeagueNewsCategory;
  seasonYear: number;
  title: string;
  body: string;
  source: {
    kind: LeagueNewsKind;
    type: (typeof LEAGUE_NEWS_META)[LeagueNewsKind]['source'];
    id: string;
    phase?: CareerPhase;
    week?: number;
  };
  teamIds: string[];
  community?: {label:'虚构社区评论'; text:string};
}

type Moment = {seasonYear:number; sourceId:string; phase?:CareerPhase; week?:number};
type PreMatch = readonly [number|undefined, number|undefined];
type ResultEvent = {
  kind:'result'; report:MatchReport; publishBase?:boolean; ratings?:PreMatch; cohesion?:PreMatch;
  /** Prior completed reports in original write order, oldest first. */
  history?:readonly MatchReport[];
};

export type LeagueNewsEvent = Moment & (
  | ResultEvent
  | {kind:'rivalry'|'chronicle'; teams:readonly NewsTeam[]; headline:string; evidence:string}
  | {kind:'transfer-rumor'; player:string; club:NewsTeam; reason:string; listed:boolean}
  | {kind:'transfer-rumor'; player:string; buyer:NewsTeam; seller?:NewsTeam; reason:string; offer?:number}
  | {kind:'transfer-official'; players:readonly string[]; teams:readonly NewsTeam[]; headline?:string;
    transferFee?:number; release?:boolean; mode?:'sign'|'swap'|'free'|'loan'|'sale'}
  | {kind:'sponsor-signed'|'sponsor-bonus'|'sponsor-penalty'; team:NewsTeam; sponsor:string; amount:number; goal?:string}
  | {kind:'youth-promoted'; team:NewsTeam; player:string; age?:number; rating?:number; potential?:number; seat?:'starter'|'bench'}
  | {kind:'honor'|'hall-of-fame'; team:NewsTeam; player:string; award:string; event?:string; acs?:number}
);

const newsId = (year:number, kind:LeagueNewsKind, sourceId:string) => JSON.stringify([year,kind,sourceId]);
const amount = (value:number) => Math.abs(value).toLocaleString('zh-CN');
const pctBounded = (value:unknown): value is number => typeof value==='number' && Number.isFinite(value) && value>=0 && value<=100;
const positiveWeek = (value:unknown): value is number => typeof value==='number' && Number.isSafeInteger(value) && value>=1;
const make = (moment:Moment, kind:LeagueNewsKind, teams:readonly NewsTeam[], title:string, body:string): LeagueNewsItem => {
  const {seasonYear,sourceId,phase,week} = moment;
  const meta = LEAGUE_NEWS_META[kind];
  return {id:newsId(seasonYear,kind,sourceId), kind, category:meta.category, seasonYear, title, body,
    source:{kind,type:meta.source,id:sourceId,...(phase ? {phase} : {}),...(positiveWeek(week) ? {week} : {})},
    teamIds:[...new Set(teams.map(t=>t.id))], community:{label:'虚构社区评论',text:meta.comment}};
};

const reportWinner = (r:MatchReport) => r.score[0] > r.score[1] ? r.teamA.id :
  r.score[1] > r.score[0] ? r.teamB.id : undefined;

function consecutiveWins(report:MatchReport, teamId:string, history:readonly MatchReport[]) {
  const seen = new Set([report.id]);
  let streak = 1;
  for (let i=history.length-1;i>=0;i--) {
    const r = history[i]!;
    if (r.year !== report.year || seen.has(r.id) || (r.teamA.id !== teamId && r.teamB.id !== teamId)) continue;
    seen.add(r.id);
    if (reportWinner(r) !== teamId) break;
    streak++;
  }
  return streak;
}

function resultArticles(event:Moment & ResultEvent): LeagueNewsItem[] {
  const {report:r,ratings,cohesion,history} = event;
  if (r.year !== event.seasonYear || !reportWinner(r)) return [];
  const clubs = [r.teamA,r.teamB] as const;
  const aWon = r.score[0]>r.score[1];
  const win = aWon ? 0 : 1, loss = aWon ? 1 : 0;
  const winner = clubs[win], loser = clubs[loss];
  const score = `${winner.shortName} ${r.score[win]}:${r.score[loss]} ${loser.shortName}`;
  const article = (kind:LeagueNewsKind,title:string,body:string) => make(event,kind,clubs,title,body);
  const out:LeagueNewsItem[] = [];
  const wr=ratings?.[win], lr=ratings?.[loss], lc=cohesion?.[loss];
  if (pctBounded(wr) && pctBounded(lr) && lr-wr>=5) {
    out.push(article('upset',`${winner.shortName} 逆势掀翻 ${loser.shortName}`,
      `${score}。两队赛前首发均评相差 ${(lr-wr).toFixed(1)}，纸面落后者拿下系列赛。`));
  }
  if (pctBounded(lc) && lc < 80 && pctBounded(lr) && (lr>=86 || pctBounded(wr) && lr-wr>=3)) {
    out.push(article('cohesion-loss',`${loser.shortName} 新阵磨合期吞下败仗`,
      `${score}。败方首发赛前均评 ${lr.toFixed(1)}，磨合度 ${lc}%。`));
  }
  const rounds = r.maps.reduce((sum,m)=>sum+m[1]+m[2],0);
  if (rounds>0 && !r.scoreOnly && r.maps.every(m=>m[3])) {
    let acs=0, handle='', side:'A'|'B'='A';
    for (const p of r.players) {
      const points = metric(p,'acsPoints');
      if (p[3]!==rounds || points===undefined || points/rounds<=acs) continue;
      acs=points/rounds;
      handle=p[1]; side=p[2];
    }
    if (acs>=300) out.push(article('star-acs',`${handle} 单场轰出 ${acs.toFixed(1)} ACS`,
      `${side==='A' ? r.teamA.shortName : r.teamB.shortName} 的 ${handle} 在 ${rounds} 回合拿到 ${acs.toFixed(1)} ACS。${score}。`));
  }
  const streak = history ? consecutiveWins(r,winner.id,history) : 1;
  if (streak===3 || (streak>=5 && streak%5===0)) {
    out.push(article('win-streak',`${winner.shortName} 把连胜推到 ${streak} 场`,
      `${score}。这是他们本赛季连续第 ${streak} 场系列赛胜利。`));
  }
  if (event.publishBase!==false) out.push(article('result',score,'系列赛已经完赛。详情以该场战报为准。'));
  return out;
}

function articles(e:LeagueNewsEvent): LeagueNewsItem[] {
  switch (e.kind) {
    case 'result': return resultArticles(e);
    case 'rivalry':
    case 'chronicle': return [make(e,e.kind,e.teams,e.headline,e.evidence)];
    case 'transfer-rumor':
      if (!e.reason.trim()) return [];
      if ('club' in e) return [make(e,e.kind,[e.club],
        e.listed ? e.club.shortName+' 将 '+e.player+' 挂牌出售' : e.player+' 想离开 '+e.club.shortName,
        e.reason+'。'+(e.listed?'俱乐部愿意听取报价，目前尚未成交。':'选手已递交转会申请，俱乐部暂未挂牌。'))];
      return [make(e,e.kind,e.seller?[e.buyer,e.seller]:[e.buyer],
        `${e.buyer.shortName} 接触 ${e.player} 未果`,
        `${e.offer && e.offer>0 ? '现金报价 '+amount(e.offer)+'。' : ''}谈判受阻：${e.reason}。目前未确认加盟。`)];
    case 'transfer-official': {
      if (!e.headline && (!e.players.length || !e.teams.length)) return [];
      const clubs=e.teams.map(t=>t.shortName).join(' / '), names=e.players.join('、');
      const action=e.mode==='loan'?'短租签约':e.mode==='swap'?'球员交换':e.mode==='free'?'自由球员签约':'转会';
      return [make(e,e.kind,e.teams,e.headline || `${clubs} 确认${action}：${names}`,
        `${names ? '涉及选手：'+names+'。' : ''}${clubs ? '相关俱乐部：'+clubs+'。' : ''}${
          e.transferFee===undefined ? '' : '实付转会费 '+amount(e.transferFee)+'。'}${e.release?'现已进入自由市场，可在转会窗关闭前参与免签。':'交易已确认。'}`)];
    }
    case 'sponsor-signed': return [make(e,e.kind,[e.team],`${e.sponsor} 签约 ${e.team.shortName}`,
      `基础赞助费 +${amount(e.amount)} 已入账。${e.goal ? '本季目标：'+e.goal+'。' : ''}`)];
    case 'sponsor-bonus': return [make(e,e.kind,[e.team],`${e.team.shortName} 达成赞助约定`,
      `${e.sponsor} 的对赌奖金 +${amount(e.amount)} 已入账。${e.goal ? '达成条件：'+e.goal+'。' : ''}`)];
    case 'sponsor-penalty': return [make(e,e.kind,[e.team],`${e.team.shortName} 未达赞助指标`,
      `${e.sponsor} 赛季结算：${e.amount===0?'未实际扣款':'违约扣款 −'+amount(e.amount)}。${e.goal ? '未达目标：'+e.goal+'。' : ''}`)];
    case 'youth-promoted': {
      const info=[e.age===undefined?'':e.age+' 岁',e.rating===undefined?'':'OVR '+e.rating,
        e.potential===undefined?'':'POT '+e.potential].filter(Boolean).join(' · ');
      return [make(e,e.kind,[e.team],`${e.team.shortName} 提拔青训 ${e.player}`,
        `${info ? info+'。' : ''}${e.player} 正式进入一队${e.seat==='starter'?'首发名单':e.seat==='bench'?'替补席':'名单'}。`)];
    }
    case 'honor':
    case 'hall-of-fame': return [make(e,e.kind,[e.team],
      e.kind==='honor' ? `${e.player} 荣膺${e.award}` : `${e.player} 退役后入选${e.award}`,
      `${e.team.shortName}${e.event?' · '+e.event:''}。${e.acs===undefined?'':'获奖数据 '+e.acs.toFixed(1)+' ACS。'}${
        e.award==='赛事 MVP'?'按全赛事表现评选。':e.award==='总决赛 FMVP'?'仅从冠军队评选。':''
      }已记入个人荣誉柜。`)];
  }
}

/** Callers supply committed events in chronological order; duplicate source events are immutable. */
export function addLeagueNews(current:LeagueNewsItem[], ...events:LeagueNewsEvent[]): LeagueNewsItem[] {
  const added:LeagueNewsItem[][] = [];
  const seen = new Set(current.map(row=>row.id));
  for (const event of events) {
    const fresh = articles(event).filter(row => !seen.has(row.id));
    fresh.forEach(row=>seen.add(row.id));
    if (fresh.length) added.push(fresh);
  }
  return added.length ? [...added.reverse().flat(),...current].slice(0,LEAGUE_NEWS_LIMIT) : current;
}

const metadata = new Set<CareerPhase>(['LOBBY','CHALLENGERS','KICKOFF','MASTERS_SANTIAGO','STAGE_1_REGULAR','STAGE_1_PLAYOFFS',
  'MASTERS_LONDON','STAGE_2_REGULAR','STAGE_2_PLAYOFFS','CHAMPIONS_SHANGHAI','COMPLETED','OFFSEASON',
  'REGULAR_SEASON','INTERNATIONAL_PLAYOFFS']);
const object = (v:unknown): v is Record<string,unknown> => !!v && typeof v==='object' && !Array.isArray(v);
const string = (v:unknown, max:number): v is string => typeof v==='string' && v.trim().length>0 && v.length<=max;
function readItem(v:unknown): LeagueNewsItem | undefined {
  if (!object(v) || !string(v.kind,32) || !Object.prototype.hasOwnProperty.call(LEAGUE_NEWS_META,v.kind) ||
      !positiveWeek(v.seasonYear) || v.seasonYear<2024 || v.seasonYear>9999 ||
      !string(v.title,480) || !string(v.body,1500) ||
      !Array.isArray(v.teamIds) || v.teamIds.length>6 || !v.teamIds.every(id=>string(id,180)) ||
      new Set(v.teamIds).size!==v.teamIds.length || !object(v.source) || !string(v.source.id,400)) return;
  const kind=v.kind as LeagueNewsKind, meta=LEAGUE_NEWS_META[kind], s=v.source;
  if (v.id!==newsId(v.seasonYear,kind,s.id as string) || v.category!==meta.category ||
      s.kind!==kind || s.type!==meta.source ||
      (s.phase!==undefined && !metadata.has(s.phase as CareerPhase)) ||
      (s.week!==undefined && !positiveWeek(s.week))) return;
  // Community comments always come from our labeled local simulation template.
  return {id:v.id,kind,category:meta.category,seasonYear:v.seasonYear,title:v.title,body:v.body,
    teamIds:[...v.teamIds],source:{id:s.id as string,kind,type:meta.source,
      ...(s.phase===undefined?{}:{phase:s.phase as CareerPhase}),...(s.week===undefined?{}:{week:s.week as number})},
    community:{label:'虚构社区评论',text:meta.comment}};
}

/** Old autosaves have no feed; invalid rows never make a valid career unloadable. */
export function normalizeLeagueNews(raw:unknown): LeagueNewsItem[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const result:LeagueNewsItem[] = [];
  for (const input of raw.slice(0,LEAGUE_NEWS_LIMIT)) {
    const item=readItem(input);
    if (!item || seen.has(item.id)) continue;
    seen.add(item.id);
    result.push(item);
  }
  return result;
}

export function validLeagueNews(raw:unknown): boolean {
  return Array.isArray(raw) && raw.length<=LEAGUE_NEWS_LIMIT && normalizeLeagueNews(raw).length===raw.length;
}
