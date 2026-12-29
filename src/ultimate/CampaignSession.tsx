import { contracts, draftRules, formatOf, settleDraft, vault } from './draft'
import { activeCampaign, clearCampaignReport } from './campaignState'
import { useEffect, useRef, useState } from 'react'
import { LiveMatchView, type IndependentSession } from '../components/broadcast/LiveMatchView'
import { AudioEngine } from '../engine/AudioEngine'
import { createMatchStore } from '../store/useMatchStore'
import { activeBonds, type Club } from './club'
import { CAMPAIGN_BY_ID, settleCampaign } from './campaign'
import { darkMatter, pinnacle, prismatic } from './development'
import { Foil } from './Collectibles'
import { packs, type Pack } from './pool'
import { tactics } from './pressure'
import { Broadcast, createRelay, type Bulletin } from './Broadcast'
import { silence, unlock } from './sound'
import { spotlightFeed } from './events'
import type { Update } from './Session'
import './cup.css'

export default function CampaignSession({
  club,
  update,
  exit,
  open,
  draft=false,
}: {
  draft?: boolean
  club: Club
  update: Update
  exit: () => void
  open: (pack: Pack) => void
}) {
  const pendingSave = useRef<Parameters<Update>[0] | undefined>(undefined)
  const [unsaved, setUnsaved] = useState(false)
  function persist(change: Parameters<Update>[0]) {
    const ok = update(change)
    pendingSave.current = ok ? undefined : change
    setUnsaved(!ok)
  }
  function leave() {
    if (!pendingSave.current || window.confirm('最新进度尚未保存，离开会丢失未保存的进度。仍要离开吗？')) exit()
  }
  const [notice, announce] = useState('')
  const [bulletin, display] = useState<Bulletin>()
  const run = draft?club.draft!.run!:club.campaignRun!
  const patch=(c:Club,fields:Partial<typeof run>):Club=>draft
    ? {...c,draft:{...c.draft!,run:{...c.draft!.run!,...fields}}}
    : {...c,campaignRun:{...c.campaignRun!,...fields}}
  const stage = CAMPAIGN_BY_ID[run.stageId]!
  const [badge] = useState(() => draft?contracts[club.draft!.contract!].name+' · 保险箱 '+vault(club.draft!).coins+' VC · '+vault(club.draft!).shards+' 碎片':'传奇战役 · 第 ' + stage.chapter + ' 章 · ' + stage.title)
  const [active] = useState(() => activeBonds(run.lineup,draft?undefined:club.training))

  const [session] = useState<IndependentSession & { relay: ReturnType<typeof createRelay> }>(() => {
    const { match, preparation, live } = run
    const { id: matchId, teamA, teamB, firstBan } = match
    const bestOf = draft?formatOf(club.draft!):stage.bestOf
    if (
      live &&
      (live.matchId !== matchId ||
        live.teamAId !== teamA.id ||
        live.teamBId !== teamB.id ||
        live.isCareerMatch ||
        live.bestOf !== bestOf ||
        live.bo3.mapOrder.length !== bestOf)
    ) {
      throw Error('战役续播记录不匹配')
    }
    let pending = ''
    const feed = spotlightFeed(match)
    const current = (c: Club) => draft ? c.draft?.phase==='live'&&c.draft.run?.match.id===matchId : activeCampaign(c)?.match.id === matchId
    const relay = createRelay(feed, bestOf, active.includes('首尔之巅'), club.muted, run.aired, display, aired =>
      update(c => (current(c) ? patch(c,{aired}) : c)),
    )
    const tourTier = stage.chapter <= 1 ? 'tokyo' : stage.chapter === 2 ? 'la' : stage.chapter <= 4 ? 'seoul' : 'world'
    const rules=tactics(tourTier, !draft && stage.chapter < 7 && stage.indexInChapter >= 3 ? 2 : 1, text => {
        pending = text
      }, match, true)
    return {
      relay,
      rules:draft?draftRules(club.draft!,rules):rules,
      config: {
        matchId,
        teamA,
        teamB,
        bestOf,
        isCareerMatch: false,
        userSide: 'A',
        upperBracketAdvantageTeamA: false,
        bpCompleted: !!live,
        restoreState: live,
        mapOrder: live?.bo3.mapOrder,
        mapDrafts: live?.mapDrafts,
        coachNotes: live?.coachNotes,
      },
      firstBan,
      preparation,
      matchStore: createMatchStore(),
      audio: new AudioEngine({ initialMuted: club.muted }),
      observe: (frame, source) => {
        relay.observe(frame, source)
        if (pending) {
          if (source === 'live' && !document.hidden) announce(pending)
          pending = ''
        }
      },
      mute: muted => {
        relay.mute(muted)
        update(c => ({ ...c, muted }))
      },
      saveDraft: async (scope, preparation) =>
        scope === matchId &&
        update(c => (current(c) && !(draft?c.draft?.run:c.campaignRun)?.live ? patch(c,{preparation}) : c)),
      checkpoint: state =>
        persist(c => (current(c) ? patch(c,{live:state,preparation:undefined}) : c)),
      finish: snapshot => persist(c => draft?settleDraft(c,snapshot):settleCampaign(c, snapshot)),
    }
  })

  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => announce(''), 3200)
    return () => window.clearTimeout(timer)
  }, [notice])

  useEffect(() => {
    const clear = () => {
      if (document.hidden) session.relay.clear()
    }
    document.addEventListener('visibilitychange', clear)
    return () => {
      document.removeEventListener('visibilitychange', clear)
      session.relay.dispose()
      session.audio.dispose()
      silence()
    }
  }, [session])

  const [debut] = useState(!run.live)
  const star = run.lineup.map(id => prismatic(id) ?? darkMatter(id) ?? pinnacle(id)).find(Boolean)
  const settled = run.settled
  const warning = unsaved && (
    <div role="status" className="circuit-panel p-2">
      进度暂未保存，请检查浏览器存储权限和剩余空间，勿刷新或关闭页面。
      <button
        type="button"
        className="circuit-link min-h-11 px-3"
        onClick={() => {
          if (pendingSave.current) persist(pendingSave.current)
        }}
      >
        重试保存
      </button>
    </div>
  )

  return (
    <div
      className="ut-match"
      onPointerDownCapture={() => {
        if (!club.muted) unlock()
      }}
      onKeyDownCapture={() => {
        if (!club.muted) unlock()
      }}
    >
      {warning}
      <LiveMatchView
        session={session}
        broadcastSlot={
          <Broadcast
            star={debut ? star : undefined}
            badge={notice || (star ? (prismatic(star.id) ? '幻彩永恒 · ' : darkMatter(star.id) ? '暗物质 · ' : '巅峰 · ') + star.name + '　' : '') + badge}
            active={active}
            bulletin={bulletin}
          />
        }
        onExitToCareer={leave}
        resultFooter={
          <div className="ut-drops">
            {warning}
            {settled?.pack && (
              <div className="ut-bundle">
                <Foil pack={settled.pack} />
              </div>
            )}
            {draft&&settled&&<strong>{settled.score} · {club.draft!.wins} 胜 {club.draft!.losses} 败 · 赏金契约{club.draft!.met?'达成':'未达成'} · {club.draft!.phase==='end'?'折半入库':club.draft!.phase==='crown'?'封王待领奖':settled.won?'掠夺对手':'重整旗鼓'}</strong>}
            {!draft && settled && (
              <strong>
                {settled.won ? (settled.firstClear ? '★ 首通成功' : '重玩胜利') : '挑战惜败'} · +{settled.xp} 经验 · +
                {settled.coins} VC
                {settled.darkShards ? ' · +' + settled.darkShards + ' 暗物质碎片' : ''}
                {settled.prismaticShards ? ' · +' + settled.prismaticShards + ' 永恒星辉' : ''}
              </strong>
            )}
            <button type="button" className="circuit-link px-3" onClick={leave}>
              {draft?'返回掠夺选秀':'返回战役'}
            </button>
            {settled?.pack && (
              <button type="button" className="circuit-cta px-4" onClick={() => { if (update(clearCampaignReport)) open(settled.pack!) }}>
                拆{packs[settled.pack].name} →
              </button>
            )}
          </div>
        }
      />
    </div>
  )
}
