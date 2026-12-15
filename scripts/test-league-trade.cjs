// Run after npm run build -- --base=./. Isolated context, local dist only.
// PLAYWRIGHT_PATH/EDGE_BIN are optional if playwright + chromium are installed.
const {chromium} = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const origin='http://127.0.0.1:57192', dist=path.resolve('dist');
const evidence=process.env.TRADE_EVIDENCE;
const result={errors:[],trades:[]};
const key = p => p.id.split(':p:').at(-1);
function check(snapshot) {
  const teams=Object.values(snapshot.teams);
  assert.equal(snapshot.userTeamId,'xlg');
  for (const t of teams) {
    assert.equal(t.roster.length,5);
    assert(t.budget>=0);
    assert(t.roster.every(p=>p.teamId===t.id));
    assert(t.roster.filter(p=>p.originRegion && p.originRegion!==t.region).length<=2);
  }
  const ids=[...teams.flatMap(t=>[...t.roster,...t.reserves||[]]),...snapshot.freeAgents].map(key);
  assert.equal(new Set(ids).size,ids.length);
}
async function read(page, test) {
  const until = Date.now()+10000;
  while (Date.now()<until) {
    const state=await page.evaluate(async () => new Promise((resolve,reject)=>{
      const open=indexedDB.open('vct_esports_manager_db');
      open.onerror=()=>reject(open.error);
      open.onsuccess=()=>{
        const db=open.result;
        const request=db.transaction('career_saves').objectStore('career_saves').getAll();
        request.onsuccess=()=>{db.close();resolve(request.result[0]);};
        request.onerror=()=>reject(request.error);
      };
    }));
    if (state && test(state)) {check(state);return state;}
    await page.waitForTimeout(100);
  }
  throw new Error('Autosave did not persist expected roster: '+test);
}
(async () => {
  const browser=await chromium.launch({headless:true,executablePath:process.env.EDGE_BIN,
    args:['--disable-background-networking','--disable-extensions','--disable-sync','--disable-component-update']});
  const context=await browser.newContext({viewport:{width:1480,height:990},locale:'zh-CN',reducedMotion:'reduce',serviceWorkers:'block'});
  const page=await context.newPage();
  page.setDefaultTimeout(6500);
  page.on('pageerror',e=>result.errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error') result.errors.push(m.text());});
  await context.route('**/*',r=>{
    const u=new URL(r.request().url());
    if(u.origin!==origin || r.request().method()!=='GET') return r.fulfill({status:200,contentType:'application/javascript',body:''});
    const file=path.resolve(dist,'.'+(u.pathname==='/'?'/index.html':decodeURIComponent(u.pathname)));
    if (!file.startsWith(dist+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile()) return r.fulfill({status:404,body:''});
    return r.fulfill({path:file});
  });
  const shot=async name=>{if(evidence)await page.screenshot({path:path.join(evidence,'v27-'+name+'.png'),animations:'disabled'});};
  const btn=name=>page.getByRole('button',{name,exact:typeof name==='string'});
  const market=async()=>{await page.getByTestId('nav-market').first().click();await btn('全联盟名单').waitFor();};
  try {
    await page.goto(origin);
    await btn('我知道了').click();
    await btn('进入游戏').click();
    await page.getByRole('textbox',{name:'搜索战队或选手'}).fill('XLG');
    await page.locator('[data-team-id="xlg"],[data-team-id$=":xlg"]').getByRole('button',{name:'选队开档'}).click();
    await btn('保存存档').waitFor();
    const start=await read(page,s=>s.transferMarket.window===0);
    await btn('一键完成启点赛').first().click();
    const after=await read(page,s=>s.transferMarket.window===1);
    await market();
    await btn('转会动态').click();
    await page.locator('[data-deal=swap]').first().waitFor();
    await page.locator('[data-deal=free]').first().waitFor();
    result.news=after.transferMarket.news.map(n=>n.headline);
    assert.deepEqual(start.teams.xlg.roster,after.teams.xlg.roster);
    result.minimumBudget=Math.min(...Object.values(after.teams).map(t=>t.budget));
    await shot('wire');
    await btn('全联盟名单').click();
    const club=page.getByLabel('选择战队');
    result.clubs=await club.locator('option').count()-2;
    assert.equal(result.clubs,Object.keys(after.teams).length-1);
    for (const [region,id] of [['CN','edg'],['Pacific','prx'],['Americas','kru'],['EMEA','fnc']]) {
      await btn(region).click();await club.selectOption(id);
      assert.equal(await page.locator('button.mx-row').count(),5+(after.teams[id].reserves?.length||0));
    }
    let prior=after;
    for (const [region,sellerId,kind] of [['Pacific','prx','swap'],['CN','edg','cash']]) {
      await btn(region).click();await club.selectOption(sellerId);
      await page.locator('button.mx-row').last().click();
      await shot('market-'+sellerId);
      await btn('进入谈判室').click();
      await page.getByLabel('转会形式').selectOption(kind);
      await btn('开始谈判').click();
      await btn('按要价').click();await btn('提交报价').click();
      const {transferMarket:{talk}}=await read(page,s=>s.transferMarket.talk?.stage==='personal');
      assert.equal(talk.kind,kind); assert.equal(talk.sellerId,sellerId);
      const target=prior.teams[sellerId].roster.find(p=>p.id===talk.targetId);
      const away=prior.teams.xlg.roster.find(p=>p.id===talk.outgoingId);
      await page.getByLabel('定位承诺').selectOption('core');
      await page.getByLabel('年薪').fill('40000');
      if (kind==='cash') await page.locator('dialog input[type=checkbox]').check();
      await btn('确认签约').click();
      await btn('返回转会市场').click();
      const next=await read(page,s=>!s.transferMarket.talk && s.teams.xlg.roster.some(p=>key(p)===key(target)));
      assert((kind==='cash'? next.freeAgents:next.teams[sellerId].roster).some(p=>key(p)===key(away)));
      assert.equal(next.clubFinance.balance,prior.clubFinance.balance-talk.cash-80000);
      result.trades.push({sellerId,kind,signed:target.handle,outgoing:away.handle,fee:talk.cash});
      prior=next;
    }
    await btn('推销我队选手').click();
    await page.getByLabel('买方赛区').selectOption('EMEA');
    await page.getByLabel('目标战队').selectOption('fnc');
    const playerId=await page.getByLabel('推销选手').inputValue();
    const player=prior.teams.xlg.roster.find(p=>p.id===playerId);
    const cash=Number(await page.getByLabel('转会要价').inputValue());
    await btn('提交推销报价').click();await btn('确认转出').waitFor();
    await shot('offer');await btn('确认转出').click();
    const done=await read(page,s=>s.teams.fnc.roster.some(p=>key(p)===key(player)));
    assert.equal(done.transferMarket.news[0].kind,'sale');
    assert.equal(prior.teams.fnc.budget-done.teams.fnc.budget,cash+prior.transferMarket.contracts[key(player)].salary);
    result.trades.push({buyer:'fnc',player:player.handle,cash,net:done.clubFinance.balance-prior.clubFinance.balance});
    await page.reload();await btn('读取').first().click();await market();
    await btn('转会动态').click();await page.locator('[data-deal=sale]').waitFor();
    assert.equal(await page.locator('[data-deal=sign]').count(),2);
    await shot('reloaded');
    result.persisted=true;
    await page.setViewportSize({width:390,height:844});
    for (const [mode,name] of [['全联盟名单','browse'],['推销我队选手','offer'],['转会动态','news']]) {
      await btn(mode).click();
      await btn(mode).scrollIntoViewIfNeeded();
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=391), mode+' overflows at 390px');
      await shot('mobile-'+name);
    }
    result.mobile=true;
    assert.deepEqual(result.errors,[]);
    console.log(JSON.stringify(result));
    if(evidence)fs.writeFileSync(path.join(evidence,'trade-proof.json'),JSON.stringify(result,null,2));
  } catch(e) {
    console.error(e.message,result, (await page.locator('body').innerText()).slice(-1050));
    await shot('failure');throw e;
  } finally { await browser.close(); }
})().catch(()=>{process.exitCode=1;});
