import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DynastyOffseason } from './DynastyOffseason';
import { OpenMarket } from './manager/MarketEntry';
import { parseSaveTransfer } from '../../store/saveTransfer';
import { salePlan } from '../../store/transferEngine';
import { transferWindow } from '../../store/transferWindow';
import { createSnapshotFromState, restoreHistorical, useCareerStore } from '../../store/useCareerStore';

// Zustand's server snapshot is the initial lobby. Supply the real test career to SSR.
vi.mock('../../store/useCareerStore', async importOriginal => {
  const mod = await importOriginal<typeof import('../../store/useCareerStore')>();
  type State = ReturnType<typeof mod.useCareerStore.getState>;
  const read = (selector?: (s: State) => unknown) =>
    selector ? selector(mod.useCareerStore.getState()) : mod.useCareerStore.getState();
  return { ...mod, useCareerStore: Object.assign(read, mod.useCareerStore) };
});

const get = useCareerStore.getState;
afterEach(() => get().resetStore());

function nextOffseason() {
  get().startNewCareer('hist-2024:edg','hist-2024:edg:career:offseason-guard');
  useCareerStore.setState({phase:'COMPLETED'});
  expect(get().openDynastyOffseason()).toBe(true);
  return get();
}

describe('dynasty start and opening budget safeguards', () => {
  it.each([
    ['hist-2024:edg', 2024],
    ['hist-2025:edg', 2025],
    ['edg', 2026],
  ] as const)('uses the selected season in the opening budget for %s', (team, year) => {
    get().startNewCareer(team);
    expect(get().clubFinance.ledger[0]).toMatchObject({
      id:'init-sponsor', category:'SPONSOR', amount:get().teams[team]!.budget,
      note: year + ' VCT 联赛席位与主赞助商启动预算',
    });
    expect(get().clubFinance.balance).toBe(get().clubFinance.ledger[0]!.amount);
  });

  it('does not rewrite finances or require migration of the older offseason phase', async () => {
    const live = nextOffseason();
    const fresh = createSnapshotFromState(live)!;
    const legacy = structuredClone(fresh);
    legacy.phase = 'STAGE_1_REGULAR';
    legacy.clubFinance.ledger[0]!.note = '2026 VCT 联赛席位与主赞助商启动预算';
    legacy.clubFinance.ledger.push({
      id:'ordinary-sponsor', date:fresh.updatedAt, category:'SPONSOR', amount:150,
      note:'2026 VCT 联赛席位与主赞助商启动预算',
    });
    legacy.clubFinance.balance += 150;
    expect(fresh.seasonYear).toBe(2025);
    expect(fresh.phase).toBe('OFFSEASON');
    expect(transferWindow(live)).toMatchObject({key:'2025:before-season',open:true});
    expect(await parseSaveTransfer(JSON.stringify(fresh))).toEqual(JSON.parse(JSON.stringify(fresh)));
    const restored = restoreHistorical(legacy)!;
    expect(restored.phase).toBe(legacy.phase);
    expect(restored.historical?.dynasty).toEqual({openingYear:2024,offseason:true});
    expect(restored.clubFinance.ledger[0]).toEqual(fresh.clubFinance.ledger[0]);
    expect(restored.clubFinance.ledger[1]).toEqual(legacy.clubFinance.ledger[1]);
    expect(restored.clubFinance.balance).toBe(legacy.clubFinance.balance);
    expect(legacy.clubFinance.ledger[0]!.note).toMatch(/^2026/);
    expect(transferWindow({...restored,transferMarket:live.transferMarket}).key).toBe('2025:before-season');
    expect(get().completeDynastyOffseason()).toBe(true);
    expect(get().phase).toBe('KICKOFF');
    expect(get().historical?.dynasty?.offseason).toBe(false);
  });

  it('blocks both UI and direct starts after a real cash-only sale, before any window or save mutation', () => {
    const offseason = nextOffseason();
    const home = offseason.teams[offseason.userTeamId!]!;
    const sale = home.roster.flatMap(p =>
      Object.keys(offseason.teams).map(id=>salePlan(offseason,p.id,id))).find(Boolean);
    if (!sale) throw Error('test career must have a viable buyer');
    expect(get().negotiateTransfer({
      type:'sell',serial:offseason.transferMarket.serial,playerId:sale.player.id,buyerId:sale.buyer.id,cash:sale.ceiling,
    }).ok).toBe(true);
    const before = get();
    expect(before.teams[home.id]!.roster).toHaveLength(4);
    expect(before.phase).toBe('OFFSEASON');
    expect(before.historical?.dynasty?.offseason).toBe(true);
    expect(transferWindow(before).open).toBe(true);
    const html = renderToStaticMarkup(<OpenMarket.Provider value={() => {}}>
      <DynastyOffseason onInspect={() => {}}/>
    </OpenMarket.Provider>);
    expect(html).toContain('首发仅 4/5 人');
    expect(html).toContain('前往管理中心补齐首发');
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>开始 2025 赛季<\/button>/);
    expect(get().completeDynastyOffseason()).toBe(false);
    expect(get()).toBe(before);
    expect(get().getNextUserMatch()).toBeNull();
  });
});
