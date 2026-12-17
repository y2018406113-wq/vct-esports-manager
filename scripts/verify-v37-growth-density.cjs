// npm run build -- --base=./ && node scripts/verify-v37-growth-density.cjs
// All inputs go through the UI. Isolated browser profiles, locally fulfilled build assets only.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const root = path.resolve(process.argv[2] || 'dist');
const origin = 'https://local-v37.invalid';

async function verify(browser, width) {
  const mobile = width === 390;
  const context = await browser.newContext({
    viewport: { width, height: mobile ? 844 : 940 }, isMobile: mobile, hasTouch: mobile,
    deviceScaleFactor: mobile ? 3 : 1, locale: 'zh-CN', reducedMotion: 'reduce', serviceWorkers: 'block',
  });
  try {
    await context.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.href === 'https://events.vercount.one/js')
        return route.fulfill({ contentType: 'application/javascript', body: '' });
      if (url.origin !== origin) return route.abort();
      const file = path.resolve(root, decodeURIComponent(url.pathname.slice(1)) || 'index.html');
      return file.startsWith(root + path.sep) && fs.existsSync(file) && fs.statSync(file).isFile()
        ? route.fulfill({ path: file }) : route.fulfill({ status: 404, body: '' });
    });
    const p = await context.newPage(), errors = [];
    p.setDefaultTimeout(12000);
    p.on('pageerror', e => errors.push(e.message));
    p.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
    const press = loc => mobile ? loc.tap() : loc.click();
    const button = name => p.getByRole('button', { name, exact: typeof name === 'string' });
    const market = p.getByTestId('nav-market').first();
    const lobby = p.locator('nav').getByRole('button', { name: '生涯大厅' });
    const review = p.getByRole('region', { name: '赛季成长与衰退战报', exact: true });
    const density = p.locator('.density-toggle');
    const fit = async selector => {
      const overflow = await p.locator('nav .circuit-link,' + selector).evaluateAll(nodes =>
        nodes.filter(n => n.offsetWidth && (n.scrollWidth > n.clientWidth + 2 ||
          n.getBoundingClientRect().left < -1 || n.getBoundingClientRect().right > innerWidth + 1))
          .map(n => n.textContent.slice(0, 24)));
      assert.deepEqual(overflow, []);
      assert.equal(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
      assert.deepEqual(errors, []);
    };
    const cycle = async selector => {
      const sizes = [];
      const target = p.locator(selector).first();
      await target.waitFor();
      for (const value of ['standard','compact','minimal']) {
        if (value !== 'standard') await press(density);
        await p.locator('html[data-density="' + value + '"]').waitFor();
        await p.evaluate(() => document.fonts.ready);
        await fit(selector);
        sizes.push(Math.round((await target.boundingBox()).height));
      }
      assert(sizes[0] > sizes[2] && sizes[1] >= sizes[2], selector + ': ' + sizes);
      return sizes;
    };
    const expand = async () => {
      assert.equal(await review.count(), 1);
      await press(review.getByRole('button', { name: /查看六维变化/ }));
      await review.locator('dt').first().waitFor();
      assert.equal(await review.locator('article').count(), 5);
      assert.equal(await review.locator('dl dd').count(), 30);
      assert((await review.locator('dl dd').allTextContents()).every(text => /\d+ → \d+/.test(text)));
      await fit('section[aria-label="赛季成长与衰退战报"] article');
      await press(review.getByRole('button', { name: /收起/ }));
    };
    await p.goto(origin);
    await press(button('我知道了'));
    await press(button('进入游戏'));
    const teams = await cycle('.team-card');
    await press(density);
    await press(button('自建草根战队'));
    const form = p.getByRole('dialog', { name: '创建草根战队' });
    await form.getByLabel('队名', { exact: true }).fill('晨曦电竞');
    await form.getByLabel('战队简称').fill('QA');
    await form.getByLabel('加入赛区').selectOption('CN');
    await press(button('建队并进入次级联赛'));
    await form.waitFor({ state: 'hidden' });
    const fixtures = await cycle('.tier2-fixture');
    await press(density);
    const step = button(/快算赛区本轮/), next = button(/结算并开启次级新赛季|领取临时席位并进入 VCT/);
    let rounds = 0;
    while (rounds < 50) {
      await step.or(next).first().waitFor();
      if (await next.isVisible()) break;
      await press(step);
      rounds++;
    }
    await press(next);
    await review.waitFor();
    // The grassroots hub auto-saves on rollover. Do not synthesize a save.
    for (let i = 0; i < 4; i++) {
      await press(market);
      await p.locator('button.mx-row').first().waitFor();
      assert.equal(await review.count(), 0, 'Detached cards must not survive a workspace change');
      await press(lobby);
      await expand();
    }
    await press(market);
    const transfers = await cycle('button.mx-row');
    await p.reload();
    await p.locator('html[data-density="minimal"]').waitFor();
    await press(p.locator('.save-row').filter({ hasText: 'QA' }).getByRole('button', { name: '读取' }));
    await review.waitFor();
    await expand();
    console.log(JSON.stringify({ width, rounds, teams, fixtures, transfers, errors }));
  } finally { await context.close(); }
}

(async () => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.EDGE_BIN,
    args: ['--disable-background-networking', '--disable-gpu'] });
  try { for (const width of [1440,390]) await verify(browser, width); }
  finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
