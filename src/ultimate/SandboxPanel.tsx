import { currentMissions, missions } from './missions'
import { useState } from 'react'
import { CAMPAIGN_STAGES } from './campaign'
import { initial, type Club } from './club'
import { MAX_XP, evoWin, ownedPrismatics } from './development'
import { ACTIVE_MAP_POOL, MAP_MASTERY_CAP, type ClubMapMastery } from './mapMastery'
import { darkMatterIds, packKeys, peakIds, pool, prismaticIds, type Pack } from './pool'
import './sandbox.css'

type Props = {
  c: Club
  save: (next: Club) => boolean
  notify: (text: string) => void
  onOpenWalkout?: (pack: Pack) => void
}

export default function SandboxPanel({ c, save, notify, onOpenWalkout }: Props) {
  const [open, setOpen] = useState(false)
  const [prismIdx, setPrismIdx] = useState(0)

  function grantResources() {
    const next: Club = {
      ...c,
      coins: (c.coins ?? 0) + 300000,
      shards: (c.shards ?? 0) + 500,
      darkShards: (c.darkShards ?? 0) + 1000,
      prismaticShards: (c.prismaticShards ?? 0) + 500,
    }
    if (save(next)) notify('🧪 资源拉满：+300,000 VC · +1,000 暗物质碎片 · +500 永恒星辉 · +500 冠军碎片')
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
      prismaticOwned: [...prismaticIds],
    }
    if (save(next)) notify('🧪 全图鉴已解锁：96 基础卡 ×5 + 3 巅峰 + 12 暗物质黑卡 + 4 幻彩永恒彩卡')
  }

  function demoPrismaticWalkout() {
    const heroId = prismaticIds[prismIdx % prismaticIds.length]!
    setPrismIdx(v => v + 1)
    const already = ownedPrismatics(c).includes(heroId)
    const nextPrism = already ? ownedPrismatics(c) : [...ownedPrismatics(c), heroId]
    const next: Club = {
      ...c,
      prismaticOwned: nextPrism,
      prismaticShards: (c.prismaticShards ?? 0) + (already ? 35 : 0),
      coins: (c.coins ?? 0) + (already ? 5000 : 0),
      result: {
        pack: 'dm_deluxe',
        ids: [heroId, '24首尔ZmjjKK', 'Life'],
        duplicates: [already, false, true],
        ...(already ? { prismaticCompensation: { id: heroId, starlight: 35, coins: 5000 } } : {}),
      },
    }
    if (save(next)) {
      setOpen(false)
      onOpenWalkout?.('dm_deluxe')
    }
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
    if (save(next)) notify('🧪 已解锁五档杯赛与全部 7 章 28 关（含第 7 章炼狱试炼 BO5）')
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
            <strong>🧪 老板本地试玩破解台（4314）</strong>
            <button type="button" onClick={() => setOpen(false)}>
              收起
            </button>
          </div>
          <p className="ut-sandbox-sub">
            仅本地 4314 破解试玩版开放，一键畅享 12 暗物质 + 4 幻彩永恒 + Walkout 4.0 + 炼狱第 7 章（正常 4313 生产包零破解代码）。
          </p>
          <div className="ut-sandbox-grid">
            <button type="button" className="ut-sandbox-btn" data-testid="ut-sb-prism-walkout" onClick={demoPrismaticWalkout}>
              <b>✦ 模拟开出幻彩永恒彩卡（Walkout 4.0）</b>
              <small>直接触发全屏棱镜裂变 + 双冲击波 + 64 星瀑演出（轮播 4 真神）</small>
            </button>
            <button type="button" className="ut-sandbox-btn" data-testid="ut-sb-allcards" onClick={grantAllCards}>
              <b>1. 全图鉴 + 12 暗物质 + 4 幻彩彩卡</b>
              <small>解锁 96 基础卡（×5）+ 3 巅峰 + 全 12 暗物质 + 全 4 幻彩永恒</small>
            </button>
            <button type="button" className="ut-sandbox-btn" data-testid="ut-sb-resources" onClick={grantResources}>
              <b>2. 资源拉满（+500 星辉 / +1,000 碎片）</b>
              <small>+300,000 VC · +1,000 暗物质碎片 · +500 永恒星辉 · +500 冠军碎片</small>
            </button>
            <button type="button" className="ut-sandbox-btn" data-testid="ut-sb-unlockall" onClick={unlockAllContent}>
              <b>3. 全关卡解锁（含第 7 章炼狱试炼）</b>
              <small>一键开放五档杯赛与全部 7 章 28 关 BO5</small>
            </button>
            <button type="button" className="ut-sandbox-btn" data-testid="ut-sb-maxtrain" onClick={maxAllTraining}>
              <b>4. 全卡满级 + 专精</b>
              <small>所有已持有基础卡一键升至 Lv.4 满级专精</small>
            </button>
            <button type="button" className="ut-sandbox-btn" data-testid="ut-sb-maxmaps" onClick={maxAllMaps}>
              <b>5. 7 图熟练度满 92</b>
              <small>全部 7 张现役排位图拉满 92 绝活熟练度</small>
            </button>
            <button type="button" className="ut-sandbox-btn" data-testid="ut-sb-allpacks" onClick={grantAllPacks}>
              <b>6. 全卡包 ×10</b>
              <small>全套 {packKeys.length} 种卡包（含豪华暗物质 / 五连礼盒）各 +10</small>
            </button>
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
