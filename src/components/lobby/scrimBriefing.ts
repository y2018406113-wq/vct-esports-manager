import { MAPS_BY_ID, getTeamAverageRating } from '../../data';
import { parseHistoricalYear } from '../../data/eras/historicalSeasons';
import type { ScrimPlan } from '../../store/scrims';
import type { CareerState } from '../../store/useCareerStore';
import type { MapId, ScrimRecord, Team } from '../../types';
import { getRecordedMapMastery } from './teamMapMastery';

export function mapReading(team: Team, id: MapId) {
  const record = getRecordedMapMastery(team.id, id);
  const score = parseHistoricalYear(team.id) ? record?.score : team.mapMastery[id];
  const small = record && record.samples < 5;
  return { score, label: score === undefined ? '暂无数值' : String(score) + (small ? ' 小样本' : '') };
}

export function practiceMaps({ team, opponent, maps }: ScrimPlan, results: PracticeResult[] = []) {
  const cards = maps.map(id => ({
    id, name: MAPS_BY_ID[id].nameZh, own: mapReading(team, id),
    rival: opponent && mapReading(opponent, id),
    played: results.filter(r => r.mapId === id).length,
  }));
  const rated = cards.filter(c => c.own.score !== undefined).sort((a, b) => b.own.score! - a.own.score!);
  const best = rated[0], weakest = rated.at(-1);
  const distinct = best?.own.score !== weakest?.own.score;
  return { cards, best: distinct ? best : undefined, weakest: distinct ? weakest : undefined };
}

export function practicePartners({ team, opponent, partners }: ScrimPlan, mapId: MapId) {
  const target = getTeamAverageRating(opponent ?? team);
  const choices = partners.map(t => ({ team: t, rating: getTeamAverageRating(t), map: mapReading(t, mapId) }))
    .sort((a, b) => Math.abs(a.rating - target) - Math.abs(b.rating - target));
  const closest = choices.find(c => c.team.id !== opponent?.id) ?? choices[0]!;
  const specialist = choices.filter(c => c.map.score !== undefined).sort((a, b) => b.map.score! - a.map.score!)[0];
  return { choices, closest, specialist };
}

export type PracticeResult = ScrimRecord & { report: NonNullable<ScrimRecord['report']> };

export function seasonPractice(state: CareerState) {
  return state.scrimQuota.history.filter((record): record is PracticeResult =>
    record.report?.teamId === state.userTeamId && record.report.seasonYear === state.seasonYear
    && Boolean(record.report.score && MAPS_BY_ID[record.mapId]),
  ).reverse();
}

export function fixturePractice({ team, fixture, maps }: ScrimPlan, history: PracticeResult[]) {
  return history.filter(({ report, mapId }) => report.fixtureId === fixture.id && maps.includes(mapId)
    && team.roster.every((p, i) => p.id === report.lineup[i]));
}

// Compare regulation rounds, since a short second half can win fewer rounds despite a better rate.
export function practiceSides(series: PracticeResult[]) {
  let attack = 0, defense = 0, attackRounds = 0, defenseRounds = 0;
  for (const { report: { score, teamId } } of series) {
    const { half1Score, half2Score, startingAttackTeamId } = score;
    if (!half1Score || !half2Score || !startingAttackTeamId) continue;
    const [a, d] = startingAttackTeamId === teamId ? [half1Score, half2Score] : [half2Score, half1Score];
    attack += a.teamA;
    defense += d.teamA;
    attackRounds += a.teamA + a.teamB;
    defenseRounds += d.teamA + d.teamB;
  }
  if (!attackRounds || !defenseRounds) return '';
  const edge = attack / attackRounds - defense / defenseRounds;
  const side = edge === 0 ? '攻守拿分率相同' : edge > 0 ? '进攻拿分率更高，可试先攻' : '防守拿分率更高，可试先守';
  return `常规回合进攻 ${attack}/${attackRounds}，防守 ${defense}/${defenseRounds}。${side}。`;
}

export function nextMatchAdvice({ team, opponent }: ScrimPlan, current: PracticeResult[]) {
  const last = current[0];
  if (!last) return null;
  const id = last.mapId;
  const series = current.filter(r => r.mapId === id);
  const wins = series.filter(r => r.report.score.winnerId === team.id).length;
  const own = mapReading(team, id);
  const rival = opponent && mapReading(opponent, id);
  const behind = own.score !== undefined && rival?.score !== undefined && own.score < rival.score;
  const tip = wins * 2 === series.length ? '胜负各半，建议留作备选。'
    : wins * 2 > series.length
      ? behind ? '训练占优，但对手更熟这张图，慎重首选。' : '可考虑主动选这张图。'
      : behind ? '训练落后，对手熟练度也更高，可优先禁用。' : '训练落后，建议保留其他选图。';
  const matchup = opponent && rival ? `熟练度 我队 ${own.label} / ${opponent.shortName} ${rival.label}` : '下场对手待定';
  return `${MAPS_BY_ID[id].nameZh}训练 ${wins} 胜 ${series.length - wins} 负 · ${matchup}。${tip}${practiceSides(series)}`;
}
