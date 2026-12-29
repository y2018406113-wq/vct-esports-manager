import { useCoachDialog } from '../components/lobby/useCoachDialog'
import { useState } from 'react'
import { Award, Check, Lock, Repeat, RotateCw, Shield, Sparkles, Trophy } from 'lucide-react'
import type { MapId } from '../types'
import type { Club } from './club'
import { Player } from './Collectibles'
import { THEME_BY_ID, type ThemeChallengeId } from './challenges'
import { darkMatter, edition, held, pinnacle, prismatic, trained } from './development'
import {
  applyFoil,
  canApplyFoil,
  canExchangeCard,
  careerOf,
  dexCount,
  EXCHANGE_COST,
  EXCHANGE_GATES,
  EXCHANGE_LIMIT,
  exchangeCard,
  exchangeStatus,
  foilCostGrade,
  foilEligibleSpares,
  isFullDex,
  spareCopies,
  type ExchangeGrade,
} from './legacy'
import { byGrade, cards, pool } from './pool'
import { tours } from './cup'

const mapNames: Record<MapId, string> = {
  abyss: '幽邃地窟',
  ascent: '亚海悬城',
  bind: '源工重镇',
  breeze: '微风岛屿',
  corrode: '盐海矿镇',
  fracture: '裂变峡谷',
  haven: '隐世修所',
  icebox: '森寒冬港',
  lotus: '莲华古城',
  pearl: '深海明珠',
  split: '霓虹町',
  summit: '森寒冬港',
  sunset: '日落之城',
}

interface AceModalProps {
  c: Club
  id: string
  initialFlipped?: boolean
  onClose: () => void
  save?: (next: Club) => boolean
  notify?: (text: string) => void
  onToggleLock?: (id: string) => void
}

