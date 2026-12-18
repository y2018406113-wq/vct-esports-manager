import { motion, useReducedMotion } from 'framer-motion';
import { Wallet, Users, Save, ArrowLeft } from 'lucide-react';
import { useContext, useState } from 'react';
import { useCareerStore } from '../../store';
import { SeasonRenewalGate } from './SeasonRenewalGate';
import { ClubFinanceButton } from './ClubFinance';
import { dynastyOpeningYear, dynastyTakeoverClubs, nextDynastySeason } from '../../store/dynasty';
import { playerRoleLabel } from './TransferMarket';
import { ImportSlots, RegionBadge } from './PlayerRegion';
import { OpenMarket } from './manager/MarketEntry';
import { lineupNotice } from '../../store/transferWindow';

const money = new Intl.NumberFormat('zh-CN');
const selectStyle = 'mt-1 block w-full rounded border border-rule bg-panel p-2 text-ink';

export function DynastySeasonEnd() {
  const history = useCareerStore(s => s.historical);
  const teamId = useCareerStore(s => s.userTeamId);
  const phase = useCareerStore(s => s.phase);
  const open = useCareerStore(s => s.openDynastyOffseason);
  const [error,setError] = useState('');
  const [takeoverId,setTakeoverId] = useState('');
  if (!history || !teamId || history.dynasty?.offseason) return null;
  if (phase !== 'COMPLETED') return null;
  const next = nextDynastySeason(teamId);
  const projectedYear = !next && history.year >= 2026 && history.year < 9999 ? history.year + 1 : undefined;
  const nextYear = next?.meta.year ?? projectedYear;
  const takeoverClubs = nextYear ? [] : dynastyTakeoverClubs(teamId);
  return <section className="circuit-panel mx-4 mt-5 p-4 sm:mx-8" aria-label="生涯续季">
    <h2 className="vct-display text-xl text-ink">{history.year} 赛季结束</h2>
    {nextYear ? <>
      <p className="my-2 text-sm text-copy">同一个存档继续执教：可随时转会，阵容、余额和已获荣誉不会重置。</p>
      {projectedYear && <p className="mb-2 text-sm text-copy">下季进入模拟王朝：延续本档阵容、自由市场和荣誉，赛程与举办城市为游戏内模拟，不是官方赛历。</p>}
      <SeasonRenewalGate className="circuit-cta min-h-11 px-4 py-2" onAdvance={() => {setError('');open(undefined,setError);}}>进入休赛期 · 备战 {nextYear}</SeasonRenewalGate>
    </> : takeoverClubs.length > 0 ? <>
      <p className="my-2 text-sm text-copy">你的俱乐部已离开 {history.year + 1} 年联赛，无法以原俱乐部续季。选择一支 {history.year + 1} 年的俱乐部接管，继续这段执教生涯：你将执教新俱乐部的当年阵容，余额和已获荣誉保留。</p>
      <label className="block max-w-md text-sm text-copy">接管俱乐部
        <select className={selectStyle} value={takeoverId} onChange={e => setTakeoverId(e.target.value)}>
          <option value="">请选择下一年俱乐部</option>
          {takeoverClubs.map(team => <option key={team.id} value={team.id}>{team.name}（{team.region}）</option>)}
        </select>
      </label>
      <SeasonRenewalGate className="circuit-cta mt-3 min-h-11 px-4 py-2" disabled={!takeoverId} onAdvance={() => {setError('');open(takeoverId,setError);}}>接管并进入休赛期 · 备战 {history.year + 1}</SeasonRenewalGate>
    </> : <p className="my-2 text-sm text-copy">你的俱乐部暂无下一年可接续的赛程。当前进度可保存，不会替你换队。</p>}
    {error && <p className="mt-2 text-warn" role="alert">{error}</p>}
  </section>;
}

