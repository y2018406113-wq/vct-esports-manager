# 当前试玩版

[公测 2 的玩法、获取分布、配对实战和验收记录](ut-beta-2.md)。本分支打包启动脚本使用 4297 / 8797，入口 http://127.0.0.1:4297/?legends 。双端浏览器守卫同样使用 4297。下文的公测 1 版本号及独立包端口仅供历史对照。

# 传奇典藏 Beta 1：本地候选
- 基线普通生涯：fefea1f；联机来源：472a415。仅本地独立 feat/ut-beta-candidate，不涉及线上、DNS、Nginx、CloudBase。
- 启动（Windows PowerShell）：`powershell -NoProfile -ExecutionPolicy Bypass -File scripts/start-ut-beta.ps1`。开启本地静态预览 4202 与权威联机 8787（1x 正常时钟）。浏览器打开 http://127.0.0.1:4202/?legends。好友对决另开无痕窗口，同机输入房间号。
- 公测集合键 vct_ut_beta_v1（schema=1 / poolVersion=ut-beta-20261227-v1 / economyVersion=1）；荣誉、重连与独立视图偏好另键，拒绝版本不匹配。旧典藏和普通经理生涯不自动迁移、不覆盖。联机不奖励卡包。
- 60卡真实五维方案、42/20/13/13/12 OVR、独立 IGL 阅读/指挥，Ethan SSR，公平租借 Biank；14 场 BO3 / 36 图 / 747 回合验证。
- 本地实拍候选包解压后，已安装 Node.js 22.12+ 的 Windows 电脑双击“启动传奇典藏公测.cmd”。独立包使用 127.0.0.1:4296 与 8796，入口 http://127.0.0.1:4296/?legends 。端口不同，浏览器存储独立。原工作树启动方式不变。
- 在卡包仓库、图鉴等典藏页面右上角点“实拍卡面 · 开/关”即时切换。默认开，偏好单独保存在 vct_ut_beta_photos，刷新沿用。关闭时不创建图片节点。开启时优先 WebP，不支持则选 JPEG，实际选中图片加载或解码失败保留原创几何图。恢复文件后刷新重试。
- 仅本地构建时将已核验的 120 个文件置于 public/portraits/gacha/b/，不提交照片。npm run build 校验 public 和 dist；解包后运行 node scripts/verify-ut-public-assets.mjs public dist "<解包目录>/dist"。卡牌映射测试为 npm test -- src/ultimate/Collectibles.test.tsx。首屏自有 JS gzip 上限仍为 598066 B。
- 本地来源记录有三张跨时期基础卡，Life 卡面 FPX / 照片 DRG，heybay 卡面 TE / 照片 Nova，Magnum 卡面 KC / 照片 FNC。均沿用同一人的留档照片，待决定是否更换。
- 82670e9 几何版历史复测：完整全仓1561项首轮1558通过、3条旧用例超时；保持原门槛单独复跑对应三文件12/12全部通过。Safari13静态扫描83 JS/2 inline 0违规。浏览器双端普通首页不请求典藏/WS；镜像BO1 20:18、双暂停、重连、Rematch，双端终局统计一致、旧档2个SHA不变。活动中真实计时和服务器压力仍应在正式公测前另外跑。
- 原创卡面并不自动解决游戏整体第三方 IP 授权。未获得发布确认，不得公开部署原照片或候选；需单独评估公开分发权。

## 本地浏览器回归守卫

在仓库根目录运行。保留已运行的独立包 4296 服务。若新版 4297 端口空闲，也可在生产构建后单独开一个终端运行 `node scripts/preview-ut-beta.mjs`，只提供当前 dist，不启动联机服务。浏览器守卫只访问该回环端口，使用全新临时浏览器上下文。

沿用仓库 QA 的 Playwright。若本地模块和浏览器已可直接解析，只需运行最后一行。以下 PowerShell 示例从现有 npm 缓存和 Edge 安装目录定位，均不下载依赖。

```powershell
$env:PLAYWRIGHT_MODULE = (Get-Item "$env:LOCALAPPDATA/npm-cache/_npx/*/node_modules/playwright" | Select-Object -First 1).FullName
$env:EDGE_EXE = "${env:ProgramFiles(x86)}/Microsoft/Edge/Application/msedge.exe"
node scripts/verify-ut-beta-browser.cjs
```

- 1440×900 与 390×844 各冷启一次。仅允许首页入口、兼容脚本、主样式、场景底图和字体，检查无典藏界面加载、无典藏存档初始化、无 WebSocket 构造或连接。
- 先关闭实拍并截取 Boaster 的几何卡面，再开启实拍。桌面拦截已选 WebP 返回 404，手机模拟不支持 WebP 并给 JPEG 返回损坏字节。断言真实请求发生、坏图隐藏、几何 SVG 可见、详情卡截图与纯几何完全一致。失败时脚本以非零状态退出。
- 此守卫验证浏览器行为。逐卡映射、文件哈希及首屏体积仍由上文单测和生产构建校验。
