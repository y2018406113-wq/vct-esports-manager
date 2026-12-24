import { countryRegionLabel } from '../../data/residency';
import { PlayerRenewal } from './ContractDesk';
import { MAX_BENCH, MAX_REGISTERED, homegrownWage, registrationSummary } from '../../store/transferEngine';
import { playerKey } from '../../store/playerRegions';
import { TRAINING_FEE, TRAINING_FOCUS, type TrainingFocus } from '../../store/secondTeam';
import { ageStage } from '../../store/playerDevelopment';
import { PROSPECT_ROLES,SCOUT_ROLE_LABELS } from '../../data/prospectRoles';
import { AgentTraining, GenerationalBadge } from './AgentTraining';
import { useState } from 'react';
import { useCoachDialog } from './useCoachDialog';
import { GraduationCap, Radar, TrendingUp } from 'lucide-react';
import { REGION_IDS, TRAIT_DEFINITIONS } from '../../data';
import { AGENT_META_BY_ID } from '../../data/agentCatalog';
import { playerResidency } from '../../data/residency';
import { getTeamIgl } from '../../engine/IglModifiers';
import { liveMatchScope, useCareerStore } from '../../store';
import {
  ACADEMY_CAPACITY, SCOUT_FEE, academyBid, academyMentor, academyPlayers, academyStipend, isYouth, secondTeamCandidates, trainingCost,
  type AcademyAction, type YouthPlayer,
} from '../../store/youthAcademy';
import type { Player, RegionId, Team } from '../../types';

const amount = (n: number) => n.toLocaleString('zh-CN');
const roles = { Duelist: '决斗', Initiator: '先锋', Controller: '控场', Sentinel: '哨位', Flex: '自由人' };
const select = 'min-h-11 w-full rounded-control border border-rule bg-panel px-2 text-ink';
const button = 'min-h-11 rounded-control border border-rule px-3 font-bold hover:bg-hover disabled:opacity-50';
type Run = (action: AcademyAction) => void;

function Substitution({ incoming, team, run, restore = false, loanLocked, benchFull }: {
  incoming: Player; team: Team; run: Run; restore?: boolean; loanLocked: boolean; benchFull?: boolean;
}) {
  const [selected, choose] = useState('');
  const iglId = getTeamIgl(team)?.id;
  const possible = [...team.roster].sort((a, b) => Number(a.id === iglId) - Number(b.id === iglId)
    || Number(b.role === incoming.role) - Number(a.role === incoming.role) || a.rating - b.rating);
  const outgoing = possible.find(p => p.id === selected) ?? possible[0];
  if (team.roster.length<5) return <button type="button" className="circuit-cta min-h-11 px-3" disabled={loanLocked}
    onClick={()=>run({kind:restore?'restore':'promote',id:incoming.id,outgoing:''})}>补入空缺首发</button>;
  if (!outgoing) return null;
  const noSeat = !restore && benchFull && !isYouth(outgoing);
  return <div className="grid min-w-0 gap-2">
    <label className="text-muted">换下首发 · {isYouth(outgoing) ? '回青训' : '转替补'}
      <select className={select} aria-label={incoming.handle + ' 替换首发'} value={outgoing.id} onChange={e => choose(e.target.value)}>
        {team.roster.map(p => <option key={p.id} value={p.id}>{p.handle} · {roles[p.role]} {p.rating}{p.id === iglId && ' · 指挥'}</option>)}
      </select>
    </label>
    {outgoing.id === iglId && <p className="text-warn">将换下当前指挥。</p>}
    {noSeat && <p className="text-warn">替补席已满，不能再转入一名首发。</p>}
    <button type="button" className="circuit-cta min-h-11 px-3" disabled={loanLocked || noSeat} onClick={() => run({
      kind: restore ? 'restore' : 'promote', id: incoming.id, outgoing: outgoing.id,
    })}>{restore ? '换回首发' : '一键提拔至一队'}</button>
  </div>;
}