export function AceCardModal({
  c,
  id,
  initialFlipped = false,
  onClose,
  save,
  notify,
  onToggleLock,
}: AceModalProps) {
  const [flipped, setFlipped] = useState(initialFlipped)
  const [foilCostId, setFoilCostId] = useState('')
  const base = edition(id)
  const modal=useCoachDialog(!!base)
  if (!base) return null
  const isPrismatic = !!prismatic(id)
  const isDark = !!darkMatter(id)
  const isPeak = !!pinnacle(id)
  const grown = trained(id, c.training)
  const evo=c.training?.[id]?.evo
  const career = careerOf(c, id)
  const ownedCard = held(c, id)
  const isS = base.grade === 'S'
  const kdText = career.matches > 0 ? (career.kills / Math.max(1, career.deaths)).toFixed(2) : '—'
  const fullDex = isFullDex(c)
  const spares = foilEligibleSpares(c, id)
  const activeCostId = foilCostId && spares.includes(foilCostId) ? foilCostId : spares[0] || ''
  const foilErr = canApplyFoil(c, id, activeCostId)
  const costGrade = foilCostGrade(id)

  function handleFoil() {
    if (!save || !activeCostId) return
    const next = applyFoil(c, id, activeCostId)
    if (next === c) {
      notify?.(canApplyFoil(c, id, activeCostId) || '无法完成纪念烫印')
      return
    }
    if (save(next)) {
      notify?.('纪念烫印完成 · ' + base!.name + ' 已获全息鎏金纪念边框（纯荣誉零数值加成）')
    }
  }

  return (
    <dialog ref={modal} aria-label="王牌履历" className="ut-screen ut-screen-top ut-card-dialog" onCancel={e=>{e.preventDefault();onClose()}} onClick={onClose}>
      <div
        className="ut-modal ut-ace-modal"
        data-testid="ut-ace-modal"
        onClick={e => e.stopPropagation()}
      >
        <button className="ut-x" onClick={onClose} aria-label="关闭">
          ×
        </button>

        <div className="ut-ace-head">
          <div>
            <small>{isPrismatic ? 'PRISMATIC ETERNAL · 幻彩永恒' : isDark ? 'DARK MATTER · 暗物质黑卡' : isPeak ? 'SUPREME PINNACLE · 至尊巅峰' : base.region + ' · ' + base.grade + ' 级典藏'}</small>
            <h2>
              {base.name} · {isPrismatic ? '幻彩永恒' : isDark ? '暗物质黑卡' : isPeak ? '至尊巅峰' : base.event || base.team}
            </h2>
          </div>
          <button
            type="button"
            className="ut-flip-btn"
            data-testid="ut-ace-flip-btn"
            aria-pressed={flipped}
            onClick={() => setFlipped(v => !v)}
          >
            <RotateCw size={15} />
            {flipped ? '翻回正面属性' : '翻转查看王牌履历'}
          </button>
        </div>

        <div className={'ut-ace-stage' + (flipped ? ' is-flipped' : '')} data-flipped={flipped ? 'true' : 'false'}>
          {!flipped ? (
            <div className="ut-ace-front" data-testid="ut-ace-front">
              <div className="ut-card-detail">
                <Player id={id} training={c.training} foil={!!career.foil} />
                <div className="ut-card-detail-grid">
                  {([
                    ['枪法', grown.aim],
                    ['意识', grown.gameSense],
                    ['残局', grown.clutch],
                    ['道具', grown.utility],
                    ['抗压', grown.composure],
                    ['阅读', base.iglReading],
                    ['指挥', base.iglCalling],
                  ] as const).map(([label, value]) => (
                    <span key={label}>
                      {label}
                      <b>{value}</b>
                    </span>
                  ))}
                </div>
                <p>
                  {evo&&<span className="ut-evo-record">EVO {evo.stage}/3 · {evo.wins} 胜 {evo.stage>=2&&'· 大赛之心（关键局五维 +3）'}</span>}
                  基础 {base.ovr} · 杯赛培养后 {grown.ovr} · {isPrismatic?'幻彩永恒':isDark?'暗物质':isPeak?'巅峰':base.grade}
                  {base.iglCalling >= 90 ? ' · 顶级 IGL 指挥核心' : ''}
                  {career.foil ? ' · 全息鎏金纪念烫印（纯视觉荣誉）' : ''}
                </p>
                {(isPrismatic || isDark || isPeak || isS || base.iglCalling >= 90) && (
                  <div className="ut-perk-badges" data-testid="ut-perk-badges">
                    {isPrismatic ? (
                      <div className="ut-perk-badge perk-prism" data-testid="ut-perk-prism">
                        <Sparkles size={13} /> 幻彩永恒特权：杯赛/战役本职特工命中 +8% · 关键局全队永恒光环 +4 · 三词条含大赛之心 · OVR {base.ovr}（荣耀绑定不可交易 · 好友实时对决禁用）
                      </div>
                    ) : isDark ? (
                      <div className="ut-perk-badge perk-dark" data-testid="ut-perk-dark">
                        <Sparkles size={13} /> 暗物质黑卡特权：杯赛/战役本职特工命中 +5% · 出厂即 {base.ovr} 满级（单人杯赛/战役不限上阵数量 · 同名选手互斥 · 好友实时对决禁用）
                      </div>
                    ) : isPeak ? (
                      <div className="ut-perk-badge perk-peak" data-testid="ut-perk-peak">
                        <Sparkles size={13} /> 至尊巅峰特权：杯赛/战役本职特工命中 +5% · 出厂即 98 满级（单人杯赛/战役不限上阵数量 · 同名选手互斥 · 好友实时对决禁用）
                      </div>
                    ) : isS ? (
                      <div className="ut-perk-badge perk-s" data-testid="ut-perk-s">
                        <Sparkles size={13} /> S 级特权：杯赛本职特工命中 +2% · 培养上限 97（普通 SSR 上限 95）
                      </div>
                    ) : null}
                    {base.iglCalling >= 90 && (
                      <div className="ut-perk-badge perk-igl" data-testid="ut-perk-igl">
                        <Shield size={13} /> 顶级 IGL 指挥（不计入面板总评，实战大幅提升全队战术与胜率）
                      </div>
                    )}
                  </div>
                )}
                {ownedCard ? (
                  <div className="ut-actions">
                    {!isPeak && !isDark && !isPrismatic && onToggleLock && (
                      <button
                        type="button"
                        className="ut-main"
                        onClick={() => {
                          onToggleLock(id)
                          onClose()
                        }}
                      >
                        <Lock size={15} />
                        {c.locked.includes(id) ? '解除锁定' : '锁定同版本卡'}
                      </button>
                    )}
                    <button type="button" onClick={() => setFlipped(true)}>
                      <RotateCw size={15} />
                      查看王牌履历
                    </button>
                  </div>
                ) : (
                  <p>未收藏 · 图鉴预览</p>
                )}
              </div>
            </div>
          ) : (
            <div
              className={'ut-ace-back' + (isS ? ' crimson' : ' obsidian') + (career.foil ? ' foiled' : '')}
              data-testid="ut-ace-back"
            >
              <div className="ut-ace-back-top">
                <span>MY ACE · 王牌履历 {evo?.stage===3&&'✦ EVO'}</span>
                <b>{career.foil ? '✦ 全息鎏金纪念烫印' : '纯荣誉 · 零数值加成'}</b>
              </div>

              {evo&&<div className="ut-evo-record">
                <strong>{evo.stage===3?'霓虹破界':'进化之路'} · {base.ovr} → {grown.ovr} OVR {evo.stage>=2&&' · 大赛之心'}</strong>
                {evo.moments?.map((result,i)=><div key={i}>阶段 {i+1}　{result}</div>)}
              </div>}
              <div className="ut-ace-kpis" data-testid="ut-ace-kpis">
                <div>
                  <small>出战系列 / 地图</small>
                  <strong>
                    {career.matches} 场 <em>{career.maps} 图</em>
                  </strong>
                </div>
                <div>
                  <small>累计 K / D / A</small>
                  <strong>
                    {career.kills}/{career.deaths}/{career.assists} <em>K/D {kdText}</em>
                  </strong>
                </div>
                <div>
                  <small>MVP / SVP</small>
                  <strong>
                    {career.mvps} / {career.svps}
                  </strong>
                </div>
                <div>
                  <small>杯赛夺冠</small>
                  <strong>{career.titles} 冠</strong>
                </div>
              </div>

              <div className="ut-ace-section">
                <div className="ut-ace-section-title">
                  <Award size={14} /> 主题荣誉刻印（{career.stamps.length}）
                </div>
                {career.stamps.length > 0 ? (
                  <div className="ut-ace-stamps" data-testid="ut-ace-stamps">
                    {career.stamps.map(sid => {
                      const def = THEME_BY_ID[sid as ThemeChallengeId]
                      return (
                        <span key={sid} className="ut-stamp-chip">
                          <Trophy size={12} />
                          <b>{def ? def.name : sid}</b>
                          {def && <small>{def.tag}</small>}
                        </span>
                      )
                    })}
                  </div>
                ) : (
                  <p className="ut-ace-empty">暂无主题荣誉刻印 · 在杯赛页参加「传奇主题挑战」并取胜即可永久镌刻</p>
                )}
              </div>

              <div className="ut-ace-section">
                <div className="ut-ace-section-title">
                  <Sparkles size={14} /> 生涯高光代表战（最多 3 场）
                </div>
                {career.highlights.length > 0 ? (
                  <div className="ut-ace-highlights" data-testid="ut-ace-highlights">
                    {career.highlights.map(h => (
                      <div key={h.id} className={'ut-highlight-row ' + h.result}>
                        <div className="ut-highlight-main">
                          <b>{tours[h.tour]?.name || h.tour}</b>
                          <span>
                            vs {h.opponent} · {mapNames[h.map] || h.map}
                          </span>
                        </div>
                        <div className="ut-highlight-stat">
                          <strong>
                            {h.score} {h.result === 'win' ? '胜' : '负'}
                          </strong>
                          <span>
                            {h.k}/{h.d}/{h.a} · ACS {h.acs}
                          </span>
                          {h.badge && <em className={'ut-hl-badge ' + h.badge.toLowerCase()}>{h.badge}</em>}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="ut-ace-empty">
                    尚未随队出战杯赛 · 编入梦之队征战杯赛即可自动镌刻真实战绩与高光代表战（含惜败局 SVP 记忆）
                  </p>
                )}
              </div>

              {ownedCard && save && (
                <div className="ut-foil-box" data-testid="ut-foil-panel">
                  <div className="ut-ace-section-title">
                    <Shield size={14} /> 满图鉴纪念烫印（{dexCount(c)} / {pool.length}）
                  </div>
                  {career.foil ? (
                    <p className="ut-foil-done">
                      <Check size={14} /> 已加装专属全息鎏金纪念烫印边框（纯视觉荣誉 · 保留全部战绩与刻印）
                    </p>
                  ) : !fullDex ? (
                    <p className="ut-ace-empty">
                      点亮全部 {pool.length}/{pool.length} 基础图鉴后解锁，消耗 1 张同品质多余副本为已出战或夺冠卡牌加装典藏全息鎏金烫印边框。
                    </p>
                  ) : career.matches <= 0 && career.titles <= 0 ? (
                    <p className="ut-ace-empty">该卡尚未出战或夺冠，先随队打完至少 1 场杯赛后即可烫印。</p>
                  ) : (
                    <>
                      <p className="ut-foil-note">
                        消耗 1 张 {costGrade} 级多余副本（严守末张 / 锁定 / 首发 / 试阵备份保护），纯视觉荣誉，零属性变化。
                      </p>
                      {spares.length > 0 ? (
                        <div className="ut-foil-controls">
                          <select
                            aria-label="选择消耗的同品质多余副本"
                            value={activeCostId}
                            onChange={e => setFoilCostId(e.target.value)}
                          >
                            {spares.map(sid => (
                              <option key={sid} value={sid}>
                                {sid}（可用多余 ×{spareCopies(c, sid)}）
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            className="ut-main"
                            data-testid="ut-foil-apply-btn"
                            disabled={!!foilErr}
                            onClick={handleFoil}
                          >
                            <Sparkles size={15} />
                            确认纪念烫印
                          </button>
                        </div>
                      ) : (
                        <p className="ut-ace-empty">暂无可用的 {costGrade} 级多余副本（受保护卡不可消耗）</p>
                      )}
                    </>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </dialog>
  )
}

interface ExchangeProps {
  c: Club
  save: (next: Club) => boolean
  notify: (text: string) => void
}

export function LegendaryExchangePanel({ c, save, notify }: ExchangeProps) {
  const [grade, setGrade] = useState<ExchangeGrade>('S')
  const [targetId, setTargetId] = useState('')
  const [offers, setOffers] = useState<string[]>([])

  const st = exchangeStatus(c, grade)
  const activeTarget = targetId && st.eligibleTargets.includes(targetId) ? targetId : st.eligibleTargets[0] || ''
  const sparePool = byGrade[grade].filter(p => spareCopies(c, p.id) > 0)

  const usedCount = (id: string) => offers.filter(x => x === id).length
  const canAddOffer = (id: string) => offers.length < EXCHANGE_COST && usedCount(id) < spareCopies(c, id)

  function autoPickSpares() {
    const picked: string[] = []
    for (const p of sparePool.slice().sort((a, b) => a.ovr - b.ovr)) {
      const avail = spareCopies(c, p.id)
      for (let i = 0; i < avail && picked.length < EXCHANGE_COST; i++) {
        picked.push(p.id)
      }
      if (picked.length >= EXCHANGE_COST) break
    }
    if (picked.length < EXCHANGE_COST) {
      notify('可用同品质多余副本不足 4 张（末张 / 锁卡 / 首发 / 试阵备份 / 杯赛卡均受保护）')
      return
    }
    setOffers(picked)
  }

  const issue = canExchangeCard(c, grade, activeTarget, offers)

  function confirmExchange() {
    if (issue) {
      notify(issue)
      return
    }
    const next = exchangeCard(c, grade, activeTarget, offers)
    if (next === c) {
      notify('兑换校验未通过')
      return
    }
    if (save(next)) {
      setOffers([])
      setTargetId('')
      notify('传奇兑换成功 · 已点亮 ' + activeTarget + '（' + grade + ' 级终身剩余 ' + (st.remaining - 1) + ' 次）')
    }
  }

  return (
    <section className="ut-exchange-panel" data-testid="ut-exchange-panel">
      <div className="ut-exchange-head">
        <div>
          <small>LEGENDARY EXCHANGE · 同档 4 换 1 保底</small>
          <h2>高阶重复卡图鉴保底兑换</h2>
        </div>
        <div className="ut-exchange-tabs">
          {(['S', 'SSR'] as const).map(g => {
            const gSt = exchangeStatus(c, g)
            return (
              <button
                key={g}
                type="button"
                aria-pressed={grade === g}
                data-testid={'ut-exchange-tab-' + g}
                onClick={() => {
                  setGrade(g)
                  setTargetId('')
                  setOffers([])
                }}
              >
                {g} 级兑换（{gSt.ownedCount}/{gSt.totalCount} · 剩 {gSt.remaining}/{EXCHANGE_LIMIT} 次）
              </button>
            )
          })}
        </div>
      </div>

      <p className="ut-exchange-rule">
        阀门铁律：S 级图鉴 ≥ {EXCHANGE_GATES.S}/{byGrade.S.length}、SSR 级图鉴 ≥ {EXCHANGE_GATES.SSR}/{byGrade.SSR.length} 开启　·　严格同品质 4 换 1（禁止跨档）　·　S 与 SSR 终身各限兑 {EXCHANGE_LIMIT} 次　·　严守末张 / 锁卡 / 首发 / 试阵备份保护。
      </p>

      {!st.unlocked ? (
        <div className="ut-exchange-locked" data-testid="ut-exchange-locked">
          <Lock size={16} />
          <span>
            {grade} 级图鉴当前 {st.ownedCount} / {st.totalCount}，点亮至 {st.gate} / {st.totalCount} 后解锁同档 4 换 1 保底兑换。
          </span>
        </div>
      ) : st.remaining <= 0 ? (
        <div className="ut-exchange-locked">
          <Check size={16} />
          <span>{grade} 级传奇兑换已用完终身 {EXCHANGE_LIMIT} 次额度。</span>
        </div>
      ) : st.missingIds.length === 0 ? (
        <div className="ut-exchange-locked done">
          <Check size={16} />
          <span>{grade} 级图鉴已全部点亮（{st.ownedCount}/{st.totalCount}）！</span>
        </div>
      ) : (
        <div className="ut-exchange-body">
          <div className="ut-exchange-col">
            <strong>1. 选择未点亮 {grade} 级目标卡</strong>
            {st.eligibleTargets.length > 0 ? (
              <div className="ut-exchange-targets">
                {st.eligibleTargets.map(id => (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={activeTarget === id}
                    data-testid={'ut-exchange-target-' + id}
                    onClick={() => setTargetId(id)}
                  >
                    <b>{id}</b>
                    <small>
                      {cards[id]!.team} · OVR {cards[id]!.ovr}
                    </small>
                  </button>
                ))}
              </div>
            ) : (
              <p className="ut-ace-empty">当前无直接可兑换目标（剩余缺卡受专属 SBC 前置锁定）</p>
            )}
            {st.sbcLockedTargets.length > 0 && (
              <div className="ut-exchange-sbc-locks">
                {st.sbcLockedTargets.map(item => (
                  <span key={item.id}>
                    <Lock size={12} /> {item.id}：{item.reason}
                  </span>
                ))}
              </div>
            )}
          </div>

          <div className="ut-exchange-col">
            <div className="ut-exchange-col-head">
              <strong>
                2. 选择 4 张 {grade} 级多余副本（已选 {offers.length} / {EXCHANGE_COST}）
              </strong>
              <button type="button" className="ut-mini-btn" data-testid="ut-exchange-autofill" onClick={autoPickSpares}>
                <Sparkles size={13} /> 一键选满 4 张
              </button>
            </div>
            {offers.length > 0 && (
              <div className="ut-exchange-picked">
                {offers.map((id, i) => (
                  <button
                    key={id + '-' + i}
                    type="button"
                    onClick={() => setOffers(offers.filter((_, idx) => idx !== i))}
                    title="点击移除"
                  >
                    {id} ×
                  </button>
                ))}
              </div>
            )}
            {sparePool.length > 0 ? (
              <div className="ut-exchange-spares">
                {sparePool.map(p => {
                  const avail = spareCopies(c, p.id)
                  const left = avail - usedCount(p.id)
                  return (
                    <button
                      key={p.id}
                      type="button"
                      disabled={!canAddOffer(p.id)}
                      onClick={() => setOffers([...offers, p.id])}
                    >
                      <span>{p.id}</span>
                      <b>可用 {left}/{avail}</b>
                    </button>
                  )
                })}
              </div>
            ) : (
              <p className="ut-ace-empty">暂无可用 {grade} 级多余副本（末张、锁定、首发、试阵备份和杯赛阵容卡自动受保护）</p>
            )}
            <div className="ut-exchange-submit">
              <button
                type="button"
                className="ut-main"
                data-testid="ut-exchange-confirm"
                disabled={!!issue}
                onClick={confirmExchange}
              >
                <Repeat size={15} />
                确认 4 换 1 兑换 {activeTarget || ''}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}
