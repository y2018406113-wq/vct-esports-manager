# 地图覆盖审计（基线 7f645da）

> V3.4：下表记录旧快照，不是当前可玩性。当前 13 图已接入实况 2D；新增两图为原创平面示意，详见[当前覆盖与复验方法](map-coverage-current.md)。

基线：`7f645da`（读取方式：git show，路径均为 `git show 7f645da:<路径>`）。
复跑：`node scripts/audit-map-coverage.mjs`（重写本文档）。计数全部由脚本从基线源码/JSON 解析，不含手工录入；
无日期戳，输出确定。范围：经典库、历史库（2024–2027）、王朝库（沿历史年序复用同一批历史队，不另计分母）、
全部赛段字段与已注册图池。

## 1. 库与分母

| 库 | 队伍实例分母 | 说明 |
| --- | --- | --- |
| 经典库 `TEAMS_2026`（src/data/teams2026.ts） | 48（4 区 × 12） | 每队 `mapMastery` 含 8 张有布局地图 |
| 历史库 2024（season-2024.json，registration=verified） | 44 | 4 区已注册队 |
| 历史库 2025（season-2025.json，registration=verified） | 48 | 4 区已注册队 |
| 历史库 2026（season-2026.json，registration=verified） | 48 | 4 区已注册队 |
| 历史库 2027（season-2027.json，registration=incomplete） | 0 | 4 区已注册队；另有确认俱乐部 41 个（无 Team 对象、不可开赛） |
| 王朝库 | 与历史库同一批实例 | src/store/dynasty.ts 按年序 career 复用历史年队，不新增独立队伍集 |
| 合计 `Team.mapMastery` 实例 | 188 | 经典 48 + 历史 140（2027 为 0） |
| 历史实战样本库（historical-map-mastery.json，version=fa192307） | 140 | 仅 hist-* 队（2024 44 + 2025 48 + 2026 48）；与上表历史行同源，禁止与 `Team.mapMastery` 混算 |

## 2. 按地图：2D/底图、熟练度、攻防侧偏、历史实战

“有布局”指 `TacticalMapData.scoreOnly` 未置位（`hasTacticalLayout`）；导航节点数为源文件中 buildNavGraph 种子计数（calloutLabels 之前 `zone:` 出现次数）。
`Team.mapMastery` 为模拟熟练度存档值；“历史实战条目”为 historical-map-mastery.json 中有 score/samples/source 的条目数。

| 地图 | scoreOnly | 2D 布局（导航种子） | 底图 assetPath / manifest | 经典现行池 | MAP_SIDE_BIAS 攻/防 | Team.mapMastery 已给（经典/48、历史/140） | 历史实战条目/140 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| abyss | 否 | 有（60） | /assets/maps/abyss.png ✓ | 是 | 0.515/0.485 | 48/48、140/140 | 104/140 |
| ascent | 否 | 有（71） | /assets/maps/ascent.png ✓ | 否（已下架布局图） | 0.45/0.55 | 48/48、140/140 | 139/140 |
| bind | 否 | 有（67） | /assets/maps/bind.png ✓ | 是 | 0.48/0.52 | 48/48、140/140 | 135/140 |
| corrode | 否 | 有（56） | /assets/maps/corrode.png ✓ | 是 | 0.5/0.5 | 48/48、140/140 | 82/140 |
| haven | 否 | 有（73） | /assets/maps/haven.png ✓ | 是 | 0.5/0.5 | 48/48、140/140 | 132/140 |
| lotus | 否 | 有（68） | /assets/maps/lotus.png ✓ | 是 | 0.505/0.495 | 48/48、140/140 | 140/140 |
| summit | 否 | 有（69） | /assets/maps/summit.png ✓ | 是 | 0.48/0.52 | 48/48、140/140 | 47/140 |
| sunset | 否 | 有（55） | /assets/maps/sunset.png ✓ | 是 | 0.48/0.52 | 48/48、140/140 | 136/140 |
| icebox | 是 | 无（空几何） | 空（不在 manifest） | 否（历史池） | 0.5/0.5（中性占位） | 0/48、0/140 | 91/140 |
| breeze | 是 | 无（空几何） | 空（不在 manifest） | 否（历史池） | 0.5/0.5（中性占位） | 0/48、0/140 | 89/140 |
| split | 是 | 无（空几何） | 空（不在 manifest） | 否（历史池） | 0.5/0.5（中性占位） | 0/48、0/140 | 139/140 |
| fracture | 是 | 无（空几何） | 空（不在 manifest） | 否（历史池） | 0.5/0.5（中性占位） | 0/48、0/140 | 86/140 |
| pearl | 是 | 无（空几何） | 空（不在 manifest） | 否（历史池） | 0.5/0.5（中性占位） | 0/48、0/140 | 93/140 |

布局地图明细（activeInPool、地图文件攻防偏向、包点）：

