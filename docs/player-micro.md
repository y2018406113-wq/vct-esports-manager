# 个人实战倾向

**这是游戏偏好值，不是选手实测百分比或官方评分。** 经典名单有 240 名首发、1 名替补（KRÜ 的 Less）及 4 名自由人。每次按当前五维、位置、指挥身份、特质推演，未手工调查 245 人。所有人使用同一套决策规则，不按名字加命中或改经济。只在开局初始化缓存；不访问网络，不增加随机抽签。

## 校准依据

五个注册 ID 的定性参考采用 75% 设计锚点 + 25% 个人模型；配比和具体数字都是游戏设计，不是从访谈量化出的统计值。历史赛季用同一公开 ID，保留当季能力。分别参考：

- [ZmjjKK 自述喜欢主动提速](https://www.oneesports.gg/valorant/edward-gaming-strengths-champions-2022/)，游戏侧偏向抢第一步。
- [前队友 C0M 对 aspas 与 Demon1 进攻节奏的比较](https://www.thespike.gg/valorant/news/c0m-on-the-new-lev-i-think-max-demon1-is-more-aggressive-than-aspas-in-my-opinion/5840)，在游戏中设计为结合补位距离选择提速的决斗者。不是两位明星实测的强弱排序。
- [Less 关于控边与队友配合的示范报道](https://www.pichauarena.com.br/noticias/manual-less-lurkear-valorant/)，模拟控边、纪律与残局倾向。
- [nAts 关于观察轮转与单摸的访谈](https://www.oneesports.gg/valorant/how-to-lurk-like-a-pro-from-nats-guide/)，侧重等情报后截回防。
- [Boaster 谈指挥职责](https://www.oneesports.gg/valorant/fnatic-boaster-igl-advice-ama/)，在游戏中侧重协同而不是干拉。

自创选手在“管理中心 → 自创选手 → 实战倾向”手动调整或恢复自动；只有手调的四元组写入当前生涯。老档无此字段时自动推演，昵称相同不会套用职业选手锚点。个人倾向不进 OVR，不是命中率或胜率。

## 决策边界

- 前压、延迟控边或跟随补位改变短时行进节奏，不越过夹击放行条件。防烟只处理近处真实路线上的烟，只有同侧后位队友能跟进才短停，同一颗只收步一次；正在集结转点的队伍不因个人犹豫脱节。吃闪后部分选手停步，区域伤害仍按原机制躲避与结算。
- 首倒只接收队友倒下的坐标，允许近处短补位或后撤。不用敌人未侦察的位置。人数领先时落单者可放慢等补位。
- 残局倾向影响切角、试拆和松手时间；不绕过时间硬门、半拆进度、视野和声音。新增主动保枪仅在确实不够时间时触发。
- 经济或半起局可短距离靠近可见敌方掉落，真实拾取仍需进入原判定范围。尝试偷枪、完成换枪和结算保枪是不同事件；不得把顺路拾取统计为主动偷枪。
- 标点、画板、教练战术、个人指令和爆能器优先。每回合同类行为只播一次；若被别的解说盖过，最近一条在实况额外保留约 3 秒。播报次数不是所有决策次数。

针对性测试：`npm test -- --maxWorkers=1 --no-file-parallelism src/engine/PlayerMicro.test.ts`。全量平衡、IGL、存读档与同种子跨速度回放仍应在合流版重验。
