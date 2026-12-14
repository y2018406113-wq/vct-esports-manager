import type {
  ActiveMapId,
  Player,
  PlayerAttributes,
  PlayerRole,
  PlayerTraitId,
  RegionId,
  SeasonGroup,
  Team,
} from '../types';
import { ACTIVE_MAP_IDS } from './maps';
import { completeMapProfile } from './maps/simulationProfiles';
import { resolvePlayerTraits } from './traits';
import { RATING_DIMENSIONS, starterRatingV23 } from './playerRatingsV23';

// Fallback for unpublished V2.3 rows, free agents, and legacy/historical edits.
export function computeLegacyPlayerRating(attrs: PlayerAttributes): number {
  const weighted =
    attrs.aim * 0.28 +
    attrs.gameSense * 0.24 +
    attrs.clutch * 0.16 +
    attrs.utility * 0.18 +
    attrs.composure * 0.14;
  return Math.max(0, Math.min(99, Math.round(weighted)));
}

interface IglRatingSeed {
  reading: number;
  calling: number;
}

interface PlayerSeed {
  id: string;
  handle: string;
  name: string;
  nationality: string;
  role: PlayerRole;
  aim: number;
  gameSense: number;
  clutch: number;
  utility: number;
  composure: number;
  agentPool: string[];
  traits?: PlayerTraitId[];
  igl?: IglRatingSeed;
  marketValue?: number;
}

function p(
  id: string,
  handle: string,
  name: string,
  nationality: string,
  role: PlayerRole,
  stats: [number, number, number, number, number],
  agentPool: string[],
  igl?: IglRatingSeed,
  marketValue?: number,
  traits?: PlayerTraitId[],
): PlayerSeed {
  const [aim, gameSense, clutch, utility, composure] = stats;
  return {
    id,
    handle,
    name,
    nationality,
    role,
    aim,
    gameSense,
    clutch,
    utility,
    composure,
    agentPool,
    traits,
    igl,
    marketValue,
  };
}

function makePlayer(teamId: string, seed: PlayerSeed, useV23 = true): Player {
  const row = useV23 ? starterRatingV23(seed.id) : undefined;
  const attributes = row?.stats ?? seed;
  const rating = row?.overall ?? computeLegacyPlayerRating(seed);
  const traits =
    seed.traits && seed.traits.length > 0
      ? seed.traits.slice(0, 2)
      : resolvePlayerTraits({
          id: seed.id,
          role: seed.role,
          aim: attributes.aim,
          clutch: attributes.clutch,
          utility: attributes.utility,
          agentPool: seed.agentPool,
        });
  return {
    id: seed.id,
    handle: seed.handle,
    name: seed.name,
    teamId,
    nationality: seed.nationality,
    role: seed.role,
    aim: attributes.aim,
    gameSense: attributes.gameSense,
    clutch: attributes.clutch,
    utility: attributes.utility,
    composure: attributes.composure,
    rating,
    agentPool: [...seed.agentPool],
    traits,
    ...(seed.igl
      ? {
          isIgl: true,
          iglReading: seed.igl.reading,
          iglCalling: seed.igl.calling,
        }
      : {}),
    marketValue: seed.marketValue ?? rating * 1800,
  };
}

interface TeamSeed {
  id: string;
  name: string;
  shortName: string;
  region: RegionId;
  group: SeasonGroup;
  primaryColor: string;
  secondaryColor: string;
  budget: number;
  isPartner?: boolean;
  transferNotes: string;
  attackRating: number;
  defenseRating: number;
  mapMastery: Team['mapMastery'];
  roster: PlayerSeed[];
}

