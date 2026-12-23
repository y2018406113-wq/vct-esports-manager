import { internationalVenue } from '../../data/eras/internationalVenues';
import { useCareerStore } from '../../store';

export function DynastyRoadmap() {
  const year = useCareerStore(s => s.seasonYear);
  const cups2027 = useCareerStore(s => s.historical?.format === 'cups-2027');
  const teamId = useCareerStore(s => s.userTeamId);
  const masters1 = useCareerStore(s => s.mastersSantiago);
  const masters2 = useCareerStore(s => s.mastersLondon);
  const champions = useCareerStore(s => s.championsShanghai);
  const market = useCareerStore(s => s.freeAgents);
  if (!teamId || year < 2027) return null;
  const qualified = (m: typeof masters1) => !!m && (m.topSeeds.some(s => s.teamId === teamId) || !!m.swissRecords[teamId]);
  const entries = [
    { title: internationalVenue(year, 'MASTERS_SANTIAGO', cups2027).city + '大师赛', ready: qualified(masters1), decided: !!masters1 },
    { title: internationalVenue(year, 'MASTERS_LONDON', cups2027).city + '大师赛', ready: qualified(masters2), decided: !!masters2 },
    { title: internationalVenue(year, 'CHAMPIONS_SHANGHAI', cups2027).city + '全球冠军赛',
      ready: !!champions?.qualifiers.some(q => q.teamId === teamId), decided: !!champions?.qualifiers.length },
  ];
  const rookies = market.filter(p => p.id.startsWith('market-prospect-' + year + '-')).length;
  return <section className="circuit-panel mx-gutter my-3 min-w-0 p-3 text-sm" aria-label="王朝赛季目标">
    <h2 className="vct-display text-lg text-ink">{year} 王朝赛季目标</h2>
    <p className="mb-2 text-copy">{year===2027&&cups2027?'2027 赛季目标与本赛季赛历一致，后续赛季按游戏内规则模拟。':'本赛季沿用游戏内联赛格式，举办城市轮换，不代表官方赛历。'}</p>
    <ul className="flex flex-wrap gap-2">
      {entries.map(({title,ready,decided}) => <li key={title} className="rounded border border-rule px-2 py-1">
        {title} · {ready ? '已晋级' : decided ? '未晋级' : '争取晋级'}
      </li>)}
    </ul>
    <p className="mt-2 text-copy">自由市场本届新秀：{rookies} 人 · 跨赛季战绩和奖杯可在荣誉殿堂回看。</p>
  </section>;
}
