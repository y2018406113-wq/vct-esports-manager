import { ArrowRightLeft } from 'lucide-react';
import { useRef, useState } from 'react';
import { CustomMark } from './PlayerWorkshop';
import { YouthAcademy } from './YouthAcademy';
import { CustomPlayerPanel } from './CustomPlayerPanel';
import { ImportSlots, RegionBadge } from './PlayerRegion';
import { useCoachDialog } from './useCoachDialog';
import { TransferDesk } from './TransferDesk';
import { AGENTS_BY_ID, REGION_IDS, TRAIT_DEFINITIONS } from '../../data';
import { getPlayerTraits } from '../../engine/TraitModifiers';
import { liveMatchScope, useCareerStore } from '../../store';
import { isImport, MAX_IMPORTS } from '../../store/playerRegions';
import { playerResidency } from '../../data/residency';
import type { Player, Team } from '../../types';
import { isCurrentTrade, previewTrade, tradeCandidates, tradePartners, type MarketRegion, type TradePreview } from './transferPreview';

export const playerRoleLabel = { Duelist: '决斗', Initiator: '先锋', Controller: '控场', Sentinel: '哨位', Flex: '自由人' };
const money = new Intl.NumberFormat('zh-CN');
const selectStyle = 'mt-2 block min-h-11 w-full rounded-control border border-rule bg-raised px-3 text-body font-semibold text-ink disabled:cursor-not-allowed disabled:opacity-60';
const dimensions = { aim: '枪法', gameSense: '意识', clutch: '残局', utility: '道具', composure: '抗压' } as const;

function profile(player: Player) {
  return `${player.handle} · ${playerRoleLabel[player.role]}${player.isIgl ? ' / 指挥经验' : ''} · ${player.rating}`;
}

function optionLabel(player: Player, team: Team) {
  const region = playerResidency(player);
  return `${profile(player)} · ${isImport(player, team) ? '外援 ' : ''}${region ?? '赛区待核'}`;
}

function traits(player: Player) {
  return getPlayerTraits(player).map(id => TRAIT_DEFINITIONS[id].name).join('、') || '特质未标注';
}

