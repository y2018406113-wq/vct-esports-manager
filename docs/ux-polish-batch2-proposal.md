# 体验打磨第二批提案

以下数据来自本地一次性生涯，基线为 `d95608b7b6826b27a9404cafab0eab93c5205d83`。三个方向均待确认。本批不调整数值、新闻条件或视图模式。

## 1. 资金节奏

### 当前规则

- `src/store/clubFinance.ts` 的 `matchPrize`、`commercialIncome`、`runningCosts`、`postSettlement` 分别判断奖金、赛段与年度分成、支出和去重入账。常规赛每胜 4,000，赛区、大师赛、全球冠军赛夺冠分别为 42,000、95,000、220,000。启点及两个赛段每期固定联盟 18,000、赞助保底 8,000，年末固定 32,000 和 16,000，另有表现加成。可选赞助走 `src/store/seasonSponsor.ts` 的 `signSeasonSponsor` / `settleSeasonSponsor`，未签不补算。
- `vctPayroll` 的年薪帽 180,000，超额前 45,000 和剩余部分分档计税。轻松免税，标准 50% / 100%，硬核 75% / 150%。基础年维护费 28,000，精英附加费最高 50%。薪资、维护费和税按四期累计取整，已预付部分跳过，保护资金为 8,000。局内购买不经过该账本。
- `src/store/grassroots.ts` 的 `afterChallengersResult` / `settleGrassrootsFinance` 在次级赛区完赛时统一结算。基础 27,000，每胜 1,600（最多 12 胜），每场 900（最多 16 场），联赛冠军 10,000，晋升冠军 22,000。工资后再扣最多 6,000 维护费，保留 8,000。次级奖金不能归到某一场战报。

### 首季样本（游戏币）

| 生涯 | 难度 | 期初 | 收入（含奖金） | 其中奖金 | 支出 | 期末 | 净变动 |
|---|---|---:|---:|---:|---:|---:|---:|
| 经典 EDG | 轻松 | 760,000 | 133,500 | 4,000 | 113,800 | 779,700 | +19,700 |
| 经典 EDG | 标准 | 760,000 | 139,750 | 8,000 | 113,800 | 785,950 | +25,950 |
| 经典 EDG | 硬核 | 760,000 | 133,500 | 4,000 | 113,800 | 779,700 | +19,700 |
| CN 草根 | 轻松 / 标准 / 硬核各一档 | 72,000 | 64,000 | 10,000 | 40,100 | 95,900 | +23,900 |

复现按 `scripts/qa-v520-career.mjs` 的 Vite SSR 和线性同余随机数方法。加载模块前将 `Math.random` 设为下列函数，每档 `resetStore()` 后将种子重置为 20261224。依表顺序先跑 EDG 三档再跑草根三档。

```js
let seed = 20261224;
const rng = () => ((seed = (Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
```

调用 `src/store/useCareerStore.ts` 的 `startNewCareer('edg','local-sample')` 或 `startGrassrootsCareer({region:'CN',name:'惊涛训练队',shortName:'TIDE',primaryColor:'#194073',secondaryColor:'#E4A54D'})`。开档后分别 `setCareerDifficulty('relaxed'|'standard'|'hardcore')`，不签赞助、不手动交易或训练。EDG 循环 `simulateCurrentStage(rng)` 至 COMPLETED，草根循环 `advanceChallengersRound('CN')` 至赛区 complete，均在跨年前停止。取 `clubFinance.ledger.slice(1)` 按正负累加，核对期末余额。完整本地记录在 `qa/ux.local/baseline.log`，脚本为同目录 `sample.mjs`。

