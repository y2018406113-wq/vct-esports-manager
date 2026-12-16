import { afterEach, expect, it } from 'vitest';
import { domesticTestRoster } from './residency.fixture';
import { contractOf, dealTerms } from './transferEngine';
import { exportSaveJson, parseSaveTransfer } from './saveTransfer';
import { loadCareerSnapshot } from './storage';
import { useCareerStore } from './useCareerStore';

const get = useCareerStore.getState;
afterEach(() => get().resetStore());
const target = () => get().teams.prx!.roster.find(p => p.handle === 'Primmie')!;
function start(slot: string) {
  get().startNewCareer('xlg', slot);
  useCareerStore.setState({teams:{...get().teams,xlg:domesticTestRoster(get().teams.xlg!)}});
}

it('records a real manager negotiation refusal once and persists evidence in the same career only', async () => {
  const slot='league-news-rumor';
  start(slot);
  expect(get().leagueNews).toEqual([]);
  const player=target(), opening = get().clubFinance.balance;
  expect(get().negotiateTransfer({type:'start',kind:'cash',targetId:player.id,sellerId:player.teamId,seat:'bench'}).ok).toBe(true);
  const talk=get().transferMarket.talk!;
  const marketPrice=contractOf(get().transferMarket,player).value;
  const cmd={type:'club',id:talk.id,cash:marketPrice,bonus:0} as const;
  expect(get().negotiateTransfer(cmd).message).toContain('母队非卖品溢价');
  expect(get().leagueNews[0]).toMatchObject({kind:'transfer-rumor',category:'transfer',teamIds:expect.arrayContaining(['xlg','prx'])});
  expect(get().leagueNews[0]?.body).toContain('母队非卖品溢价');
  get().negotiateTransfer(cmd);
  expect(get().leagueNews.filter(n=>n.kind==='transfer-rumor')).toHaveLength(1);
  expect(get().clubFinance.balance).toBe(opening);
  const before=get().leagueNews;
  await get().saveCurrentCareer();
  const snapshot=(await loadCareerSnapshot(slot))!;
  expect((await parseSaveTransfer(await exportSaveJson(snapshot))).leagueNews).toEqual(before);
  get().returnToLobby();
  expect(get().leagueNews).toEqual([]);
  expect(await get().loadCareerFromSlot(slot)).toBe(true);
  expect(get().leagueNews).toEqual(before);
  start('league-news-new-slot');
  expect(get().leagueNews).toEqual([]);
});

it('publishes actual sponsor, signed transfer, score and academy promotion in reverse action order',()=>{
  start('league-news-events');
  expect(get().signSponsor('steady')).toBe(true);
  const player=target(), seat={starterId:get().teams.xlg!.roster[0]!.id};
  expect(get().negotiateTransfer({type:'start',kind:'clause',targetId:player.id,sellerId:player.teamId,seat}).ok).toBe(true);
  const t=get().transferMarket.talk!;
  const complete=get().negotiateTransfer({type:'personal',id:t.id,...dealTerms(get(),player),salary:80000,promise:'core'});
  expect(complete.ok,complete.message).toBe(true);
  expect(get().leagueNews[0]).toMatchObject({kind:'transfer-official',title:expect.stringContaining('Primmie')});
  for(let i=0;i<5&&!get().getNextUserMatch();i++)get().simulateCurrentRound(()=>.42);
  const fixture=get().getNextUserMatch()!;
  expect(fixture).not.toBeNull();
  expect(get().simulateNextUserMatch(()=>.42)?.status).toBe('COMPLETED');
  expect(get().leagueNews.some(n=>n.kind==='result'&&n.source.id===fixture.id)).toBe(true);
  expect(get().academyAction({kind:'scout',region:'CN'}).ok).toBe(true);
  const recruit=get().youthAcademy.players[0]!;
  const promote=get().academyAction({kind:'promote',id:recruit.id,outgoing:get().teams.xlg!.roster[1]!.id});
  expect(promote.ok,promote.message).toBe(true);
  expect(get().leagueNews[0]).toMatchObject({kind:'youth-promoted',title:expect.stringContaining(recruit.handle)});
  expect(get().leagueNews.at(-1)).toMatchObject({kind:'sponsor-signed',body:expect.stringContaining('26,000')});
});
