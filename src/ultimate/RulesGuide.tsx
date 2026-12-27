import { useCoachDialog } from '../components/lobby/useCoachDialog'
import { milestones, peakFusionTiers } from './development'
import { EXCHANGE_GATES } from './legacy'
import { byGrade, pool } from './pool'

export function RulesGuide({close}:{close:()=>void}){
  const ref=useCoachDialog()
  return <dialog ref={ref} className="ut-guide" aria-labelledby="ut-guide-title"
    onCancel={event=>{event.preventDefault();close()}}>
    <div className="ut-guide-title">
      <h2 id="ut-guide-title">传奇典藏 · 玩法与规则指南</h2>
      <button data-dialog-start onClick={close}>关闭</button>
    </div>
    <div className="ut-guide-body" tabIndex={0}>
      <section>
        <h3>01　3 步快速上手</h3>
        <p><b>拆包组队</b>　在卡包仓库拆完首赠 5 包，每包 3 张，还可在卡包商店用电竞币（VC）购买卡包。到「梦之队编队」点「一键最强编队」，选出 5 名不同选手。</p>
        <p><b>打杯赛与战役</b>　可从「CN 挑战杯」一路冲击五档杯赛，也可征战 6 大章节 × 4 关共 <b>24 关传奇战役</b>，赢卡包、电竞币（VC）、经验、冠军碎片与暗物质碎片。</p>
        <p><b>交易与进阶</b>　在「转会市场」淘低价卡或挂牌寄售赚溢价，在「成长中心」选专精、融合 98 巅峰并定向兑换 6 张暗物质黑卡。</p>
      </section>
      <section>
        <h3>02　卡牌品质与培养</h3>
        <p>常规培养上限为 R 85、SR 90、SSR 95、S 97。部分高基础 SSR 有保底成长，可超过 95，最高 97。</p>
        <p><b>红卡特权与 IGL 指挥</b>　S 级红卡享有杯赛本职特工命中 +2% 与培养上限 97（普通 SSR 上限 95），因此基础分相近时上限与实战更强；顶级 IGL 指挥（指挥 ≥ 90）的指挥价值不计入面板总评，但实战大幅提升全队战术与胜率。</p>
        <p><b>累计经验</b>　{milestones.map((xp,i)=>'Lv.'+(i+1)+'（'+xp+'）').join(' → ')}。Lv.2 解锁「突破」或「协防」专精，Lv.4 满级。</p>
        <p>杯赛档次越高，出场经验越多。输球也有经验，但比赢球少。重复卡可加速成长，不扣卡。</p>
      </section>
      <section>
        <h3>03　下一档杯赛怎么开？</h3>
        <p>场次按所有档位累计，以下条件需同时满足。四大国际杯赛总决赛均为真实 <b>BO5 五局三胜</b>（7 图 2 Ban 5 Pick），总决赛 BO5 胜场经验 +25%、夺冠额外 +1 冠军碎片。</p>
        <dl>
          <dt>CN 挑战杯</dt><dd>组好 5 人首发即可参赛 · 八强/半决赛/总决赛全 BO1</dd>
          <dt>东京大师赛</dt><dd>CN 1 冠 · 八强 BO1 / 半决赛 BO3 / 总决赛 BO5</dd>
          <dt>洛杉矶冠军赛</dt><dd>东京 1 冠，完赛 12 场 · 八强 BO3 / 半决赛 BO3 / 总决赛 BO5</dd>
          <dt>首尔巅峰殿堂</dt><dd>洛杉矶 1 冠，完赛 24 场，2 名 Lv.3 及以上 · 八强 BO3 / 半决赛 BO3 / 总决赛 BO5</dd>
          <dt>世界传奇全明星</dt><dd>首尔 1 冠，完赛 36 场，3 名 Lv.4 · 八强 BO3 / 半决赛 BO3 / 总决赛 BO5</dd>
        </dl>
      </section>
      <section>
        <h3>04　98 巅峰与暗物质黑卡怎么拿？</h3>
        <p>单套杯赛/战役阵容中，<b>「98 巅峰卡 + 暗物质黑卡」合计最多同时上阵 1 张至尊王牌</b>，且同名选手互斥。好友实时对决禁培养、禁巅峰、禁黑卡。</p>
        <p><b>98 至尊巅峰（3 张）</b>　金包 0.15% / 精选包 0.50% 直出（重复补 120 冠军碎片 + 1 精选包）；也可在成长中心通过满级母卡与冠军碎片融合（第 1–3 次依次提高门槛，直出不计次数）。</p>
        <p><b>暗物质黑卡（6 张 · 98–99 OVR）</b>　① 商店「暗物质黑卡限定包」（6,500 VC）1.20% 极稀有直出（重复补 200 暗物质碎片 + 2,500 VC）；② 通关 24 关传奇战役攒齐 100 暗物质碎片定向兑换（须持有对应选手任意基础版）；③ 转会市场极罕见刷新直购。</p>
        <details><summary>查看三次融合条件</summary>
          {peakFusionTiers.map((t,i)=><p key={t.played}>第 {i+1} 次　完赛 {t.played} 场，胜 {t.wins} 场，其中洛杉矶及以上 {t.laPlusWins} 胜，满级专精 {t.masters} 人，{t.shards} 碎片。</p>)}
        </details>
      </section>
      <section>
        <h3>05　收藏、试阵与兑换</h3>
        <p><b>我的王牌</b>　点开图鉴卡牌，翻面查看生涯履历、最多 3 场代表战和主题刻印。荣誉不加属性。</p>
        <p><b>传奇主题挑战</b>　根据持卡生成挑战。「一键试阵」先备份 5 人首发，杯赛结束或取消试阵后自动还原。</p>
        <p><b>传奇 SBC</b>　按任务要求提交多余卡。先预检首发冲突，有合适人选时可一键替补。</p>
        <p><b>电竞币与转会市场</b>　杯赛、24 关传奇战役与多余副本快卖（R 60 / SR 160 / SSR 480 / S 1,400 VC）均可获取电竞币（零充值纯单机）。转会市场每 2 场自动刷新 9 张动态行情卡（±20% 浮动），支持一口价秒拍；也可挂牌寄售多余卡（最多 5 单，1–2 场自动以 118%–135% 溢价成交，随时无损撤单）。</p>
        <p><b>传奇兑换</b>　图鉴点亮 S {EXCHANGE_GATES.S}/{byGrade.S.length} 或 SSR {EXCHANGE_GATES.SSR}/{byGrade.SSR.length} 后，开放对应档位多余卡 4 换 1，每档终身限 2 次。末张、锁卡、首发、试阵备份和寄售卡受保护。集齐 {pool.length}/{pool.length} 解锁全息鎏金纪念烫印。</p>
      </section>
      <section>
        <h3>06　好友实时对决</h3>
        <p>在主站创建房间，把 6 位房间号发给好友。经典战和公平房都只用 96 张基础卡，严格禁用培养加成、98 巅峰卡与暗物质黑卡。公平房还要求首发均评 ≤ 84，最多 1 张 S。</p>
        <p>通过全图 2.5D 转播指挥比赛。每队 VCT 教练战术暂停上半场 2 次，下半场重置为 2 次，加时 1 次。战术暗选保密，双方锁定后同步揭示。</p>
      </section>
    </div>
  </dialog>
}