**建议先不全面削减收入，针对「经济过松」先做可控的 A/B。** 这一组样本只覆盖一个种子：EDG 标准档期末增加 25,950（初始预算的 3.4%），草根冠军增加 23,900（33.2%），无法证明不同成绩、球队或多年档普遍滚雪球。第一个备选只对一级联赛标准/硬核档的年度俱乐部维护费做差异化试验：标准档原基础 28,000 上浮 10%（+2,800/年），硬核上浮 20%（+5,600/年）；轻松档与次级/青训不变，沿用原现有四期计费、工资帽、税阶、救助及合同规则。第二个独立备选，对高声望、多冠军、高薪球队仅调整既有豪门运营溢价系数，而非压低所有球队赞助或奖金。不得同时叠加试验，以便识别真正影响。上述为预算静态估算，尚未验证模拟结果。若数据表明真正的松弛来自初始现金过高，应单独测试仅新开档的起始预算，而不对旧档现有余额追溯扣款。
验证应覆盖三档难度、强弱队与草根各 30 个种子，连续五季，分别统计最低余额、财政救助率、被迫出售率、可续约人数和晋升率。对齐同一赛程后比较，只在新赛季边界切换参数，验证已预付合同和老赞助只结算一次。

## 2. ACS 分布与新闻频率

实况由 `src/engine/CombatScore.ts` 的 `addCombatDamage`、`addCombatKill`、`addCombatUtilityAssist` 和 `completeACS` 统计。实际伤害加分，击杀按敌方存活数计 70–150，同回合后续击杀再加 50，非伤害助攻加 25。赛程快算在 `src/store/tournamentEngine.ts` 的 `simulateSeriesResult` / `simulateSingleMapScore` 传入 reportSeed，调用 `src/engine/reportTelemetry.ts` 的 `quickReport` 独立估算选手事件。纯比分图没有该统计。下表对 `src/store/matchReports.ts` 中有完整回合的战报逐人取 `metric(row,'acsPoints') / row[3]`，分位数按升序下标 floor(n×q)，每个选手每场计一条。

| 样本 | 系列赛 / 人次 | P10 | P50 | P90 | P99 | 单场最高 ≥285 / ≥295 / ≥300 |
|---|---:|---:|---:|---:|---:|---:|
| EDG 档全联盟轻松 | 522 / 5,220 | 141.3 | 194.4 | 257.7 | 312.1 | 169 / 119 / 93 |
| 标准 | 522 / 5,220 | 141.8 | 194.5 | 255.2 | 312.8 | 156 / 109 / 90 |
| 硬核 | 522 / 5,220 | 141.3 | 194.7 | 256.6 | 314.8 | 160 / 123 / 93 |
| 草根 CN 轻松、标准各 | 40 / 400 | 149.0 | 195.6 | 245.9 | 291.3 | 8 / 3 / 3 |
| 草根 CN 硬核 | 40 / 400 | 148.7 | 196.4 | 244.9 | 290.4 | 7 / 2 / 2 |

**与已有检验口径对照。** 按 `src/engine/reportTelemetry.test.ts` 的 2026 同赛区两两配对，用 `fixtureSeed(2026,'acs:'+a.id+':'+b.id,a.id,b.id)` 同时作为 seed、reportSeed 跑 BO3，再按 `createMatchReport` 取值。普通组（OVR < 88）2,123 人次均值 190.08，项目区间 175–210。明星组 517 人次均值 227.40，区间 200–265。控场及先锋 1,111 人次均值 183.99，区间 155–195，此组与前两组重叠。上述区间来自仓库测试，不能当作职业赛事观测分布。

另按 `ALL_MAP_IDS` 遍历 13 图，每图让经典 EDG 对 FPX 打一张实况和一张带估算的快算图。取 `seed='ux-20261224-'+mapId`，`MatchSimulator` 以此作为 matchId 和 seed，BO3 首图为目标图、后接列表其余前两图，控制 A 方，购买期 0、回合间 0.1 秒。用 `fastForwardMap()` 后取首图 playerTotals。快算调用 `simulateSingleMapScore(a,b,mapId,createSeededRng(seed),false,{forceStartingAttackSide:'A',reportSeed:seed})`，取 reportStats.players。实况和快算各 130 人图，均值 212.16 / 196.80，P50 为 202.90 / 192.50，P90 为 308.83 / 281.90，≥285 的人图数为 23 / 11。详见本地 `qa/ux.local/acs.mjs` 和 `acs.log`。单图波动大，两路径事件流不同，这个对阵不足以估计全联盟偏差。没有找到同口径、覆盖 13 图的真实比赛逐回合样本。

