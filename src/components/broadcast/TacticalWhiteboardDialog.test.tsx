import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { TEAMS_BY_ID } from '../../data';
import { MatchSimulator } from '../../engine/SimulationLoop';
import { useCareerStore } from '../../store/useCareerStore';
import type { TacticalPlaybook } from '../../types';
import { TacticalWhiteboardDialog } from './TacticalWhiteboardDialog';

const game = () => new MatchSimulator({
  matchId: 'whiteboard-storage', teamA: TEAMS_BY_ID.xlg!, teamB: TEAMS_BY_ID.edg!,
  bestOf: 3, mapOrder: ['haven', 'bind', 'lotus'],
});

it('暂停画板只显示己方、明确下回合，不把异图/异侧的战术本当成可套模板', () => {
  const sim = game();
  sim.skipBuyPhase();
  expect(sim.requestTacticalTimeout('A')).toBe(true);
  const p = sim.getWhiteboard()!.players[0]!;
  const entry: TacticalPlaybook = {
    id: 'same', name: '同图同侧', mapId: 'haven', side: 'Attack', description: '', waypoints: [], preferredAgents: [],
    whiteboard: [{ playerId: p.playerId, agentId: p.agentId, route: [], marks: [], watch: { x: 355, y: 128 } }],
  };
  const html = renderToStaticMarkup(<TacticalWhiteboardDialog board={sim.getWhiteboard()!} map={sim.getSnapshot().map}
    playbooks={[entry, { ...entry, id: 'other-map', name: '异图', mapId: 'bind' },
      { ...entry, id: 'other-side', name: '异侧', side: 'Defense' }]}
    onSave={() => entry} onApply={() => null} onDismiss={() => {}}/>);
  expect(html.match(/data-testid="whiteboard-player-xlg-/g)).toHaveLength(5);
  expect(html).not.toContain('whiteboard-player-edg-');
  expect(html).toContain('只为下一回合排练');
  expect(html).toContain('assets/maps/haven.png');
  expect(html).toContain('同图同侧');
  expect(html).not.toMatch(/异图|异侧/);
});

it('独立生涯存档真实往返可复用具名画板与原有的普通战术', async () => {
  const slot = 'test-only-whiteboard-playbooks';
  const store = useCareerStore.getState();
  store.startNewCareer('xlg', slot);
  try {
    const sim = game();
    const p = sim.getWhiteboard()!.players[0]!;
    const common = { mapId: 'haven', side: 'Attack', description: '', waypoints: [], preferredAgents: [] } as const;
    const entries = { ...common, waypoints: [], preferredAgents: [] };
    const old = store.savePlaybook({ ...entries, name: '普通战术', targetSite: 'A' });
    const paint = store.savePlaybook({ ...entries, name: 'A 点接防',
      whiteboard: [{ playerId: p.playerId, agentId: p.agentId, route: [], marks: [], watch: { x: 355, y: 128 } }],
    });
    await store.saveCurrentCareer();
    store.resetStore();
    expect(useCareerStore.getState().customPlaybooks).toHaveLength(0);
    expect(await useCareerStore.getState().loadCareerFromSlot(slot)).toBe(true);
    const loaded = useCareerStore.getState().customPlaybooks;
    expect(loaded).toEqual([paint, old]);
    expect(sim.applyPlaybook('A', loaded[0]!)).toBeNull();
    expect(sim.getWhiteboard()!.orders).toEqual(paint.whiteboard);
    expect(sim.applyPlaybook('A', loaded[1]!)).toBeNull();
    expect(sim.getSnapshot().teamTactic).toBe('EXECUTE_A');
  } finally {
    await useCareerStore.getState().deleteSaveSlot(slot);
    useCareerStore.getState().resetStore();
  }
});
