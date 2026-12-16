import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, expect, it, vi } from 'vitest';
import { useCareerStore } from '../../store/useCareerStore';
import { YouthAcademy } from './YouthAcademy';

vi.mock('../../store/useCareerStore', async importOriginal => {
  const mod = await importOriginal<typeof import('../../store/useCareerStore')>();
  type State = ReturnType<typeof mod.useCareerStore.getState>;
  const read = (selector?: (s: State) => unknown) =>
    selector ? selector(mod.useCareerStore.getState()) : mod.useCareerStore.getState();
  return { ...mod, useCareerStore: Object.assign(read, mod.useCareerStore) };
});

afterEach(() => useCareerStore.getState().resetStore());

it('青训营按去重的正式名单显示满员说明，包括旧档青训替补', () => {
  const { getState, setState } = useCareerStore;
  getState().startNewCareer('xlg', 'qa-v310-registration');
  const { teams, youthAcademy } = getState();
  const home = teams.xlg!;
  const [first, second] = teams.edg!.roster.slice(0, 2).map(p => ({ ...p, teamId: home.id }));
  const view = () => renderToStaticMarkup(<YouthAcademy />);
  const cap = 'academy-registration-cap';
  setState({ teams: { ...teams, [home.id]: { ...home, reserves: [first!] } },
    youthAcademy: { ...youthAcademy, reserves: [{ player: first! }] } });
  expect(view()).not.toContain(cap);
  setState({ youthAcademy: { ...youthAcademy, reserves: [{ player: second! }] } });
  expect(view()).toContain(cap);
  expect(view()).toContain('最多注册 7 人（5 首发 + 2 替补）');
});