const TEAM_SEEDS: TeamSeed[] = [
  // =========================================================================
  // VCT CN (12 Teams: 8 2027 Partners + 2 Guests + AQ/FPX Provisional, 60 Players)
  // =========================================================================
  {
    id: 'xlg',
    name: 'XLG Esports',
    shortName: 'XLG',
    region: 'CN',
    group: 'Alpha',
    primaryColor: '#FF4655',
    secondaryColor: '#FDE047',
    budget: 920000,
    isPartner: true,
    transferNotes: 'ZmjjKK与d4v41官宣加盟组银河战舰，Zeus仅口头协议待官宣',
    attackRating: 94,
    defenseRating: 88,
    mapMastery: { abyss: 94, bind: 91, corrode: 82, haven: 68, lotus: 96, summit: 76, sunset: 89, ascent: 79 },
    roster: [
      p('xlg-zmjjkk', 'ZmjjKK', 'Zheng Yongkang', 'CN', 'Duelist', [94, 80, 68, 82, 76], ['jett', 'raze', 'neon', 'iso', 'yoru']),
      p('xlg-zeus', 'Zeus', 'Zhang Hao', 'CN', 'Controller', [84, 88, 85, 89, 86], ['omen', 'viper', 'brimstone', 'astra']),
      p('xlg-d4v41', 'd4v41', 'Khalish Rusyaidee', 'MY', 'Flex', [84, 90, 75, 97, 81], ['skye', 'viper', 'fade', 'vyse']),
      p('xlg-happywei', 'happywei', 'Deng Minwei', 'CN', 'Sentinel', [96, 84, 72, 74, 77], ['cypher', 'killjoy', 'viper', 'vyse']),
      p('xlg-wsleo', 'WsLeo', 'Wu Sheng', 'CN', 'Initiator', [80, 88, 83, 90, 86], ['sova', 'fade', 'kayo', 'breach'], { reading: 86, calling: 85 }),
    ],
  },
  {
    id: 'blg',
    name: 'Bilibili Gaming',
    shortName: 'BLG',
    region: 'CN',
    group: 'Omega',
    primaryColor: '#00A1D6',
    secondaryColor: '#FB7299',
    budget: 820000,
    isPartner: true,
    transferNotes: '签下Smoggy与外援哨位alvinboy重建，rushia退居替补',
    attackRating: 91,
    defenseRating: 88,
    mapMastery: { abyss: 78, bind: 92, corrode: 88, haven: 66, lotus: 83, summit: 91, sunset: 84, ascent: 89 },
    roster: [
      p('blg-whzy', 'whzy', 'Wang Haozhe', 'CN', 'Duelist', [91, 80, 72, 80, 70], ['neon', 'raze', 'jett', 'iso']),
      p('blg-smoggy', 'Smoggy', 'Zhang Zhao', 'CN', 'Controller', [90, 90, 87, 91, 87], ['omen', 'clove', 'brimstone', 'astra']),
      p('blg-knight', 'Knight', 'Liu Yuxiang', 'CN', 'Initiator', [86, 77, 73, 79, 83], ['sova', 'fade', 'gekko', 'breach']),
      p('blg-nephh', 'nephh', 'Marcus Tan', 'SG', 'Sentinel', [87, 84, 76, 93, 79], ['cypher', 'vyse', 'killjoy', 'viper'], { reading: 88, calling: 87 }),
      p('blg-alvinboy', 'alvinboy', 'Alvin Hong', 'CA', 'Flex', [82, 80, 79, 84, 81], ['cypher', 'vyse', 'killjoy', 'kayo']),
    ],
  },
  {
    id: 'edg',
    name: 'EDward Gaming',
    shortName: 'EDG',
    region: 'CN',
    group: 'Alpha',
    primaryColor: '#E11D48',
    secondaryColor: '#F8FAFC',
    budget: 760000,
    isPartner: true,
    transferNotes: '冠军班底解体仅留Jieni7与stew，Rossy、iamgrq、yosemite均为报道人选未官宣',
    attackRating: 84,
    defenseRating: 82,
    mapMastery: { abyss: 85, bind: 84, corrode: 79, haven: 65, lotus: 77, summit: 74, sunset: 88, ascent: 88 },
    roster: [
      p('edg-stew', 'stew', 'Park Young-chan', 'KR', 'Duelist', [93, 93, 85, 80, 68], ['jett', 'raze', 'neon', 'iso']),
      p('edg-jieni7', 'Jieni7', 'Zhang Juntai', 'CN', 'Flex', [77, 83, 81, 87, 77], ['raze', 'yoru', 'kayo', 'iso']),
      p('edg-rossy', 'Rossy', 'Daniel Abedrabbo', 'US', 'Initiator', [87, 88, 91, 90, 69], ['sova', 'fade', 'gekko', 'skye'], { reading: 87, calling: 85 }),
      p('edg-iamgrq', 'iamgrq', 'Gao Ruiqi', 'CN', 'Controller', [79, 80, 76, 83, 78], ['omen', 'astra', 'viper', 'clove']),
      p('edg-yosemite', 'yosemite', 'Wang Lei', 'CN', 'Sentinel', [87, 74, 67, 69, 89], ['cypher', 'killjoy', 'vyse', 'viper']),
    ],
  },
  {
    id: 'jdg',
    name: 'JD Gaming',
    shortName: 'JDG',
    region: 'CN',
    group: 'Omega',
    primaryColor: '#DC2626',
    secondaryColor: '#1E293B',
    budget: 690000,
    isPartner: true,
    transferNotes: 'glacier加盟，BerLIN掌队，六人名单含第六人crownfisher，首发顺位未官方区分',
    attackRating: 86,
    defenseRating: 83,
    mapMastery: { abyss: 82, bind: 64, corrode: 88, haven: 89, lotus: 82, summit: 79, sunset: 73, ascent: 79 },
    roster: [
      p('jdg-glacier', 'glacier', 'Liang Zhekai', 'TW', 'Duelist', [90, 83, 85, 74, 85], ['jett', 'raze', 'neon', 'yoru']),
      p('jdg-zhe', 'Zhe', 'Niu Zhe', 'CN', 'Duelist', [81, 83, 83, 83, 82], ['neon', 'yoru', 'chamber', 'jett']),
      p('jdg-yuicaw', 'Yuicaw', 'Huang Yung-chieh', 'TW', 'Sentinel', [83, 77, 72, 79, 84], ['cypher', 'vyse', 'viper', 'killjoy']),
      p('jdg-berlin', 'BerLIN', 'Zhang Bolin', 'TW', 'Initiator', [70, 69, 70, 82, 67], ['fade', 'sova', 'skye', 'breach']),
      p('jdg-jkuro', 'jkuro', 'Yong Haochong', 'HK', 'Controller', [73, 74, 85, 77, 76], ['omen', 'viper', 'astra', 'clove'], { reading: 84, calling: 83 }),
    ],
  },
  {
    id: 'te',
    name: 'Trace Esports',
    shortName: 'TE',
    region: 'CN',
    group: 'Alpha',
    primaryColor: '#38BDF8',
    secondaryColor: '#0F172A',
    budget: 800000,
    isPartner: true,
    transferNotes: '迎回EDG冠军双核CHICHOO与nobody，预期首发五人稳定',
    attackRating: 85,
    defenseRating: 92,
    mapMastery: { abyss: 83, bind: 67, corrode: 89, haven: 90, lotus: 78, summit: 92, sunset: 79, ascent: 94 },
    roster: [
      p('te-kai', 'Kai', 'Lu Zhinan', 'CN', 'Duelist', [87, 89, 65, 76, 68], ['jett', 'raze', 'iso', 'chamber']),
      p('te-chichoo', 'CHICHOO', 'Wan Shunzhi', 'CN', 'Sentinel', [88, 90, 85, 87, 75], ['viper', 'cypher', 'killjoy', 'vyse']),
      p('te-nobody', 'nobody', 'Wang Senxu', 'CN', 'Initiator', [83, 74, 88, 72, 86], ['sova', 'fade', 'gekko', 'breach'], { reading: 89, calling: 89 }),
      p('te-nicc', 'Nicc', 'Shao Yi-qun', 'TW', 'Flex', [79, 81, 68, 96, 81], ['kayo', 'breach', 'fade', 'sova']),
      p('te-delb', 'deLb', 'Delbert Tanoto', 'ID', 'Controller', [80, 70, 85, 68, 69], ['omen', 'astra', 'viper', 'brimstone']),
    ],
  },
  {
    id: 'tyl',
    name: 'TYLOO',
    shortName: 'TYL',
    region: 'CN',
    group: 'Alpha',
    primaryColor: '#B91C1C',
    secondaryColor: '#FDE68A',
    budget: 650000,
    isPartner: true,
    transferNotes: 'Splash、SiuFatBB、slowly核心留队，Sharks报道加盟未官宣，xihe已降替补、阵容未完全锁定',
    attackRating: 87,
    defenseRating: 83,
    mapMastery: { abyss: 84, bind: 78, corrode: 90, haven: 66, lotus: 84, summit: 82, sunset: 69, ascent: 88 },
    roster: [
      p('tyl-splash', 'Splash', 'Moses Christophe Jonathan', 'ID', 'Duelist', [89, 81, 83, 73, 83], ['jett', 'raze', 'neon', 'yoru']),
      p('tyl-siufatbb', 'SiuFatBB', 'Pong Gaa Hei', 'HK', 'Initiator', [67, 67, 97, 71, 81], ['sova', 'fade', 'breach', 'gekko'], { reading: 88, calling: 87 }),
      p('tyl-slowly', 'slowly', 'Sun Kelun', 'CN', 'Flex', [98, 94, 83, 82, 67], ['kayo', 'breach', 'chamber', 'yoru']),
      p('tyl-xihe', 'xihe', 'Peng Wenbo', 'CN', 'Sentinel', [81, 83, 83, 82, 82], ['cypher', 'killjoy', 'vyse', 'chamber']),
      p('tyl-sharks', 'Sharks', 'Sharks', 'CN', 'Controller', [76, 77, 74, 78, 75], ['kayo', 'skye', 'fade', 'yoru']),
    ],
  },
  {
    id: 'ag',
    name: 'All Gamers',
    shortName: 'AG',
    region: 'CN',
    group: 'Omega',
    primaryColor: '#F97316',
    secondaryColor: '#18181B',
    budget: 780000,
    isPartner: true,
    transferNotes: '重磅引进Jinggg搭档Spring，首发五人齐整，iamgrq为第六人',
    attackRating: 91,
    defenseRating: 83,
    mapMastery: { abyss: 91, bind: 90, corrode: 80, haven: 78, lotus: 93, summit: 68, sunset: 88, ascent: 69 },
    roster: [
      p('ag-jinggg', 'Jinggg', 'Wang Jing Jie', 'SG', 'Duelist', [84, 86, 76, 94, 89], ['raze', 'neon', 'iso', 'clove']),
      p('ag-spring', 'Spring', 'Liu Jiunting', 'TW', 'Controller', [90, 81, 68, 69, 71], ['viper', 'omen', 'astra', 'clove']),
      p('ag-shr1mp', 'Shr1mp', 'Yang Yong', 'CN', 'Initiator', [94, 93, 82, 83, 79], ['sova', 'fade', 'breach', 'gekko']),
      p('ag-f4ngeer', 'f4ngeer', 'Dmitry Sokolov', 'RU', 'Sentinel', [84, 79, 94, 72, 85], ['cypher', 'killjoy', 'vyse', 'chamber']),
      p('ag-k1ra', 'K1ra', 'Huang Zihao', 'CN', 'Flex', [83, 92, 82, 81, 66], ['kayo', 'viper', 'skye', 'yoru'], { reading: 82, calling: 81 }),
    ],
  },
  {
    id: 'wbg',
    name: 'Weibo Gaming',
    shortName: 'WBG',
    region: 'CN',
    group: 'Alpha',
    primaryColor: '#DC2626',
    secondaryColor: '#FACC15',
    budget: 740000,
    isPartner: true,
    transferNotes: '新晋合作队，Lysoar与Erv官宣加盟，Yoyo、heybay待官宣，babybay为报道第六人',
    attackRating: 82,
    defenseRating: 84,
    mapMastery: { abyss: 77, bind: 76, corrode: 89, haven: 88, lotus: 64, summit: 83, sunset: 80, ascent: 89 },
    roster: [
      p('wbg-satoshi', 'Satoshi', 'Fei Zhixian', 'CN', 'Duelist', [84, 84, 83, 84, 84], ['jett', 'raze', 'neon', 'yoru']),
      p('wbg-lysoar', 'Lysoar', 'Liang Youhao', 'CN', 'Sentinel', [73, 76, 67, 86, 92], ['cypher', 'killjoy', 'vyse', 'viper']),
      p('wbg-erv', 'Erv', 'Shen Zhiwei', 'CN', 'Controller', [78, 85, 82, 86, 83], ['omen', 'astra', 'viper', 'brimstone'], { reading: 83, calling: 82 }),
      p('wbg-yoyo', 'Yoyo', 'Xu Youxiang', 'CN', 'Initiator', [73, 80, 76, 77, 95], ['sova', 'fade', 'gekko', 'breach']),
      p('wbg-heybay', 'heybay', 'Ho Shun Hei', 'HK', 'Flex', [76, 79, 71, 90, 66], ['kayo', 'skye', 'viper', 'omen']),
    ],
  },
  {
    id: 'drg',
    name: 'Dragon Ranger Gaming',
    shortName: 'DRG',
    region: 'CN',
    group: 'Omega',
    primaryColor: '#10B981',
    secondaryColor: '#064E3B',
    budget: 650000,
    transferNotes: '访客队晋升赛夺冠留守一级联赛，AAAAY与lucas加盟成六人名单，lucas为第六人',
    attackRating: 85,
    defenseRating: 84,
    mapMastery: { abyss: 89, bind: 67, corrode: 79, haven: 80, lotus: 86, summit: 72, sunset: 85, ascent: 89 },
    roster: [
      p('drg-life', 'Life', 'Qu Donghao', 'CN', 'Duelist', [75, 67, 92, 73, 74], ['jett', 'raze', 'neon', 'iso']),
      p('drg-aaaay', 'AAAAY', 'Zhang Yang', 'CN', 'Initiator', [88, 78, 70, 70, 70], ['sova', 'fade', 'gekko', 'skye'], { reading: 84, calling: 83 }),
      p('drg-flex1n', 'Flex1n', 'Loong Sze-man', 'HK', 'Controller', [81, 79, 75, 94, 80], ['omen', 'astra', 'brimstone', 'clove']),
      p('drg-verse', 'Verse', 'Zhou Zijun', 'CN', 'Sentinel', [83, 85, 85, 84, 85], ['cypher', 'vyse', 'killjoy', 'viper']),
      p('drg-spiritz1', 'SpiritZ1', 'Lin Dingyu', 'CN', 'Flex', [70, 76, 80, 83, 73], ['kayo', 'jett', 'raze', 'yoru']),
    ],
  },
  {
    id: 'nova',
    name: 'Nova Esports',
    shortName: 'NOVA',
    region: 'CN',
    group: 'Omega',
    primaryColor: '#8B5CF6',
    secondaryColor: '#0F172A',
    budget: 610000,
    transferNotes: '访客队晋升赛夺冠保住席位，俄籍决斗swagzor顶替Green进入首发',
    attackRating: 82,
    defenseRating: 81,
    mapMastery: { abyss: 76, bind: 89, corrode: 88, haven: 64, lotus: 83, summit: 82, sunset: 67, ascent: 77 },
    roster: [
      p('nova-swagzor', 'swagzor', 'Mikhail Vanyushin', 'RU', 'Duelist', [74, 69, 65, 69, 75], ['yoru', 'raze', 'jett']),
      p('nova-guang', 'GuanG', 'Guang Honglin', 'CN', 'Flex', [90, 86, 83, 77, 67], ['jett', 'raze', 'neon', 'yoru']),
      p('nova-ezeir', 'Ezeir', 'Zhao Zejun', 'CN', 'Controller', [91, 85, 82, 90, 68], ['omen', 'viper', 'astra', 'brimstone']),
      p('nova-qiutian', 'qiutiaN', 'Bijan Moeinzadeh', 'CN', 'Sentinel', [82, 83, 84, 83, 83], ['cypher', 'killjoy', 'vyse', 'chamber']),
      p('nova-cb', 'cb', 'Wang Qingchuan', 'CN', 'Initiator', [85, 72, 83, 76, 75], ['kayo', 'skye', 'breach', 'sova'], { reading: 81, calling: 80 }),
    ],
  },
  {
    id: 'aq',
    name: 'Any Questions Gaming',
    shortName: 'AQ',
    region: 'CN',
    group: 'Omega',
    primaryColor: '#2563EB',
    secondaryColor: '#F59E0B',
    budget: 520000,
    transferNotes: '暂定占位：全国大赛专业赛道冠军争启点赛席位，Scales为第六人未列入首发',
    attackRating: 78,
    defenseRating: 76,
    mapMastery: { abyss: 74, bind: 72, corrode: 70, haven: 68, lotus: 88, summit: 66, sunset: 73, ascent: 71 },
    roster: [
      p('aq-s1mon', 'S1Mon', 'Xie Mengxun', 'TW', 'Initiator', [69, 81, 93, 95, 76], ['sova', 'fade', 'gekko', 'breach']),
      p('aq-juicy', 'Juicy', 'Tyler Aeria', 'SG', 'Flex', [70, 68, 98, 85, 84], ['kayo', 'clove', 'yoru', 'omen']),
      p('aq-5cm', '5CM', 'Ding Xuanpeng', 'CN', 'Duelist', [67, 73, 76, 88, 66], ['neon', 'jett', 'raze', 'yoru']),
      p('aq-yanggg', 'Yanggg', 'Yang Wenbo', 'CN', 'Sentinel', [76, 78, 77, 80, 78], ['cypher', 'killjoy', 'vyse', 'viper']),
      p('aq-koalanoob', 'koalanoob', 'Gianfranco Potestio', 'CA', 'Controller', [69, 77, 73, 79, 76], ['astra', 'omen', 'viper', 'brimstone'], { reading: 84, calling: 82 }),
    ],
  },
  {
    id: 'fpx',
    name: 'FunPlus Phoenix',
    shortName: 'FPX',
    region: 'CN',
    group: 'Alpha',
    primaryColor: '#EF4444',
    secondaryColor: '#F59E0B',
    budget: 620000,
    transferNotes: '暂定占位：已失合作席位，经全国大赛争启点赛资格，五人阵容保持不变',
    attackRating: 81,
    defenseRating: 80,
    mapMastery: { abyss: 79, bind: 68, corrode: 81, haven: 82, lotus: 88, summit: 73, sunset: 88, ascent: 79 },
    roster: [
      p('fpx-coconut', 'coconut', 'Colin Patrick Chung', 'US', 'Duelist', [68, 74, 79, 88, 75], ['jett', 'raze', 'neon', 'yoru']),
      p('fpx-xlele', 'Xlele', 'Zhao Yanbo', 'CN', 'Initiator', [79, 82, 80, 84, 81], ['sova', 'fade', 'gekko', 'skye']),
      p('fpx-77even', '77even', 'Richard Venskevychius', 'LT', 'Controller', [78, 83, 81, 84, 82], ['omen', 'astra', 'viper', 'brimstone']),
      p('fpx-setrod', 'Setrod', 'Ou Taigeng', 'CN', 'Sentinel', [81, 82, 83, 82, 82], ['cypher', 'killjoy', 'vyse', 'chamber']),
      p('fpx-ye', 'Ye', 'Liu Bocai', 'CN', 'Flex', [76, 83, 81, 84, 82], ['kayo', 'viper', 'yoru', 'breach'], { reading: 77, calling: 78 }),
    ],
  },
  // =========================================================================
  // VCT Pacific (12 Teams: 8 2027 Partners + VARREL + 3 Provisional, 60 Players)
  // =========================================================================
  {
    id: 'prx',
    name: 'Paper Rex',
    shortName: 'PRX',
    region: 'Pacific',
    group: 'Alpha',
    primaryColor: '#EC4899',
    secondaryColor: '#38BDF8',
    budget: 880000,
    isPartner: true,
    transferNotes: 'PatMen回归、primmie加盟，冠军班底再升级',
    attackRating: 93,
    defenseRating: 90,
    mapMastery: { abyss: 92, bind: 88, corrode: 90, haven: 86, lotus: 94, summit: 69, sunset: 91, ascent: 89 },
    roster: [
      p('prx-something', 'something', 'Ilya Petrov', 'RU', 'Duelist', [79, 89, 71, 90, 84], ['jett', 'yoru', 'raze']),
      p('prx-forsaken', 'f0rsakeN', 'Jason Susanto', 'ID', 'Controller', [90, 82, 97, 86, 84], ['omen', 'astra', 'viper', 'kayo'], { reading: 93, calling: 94 }),
      p('prx-invy', 'invy', 'Adrian Jiggs Reyes', 'PH', 'Initiator', [94, 95, 69, 93, 72], ['sova', 'fade', 'skye', 'breach']),
      p('prx-patmen', 'PatMen', 'Patrick Mendoza', 'PH', 'Sentinel', [74, 79, 83, 84, 94], ['cypher', 'killjoy', 'vyse']),
      p('prx-primmie', 'Primmie', 'Papaphat Srichan', 'TH', 'Flex', [90, 88, 83, 84, 81], ['jett', 'yoru', 'neon', 'iso']),
    ],
  },
  {
    id: 'gen',
    name: 'Gen.G',
    shortName: 'GEN',
    region: 'Pacific',
    group: 'Omega',
    primaryColor: '#F59E0B',
    secondaryColor: '#111827',
    budget: 890000,
    isPartner: true,
    transferNotes: 'MaKo、Dambi、Ray加盟重组，Munchkin离队',
    attackRating: 90,
    defenseRating: 89,
    mapMastery: { abyss: 88, bind: 86, corrode: 84, haven: 90, lotus: 87, summit: 69, sunset: 89, ascent: 91 },
    roster: [
      p('gen-t3xture', 't3xture', 'Kim Na-ra', 'KR', 'Duelist', [91, 87, 95, 73, 83], ['jett', 'raze', 'chamber']),
      p('gen-mako', 'MaKo', 'Kim Myeong-gwan', 'KR', 'Controller', [80, 83, 82, 92, 75], ['omen', 'astra', 'viper', 'brimstone'], { reading: 88, calling: 87 }),
      p('gen-karon', 'Karon', 'Kim Won-tae', 'KR', 'Sentinel', [88, 94, 89, 96, 78], ['omen', 'astra', 'viper']),
      p('gen-dambi', 'Dambi', 'Lee Hyuk-kyu', 'KR', 'Initiator', [74, 75, 91, 91, 96], ['neon', 'yoru', 'raze']),
      p('gen-ray', 'Ray', 'Oh Eun-hyuk', 'KR', 'Controller', [85, 82, 78, 80, 82], ['omen', 'astra', 'yoru', 'neon']),
    ],
  },
  {
    id: 't1',
    name: 'T1',
    shortName: 'T1',
    region: 'Pacific',
    group: 'Alpha',
    primaryColor: '#E4002B',
    secondaryColor: '#F8FAFC',
    budget: 880000,
    isPartner: true,
    transferNotes: 'TenZ复出、crashies加盟，银河战舰成型',
    attackRating: 91,
    defenseRating: 88,
    mapMastery: { abyss: 90, bind: 85, corrode: 87, haven: 88, lotus: 86, summit: 69, sunset: 90, ascent: 88 },
    roster: [
      p('t1-buzz', 'BuZz', 'Yu Byung-chul', 'KR', 'Duelist', [82, 78, 85, 79, 93], ['jett', 'raze', 'neon']),
      p('t1-stax', 'stax', 'Kim Gu-taek', 'KR', 'Initiator', [72, 77, 78, 88, 92], ['sova', 'fade', 'breach', 'kayo'], { reading: 90, calling: 92 }),
      p('t1-tenz', 'TenZ', 'Tyson Ngo', 'CA', 'Controller', [75, 87, 70, 98, 88], ['omen', 'astra', 'yoru', 'jett']),
      p('t1-izu', 'iZu', 'Ham Woo-ju', 'KR', 'Sentinel', [70, 78, 92, 89, 80], ['cypher', 'killjoy', 'vyse']),
      p('t1-crashies', 'crashies', 'Austin Roberts', 'US', 'Flex', [80, 84, 87, 81, 96], ['sova', 'skye', 'fade', 'kayo']),
    ],
  },
  {
    id: 'rrq',
    name: 'Rex Regum Qeon',
    shortName: 'RRQ',
    region: 'Pacific',
    group: 'Omega',
    primaryColor: '#FBBF24',
    secondaryColor: '#1E293B',
    budget: 710000,
    isPartner: true,
    transferNotes: 'xavi8k与autumn加盟（Sheep报道口头协议，待官宣），crazyguy离队',
    attackRating: 85,
    defenseRating: 84,
    mapMastery: { abyss: 84, bind: 90, corrode: 82, haven: 80, lotus: 85, summit: 69, sunset: 83, ascent: 81 },
    roster: [
      p('rrq-jemkin', 'Jemkin', 'Maksim Batorov', 'RU', 'Duelist', [93, 93, 74, 77, 79], ['jett', 'yoru', 'raze']),
      p('rrq-monyet', 'Monyet', 'Cahya Nugraha', 'ID', 'Controller', [79, 72, 95, 77, 85], ['omen', 'astra', 'viper']),
      p('rrq-xffero', 'xffero', 'David Monangin', 'ID', 'Sentinel', [79, 80, 93, 81, 83], ['cypher', 'killjoy', 'viper']),
      p('rrq-xavi8k', 'xavi8k', 'Xavier Juan', 'PH', 'Initiator', [92, 89, 87, 87, 84], ['sova', 'fade', 'gekko'], { reading: 88, calling: 87 }),
      p('rrq-autumn', 'autumn', 'Kale Dunne', 'AU', 'Flex', [85, 83, 84, 82, 85], ['yoru', 'omen', 'iso', 'viper']),
    ],
  },
  {
    id: 'zeta',
    name: 'ZETA DIVISION',
    shortName: 'ZETA',
    region: 'Pacific',
    group: 'Alpha',
    primaryColor: '#A3E635',
    secondaryColor: '#0F172A',
    budget: 620000,
    isPartner: true,
    transferNotes: 'KEN、yatsuka新加盟，三老带两新',
    attackRating: 80,
    defenseRating: 81,
    mapMastery: { abyss: 78, bind: 80, corrode: 76, haven: 88, lotus: 79, summit: 69, sunset: 81, ascent: 80 },
    roster: [
      p('zeta-syouta', 'SyouTa', 'Shota Aoki', 'JP', 'Duelist', [66, 73, 70, 66, 84], ['jett', 'raze', 'yoru']),
      p('zeta-yatsuka', 'yatsuka', 'Kazuya Ikeda', 'JP', 'Controller', [89, 88, 94, 70, 84], ['omen', 'astra', 'viper']),
      p('zeta-absol', 'Absol', 'Kazuki Fujinoki', 'JP', 'Flex', [85, 82, 94, 79, 82], ['skye', 'gekko', 'cypher']),
      p('zeta-ken', 'KEN', 'Kim Yun-seung', 'KR', 'Sentinel', [93, 91, 86, 86, 83], ['viper', 'vyse', 'cypher']),
      p('zeta-eko', 'eKo', 'Yeom Wang-ryong', 'KR', 'Initiator', [90, 90, 78, 86, 83], ['sova', 'fade', 'gekko'], { reading: 84, calling: 83 }),
    ],
  },
  {
    id: 'cr',
    name: 'Crazy Raccoon',
    shortName: 'CR',
    region: 'Pacific',
    group: 'Omega',
    primaryColor: '#E84A6F',
    secondaryColor: '#2B2B3A',
    budget: 850000,
    isPartner: true,
    transferNotes: '时隔多年重返VCT合作队，Meiy领衔DFM旧核重组（11月30日官宣）',
    attackRating: 82,
    defenseRating: 81,
    mapMastery: { abyss: 82, bind: 79, corrode: 80, haven: 88, lotus: 81, summit: 69, sunset: 83, ascent: 80 },
    roster: [
      p('cr-meiy', 'Meiy', 'Ibuki Seki', 'JP', 'Duelist', [89, 85, 90, 70, 67], ['jett', 'raze', 'neon']),
      p('cr-akame', 'Akame', 'Yu Gwang-hui', 'KR', 'Initiator', [86, 86, 75, 78, 70], ['fade', 'sova', 'neon', 'kayo']),
      p('cr-sugarz3ro', 'SugarZ3ro', 'Shota Watanabe', 'JP', 'Controller', [74, 76, 69, 82, 85], ['omen', 'astra', 'viper', 'brimstone'], { reading: 86, calling: 85 }),
      p('cr-clz', 'CLZ', 'Hikaru Mizutani', 'JP', 'Sentinel', [66, 75, 94, 68, 73], ['skye', 'viper', 'cypher', 'gekko']),
      p('cr-aace', 'Aace', 'Souta Itou', 'JP', 'Duelist', [92, 89, 69, 74, 74], ['jett', 'yoru', 'raze']),
    ],
  },
  {
    id: 'fs',
    name: 'FULL SENSE',
    shortName: 'FS',
    region: 'Pacific',
    group: 'Alpha',
    primaryColor: '#FF6B00',
    secondaryColor: '#141414',
    budget: 750000,
    isPartner: true,
    transferNotes: '新晋合作队（接替Talon），Kr1stal与ara两名外援加盟',
    attackRating: 82,
    defenseRating: 80,
    mapMastery: { abyss: 80, bind: 88, corrode: 79, haven: 78, lotus: 82, summit: 69, sunset: 81, ascent: 79 },
    roster: [
      p('fs-ara', 'ara', 'Eduard-George Hanceriuc', 'RO', 'Duelist', [77, 84, 77, 70, 86], ['jett', 'neon', 'yoru']),
      p('fs-kr1stal', 'Kr1stal', 'Savva Fedorov', 'RU', 'Flex', [85, 82, 92, 70, 71], ['sova', 'fade', 'cypher'], { reading: 84, calling: 83 }),
      p('fs-seph1roth', 'seph1roth', 'Chinnakrit Phoojaroen', 'TH', 'Sentinel', [89, 88, 78, 83, 78], ['cypher', 'killjoy', 'viper']),
      p('fs-killua', 'killua', 'Tanate Teerasawad', 'TH', 'Initiator', [85, 86, 86, 70, 89], ['sova', 'fade', 'gekko', 'breach']),
      p('fs-jitboys', 'JitBoyS', 'Jittana Nokngam', 'TH', 'Controller', [79, 81, 76, 90, 77], ['omen', 'astra', 'viper', 'brimstone']),
    ],
  },
  {
    id: 'gam',
    name: 'GAM Esports',
    shortName: 'GAM',
    region: 'Pacific',
    group: 'Omega',
    primaryColor: '#FFD400',
    secondaryColor: '#111111',
    budget: 600000,
    isPartner: true,
    transferNotes: '越南首支合作队，仅官宣IGL crazyguy一人，其余四席未官宣，暂以越南最强队Fancy United核心占位',
    attackRating: 74,
    defenseRating: 73,
    mapMastery: { abyss: 70, bind: 72, corrode: 68, haven: 71, lotus: 88, summit: 66, sunset: 72, ascent: 69 },
    roster: [
      p('gam-crazyguy', 'crazyguy', 'Ngô Công Anh', 'VN', 'Controller', [68, 77, 75, 85, 80], ['omen', 'astra', 'viper', 'brimstone'], { reading: 89, calling: 88 }),
      p('gam-twilight', 'Twilight', 'Hoàng Minh Dũng', 'VN', 'Duelist', [86, 76, 80, 68, 78], ['jett', 'raze', 'yoru', 'neon']),
      p('gam-f1cio', 'f1cio', 'f1cio', 'VN', 'Initiator', [83, 88, 91, 90, 77], ['sova', 'fade', 'gekko', 'skye']),
      p('gam-nia', 'Nia', 'Trịnh Huỳnh Thiên Ân', 'VN', 'Flex', [76, 78, 75, 80, 76], ['kayo', 'skye', 'breach', 'fade']),
      p('gam-devicehp', 'deviceHP', 'Nguyễn Văn Thành Đạt', 'VN', 'Sentinel', [77, 77, 76, 81, 78], ['cypher', 'killjoy', 'vyse', 'chamber']),
    ],
  },
  {
    id: 'varrel',
    name: 'VARREL',
    shortName: 'VARREL',
    region: 'Pacific',
    group: 'Alpha',
    primaryColor: '#C8102E',
    secondaryColor: '#101418',
    budget: 550000,
    transferNotes: '韩国资格赛冠军（决赛胜Nongshim），Foxy9领衔全韩班直通启点赛',
    attackRating: 81,
    defenseRating: 80,
    mapMastery: { abyss: 81, bind: 79, corrode: 80, haven: 78, lotus: 88, summit: 69, sunset: 80, ascent: 79 },
    roster: [
      p('varrel-foxy9', 'Foxy9', 'Jung Jae-sung', 'KR', 'Flex', [75, 80, 97, 86, 81], ['jett', 'raze', 'yoru', 'chamber']),
      p('varrel-xuna', 'XuNa', 'Kim Tae-geon', 'KR', 'Initiator', [91, 92, 77, 82, 78], ['sova', 'fade', 'skye']),
      p('varrel-ash', 'Ash', 'Ha Hyun-cheol', 'KR', 'Duelist', [79, 88, 84, 74, 89], ['neon', 'jett', 'yoru']),
      p('varrel-jinboong', 'Jinboong', 'Kim Jin-won', 'KR', 'Controller', [69, 69, 78, 74, 74], ['cypher', 'killjoy', 'viper', 'vyse'], { reading: 82, calling: 80 }),
      p('varrel-raxcal', 'RaxcaL', 'Kim Min-seok', 'KR', 'Sentinel', [65, 72, 78, 74, 76], ['cypher', 'killjoy', 'vyse', 'jett']),
    ],
  },
  {
    id: 'dfm',
    name: 'DetonatioN FocusMe',
    shortName: 'DFM',
    region: 'Pacific',
    group: 'Omega',
    primaryColor: '#2563EB',
    secondaryColor: '#E2E8F0',
    budget: 580000,
    transferNotes: '暂定占位·日本席资格赛未决（决赛12月11-12日），11月30日官宣全新五人组',
    attackRating: 78,
    defenseRating: 77,
    mapMastery: { abyss: 76, bind: 78, corrode: 74, haven: 88, lotus: 77, summit: 69, sunset: 78, ascent: 76 },
    roster: [
      p('dfm-minty', 'Minty', 'Daiki Kato', 'JP', 'Duelist', [67, 78, 81, 91, 80], ['jett', 'neon', 'yoru']),
      p('dfm-lakia', 'Lakia', 'Kim Jong-min', 'KR', 'Flex', [82, 82, 82, 82, 87], ['sova', 'skye', 'fade']),
      p('dfm-suggest', 'Suggest', 'Seo Jae-young', 'KR', 'Sentinel', [85, 84, 84, 83, 84], ['cypher', 'killjoy', 'chamber']),
      p('dfm-popogachi', 'popogachi', 'Souta Morita', 'JP', 'Initiator', [80, 84, 82, 86, 83], ['sova', 'fade', 'breach'], { reading: 83, calling: 82 }),
      p('dfm-gyen', 'gyen', 'Koki Nakamura', 'JP', 'Controller', [70, 72, 66, 71, 86], ['omen', 'astra', 'viper']),
    ],
  },
  {
    id: 'bts',
    name: 'Team Secret x BOOM',
    shortName: 'BTS',
    region: 'Pacific',
    group: 'Alpha',
    primaryColor: '#D92323',
    secondaryColor: '#5E35B1',
    budget: 500000,
    transferNotes: '暂定占位·东南亚席资格赛未决，BOOM与Team Secret合并队（阵容为12月6日公布版本）',
    attackRating: 77,
    defenseRating: 76,
    mapMastery: { abyss: 75, bind: 77, corrode: 73, haven: 74, lotus: 88, summit: 69, sunset: 76, ascent: 74 },
    roster: [
      p('bts-xan', 'xan', 'Xan Ng', 'MY', 'Duelist', [82, 74, 76, 65, 72], ['neon', 'raze', 'yoru']),
      p('bts-iceyyy', 'Iceyyy', 'Lionel Tay Zi', 'SG', 'Duelist', [81, 74, 76, 65, 73], ['yoru', 'neon', 'raze']),
      p('bts-natz', 'naTz', 'Jonathan Adiputra', 'ID', 'Controller', [75, 79, 74, 81, 78], ['omen', 'brimstone', 'astra']),
      p('bts-kellys', 'kellyS', 'Kelly Sedillo', 'PH', 'Sentinel', [70, 68, 66, 87, 90], ['cypher', 'killjoy', 'viper']),
      p('bts-ncslasher', 'NcSlasher', 'Sheldon Andersen Chandra', 'ID', 'Initiator', [71, 74, 66, 86, 98], ['sova', 'fade', 'gekko'], { reading: 83, calling: 82 }),
    ],
  },
  {
    id: 'ns',
    name: 'Nongshim RedForce',
    shortName: 'NS',
    region: 'Pacific',
    group: 'Omega',
    primaryColor: '#B91C1C',
    secondaryColor: '#FFFFFF',
    budget: 580000,
    transferNotes: '暂定占位·LCQ席未决，UdoTan、Rb加盟，韩国资格赛决赛惜败VARREL',
    attackRating: 83,
    defenseRating: 82,
    mapMastery: { abyss: 83, bind: 81, corrode: 82, haven: 80, lotus: 90, summit: 69, sunset: 82, ascent: 81 },
    roster: [
      p('ns-xross', 'Xross', 'Jeonghwan', 'KR', 'Duelist', [71, 81, 75, 94, 80], ['jett', 'neon', 'yoru']),
      p('ns-francis', 'Francis', 'Kim Mu-bin', 'KR', 'Initiator', [90, 85, 74, 87, 73], ['sova', 'fade', 'breach'], { reading: 85, calling: 84 }),
      p('ns-ivy', 'Ivy', 'Park Sung-hyeon', 'KR', 'Controller', [74, 89, 84, 91, 83], ['skye', 'gekko', 'omen']),
      p('ns-udotan', 'UdoTan', 'Go Kyung-won', 'KR', 'Sentinel', [79, 70, 76, 67, 76], ['cypher', 'killjoy', 'vyse']),
      p('ns-rb', 'Rb', 'Goo Sang-min', 'KR', 'Flex', [93, 78, 82, 73, 68], ['yoru', 'omen', 'chamber', 'neon']),
    ],
  },
  // =========================================================================
  // VCT Americas (12 Teams: 8 2027 Partners + SRB/2G Qualified + 2 Provisional, 60 Players)
  // =========================================================================
  {
    id: 'sen',
    name: 'Sentinels',
    shortName: 'SEN',
    region: 'Americas',
    group: 'Omega',
    primaryColor: '#CE0E2D',
    secondaryColor: '#18181B',
    budget: 900000,
    isPartner: true,
    transferNotes: '引入ENVY新星canezerra打首发，Zellsis退居第六人',
    attackRating: 90,
    defenseRating: 88,
    mapMastery: { abyss: 88, bind: 86, corrode: 84, haven: 90, lotus: 87, summit: 69, sunset: 89, ascent: 91 },
    roster: [
      p('sen-oxy', 'OXY', 'Francis Hoang', 'US', 'Duelist', [89, 85, 84, 81, 70], ['jett', 'neon', 'raze', 'yoru']),
      p('sen-brawk', 'brawk', 'Brock Somerhalder', 'US', 'Initiator', [94, 94, 68, 88, 79], ['sova', 'fade', 'skye', 'kayo']),
      p('sen-keiko', 'keiko', 'Georgio Sanassy', 'GB', 'Controller', [96, 92, 84, 72, 88], ['omen', 'astra', 'viper', 'brimstone']),
      p('sen-johnqt', 'johnqt', 'Mohamed Amine Ouarid', 'MA', 'Sentinel', [83, 92, 79, 87, 83], ['cypher', 'killjoy', 'vyse'], { reading: 94, calling: 92 }),
      p('sen-canezerra', 'canezerra', 'Alex Banyasz', 'US', 'Flex', [94, 92, 90, 89, 83], ['yoru', 'neon', 'raze', 'chamber']),
    ],
  },
  {
    id: 'g2',
    name: 'G2 Esports',
    shortName: 'G2',
    region: 'Americas',
    group: 'Omega',
    primaryColor: '#E11D48',
    secondaryColor: '#CBD5E1',
    budget: 880000,
    isPartner: true,
    transferNotes: '2027新晋合作队，签下kiNgg、Sato与HYUNMIN完成重组',
    attackRating: 91,
    defenseRating: 90,
    mapMastery: { abyss: 89, bind: 88, corrode: 86, haven: 88, lotus: 90, summit: 69, sunset: 87, ascent: 90 },
    roster: [
      p('g2-sato', 'Sato', 'Eduardo Nagahama', 'BR', 'Duelist', [95, 84, 81, 76, 78], ['jett', 'raze', 'neon', 'yoru']),
      p('g2-trent', 'trent', 'Trent Cairns', 'US', 'Initiator', [92, 92, 98, 86, 88], ['sova', 'fade', 'breach', 'kayo']),
      p('g2-kingg', 'kiNgg', 'Francisco Aravena', 'CL', 'Controller', [88, 92, 88, 86, 80], ['omen', 'viper', 'astra', 'brimstone'], { reading: 90, calling: 88 }),
      p('g2-leaf', 'leaf', 'Nathan Orf', 'US', 'Sentinel', [95, 92, 90, 83, 85], ['cypher', 'killjoy', 'vyse', 'chamber']),
      p('g2-hyunmin', 'HYUNMIN', 'Jung Hyun-min', 'KR', 'Flex', [88, 88, 67, 77, 85], ['skye', 'kayo', 'fade', 'gekko']),
    ],
  },
  {
    id: 'nrg',
    name: 'NRG',
    shortName: 'NRG',
    region: 'Americas',
    group: 'Alpha',
    primaryColor: '#F97316',
    secondaryColor: '#F8FAFC',
    budget: 780000,
    isPartner: true,
    transferNotes: '重磅签下自由身的zekken，s0m离队',
    attackRating: 90,
    defenseRating: 89,
    mapMastery: { abyss: 90, bind: 87, corrode: 85, haven: 89, lotus: 88, summit: 69, sunset: 90, ascent: 88 },
    roster: [
      p('nrg-mada', 'mada', 'Adam Pampuch', 'CA', 'Duelist', [87, 78, 78, 79, 79], ['jett', 'raze', 'neon', 'yoru']),
      p('nrg-zekken', 'zekken', 'Zachary Patrone', 'US', 'Flex', [91, 88, 86, 88, 87], ['yoru', 'neon', 'raze', 'sova']),
      p('nrg-eeiu', 'eeiu', 'Daniel Vucenovic', 'CA', 'Initiator', [88, 93, 77, 85, 82], ['sova', 'fade', 'skye', 'kayo']),
      p('nrg-skuba', 'skuba', 'Logan Jenkins', 'US', 'Sentinel', [86, 85, 93, 76, 93], ['cypher', 'killjoy', 'vyse', 'viper']),
      p('nrg-ethan', 'Ethan', 'Ethan Arnold', 'US', 'Controller', [82, 88, 88, 95, 87], ['omen', 'brimstone', 'viper', 'astra'], { reading: 91, calling: 89 }),
    ],
  },
  {
    id: 'lev',
    name: 'Leviatán',
    shortName: 'LEV',
    region: 'Americas',
    group: 'Alpha',
    primaryColor: '#0EA5E9',
    secondaryColor: '#0F172A',
    budget: 770000,
    isPartner: true,
    transferNotes: '梦之队：伦敦大师赛冠军三人组加冠军赛MVP erde与lukxo',
    attackRating: 93,
    defenseRating: 90,
    mapMastery: { abyss: 92, bind: 90, corrode: 88, haven: 91, lotus: 93, summit: 69, sunset: 90, ascent: 89 },
    roster: [
      p('lev-neon', 'Neon', 'Bruno Rodríguez', 'AR', 'Duelist', [89, 94, 94, 85, 87], ['neon', 'yoru', 'raze', 'jett']),
      p('lev-blowz', 'blowz', 'Guilherme Oliveira', 'BR', 'Controller', [86, 92, 94, 86, 84], ['omen', 'viper', 'astra', 'brimstone']),
      p('lev-spikezin', 'spikeziN', 'Rodrigo Lombardi', 'BR', 'Flex', [82, 77, 78, 73, 78], ['skye', 'kayo', 'fade', 'viper']),
      p('lev-erde', 'erde', 'Roberto Lobos', 'CL', 'Initiator', [84, 89, 89, 88, 91], ['sova', 'fade', 'gekko', 'kayo'], { reading: 91, calling: 89 }),
      p('lev-lukxo', 'lukxo', 'Lucca Travaioli', 'BR', 'Sentinel', [97, 89, 82, 74, 70], ['cypher', 'killjoy', 'vyse', 'chamber']),
    ],
  },
  {
    id: 'kru',
    name: 'KRÜ Esports',
    shortName: 'KRU',
    region: 'Americas',
    group: 'Alpha',
    primaryColor: '#EC4899',
    secondaryColor: '#18181B',
    budget: 700000,
    isPartner: true,
    transferNotes: '阵容未官宣，按媒体报道五人组暂定（Darker、Shyy、David、benG、raised）',
    attackRating: 82,
    defenseRating: 81,
    mapMastery: { abyss: 80, bind: 82, corrode: 78, haven: 81, lotus: 88, summit: 69, sunset: 80, ascent: 79 },
    roster: [
      p('kru-raised', 'raised', 'raised', 'BR', 'Duelist', [87, 89, 91, 81, 79], ['jett', 'raze', 'neon', 'yoru']),
      p('kru-darker', 'Darker', 'Juan Castro Cicuamia', 'CO', 'Flex', [93, 94, 92, 93, 85], ['yoru', 'skye', 'kayo', 'raze'], { reading: 82, calling: 80 }),
      p('kru-david', 'David', 'David', 'CL', 'Initiator', [80, 82, 79, 84, 81], ['sova', 'fade', 'breach', 'gekko']),
      p('kru-beng', 'benG', 'Benjamin Hidalgo', 'CL', 'Controller', [78, 80, 78, 82, 80], ['omen', 'viper', 'astra', 'brimstone']),
      p('kru-shyy', 'Shyy', 'Fabián Usnayo', 'CL', 'Sentinel', [88, 83, 94, 80, 71], ['cypher', 'killjoy', 'vyse', 'viper']),
    ],
  },
  {
    id: 'loud',
    name: 'LOUD',
    shortName: 'LOUD',
    region: 'Americas',
    group: 'Alpha',
    primaryColor: '#22C55E',
    secondaryColor: '#09090B',
    budget: 730000,
    isPartner: true,
    transferNotes: '冠军阵容仅留tkzin与DaviH，LOUD 2.0大换血重建',
    attackRating: 89,
    defenseRating: 88,
    mapMastery: { abyss: 87, bind: 89, corrode: 85, haven: 86, lotus: 88, summit: 69, sunset: 90, ascent: 87 },
    roster: [
      p('loud-tkzin', 'tkzin', 'Enzo Guimaraes Zimiani', 'BR', 'Duelist', [86, 85, 91, 78, 84], ['neon', 'yoru', 'raze']),
      p('loud-davih', 'DaviH', 'David Cruz', 'PT', 'Initiator', [91, 91, 86, 75, 85], ['fade', 'sova', 'gekko', 'skye']),
      p('loud-cortezia', 'cortezia', 'Gabriel Cortez', 'BR', 'Sentinel', [79, 80, 69, 75, 86], ['cypher', 'killjoy', 'vyse', 'viper']),
      p('loud-basic', 'basic', 'Luis Henrique Tessaro', 'BR', 'Controller', [89, 90, 90, 94, 83], ['omen', 'viper', 'kayo', 'skye']),
      p('loud-artzin', 'artzin', 'Arthur Araujo', 'BR', 'Flex', [76, 68, 85, 74, 85], ['omen', 'astra', 'breach', 'skye'], { reading: 88, calling: 86 }),
    ],
  },
  {
    id: '100t',
    name: '100 Thieves',
    shortName: '100T',
    region: 'Americas',
    group: 'Omega',
    primaryColor: '#DC2626',
    secondaryColor: '#0A0A0A',
    budget: 710000,
    isPartner: true,
    transferNotes: '原班人马全员续约，Stage 2冠军班底出战2027',
    attackRating: 87,
    defenseRating: 86,
    mapMastery: { abyss: 85, bind: 84, corrode: 83, haven: 90, lotus: 84, summit: 69, sunset: 86, ascent: 88 },
    roster: [
      p('100t-timotino', 'Timotino', 'Timothée Lavigne Dupont', 'CA', 'Duelist', [91, 87, 65, 78, 84], ['jett', 'neon', 'raze', 'yoru']),
      p('100t-asuna', 'Asuna', 'Peter Mazuryk', 'US', 'Flex', [70, 79, 97, 96, 82], ['raze', 'yoru', 'kayo', 'skye']),
      p('100t-vora', 'vora', 'Jordan Pulwer', 'US', 'Initiator', [81, 89, 75, 81, 88], ['sova', 'fade', 'breach', 'gekko'], { reading: 90, calling: 88 }),
      p('100t-bang', 'bang', 'Sean Bezerra', 'US', 'Controller', [82, 84, 86, 82, 72], ['omen', 'astra', 'viper', 'brimstone']),
      p('100t-cryocells', 'Cryocells', 'Matthew Panganiban', 'US', 'Sentinel', [92, 95, 87, 91, 79], ['cypher', 'killjoy', 'vyse', 'chamber']),
    ],
  },
  {
    id: 'mibr',
    name: 'MIBR',
    shortName: 'MIBR',
    region: 'Americas',
    group: 'Omega',
    primaryColor: '#EAB308',
    secondaryColor: '#1E3A8A',
    budget: 640000,
    isPartner: true,
    transferNotes: '阵容未官宣，按媒体报道五人组暂定（dgzin、Mazino、phc、Kring、turkish）',
    attackRating: 81,
    defenseRating: 80,
    mapMastery: { abyss: 79, bind: 81, corrode: 78, haven: 80, lotus: 88, summit: 69, sunset: 79, ascent: 80 },
    roster: [
      p('mibr-dgzin', 'dgzin', 'Douglas Silva', 'BR', 'Duelist', [83, 84, 69, 70, 65], ['jett', 'raze', 'neon', 'yoru']),
      p('mibr-mazino', 'Mazino', 'Roberto Rivas', 'CL', 'Flex', [87, 82, 82, 91, 78], ['omen', 'viper', 'kayo', 'skye']),
      p('mibr-phc', 'phc', 'phc', 'BR', 'Initiator', [80, 88, 91, 93, 81], ['sova', 'fade', 'skye', 'gekko'], { reading: 85, calling: 83 }),
      p('mibr-kring', 'Kring', 'Kring', 'BR', 'Controller', [90, 88, 94, 69, 79], ['omen', 'astra', 'viper', 'brimstone']),
      p('mibr-turkish', 'turkish', 'turkish', 'BR', 'Sentinel', [78, 74, 85, 74, 79], ['cypher', 'killjoy', 'vyse']),
    ],
  },
  {
    id: 'srb',
    name: 'Shopify Rebellion Black',
    shortName: 'SRB',
    region: 'Americas',
    group: 'Alpha',
    primaryColor: '#008060',
    secondaryColor: '#0B0F0C',
    budget: 480000,
    transferNotes: '北美资格赛冠军，M80核心三人加zander与Smoke',
    attackRating: 80,
    defenseRating: 79,
    mapMastery: { abyss: 78, bind: 76, corrode: 75, haven: 88, lotus: 77, summit: 69, sunset: 78, ascent: 80 },
    roster: [
      p('srb-smoke', 'Smoke', 'Smoke', 'US', 'Duelist', [84, 78, 81, 72, 80], ['neon', 'raze', 'yoru', 'jett']),
      p('srb-kyu', 'Kyu', 'Mirel Braco Hrustemovic', 'CA', 'Initiator', [77, 84, 90, 88, 81], ['sova', 'fade', 'skye', 'kayo']),
      p('srb-nismo', 'NiSMO', 'Marc-Andre Tayar', 'LB', 'Flex', [83, 85, 79, 94, 83], ['skye', 'kayo', 'breach', 'gekko']),
      p('srb-boni', 'Boni', 'Mark Bonifacio', 'PH', 'Sentinel', [85, 83, 84, 85, 81], ['cypher', 'killjoy', 'vyse', 'chamber']),
      p('srb-zander', 'zander', 'Alexander Dituri', 'CA', 'Controller', [73, 81, 92, 84, 78], ['omen', 'astra', 'viper', 'brimstone'], { reading: 86, calling: 84 }),
    ],
  },
  {
    id: '2g',
    name: '2Game Esports',
    shortName: '2G',
    region: 'Americas',
    group: 'Omega',
    primaryColor: '#7C3AED',
    secondaryColor: '#FDE047',
    budget: 500000,
    transferNotes: '巴西资格赛冠军，frz领衔、xenom回归',
    attackRating: 77,
    defenseRating: 76,
    mapMastery: { abyss: 74, bind: 77, corrode: 72, haven: 75, lotus: 88, summit: 70, sunset: 76, ascent: 74 },
    roster: [
      p('2g-gobera', 'gobera', 'Vitor Gobo', 'BR', 'Duelist', [68, 70, 80, 70, 68], ['jett', 'raze', 'neon', 'yoru']),
      p('2g-prozin', 'prozin', 'Wallacy Sales', 'BR', 'Initiator', [84, 83, 79, 78, 78], ['sova', 'fade', 'skye', 'gekko']),
      p('2g-zanatsu', 'Zanatsu', 'Carlos Eduardo', 'BR', 'Flex', [85, 80, 78, 76, 78], ['yoru', 'kayo', 'raze', 'skye']),
      p('2g-xenom', 'xenom', 'Eduardo Soeiro', 'BR', 'Controller', [72, 82, 78, 90, 87], ['omen', 'astra', 'viper', 'brimstone']),
      p('2g-frz', 'frz', 'Leandro Gomes', 'BR', 'Sentinel', [76, 70, 96, 69, 82], ['cypher', 'killjoy', 'vyse', 'viper'], { reading: 84, calling: 82 }),
    ],
  },
  {
    id: '9z',
    name: '9z Team',
    shortName: '9Z',
    region: 'Americas',
    group: 'Alpha',
    primaryColor: '#7C3AED',
    secondaryColor: '#0F0F1A',
    budget: 380000,
    transferNotes: '暂定占位（拉美席）：南区冠军，南北决赛未打；阵容为俱乐部官宣的季后赛五人',
    attackRating: 76,
    defenseRating: 75,
    mapMastery: { abyss: 73, bind: 75, corrode: 71, haven: 74, lotus: 88, summit: 69, sunset: 75, ascent: 73 },
    roster: [
      p('9z-tacolilla', 'Tacolilla', 'Vicente Compagnon', 'CL', 'Duelist', [69, 78, 80, 84, 80], ['jett', 'raze', 'neon', 'yoru']),
      p('9z-dantedeu5', 'Dantedeu5', 'Jesús Federico Larrosa', 'AR', 'Flex', [65, 67, 81, 85, 83], ['yoru', 'skye', 'kayo', 'raze']),
      p('9z-melser', 'Melser', 'Marco Eliot Machuca Amaro', 'CL', 'Controller', [71, 77, 80, 77, 78], ['omen', 'viper', 'astra', 'brimstone']),
      p('9z-siduzord', 'Siduzord', 'Renan Siduoski', 'BR', 'Initiator', [79, 85, 94, 79, 81], ['sova', 'fade', 'breach', 'skye'], { reading: 83, calling: 81 }),
      p('9z-rubkkoide', 'rubkkoide', 'Facundo Chavez', 'AR', 'Sentinel', [82, 79, 91, 66, 80], ['cypher', 'killjoy', 'vyse', 'chamber']),
    ],
  },
  {
    id: 'yfp',
    name: 'YFP',
    shortName: 'YFP',
    region: 'Americas',
    group: 'Omega',
    primaryColor: '#FFD400',
    secondaryColor: '#1F2937',
    budget: 360000,
    transferNotes: '暂定占位（LCQ席）：北美资格赛亚军，将战12月17-18日LCQ',
    attackRating: 76,
    defenseRating: 77,
    mapMastery: { abyss: 75, bind: 74, corrode: 73, haven: 88, lotus: 74, summit: 70, sunset: 76, ascent: 77 },
    roster: [
      p('yfp-jerrwin', 'Jerrwin', 'Gurjiwan Gill', 'CA', 'Duelist', [85, 83, 65, 79, 79], ['jett', 'neon', 'raze', 'yoru']),
      p('yfp-flyuh', 'flyuh', 'Xavier Carlson', 'US', 'Initiator', [72, 70, 78, 74, 74], ['sova', 'fade', 'breach', 'kayo'], { reading: 87, calling: 85 }),
      p('yfp-moose', 'moose', 'Kaleb Jayne', 'CA', 'Controller', [73, 79, 83, 66, 82], ['omen', 'viper', 'astra', 'brimstone']),
      p('yfp-notexxd', 'Notexxd', 'Jaden Anderson', 'US', 'Sentinel', [85, 81, 76, 69, 80], ['cypher', 'killjoy', 'vyse', 'viper']),
      p('yfp-toozy', 'toozy', 'Anthony De Leon', 'US', 'Flex', [65, 75, 87, 92, 80], ['omen', 'skye', 'kayo', 'viper']),
    ],
  },
  // =========================================================================
  // VCT EMEA (12 Teams: 8 2027 Partners + 4 Qualifiers, 60 Players)
  // =========================================================================
  {
    id: 'fnc',
    name: 'Fnatic',
    shortName: 'FNC',
    region: 'EMEA',
    group: 'Alpha',
    primaryColor: '#FF5900',
    secondaryColor: '#111827',
    budget: 880000,
    isPartner: true,
    transferNotes: 'valyn领衔彻底换血',
    attackRating: 87,
    defenseRating: 93,
    mapMastery: { abyss: 88, bind: 69, corrode: 92, haven: 94, lotus: 86, summit: 90, sunset: 86, ascent: 93 },
    roster: [
      p('fnc-kaajak', 'kaajak', 'Kajetan Haremski', 'PL', 'Duelist', [92, 90, 93, 78, 90], ['jett', 'raze', 'neon', 'yoru']),
      p('fnc-cloud', 'Cloud', 'Kirill Nekhozhin', 'RU', 'Initiator', [84, 83, 67, 75, 80], ['sova', 'fade', 'gekko', 'skye']),
      p('fnc-valyn', 'valyn', 'Jacob Batio', 'US', 'Controller', [81, 86, 94, 88, 91], ['omen', 'astra', 'brimstone', 'clove'], { reading: 93, calling: 94 }),
      p('fnc-minny', 'Minny', 'Patrik Husek', 'CZ', 'Sentinel', [86, 84, 79, 71, 69], ['cypher', 'killjoy', 'vyse', 'viper']),
      p('fnc-marteen', 'marteen', 'Martin Patek', 'CZ', 'Flex', [82, 85, 96, 87, 94], ['yoru', 'jett', 'raze', 'neon']),
    ],
  },
  {
    id: 'th',
    name: 'Team Heretics',
    shortName: 'TH',
    region: 'EMEA',
    group: 'Omega',
    primaryColor: '#F43F5E',
    secondaryColor: '#F8FAFC',
    budget: 840000,
    isPartner: true,
    transferNotes: 'Boo与Wo0t离队，hiro/chloric加盟、Jamelinho213补位（新援未官宣）',
    attackRating: 92,
    defenseRating: 88,
    mapMastery: { abyss: 92, bind: 90, corrode: 89, haven: 68, lotus: 95, summit: 85, sunset: 94, ascent: 84 },
    roster: [
      p('th-riens', 'RieNs', 'Enes Ecirli', 'TR', 'Initiator', [94, 95, 89, 89, 93], ['sova', 'fade', 'gekko', 'skye']),
      p('th-benjyfishy', 'benjyfishy', 'Benjy David Fish', 'GB', 'Sentinel', [83, 80, 88, 75, 74], ['cypher', 'killjoy', 'vyse', 'viper']),
      p('th-hiro', 'hiro', 'Emirhan Kat', 'NL', 'Sentinel', [90, 79, 87, 85, 79], ['cypher', 'killjoy', 'vyse', 'viper']),
      p('th-chloric', 'chloric', 'Caide Heaton', 'US', 'Controller', [91, 89, 75, 79, 84], ['omen', 'astra', 'viper', 'clove'], { reading: 85, calling: 84 }),
      p('th-jamelinho213', 'Jamelinho213', 'Ryad Bentot', 'FR', 'Duelist', [85, 76, 78, 70, 76], ['neon', 'raze', 'jett', 'yoru']),
    ],
  },
  {
    id: 'vit',
    name: 'Team Vitality',
    shortName: 'VIT',
    region: 'EMEA',
    group: 'Alpha',
    primaryColor: '#FACC15',
    secondaryColor: '#18181B',
    budget: 830000,
    isPartner: true,
    transferNotes: '签下jawgemo顶替Derke，冠军赛亚军班底',
    attackRating: 91,
    defenseRating: 89,
    mapMastery: { abyss: 90, bind: 69, corrode: 88, haven: 90, lotus: 89, summit: 84, sunset: 91, ascent: 91 },
    roster: [
      p('vit-jawgemo', 'jawgemo', 'Alexander Mor', 'US', 'Duelist', [79, 81, 87, 88, 94], ['raze', 'jett', 'yoru', 'neon']),
      p('vit-sayonara', 'Sayonara', 'Cristian Ghilascu', 'MD', 'Sentinel', [94, 93, 90, 78, 86], ['cypher', 'killjoy', 'vyse', 'viper']),
      p('vit-chronicle', 'Chronicle', 'Timofey Khromov', 'RU', 'Flex', [92, 89, 77, 78, 86], ['viper', 'breach', 'kayo', 'fade']),
      p('vit-jamppi', 'Jamppi', 'Elias Olkkonen', 'FI', 'Initiator', [76, 79, 85, 85, 90], ['sova', 'fade', 'breach', 'skye'], { reading: 85, calling: 84 }),
      p('vit-profek', 'PROFEK', 'Dawid Swiec', 'PL', 'Controller', [85, 82, 85, 80, 90], ['omen', 'astra', 'brimstone', 'clove']),
    ],
  },
  {
    id: 'tl',
    name: 'Team Liquid',
    shortName: 'TL',
    region: 'EMEA',
    group: 'Omega',
    primaryColor: '#38BDF8',
    secondaryColor: '#0C2340',
    budget: 740000,
    isPartner: true,
    transferNotes: 'purp0/MiniBoo离队，GSR上调+Kachoww加盟（报道阵容，未官宣）',
    attackRating: 84,
    defenseRating: 89,
    mapMastery: { abyss: 82, bind: 90, corrode: 91, haven: 66, lotus: 80, summit: 89, sunset: 84, ascent: 88 },
    roster: [
      p('tl-nats', 'nAts', 'Ayaz Akhmetshin', 'RU', 'Sentinel', [92, 92, 73, 89, 94], ['cypher', 'viper', 'vyse', 'killjoy'], { reading: 91, calling: 90 }),
      p('tl-kamo', 'kamo', 'Kamil Frackowiak', 'PL', 'Duelist', [74, 71, 88, 76, 97], ['jett', 'raze', 'neon', 'yoru']),
      p('tl-wayne', 'wayne', 'Wayne Chang', 'SG', 'Controller', [92, 88, 91, 92, 80], ['omen', 'astra', 'brimstone', 'clove']),
      p('tl-gsr', 'GSR', 'Ognjen Bondzic', 'RS', 'Initiator', [94, 89, 92, 82, 74], ['sova', 'fade', 'gekko', 'skye']),
      p('tl-kachoww', 'Kachoww', 'Samet Arici', 'TR', 'Flex', [83, 76, 78, 72, 77], ['jett', 'raze', 'neon', 'iso']),
    ],
  },
  {
    id: 'fut',
    name: 'FUT Esports',
    shortName: 'FUT',
    region: 'EMEA',
    group: 'Alpha',
    primaryColor: '#EF4444',
    secondaryColor: '#111827',
    budget: 710000,
    isPartner: true,
    transferNotes: 'aspas跨赛区加盟，Wo0t与Fire Flux双人组入队，仅yetujey留队',
    attackRating: 89,
    defenseRating: 83,
    mapMastery: { abyss: 89, bind: 67, corrode: 81, haven: 88, lotus: 91, summit: 75, sunset: 90, ascent: 79 },
    roster: [
      p('fut-aspas', 'aspas', 'Erick Santos', 'BR', 'Duelist', [96, 97, 79, 77, 86], ['jett', 'raze', 'neon', 'iso']),
      p('fut-wo0t', 'Wo0t', 'Mert Alkan', 'TR', 'Flex', [77, 87, 94, 95, 86], ['iso', 'kayo', 'breach', 'raze', 'jett']),
      p('fut-yetujey', 'yetujey', 'Eray Budak', 'TR', 'Sentinel', [88, 82, 81, 79, 92], ['cypher', 'killjoy', 'vyse', 'viper']),
      p('fut-batujnax', 'batujnax', 'Mehmet Batu Ozaslan', 'TR', 'Initiator', [71, 68, 65, 69, 65], ['sova', 'fade', 'kayo', 'gekko'], { reading: 80, calling: 79 }),
      p('fut-hezacoil', 'hezacoil', 'Berkay Dogar', 'TR', 'Controller', [84, 80, 82, 84, 81], ['astra', 'omen', 'viper', 'brimstone']),
    ],
  },
  {
    id: 'kc',
    name: 'Karmine Corp',
    shortName: 'KC',
    region: 'EMEA',
    group: 'Alpha',
    primaryColor: '#3B82F6',
    secondaryColor: '#09090B',
    budget: 670000,
    isPartner: true,
    transferNotes: 'Stage 2冠军五人组全员续约，零变动迎战2027',
    attackRating: 86,
    defenseRating: 85,
    mapMastery: { abyss: 84, bind: 66, corrode: 89, haven: 88, lotus: 89, summit: 91, sunset: 77, ascent: 80 },
    roster: [
      p('kc-suygetsu', 'SUYGETSU', 'Dmitry Ilyushin', 'RU', 'Sentinel', [84, 84, 76, 76, 83], ['cypher', 'viper', 'killjoy', 'vyse']),
      p('kc-avez', 'avez', 'Hazem Khaled', 'EG', 'Initiator', [93, 82, 96, 72, 91], ['sova', 'fade', 'gekko', 'skye']),
      p('kc-n4rrate', 'N4RRATE', 'Marshall Massey', 'US', 'Initiator', [96, 95, 95, 92, 82], ['fade', 'sova', 'gekko', 'breach']),
      p('kc-dos9', 'dos9', 'Dastan Zhumagali', 'KZ', 'Controller', [88, 91, 96, 95, 96], ['omen', 'astra', 'brimstone', 'clove'], { reading: 83, calling: 84 }),
      p('kc-lewn', 'LewN', 'Burak Alkan', 'TR', 'Duelist', [77, 69, 82, 71, 87], ['neon', 'jett', 'yoru', 'raze']),
    ],
  },
  {
    id: 'bbl',
    name: 'BBL Esports',
    shortName: 'BBL',
    region: 'EMEA',
    group: 'Omega',
    primaryColor: '#D97706',
    secondaryColor: '#0A0A0A',
    budget: 610000,
    isPartner: true,
    transferNotes: '土耳其新血五人组官宣留任',
    attackRating: 82,
    defenseRating: 81,
    mapMastery: { abyss: 88, bind: 78, corrode: 79, haven: 82, lotus: 65, summit: 74, sunset: 82, ascent: 88 },
    roster: [
      p('bbl-lar0k', 'Lar0k', 'Yusuf Kaan Kanber', 'TR', 'Initiator', [92, 89, 91, 89, 83], ['sova', 'fade', 'breach', 'skye']),
      p('bbl-rose', 'Rose', 'Eren Erzan', 'TR', 'Flex', [78, 84, 82, 85, 83], ['kayo', 'gekko', 'viper', 'breach'], { reading: 79, calling: 78 }),
      p('bbl-comeback', 'ComeBack', 'Berkcan Senturk', 'TR', 'Duelist', [79, 71, 75, 72, 73], ['jett', 'raze', 'neon', 'iso']),
      p('bbl-loita', 'Loita', 'Utku Kart', 'TR', 'Controller', [86, 85, 91, 94, 82], ['omen', 'astra', 'brimstone', 'clove']),
      p('bbl-oroni', 'oroni', 'Omer Acar', 'TR', 'Sentinel', [75, 80, 68, 70, 82], ['cypher', 'killjoy', 'vyse', 'chamber']),
    ],
  },
  {
    id: 'm8',
    name: 'Gentle Mates',
    shortName: 'M8',
    region: 'EMEA',
    group: 'Omega',
    primaryColor: '#A855F7',
    secondaryColor: '#F43F5E',
    budget: 760000,
    isPartner: true,
    transferNotes: '豪签Boaster+Alfajer，接替KOI的合作席位',
    attackRating: 87,
    defenseRating: 89,
    mapMastery: { abyss: 86, bind: 89, corrode: 91, haven: 68, lotus: 86, summit: 93, sunset: 84, ascent: 84 },
    roster: [
      p('m8-alfajer', 'Alfajer', 'Emir Ali Beder', 'TR', 'Sentinel', [96, 92, 72, 72, 90], ['killjoy', 'cypher', 'iso', 'vyse']),
      p('m8-ruxic', 'Ruxic', 'Ugur Guney', 'TR', 'Flex', [97, 96, 71, 82, 75], ['kayo', 'breach', 'omen', 'iso']),
      p('m8-kozzy', 'kozzy', 'Denis Aionitoaei', 'RO', 'Initiator', [81, 84, 82, 85, 83], ['sova', 'fade', 'breach', 'gekko']),
      p('m8-magnum', 'MAGNUM', 'Martin Penkov', 'CZ', 'Duelist', [73, 78, 91, 93, 86], ['jett', 'raze', 'neon', 'yoru']),
      p('m8-boaster', 'Boaster', 'Jake Howlett', 'GB', 'Controller', [66, 68, 91, 83, 91], ['astra', 'omen', 'brimstone', 'clove'], { reading: 95, calling: 96 }),
    ],
  },
  {
    id: 'bar',
    name: 'Barça eSports',
    shortName: 'BAR',
    region: 'EMEA',
    group: 'Omega',
    primaryColor: '#A50044',
    secondaryColor: '#004D98',
    budget: 480000,
    transferNotes: '资格赛欧洲一号种子，巴萨电竞首进一级联赛',
    attackRating: 80,
    defenseRating: 79,
    mapMastery: { abyss: 80, bind: 82, corrode: 78, haven: 88, lotus: 81, summit: 69, sunset: 83, ascent: 79 },
    roster: [
      p('bar-fit1nho', 'Fit1nho', 'Adolfo Gallego', 'ES', 'Initiator', [74, 77, 72, 68, 82], ['sova', 'fade', 'breach', 'skye'], { reading: 84, calling: 83 }),
      p('bar-purp0', 'purp0', 'Semyon Borchev', 'RU', 'Flex', [68, 74, 66, 79, 86], ['jett', 'raze', 'yoru', 'neon']),
      p('bar-pa1ze', 'Pa1ze', 'Mohammad Khatib', 'DK', 'Duelist', [94, 90, 78, 80, 78], ['jett', 'raze', 'neon', 'iso']),
      p('bar-monsteerr', 'MONSTEERR', 'Ondrej Petru', 'CZ', 'Sentinel', [77, 81, 94, 90, 67], ['cypher', 'killjoy', 'vyse', 'chamber']),
      p('bar-proxh', 'Proxh', 'Yusuf Emre Tunc', 'DE', 'Controller', [66, 70, 74, 87, 87], ['omen', 'astra', 'viper', 'clove']),
    ],
  },
  {
    id: 'mdr',
    name: 'Mandatory',
    shortName: 'MDR',
    region: 'EMEA',
    group: 'Alpha',
    primaryColor: '#1D4ED8',
    secondaryColor: '#93C5FD',
    budget: 500000,
    transferNotes: '全T1老将阵容，资格赛决赛0-2逆转晋级',
    attackRating: 81,
    defenseRating: 80,
    mapMastery: { abyss: 79, bind: 84, corrode: 77, haven: 82, lotus: 88, summit: 69, sunset: 81, ascent: 80 },
    roster: [
      p('mdr-starxo', 'starxo', 'Patryk Kopczynski', 'PL', 'Initiator', [74, 73, 92, 90, 84], ['sova', 'fade', 'breach', 'gekko'], { reading: 87, calling: 86 }),
      p('mdr-miniboo', 'MiniBoo', 'Dominykas Lukasevicius', 'LT', 'Duelist', [77, 79, 89, 83, 71], ['neon', 'raze', 'jett', 'yoru']),
      p('mdr-kicks', 'Kicks', 'Kimmie Laasner', 'EE', 'Controller', [73, 79, 95, 92, 82], ['omen', 'astra', 'brimstone', 'clove']),
      p('mdr-runner', 'runneR', 'Emil Trajkovski', 'MK', 'Sentinel', [80, 75, 90, 74, 76], ['cypher', 'killjoy', 'vyse', 'chamber']),
      p('mdr-veqaj', 'Veqaj', 'Sylvain Pattyn', 'FR', 'Flex', [66, 75, 70, 93, 75], ['kayo', 'breach', 'viper', 'yoru']),
    ],
  },
  {
    id: 'gs',
    name: 'Galatasaray Esports',
    shortName: 'GS',
    region: 'EMEA',
    group: 'Alpha',
    primaryColor: '#A32638',
    secondaryColor: '#FCB514',
    budget: 450000,
    transferNotes: '土耳其资格赛3-0横扫Eternal Fire晋级',
    attackRating: 78,
    defenseRating: 76,
    mapMastery: { abyss: 76, bind: 88, corrode: 74, haven: 79, lotus: 77, summit: 69, sunset: 78, ascent: 75 },
    roster: [
      p('gs-zeask', 'Zeask', 'Muhammed Yusuf Sahin', 'TR', 'Duelist', [84, 76, 80, 70, 78], ['neon', 'jett', 'raze', 'yoru']),
      p('gs-nekky', 'nekky', 'Anil Dagdeviren', 'TR', 'Initiator', [77, 76, 92, 71, 79], ['fade', 'sova', 'gekko', 'breach'], { reading: 82, calling: 81 }),
      p('gs-padisah', 'Padisah', 'Onur Donmez', 'TR', 'Sentinel', [84, 78, 72, 78, 78], ['cypher', 'chamber', 'killjoy', 'vyse']),
      p('gs-werlass', 'WerlasS', 'Metin Unal', 'TR', 'Flex', [82, 76, 68, 67, 77], ['viper', 'kayo', 'sova', 'omen']),
      p('gs-slaughter', 'Slaughter', 'Irfancan Cakil', 'TR', 'Controller', [74, 84, 66, 92, 77], ['omen', 'brimstone', 'astra', 'clove']),
    ],
  },
  {
    id: 'mmm',
    name: 'Mix My Miks',
    shortName: 'MMM',
    region: 'EMEA',
    group: 'Omega',
    primaryColor: '#F97316',
    secondaryColor: '#111827',
    budget: 380000,
    transferNotes: 'MENA资格赛冠军，无俱乐部背景的黑马队伍',
    attackRating: 74,
    defenseRating: 73,
    mapMastery: { abyss: 70, bind: 74, corrode: 72, haven: 88, lotus: 73, summit: 66, sunset: 72, ascent: 69 },
    roster: [
      p('mmm-tr0ma', 'Tr0mA', 'Tr0mA', 'MA', 'Duelist', [82, 74, 78, 68, 76], ['jett', 'raze', 'neon', 'yoru']),
      p('mmm-ip0tt', 'ip0TT', 'Yigit Karadeniz', 'TR', 'Initiator', [82, 75, 79, 65, 77], ['sova', 'fade', 'breach', 'kayo'], { reading: 76, calling: 75 }),
      p('mmm-yuta', 'Yuta', 'Damien Perosa', 'FR', 'Flex', [84, 75, 94, 67, 75], ['kayo', 'breach', 'gekko', 'skye']),
      p('mmm-nyshaa', 'nysHAA', 'Erwann Gougam', 'FR', 'Controller', [70, 76, 71, 86, 74], ['omen', 'astra', 'viper', 'clove']),
      p('mmm-neptunee', 'Neptunee', 'Antonin Hicham', 'FR', 'Sentinel', [75, 74, 74, 76, 75], ['cypher', 'killjoy', 'vyse', 'chamber']),
    ],
  },
];

