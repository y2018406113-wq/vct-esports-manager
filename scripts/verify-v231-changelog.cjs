/* Run after npm run build -- --base=./. This serves only the local dist,
 * in a fresh headless browser, at a synthetic subdirectory without analytics. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const output = path.resolve(process.env.V231_SHOTS || 'v231-shots');
const dist = path.resolve('dist');
const url = new URL('http://manager-changelog.test/verify/');
const mime = {'.html':'text/html','.js':'application/javascript','.css':'text/css',
  '.png':'image/png','.webp':'image/webp','.svg':'image/svg+xml','.woff2':'font/woff2'};
const key = 'lastSeenChangelogVersion';
const title = '《电竞经理》版本更新公告';
const viewport = {width:1480,height:940};
fs.mkdirSync(output,{recursive:true});

(async () => {
  const browser = await chromium.launch({executablePath:process.env.EDGE_BIN,headless:true,
    args:['--disable-background-networking','--disable-extensions','--disable-sync','--disable-gpu']});
  const errors = [], stray = [];
  async function fresh() {
    const context = await browser.newContext({viewport,locale:'zh-CN',reducedMotion:'reduce',serviceWorkers:'block'});
    await context.route('**/*', route => {
      const request = new URL(route.request().url());
      const allowed = request.origin === url.origin && request.pathname.startsWith(url.pathname)
        && route.request().method() === 'GET';
      const rel = allowed && decodeURIComponent(request.pathname.slice(url.pathname.length));
      const file = allowed && path.resolve(dist, rel || 'index.html');
      if (!file || !file.startsWith(dist+path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
        stray.push(route.request().url()); return route.abort();
      }
      return route.fulfill({body:fs.readFileSync(file),contentType:mime[path.extname(file)] || 'application/octet-stream'});
    });
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', e => { if (e.type() === 'error') errors.push(e.text()); });
    return {page, context};
  }
  const button = (scope,name) => scope.getByRole('button',{name,exact:true});
  const notice = page => page.getByRole('dialog',{name:'电竞经理 · 玩家自制作品',exact:true});
  const dialog = page => page.getByRole('dialog',{name:title,exact:true});
  const entry = page => page.getByRole('button',{name:/^v\d+\.\d+(\.\d+)? 更新日志$/});
  const storage = page => page.evaluate(() => Object.fromEntries(Object.entries(localStorage)));
  async function fit(page, width, height=844) {
    await page.setViewportSize({width,height});
    const dims = await page.evaluate(() => ({
      page:document.documentElement.scrollWidth,
      nav:document.querySelector('.circuit-links').scrollWidth,
      navBox:document.querySelector('.circuit-links').clientWidth,
      modal:document.querySelector('.update-dialog[open]')?.getBoundingClientRect().toJSON(),
    }));
    assert(dims.page <= width+1, JSON.stringify(dims));
    assert(dims.nav <= dims.navBox+1, JSON.stringify(dims));
    if (dims.modal) assert(dims.modal.left >= 0 && dims.modal.right <= width
      && dims.modal.top >= 0 && dims.modal.bottom <= height, JSON.stringify(dims));
  }
  try {
    const {page, context} = await fresh();
    await page.goto(url.href);
    const disclaimer = notice(page), announcement = dialog(page);
    await disclaimer.waitFor();
    assert.equal(await page.title(),'电竞经理');
    assert.equal(await announcement.count(),0,'first-visit disclaimer must not stack with the release modal');
    await button(disclaimer,'我知道了').click();
    await announcement.waitFor();
    assert.equal(await page.locator('dialog[open]').count(),1);
    const version = await announcement.locator('.update-heading strong').innerText();
    const details = announcement.locator('details');
    const summary = details.locator('summary');
    assert.equal(await details.getAttribute('open'),null);
    const enter = button(announcement,'进入游戏');
    await page.evaluate(() => document.fonts.ready);
    await page.mouse.move(1,1);
    await page.screenshot({path:path.join(output,'update-changelog-modal.png'),animations:'disabled'});
    await enter.focus(); await page.keyboard.press('Tab');
    assert.equal(await summary.evaluate(el => el === document.activeElement),true);
    await page.keyboard.press('Shift+Tab');
    assert.equal(await enter.evaluate(el => el === document.activeElement),true);
    await summary.click(); assert.notEqual(await details.getAttribute('open'),null);
    const revisions = await details.locator('h3 strong').allTextContents();
    for (const historical of ['v2.3','v2.2','v2.1','v2.0']) assert(revisions.includes(historical));
    await page.evaluate(() => localStorage.setItem('qa-isolation-marker','untouched'));
    const before = await storage(page);
    assert.equal(before[key],undefined);
    await enter.click(); await announcement.waitFor({state:'hidden'});
    assert.deepEqual(await storage(page),{...before,[key]:version});
    await page.reload(); await entry(page).waitFor();
    assert.equal(await announcement.isVisible(),false,'already acknowledged version');
    await entry(page).click(); await announcement.waitFor();
    assert.notEqual(await details.getAttribute('open'),null,'history expanded on replay');
    await page.keyboard.press('Escape'); await announcement.waitFor({state:'hidden'});
    assert.equal(await entry(page).evaluate(el => el === document.activeElement),true,'focus returns to trigger');
    assert.deepEqual(await storage(page),{...before,[key]:version});
    await page.evaluate(k => localStorage.setItem(k,'v1.0'),key);
    await page.reload(); await announcement.waitFor();
    await fit(page,390); await fit(page,320,568); await fit(page,768);
    await button(announcement,'进入游戏').click();
    await page.setViewportSize(viewport);
    await page.getByRole('textbox',{name:'搜索战队或选手',exact:true}).fill('XLG');
    await page.locator('[data-team-id="xlg"]').getByRole('button',{name:'选队开档'}).click();
    await page.getByRole('button',{name:'赛季数据',exact:true}).waitFor();
    await fit(page,320,568); await fit(page,390); await fit(page,768);
    await entry(page).click(); await announcement.waitFor();
    await fit(page,320,568); await fit(page,390);
    await button(announcement,'关闭').click();
    await context.close();

    const blocked = await fresh();
    await blocked.context.addInitScript(k => {
      const set = Storage.prototype.setItem;
      Storage.prototype.setItem = function(name,value) {
        if (name === k) throw new DOMException('Blocked QA preference', 'QuotaExceededError');
        return set.call(this,name,value);
      };
    },key);
    await blocked.page.goto(url.href);
    await button(notice(blocked.page),'我知道了').click();
    const fallback = dialog(blocked.page);
    await button(fallback,'进入游戏').click(); await fallback.waitFor({state:'hidden'});
    await entry(blocked.page).click(); await fallback.waitFor();
    await button(fallback,'关闭').click(); await fallback.waitFor({state:'hidden'});
    assert.equal((await storage(blocked.page))[key],undefined);
    await blocked.context.close();
    assert.deepEqual(errors,[]);
    assert.deepEqual(stray,[]);
    console.log(JSON.stringify({version,checked:['first-visit order','first view','same version quiet',
      'manual history','focus cycle & restore','version change','320/390/768/1480','blocked writes'],errors,stray}));
  } catch(error) {
    console.error({errors,stray});
    for (const [i,context] of browser.contexts().entries()) {
      await context.pages()[0]?.screenshot({path:path.join(output,'qa-failure-'+i+'.png')}).catch(()=>{});
    }
    throw error;
  } finally { await browser.close(); }
})().catch(error => {console.error(error);process.exitCode=1;});