export function DynastyOffseason({onInspect}: {onInspect: () => void}) {
  const reduceMotion = useReducedMotion();
  const state = useCareerStore();
  const team = state.userTeamId ? state.teams[state.userTeamId] : undefined;
  const [notice,setNotice] = useState('');
  const [confirmStart,setConfirmStart] = useState(false);
  const [startError,setStartError] = useState(false);
  const openMarket = useContext(OpenMarket);
  const history = state.historical;
  if (!team || !history?.dynasty?.offseason) return null;
  const missing = lineupNotice(state);
  return <motion.section initial={reduceMotion ? false : { opacity: 0.6 }} animate={{ opacity: 1 }} transition={{ duration: 0.16 }}
    className="broadcast-grid-bg min-h-screen px-gutter py-5" aria-label="休赛期">
    <div className="mx-auto max-w-7xl space-y-4">
      <header className="circuit-banner flex flex-wrap items-center justify-between gap-4 px-5 py-4">
        <div className="min-w-0">
          <p className="circuit-eyebrow">王朝生涯 · {dynastyOpeningYear(history)} 开档</p>
          <h1 className="vct-display mt-1 wrap-anywhere text-heading leading-tight">{team.shortName} · {history.year} 赛季前休赛期</h1>
        </div>
        <div className="sm:text-right">
          <div className="flex items-center gap-2 text-caption text-muted sm:justify-end">
            <Wallet className="size-4" />转会余额
          </div>
          <div className="flex items-baseline gap-2">
            <motion.strong key={state.clubFinance.balance} className="vct-display text-stat leading-tight text-good"
              initial={reduceMotion ? false : { opacity: 0.5 }} animate={{ opacity: 1 }} transition={{ duration: 0.18 }}>
              {money.format(state.clubFinance.balance)}
            </motion.strong>
            <span className="text-caption text-copy">游戏币</span>
          </div>
          <ClubFinanceButton compact/>
        </div>
      </header>
      <section aria-label="首发阵容">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-1">
          <h2 className="text-base font-bold">首发阵容 · <ImportSlots team={team} /></h2>
          <div className="flex flex-wrap gap-1">
            <button type="button" className="circuit-link min-h-11" onClick={onInspect}><Users className="size-4" />查看我的阵容</button>
            <button type="button" className="circuit-link min-h-11" onClick={async () => {const saved = await state.saveCurrentCareer();setNotice(saved ? '已保存休赛期进度。' : '未能保存，请重试。');}}><Save className="size-4" />保存休赛期</button>
            <button type="button" className="circuit-link min-h-11" onClick={state.returnToLobby}><ArrowLeft className="size-4" />选队大厅</button>
          </div>
        </div>
        <ul className="grid gap-px border border-line bg-line md:grid-cols-5">
          {team.roster.map(player => (
            <li key={player.id} className="flex min-w-0 items-center justify-between gap-2 bg-panel px-4 py-2 md:flex-col md:items-start md:py-3 xl:flex-row xl:items-center">
              <div className="flex min-w-0 max-w-full flex-wrap items-baseline gap-x-2 md:block">
                <div className="starter-name player-handle">{player.handle}</div>
                <RegionBadge player={player} team={team} />
                <div className="text-caption text-muted md:mt-1">{playerRoleLabel[player.role]}</div>
              </div>
              <div className="flex items-baseline gap-1">
                <strong className="vct-display text-2xl">{player.rating}</strong>
                <span className="text-caption text-muted">OVR</span>
              </div>
            </li>
          ))}
        </ul>
        {notice && <p className="mt-2 text-sm text-copy" role="status">{notice}</p>}
      </section>
      <p className="text-muted">可在上方「管理中心」调整休赛期阵容。</p>
      <div className="flex flex-wrap items-center justify-between gap-4 border-t border-rule py-4">
        <div>
          <h2 className="text-lg font-bold">新赛季揭幕</h2>
          <p className="mt-1 text-body text-muted">休赛期暂停约练，新赛季开打后可安排训练赛。</p>
          <p className="mt-1 text-body text-muted">从 {history.year} 年赛区启点赛开打，使用存档阵容及当年的赛历和积分规则。</p>
          {missing ? <div className="mt-2">
            <p id="offseason-lineup-notice" className="text-warn" role="alert">{missing}</p>
            {openMarket && <button type="button" className="circuit-link min-h-11" onClick={openMarket}>前往管理中心补齐首发</button>}
          </div> : startError && <p className="mt-2 text-warn" role="alert">暂不能开打，仍在休赛期。请确认首发名单后重试。</p>}
        </div>
        {confirmStart ? <div className="flex flex-wrap items-center gap-3">
          <span>开打后锁定名单，下次开窗可继续跨队交易。</span>
          <button type="button" className="circuit-cta min-h-11 px-4" disabled={!!missing}
            aria-describedby={missing ? 'offseason-lineup-notice' : undefined}
            onClick={() => setStartError(!state.completeDynastyOffseason())}>确认开打</button>
          <button type="button" className="circuit-link min-h-11" onClick={() => {setStartError(false);setConfirmStart(false);}}>留在休赛期</button>
        </div> : <button type="button" className="circuit-cta min-h-11 px-4" disabled={!!missing}
          aria-describedby={missing ? 'offseason-lineup-notice' : undefined}
          onClick={() => {setStartError(false);setConfirmStart(true);}}>开始 {history.year} 赛季</button>}
      </div>
    </div>
  </motion.section>;
}
