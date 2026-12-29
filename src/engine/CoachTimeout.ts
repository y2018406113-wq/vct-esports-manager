import type { RoundHistoryEntry, SiteId, TeamSide, TimeoutBuffType } from '../types';

export const timeoutNames: Record<TimeoutBuffType,string> = {
  FAKE_WEAK: '反制重防 · 假打转弱侧',
  UTILITY_SYNC: '拆解防线 · 慢控双路夹击',
  ANTI_ECO_PROTOCOL: '针对布防 · 热点重防',
  PISTOL_EXECUTE_BOOST: '铁血回防纪律 · 抱团反清',
  CLUTCH_COMPOSURE: '稳住队内心态',
};

export function diagnose(history: readonly RoundHistoryEntry[], side: TeamSide, attack: boolean) {
  const recent = history.slice(-5).filter(r => r.attackingSide && (r.attackingSide===side)===attack);
  const losses = recent.filter(r=>r.winnerSide!==side);
  const hits = new Map<SiteId,number>();
  for (const r of losses) if (r.attackSite) hits.set(r.attackSite,(hits.get(r.attackSite)??0)+1);
  let [hot, count=0] = [...hits].sort((a,b)=>b[1]-a[1])[0] ?? [];
  if (count < 2 && recent.length) {
    const allHits = new Map<SiteId,number>();
    for (const r of recent) if (r.attackSite) allHits.set(r.attackSite,(allHits.get(r.attackSite)??0)+1);
    const [topSite, topCount=0] = [...allHits].sort((a,b)=>b[1]-a[1])[0] ?? [];
    if (topSite && topCount > count) { hot = topSite; count = topCount; }
  }
  const lostRetakes = losses.filter(r=>r.reason==='SPIKE_DETONATED').length;
  const card: TimeoutBuffType = !attack && lostRetakes >= 2 ? 'PISTOL_EXECUTE_BOOST' :
    count >= 2 ? attack ? 'FAKE_WEAK' : 'ANTI_ECO_PROTOCOL' :
    losses.length >= 3 ? 'CLUTCH_COMPOSURE' : attack ? 'UTILITY_SYNC' : 'PISTOL_EXECUTE_BOOST';
  const evidence = recent.length ? '近 ' + recent.length + ' 局同侧失 ' + losses.length +
    (hot ? ' · ' + hot + ' 区热点 ' + count + ' 局' : '') +
    (!attack && lostRetakes ? ' · ' + lostRetakes + ' 次未能拆包' : '') : '同侧样本不足，先按阵型推荐';
  return {hot, card, evidence};
}