| 地图 | activeInPool（地图文件） | 攻/防偏向（地图文件） | 包点 |
| --- | --- | --- | --- |
| abyss | true | 0.515/0.485 | A、B |
| bind | true | 0.48/0.52 | A、B |
| corrode | true | 0.5/0.5 | A、B |
| haven | true | 0.5/0.5 | A、B、C |
| lotus | true | 0.505/0.495 | A、B、C |
| summit | true | 0.48/0.52 | A、B |
| sunset | true | 0.48/0.52 | A、B |
| ascent | false | 0.45/0.55 | A、B |

熟练度取值域：经典库八图 64–96；历史库八图 66–85。五张 scoreOnly 图在经典/历史 `Team.mapMastery` 两库均为 0 已给（分母 48/140）。

## 3. 按图池：注册组合与 scoreOnly 构成

vctMapPools.ts：命名组合常数 11 个、显式池对象 15 个（id 已登记）、recordedPool 调用点 25 个（部分在 map/flatMap 内展开为多条赛区记录，脚本按组合常数引用次数计，见下）。

| 组合（标签） | 七图（按注册顺序） | scoreOnly/7 | 布局/7 |
| --- | --- | --- | --- |
| inline#8 | abyss、ascent、bind、corrode、haven、lotus、sunset | 0 | 7 |
| playoffs2024、inline#2、inline#5 | abyss、ascent、bind、haven、icebox、lotus、sunset | 1 | 6 |
| kickoff2026、inline#13 | abyss、bind、breeze、corrode、haven、pearl、split | 3 | 4 |
| classic-active (maps/index.ts) | abyss、bind、corrode、haven、lotus、summit、sunset | 0 | 7 |
| kickoff2025、inline#6 | abyss、bind、fracture、haven、lotus、pearl、split | 3 | 4 |
| early2024、inline#1、inline#3、inline#4 | ascent、bind、breeze、icebox、lotus、split、sunset | 3 | 4 |
| stage22025、inline#10、inline#12 | ascent、bind、corrode、haven、icebox、lotus、sunset | 1 | 6 |
| group2024 | ascent、bind、haven、icebox、lotus、split、sunset | 2 | 5 |
| playoffs12026、inline#14 | ascent、breeze、fracture、haven、lotus、pearl、split | 4 | 3 |
| stage12025、inline#9、inline#11 | ascent、fracture、haven、icebox、lotus、pearl、split | 4 | 3 |
| inline#7 | ascent、haven、icebox、lotus、pearl、split、sunset | 3 | 4 |
| group12026 | bind、breeze、fracture、haven、lotus、pearl、split | 4 | 3 |
| playoffs22026、inline#15 | split、summit、sunset、haven、lotus、ascent、abyss | 1 | 6 |
| group22026 | split、summit、sunset、haven、lotus、ascent、breeze | 2 | 5 |

命名组合常数在 vctMapPools.ts 中的引用次数（不含定义行）：

| 常数 | 引用次数 | 地图 |
| --- | --- | --- |
| early2024 | 6 | ascent、bind、breeze、icebox、lotus、split、sunset |
| group2024 | 4 | ascent、bind、haven、icebox、lotus、split、sunset |
| playoffs2024 | 2 | abyss、ascent、bind、haven、icebox、lotus、sunset |
| kickoff2025 | 1 | abyss、bind、fracture、haven、lotus、pearl、split |
| stage12025 | 2 | ascent、fracture、haven、icebox、lotus、pearl、split |
| stage22025 | 2 | ascent、bind、corrode、haven、icebox、lotus、sunset |
| kickoff2026 | 1 | abyss、bind、breeze、corrode、haven、pearl、split |
| group12026 | 2 | bind、breeze、fracture、haven、lotus、pearl、split |
| playoffs12026 | 2 | ascent、breeze、fracture、haven、lotus、pearl、split |
| group22026 | 3 | split、summit、sunset、haven、lotus、ascent、breeze |
| playoffs22026 | 1 | split、summit、sunset、haven、lotus、ascent、abyss |

### 2025 开赛（启点）七图与经典现行七图差异

经典现行七图（ACTIVE_MAP_IDS）：abyss、bind、corrode、haven、lotus、summit、sunset（scoreOnly 0/7）。
2025 启点七图（kickoff2025）：abyss、bind、fracture、haven、lotus、pearl、split（scoreOnly 3/7：fracture、pearl、split）。
共同 4 图：abyss、bind、haven、lotus；
仅 2025 启点：fracture、pearl、split；仅经典现行：corrode、summit、sunset。
即任务二补齐的 fracture/pearl/split 正是“2025 启点有、经典现行池无”的三张 scoreOnly 图。

## 4. 赛段与赛程分母（season-YYYY.json）

