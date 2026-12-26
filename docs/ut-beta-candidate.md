# 传奇典藏 Beta 1：本地候选
- 基线普通生涯：fefea1f；联机来源：472a415。仅本地独立 feat/ut-beta-candidate，不涉及线上、DNS、Nginx、CloudBase。
- 启动（Windows PowerShell）：`powershell -NoProfile -ExecutionPolicy Bypass -File scripts/start-ut-beta.ps1`。开启本地静态预览 4202 与权威联机 8787（1x 正常时钟）。浏览器打开 http://127.0.0.1:4202/?legends。好友对决另开无痕窗口，同机输入房间号。
- 公测集合键 vct_ut_beta_v1（schema=1 / poolVersion=ut-beta-20261227-v1 / economyVersion=1）；荣誉、重连与独立视图偏好另键，拒绝版本不匹配。旧典藏和普通经理生涯不自动迁移、不覆盖。联机不奖励卡包。
- 60卡真实五维方案、42/20/13/13/12 OVR、独立 IGL 阅读/指挥，Ethan SSR，公平租借 Biank；14 场 BO3 / 36 图 / 747 回合验证。
- Card image art: 60 original geometric designs, no player photography. 120 former reference files remain outside candidate public/dist. npm run build enforces raster allowlist and startup gzip <=598066 B.
- 本地复测：完整全仓1561项首轮1558通过、3条旧用例超时；保持原门槛单独复跑对应三文件12/12全部通过。Safari13静态扫描83 JS/2 inline 0违规。浏览器双端普通首页不请求典藏/WS；镜像BO1 20:18、双暂停、重连、Rematch，双端终局统计一致、旧档2个SHA不变。活动中真实计时和服务器压力仍应在正式公测前另外跑。
- 原创卡面并不自动解决游戏整体第三方 IP 授权。未获得发布确认，不得公开部署原照片或候选；需单独评估公开分发权。
