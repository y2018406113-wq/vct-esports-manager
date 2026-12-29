import { Banknote, CircleDollarSign, Wallet, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CASH_RESERVE, DEFAULT_ANNUAL_UPKEEP, FINANCE_LABELS, fundingLines, PRIZES, settlementIncome, SHARES, vctPayroll } from '../../store/clubFinance';
import { CRISIS_REPUTATION_LOSS, isFinanceCrisis, MIN_RESCUE_BALANCE } from '../../store/financeCrisis';
import { useCareerStore } from '../../store';
import { reportKey } from '../../store/matchReports';
import type { FinanceEntry, MatchReport } from '../../types';
import { useCoachDialog } from './useCoachDialog';
import { advisor } from '../../store/smartAdvisor';
import { SeasonSponsor } from './SeasonSponsor';
import './club-finance.css';

const digits = new Intl.NumberFormat('zh-CN');
const amount = (value:number) => digits.format(value);
const signed = (value:number) => (value>0?'+':value<0?'−':'')+amount(Math.abs(value));
const dateFormat = new Intl.DateTimeFormat('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'});
const oldLabels:Record<FinanceEntry['category'],string> = {
  SPONSOR:'启动预算／赞助旧账', PRIZE:'赛事奖金', TRANSFER:'转会与合约收支（旧账）', SALARY:'全队薪资', UPKEEP:'俱乐部运营', SCRIM:'训练支出',
};
const columns=['冠军','亚军','季军','四强','5–6 名','7–8 名'];
type DisplayLine = Pick<FinanceEntry,'id'|'date'|'amount'|'kind'|'note'> & {label:string; receipt:FinanceEntry};

function balanceChange(row:FinanceEntry) {
  return Number.isSafeInteger(row.balanceBefore)
    ? amount(row.balanceBefore!)+' → '+amount(row.balanceBefore!+row.amount)
    : '余额未记录';
}

function FinanceRules({upkeep}:{upkeep:number}) {
  return <details className="finance-rules">
    <summary>赚钱途径与奖金标准</summary>
    <p>使用游戏币，金额是生涯模式的平衡设定，不是 VCT 真实奖金。赛果确认后即时到账；旧奖杯和回放不会重复发钱。</p>
    <p>常规赛每胜 <strong>{amount(PRIZES.regular)}</strong>；季后赛名次确定就结算，只发该赛事对应一档：</p>
    <div className="finance-ranks">
      <table aria-label="季后赛奖金标准"><thead><tr><th scope="col">赛事</th>{columns.map(p=><th key={p} scope="col">{p}</th>)}</tr></thead>
        <tbody>{(['regional','masters','champions'] as const).map((k,i)=><tr key={k}>
          <th scope="row">{['赛区','大师赛','全球冠军赛'][i]}</th>{columns.map((p,x)=>
            <td key={p}>{PRIZES[k][x]===undefined?'—':amount(PRIZES[k][x]!)}</td>)}
        </tr>)}</tbody>
      </table>
    </div>
    <p>全球冠军赛败者组首轮出局计第 7–8 名，小组赛出局不计入八强。</p>
    <p>无总决赛的启点赛按席位／名次发奖（{PRIZES.kickoffSeeds.map(amount).join('／')}），不会把头号种子当冠军。</p>
    <dl className="finance-income-rules">
      <div><dt>启点赛与两赛段结束</dt><dd>联盟固定 {amount(SHARES.stageLeague)}，赞助保底 {amount(SHARES.stageBase)}。
        阶段每胜 +{amount(SHARES.stageWin)}（最多 {SHARES.stageWinCap} 胜），常规赛和季后赛合计，启点赛单独计算。上站大师赛每胜 +{amount(SHARES.stageInternational)}（最多 {SHARES.stageIntlCap} 胜），赛区第一 +{amount(SHARES.stageFirst)}、其余前三 +{amount(SHARES.stagePodium)}。</dd></div>
      <div><dt>年度结束</dt><dd>联盟固定 {amount(SHARES.yearLeague)}，商业／周边保底 {amount(SHARES.yearBase)}。
        常规赛每胜 +{amount(SHARES.yearWin)}（最多 {SHARES.yearWinCap} 胜）、国际赛每胜 +{amount(SHARES.yearInternational)}（最多 {SHARES.yearIntlCap} 胜），全球冠军 +{amount(SHARES.yearWorldTitle)} 或大师赛冠军 +{amount(SHARES.yearMastersTitle)}，只取最高档。</dd></div>
    </dl>
    <p><strong>固定支出</strong> · 启点赛、第一赛段、第二赛段、年终各结算一次。按当期首发和替补的年薪、俱乐部全年维护费 {amount(Number.isSafeInteger(upkeep)&&upkeep>=0?upkeep:DEFAULT_ANNUAL_UPKEEP)} 各扣四分之一。已预付的合约和短租不重复扣薪；青训津贴按场另计。</p>
    <p>资金不足时可减免薪资、维护费和奢侈税，最多扣到 {amount(CASH_RESERVE)} 应急金；赞助违约金全额入账，可能造成赤字。出售球员可补充资金，已预扣的合约奖金不会再扣一次。</p>
    <p>下一季开局不足 {amount(MIN_RESCUE_BALANCE)} 时，母公司一次性补足至该金额，声望 −{CRISIS_REPUTATION_LOSS}，该赛季仅可签保底赞助。</p>
  </details>;
}

