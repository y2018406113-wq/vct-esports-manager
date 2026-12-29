import { Chemistry } from './Honors'
import { activeCampaign, clearCampaignReport } from './campaignState'
import { lazy, Suspense, useState } from 'react'
import { Check, Coins, Lock, Shield, Sparkles, Star, Swords } from 'lucide-react'
import { MatchErrorBoundary } from '../components/broadcast/MatchErrorBoundary'
import type { Club } from './club'
import {
  abandonCampaign,
  CAMPAIGN_BY_ID,
  CAMPAIGN_CHAPTERS,
  CAMPAIGN_STAGES,
  campaignCleared,
  campaignLineupIssue,
  enterCampaign,
  isStageUnlocked,
} from './campaign'
import { Player } from './Collectibles'
import { DARK_SHARD_COST, PRISMATIC_STARLIGHT_COST, trained } from './development'
import { packs, type Pack } from './pool'
import type { Update } from './Session'

const CampaignSession = lazy(() => import('./CampaignSession'))

interface CampaignDeskProps {
  c: Club
  update: Update
  team: () => void
  open: (pack: Pack) => void
  notify: (text: string) => void
}

export function CampaignDesk({ c, update, team, open, notify }: CampaignDeskProps) {
  const [chapter, setChapter] = useState(() => {
    const run = activeCampaign(c)
    if (run) {
      return CAMPAIGN_BY_ID[run.stageId]?.chapter ?? 1
    }
    const cleared = campaignCleared(c)
    const nextStage = CAMPAIGN_STAGES.find(s => !cleared.includes(s.id))
    return nextStage?.chapter ?? 7
  })
  const [watch, setWatch] = useState(false)

  const cleared = campaignCleared(c)
  const activeRun = activeCampaign(c)
  const activeStage = activeRun ? CAMPAIGN_BY_ID[activeRun.stageId] : undefined
  const chapterMeta = CAMPAIGN_CHAPTERS.find(ch => ch.chapter === chapter)!
  const chapterStages = CAMPAIGN_STAGES.filter(s => s.chapter === chapter)

  function startStage(stageId: string) {
    if (c.cup?.status === 'active') {
      notify('当前有进行中的传奇杯赛，请先完成或放弃杯赛后再打战役')
      return
    }
    if (activeRun && activeRun.stageId !== stageId) {
      notify('当前有未完成的战役关卡，请先继续或放弃当前战役')
      return
    }
    const stage = CAMPAIGN_BY_ID[stageId]!
    if (!activeRun) {
      const issue = campaignLineupIssue(c.squad, stage)
      if (issue) {
        notify(issue)
        return
      }
      const runId = 'cmp-' + Array.from(crypto.getRandomValues(new Uint32Array(2)), n => n.toString(16)).join('-')
      if (!update(cur => enterCampaign(cur, stageId, runId))) {
        notify('本机保存失败，请检查本地存储')
        return
      }
    }
    setWatch(true)
    window.scrollTo(0, 0)
  }

  function leaveSession() {
    setWatch(false)
    update(clearCampaignReport)
    window.scrollTo(0, 0)
  }

  if (watch && c.campaignRun) {
    return (
      <MatchErrorBoundary mode="VCT 传奇战役" onExit={leaveSession}>
        <Suspense fallback={<p role="status" className="p-6">准备战役转播间…</p>}>
          <CampaignSession club={c} update={update} exit={leaveSession} open={open} />
        </Suspense>
      </MatchErrorBoundary>
    )
  }

  return (
    <section className="ut-campaign" data-testid="ut-campaign-desk">
      <div className="ut-market-head">
        <div>
          <small>VCT LEGEND CAMPAIGN · 7 章 28 关历史与炼狱试炼战役</small>
          <h1>
            传奇战役 <em>{cleared.length} / {CAMPAIGN_STAGES.length} ★</em>
          </h1>
        </div>
        <div className="ut-market-actions">
          <span className="ut-market-pill">
            <Coins size={14} /> {(c.coins ?? 0).toLocaleString()} VC
          </span>
          <span className="ut-market-pill dark">
            <Sparkles size={14} /> 暗物质碎片 {c.darkShards ?? 0} / {DARK_SHARD_COST}
          </span>
          <span className="ut-market-pill dark">
            <Sparkles size={14} /> 永恒星辉 {c.prismaticShards ?? 0} / {PRISMATIC_STARLIGHT_COST}
          </span>
          <button type="button" className="ut-mini-btn" onClick={team}>
            调整首发阵容
          </button>
        </div>
      </div>

      <Chemistry lineup={activeRun?.lineup??c.squad} training={c.training}/>
      {activeRun && activeStage && (
        <div className="ut-trial-strip" data-testid="ut-campaign-active-banner">
          <span>
            进行中战役：第 {activeStage.chapter} 章 · {activeStage.title}（BO{activeStage.bestOf} vs {activeStage.enemyName}）
          </span>
          <div className="flex gap-2">
            <button type="button" className="ut-main" onClick={() => setWatch(true)}>
              继续战役 →
            </button>
            <button
              type="button"
              className="ut-mini-btn"
              onClick={() => {
                if (window.confirm('放弃当前未完成的战役关卡？')) update(cur => abandonCampaign(cur))
              }}
            >
              放弃本场
            </button>
          </div>
        </div>
      )}

      <div className="ut-chapters" role="tablist" aria-label="选择战役章节" data-testid="ut-campaign-chapters">
        {CAMPAIGN_CHAPTERS.map(ch => {
          const chStages = CAMPAIGN_STAGES.filter(s => s.chapter === ch.chapter)
          const chCleared = chStages.filter(s => cleared.includes(s.id)).length
          const unlocked = isStageUnlocked(c, chStages[0]!.id)
          return (
            <button
              key={ch.chapter}
              type="button"
              aria-pressed={chapter === ch.chapter}
              className={unlocked ? '' : 'locked'}
              data-testid={'ut-chapter-btn-' + ch.chapter}
              onClick={() => setChapter(ch.chapter)}
            >
              <small>第 {ch.chapter} 章</small>
              <strong>
                {!unlocked && <Lock size={12} className="inline mr-1" />}
                {ch.title}
              </strong>
              <span>{chCleared} / 4 ★</span>
            </button>
          )
        })}
      </div>

      <div className="ut-chapter-banner">
        <div>
          <small>{chapterMeta.era}</small>
          <h2>
            第 {chapterMeta.chapter} 章 · {chapterMeta.title}
          </h2>
          <p>{chapterMeta.summary}</p>
          {chapterMeta.chapter===7 && <p>炼狱备战 · 七图平均熟练度超过 82 后，每满 1 点，本场攻防战术 +1，最高 +10。</p>}
        </div>
        <div className="ut-chapter-squad">
          <span>当前首发（培养均评 {c.squad.every(Boolean) ? (c.squad.reduce((s, id) => s + trained(id, c.training).ovr, 0) / 5).toFixed(1) : '未满'}）</span>
          <div className="ut-chapter-squad-mini">
            {c.squad.map((id, idx) => (
              <span key={idx} className={id ? '' : 'empty'}>
                {id ? <Player id={id} training={c.training} foil={!!c.legacy?.[id]?.foil} /> : '空'}
              </span>
            ))}
          </div>
        </div>
      </div>

      <div className="ut-stage-grid" data-testid="ut-campaign-stages">
        {chapterStages.map(stage => {
          const unlocked = isStageUnlocked(c, stage.id)
          const done = cleared.includes(stage.id)
          const issue = unlocked ? campaignLineupIssue(c.squad, stage) : '需先通关上一关解锁'
          const isRunningThis = activeRun?.stageId === stage.id
          return (
            <article
              key={stage.id}
              className={'ut-stage-card' + (done ? ' cleared' : '') + (!unlocked ? ' locked' : '') + (stage.bestOf === 5 ? ' is-bo5' : '')}
              data-testid={'ut-stage-card-' + stage.id}
            >
              <div className="ut-stage-top">
                <span>
                  {stage.chapter}-{stage.indexInChapter + 1} · {stage.subtitle}
                </span>
                <b className={stage.bestOf === 5 ? 'ut-road-bo5' : ''}>
                  {stage.bestOf === 5 ? 'BO5 决战' : 'BO' + stage.bestOf}
                </b>
              </div>

              <h3>
                {done && <Star size={16} className="inline mr-1 text-amber-300" />}
                {stage.title}
              </h3>

              <div className="ut-stage-enemy">
                <strong>
                  <Swords size={14} /> {stage.enemyName} <em>OVR {stage.enemyOvr}</em>
                </strong>
                <small>{stage.enemyIds.join(' · ')}</small>
              </div>

              {stage.rule && (
                <div className="ut-stage-rule" data-testid={'ut-stage-rule-' + stage.id}>
                  <Shield size={13} /> 构筑规则：{stage.rule.label}
                </div>
              )}

              <div className="ut-stage-rewards">
                <div className={'ut-reward-line' + (done ? ' claimed' : '')}>
                  <b>{done ? '✓ 首通已领' : '★ 首通大礼'}</b>
                  <span>
                    +{stage.firstClear.coins} VC · +{stage.firstClear.darkShards} 暗物质碎片
                    {stage.firstClear.prismaticShards ? ' · +' + stage.firstClear.prismaticShards + ' 永恒星辉' : ''}
                    {stage.firstClear.pack ? ' · ' + packs[stage.firstClear.pack].name + ' ×1' : ''}
                  </span>
                </div>
                <div className="ut-reward-line replay">
                  <b>重玩收益</b>
                  <span>
                    胜 +{stage.replayCoins} VC · +{stage.replayXp} 经验{stage.replayStarlight ? ' · +' + stage.replayStarlight + ' 永恒星辉' : ''} · 记录王牌履历
                  </span>
                </div>
              </div>

              <div className="ut-stage-foot">
                {!unlocked ? (
                  <button type="button" className="ut-mini-btn" disabled>
                    <Lock size={13} /> 通关上一关解锁
                  </button>
                ) : isRunningThis ? (
                  <button type="button" className="ut-main" onClick={() => setWatch(true)}>
                    继续本关 →
                  </button>
                ) : issue ? (
                  <div className="ut-stage-issue">
                    <small>{issue}</small>
                    <button type="button" className="ut-mini-btn" onClick={team}>
                      前往编队调整
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    className={done ? 'ut-mini-btn' : 'ut-main'}
                    data-testid={'ut-stage-play-' + stage.id}
                    disabled={!!activeRun || c.cup?.status === 'active'}
                    onClick={() => startStage(stage.id)}
                  >
                    {done ? (
                      <>
                        <Check size={13} /> 重玩本关 →
                      </>
                    ) : (
                      '开始挑战 →'
                    )}
                  </button>
                )}
              </div>
            </article>
          )
        })}
      </div>
    </section>
  )
}
