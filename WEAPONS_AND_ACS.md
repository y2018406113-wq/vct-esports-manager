# V2.2 武器与 ACS 口径（仅《电竞经理》游戏模拟）

## 2026 武器来源

截至 2026-12-14，Riot 的[公共军械库](https://playvalorant.com/en-us/arsenal/)列有 19 把枪和近战刀，但该页尚未列入 13.06 发布的 Warden。[13.06 正式补丁](https://playvalorant.com/en-us/news/game-updates/valorant-patch-notes-13-06/)补上后，共 20 把枪（6 副、14 主）；不计近战、特工武器技能。

| 新实装 ID | 在本作中的名称 | 本作价格 | 首方可核实的部分 |
| --- | --- | ---: | --- |
| `shorty` | 短炮 | 300 | [Riot 6.11](https://playvalorant.com/en-us/news/game-updates/valorant-patch-notes-6-11/) |
| `frenzy` | 狂怒 | 450 | [Riot 3.0](https://playvalorant.com/en-us/news/game-updates/valorant-patch-notes-3-0/) |
| `bandit` | 追猎 | 600 | [Riot 12.00](https://playvalorant.com/en-us/news/game-updates/valorant-patch-notes-12-00/)公布副武器、价格和 8 发弹匣；[13.00](https://playvalorant.com/en-us/news/game-updates/valorant-patch-notes-13-00/)调整射击恢复与后坐。 |
| `bucky` | 雄鹿 | 850 | [Riot 3.0](https://playvalorant.com/en-us/news/game-updates/valorant-patch-notes-3-0/)将价格调整到 850。 |
| `ares` | 战神 | 1,600 | [Riot 4.01](https://playvalorant.com/en-us/news/game-updates/valorant-patch-notes-4-01/)将价格恢复为 1,600。 |
| `outlaw` | 莽侠 | 2,400 | [Riot 8.0](https://playvalorant.com/en-us/news/game-updates/valorant-patch-notes-8-0/)公布双管、2 发、价格；[项目组说明](https://playvalorant.com/en-us/news/game-updates/a-new-addition-to-the-arsenal-outlaw-insights/)说明两发连射与长装填。 |
| `warden` | 悍狼 | 2,900 | [Riot 13.06](https://playvalorant.com/en-us/news/game-updates/valorant-patch-notes-13-06/)公布 2×、18 发、全距身 50 / 头 200 / 腿 42；[13.09](https://playvalorant.com/en-us/news/game-updates/valorant-patch-notes-1309/)调整操控；[13.11](https://playvalorant.com/en-us/news/game-updates/valorant-patch-notes-13-11/)将射速提高到 7、穿透提高到高。 |

腾讯站点正文未能直读，但认证的《无畏契约》官方微博原帖可核 [1 月更新「追猎」上线](https://www.sina.cn/news/detail/5252540941993142.html)、[9 月官方帖使用「莽侠、追猎」](https://www.sina.cn/news/detail/5340913703322445.html)及 [12 月国服公告使用「悍狼」并确认射速、穿墙加强](https://www.sina.cn/news/detail/5371435993276091.html)。其余名称沿用指定名称。

莽侠全距身 140 / 头 238、追猎 30m 内头部一击可击杀轻甲、悍狼稳定首发更准是本作验收口径。公开首方文字没有给出这些全部分档或本作命中系数，不把二次资料或经理模式系数说成官方表。悍狼 2× 是装备规格，本作不模拟第一人称开镜。霰弹以有效弹丸合计近似，不逐颗模拟。

### 战术引擎 Phase 2（本作机制）

- 按 [Riot 9.10](https://playvalorant.com/en-us/news/game-updates/valorant-patch-notes-9-10/) 更正幻影 20 米内/外两档及狂怒、鬼魅弹匣；其余既有验收伤害界线保留。20 件装备都使用本作的射程响应、开火节奏和换弹冷却。判官改为每次有效命中合计，不再只算一颗。
- 自动守点只在原点附近微调，短距装备可贴近烟边，长距装备倾向留出视距。机枪可对可见矮箱处持续压制，不能穿透实体墙或借此看穿烟。消音武器不向直播和回放发出曳光，技能形态独立结算。
- 上述相对命中、运动、掩体、换弹和站位参数均为经理模式近似，不是第一人称官方参数复刻；不改变购买价格、击杀奖励和存档结构。

首回合与换边的自动手枪局保持原出装模板。新增副武器可由教练在手枪局手动购买，AI 在留够下轮预算的经济/半买轮择机使用。狙击选购沿用既有概率，但改为从本回合已有的购枪随机序列取样，避免逐帧、快进或重新购枪时出现无关的全局随机分叉。

## ACS

- 每实际移除 1 点敌方生命或护甲计 1 分，不计溢出。击杀前敌方实际存活人数（含被击杀者）从 5 到 1 各值 150 / 130 / 110 / 90 / 70；同一回合第二杀起每杀另 +50。经济击杀奖励仍按原 $200。
- 对同一次真实击杀，同一队友至多获得一次助攻。符合原伤害助攻规则的只计伤害助攻；仍有效的致盲、显形、干扰等和实际治疗可记非伤害助攻（+25），只在技能真正影响了该敌人或治疗了击杀者时记录。治疗窗口参考 [Riot 13.10](https://playvalorant.com/en-us/news/game-updates/valorant-patch-notes-13-10/)的 10 秒；未命中、过期、只放烟但无法确定受益、未知归属均不补分。
- 单图与系列赛均先累计真实原分再除以完整记录的总回合数，不对地图均值取简单平均。全场唯一 MVP 比较未四舍五入的 ACS，平手比较击杀减死亡、ADR、首杀；仍完全相同仅用稳定 ID 打破平局。败方最佳和两队各自最佳分别保留，标签重合时只显示最高级称号。赛后弹窗、战报、赛季榜共用这套规则。
- 旧档无分项仍照常读取原战绩；不从比分、截断击杀事件或名义道具伤害反推 ACS。仅比分地图不生成武器命中或 ACS；记录不全时不评选全场 ACS MVP。快算如有选手统计，使用独立的估算回合，在战报和排行榜注明，不当作实况。