const starterSeeds = new Map(TEAM_SEEDS.flatMap(team => team.roster.map(seed => [seed.id, seed] as const)));

/** Upgrade the untouched official base of a classic save without replacing its roster. */
export function migrateClassicPlayerV23(player: Player): Player {
  if (player.id.startsWith('hist-')) return player;
  // Classic transfers keep the original stable ID after :p:, irrespective of display club.
  const seed = starterSeeds.get(player.id.split(':p:').at(-1)!);
  const row = seed && starterRatingV23(seed.id);
  if (!seed || !row || player.handle !== seed.handle || player.name !== seed.name || player.role !== seed.role ||
      (player.isIgl ?? !!seed.igl) !== !!seed.igl ||
      player.rating !== computeLegacyPlayerRating(seed) || RATING_DIMENSIONS.some(dim => player[dim] !== seed[dim])) return player;

  const legacy = makePlayer(player.teamId, seed, false);
  const current = makePlayer(player.teamId, seed);
  // Preserve manually set traits, custom prices, agents, contract team and identity.
  const inheritedTraits = !player.traits?.length ||
    (player.traits.length === legacy.traits.length && player.traits.every((trait, index) => trait === legacy.traits[index]));
  return {
    ...player, ...row.stats, rating: current.rating,
    traits: inheritedTraits ? current.traits : player.traits,
    marketValue: player.marketValue === undefined || player.marketValue === legacy.marketValue
      ? current.marketValue : player.marketValue,
  };
}

