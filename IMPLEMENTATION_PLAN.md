# VCT 2026 无畏契约电竞经理 — Google Antigravity 完整工程架构与开发指南

这份文档专为 **Google Antigravity** 设计。你可以直接新建一个空项目文件夹，把本文件放进根目录（命名为 `IMPLEMENTATION_PLAN.md`），然后在 Antigravity 中按下面的 **5 个阶段 Prompt** 逐步推进，利用它的多文件重构、多 Agent 并行和本地 Chrome 自动试玩测试能力，做出真正达到“看 VCT 直播”质感的独立电竞经理游戏。

---

## 1. 推荐技术栈（兼顾 60fps 观赛流畅度与高颜值 UI）

- **前端框架**：Vite + React 19 + TypeScript（严格类型约束，避免复杂模拟逻辑出隐藏 Bug）
- **状态管理**：Zustand（分离 `careerStore` 俱乐部/赛季状态 与 `matchStore` 60fps 局内实时状态）
- **UI 样式**：Tailwind CSS + Framer Motion（实现 VCT 直播间击杀播报滑入、回合结算横幅、残局红光等电视级动效）
- **2D 战术小地图渲染**：PixiJS v8（WebGL 硬件加速，轻松叠加高清真实地图底图、动态烟雾粒子、光照视野锥、弹道火花与热力图）
- **音频引擎**：Howler.js（管理枪声、爆头清脆反馈、爆能器加速滴答声、残局心跳声、观众欢呼声与解说提示音）
- **本地存档**：IndexedDB（支持多存档槽位、跨赛季完整历史战绩与热力图存储）

---

## 2. 推荐项目目录结构

```text
vct-esports-manager/
├── IMPLEMENTATION_PLAN.md          # 本开发蓝图（供 Antigravity 读取）
├── public/
│   └── assets/
│       ├── maps/                   # 高清俯视小地图底图 (ascent.png, bind.png, haven.png, lotus.png, ...)
│       ├── agents/                 # 特工头像图标 (jett.png, raze.png, omen.png, ...)
│       ├── weapons/                # 武器剪影 SVG (vandal.svg, phantom.svg, operator.svg, ...)
│       └── sfx/                    # 枪声、爆头、下包/拆包、心跳、暂停提示音 (.mp3/.ogg)
├── src/
│   ├── data/
│   │   ├── regions.ts              # VCT CN / Pacific / Americas / EMEA 四大赛区配置
│   │   ├── teams2026.ts            # 2026-2027 真实战队、选手属性、图池熟练度 (含 XLG: ZmjjKK/Zeus/d4v41/happywei/WsLeo)
│   │   ├── agents.ts               # 全部特工定位、道具参数、终极技能效果与反制规则
│   │   ├── weapons.ts              # 经济价格、伤害衰减、爆头率、有效射程
│   │   └── maps/                   # 每张地图独立配置文件 (碰撞多边形、NavGraph 导航网格、封烟点、回防集结点)
│   ├── engine/
│   │   ├── SimulationLoop.ts       # 固定时间步长 (Fixed Timestep) 比赛物理与计时主循环
│   │   ├── Navigation.ts           # A* 寻路 + 掩体视线遮挡 (Ray-Polygon LOS)
│   │   ├── TacticalAI.ts           # 职业战队五阶段 AI (Default -> Execute -> Refrag -> PostPlant/Retake -> Save)
│   │   ├── UtilitySystem.ts        # 道具弹道、烟雾遮挡、闪光致盲、侦察透视、KAY/O 沉默、燃烧弹清点
│   │   ├── CombatResolver.ts       # 架枪优势、补枪加成、穿烟衰减、假拆骗枪、阵亡掉枪捡枪
│   │   └── EconomyManager.ts       # 真实瓦洛兰特经济（胜方+3000、连败1900/2400/2900、下包+300、击杀+200）
│   ├── store/
│   │   ├── useCareerStore.ts       # 赛区联赛、世界赛8强/16强淘汰赛、训练赛、转会市场、战术本、热力图
│   │   └── useMatchStore.ts        # 实时回合、BO3 大比分、暂停增益、单人微操指令、导播镜头 POV
│   ├── components/
│   │   ├── lobby/                  # 选队大厅、俱乐部经营面板（赛程/训练赛/热力图复盘/转会窗）
│   │   ├── bp/                     # BO3 完整 Map Veto (Ban-Ban-Pick-Pick-Decider) + 5人自由选特工舞台
│   │   ├── broadcast/              # VCT 官方直播间顶栏、回合进度条、实时胜率条、5v5选手卡、击杀播报、POV焦点卡
│   │   ├── canvas/                 # PixiJS 战术小地图、战术路线 Telestrator、点击打标、热力图渲染
│   │   └── coach/                  # 教练指挥台（经济决策、绝活战术本、实时语音指挥、单人微操、战术暂停弹窗）
│   └── App.tsx
```

---

## 3. 核心架构设计要点（彻底消除“粗糙感”）

1. **真实地图底图 + 透明逻辑层分离**：
   - 底层加载高清瓦洛兰特俯视小地图图片；
   - 上层叠加独立的 `collisionPolygons`（墙体/掩体多边形）与 `navNodes`（真实报点坐标），确保人物沿着真实走廊移动、绝对不穿墙、视线严格被墙体与烟雾阻断。
