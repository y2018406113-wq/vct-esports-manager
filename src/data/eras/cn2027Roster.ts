/**
 * Opening scenario supplied by the manager, 22 Dec 2026.
 * Numeric IDs are VLR profile identifiers, shared with the existing archives;
 * 2027 attributes must be preseason game projections, not claimed season stats.
 * This module belongs to the 2027-only lazy loader.
 */
type Slot = readonly [handle: string, vlrId: number | null, nationality?: string];
type Staff = readonly [handle: string, nationality?: string];
type Club = {
  id: string; shortName: string; name: string;
  qualification: 'partner' | 'temporary' | 'national';
  starters: readonly Slot[]; reserves?: readonly Slot[];
  coaches: readonly Staff[];
};

// PENDING_2027_HOTFIX — Replace these slots only after January lineup announcements.
// Temporary player IDs are deliberately not assigned a real person's VLR identity.
export const PENDING_2027_HOTFIX = {
  xlgFifth: ['XLG-待官宣', null, 'CN'] as Slot,
  tylooFifth: ['TYL-待官宣', null, 'CN'] as Slot,
  novaStarters: [['GuanG',41054],['Ezeir',46460],['Green',34181],['qiutiaN',43007],['cb',39697]] as const satisfies readonly Slot[],
  drgCoach: ['DRG-临时主教练', 'CN'] as Staff,
} as const;
// END PENDING_2027_HOTFIX

export const CN_2027_ROSTER: readonly Club[] = [
 {id:'edg',shortName:'EDG',name:'EDward Gaming',qualification:'partner',
  starters:[['Jieni7',51244],['stew',16924,'KR'],['Rossy',1129,'US'],['iamgrq',58959],['yosemite',6022]],coaches:[['autumn','KR']]},
 {id:'blg',shortName:'BLG',name:'Bilibili Gaming',qualification:'partner',
  starters:[['whzy',4885],['Knight',4774],['nephh',10698,'SG'],['Smoggy',4742],['alvinboy',17770,'CA']],coaches:[['itopata','BG']]},
 {id:'jdg',shortName:'JDG',name:'JD Gaming',qualification:'partner',
  starters:[['jkuro',3519,'中国香港'],['Yuicaw',11218,'中国台湾'],['zhe',49476],['BerLIN',7857,'中国台湾'],['glacier',49973,'中国台湾']],coaches:[['bail','KR'],['JeXeN']]},
 {id:'ag',shortName:'AG',name:'All Gamers',qualification:'partner',
  starters:[['K1ra',46748],['Shr1mp',25494],['f4ngeer',21216,'RU'],['Spring',14125,'中国台湾'],['Jinggg',7378,'SG']],coaches:[['Fayde','MY'],['Septem7'],['ANXiOS','RU']]},
 {id:'te',shortName:'TE',name:'Trace Esports',qualification:'partner',
  starters:[['Kai',37494],['deLb',10821,'ID'],['CHICHOO',15559],['nobody',3017],['Nicc',11524,'中国台湾']],coaches:[['AfteR','中国台湾'],['3water'],['Muggle']]},
 {id:'wbg',shortName:'WBG',name:'Weibo Gaming',qualification:'partner',
  starters:[['Satoshi',46532,'CN'],['Lysoar',37489],['Erv',55085],['Yoyo',11843,'中国台湾'],['babybay',2170,'US']],reserves:[['Razziss',22291,'RU']],coaches:[['Milan','NL']]},
 {id:'xlg',shortName:'XLG',name:'Xi Lai Gaming',qualification:'partner',
  starters:[['happywei',37927,'中国台湾'],['WsLeo',24308,'中国台湾'],['ZmjjKK',3520],['d4v41',9803,'MY'],PENDING_2027_HOTFIX.xlgFifth],coaches:[['steady','RU'],['Century']]},
 {id:'tyloo',shortName:'TYLOO',name:'TYLOO',qualification:'partner',
  starters:[['slowly',41739],['splash',36685,'ID'],['SiuFatBB',7849,'中国香港'],['Sharks',64849,'CN'],PENDING_2027_HOTFIX.tylooFifth],coaches:[['hypnotizing'],['Billyo']]},
 {id:'drg',shortName:'DRG',name:'Dragon Ranger Gaming',qualification:'temporary',
  starters:[['SpiritZ1',31753,'中国台湾'],['Flex1n',4705],['Life',3028],['lucas',19677],['AAAAY',19530]],coaches:[PENDING_2027_HOTFIX.drgCoach]},
 {id:'nova',shortName:'NOVA',name:'Nova Esports',qualification:'temporary',
  starters:PENDING_2027_HOTFIX.novaStarters,reserves:[['swagzor',45492,'RU'],['kodeth',39060,'CN']],coaches:[['24K']]},
 {id:'aq',shortName:'AQ',name:'Any Questions Gaming',qualification:'national',
  starters:[['5CM',47101,'CN'],['S1Mon',13768,'中国台湾'],['Scales',39485],['juicy',7426,'SG'],['koalanoob',3722,'CA']],reserves:[['Yanggg',58958,'CN']],coaches:[['Sunshine']]},
 {id:'at',shortName:'AT',name:'A Team',qualification:'national',
  starters:[['nizhaoTZH',4880],['Folykiki',56305,'CN'],['Monk',14431],['NeveR',7107,'RU'],['Layla',8240,'VN']],reserves:[['Chaos',14440,'中国香港'],['dingwei',42513,'中国台湾']],coaches:[['742']]},
];
