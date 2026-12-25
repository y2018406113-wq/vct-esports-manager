import type { Player } from '../../../types';
import { profile } from '../../../store/playerDevelopment';

export type AgeBand = 'all' | 'u20' | '21-24' | '25+';
export const marketAge = (player: Player, year: number) => profile(player, year);
export function marketAgeLabel(player: Player, year: number) {
  const { age, simulatedAge } = marketAge(player, year);
  return (simulatedAge ? '模拟 ' : '') + age + '岁';
}

// Keep the existing default rank order for equal ages and never mutate the input.
export function filterMarketAge<T extends { player: Player }>(
  rows: T[], year: number, band: AgeBand, order: string,
): T[] {
  if (band === 'all' && order !== 'age' && order !== 'age-desc') return rows;
  const withAge = rows.map(row => ({ row, age: marketAge(row.player, year).age }));
  const filtered = withAge.filter(({age}) => band === 'all' ||
    (band === 'u20' ? age <= 20 : band === '21-24' ? age >= 21 && age <= 24 : age >= 25));
  if (order === 'age' || order === 'age-desc')
    filtered.sort((a,b) => order === 'age' ? a.age-b.age : b.age-a.age);
  return filtered.map(({row}) => row);
}
