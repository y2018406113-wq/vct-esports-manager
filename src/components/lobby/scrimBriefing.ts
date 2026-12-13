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
  return state.scrimQuota.history.filter((record): record is PracticeResult => {
    const report = record?.report;
    if (!report || report.teamId !== state.userTeamId || report.seasonYear !== state.seasonYear) return false;
    const score = report.score;
    if (!score || score.mapId !== record.mapId || !MAPS_BY_ID[record.mapId]) return false;
    const { teamAScore: a, teamBScore: b } = score;
    return Number.isInteger(a) && Number.isInteger(b) && a >= 0 && b >= 0 && a !== b
      && score.winnerId === (a > b ? report.teamId : record.opponentTeamId);
  }).reverse();
}

export function fixturePractice({ team, seasonYear, phase, fixture, maps }: ScrimPlan, history: PracticeResult[]) {
  // A legacy score can be reviewed but cannot advise a lineup it didn't record.
  return history.filter(({ report, mapId }) => report?.teamId === team.id
    && report.seasonYear === seasonYear && report.phase === phase && report.fixtureId === fixture.id
    && maps.includes(mapId) && report.score?.mapId === mapId
    && Array.isArray(report.lineup) && report.lineup.length === team.roster.length
    && team.roster.every((p, i) => p.id === report.lineup[i]));
}

export function regulationSides({ report: { score, teamId }, opponentTeamId }: PracticeResult) {
  const { half1Score: first, half2Score: second, startingAttackTeamId: starter } = score;
  if (!first || !second || !starter || (starter !== teamId && starter !== opponentTeamId)) return null;
  if (![first.teamA, first.teamB, second.teamA, second.teamB].every(n => Number.isInteger(n) && n >= 0)) return null;
  if (first.teamA + first.teamB !== 12 || second.teamA + second.teamB > 12) return null;
  return starter === teamId ? { attack: first, defense: second } : { attack: second, defense: first };
}

// Compare regulation rounds, since a short second half can win fewer rounds despite a better rate.
export function practiceSides(series: PracticeResult[]) {
  let attack = 0, defense = 0, attackRounds = 0, defenseRounds = 0;
  for (const result of series) {
    const sides = regulationSides(result);
    if (!sides) continue;
    const { attack: a, defense: d } = sides;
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
