# V3.8 沙盘绘制 · 源工重镇、森寒冬港、微风岛屿、幽邃地窟

这些图仍以本游戏的地面格网、碰撞轮廓、路点与包点多边形为准。舞台和所有纹理离线生成，不加载第三方模型或美术。高低差是只读视图，不改变路径、射线、爆能器或其他结算。

- **源工重镇**：对照 [Riot 地图介绍](https://playvalorant.com/en-us/maps/#bind)与[公开呼号数据](https://valorant-api.com/v1/maps/2c9d57ec-4431-9c5e-2939-8f9ef6dd5cba)，为 A 小道与 B 长道的原传送门加入口外观、贴地指引与出口标识。这些装饰没有新增传送机制。A 卡车和多箱、B 集装箱管道、澡堂和外墙沿现有轮廓造型。
- **森寒冬港**：参考 [Riot 8.0 地图说明](https://playvalorant.com/en-us/news/game-updates/valorant-patch-notes-8-0/)与[公开呼号数据](https://valorant-api.com/v1/maps/e2ad5c54-4114-a870-9641-8ea21279579a)，在本作原生 2D 船坞图上设置冰川货轮、钢架、绿/黄/蓝箱、锅炉、厨房管廊和 A 巢箱。原图并非官方坐标的直接复制，按现有同名路点处理高差和遮挡。
- **微风岛屿**：参考 [Riot 7.04 地图说明](https://playvalorant.com/en-us/news/game-updates/valorant-patch-notes-7-04/)，保留双锥、A 长廊、洞穴与 B 遗迹的本地可通行关系，在原遮挡区域加入阶梯锥体、海岸拱门、珊瑚石台和棕榈。
- **幽邃地窟**：参考 [Riot 8.11 地图说明](https://playvalorant.com/en-us/news/game-updates/valorant-patch-notes-811/)与[公开呼号数据](https://valorant-api.com/v1/maps/224b0a95-48b9-f703-1bd8-67aca101a61f)，保持原桥面、危险边缘与坠落区。悬崖和离散深岩下方无近地平台；塔台、库房与金属掩体只在原遮挡区。

各图静态建筑按原始碰撞区域合批，沿用同一张程序化表面图集。视觉标线与阴影一次烘焙，无新增每帧场景模拟或联网依赖。