`src/store/careerNewsEvents.ts` 的 `resultNewsEvents` 传入比赛证据。`src/store/leagueNews.ts` 的 `resultArticles` 只对所有地图有来源、选手打满的系列赛检查最高 ACS。爆冷要求赛前均评分差至少 5。磨合新闻要求败方磨合低于 80%，且均评至少 86 或高出胜方至少 3。连胜在 3 场和每个 5 的倍数触发。`addLeagueNews` 去重并只保留 80 条，`src/components/lobby/CareerNews.tsx` 的 `CareerNews` 和 `NewsCenter` 负责展示。

在开赛前订阅 store，每次写入以新闻 id 去重累计。轻松、标准、硬核分别观察到高 ACS 新闻 169、156、160 条，连胜 85、80、77 条，爆冷 2、9、4 条，磨合失利 2、1、1 条。草根 CN 三档没有观察到联赛新闻写入。不能用季末保留的 80 条估算全年触发率。

**建议先只试新闻门槛 285 → 295。** 静态重筛标准样本从 156/522（29.9%）降至 109/522（20.9%），少 47 条。备选 300 会降至 90/522（17.2%）。这些是同批战报重筛，尚未验证消息挤出和阅读效果。保留旧新闻、连胜与爆冷规则。先不改 ACS 公式或选手权重，避免影响 MVP、成长与荣誉。若后续证实快算头部过度集中，可独立对照 `rows` 中 OVR 权重系数 0.035 与 0.034，保持比分随机流不变，逐图核对胜率、半场、加时、经济及荣誉变化。13 图至少各 30 种子、攻守互换，按位置和强弱分组，混合系列赛仅计有证据的回合，旧档缺项不补算。

## 3. 观战室新手简洁视图（本轮仅方案）

`src/components/lobby/DisplayDensity.tsx` 已有全局密度设置，但它只改变行高与字号，不能解决观战室信息过多。建议在 `src/components/broadcast/LiveMatchView.tsx` 的 `NativeLiveMatchView` 实况控制栏新增「简洁 / 完整」开关，默认完整，首次新手引导可建议开启；独立本机偏好（例如 `vct:live-view-density`），随时恢复，旧档不迁移。保持同一个模拟实例和 `LiveArenaMap` 画布，不因切换视图重挂载、重启或重新抽随机数。

- 简洁模式保留比分/回合/时间、2D/2.5D 战场、双方五人血量/存活状态、击杀与残局提示、暂停/速度、自动模拟/真·秒结算、赛后统计入口。现有 `TeamRosterSidebar` 仅展示基础身份、角色、血量、枪械和击杀，其余详细属性点开查看；移动端通过两队折叠或切换减少纵向挤压，实时保持双方存活人数。
- 原生 `CoachConsole`（`mdm-live-coach`）保持可达，默认收起高级操作而非删除：保留战术暂停、常用攻防指令；绝活战术、标点、经济细则、详细选手微操收在「进阶指挥」中。`mdm-pov`、`mdm-director` 的详细 POV、解说和机位选项默认折叠，可独立展开，关键赛点/高光与击杀保留。`jump-to-coach` 先展开对应区再滚动并聚焦，`CoachControlDialog`、BP 和 `PostMatchSummaryModal` 全功能保持。
- 1920×1080 与 390×844 实测首屏是否能同时看到沙盘、比分、常用控制；核对折叠与恢复、键盘焦点、教练指令、2D/2.5D 切换、WebGL 回退、后台继续推进。相同种子与操作次序对比完整/简洁结果及存档摘要，要求一致；无横向溢出、零黑屏、零额外存档或结算写入。先记录实际首屏高度与点击数，再决定默认展示范围，不承诺未经实测的性能收益。