function Talent({ p, year, starter }: { p: YouthPlayer; year: number; starter?: boolean }) {
  const y = p.youth;
  const gain = p.rating - y.initialRating;
  const capped = y.seasonStart?.year === year && p.rating - y.seasonStart.rating >= (starter ? 2 : 1);
  const status = p.rating >= y.potential ? '已达潜力上限' : year - y.birthYear >= 22 ? '赛季末结算'
    : capped ? '季内提升已兑现' : y.xp + ' / 100 XP';
  return <>
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div>
        <h4 className="text-lg font-bold text-ink">{p.handle}</h4>
        <p>{year - y.birthYear} 岁 · {ageStage(year - y.birthYear)} · {roles[p.role]} · {countryRegionLabel(p.nationality)}</p>
      </div>
      <div className="flex gap-3 text-right font-bold">
        <div className="text-ink">OVR<strong className="block font-display text-3xl">{p.rating}</strong></div>
        <div className="text-good">POT<strong className="block font-display text-3xl">{y.potential}</strong></div>
      </div>
    </div>
    <p><span className="mr-2 rounded-sm bg-good/10 px-2 py-1 font-semibold text-good">
      {p.traits.map(id => id === 'operator_ace' ? '大狙胚子' : TRAIT_DEFINITIONS[id]?.name).join(' · ')}
    </span>{p.agentPool.map(id => AGENT_META_BY_ID[id]?.nameZh).join(' / ')}</p>
    <GenerationalBadge player={p}/>
    {y.prodigy && <p className="text-good">偏科天才 · 枪法／反应 {p.aim} · 意识 {p.gameSense} · 残局 {p.clutch} · 道具 {p.utility}</p>}
    <p className="text-muted">{y.birthplace} 发掘 · 国家/地区归属 {playerResidency(p) ?? '待核实'} · 津贴 {amount(academyStipend(p))}/场
      {homegrownWage(p) && ' · 母队默认年薪减 28%'}</p>
    <div>
      <div className="mb-1 flex flex-wrap items-center justify-between gap-1">
        <span className="flex items-center gap-1"><TrendingUp size={14}/> 累计成长 {gain > 0 ? '+' : ''}{gain}</span>
        <strong>{status}</strong>
      </div>
      <div className="h-1 overflow-hidden rounded-full bg-void">
        <div className="h-full bg-good" style={{ width: (capped || p.rating >= y.potential ? 100 : y.xp) + '%' }}/>
      </div>
    </div>
    {!capped && year - y.birthYear <= 21 && y.lastAcs != null && <p className="text-info">上场实战 ACS {y.lastAcs.toFixed(1)} · 额外 +{y.lastBonus} XP</p>}
  </>;
}

function SecondaryCard({ player, team, run }: { player: Player; team: Team; run: Run }) {
  const plan = useCareerStore(s=>s.youthAcademy.secondTeam?.[playerKey(player)]);
  const year = useCareerStore(s=>s.seasonYear);
  const balance = useCareerStore(s=>s.clubFinance.balance);
  const [focus, choose] = useState<TrainingFocus>('reads');
  const mentor=academyMentor(team,player,year);
  return <article className="min-w-0 space-y-2 rounded-board border border-rule bg-panel p-3"
    data-testid={'secondary-player-' + playerKey(player)}>
    <h4 className="break-words font-bold text-ink">{player.handle} · {roles[player.role]}</h4>
    <p>{plan?.active ? '已派往二队历练' : plan ? '已召回，保留历练记录' : '可派往二队'}</p>
    <p className="text-muted">二队 {plan?.fixtures.length ?? 0} 场 · {plan?.wins ?? 0} 胜 · {plan?.source === 'challengers' ? '联赛' : '旧版估算'} ACS {plan?.rounds ? (plan.points/plan.rounds).toFixed(1) : '—'}</p>
    <p className="text-muted">{mentor ? '同位置老将带教：' + mentor.handle : '暂无同位置资深导师'}</p>
    <button type="button" className={button} onClick={() => run({kind:plan?.active?'recallSecondTeam':'secondTeam',id:player.id})}>
      {plan?.active?'召回青训／替补':'一键派往二队历练'}
    </button>
    {plan?.active && (plan.focus ? <p className="text-good">专项已付：{TRAINING_FOCUS[plan.focus]}</p> :
      <div className="flex flex-wrap items-end gap-2">
        <label className="min-w-0">专项内容<select className={select} value={focus}
          onChange={e=>choose(e.target.value as TrainingFocus)}>{Object.entries(TRAINING_FOCUS).map(([k,label])=>
            <option key={k} value={k}>{label}</option>)}</select></label>
        <button type="button" className={button} disabled={balance<TRAINING_FEE}
          onClick={()=>run({kind:'specialize',id:player.id,focus})}>专项特训 · {amount(TRAINING_FEE)}</button>
      </div>)}
  </article>;
}

