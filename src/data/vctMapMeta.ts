import type { MapId } from '../types';
import { AGENTS_BY_ID } from './agents';

type Setup = { name: string; agents: readonly string[] };
type MapMeta = { tip:string; setups:readonly [Setup,Setup]; anchor?:string };
const setup = (name:string, agents:string):Setup => ({name,agents:agents.split(' ')});
/** Map-specific professional tendencies, not a claim that any five is mandatory.
 * Evidence: VCT Masters Santiago/London and Champions Shanghai 2026 match drafts;
 * older pool layouts use their last competitive iterations as archive references. */
export const VCT_MAP_META: Record<MapId,MapMeta> = {
  ascent:{tip:'中路先取信息，烟断市场和二楼；保留哨位守后路。',setups:[
    setup('经典控中', 'jett omen sova kayo killjoy'),setup('双截线回防','jett astra fade kayo cypher')]},
  bind:{tip:'没有中路。双烟分割传送门两端，近点先用雷与信息位清角。',setups:[
    setup('双烟爆点','raze brimstone viper fade cypher'),setup('双先锋爆弹','raze brimstone skye fade vyse')]},
  haven:{tip:'三包点先分线探防，烟位与信息位留道具做二次提速。',setups:[
    setup('双先锋三线探点','neon omen sova breach cypher'),setup('机动拖转','jett omen sova breach killjoy')]},
  split:{tip:'中路高低差大，先断绳索视线，再过近身交叉枪线。',setups:[
    setup('双控场压中','raze omen viper skye cypher'),setup('双突破夺高台','raze jett omen breach sage')]},
  lotus:{tip:'门和狭口多。烟幕隔开包区，信息找准后再换速。',setups:[
    setup('双烟控制三点','raze omen viper fade killjoy'),setup('双决斗抢门','neon raze omen breach vyse')]},
  icebox:{tip:'蝰蛇墙切断长视线；侦察钢架高台，哨位保护雪地后路。',anchor:'viper',setups:[
    setup('蝰蛇墙烟与冰墙','jett viper sova kayo sage'),setup('双烟切分高台','jett viper omen sova killjoy')]},
  breeze:{tip:'长枪线多，墙烟切图比点烟覆盖更稳定。',anchor:'viper',setups:[
    setup('蝰蛇长墙反推','jett viper sova kayo cypher'),setup('墙烟配传送牵制','yoru viper sova skye cypher')]},
  abyss:{tip:'长转点和窄入口，先探桥口，再断后点；不把临崖小道当主线。',setups:[
    setup('星烟封高台','jett astra sova breach cypher'),setup('双烟控窄口','yoru omen astra sova cypher')]},
  sunset:{tip:'以中路争抢和 B 入口为主，侦察与闪光先拆近点。',setups:[
    setup('双先锋夺中','neon omen fade breach cypher'),setup('近角爆弹','raze omen sova kayo sage')]},
  corrode:{tip:'窄道和深包区适合反清；保持信息与隔断，避开多角同时接战。',setups:[
    setup('墙烟分割纵深','neon omen viper fade vyse'),setup('双信息拆前压','raze omen sova fade killjoy')]},
  summit:{tip:'争夺高差与连接廊；远侧用烟隔离，保留能及时回防的哨位。',setups:[
    setup('高台卡视线','jett omen viper sova killjoy'),setup('双先锋多线推进','raze omen sova breach cypher')]},
  pearl:{tip:'B 长枪线和中路连接同时要顾，用长时烟阻断回防。',setups:[
    setup('星烟控中与 B 长','jett astra fade kayo killjoy'),setup('双烟长线拖包','jett astra viper sova cypher')]},
  fracture:{tip:'双出生侧配合清点，先锋先交震和信息，突击手分路同步。',setups:[
    setup('双向夹击同步爆点','neon brimstone breach fade killjoy'),setup('近角爆破','raze brimstone breach sova cypher')]},
};

const roles=['Duelist','Controller','Initiator','Sentinel'] as const;
export function vctComposition(ids: readonly string[],map:MapId) {
  const profile=VCT_MAP_META[map];
  const unique=new Set(ids.filter(id=>AGENTS_BY_ID[id]));
  const present=new Set([...unique].map(id=>AGENTS_BY_ID[id]!.role));
  const missing=roles.filter(r=>!present.has(r));
  let best=profile.setups[0], match=-1;
  for(const s of profile.setups){
    const n=s.agents.reduce((sum,id)=>sum+Number(unique.has(id)),0);
    if(n>match){match=n;best=s;}
  }
  const pool=profile.setups.flatMap(s=>s.agents);
  const mapFit=[...unique].filter(id=>pool.includes(id)).length;
  const anchorOk=!profile.anchor||unique.has(profile.anchor);
  const score=Math.max(0,Math.min(100,(4-missing.length)*12+match*6+mapFit*4+
    (profile.anchor&&anchorOk?2:0)+Math.max(0,unique.size-3)));
  return {score,missing,mapFit,match,setup:best.name,tip:profile.tip,anchor:profile.anchor,anchorOk};
}

/** Bounded team utility edge, computed once per map. No change to aim or RNG. */
export function vctTeamUtility(ids:readonly string[],map:MapId):number {
  const c=vctComposition(ids,map);
  if(ids.length!==5)return 0;
  return Math.max(-7,Math.min(3,(c.match-2)*.8+(c.mapFit-3)*.35
    -2.35*Number(c.missing.includes('Controller'))
    -1.1*c.missing.length-(c.anchorOk?0:.85)));
}
