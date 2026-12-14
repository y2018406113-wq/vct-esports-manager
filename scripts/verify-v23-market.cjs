/* Run after npm run build -- --base=./ in the independent UI branch.
 * This runs against a fresh, ephemeral context. It cannot reach the live site or a real save. */
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const out = path.resolve(process.env.V23_SHOTS || 'v23-shots');
const dist = path.resolve('dist');
const base = 'https://manager-ui.test/';
const mime = { '.js':'application/javascript', '.html':'text/html', '.css':'text/css',
  '.woff2':'font/woff2','.webp':'image/webp','.svg':'image/svg+xml','.png':'image/png','.json':'application/json' };
fs.mkdirSync(out,{recursive:true});

(async () => {
  const browser = await chromium.launch({
    executablePath:process.env.EDGE_BIN, headless:true, args:['--disable-background-networking','--disable-extensions','--disable-sync','--disable-gpu'],
  });
  const desktop = {width:1480,height:1000};
  const context = await browser.newContext({viewport:desktop, locale:'zh-CN', reducedMotion:'reduce', serviceWorkers:'block'});
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  const stray = [], errors = [];
  page.on('pageerror',e => errors.push(e.message));
  page.on('console',e => { if(e.type() === 'error') errors.push(e.text()); });
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.href === 'https://events.vercount.one/js') return route.fulfill({ contentType:mime['.js'], body:'/* No live traffic in QA */' });
    const filename = path.resolve(dist, '.' + (url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname)));
    if(url.origin !== new URL(base).origin || route.request().method() !== 'GET'
      || !filename.startsWith(dist+path.sep) || !fs.existsSync(filename)) {
      stray.push(url.pathname); return route.abort();
    }
    return route.fulfill({body:fs.readFileSync(filename),contentType:mime[path.extname(filename)] || 'application/octet-stream'});
  });
  const by = (role,name) => page.getByRole(role,{name,exact:true});
  const button = name => by('button',name);
  const tab = name => by('tab',name);
  const nav = page.getByTestId('nav-market');
  const quick = page.getByTestId('career-market');
  const room = by('dialog','转会谈判室');
  const go = button('进入谈判室');
  const search = by('searchbox','搜索选手或俱乐部');
  async function shot(name) {
    await page.evaluate(() => document.fonts.ready);
    await page.mouse.move(1,1);
    await page.screenshot({path:path.join(out,name+'.png'),animations:'disabled'});
  }
  async function fit(label) {
    const dims = await page.evaluate(() => ({
      width:innerWidth, real:document.documentElement.scrollWidth, over:[...document.querySelectorAll(
        '.mx-panel,.mx-room[open],.mx-tabs,.mx-filter,.mx-bio,.circuit-nav-inner,.mx-negotiation,.coach-actions,.mx-pills,.mx-row'
      )].filter(el => el.scrollWidth > el.clientWidth + 2).map(el => [el.className,el.scrollWidth,el.clientWidth])
    }));
    assert(dims.real <= dims.width+1 && !dims.over.length, label+': '+JSON.stringify(dims));
  }
  async function phone(label) {
    for (const width of [390,320,768]) {
      await page.setViewportSize({width,height:844});
      await fit(label);
    }
    await page.setViewportSize(desktop);
  }
  const snapshots = () => page.evaluate(async () => {
    const db = await new Promise((resolve,reject) => {
      const open = indexedDB.open('vct_esports_manager_db',1);
      open.onsuccess = () => resolve(open.result); open.onerror = () => reject(open.error);
    });
    const slots = await new Promise((resolve,reject) => {
      const read = db.transaction('career_saves').objectStore('career_saves').getAll();
      read.onsuccess = () => resolve(read.result); read.onerror = () => reject(read.error);
    });
    db.close(); return slots;
  });
  try {
    await page.goto(base);
    assert.equal(await page.title(),'电竞经理');
    await button('我知道了').click();
    await nav.click();
    await by('heading','转会中心').waitFor();
    assert(await go.isDisabled());
    await button('选队开档').click();
    await by('textbox','搜索战队或选手').fill('XLG');
    await page.locator('[data-team-id="xlg"]').getByRole('button',{name:'选队开档'}).click();
    await quick.waitFor();
    await phone('career');
    await button('保存存档').click();
    await page.getByText('已保存存档',{exact:true}).waitFor();
    const [before] = await snapshots();
    assert.equal(before.userTeamId,'xlg');
    await quick.click();
    await tab('转会市场').waitFor();
    assert.equal(await nav.getAttribute('aria-current'),'page');
    assert.equal(await page.getByRole('tab').count(),4);
    assert.equal(await page.locator('.market-count').count(),0);
    await fit('hub'); await shot('transfer-market-hub');
    await phone('market');
    await button('Pacific').click();
    for(const team of await page.locator('button.mx-row .mx-club').allTextContents()) assert.match(team,/Pacific/);
    await button('下一页').click(); await button('上一页').click();
    await button('全部').click();
    await search.fill('stew');
    await page.locator('button.mx-row').filter({hasText:'stew'}).click();
    await go.click(); await room.waitFor();
    const swap = by('combobox','交换选手');
    assert.equal(await swap.inputValue(),'xlg-zmjjkk');
    await swap.selectOption('xlg-wsleo');
    assert.match(await room.innerText(),/换后指挥 空缺/);
    await swap.selectOption('xlg-zmjjkk');
    assert.equal(await room.locator('.mx-patience i[data-on="true"]').count(),3);
    await fit('room'); await shot('transfer-negotiation-room');
    await phone('room');
    const slider = by('slider','现金报价');
    await slider.focus(); await slider.press('Home'); assert.equal(await slider.inputValue(),'0');
    for(const n of [2,1,0]) {
      await button('提交报价').click();
      assert.equal(await room.locator('.mx-patience i[data-on="true"]').count(),n);
    }
    await button('离开谈判室').click();
    await go.click(); await button('按要价').click();
    const fee = Number(await slider.inputValue());
    await button('提交报价').click(); await button('确认签约').waitFor();
    await page.keyboard.press('Escape');
    await room.waitFor({state:'hidden'});
    assert.deepEqual((await snapshots())[0].clubFinance,before.clubFinance);
    await go.click(); await button('按要价').click(); await button('提交报价').click(); await button('确认签约').click();
    await by('heading','HERE WE GO · 官宣加盟').waitFor();
    await button('返回转会市场').click();
    await page.getByRole('tab',{name:/收到报价/}).click();
    assert.match(await page.locator('#mgr-pane').innerText(),/stew/);
    await page.keyboard.press('ArrowRight');
    assert.equal(await tab('青训营').getAttribute('aria-selected'),'true');
    await tab('自创选手').click();
    await button('明星即战力').click();
    await by('textbox','选手 ID').fill('Orbit7');
    await by('slider','指挥').press('ArrowRight');
    await by('slider','枪法').press('ArrowRight');
    await button('大狙手').click();
    const draft = by('link','下载选手草案');
    const raw = await draft.getAttribute('href');
    const data = JSON.parse(decodeURIComponent(raw.slice(raw.indexOf(',')+1)));
    assert.deepEqual([data.handle,data.leadership,data.aim,data.traits.length],['Orbit7',88,96,2]);
    await fit('draft'); await shot('youth-and-custom-player');
    await phone('draft');
    await button('生涯大厅').click();
    await button('保存存档').click();
    await page.getByText('已保存存档',{exact:true}).waitFor();
    const [after] = await snapshots();
    assert.equal(after.clubFinance.balance,before.clubFinance.balance-fee);
    assert.equal(after.clubFinance.ledger.filter(x=>x.category==='TRANSFER').length,1);
    assert(after.teams.xlg.roster.some(p=>p.handle==='stew'));
    assert(after.teams.edg.roster.some(p=>p.handle==='ZmjjKK'));
    assert(!JSON.stringify(after).includes('Orbit7'));
    await button('选队大厅').click(); await button('读取').click();
    await quick.waitFor(); await nav.click();
    await search.fill('ZmjjKK');
    assert.match(await page.locator('button.mx-row').innerText(),/EDG/);
    assert.deepEqual(errors,[]); assert.deepEqual(stray,[]);
    console.log(JSON.stringify({ ok:true,entry:'014 swap',fee,after:after.clubFinance.balance,errors,stray,
      methods:['navigation','quota-aware roster','three rejections','cancel','sign','save and reload','draft','320/390/768/1480'] }));
  } catch (error) {
    console.error({errors,stray,location:page.url()});
    await shot('qa-failure'); throw error;
  } finally { await browser.close(); }
})().catch(e=>{ console.error(e); process.exitCode=1; });
