import { ArrowRightLeft } from 'lucide-react';
import { createContext, useContext } from 'react';
import { useCareerStore } from '../../../store';
import { pendingOffers } from './market';
import './entry.css';

export const OpenMarket = createContext<(() => void) | null>(null);

export function OfferCount({ count }: { count: number }) {
  return count ? <span className="market-count" aria-label={count + ' 份待处理报价'}>{count}</span> : null;
}

export function MarketEntry({ nav = false, current = false }: { nav?: boolean; current?: boolean }) {
  const open = useContext(OpenMarket);
  const count = useCareerStore(s => pendingOffers(s).length);
  if (!open) return null;
  return <button type="button" className="circuit-link market-entry" onClick={open}
    data-testid={nav ? 'nav-market' : 'career-market'} aria-current={current ? 'page' : undefined}>
    <ArrowRightLeft size={16} aria-hidden="true" /><span>转会市场</span><OfferCount count={count} />
  </button>;
}
