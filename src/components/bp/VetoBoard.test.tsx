import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { TEAMS_BY_ID } from '../../data';
import { createInitialBPVetoState } from '../../engine/BPEngine';
import { VetoBoard, mapComparisons } from './VetoBoard';

function fixture() {
  const teamA = TEAMS_BY_ID.xlg!;
  const teamB = TEAMS_BY_ID.edg!;
  return createInitialBPVetoState({
    bestOf: 3,
    teamA: { ...teamA, mapMastery: { ...teamA.mapMastery, bind: 75, lotus: 50, ascent: 99 } },
    teamB: { ...teamB, mapMastery: { ...teamB.mapMastery, bind: 60, lotus: 80, ascent: 1 } },
  });
}

describe('赛前地图对比', () => {
  it('始终从执教方计算差值，排序不改图池或引擎候选，缺值不当零', () => {
    const veto = fixture();
    delete veto.teamA.mapMastery.icebox; // Partial legacy roster.
    const original = [...veto.availableMaps];
    const pool = Object.freeze(['icebox', 'lotus', 'bind'] as const);
    expect(mapComparisons(veto, pool, 'advantage').map(row => [row.id, row.gap])).toEqual([
      ['bind', 15], ['lotus', -30], ['icebox', undefined],
    ]);
    expect(mapComparisons({ ...veto, userSide: 'B' }, pool, 'risk')[0]).toMatchObject({
      id: 'bind', gap: -15, a: 60, b: 75,
    });
    expect(mapComparisons(veto, pool, 'pool').map(row => row.id)).toEqual(pool);
    expect(veto.availableMaps).toEqual(original);
  });

  it('仅在赛程明确使用该图的历史池中比较下架图', () => {
    const veto = fixture();
    expect(mapComparisons(veto, undefined, 'advantage').at(-1)).toMatchObject({
      id: 'ascent', retired: true, gap: undefined,
    });
    expect(mapComparisons(veto, ['ascent', 'bind'], 'advantage')[0]).toMatchObject({
      id: 'ascent', retired: false, gap: 98,
    });
  });

  it('已接入实况地图显示真实蓝图，不给等待方提供可操作的禁选入口', () => {
    const veto = { ...fixture(), userSide: 'B' as const, availableMaps: ['icebox' as const] };
    const html = renderToStaticMarkup(<VetoBoard veto={veto} mapPool={['icebox']}
      matchId="ui-compare" games={[]} isCareerMatch={false} onChoose={() => {}} />);
    expect(html).not.toContain('仅比分模拟');
    expect(html).not.toContain('阵容不生效');
    expect(html).toContain('icebox.png');
    expect(html).toContain('2 包点');
    expect(html).toMatch(/<button[^>]*disabled[^>]*data-testid="bp-map-action-icebox"/);
  });
});
