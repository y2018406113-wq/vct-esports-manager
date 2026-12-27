import { currentMissions, missions } from './missions'
import { useState } from 'react'
import { CAMPAIGN_STAGES } from './campaign'
import { initial, type Club } from './club'
import { MAX_XP, evoWin } from './development'
import { ACTIVE_MAP_POOL, MAP_MASTERY_CAP, type ClubMapMastery } from './mapMastery'
import { darkMatterIds, packKeys, peakIds, pool } from './pool'
import './sandbox.css'

type Props = {
  c: Club
  save: (next: Club) => boolean
  notify: (text: string) => void
}

export default function SandboxPanel({ c, save, notify }: Props) {
  const [open, setOpen] = useState(false)

  function grantResources() {
    const next: Club = {
      ...c,
      coins: (c.coins ?? 0) + 100000,
      shards: (c.shards ?? 0) + 500,
      darkShards: (c.darkShards ?? 0) + 500,
    }
    if (save(next)) notify('🧪 资源拉满：+100,000 VC · +500 冠军碎片 · +500 暗物质碎片')
  }

  function grantAllCards() {
    const owned = { ...c.owned }
    for (const card of pool) {
      owned[card.id] = Math.max(owned[card.id] || 0, 5)
    }
    const next: Club = {
      ...c,
      owned,
      peak: peakIds[0],
      peaksOwned: [...peakIds],
      darkOwned: [...darkMatterIds],
    }
    if (save(next)) notify('🧪 全图鉴已解锁：96 基础卡 ×5 + 3 巅峰 + 6 暗物质黑卡')
  }

  function maxAllTraining() {
    const training = { ...c.training }
    let count = 0
    for (const card of pool) {
      if (!c.owned[card.id]) continue
      const prev = training[card.id]
      training[card.id] = {
        ...prev,
        xp: MAX_XP,
        path: prev?.path ?? 'strike',
      }
      count += 1
    }
    if (!count) {
      notify('请先点击「全图鉴 & 副本」或拆包获得基础卡')
      return
    }
    if (save({ ...c, training })) notify(`🧪 已将全部 ${count} 张已持有基础卡拉满 Lv.4 满级 + 专精`)
  }

  function maxAllMaps() {
    const mapMastery = Object.fromEntries(
      ACTIVE_MAP_POOL.map(id => [id, MAP_MASTERY_CAP]),
    ) as ClubMapMastery
    if (save({ ...c, mapMastery })) notify('🧪 7 张现役排位图熟练度已全部拉满 92')
  }

  function unlockAllContent() {
    const allStageIds = CAMPAIGN_STAGES.map(s => s.id)
    const next: Club = {
      ...c,
      unlocked: 4,
      titles: Math.max(c.titles ?? 0, 4),
      played: Math.max(c.played ?? 0, 50),
      wins: Math.max(c.wins ?? 0, 40),
      laPlusWins: Math.max(c.laPlusWins ?? 0, 20),
      campaigns: {
        cleared: allStageIds,
        stars: allStageIds.length,
      },
    }
    if (save(next)) notify('🧪 已解锁五档杯赛与全部 24 关传奇战役')
  }

  function grantAllPacks() {
    const stock = { ...c.stock }
    for (const k of packKeys) {
      stock[k] = (stock[k] || 0) + 10
    }
    if (save({ ...c, stock })) notify(`🧪 已发放全套 ${packKeys.length} 种卡包各 ×10`)
  }

  function resetToFresh() {
    const fresh = initial()
    try {
      localStorage.removeItem('vct_ut_market_tokens')
    } catch {
      // ignore
    }
    if (save(fresh)) notify('🧪 已清空当前典藏档，恢复初始 5 包开荒状态')
  }

  return (
    <>
      <button
        type="button"
        className="ut-sandbox-fab"
        data-testid="ut-sandbox-toggle"
        aria-expanded={open}
        onClick={() => setOpen(v => !v)}
      >
        🧪 老板试玩破解台
      </button>
      {open && (
        <div className="ut-sandbox-drawer" role="region" data-testid="ut-sandbox-drawer" aria-label="老板试玩破解台">
          <div className="ut-sandbox-head">
            <strong>🧪 老板本地试玩破解台</strong>
            <button type="button" onClick={() => setOpen(false)}>
              收起
            </button>
          </div>
          <p className="ut-sandbox-sub">
            仅本地 4307 试玩版开放，可与 4306 互测全服玩家拍卖行。
          </p>
          <div className="ut-sandbox-grid">
            <button className="ut-sandbox-btn" onClick={()=>save({...c,tickets:(c.tickets??0)+5})}>+5 张选秀门票</button>
            <button className="ut-sandbox-btn" disabled={!c.evoTarget} onClick={()=>{
              const id=c.evoTarget!
              const stage=c.training![id]!.evo!.stage
              let next=c
              while(next.training![id]!.evo!.stage===stage)next=evoWin(next,[id],true,3)
              save(next)
            }}>一键推进当前 EVO 进化任务 1 阶段</button>
            <button type="button" className="ut-sandbox-btn" data-testid="ut-sb-missions" onClick={()=>{
              const m=currentMissions(c)
              for(const {id,target} of missions)m.progress[id]=target
              if(save({...c,missions:m}))notify('今日与本周进度已补齐，请到卡包仓库领取')
            }}>一键完成本周/今日任务</button>
            <button type="button" className="ut-sandbox-btn" data-testid="ut-sb-resources" onClick={grantResources}>
              <b>1. 资源拉满</b>
              <small>+100,000 VC · +500 冠军碎片 · +500 暗物质碎片</small>
            </button>
            <button type="button" className="ut-sandbox-btn" data-testid="ut-sb-allcards" onClick={grantAllCards}>
              <b>2. 全图鉴 &amp; 副本 ×5</b>
              <small>解锁全部 96 基础卡（×5）+ 3 巅峰 + 6 暗物质黑卡</small>
            </button>
            <button type="button" className="ut-sandbox-btn" data-testid="ut-sb-maxtrain" onClick={maxAllTraining}>
              <b>3. 全卡满级 + 专精</b>
              <small>所有已持有基础卡一键升至 Lv.4 满级专精</small>
            </button>
            <button type="button" className="ut-sandbox-btn" data-testid="ut-sb-maxmaps" onClick={maxAllMaps}>
              <b>4. 7 图熟练度满 92</b>
              <small>全部 7 张现役排位图拉满 92 绝活熟练度</small>
            </button>
            <button type="button" className="ut-sandbox-btn" data-testid="ut-sb-unlockall" onClick={unlockAllContent}>
              <b>5. 全关卡解锁</b>
              <small>一键开放五档杯赛与全部 24 关传奇战役</small>
            </button>
            <button type="button" className="ut-sandbox-btn" data-testid="ut-sb-allpacks" onClick={grantAllPacks}>
              <b>6. 全卡包 ×10</b>
              <small>全套 20 种卡包（含 8 种新包 / 豪华暗物质 / 五连礼盒）各 +10</small>
            </button>
            <button type="button" className="ut-sandbox-btn danger" data-testid="ut-sb-reset" onClick={resetToFresh}>
              <b>7. 秒测空白开荒</b>
              <small>清空当前典藏档，一键恢复 5 包新手状态</small>
            </button>
          </div>
        </div>
      )}
    </>
  )
}
