import { expect, it, vi } from 'vitest';
import { renderToStaticMarkup as render } from 'react-dom/server';
import { marketApiBase } from '../ultimate/marketApi';
import { initial } from '../ultimate/club';
import { commitEvolution, Lab } from '../ultimate/Honors';
import { resolveQuickChoice } from './broadcast/QuickBench';
import { ClutchOverlay, RoundBannerOverlay } from './broadcast/RoundAndClutchOverlays';
import { SeasonStats } from './reports/SeasonStats';
import { useCareerStore } from '../store';
import { weakerSide } from './lobby/ScrimPanel';

it('专项补练按攻守得分率判断短半场，持平不指定弱侧',()=>{
  const attack={teamA:9,teamB:3};
  expect(weakerSide({attack,defense:{teamA:4,teamB:0}})).toBe('attack');
  expect(weakerSide({attack,defense:{teamA:4,teamB:3}})).toBe('defense');
  expect(weakerSide({attack,defense:{teamA:3,teamB:1}})).toBeUndefined();
});

it('本地静态预览只使用离线市场',()=>{
  expect(marketApiBase({hostname:'127.0.0.1',port:'4312',protocol:'http:'})).toBeNull();
});

it('进化先预览，未确认及重复激活均不写档',()=>{
  const club={...initial(),owned:{Life:1}};
  const save=vi.fn((_club:ReturnType<typeof initial>)=>true);
  expect(render(<Lab c={club} save={save} team={()=>{}}/>)).toContain('预览');
  expect(commitEvolution(club,'Life',false,save)).toBe(false);
  expect(save).not.toHaveBeenCalled();
  expect(commitEvolution(club,'Life',true,save)).toBe(true);
  const next=save.mock.calls[0]![0];
  expect(next.evoTarget).toEqual('Life');
  expect(commitEvolution(next,'Life',true,save)).toBe(false);
  expect(save).toHaveBeenCalledTimes(1);
});

it.each([true,false])('取消从零重算只恢复原暂停状态 %s',paused=>{
  const sim={setPaused:vi.fn(),quickSettleMap:vi.fn(()=>true)};
  expect(resolveQuickChoice(sim,{paused,index:1},false)).toBe(false);
  expect(sim.setPaused).toHaveBeenCalledWith(paused);
  expect(sim.quickSettleMap).not.toHaveBeenCalled();
  expect(resolveQuickChoice(sim,{paused,index:1},true)).toBe(true);
  expect(sim.quickSettleMap).toHaveBeenCalledExactlyOnceWith(1);
});

it('2027 生涯打开 2026 年奖，榜单和颁奖同年且只读',()=>{
  const prior=useCareerStore.getState();
  try {
    useCareerStore.setState({seasonYear:2027});
    const before=useCareerStore.getState();
    const html=render(<SeasonStats awardYear={2026}/>);
    expect(html).toContain('2026 赛季 · ');
    expect(html).toMatch(/<option value="2026" selected="">2026 赛季/);
    expect(useCareerStore.getState()).toBe(before);
  } finally {useCareerStore.setState(prior,true);}
});

it('残局与回合提示退出后不保留读屏节点',()=>{
  const clutch={active:true,playerId:'a',playerHandle:'leaf',teamSide:'A' as const,enemyCount:2,vsLabel:'1V2'};
  expect(render(<ClutchOverlay clutchState={clutch}/>)).toContain('live-clutch-status');
  expect(render(<ClutchOverlay clutchState={{...clutch,active:false}}/>)).toBe('');
  expect(render(<ClutchOverlay clutchState={null}/>)).toBe('');
  expect(render(<RoundBannerOverlay banner={null}/>)).toBe('');
});
