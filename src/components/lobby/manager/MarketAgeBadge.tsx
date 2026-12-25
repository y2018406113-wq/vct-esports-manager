import type { Player } from '../../../types';
import { ageStage } from '../../../store/playerDevelopment';
import { marketAge } from './marketAge';

export function MarketAgeBadge({player, year, detailed=false}: {player:Player; year:number; detailed?:boolean}) {
  const {age, simulatedAge} = marketAge(player,year);
  const note = (simulatedAge ? '缺少可核实出生年，使用游戏模拟年龄；' : '') +
    '按 ' + year + ' 赛季年末计龄。' + (detailed?' ≤21岁成长期，22–26岁巅峰期，27岁起衰退期。':'');
  return <span className="mx-age" title={note} data-testid="market-player-age" data-age={age}
    data-simulated={simulatedAge}>{simulatedAge?'模拟 ':''}{age}岁{detailed?' · '+ageStage(age):''}</span>;
}