function Candidates({ offers, targetId, onPick }: {
  offers: TradePreview[];
  targetId: string;
  onPick: (offer: TradePreview) => void;
}) {
  const [sameRole, setSameRole] = useState(false);
  const [withIgl, setWithIgl] = useState(false);
  const [lowFee, setLowFee] = useState(false);
  const [page, setPage] = useState(0);
  const matches = offers.filter(o => (!sameRole || o.target.role === o.outgoing.role) && (!withIgl || o.home.nextIgl.iglPlayer));
  if (lowFee) matches.sort((a, b) => a.fee - b.fee);
  const pages = Math.ceil(matches.length / 3);
  const current = page < pages ? page : 0;

  return (
    <section aria-label="候选比较" className="mt-4 border-t border-line pt-2">
      <div className="mb-2 flex flex-wrap items-center gap-x-2">
        <strong className="mr-auto text-ink">预算内候选 · {matches.length} 人</strong>
        <label className="flex min-h-11 items-center gap-1"><input type="checkbox" checked={sameRole} onChange={() => { setSameRole(!sameRole); setPage(0); }} />同位置</label>
        <label className="flex min-h-11 items-center gap-1"><input type="checkbox" checked={withIgl} onChange={() => { setWithIgl(!withIgl); setPage(0); }} />换后保留指挥或有指挥经验</label>
        <select aria-label="候选排序" className="min-h-11 bg-panel text-copy" value={lowFee ? 'fee' : 'rating'} onChange={e => { setLowFee(e.target.value === 'fee'); setPage(0); }}>
          <option value="rating">评分从高到低</option><option value="fee">补差从低到高</option>
        </select>
        {pages > 1 && <button type="button" className="circuit-link min-h-11" onClick={() => setPage((current + 1) % pages)}>换一组 {current + 1}/{pages}</button>}
      </div>
      {!matches.length && <p className="text-warn">{offers.length ? '没有符合条件的首发，请调整筛选。' : '当前筛选下没有预算内的首发可交换。'}</p>}
      <div className="grid gap-2 md:grid-cols-3">
        {matches.slice(current * 3, current * 3 + 3).map(o => (
          <button key={o.target.id} type="button" aria-pressed={targetId === o.target.id} onClick={() => onPick(o)}
            className="trade-choice wrap-anywhere rounded-board border border-rule bg-raised px-3 py-2 text-left hover:bg-hover aria-pressed:border-good">
            <span className="flex flex-wrap justify-between gap-x-2"><strong className="text-ink">{profile(o.target)} <CustomMark id={o.target.id} /></strong><span className="text-good">{targetId === o.target.id ? '已带入' : '带入预览'}</span></span>
            <span className="flex flex-wrap items-center gap-x-2">
              <RegionBadge player={o.target} team={o.home.team} showLocal />
              <span className={o.limitError ? 'text-warn' : 'text-copy'}>签后外援 {o.home.nextImports}/{MAX_IMPORTS}</span>
              {o.limitError && <span className="text-warn">{o.home.limitError ? '我方' : '对方'}暂不可签</span>}
            </span>
            <span className="block text-muted">{o.away.team.shortName} · {o.away.team.region} · 补差 {money.format(o.fee)} · {traits(o.home.incoming)}</span>
            <span className={o.home.lostRole || !o.home.nextIgl.iglPlayer ? 'text-warn' : 'text-copy'}>
              指挥 {o.home.successor.iglPlayer?.handle ?? '待定'} · {positionChange(o.home)}
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}

type Side = TradePreview['home'];

function positionChange(side: Side) {
  return [side.lostRole && `失去唯一${playerRoleLabel[side.lostRole]}`, side.addedRole && `补入${playerRoleLabel[side.addedRole]}`]
    .filter(Boolean).join(' · ') || '位置覆盖不变';
}

function command(igl: Side['igl']) {
  return `${igl.iglPlayer?.handle ?? '空缺，默认'} ${igl.reading}/${igl.calling}`;
}

function Lineup({ side }: { side: Side }) {
  return (
    <div className="space-y-1">
      <p className="font-bold text-ink">{side.team.shortName} 首发均分 {side.average.toFixed(1)} → {side.nextAverage.toFixed(1)}</p>
      <p className={side.limitError ? 'text-warn' : 'text-copy'}>外援 {side.imports}/{MAX_IMPORTS} → {side.nextImports}/{MAX_IMPORTS}</p>
      <p className={!side.nextIgl.iglPlayer ? 'text-warn' : ''}>指挥（阅读/战术） {command(side.igl)} → {command(side.successor)}</p>
      {side.igl.iglPlayer?.id !== side.successor.iglPlayer?.id &&
        <p className="text-warn">原指挥离开首发，{side.successor.iglPlayer?.handle} 将顺位接任。</p>}
      <p className={side.lostRole ? 'text-warn' : ''}>{positionChange(side)}</p>
      <p className="text-muted">换后首发 · {side.after.roster.map(p => isImport(p, side.after) ? `${p.handle}（外援）` : p.handle).join(' / ')}</p>
    </div>
  );
}

function Consequences({ offer }: { offer: TradePreview }) {
  const { home, morale, nextMorale, nextPlayer } = offer;
  return <>
    <Lineup side={home} />
    <p className="mt-2 border-t border-line pt-2 text-warn">更衣室氛围 {morale?.chemistry ?? '未知'} → {nextMorale.chemistry} · 阵容稳定 {morale?.lineupMatches ?? '未知'} → {nextMorale.lineupMatches} 场</p>
    <p className="mt-1 text-muted">全队更衣室重置，士气回到 {nextPlayer.morale}，状态回到 {nextPlayer.form}，连胜连败与近期表现清空。</p>
  </>;
}

function Preview({ offer }: { offer: TradePreview }) {
  const { outgoing, home, away } = offer;
  return (
    <section aria-label="交换推演" className="trade-preview wrap-anywhere mt-4 grid gap-4 border-t border-line pt-4 lg:grid-cols-2">
      <div className="trade-impact lg:col-span-2">
        <div><span>补差 · 游戏币</span><strong>{money.format(offer.fee)}</strong></div>
        <div data-risk={offer.remaining < 0}>
          <span>{offer.remaining < 0 ? '预算缺口' : '交易后余额'}</span>
          <strong>{money.format(Math.abs(offer.remaining))}</strong>
        </div>
        <div data-risk={!home.nextIgl.iglPlayer}>
          <span>换后指挥</span>
          <strong>{home.successor.iglPlayer?.handle ?? '待定'}</strong>
        </div>
        <div data-risk={Boolean(home.lostRole)}>
          <span>位置覆盖</span><strong>{positionChange(home)}</strong>
        </div>
      </div>
      <div>
        <h3 className="mb-2 font-bold text-ink">{profile(outgoing)} → {profile(home.incoming)}</h3>
        <div className="trade-dimensions grid grid-cols-5 rounded-board bg-void py-2 text-center">
          {(Object.keys(dimensions) as (keyof typeof dimensions)[]).map(k => (
            <div key={k}><div className="text-caption text-muted">{dimensions[k]}</div>
              <span>{outgoing[k]}→<strong className={home.incoming[k] > outgoing[k] ? 'text-good' : home.incoming[k] < outgoing[k] ? 'text-warn' : ''}>{home.incoming[k]}</strong></span>
            </div>
          ))}
        </div>
        {[outgoing, home.incoming].map(p => <p key={p.id} className="mt-2">
          <strong>{p.handle}</strong> <RegionBadge player={p} team={home.team} showLocal /> <CustomMark id={p.id} /> · {traits(p)}<br />
          <span className="text-muted">擅长 {p.agentPool.map(id => AGENTS_BY_ID[id]?.nameZh ?? id).join('、') || '未标注'}</span>
        </p>)}
      </div>
      <div>
        <Consequences offer={offer} />
        <details className="mt-1">
          <summary className="min-h-11 cursor-pointer py-3 text-info">查看 {away.team.shortName} 的阵容变化</summary>
          <Lineup side={away} />
          <p className="mt-1 text-muted">对方更衣室没有可核实的记录。</p>
        </details>
      </div>
    </section>
  );
}

function Price({ offer }: { offer: TradePreview }) {
  return <div className="wrap-anywhere">
    <strong className="text-ink">参考估值 · {offer.outgoing.handle} 换入 {offer.away.team.shortName} 的 {offer.target.handle} · 补差 {money.format(offer.fee)}，最终以谈判金额为准</strong>
    {offer.limitError && <p role="alert" className="mt-1 font-semibold text-warn">{offer.limitError}</p>}
    <p>{offer.remaining < 0 ? <span className="text-warn">余额不足，还差 {money.format(-offer.remaining)}</span> :
      <>预算 {money.format(offer.balance)} → {money.format(offer.remaining)}</>}</p>
  </div>;
}

function ConfirmTrade({ quote, onClose }: { quote: TradePreview; onClose: (result?: boolean) => void }) {
  const dialog = useCoachDialog();
  const current = useCareerStore(s => isCurrentTrade(s, quote));

  function confirm() {
    if (!dialog.current?.open) return;
    dialog.current.close();
    const state = useCareerStore.getState();
    onClose(isCurrentTrade(state, quote) && state.negotiateTransfer({
      type: 'start', kind: 'swap', outgoingId: quote.outgoing.id, sellerId: quote.away.team.id, targetId: quote.target.id,
    }).ok);
  }

  return (
    <dialog ref={dialog} aria-label="确认交换" onCancel={() => onClose()}
      className="wrap-anywhere fixed inset-0 m-auto max-h-[85dvh] w-[min(30rem,calc(100%-2rem))] overflow-y-auto rounded-board border border-rule bg-panel p-5 text-body text-copy backdrop:bg-black/75">
      <h3 className="mb-3 text-lg font-bold text-ink">核对拟交换首发，进入谈判后另议金额</h3>
      <Price offer={quote} />
      <div className="my-3 border-t border-line pt-3"><Consequences offer={quote} /></div>
      {!current && <p role="alert" className="mb-2 text-warn">报价已过期，请返回重新核对。</p>}
      <div className="flex flex-wrap justify-between gap-2">
        <button type="button" className="circuit-link min-h-11" data-dialog-start onClick={() => onClose()}>取消</button>
        <button type="button" className="circuit-cta min-h-11 px-4" disabled={!current} onClick={e => { if (e.detail < 2) confirm(); }}>进入互换谈判</button>
      </div>
    </dialog>
  );
}

export function TransferMarketPanel({ defaultOpen = false }: { defaultOpen?: boolean }) {
  const scope = useCareerStore(liveMatchScope);
  return <><Market key={scope} defaultOpen={defaultOpen} /><YouthAcademy /></>;
}

function Market({ defaultOpen }: { defaultOpen: boolean }) {
  const state = useCareerStore();
  const { userTeamId, teams, clubFinance, activeLiveMatch } = state;
  const [open, setOpen] = useState(defaultOpen);
  const outgoingSelect = useRef<HTMLSelectElement>(null);
  const preview = useRef<HTMLDivElement>(null);
  const pick = useRef<HTMLElement | null>(null);
  const [outgoingId, setOutgoing] = useState('');
  const [region, setRegion] = useState<MarketRegion>('ALL');
  const [partnerId, setPartner] = useState('');
  const [targetId, setTarget] = useState('');
  const [notice, setNotice] = useState('');
  const [quote, setQuote] = useState<TradePreview | null>(null);

  const team = userTeamId ? teams[userTeamId] : undefined;
  if (!team) return null;
  const partners = tradePartners(state, region);
  const partner = partners.find(t => t.id === partnerId);
  const outgoing = team.roster.find(p => p.id === outgoingId);
  const offer = previewTrade(state, outgoingId, partnerId, targetId);
  const trades = clubFinance.ledger.filter(e => e.category === 'TRANSFER').slice(-5).reverse();
  const blocked = !!activeLiveMatch || !!state.preparation || !!state.transferMarket.loan || !partners.length;

  function closeQuote(result?: boolean) {
    setQuote(null);
    if (result === undefined) return;
    setNotice(result ? '' : '未能发起谈判，请核对阵容、余额与冷却状态。');
    setOutgoing(''); setTarget('');
    requestAnimationFrame(() => outgoingSelect.current?.focus());
  }

  return (
    <div className="trade-panel circuit-panel px-4 py-2 text-body text-copy tabular-nums sm:px-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex flex-wrap items-center gap-2 text-base font-bold text-ink"><ArrowRightLeft className="size-4 text-muted" />转会市场 <span className="text-caption text-muted">{team.region} · <ImportSlots team={team} /></span></h2>
        <div className="flex flex-wrap items-center gap-2">
          {!!state.transferMarket.inbox.length && <span className="font-bold text-warn">收到报价 {state.transferMarket.inbox.length}</span>}
          <CustomPlayerPanel />
          {!defaultOpen && <span>转会余额 {money.format(clubFinance.balance)} 游戏币</span>}
          <button type="button" className="circuit-link trade-toggle min-h-11 px-3" aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? '收起' : '展开交易'}
          </button>
        </div>
      </div>
      {open && <>
        <p className="border-t border-line pt-3 leading-6 text-muted">选择要替下的首发，再选择转会或免签。首发保持五人，按国家/地区归属计算外援（含替补），每队最多 {MAX_IMPORTS} 名。下方互换估值不含薪资，最终以谈判为准。</p>
        <div role="group" aria-label="交易俱乐部赛区" className="my-3 flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-caption text-muted">俱乐部赛区</span>
          {(['ALL', ...REGION_IDS] as const).map(id => (
            <button key={id} type="button" aria-pressed={region === id}
              className="min-h-11 rounded-control border border-rule px-3 font-semibold hover:bg-hover aria-pressed:border-good aria-pressed:bg-good/10 aria-pressed:text-good"
              onClick={() => {
                if (id === region) return;
                setRegion(id); setPartner(''); setTarget(''); setNotice('');
              }}>{id === 'ALL' ? '全部' : id}</button>
          ))}
        </div>
        {(activeLiveMatch || !partners.length) && <p className="my-2 text-warn">{activeLiveMatch ? '当前有一场对局进行中，结束后再交易。' : '该赛区暂无俱乐部可交换，请切换赛区。'}</p>}
        <fieldset disabled={blocked} className="grid min-w-0 gap-3 text-caption font-semibold sm:grid-cols-3" onChange={() => setNotice('')}>
          <label className="min-w-0">替下首发<select ref={outgoingSelect} className={selectStyle} value={outgoingId} onChange={e => setOutgoing(e.target.value)}>
            <option value="">选择本队选手</option>{team.roster.map(p => <option key={p.id} value={p.id}>{optionLabel(p, team)}</option>)}
          </select></label>
          <label className="min-w-0">交易俱乐部<select className={selectStyle} value={partnerId} onChange={e => { setPartner(e.target.value); setTarget(''); }}>
            <option value="">选择俱乐部</option>{partners.map(t => <option key={t.id} value={t.id}>{t.shortName} · {t.region}</option>)}
          </select></label>
          <label className="min-w-0">引进选手<select className={selectStyle} value={targetId} disabled={!partner} onChange={e => setTarget(e.target.value)}>
            <option value="">选择目标选手</option>{partner?.roster.map(p => <option key={p.id} value={p.id}>{optionLabel(p, team)}</option>)}
          </select></label>
        </fieldset>
        <TransferDesk outgoing={outgoing} partner={partner} target={partner?.roster.find(p => p.id === targetId)}
          onSettlement={() => { setOutgoing(''); setTarget(''); setNotice(''); }} />
        {!blocked && outgoing && <Candidates key={`${outgoing.id}:${region}`} offers={tradeCandidates(state, outgoingId, region)} targetId={targetId}
          onPick={o => {
            pick.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
            setPartner(o.away.team.id);
            setTarget(o.target.id);
            requestAnimationFrame(() => {
              preview.current?.focus({ preventScroll: true });
              preview.current?.scrollIntoView({ block: 'start' });
            });
          }} />}
        {!blocked && ((outgoingId && !outgoing) || (targetId && !partner?.roster.some(p => p.id === targetId))) &&
          <p className="mt-3 text-warn">首发已变动，请重新选择。</p>}
        {offer && !blocked && <div tabIndex={-1} ref={preview}>
          <Preview offer={offer} />
          <div className="my-3 flex flex-wrap items-center justify-between gap-3 border-t border-rule pt-3">
            <Price offer={offer} />
            <div className="trade-review-actions">
              <button type="button" className="circuit-link" onClick={() => {
                const target = pick.current?.isConnected ? pick.current : outgoingSelect.current;
                target?.focus({ preventScroll: true });
                target?.scrollIntoView({ block: 'center' });
              }}>重新挑选</button>
              <button type="button" className="circuit-cta min-h-11 px-5" disabled={offer.remaining < 0 || !!offer.limitError} onClick={() => setQuote(offer)}>核对交易</button>
            </div>
          </div>
        </div>}
        {quote && <ConfirmTrade quote={quote} onClose={closeQuote} />}
        <p className="my-3 empty:hidden" role="status">{notice}</p>
        {trades.length > 0 && <ul className="my-3 divide-y divide-line border-t border-line text-muted">{trades.map(t => <li key={t.id} className="wrap-anywhere py-2">{t.note} · {t.amount > 0 ? '收入' : '支出'} {money.format(Math.abs(t.amount))}</li>)}</ul>}
      </>}
    </div>
  );
}
