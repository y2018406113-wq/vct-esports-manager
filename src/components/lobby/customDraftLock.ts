import type { CareerState } from '../../store/useCareerStore';
import { transferWindow } from '../../store/transferWindow';

// A roster lock blocks direct creation into a starting seat, not the free-agent route.
export function customStarterLock(state: CareerState): string {
  if (!state.activeSlotId || !state.userTeamId) return '请先选队开档，再注册自创选手。';
  if (state.activeLiveMatch || state.preparation) return '备战或比赛尚未结束，暂不能注册或投入自由市场。';
  if (state.transferMarket.loan) return '短租到期前不可更换首发，仍可投入自由市场。';
  const window = transferWindow(state);
  return window.open ? '' : '名单锁定期，自创选手不能直接加入我队。可先投入自由市场，按自由身注册。下次开窗：' + window.next + '。';
}
