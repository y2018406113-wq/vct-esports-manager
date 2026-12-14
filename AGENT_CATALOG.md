# 选手工坊与实战 2.0：特工数据契约

核对日期：2026-12-13。工坊基线 `fd3e20c7` 的 `AGENTS` 有 **20 个可用 ID**，并非 23 个。以 [Riot 特工目录](https://playvalorant.com/en-us/agents/) 的英文名、定位和本项目确认的国服用字为准，补 10 个。没有创建选手、改写赛季 JSON 或改用网络头像。

## 两条分支共用的接口

- `src/data/agentCatalog.ts` 是 30 人的权威表，不依赖项目代码。导出 `AGENT_CATALOG`、`AGENT_META_BY_ID`、`canonicalAgentId`、`canonicalAgentPool`。各项有稳定英文小写 ID、双语名、定位、色值、内联 SVG 定位标识和兼容别名。图标为原创图形，不是官方肖像。
- `src/data/extendedAgents.ts` 是本作新增技能和经理模式参数，不是官方技能数值。实战 2.0 如已有 Sage 专项实现，保留该实现，只导入其余九名，不能把两条模拟器互相覆盖。
- 存档和补丁只写标准 ID。读入 `瑟符` 或 `零` 均得到 `cypher`，`尚博勒` 或 `尚勃勒` 变为 `chamber`，`K/O`、`KAY/O` 和 `kayo` 变为 `kayo`。大小写和首尾空白不影响解析。未知、空或规范化后重复的补丁整包拒绝，不部分写入。旧档只转换结构化的特工字段，不改选手 ID、历史解说和用户文字。
- 经典 v3 / 历史 v4 存档仍保存原始名单和可选覆盖层。职业生涯入口只读已投影的 `teams/freeAgents`，不要再按 ID 读静态名单。备战与对局恢复使用当时的 BP 和队伍快照，不覆盖为当前默认库。
- 原始历史名单 2024、2025、2026 年分别有 **30 / 26 / 50** 个贤者池条目，旧程序会在加载时滤掉。补齐目录后不再过滤这些合法项。这里指新读入的官方赛季数据，不强行重写旧存档中已保存的自定义选择。

## 四个定位

| 定位 | 全部国服展示名 |
|---|---|
| 决斗 9 | 捷风、雷兹、不死鸟、芮娜、夜露、霓虹、壹决、幻棱、遐思 |
| 先锋 7 | 猎枭、铁臂、斯凯、K/O、黑梦、盖可、钛狐 |
| 控场 7 | 炼狱、蝰蛇、幽影、星礈、海神、暮蝶、迷核 |
| 哨卫 7 | 贤者、零、奇乐、尚勃勒、钢锁、维斯、禁灭 |

## 本次新增的十项经理模拟

| 新增 | 默认实战路由 | 偏好地图 | BP 权重 / 快模系数 |
|---|---|---|---|
| 不死鸟 phoenix | E 弧光致盲 | haven / ascent / bind | +2 / 0.006 |
| 芮娜 reyna | C 睨视，击杀后按生命状态恢复或加速 | icebox / ascent / haven | +2 / 0.005 |
| 幻棱 waylay | C 减速区，E 短时机动 | lotus / split / sunset | +3 / 0.006 |
| 遐思 hush | E 干扰减速 | split / corrode / bind | +2 / 0.005 |
| 钛狐 tejo | C 前期侦察，E 区域限制 | lotus / bind / fracture | +3 / 0.006 |
| 海神 harbor | E 水盾烟幕 | pearl / breeze / abyss | +3 / 0.006 |
| 迷核 miks | E 声波烟幕，C 短程回复 | haven / corrode / sunset | +2 / 0.005 |
| 贤者 sage | Q 减速领域，E 交火后优先治疗队友，X 复活队友 | icebox / split / bind | +3 / 0.007 |
| 钢锁 deadlock | Q 感应陷阱，E 重力减速区 | ascent / abyss / split | +2 / 0.006 |
| 禁灭 veto | Q 禁锢陷阱，E 技能干扰 | corrode / haven / lotus | +2 / 0.005 |

上述路由遵守原有购买、充能和沉默约束，不能保证每个回合必定施放。技能抽象的是经理模拟里的团队效果，不逐帧复刻官方游戏。新技能参考各自的 Riot 特工页及 [Hush 公告](https://playvalorant.com/en-us/news/game-updates/valorant-patch-notes-1309/)、[Veto 公告](https://playvalorant.com/en-us/news/game-updates/valorant-patch-notes-11-07b/)。

BP 偏好权重只在原本就在选手池内、且地图匹配时启用。快模仍按原始五维 OVR 和实战适配差计算；只有**实际选中且在本人特工池**的新特工才附加 `系数 × 道具值 / 100` 的相对贡献，非偏好图减半。该项作用于单人评分，再取队伍均值，不直接加到胜率。没有修改 $200 击杀奖励。

## 实况模拟：30 套核心技能和终极技能

`src/engine/ProAbilities.ts` 的 `PRO_KITS` 使用上表对应的 30 个原有 ID。核心技能指本作的 E 槽，不是完整四技能复刻。技能名、消耗和点数来自原表，触发条件及场上效果按经理玩法建模。例如夜露的机动用移速模拟，壹决的单挑用双方交战限制模拟，控制技能可共享减速、视野或沉默结算。技能原型见 [Riot 特工目录](https://playvalorant.com/en-us/agents/)。

- 尚勃勒（本作显示“孤高狙击”）与捷风大招就绪时，自动购买跳过主武器。优先补甲和技能，保下的主武器可直接交给缺钱且无主武器的队友。开局启用临时攻击模式，不能作为掉落物带走。打空也可撤身，捷风要求撤退路径连通。
- 雷兹的清角有前摇，能迫使对手让位，爆点受墙体阻隔。霓虹开大后可高速移动中连续交战，击杀续时；看到她的防守者会尝试拉开距离。
- [贤者](https://playvalorant.com/en-us/agents/sage/)可让一名近处、可见的阵亡队友回场。施法结算前会再检查存活、距离、视线及沉默；保留已结算的死亡与击杀奖，不复制原武器和爆能器。治疗优先照顾刚脱战的低血队友，其次是自己。
- 临时效果不写入生涯持久字段；回合重新购买时清除。旧名映射、BP、快模、每次击杀 $200 奖励不变。

## 复核入口

- 类型检查：`node_modules/.bin/tsc --noEmit`
- 专项：`node_modules/.bin/vitest run src/store/agentCatalog.test.ts --maxWorkers=1`。逐位设招牌、各新增特工生成 BP、实体道具生效、推进真实模拟回合并恢复断点、快模、旧名兼容及拒绝坏补丁。
- 职业技能：`node_modules/.bin/vitest run src/engine/ProAbilities.test.ts --maxWorkers=1`。逐位测核心技能效果和 AI 开大，另测经济、撤身、复活前后胜负、战报和高光。
- 全量：`node_modules/.bin/vitest run --maxWorkers=1`。浏览器逐项点击、生产构建与发布冒烟属于独立 QA，不把引擎单测当成线上验收。