export function FinanceDialog({close}:{close:()=>void}) {
  const ref=useCoachDialog();
  const summary=useCareerStore(s=>s.clubFinance);
  const career=useCareerStore();
  const insight=useMemo(()=>!career.coachOffice.hidden?advisor(career,'finance'):undefined,[career]);
  const payroll=career.userTeamId?vctPayroll(career,career.userTeamId):undefined;
  const [filter,setFilter]=useState<'all'|'in'|'out'|'partner'>('all');
  const rows=useMemo(()=>(filter==='partner'
    ? summary.ledger.filter(row=>row.kind==='sponsorBase'||row.kind==='sponsorBonus'||row.kind==='sponsorPenalty'||row.kind==='crisisRescue')
    : summary.ledger.slice(-64)).reverse().flatMap<DisplayLine>(row=>{
    const parts=fundingLines(row);
    return parts.length?parts.map((p,i)=>({...p,receipt:row,id:row.id+':'+i,date:row.date,label:FINANCE_LABELS[p.kind]})):
      [{receipt:row,id:row.id,date:row.date,kind:undefined,amount:row.amount,note:row.note,label:oldLabels[row.category]}];
  }),[summary.ledger,filter]);
  const visible=filter==='partner'?rows:rows.filter(r=>filter==='all'||(filter==='in'?r.amount>0:r.amount<0));
  return <dialog ref={ref} className="finance-dialog" aria-labelledby="club-finance-title" onCancel={e=>{e.preventDefault();close();}}>
    <header className="finance-head">
      <div><p><Wallet size={15} aria-hidden="true"/>生涯管理 · 资金账本</p><h2 id="club-finance-title">俱乐部财务</h2></div>
      <button type="button" className="circuit-link" data-dialog-start aria-label="关闭财务" onClick={close}><X size={20} aria-hidden="true"/></button>
    </header>
    <div className="finance-body">
      <dl className="finance-balance"><div><dt>可用资金 · 游戏币</dt>
        <dd data-testid="finance-balance" className={isFinanceCrisis(summary.balance)?'finance-deficit':undefined}>{amount(summary.balance)}</dd></div>
        <div><dt>生涯累计赛事奖金</dt><dd>{amount(summary.prizeMoneyEarned??0)}</dd></div></dl>
      {payroll&&<section className="circuit-panel p-3" aria-label="VCT 薪资帽">
        <h3 className="font-bold">VCT 薪资帽</h3>
        <p>注册年薪 {amount(payroll.payroll)} / {amount(payroll.cap)}（使用 {Math.round(payroll.payroll/payroll.cap*100)}%）</p>
        <p>{payroll.rates[0]?'超帽段按 '+Math.round(payroll.rates[0]!*100)+'% / '+Math.round(payroll.rates[1]!*100)+'% 分段计税，前一档为薪资帽的 25%。':'当前难度免征奢侈税。'} 预计全年 {amount(payroll.tax)}（四期，每期约 {amount(Math.round(payroll.tax/4))}）；实际支出以流水为准。</p>
        {payroll.elitePremium>0&&<p>豪门额外年度维护费 {amount(payroll.elitePremium)}</p>}
      </section>}
      {insight&&<section className="circuit-panel p-3" aria-label="秘书财务诊断">
        <h3 className="font-bold text-good">{insight.title}</h3><p className="text-copy">{insight.detail}</p>
        {insight.facts?.map(fact=><p className="text-xs text-copy" key={fact}>{fact}</p>)}
      </section>}
      <SeasonSponsor finance/>
      <FinanceRules upkeep={summary.weeklyUpkeep}/>
      <section aria-labelledby="club-finance-recent">
        <div className="finance-recent-head"><h3 id="club-finance-recent">最近收支流水 · 最多 64 笔</h3>
          <div role="group" aria-label="流水筛选">{([['all','全部'],['in','收入'],['out','支出'],['partner','历年赞助']] as const).map(([id,label])=>
            <button type="button" key={id} className="circuit-link" aria-pressed={filter===id} onClick={()=>setFilter(id)}>{label}</button>)}</div></div>
        {visible.length ? <ol className="finance-recent" aria-label="最近收支流水">
          {visible.map(x=><li key={x.id} data-finance-kind={x.kind} data-finance-amount={x.amount}>
            <div><strong>{x.label}</strong><p>{x.note}</p><small>{x.receipt.parts?.length?'整笔 ':''}{balanceChange(x.receipt)}</small></div>
            <div className="finance-right"><b data-flow={x.amount>0?'in':x.amount<0?'out':'none'}>{signed(x.amount)}</b>
              <time>{Number.isFinite(Date.parse(x.date))?dateFormat.format(new Date(x.date)):'时间未记载'}</time></div>
          </li>)}
        </ol>:<p className="finance-empty">暂无这类流水。可以在下方查看如何赚钱。</p>}
      </section>
    </div>
  </dialog>;
}

