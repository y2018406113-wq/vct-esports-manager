# 王朝与历史赛季图池核查

已核对局在开赛时匹配当年赛事图池。四个联赛分别按赛区、赛段和阶段匹配。发生轮换时，再匹配已有赛程中的周次或比赛版本。尚未核实的对局可以模拟比分并继续赛历。旧版已经开赛的存档可继续原选图，界面单独标记。

图池以下列赛事规则书、赛区公告和逐场禁选为依据。逐场证据使用 [VCT Reference 数据集](https://vct-reference.com/dataset) 中的 VLR 对局，核对禁用、选用和决胜图，并与地图统计或赛事规则交叉检查。代码中的每个赛区和阶段都附独立来源及版本信息。相同地图组可以在两个赛事分别得到确认。

## 七图组合

| 组合 | 地图 |
| --- | --- |
| 2024 上半年 | Ascent、Bind、Breeze、Icebox、Lotus、Split、Sunset |
| 2024 第二赛段部分常规赛 | Ascent、Bind、Haven、Icebox、Lotus、Split、Sunset |
| 2024 第二赛段季后赛和首尔 | Abyss、Ascent、Bind、Haven、Icebox、Lotus、Sunset |
| 2025 启点和曼谷 | Abyss、Bind、Fracture、Haven、Lotus、Pearl、Split |
| 2025 第一赛段 | Ascent、Fracture、Haven、Icebox、Lotus、Pearl、Split |
| 2025 多伦多 | Ascent、Haven、Icebox、Lotus、Pearl、Split、Sunset |
| 2025 第二赛段 | Ascent、Bind、Corrode、Haven、Icebox、Lotus、Sunset |
| 2025 巴黎 | Abyss、Ascent、Bind、Corrode、Haven、Lotus、Sunset |
| 2026 启点和圣地亚哥 | Abyss、Bind、Breeze、Corrode、Haven、Pearl、Split |
| 2026 第一赛段常规赛 | Bind、Breeze、Fracture、Haven、Lotus、Pearl、Split |
| 2026 第一赛段季后赛和伦敦 | Ascent、Breeze、Fracture、Haven、Lotus、Pearl、Split |
| 2026 第二赛段常规赛和 CN 季后赛 | Ascent、Breeze、Haven、Lotus、Split、Summit、Sunset |
| 2026 第二赛段其余赛区季后赛和上海全球冠军赛 | Abyss、Ascent、Haven、Lotus、Split、Summit、Sunset |

## 分站依据和未核范围

| 赛季 | 已核覆盖与比赛版本 | 待核或未接入 |
| --- | --- | --- |
| 2024 | 四赛区启点、两段常规赛及季后赛。第一赛段和马德里、上海大师赛为上半年组合。第二赛段常规赛，CN、EMEA、Pacific 在第二周 Haven 替代 Breeze，美洲从第一周起使用 Haven。四区季后赛 9.00 将 Split 换成 Abyss。首尔为 9.02。 | CN 启点及两段常规赛的逐场补丁号未核齐，已用完整禁选核对图池和实际轮换周。 |
| 2025 | 四赛区启点、两段常规赛与季后赛。曼谷 10.02、多伦多 10.10、巴黎 11.05。EMEA 第二赛段采用 Riot 公布的七图，`511577` 的两张完赛图同样在池。 | `511577` 的 VLR 禁选表头仍与完赛图记录及官方列表冲突。 |
| 2026 | 四赛区启点。圣地亚哥 12.03、伦敦 12.10、上海全球冠军赛 13.05。CN 第一赛段常规赛为 12.05，季后赛 12.08 以 Ascent 替换 Bind。第二赛段三赛区常规赛用 Breeze，季后赛 13.04 换成 Abyss。CN 第二赛段常规赛和季后赛的禁选均支持 Breeze。Pacific 常规赛手册的 13.01 和 13.02 图池相同。 | `659478` 的 VLR 禁选表头仍与季后赛公告冲突，两张完赛图符合公布图池。CN 第二赛段的逐场补丁号未核齐。挑战者与突围赛未接入生涯赛程。 |
| 2027 | 部分已公布资格与预计赛程可查看。 | 完整正式阵容、赛程及图池资料待齐，暂不可开启生涯。 |

- 2024 第二赛段的轮换见 [Americas 赛程公告](https://valorantesports.com/en-US/news/everything-you-need-to-know-about-stage-2-of-vct-americas)、[EMEA 逐周记录](https://liquipedia.net/valorant/VCT/2024/EMEA_League/Stage_2/Statistics)、[Pacific 赛段记录](https://liquipedia.net/valorant/VCT/2024/Pacific_League/Stage_2)及 [CN 赛段记录](https://liquipedia.net/valorant/VCT/2024/China_League/Stage_2)。首尔的补丁和地图列于 [Riot 正式规则书第 5、6 节](https://cdn.sanity.io/files/dsfx7636/news/ecf0c2a456ac39779282b3ce00e406053b27f140.pdf)。
- 2025 的 [曼谷规则书](https://cdn.sanity.io/files/dsfx7636/news/853323dba79d0fd4ba37124c59a883406dbedf3c.pdf)、[多伦多规则书](https://cdn.sanity.io/files/dsfx7636/news_live/8fbec2a81955a1ebd38d9803a2cd53d85aa897ac.pdf)、[巴黎比赛记录](https://vct-reference.com/events/vct-2025-champions-2283)和 [EMEA Stage 2 公告](https://valorantesports.com/en-GB/news/vct-emea-stage-2-2025-primer-format-and-key-dates)各自记录适用范围。[第 511577 场](https://www.vlr.gg/511577/giantx-vs-team-heretics-vct-2025-emea-stage-2-w5)打完 Ascent 和 Haven。
- 2026 CN 第一赛段图池以[赛程与版本记录](https://wiki.biligame.com/valorant/VCT/CN/2026/Stage1)、[季后赛公告存档](https://bbs.hupu.com/638907728.html)和 [VLR 赛事赛程](https://www.vlr.gg/event/matches/2864/?group=all)交叉核对。
- 2026 的 [圣地亚哥规则书](https://cdn.sanity.io/files/dsfx7636/news_live/3ea5d7549c28b15fac416c99c39f081f8c8404cf.pdf)、[伦敦规则书](https://cdn.sanity.io/files/dsfx7636/news_live/80ee8bee3b971385a6c88ed96830cc81f8324ca9.pdf)、[Pacific 第二赛段规则书](https://cdn.sanity.io/files/dsfx7636/news_live/b57954435371bf64437ecf1f7b447f4ae1a65313.pdf)及 [上海规则书](https://cdn.sanity.io/files/dsfx7636/news_live/b476c425bfe9d5235d438ade60674e3e4cac36a9.pdf)可与实际对局核对。CN 第二赛段沿用 Breeze 的证据包括[该区总决赛禁选](https://www.vlr.gg/724645/jd-gaming-vs-tyloo-vct-2026-china-stage-2-gf)。

## 实况与快模拟

有现成高清底图的 Abyss、Ascent、Bind、Corrode、Haven、Lotus、Summit、Sunset 使用项目原有战术地图资源。Breeze、Fracture、Icebox、Pearl、Split 在已核图池中保留实名选图并标为比分模拟。混合系列赛会按选图顺序推进，有战术地图的场次仍可实况执教或观战。
