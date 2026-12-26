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
```

`DUEL_LOCAL_TEST=1 DUEL_TEST_CLOCK_RATE=8` 只供本机模拟加速验收，禁止在生产配置启用。真实时间默认 1x。

## 双浏览器 E2E 复跑

先以 `DUEL_LOCAL_TEST=1`、`DUEL_TEST_CLOCK_RATE=8` 启动 relay，并执行生产构建后 `npm run preview -- --host 127.0.0.1 --port 4202`。在第三个终端设置 `PLAYWRIGHT_MODULE`（Playwright 模块的路径，或已安装的 playwright）、`EDGE_EXE`（可选的浏览器可执行文件）、`DUEL_QA_FIXTURES`（隔离的合成 `legacy-2024.json` / `legacy-2027.json` 所在目录），以及 `DUEL_QA_MATCH=1` 或 `3`，执行 `node server/duel-relay/qa/e2e.cjs`。测试浏览器不访问生产与第三方站点，截图/战报/结果写入 `DUEL_QA_OUTPUT` 或系统临时目录 `duel-qa`。不得用玩家个人档作为 QA 输入。

默认战术不强制覆盖原有 IGL。局中暂停提交的经济指令保留为下一回合买枪意图，换图清空。实拍照片沿用原典藏工作树的 `public/portraits/gacha/b/` 本地素材，按既有 `.gitignore` 排除于提交；重新检出时需自行复制已获授权的素材。公开分发仍须完成原图授权审核。