export function ClubFinanceButton({compact=false}:{compact?:boolean}) {
  const balance=useCareerStore(s=>s.clubFinance.balance);
  const [show,setShow]=useState(false);
  return <>
    <button type="button" className="finance-nav" aria-label="俱乐部财务" onClick={()=>setShow(true)}>
      {compact ? <span><Wallet size={14} aria-hidden="true"/>查看资金流水</span> : <>
        <span><Wallet size={14} aria-hidden="true"/>俱乐部资金 <small>查看流水</small></span>
        <strong className={isFinanceCrisis(balance)?'finance-deficit':undefined}>${amount(balance)}</strong>
      </>}
    </button>
    {show && createPortal(<FinanceDialog close={()=>setShow(false)}/>,document.body)}
  </>;
}

export function SettlementDetails({report}:{report:MatchReport}){
  const data=report.settlement;
  if(!data || !Number.isSafeInteger(data.prize) || !Array.isArray(data.morale))
    return <p className="text-copy">本场奖金、积分和士气明细不可用。</p>;
  return <div aria-label="赛后结算" className="text-sm wrap-anywhere">
    <strong>本场奖金 {signed(data.prize)} 游戏币 · 冠军赛积分 {Number.isFinite(data.points)?signed(data.points!):'不可用'}</strong>
    <p>士气变化 · {data.morale.filter(row=>Array.isArray(row)&&typeof row[0]==='string'&&Number.isFinite(row[1]))
      .map(([name,value])=>name+' '+signed(value)).join('、')||'不可用'}</p>
    <small>局内 $200 属于对局经济，与俱乐部资金分开。</small>
  </div>;
}

export function FinanceNotice({onOpen}:{onOpen:()=>void}) {
  const ledger=useCareerStore(s=>s.clubFinance.ledger);
  const scope=useCareerStore(s=>s.activeSlotId);
  const room=useCareerStore(s=>s.clubhouse.lastReport);
  const last=useRef({scope,ledger,room});
  const [expanded,expand]=useState(false);
  const [receipt,setReceipt]=useState<{scope:string;lines:FinanceEntry[];report?:MatchReport}>();
  useEffect(()=>{
    const previous=last.current;
    last.current={scope,ledger,room};
    if(!scope||scope!==previous.scope){setReceipt(undefined);return;}
    const s=useCareerStore.getState();
    const report=room&&room!==previous.room?s.matchReports[reportKey(s.seasonYear,room.matchId)]:undefined;
    const lines=ledger.slice(previous.ledger.length).filter(row=>row.amount && row.balanceBefore!==undefined);
    if(lines.length||report?.settlement)expand(false);
    if(lines.length||report?.settlement)setReceipt({scope,lines:lines.slice(-3),report});
  },[ledger,scope,room]);
  useEffect(()=>{
    if(!receipt || expanded) return;
    const t=setTimeout(()=>setReceipt(undefined),8500);
    return ()=>clearTimeout(t);
  },[receipt,expanded]);
  if(!receipt || receipt.scope!==scope) return null;
  return <aside className="finance-notice" role="status" aria-label="俱乐部结算提示">
    <CircleDollarSign size={23} aria-hidden="true"/>
    <div className="wrap-anywhere min-w-0">
      <button className="finance-fold" type="button" aria-expanded={expanded} onClick={()=>expand(!expanded)}>
        结算 {signed(receipt.lines.reduce((sum,row)=>sum+row.amount,0))} · {expanded?'收起明细':'查看明细'}</button>
      {expanded&&<>
      {receipt.report&&<SettlementDetails report={receipt.report}/>}
      {receipt.lines.map(row=><p key={row.id}>{row.note} <b>{signed(row.amount)}</b> · {balanceChange(row)}</p>)}
      <button type="button" className="text-sm font-bold underline" onClick={()=>{setReceipt(undefined);onOpen();}}>查看财务流水</button></>}
    </div>
    <button type="button" className="circuit-link" aria-label="关闭到账提示" onClick={()=>setReceipt(undefined)}><X size={17}/></button>
  </aside>;
}

export function MatchFinanceCredits({season,matchId}:{season:number;matchId:string}) {
  const ledger=useCareerStore(s=>s.clubFinance.ledger);
  const lines=useMemo(()=>ledger.filter(x=>x.seasonYear===season && x.matchId===matchId &&
    (settlementIncome(x) || x.kind==='squadSalary' || x.kind==='upkeep' || x.kind==='luxuryTax' || x.kind==='sponsorPenalty')),
    [ledger,season,matchId]);
  if(!lines.length) return null;
  return <section aria-label="战报奖金与分成" className="finance-report">
    <h3><Banknote size={16} aria-hidden="true"/>俱乐部收支</h3>
    <ul>{lines.map(x=><li key={x.id} data-finance-kind={x.kind} data-finance-amount={x.amount}>
      <span>{x.note}</span><b style={x.amount<0?{color:'var(--color-warn)'}:undefined}>{signed(x.amount)}</b></li>)}</ul>
  </section>;
}
