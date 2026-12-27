# 好友实时对决（本地原型）

仅 `feat/ut-realtime-duel` 分支。本地启动两个终端：

```powershell
npm install --prefix server/duel-relay --ignore-scripts --no-audit --no-fund
node server/duel-relay/build.mjs
node server/duel-relay/.local-build/server.mjs
```

```powershell
npm run dev -- --host 127.0.0.1 --port 5173
```

打开 `http://127.0.0.1:5173/?legends`，创建房间，在另一独立浏览器或隐私窗口打开邀请链接。默认监听仅限本机；6 位码不是身份凭证，重连令牌为随机 192 位且仅放 sessionStorage。纯内存房间、房主/客人各一席，空房自动回收；进程重启后比赛无法恢复。

## 协议 v1

`CREATE` / `JOIN` / `RESUME` → `WELCOME`（独立重连 token）+ `STATE`；`LINEUP`（卡 ID 或 rental） / `READY` / `BP_ACTION` → 权威 BP；`INTENT` / `ROUND_READY` / `TIMEOUT` / `SPEED_VOTE` / `EMOTE` / `DISCONNECT_DECISION` / `REMATCH`；`FRAME`（序号、比赛 ID、仿真快照、事件） / `ERROR` / `PING` / `PONG`。服务端核验 match、room、当前操作阶段及战术决策 epoch；客户端只进行画面插值，没有权威计算权限。普通快照约 12.5 Hz，实时离散事件可额外推送，独立 60 Hz 权威 tick；两端按 1x/2x 较慢投票。25–30 秒保活，断线 60 秒保护。好友比赛不会调用典藏杯赛结算、SBC 或卡包奖励逻辑。正式生涯也不写入。

真正的联网所有权认证需要服务器账号与资产记录：本地典藏藏卡无法证明归属，本版只核验合法卡 ID、去重及房规，不信任客户端传来的属性。比赛仅荣誉，不适用于付费竞技或排行榜奖励。纯内存服务没有持久化用户/比赛数据库。

## 后续上线预案（未执行）

部署环节需另行批准。在现有 HTTPS server block 中增加下列独立 location，保留原证书、静态站点、回滚目录；先验证 `nginx -t`，再 reload。服务保持 loopback `127.0.0.1:8787`，生产设置 `DUEL_ORIGIN=https://djmgr.cn`，禁用测试时钟。用 systemd 非 root 用户运行构建后的 `server.mjs` 并配限额、日志和自动重启。

```nginx
location = /ws/duel {
    proxy_pass http://127.0.0.1:8787;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Host $host;
    proxy_read_timeout 90s;
    proxy_send_timeout 90s;
    proxy_buffering off;
}

# 全服轻量真人玩家拍卖行（复用同一 Node 22 进程，原子落盘到 MARKET_DATA_FILE）
location ^~ /api/market/ {
    proxy_pass http://127.0.0.1:8787;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_read_timeout 15s;
    proxy_send_timeout 15s;
    proxy_buffering off;
}
```

`DUEL_LOCAL_TEST=1 DUEL_TEST_CLOCK_RATE=8` 只供本机模拟加速验收，禁止在生产配置启用。真实时间默认 1x。

## 双浏览器 E2E 复跑

先以 `DUEL_LOCAL_TEST=1`、`DUEL_TEST_CLOCK_RATE=8` 启动 relay，并执行生产构建后 `npm run preview -- --host 127.0.0.1 --port 4202`。在第三个终端设置 `PLAYWRIGHT_MODULE`（Playwright 模块的路径，或已安装的 playwright）、`EDGE_EXE`（可选的浏览器可执行文件）、`DUEL_QA_FIXTURES`（隔离的合成 `legacy-2024.json` / `legacy-2027.json` 所在目录），以及 `DUEL_QA_MATCH=1` 或 `3`，执行 `node server/duel-relay/qa/e2e.cjs`。测试浏览器不访问生产与第三方站点，截图/战报/结果写入 `DUEL_QA_OUTPUT` 或系统临时目录 `duel-qa`。不得用玩家个人档作为 QA 输入。

默认战术不强制覆盖原有 IGL。局中暂停提交的经济指令保留为下一回合买枪意图，换图清空。实拍照片沿用原典藏工作树的 `public/portraits/gacha/b/` 本地素材，按既有 `.gitignore` 排除于提交；重新检出时需自行复制已获授权的素材。公开分发仍须完成原图授权审核。

## 竞技迷雾与帧协议升级

默认 `rules.vision=fog`，可创建 `observer` 房间。局中 `VISION_PROPOSE {mode}` / `VISION_RESPOND {id,accept}` 走服务端状态机，提议 15 秒未确认即拒绝，提议方 30 秒冷却；双方同意才切换。状态中 `vision`、`visionProposal`、`visionCooldownUntil` 是权威值。切换发送新的全量 `FRAME` 并清空逐席位的增量基线和旧最后已知点，不把 observer 所见当作 fog 合法情报。

服务端以己方存活选手的视锥、墙体/烟幕 LOS、真显形和可见交火为依据；fog 备战不下发对手选手动态状态，只保留回合初现金。进行中按许可字段逐席位投影，删除隐藏选手实际位置、朝向、武器和携包状态、秘密计划、全局胜率和全知解说/路线等旁路，公开击杀播报不包含击杀坐标；公开生效范围道具及已下包坐标保留。脱视保留 1.5 秒历史点，不含新位置、枪械或朝向。回合结束恢复残局公开状态，但 fog 不开放敌方 POV。

首次/换图/回合阶段边界/切换/重连发送完整 `FRAME`；平常 `FRAME_DELTA {base,seq,delta}` 只对已经投影后的帧做稀疏差分。包括队伍档案等静态元数据只在比赛初次/重新连接发送，地图底图仍由本地地图库解析。客户端发现序号不匹配时重连收取完整帧，不自行计算比赛。差分坐标取整、视觉角度/计时适量舍入，正式结算数字保留原值。浏览器无额外压缩依赖。

QA 模式：`DUEL_QA_VISION=1`、`DUEL_TEST_CLOCK_RATE=1` 运行 `qa/e2e.cjs` 执行 1x 互切/拒绝/冷却与 POV 锁定；`node server/duel-relay/qa/wire-vision.cjs`（设置 `DUEL_QA_OUTPUT`）对本地 1x 服务做原始 WebSocket 双端帧大小、序号配对、心跳及备战隐藏验证。完整比赛 E2E 仍用明确开启的 8x 本地 QA 时钟，最终结算和回合状态必须完全一致。迷雾不是清除玩家已经合法看见的历史信息，不能撤回既往被双方授权的 observer 数据；新帧不会发送未获合法观察的当前隐藏信息。