export const TEAMS_2026: Team[] = TEAM_SEEDS.map((seed) => completeMapProfile({
  id: seed.id,
  name: seed.name,
  shortName: seed.shortName,
  region: seed.region,
  group: seed.group,
  primaryColor: seed.primaryColor,
  secondaryColor: seed.secondaryColor,
  budget: seed.budget,
  isPartner: seed.isPartner,
  transferNotes: seed.transferNotes,
  attackRating: seed.attackRating,
  defenseRating: seed.defenseRating,
  mapMastery: { ...seed.mapMastery },
  roster: seed.roster.map((playerSeed) => makePlayer(seed.id, playerSeed)),
}));

export const TEAMS_BY_ID: Record<string, Team> = TEAMS_2026.reduce(
  (acc, team) => {
    acc[team.id] = team;
    return acc;
  },
  {} as Record<string, Team>,
);

export const PLAYERS_2026: Player[] = TEAMS_2026.flatMap((team) => team.roster);

const FREE_AGENT_SEEDS: PlayerSeed[] = [
  p('fa-vo0kashu', 'vo0kashu', 'Ilya Ushakov', 'RU', 'Sentinel', [89, 87, 89, 84, 88], ['cypher', 'vyse', 'killjoy', 'viper'], undefined, 210000),
  p('fa-yay', 'yay', 'Jaccob Whiteaker', 'US', 'Duelist', [91, 85, 87, 75, 88], ['chamber', 'jett', 'iso', 'viper'], undefined, 185000),
  p('fa-marved', 'Marved', 'Jimmy Nguyen', 'CA', 'Controller', [87, 90, 91, 90, 92], ['omen', 'astra', 'brimstone', 'clove'], undefined, 175000),
  p('fa-cned', 'cNed', 'Mehmet Yagiz Ipek', 'TR', 'Duelist', [91, 83, 85, 73, 86], ['jett', 'chamber', 'yoru', 'raze'], undefined, 160000),
];

