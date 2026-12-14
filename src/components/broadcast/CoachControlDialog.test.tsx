import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { TEAMS_BY_ID } from '../../data';
import { MatchSimulator } from '../../engine/SimulationLoop';
import { CoachControlDialog, openingPresetKey } from './CoachControlDialog';

it('接管面板只列己方五人，预设分队伍、地图、攻守，不分回合号', () => {
  const sim = new MatchSimulator({ matchId: 'coach-ui', teamA: TEAMS_BY_ID.xlg!,
    teamB: TEAMS_BY_ID.edg!, bestOf: 3, mapOrder: ['haven', 'bind', 'lotus'] });
  const board = sim.getCoachBoard()!;
  const snapshot = sim.getSnapshot();
  const html = renderToStaticMarkup(<CoachControlDialog board={board} map={snapshot.map}
    teamId="xlg" onApply={() => false} onDismiss={() => {}}/>);
  expect(html.match(/data-testid="coach-player-xlg-/g)).toHaveLength(5);
  expect(html).not.toContain('coach-player-edg-');
  expect(html).toContain('assets/maps/haven.png');
  expect(html).toContain('看 A 大');
  const key = openingPresetKey('xlg', board);
  expect(openingPresetKey('xlg', { ...board, roundNumber: 25 })).toBe(key);
  expect(openingPresetKey('xlg', { ...board, mapId: 'bind' })).not.toBe(key);
  expect(openingPresetKey('xlg', { ...board, attacking: false })).not.toBe(key);
  expect(openingPresetKey('edg', board)).not.toBe(key);
});
