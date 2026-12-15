import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useCareerStore } from '../../store/useCareerStore';
import { TransferMarketPanel } from './TransferMarket';
import { TransferDesk } from './TransferDesk';

// Server rendering must see the live fixture, not Zustand's initial empty lobby snapshot.
vi.mock('../../store/useCareerStore', async importOriginal => {
  const mod = await importOriginal<typeof import('../../store/useCareerStore')>();
  type State = ReturnType<typeof mod.useCareerStore.getState>;
  const read = (select?: (s: State) => unknown) =>
    select ? select(mod.useCareerStore.getState()) : mod.useCareerStore.getState();
  return { ...mod, useCareerStore: Object.assign(read, mod.useCareerStore) };
});

const get = useCareerStore.getState;
const panel = () => renderToStaticMarkup(<TransferMarketPanel defaultOpen />);
beforeEach(() => { get().startNewCareer('xlg', 'fifa-desk-014'); });
afterEach(() => get().resetStore());

it('renders all paths, the club counter and the up-front cost of a personal contract from store state', () => {
  const partner = get().teams.edg!, outgoing = get().teams.xlg!.roster[0]!, target = partner.roster[1]!;
  const desk = renderToStaticMarkup(<TransferDesk outgoing={outgoing} target={target} partner={partner} onSettlement={() => {}} />);
  for (const label of ['纯现金', '互换 + 现金', '支付违约金', '短租 3 场', '自由人免签']) expect(desk).toContain(label);
  const send = get().negotiateTransfer;
  expect(send({type:'start',kind:'cash',targetId:partner.roster[0]!.id,sellerId:partner.id}).message).toContain('3 名外援');
  expect(get().transferMarket.talk).toBeNull();
  expect(send({ type: 'start', kind: 'cash', targetId: target.id, outgoingId: outgoing.id, sellerId: partner.id }).ok).toBe(true);
  const { id, asking } = get().transferMarket.talk!;
  expect(panel()).toContain('提交报价');
  expect(send({ type: 'club', id, cash: asking - 100, bonus: 0 }).ok).toBe(false);
  expect(panel()).toContain('▰▰▱');
  expect(send({ type: 'club', id, cash: asking, bonus: 0 }).ok).toBe(true);
  const terms = panel();
  expect(terms).not.toContain('确认签约并解约');
  for (const label of ['全期薪资','现有首发全部保留','定位承诺','确认签约']) expect(terms).toContain(label);
  expect(terms).not.toContain('提交报价');
  expect(send({ type: 'cancel', id }).message).toContain('冷却');
  expect(panel()).not.toContain('确认签约');
});

it('exposes actionable, attributed inbox bids even when the market starts collapsed', () => {
  get().simulateCurrentStage(()=>.4);
  const bid = get().transferMarket.inbox[0]!;
  expect(renderToStaticMarkup(<TransferMarketPanel />)).toContain('收到报价');
  const html = panel();
  for (const label of ['赛季 ACS', '含模拟估算', '要求互换', '提交还价', '接受并转出', '拒绝']) expect(html).toContain(label);
  expect(get().negotiateTransfer({ type: 'reply', id: bid.id, action: 'reject' }).ok).toBe(true);
  expect(panel()).not.toContain('接受并转出');
});
