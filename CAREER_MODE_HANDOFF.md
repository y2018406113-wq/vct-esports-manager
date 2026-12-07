# B 包 · 生涯模式测试版交付

- 基线：`07a4f3120dccb6d4688f5a196d3b8f8f555d11e0`。
- 目标分支：`feat/career-mode`，仅供本地验收，不合并、不部署。

## 已实现

- `src/App.tsx`、`src/components/lobby/TeamSelectLobby.tsx`、`src/components/lobby/SeasonHub.tsx`：大厅新增「赛季模式 / 生涯模式（测试版）」；原玩法仅改显示名，比赛、赛程和操作继续走原有赛季流程。
- `src/types/career.ts`、`src/store/useCareerStore.ts`、`src/store/storage.ts`：新赛季存档和列表标注 `mode: 'season'`。旧存档与旧索引可直接读取，仍按赛季处理，不重写原有槽位编号、IndexedDB 或 localStorage 键。
- `src/components/lobby/CareerFoundingLobby.tsx`、`src/store/careerFoundingStorage.ts`：可自定义队名、简称、主色，选足五名不同候选人，保存、读取、更新、多槽位分别删除建队草稿。草稿由独立 localStorage 命名空间持久化，带 `mode: 'career'`，同名或同 ID 都不会覆盖赛季档。草稿只对当前浏览器与站点有效。
- `src/data/careerModeConfig.ts`：集中配置建队人数、字段限制、默认主色、预览候选池。只复用现有选手评分，不修改任何阵容、选手评分或击杀奖励。
- `src/store/careerFoundingStorage.test.ts`：回归覆盖旧存档读兼容、同 ID 跨模式隔离、草稿更新删除，以及名单与无效数据校验。

## 未完成 / 等待设计文档

当前候选池仅供草拟名单，含现有自由人和现有队伍选手，**不代表签约资格**。没有放入虚构预算/身价/工资，没有伪造次级队伍，也没有添加未实现功能的按钮。尚缺 Gemini 确认的正式候选池、次级队伍及赛制、统一身价公式和全部经济数值，故不能接管或正式创队开赛，不能转会或打晋升赛。开放窗口/AI 转会、晋升降级、奖金账本、董事会目标、跨赛季与战绩历史均尚未实现。现有引擎未被替换，开发下一步应将正式生涯赛程接入现有比赛/BP/实况/回放/士气流程。

## 本地验收路径

1. `npm ci && npm run dev`，打开本地页面。默认是「赛季模式」；开一个赛季档，回到「选队大厅」确认可读取。
2. 点击「生涯模式 测试版」→「白手起家 · 组建新队」，填队名、简称、主色，从候选池勾选五人，点「保存建队草稿」。
3. 刷新，切回生涯模式，读取自己的草稿；核对队名、简称、颜色和名单。新建第二份，再删除其中一份；切回赛季模式，确认赛季档保留。
4. 完整路径「建队 → 转会 → 次级赛季 → 晋升赛」本次未实现、不能走通。不要将名单草稿当作正式签约或生涯开赛验收。

## 回归状态

- `npm run build`：基线通过，改动后通过。仍有 Vite 包体积警告。
- 新增草稿/存档隔离测试：5/5 通过。
- 本地 Chromium 实操：创建赛季档、切换、设置队伍资料和五名选手、保存、刷新、读取、删除草稿后保留赛季档，已通过。
- 全量 Vitest（`npm test -- --pool=threads --maxWorkers=1 --reporter=verbose`）：基线 129 通过 / 1 失败（130），改动后 134 通过 / 1 失败（135）。唯一失败均为 `TraitsAndIgl.test.ts:175` 中文特性解说用例的原有 5 秒超时。
- Canvas（`npm run test:canvas`，以 `BROWSER_PATH` 指定 Chromium headless shell）：基线与改动后均 15/15 像素场景通过、0 个页面异常。两边都因为既有访问计数资源 1 条 `ERR_EMPTY_RESPONSE` 控制台错误以状态 1 退出，无新增失败。
