/* Local, isolated Playwright smoke. Requires playwright + a Chromium installation. No existing browser profile. */
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
(async () => {
  const { createServer } = await import('vite');
  const vite = await createServer({ server: { host:'127.0.0.1', port:0 }, logLevel:'error' });
  await vite.listen();
  const local = 'http://127.0.0.1:' + vite.httpServer.address().port;
  let browser;
  try {
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium',headless:true,
    args:['--disable-dev-shm-usage', '--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'] });
    for (const width of [1440,390]) {
      const page = await browser.newPage({ viewport:{width,height:900} });
      const errors = [], external = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.route('**/*', async route => {
        const u = new URL(route.request().url());
        if ((u.protocol === 'http:' || u.protocol === 'https:') && u.origin !== local) {external.push(u.origin); return route.abort();}
        return route.continue();
      });
      await page.goto(local);
      await page.getByTestId('nav-live-match-tab').waitFor();
      const notice=page.getByRole('button',{name:'我知道了'});
      if(await notice.isVisible()) await notice.click();
      await page.evaluate(async () => {
        const {useCareerStore} = await import('/src/store/useCareerStore.ts');
        useCareerStore.getState().startNewCareer('hist-2025:fnc','hist-2025:temporary-browser-test');
      });
      await page.getByTestId('nav-live-match-tab').click();
      const bp = page.getByTestId('pre-match-bp-stage'), evidence = page.locator('details[aria-label="本场历史图池"]');
      await bp.waitFor(); await evidence.locator('summary').click();
      assert.match(await evidence.innerText(), /通用试玩图池/);
      assert.match(await evidence.innerText(), /引擎尚缺 Fracture、Icebox、Pearl、Split/);
      assert.equal(await evidence.getByRole('link',{name:'赛事方资料'}).count(),1);
      const overflow = await page.evaluate(() => ({page:document.documentElement.scrollWidth,viewport:window.innerWidth,
        card:document.querySelector('details[aria-label="本场历史图池"]').getBoundingClientRect().right}));
      assert.ok(overflow.page <= overflow.viewport && overflow.card <= overflow.viewport, JSON.stringify(overflow));
      await page.getByTestId('quick-auto-bp-btn').click();
      await page.locator('canvas').first().waitFor({timeout:20000});
      const slot = await page.evaluate(async () => {
        const {useCareerStore} = await import('/src/store/useCareerStore.ts');
        const state=useCareerStore.getState();
        if(!state.activeLiveMatch?.isCareerMatch) throw Error('no native career live checkpoint');
        await state.saveCurrentCareer();
        return state.activeSlotId;
      });
      await page.reload(); await page.getByTestId('nav-live-match-tab').waitFor();
      assert.equal(await page.evaluate(async slot => {
        const {useCareerStore} = await import('/src/store/useCareerStore.ts');
        return useCareerStore.getState().loadCareerFromSlot(slot);
      },slot),true);
      await page.getByTestId('nav-resume-watch-btn').click();
      await page.locator('canvas').first().waitFor({timeout:20000});
      assert.deepEqual(errors,[]); assert.ok(external.every(origin => origin === 'https://busuanzi.ibruce.info'), 'unexpected off-site request: '+external.join(','));
      // The original app loads an optional visit counter. It is blocked above, never contacted.
      console.log(width+'px: sourced EMEA seven-map evidence, explicit four missing, no horizontal scroll, native BP → live canvas → saved and restored live canvas.');
      await page.close();
    }
  } finally { await browser?.close(); await vite.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
