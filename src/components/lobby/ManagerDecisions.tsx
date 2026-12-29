import { pendingLockerPromise } from '../../store/lockerPromises';
import { pendingDecision } from '../../store/managerDecisions';
import { useCareerStore } from '../../store/useCareerStore';

const STATUS_BADGE = {
  active: { label: '履约考核中', cls: 'text-warn' },
  fulfilled: { label: '已兑现', cls: 'text-good' },
  broken: { label: '违约反噬', cls: 'text-attack' },
  waived: { label: '已豁免 · 不考核', cls: 'text-muted' },
  resolved: { label: '已定案', cls: 'text-info' },
} as const;

export default function ManagerDecisions() {
  const s = useCareerStore();
  const item = pendingDecision(s);
  const history = s.coachOffice.decisions;
  const locker = s.coachOffice.locker;
  const promiseReq = pendingLockerPromise(s);
  const activePromise = locker?.active;
  const locked = !!(s.activeLiveMatch || s.activeChallengersMatch || s.preparation);
  const autoLocker = !!locker?.auto;

  return (
    <div className="space-y-4">
      <section className="circuit-panel coach-office-box" data-testid="locker-promises" aria-label="更衣室出场约定与轮换抉择">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2>更衣室出场约定 {activePromise && <small className="text-warn">还剩 {Math.max(0, activePromise.matchesTarget - activePromise.matchesElapsed)} 场考核</small>}</h2>
            <p className="text-caption text-muted">仅面向合资格替补与合同临期诉求选手触发，轮换将沿用真实协同与续约规则。</p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={autoLocker}
            disabled={locked}
            data-testid="locker-auto-toggle"
            className="circuit-link min-h-11"
            onClick={() => s.manageLockerPromise(!autoLocker)}
          >
            交给秘书托管 · {autoLocker ? '开' : '关'}
          </button>
        </div>

        {activePromise && (
          <div className="mt-3 rounded-xl border border-warn/40 bg-warn/10 p-3 text-sm" data-testid="active-locker-promise">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <strong className="text-ink">进行中 · 承诺 {activePromise.handle} 未来 {activePromise.matchesTarget} 场正式赛至少首发 1 次</strong>
              <span className="font-mono text-xs font-bold text-warn tabular-nums">
                进度 {activePromise.matchesElapsed}/{activePromise.matchesTarget} 场 · 已首发 {activePromise.appearances}/1
              </span>
            </div>
            <p className="mt-1 text-xs text-copy">{activePromise.summary}</p>
            <p className="mt-1 text-xs text-muted">赛后幂等结算；若选手离队、受伤、退役或本季无剩余正式赛，将自动豁免不作考核。</p>
          </div>
        )}

        {promiseReq && !activePromise && !autoLocker && (
          <div className="mt-3 space-y-2.5" data-testid="pending-locker-promise">
            <p className="text-sm font-bold text-ink">{promiseReq.headline}</p>
            <p className="text-xs text-copy">{promiseReq.detail}</p>
            <div className="grid gap-2 md:grid-cols-3">
              <button
                type="button"
                disabled={locked}
                data-testid="locker-choice-start"
                className="min-h-11 rounded-xl border border-good/45 bg-good/10 p-3 text-left text-sm text-good transition hover:bg-good/15 disabled:opacity-50"
                onClick={() => s.manageLockerPromise('start_within_3', promiseReq.key)}
              >
                <strong>承诺 3 场内至少首发 1 次</strong>
                <small className="mt-1 block text-copy">履约大幅提振士气 (+10) 与续约意愿 (-8% 要价)；换人承担协同波动，违约将掉士气与续约意愿</small>
              </button>
              <button
                type="button"
                disabled={locked}
                data-testid="locker-choice-keep"
                className="min-h-11 rounded-xl border border-amber-400/45 bg-amber-400/10 p-3 text-left text-sm text-amber-200 transition hover:bg-amber-400/15 disabled:opacity-50"
                onClick={() => s.manageLockerPromise('keep_starters', promiseReq.key)}
              >
                <strong>明确维持当前主力阵容</strong>
                <small className="mt-1 block text-copy">立即保住当前 100% 首发协同并稳住主力军心，承受 {promiseReq.player.handle} 短期士气下降 (-6)</small>
              </button>
              <button
                type="button"
                disabled={locked}
                data-testid="locker-choice-second"
                className="min-h-11 rounded-xl border border-sky-400/45 bg-sky-400/10 p-3 text-left text-sm text-sky-200 transition hover:bg-sky-400/15 disabled:opacity-50"
                onClick={() => s.manageLockerPromise('second_team', promiseReq.key)}
              >
                <strong>安排前往二队 / 次级保持状态</strong>
                <small className="mt-1 block text-copy">低冲突稳态过渡，保留一队完整协同，让 {promiseReq.player.handle} 通过二队历练保持竞技状态</small>
              </button>
            </div>
          </div>
        )}

        {!promiseReq && !activePromise && (
          <p className="mt-2 text-caption text-muted">
            {autoLocker
              ? '已开启秘书托管：出现出场诉求时将优先稳态过渡，不打扰核心赛程推进。'
              : '当前更衣室无新的出场诉求。签约替补或进入合同年后将按真实阵容情况触发。'}
          </p>
        )}

        {!!locker?.history.length && (
          <details className="mt-3 rounded-lg border border-line bg-void/40 p-2.5 text-xs">
            <summary className="cursor-pointer font-semibold text-copy">最近更衣室约定记录（{locker.history.length}）</summary>
            <ul className="mt-2 space-y-1.5" data-testid="locker-history">
              {locker.history.slice(0, 5).map((rec) => {
                const badge = STATUS_BADGE[rec.status];
                return (
                  <li key={rec.id} className="flex flex-wrap items-baseline justify-between gap-2 border-t border-line/60 pt-1.5">
                    <span className="text-copy">{rec.summary}</span>
                    <b className={badge.cls}>{badge.label}</b>
                  </li>
                );
              })}
            </ul>
          </details>
        )}
      </section>

      <section className="circuit-panel coach-office-box" data-testid="manager-decisions">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2>日常沟通事务 {item && <small className="text-good">{item.done + 1} / {item.total}</small>}</h2>
          <button
            type="button"
            role="switch"
            aria-checked={!!history?.auto}
            disabled={locked}
            className="circuit-link min-h-11"
            onClick={() => s.manageDecision(!history?.auto)}
          >
            秘书全托管 · {history?.auto ? '开' : '关'}
          </button>
        </div>
        {item && !history?.auto && (
          <>
            <p className="my-2 text-sm text-ink">{item.fact}。今天的沟通时间怎么安排？</p>
            <div className="grid gap-2 sm:grid-cols-2">
              <button
                type="button"
                disabled={locked}
                className="rounded-xl border border-good/40 bg-good/10 p-3 text-left text-sm text-good"
                onClick={() => s.manageDecision('focus', item.key)}
              >
                单谈 · {item.focus.handle}
                <small className="block text-copy">本人士气 +4，其他队员不变</small>
              </button>
              <button
                type="button"
                disabled={locked}
                className="rounded-xl border border-sky-400/40 bg-sky-400/10 p-3 text-left text-sm text-sky-300"
                onClick={() => s.manageDecision('team', item.key)}
              >
                首发团建
                <small className="block text-copy">五人士气各 +1，放弃单人重点激励</small>
              </button>
              {item.fee > 0 && (
                <button
                  type="button"
                  disabled={locked}
                  className="rounded-xl border border-amber-400/40 bg-amber-400/10 p-3 text-left text-sm text-amber-300 sm:col-span-2"
                  onClick={() => s.manageDecision('sponsor', item.key)}
                >
                  出席品牌活动
                  <small className="block text-copy">俱乐部资金 +{item.fee}，放弃本次士气提升</small>
                </button>
              )}
            </div>
          </>
        )}
        <p className="mt-2 text-caption text-muted">
          {locked ? '备战或实况中，归队后处理。' : history?.auto ? '秘书将自动安排首发团建。' : '每阶段 1 至 2 次，跨阶段未处理的机会失效。'}
          士气上限 100。
        </p>
        {history?.summary && (
          <p role="status" className="mt-2 text-sm text-good">
            {history.summary}
          </p>
        )}
      </section>
    </div>
  );
}