| 年 | 区 | registration | 队 | Stage1 fixtures（confidence） | Stage2 fixtures（confidence） |
| --- | --- | --- | --- | --- | --- |
| 2024 | CN | verified | 11 | 30（verified） | 25（verified） |
| 2024 | Pacific | verified | 11 | 30（verified） | 25（verified） |
| 2024 | Americas | verified | 11 | 30（verified） | 25（verified） |
| 2024 | EMEA | verified | 11 | 30（verified） | 25（verified） |
| 2025 | CN | verified | 12 | 30（verified） | 30（verified） |
| 2025 | Pacific | verified | 12 | 30（verified） | 30（verified） |
| 2025 | Americas | verified | 12 | 30（verified） | 30（verified） |
| 2025 | EMEA | verified | 12 | 30（verified） | 30（verified） |
| 2026 | CN | verified | 12 | 30（verified） | 30（verified） |
| 2026 | Pacific | verified | 12 | 30（verified） | 30（verified） |
| 2026 | Americas | verified | 12 | 30（verified） | 30（verified） |
| 2026 | EMEA | verified | 12 | 30（verified） | 30（verified） |
| 2027 | CN | incomplete | 0 | 无 | 无 |
| 2027 | Pacific | incomplete | 0 | 无 | 无 |
| 2027 | Americas | incomplete | 0 | 无 | 无 |
| 2027 | EMEA | incomplete | 0 | 无 | 无 |

2027 四区均为未完备（incomplete）、无 stages、无可开赛 Team，四区 confirmedClubs 合计见 §1；其全部赛事池在 vctMapPools.ts 中无登记（resolveVctMapPool 为 unverified）。

## 5. 历史实战缺项（按年 × 地图条目/分母）

分母为当年历史队总数；地图当年未入池即结构性为 0，不等同于“未核”。

| 地图 | 2024（/44） | 2025（/48） | 2026（/48） | 合计/140 | zeroSamples 条目 |
| --- | --- | --- | --- | --- | --- |
| abyss | 17 | 41 | 46 | 104 | 36 |
| ascent | 44 | 48 | 47 | 139 | 1 |
| bind | 41 | 47 | 47 | 135 | 5 |
| corrode | 0 | 47 | 35 | 82 | 14 |
| haven | 36 | 48 | 48 | 132 | 8 |
| lotus | 44 | 48 | 48 | 140 | 0 |
| summit | 0 | 0 | 47 | 47 | 1 |
| sunset | 44 | 44 | 48 | 136 | 4 |
| icebox | 43 | 48 | 0 | 91 | 1 |
| breeze | 42 | 0 | 47 | 89 | 3 |
| split | 44 | 47 | 48 | 139 | 1 |
| fracture | 0 | 44 | 42 | 86 | 10 |
| pearl | 0 | 47 | 46 | 93 | 3 |
| zeroSamples 按原因合计 | | | | 87 | banned=45、outside-pool=22、unplayed=13、no-samples=7 |

## 6. 缺项汇总（精确分母）

- scoreOnly（无 2D 布局、无底图）：breeze、fracture、icebox、pearl、split 共 5/13 图；底图 manifest 仅含 8 张布局图，scoreOnly 图 assetPath 为空。
- `Team.mapMastery` 模拟熟练度缺失：5 张 scoreOnly 图 × 188 队 = 940 个队伍-地图组合未给。任务二目标 fracture/pearl/split：3 × 188 = 564（其中经典 48 × 3 = 144）；icebox/breeze 的 2 × 188 = 376 不在任务二范围（完成后仍缺，见下）。
- 攻防侧偏：scoreOnly 图 5/5 为 0.5/0.5 中性占位（无按图侧偏数据）；布局图 corrode、haven 同为 0.5/0.5 中性，其余布局图有非中性偏向。队伍侧仅有全局 attackRating/defenseRating，无按图攻防拆分（188/188 队缺按图侧偏）。
- 历史实战：140 队-年实例中，逐图条目见 §5；2027 无实战条目（无队、无池）。经典库无 hist-* 实战条目（该库为模拟阵容，实战分母不适用）。
- 2027：0 可开赛队、四区 incomplete、图池未登记，全部地图缺项（分母 0，不产生条目）。

## 7. 任务二模拟参数（与 simulationProfiles.ts 同步）

对已给值保留、不改写历史实战条目；仅补 fracture/pearl/split 三个模拟字段，公式由本队八图均值与攻防评级差推导（常量与 `src/data/maps/simulationProfiles.ts` 一致）：

- 熟练度：`round(clamp(mean(八图已给值, 无则 75) + (attackRating-defenseRating) × w, 0, 100))`，w = fracture 0.6、pearl 0.35、split 0.15。
- 侧偏：`teamSideDelta = clamp((attackRating-defenseRating) × c, ±0.015)`，c = fracture 0.0016、pearl 0.0011、split 0.0007；非三图返回 0。

| 图 | 模拟熟练度取值域（经典48+历史140） | teamSideDelta 取值域 |
| --- | --- | --- |
| fracture | 71–90 | -0.0112 ～ 0.0128 |
| pearl | 72–89 | -0.0077 ～ 0.0088 |
| split | 72–88 | -0.0049 ～ 0.0056 |

经典库三图组合：48 × 3 = 144 组（基线时全部未给，补齐后应为 144/144）。

## 8. 方法与边界

- 图池“已登记”以 vctMapPools.ts 的命名常数、显式池对象与 recordedPool 调用点为准；'unverified' 作用域（2027 全部、未核补丁/周次）未计入已登记组合。
- 本审计只读基线，不修改游戏数据；不复制任何外部地图资产。
- 脚本内模拟常量为任务二设计的内部参数，非真实胜率、非历史样本。
