import { describe, expect, it } from 'vitest';
import type { MatchReport } from '../types';
import { addLeagueNews, LEAGUE_NEWS_LIMIT, normalizeLeagueNews, validLeagueNews, type LeagueNewsEvent } from './leagueNews';

const edg = {id:'hist-2027:edg',shortName:'EDG',name:'EDward Gaming'};
const prx = {id:'hist-2027:prx',shortName:'PRX',name:'Paper Rex'};
const moment = (sourceId:string) => ({sourceId,seasonYear:2027,week:5,phase:'STAGE_1_REGULAR' as const});
const report = (id:string, score:MatchReport['score']=[2,0]): MatchReport => ({
  id,year:2027,teamA:edg,teamB:prx,score,maps:[['haven',13,9,'quick'],['bind',13,8,'quick']],
  players:[['kk','ZmjjKK','A',43,38,18,8,9000,105,34,8,3,13_428]],
});

describe('league news from committed career evidence', () => {
  it('labels refused negotiations as rumors, keeps evidence, and separates the later confirmed deal', () => {
    const rumor = addLeagueNews([],{
      ...moment('talk:77'),kind:'transfer-rumor',player:'幻影小新',buyer:edg,seller:prx,
      reason:'母队非卖品溢价 · 队内同位置竞争激烈',offer:250_000,
    });
    expect(rumor).toHaveLength(1);
    expect(rumor[0]).toMatchObject({
      kind:'transfer-rumor',category:'transfer',teamIds:[edg.id,prx.id],
      source:{id:'talk:77',type:'transfer',phase:'STAGE_1_REGULAR',week:5},
      community:{label:'虚构社区评论'},
    });
    expect(rumor[0]!.body).toContain('报价 250,000');
    expect(rumor[0]!.body).toContain('母队非卖品溢价 · 队内同位置竞争激烈');
    expect(rumor[0]!.body).toContain('未确认加盟');
    const confirmed = addLeagueNews(rumor,{
      ...moment('receipt:77'),kind:'transfer-official',players:['幻影小新'],teams:[edg,prx],
      headline:'EDG 官宣幻影小新加盟',transferFee:400_000,
    });
    expect(confirmed.map(item=>item.kind)).toEqual(['transfer-official','transfer-rumor']);
    expect(confirmed[0]!.title).toBe('EDG 官宣幻影小新加盟');
    expect(confirmed[0]!.body).toContain('400,000');
  });

  it('derives an upset, slip in cohesion, standout ACS, and a season-scoped streak without a routine article', () => {
    const r=report('current');
    const rows = addLeagueNews([],{
      ...moment(r.id),kind:'result',report:r,publishBase:false,ratings:[84,92],cohesion:[100,68],
      history:[{...report('past-year'),year:2026},report('loss',[0,2]),report('old'),report('new'),report('new'),r],
    });
    expect(rows.map(row=>row.kind)).toEqual(['upset','cohesion-loss','star-acs','win-streak']);
    expect(rows.map(row=>row.source.id)).toEqual(['current','current','current','current']);
    expect(rows[0]!.body).toContain('相差 8.0');
    expect(rows[1]!.body).toContain('磨合度 68%');
    expect(rows[2]!.title).toBe('ZmjjKK 单场轰出 312.3 ACS');
    expect(rows[3]!.title).toBe('EDG 把连胜推到 3 场');
  });

  it('only publishes an ACS headline at 300 or above, without changing match statistics', () => {
    const newsFor = (points:number) => {
      const r=report('threshold-'+points);
      r.players[0]![12]=points;
      return addLeagueNews([], {...moment(r.id),kind:'result',report:r}).filter(row=>row.kind==='star-acs');
    };
    expect(newsFor(43*285)).toHaveLength(0);
    expect(newsFor(43*300-1)).toHaveLength(0);
    expect(newsFor(43*300)).toHaveLength(1);
    expect(newsFor(43*305)).toHaveLength(1);
  });

  it('does not invent data for missing or incomplete combat evidence and skips a drawn result', () => {
    const manual = {...report('manual'),scoreOnly:'manual' as const};
    const incomplete = {...report('partial'),players:[['p','玩家','A',7,9,8,4,null,null,null,null,null,2100]] as MatchReport['players']};
    const anonymous={...report('anonymous'),maps:[['haven',13,9],['bind',13,8]] as MatchReport['maps']};
    const result = (...rs:MatchReport[]) => addLeagueNews([], ...rs.map(r=>({...moment(r.id),kind:'result' as const,report:r})));
    expect(result(manual,incomplete,anonymous,report('draw',[1,1])).map(r=>r.kind)).toEqual(['result','result','result']);
    expect(result(report('ordinary'))[0]!.title).toBe('ZmjjKK 单场轰出 312.3 ACS');
  });

  it('reports actual finance amounts, academy joins, awards, and retirement provenance', () => {
    const news = addLeagueNews([],
      {...moment('receipt-base'),kind:'sponsor-signed',team:edg,sponsor:'青杉出行',amount:26000,goal:'打进赛区四强'},
      {...moment('receipt-penalty'),kind:'sponsor-penalty',team:edg,sponsor:'青杉出行',amount:-1200,goal:'打进赛区四强'},
      {...moment('rookie-71'),kind:'youth-promoted',team:edg,player:'叶子',age:17,rating:74,potential:92,seat:'bench'},
      {...moment('honor-303'),kind:'honor',team:edg,player:'叶子',award:'年度最佳新秀',event:'CN 年度颁奖礼',acs:222.5},
      {...moment('hof-505'),kind:'hall-of-fame',team:edg,player:'ZmjjKK',award:'联盟名人堂'},
    );
    expect(news.map(row=>[row.kind,row.source.type])).toEqual([
      ['hall-of-fame','honors'],['honor','honors'],['youth-promoted','academy'],['sponsor-penalty','finance'],['sponsor-signed','finance'],
    ]);
    expect(news[0]!.title).toBe('ZmjjKK 退役后入选联盟名人堂');
    expect(news[1]!.body).toContain('222.5 ACS');
    expect(news[2]!.body).toContain('POT 92。叶子 正式进入一队替补席');
    expect(news[3]!.body).toContain('违约扣款 −1,200');
    expect(news[4]!.body).toContain('+26,000 已入账');
  });

  it('keeps only the newest 80 stable source IDs, round-trips, and tolerates malformed older save rows', () => {
    const event = (id:number, year=2027):LeagueNewsEvent => ({
      ...moment('youth:'+id),seasonYear:year,kind:'youth-promoted',team:edg,player:'选手 '+id,
    });
    const events = Array.from({length:90},(_,i)=>event(i));
    const rows = addLeagueNews([], ...events);
    expect(rows).toHaveLength(LEAGUE_NEWS_LIMIT);
    expect(rows[0]!.source.id).toBe('youth:89');
    expect(rows.at(-1)!.source.id).toBe('youth:10');
    expect(addLeagueNews([], ...events)).toEqual(rows);
    expect(addLeagueNews(rows,event(85))).toBe(rows);
    expect(addLeagueNews(rows,event(85,2028))[0]!.id).not.toBe(rows.find(r=>r.source.id==='youth:85')!.id);
    const saved=JSON.parse(JSON.stringify(rows));
    expect(validLeagueNews(saved)).toBe(true);
    expect(normalizeLeagueNews(saved)).toEqual(rows);
    const broken=[{...rows[0],source:{...rows[0]!.source,type:'match'}},null,rows[1],rows[1]];
    expect(validLeagueNews(broken)).toBe(false);
    expect(normalizeLeagueNews(broken)).toEqual([rows[1]]);
    expect(normalizeLeagueNews(undefined)).toEqual([]);
  });
});
