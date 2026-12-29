import { Check, Eye, Sparkles, Star } from 'lucide-react'
import type { Club } from './club'
import { darkMatter, edition, held, pinnacle, prismatic } from './development'
import { packPreview, packs, type Pack } from './pool'

interface PackPoolModalProps {
  pack: Pack
  c: Club
  onInspect: (id: string) => void
  onClose: () => void
}

function pct(value: number): string {
  const scaled = value * 100
  if (scaled >= 10) return Number(scaled.toFixed(1)) + '%'
  if (scaled >= 1) return Number(scaled.toFixed(2)) + '%'
  return Number(scaled.toFixed(2)) + '%'
}

export function PackPoolModal({ pack, c, onInspect, onClose }: PackPoolModalProps) {
  const preview = packPreview(pack)
  const meta = packs[pack]
  const totalCount = preview.allIds.length
  const litCount = preview.allIds.filter(id => held(c, id)).length
  const unlitCount = totalCount - litCount
  const isGiftActive = Boolean(c.gifts?.[pack] && c.gifts[pack] === c.stock[pack])
  const isTargetLocked = 'target' in meta

  return (
    <div className="ut-screen ut-pool-screen" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="ut-pool-modal-title"
        className="ut-modal ut-pool-modal"
        data-testid="ut-pack-pool-modal"
        onClick={e => e.stopPropagation()}
      >
        <button type="button" className="ut-x" onClick={onClose} aria-label="关闭卡池预览">
          ×
        </button>

        <div className="ut-pool-head">
          <div>
            <small>PACK POOL PREVIEW · 实时派生卡池</small>
            <h2 id="ut-pool-modal-title">
              <Eye size={18} /> {meta.name} · 卡池预览
            </h2>
          </div>
          <div className="ut-pool-counter" data-testid="ut-pool-unlit-counter">
            <span>未点亮新卡</span>
            <strong>
              {unlitCount} <em>/ {totalCount}</em>
            </strong>
          </div>
        </div>

        <div className="ut-pool-rates" data-testid="ut-pool-rates">
          {preview.rates.prism > 0 && (
            <span className="rate-pill prism">
              <Sparkles size={12} /> 幻彩永恒 <b>{pct(preview.rates.prism)}</b>
            </span>
          )}
          {preview.rates.dark > 0 && (
            <span className="rate-pill dark">
              <Sparkles size={12} /> {pack==='deluxe_box'?'每包 ':''}暗物质黑卡 <b>{pct(preview.rates.dark)}</b>
            </span>
          )}
          {preview.rates.peak > 0 && (
            <span className="rate-pill peak">
              <Sparkles size={12} /> 98 巅峰直出 <b>{pct(preview.rates.peak)}</b>
            </span>
          )}
          {preview.rates.S > 0 && (
            <span className="rate-pill gradeS">
              S 红卡 <b>{pct(preview.rates.S)}</b>
            </span>
          )}
          {preview.rates.SSR > 0 && (
            <span className="rate-pill gradeSSR">
              SSR 金卡 <b>{pct(preview.rates.SSR)}</b>
            </span>
          )}
          {preview.rates.SR > 0 && (
            <span className="rate-pill gradeSR">
              主位 SR <b>{pct(preview.rates.SR)}</b>
            </span>
          )}
          <span className="rate-pill filler">
            其余 2 张副位：SR {pct(preview.rates.fillerSR)} · R {pct(preview.rates.fillerR)}
          </span>
        </div>

        <p className="ut-pool-sub">
          {isGiftActive
            ? '当前库存为新手首赠包（保底 77–82 区间 1 张 SR + 2 张 R）；常规比赛及兑换所得同款卡包按以下真实卡池与概率抽取。点击任意卡牌查看五维与特权。'
            : '每包 3 张（1 张主位 + 2 张副位），以下名单与概率 100% 由真实抽卡池动态派生。点击任意卡牌可查看五维与特权详情。'}
        </p>

        <div className="ut-pool-groups">
          {preview.groups.map(group => {
            const groupUnlit = group.cards.filter(item => !held(c, item.id)).length
            return (
              <section key={group.tier} className={'ut-pool-group tier-' + group.tier} data-testid={'ut-pool-group-' + group.tier}>
                <div className="ut-pool-group-head">
                  <strong>{group.label}</strong>
                  <span>
                    {group.headlinerRate > 0 ? '主位 ' + pct(group.headlinerRate) : '副位 ' + pct(group.fillerRate)}
                    {' · '}共 {group.cards.length} 张（未点亮 {groupUnlit}）
                  </span>
                </div>
                <div className="ut-pool-grid">
                  {group.cards.map(item => {
                    const card = edition(item.id)
                    if (!card) return null
                    const isPrism = !!prismatic(item.id)
                    const isDark = !!darkMatter(item.id)
                    const isPeak = !!pinnacle(item.id)
                    const owned = held(c, item.id)
                    const count = isPrism || isDark || isPeak ? (owned ? 1 : 0) : c.owned[item.id] || 0
                    return (
                      <button
                        key={item.id}
                        type="button"
                        className={'ut-pool-item grade' + card.grade + (isPrism ? ' is-prism' : isDark ? ' is-dark' : isPeak ? ' is-peak' : '') + (owned ? ' owned' : ' unlit')}
                        data-testid={'ut-pool-card-' + item.id}
                        onClick={() => onInspect(item.id)}
                      >
                        <div className="ut-pool-item-top">
                          <b className="ut-pool-ovr">{card.ovr}</b>
                          <span className="ut-pool-name">
                            {card.name}
                            {isPrism ? <em>幻彩永恒</em> : isDark ? <em>暗物质</em> : isPeak ? <em>98 巅峰</em> : card.event ? <em>{card.event}</em> : null}
                          </span>
                        </div>
                        <div className="ut-pool-item-meta">
                          <span>
                            {card.region} · {card.role} · {card.team}
                          </span>
                          {card.iglCalling >= 90 && <small className="ut-pool-igl">IGL {card.iglCalling}</small>}
                        </div>
                        <div className="ut-pool-item-foot">
                          {item.featured && (
                            <span className="ut-pool-tag featured">
                              <Star size={10} /> {isPrism ? '极罕彩蛋' : isDark ? '限定直出' : isPeak ? '彩蛋直出' : isTargetLocked ? '必出锁定' : '主题加权'}
                            </span>
                          )}
                          <span className={'ut-pool-tag ' + (owned ? 'owned' : 'missing')}>
                            {owned ? (
                              <>
                                <Check size={10} /> 已持有 ×{count}
                              </>
                            ) : (
                              '未点亮'
                            )}
                          </span>
                        </div>
                      </button>
                    )
                  })}
                </div>
              </section>
            )
          })}
        </div>
      </div>
    </div>
  )
}