2. **职业级 AI 节奏（而不是 10 个人乱撞）**：
   - **前 25 秒（Default 控图期）**：1-3-1 拉扯，先锋交侦察箭/黑梦眼拿信息，决斗/哨位控中路或架前压。
   - **中期（Execute 爆弹期）**：控场先交关键点烟雾（如亚海悬城 A 二楼+树屋）→ 0.8 秒后先锋交闪光 → 决斗开位移进点拉枪线 → 副攻滞后 0.6 秒跟进触发 **瞬间补枪（Refrag）**。
   - **残局（Post-Plant & Retake）**：安包后进攻方自动散开到包后交叉火力点；防守方先在警家/市场集结再同步拉出，1v1/1v2 时支持**假拆骗枪**；1vN 触发残局红光与心跳音效。
3. **教练深度介入感**：
   - 赛前：BO3 完整 Ban/Pick + 选边 + 5 人自由选特工。
   - 局内：全队指令 + 选中单个选手下达单摸/前压/架枪指令 + 点击小地图打标 + 2 次战术暂停 + 自定义绝活战术本保存与一键调用。
   - 赛后：真实击杀/阵亡坐标热力图 + 赛间训练赛拉升图池熟练度 + 转会窗签约补强。

---

## 4. 直接复制到 Google Antigravity 的 5 阶段开发指令

建议在 Antigravity 中开启 **Planning Mode（先审阅计划再写代码）**，按以下 5 步依次推进：

### Phase 1：初始化工程与 VCT 2026 核心数据库
> 请使用 Vite + React + TypeScript + Tailwind CSS + Zustand + PixiJS v8 初始化项目 `vct-esports-manager`。  
> 按照 `IMPLEMENTATION_PLAN.md` 的目录结构创建 `src/data/`，录入 VCT CN、Pacific、Americas、EMEA 四大赛区共 16 支 2026 现役战队及 80 名选手（其中 XLG 首发为 ZmjjKK、Zeus、d4v41、happywei、WsLeo），包含每位选手的枪法/意识/残局属性、特工池以及每支战队在 4 张地图上的熟练度。同时实现 `useCareerStore.ts`，支持赛区常规赛积分榜与 8 强世界赛淘汰赛对阵图。

### Phase 2：构建真实地图物理层与 PixiJS 广播级小地图
> 实现 `src/data/maps/`（亚海悬城、源工重镇、隐世修所、莲华古城）的墙体多边形、掩体、包点区域、报点导航图（A* 寻路）与射线墙体视线遮挡检测 `hasLineOfSight()`。  
> 使用 PixiJS v8 构建 `src/components/canvas/TacticalMap.tsx`：支持加载高清地图底图（未放图时自动回退为高质感建筑蓝图风格），渲染 10 名选手带动态视野锥、武器弹道、烟雾球（带剩余时长环）、闪光/侦察扫描波、奇乐大招结界、猎枭光束、爆头伤害飘字、以及可开关的战术路线虚线（Telestrator）。

### Phase 3：打造职业级战术 AI 与残局名场面引擎
> 在 `src/engine/` 中实现解耦的 60fps 模拟引擎：`SimulationLoop.ts`、`TacticalAI.ts`、`UtilitySystem.ts`、`CombatResolver.ts` 与 `EconomyManager.ts`。  
> 必须实现：Default 控图 → 烟闪同步 Execute 爆弹 → 决斗先手突破 + 副攻 Refrag 瞬间补枪 → 包后交叉架枪 / 防守方警家集结同步回防；并加入假拆骗枪（Fake Defuse）、阵亡掉落主战枪械自动捡枪、KAY/O 技能沉默反制，以及 1vN 残局自动锁定导播 POV 镜头与心跳音效。

### Phase 4：VCT 官方直播间 HUD、BO3 BP 舞台与实时教练微操
> 构建高还原度 VCT 官方直播间界面：包含顶栏 BO3 大比分、装备值与 Buy Type 标签、实时胜率条、回合胜负图标时间轴、左右 5v5 选手状态卡、右上角滑入击杀播报、左下角导播 POV 主视角卡片。  
> 实现赛前 BO3 完整 Ban/Pick 选图 + 选边 + 5 人自由选特工弹窗；在直播间实现备战期经济预设、自定义绝活战术本保存/加载、单人微调指令（单摸/前压/架枪）、点击地图对全队或单人打标指挥，以及战术暂停 4 选 1 增益。

### Phase 5：俱乐部经营闭环 + Antigravity 浏览器自动试玩验收
> 在赛事中心补全「赛间训练赛（提升图池熟练度与选手属性）」、「赛后击杀/阵亡热力图复盘（带自动战术诊断）」与「俱乐部转会市场（赛事奖金签约自由人替换首发）」。  
> 完成后，请启动本地开发服务器并用内置浏览器自动运行一轮完整流程测试（选队 → 训练赛 → BO3 赛前 BP 与配阵 → 进入直播间打完 1 个完整回合 → 触发战术暂停与点击地图打标），截图检查 UI 排版与控制台零报错。

---

## 5. 进一步提升观赛真实感的素材建议

当 Phase 1~5 跑通后，把下面三类素材放入 `public/assets/` 就能瞬间达到“准商业级”观赛体验：
1. **高清小地图底图**：放入 4 张统一比例的俯视战术图 PNG，在 `src/data/maps/` 中微调报点坐标与底图对齐。
2. **图标与武器剪影**：用简约扁平的白色 SVG 武器剪影（狂徒/幻影/冥驹/正义）和特工技能图标替换文字标签。
3. **分层音效包**：用 Howler.js 替换基础合成音，加入轻微的现场观众欢呼底噪（在三杀/残局翻盘时拉高音量），代入感会直接翻倍。