function Academy({ team, onOpenChallengers }: { team: Team; onOpenChallengers?: () => void }) {
  const state = useCareerStore();
  const { youthAcademy: a, seasonYear, clubFinance } = state;
  const [region, choose] = useState<RegionId>(team.region);
  const [notice, setNotice] = useState('');
  const [confirmScout,setConfirmScout]=useState(false);
  const scoutDialog=useCoachDialog(confirmScout);
  const [targetRole,setTargetRole]=useState<(typeof PROSPECT_ROLES)[number]|''>('');
  const run: Run = action => setNotice(useCareerStore.getState().academyAction(action).message);
  const own = academyPlayers(a, team.id);
  const graduates = team.roster.filter(isYouth);
  const second = secondTeamCandidates(a,team,seasonYear);
  const { bench: reserves, registered } = registrationSummary(state,team);
  const used = own.length + graduates.length + reserves.filter(isYouth).length;
  const sold = a.players.filter(p => p.teamId !== team.id);
  const cost = trainingCost(team, a);
  const locked = !!state.preparation || !!state.activeLiveMatch || !!state.activeChallengersMatch;
  const loanLocked = !!state.transferMarket.loan;
  const unavailable = a.scouted ? '下场正赛后可再派球探' : used >= ACADEMY_CAPACITY ? '青训合约已满'
    : clubFinance.balance < SCOUT_FEE ? '派遣费不足' : '';
  return <section aria-label="青训营" className="circuit-panel my-3 min-w-0 space-y-3 p-4 text-body text-copy tabular-nums sm:p-5">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <GraduationCap className="text-good" size={20}/>
        <h2 className="text-base font-bold text-ink">青训营</h2>
        <span className="text-muted">在训 {own.length} · 首发 {graduates.length} · 替补 {reserves.filter(isYouth).length} · 青训合约 {used}/{ACADEMY_CAPACITY}</span>
      </div>
      <p>预算 <strong className="text-ink">{amount(clubFinance.balance)}</strong> · 每场津贴 {amount(cost)}</p>
    </header>
    <AgentTraining/>
    {onOpenChallengers && state.challengers && !state.grassroots && (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-control border border-info/30 bg-info/10 p-3">
        <p>二队参加次级联赛。不满五人时由免费后备补位；赛果与成长独立记录，不占一队首发名额。</p>
        <button type="button" className="circuit-cta min-h-11 px-3" data-testid="academy-challengers-entry"
          onClick={onOpenChallengers}>查看二队赛程 / 亲自执教</button>
      </div>
    )}
    {registered >= MAX_REGISTERED && <p data-testid="academy-registration-cap"
      className="break-words rounded-control border border-warn/30 bg-warn/10 px-3 py-2 text-sm font-semibold leading-6 text-warn">
      正式名单已满，最多注册 {MAX_REGISTERED} 人（{MAX_REGISTERED - MAX_BENCH} 首发 + {MAX_BENCH} 替补）。
    </p>}
    <fieldset disabled={locked} className="min-w-0 space-y-4">
      <div className="flex flex-wrap items-center gap-2 border-t border-line pt-3" role="group" aria-label="球探目的赛区">
        <span className="mr-1 flex items-center gap-2 text-ink"><Radar size={16}/>派遣赛区</span>
        {REGION_IDS.map(r => <button type="button" key={r} aria-pressed={region === r}
          className={button + ' aria-pressed:border-good aria-pressed:bg-good/10 aria-pressed:text-good'}
          onClick={() => { choose(r); setNotice(''); }}>{r}</button>)}
        <label className="flex min-w-0 flex-col gap-1 text-caption">寻访方向
          <select aria-label="寻访方向" className={select} value={targetRole}
            onChange={e=>{setTargetRole(e.target.value as typeof targetRole);setNotice('');}}>
            <option value="">均衡发掘</option>
            {PROSPECT_ROLES.map(role=><option key={role} value={role}>定向寻访：{SCOUT_ROLE_LABELS[role]}</option>)}
          </select>
        </label>
        <button type="button" disabled={!!unavailable} aria-haspopup="dialog" onClick={()=>setConfirmScout(true)}
          className="circuit-cta min-h-11 px-4 sm:ml-auto">{unavailable || '派出球探 · ' + amount(SCOUT_FEE)}</button>
      </div>
      <p className="leading-6 text-muted">
          每次发掘 1 名 16–18 岁新秀。均衡寻访轮换五个位置；定向寻访必出所选位置。培养中不占外援名额；注册为首发或替补时按国家/地区归属计算。每完成一场我队正赛，球探归队，在训及替补 +30 XP、首发 +40 XP。
        实况 ACS 达 200 / 240 再加 20 / 60 XP，快算不加成。成长期每 100 XP 提升 1 OVR。
        普通青训季内在训最多 +1、首发最多 +2；赛季末按出场与表现兑现，均不超过 POT。球探可发现偏科天才，另有约 1.5% 的机会发现 96–99 潜力的世代天才。
      </p>
      {team.roster.length<5&&<p className="text-warn">
        首发 {team.roster.length}/5。可将已有青训或替补补入空位。<button type="button" className="circuit-link min-h-11 ml-2"
          disabled={loanLocked} onClick={()=>run({kind:'callup'})}>临时提拔本区青训（免费）</button></p>}
      {locked && <p className="text-warn">备战或比赛中，暂时无法操作。</p>}
      {loanLocked && <p className="text-warn">短租期间不可替换首发，其他青训操作仍可进行。</p>}
      {cost > clubFinance.balance && <p className="text-warn">余额不足以支付青训津贴，下场训练暂停。</p>}
      {(own.length > 0 || a.reserves.length > 0) && <p className="text-muted">调整首发后重新磨合阵容，原选手保留在替补席或青训营。</p>}
      {confirmScout&&<dialog ref={scoutDialog} className="delete-save-dialog" aria-labelledby="scout-title" onCancel={()=>setConfirmScout(false)}>
        <h3 id="scout-title" className="text-lg font-bold">确认派出球探？</h3>
        <p className="my-3">{region} · {targetRole?SCOUT_ROLE_LABELS[targetRole]:'均衡寻访'} · 派遣费 {amount(SCOUT_FEE)} 游戏币</p>
        <p>可用资金 {amount(clubFinance.balance)} → {amount(clubFinance.balance-SCOUT_FEE)}</p>
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" data-dialog-start className="circuit-link" onClick={()=>setConfirmScout(false)}>取消</button>
          <button type="button" className="circuit-cta min-h-11 px-4" disabled={!!unavailable} onClick={()=>{
            setConfirmScout(false);
            run({kind:'scout',region,...(targetRole?{role:targetRole}:{})});
          }}>{unavailable||'确认派遣'}</button>
        </div>
      </dialog>}
      <p role="status" className="font-semibold text-ink empty:hidden">{notice}</p>
      {own.length > 0 && <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {own.map(p => {
          const bid = academyBid(state, p);
          const listed = a.listed.includes(p.id);
          return <article key={p.id} className="grid min-w-0 content-start gap-3 rounded-board border border-rule bg-raised p-4">
            <Talent p={p} year={seasonYear}/>
            <PlayerRenewal playerId={p.id} prominent/>
            {listed ? <>
              {bid ? <>
                <p>本赛区青训报价 · {bid.team.shortName} <strong className="text-good">+{amount(bid.price)}</strong></p>
                <button className="circuit-cta min-h-11 px-3" type="button"
                  onClick={() => run({ kind: 'sell', id: p.id, buyer: bid.team.id, price: bid.price })}>确认出售给 {bid.team.shortName}</button>
              </> : <p>本赛区暂无合格买家。</p>}
            </> : <Substitution incoming={p} team={team} run={run} loanLocked={loanLocked} benchFull={reserves.length>=MAX_BENCH}/>}
            {!listed && <button type="button" className={button} disabled={loanLocked || reserves.length >= MAX_BENCH}
              onClick={() => run({kind:'bench',id:p.id})}>
              {reserves.length >= MAX_BENCH ? '替补席已满' : '提拔至替补席'}
            </button>}
            <button type="button" className={button} onClick={() => run({ kind: listed ? 'withdraw' : 'list', id: p.id })}>
              {listed ? '撤牌' : '挂牌出售'}
            </button>
          </article>;
        })}
      </div>}
      <section aria-label="二队与次级联赛" className="min-w-0 space-y-2 border-t border-line pt-3">
        <h3 className="font-semibold text-ink">二队／次级联赛历练</h3>
        <p className="leading-6 text-muted">未满 20 岁的本队青训和替补可参加。一队推进赛程时后台增加二队场次，不计入一队成绩或 ACS。跑满赛季可成长 4–8 OVR；潜力余量、出席场次、特训和同位置老将带教决定涨幅，绝不超过 POT。</p>
        {second.length ? <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {second.map(player=><SecondaryCard key={player.id} player={player} team={team} run={run}/>)}
        </div> : <p className="text-muted">暂无符合条件的青训或替补选手。</p>}
      </section>
      {graduates.length > 0 && <>
        <h3 className="font-semibold text-ink">一队 · 青训出品</h3>
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {graduates.map(p => <article key={p.id} className="grid gap-3 rounded-board border border-good/40 bg-good/5 p-4">
            <Talent p={p} year={seasonYear} starter/>
          </article>)}
        </div>
      </>}
      {reserves.length > 0 && <section aria-label="替补席">
        <h3 className="py-3 font-semibold text-ink">替补席 · {reserves.length} 人，可换回首发</h3>
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {reserves.map(player => <div className="space-y-2 rounded-board border border-rule p-3" key={player.id}>
            {isYouth(player) ? <Talent p={player} year={seasonYear}/> :
              <strong>{player.handle} · {roles[player.role]} · {player.rating}</strong>}
            <PlayerRenewal playerId={player.id} prominent/>
            <Substitution incoming={player} team={team} run={run} restore loanLocked={loanLocked}/>
          </div>)}
        </div>
      </section>}
      {sold.length > 0 && <details>
        <summary className="cursor-pointer py-3 text-ink">外售追踪 · {sold.length} 人</summary>
        <ul className="divide-y divide-line">{sold.map(p => <li key={p.id} className="py-2">
          {p.handle} · {state.teams[p.teamId]?.shortName} 青训营 · OVR {p.rating} / POT {p.youth.potential}
        </li>)}</ul>
      </details>}
    </fieldset>
  </section>;
}

export function YouthAcademy({ onOpenChallengers }: { onOpenChallengers?: () => void } = {}) {
  const team = useCareerStore(s => s.userTeamId ? s.teams[s.userTeamId] : undefined);
  const scope = useCareerStore(liveMatchScope);
  return team ? <Academy key={scope} team={team} onOpenChallengers={onOpenChallengers}/> : null;
}