export const FREE_AGENTS_2026: Player[] = FREE_AGENT_SEEDS.map((seed) =>
  makePlayer('free-agent', seed),
);

export function cloneTeamsMap(source: Team[] = TEAMS_2026): Record<string, Team> {
  const result: Record<string, Team> = {};
  for (const team of source) {
    result[team.id] = {
      ...team,
      mapMastery: { ...team.mapMastery },
      roster: team.roster.map((player) => ({
        ...player,
        agentPool: [...player.agentPool],
      })),
    };
  }
  return result;
}

export function getTeamAverageRating(team: Team): number {
  if (team.roster.length === 0) return 0;
  const sum = team.roster.reduce((acc, player) => acc + player.rating, 0);
  return Math.round((sum / team.roster.length) * 10) / 10;
}

export function getTeamAverageMapMastery(team: Team): number {
  const values = ACTIVE_MAP_IDS.map((id: ActiveMapId) => team.mapMastery[id]).filter(
    (v): v is number => typeof v === 'number',
  );
  if (values.length === 0) return 0;
  const sum = values.reduce((acc, v) => acc + v, 0);
  return Math.round((sum / values.length) * 10) / 10;
}

export function getMapMasteryTier(mastery: number): 'STRONG' | 'WEAK' | 'NEUTRAL' {
  if (mastery >= 86) return 'STRONG';
  if (mastery <= 72) return 'WEAK';
  return 'NEUTRAL';
}
