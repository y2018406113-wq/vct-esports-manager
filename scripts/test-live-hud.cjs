// Test compiled assets without a server or adding a test route to production.
// Run: PLAYWRIGHT_MODULE=<installed Playwright> V350_BUILD=<dist> node scripts/test-live-hud.cjs
// Optional EDGE_BIN=<browser> and V350_HUD_OUT=<screenshot/result directory>.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

const dist = path.resolve(process.env.V350_BUILD || 'dist');
const out = process.env.V350_HUD_OUT;
const origin = 'http://127.0.0.1:43557';
const edgeBin = path.join(process.env['ProgramFiles(x86)'] || '', 'Microsoft', 'Edge', 'Application', 'msedge.exe');
const bin = process.env.EDGE_BIN || (fs.existsSync(edgeBin) ? edgeBin : undefined);

async function inspect(browser, width) {
  const mobile = width === 390;
  const context = await browser.newContext({
    viewport: { width, height: mobile ? 844 : 980 }, deviceScaleFactor: mobile ? 3 : 1,
    hasTouch: mobile, isMobile: mobile, locale: 'zh-CN', reducedMotion: 'reduce', serviceWorkers: 'block',
  });
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.href === 'https://events.vercount.one/js') return route.fulfill({ contentType: 'application/javascript', body: '' });
    if (url.origin !== origin) return route.abort();
    const file = path.resolve(dist, decodeURIComponent(url.pathname.slice(1)) || 'index.html');
    return file.startsWith(dist + path.sep) && fs.existsSync(file) && fs.statSync(file).isFile()
      ? route.fulfill({ path: file }) : route.fulfill({ status: 404, body: 'Missing asset' });
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  page.on('dialog', dialog => dialog.accept()); // Temporary draft agents in this disposable exhibition.
  page.setDefaultTimeout(12000);
  const byId = id => page.getByTestId(id);
  const tap = element => mobile ? element.tap() : element.click();
  const rail = byId('live-killfeed-dock');
  const toggle = byId('live-killfeed-toggle');
  const round = byId('round-badge');
  const rows = rail.locator('[data-testid^="kill-feed-item-"]');
  const clutch = byId('live-clutch-status');

  const fit = async mode => {
    const result = await page.evaluate(() => {
      const get = id => document.querySelector('[data-testid="' + id + '"]');
      const box = id => get(id)?.getBoundingClientRect();
      const inside = (inner, outer) => inner.top >= outer.top - .5 && inner.bottom <= outer.bottom + .5 &&
        inner.left >= outer.left - .5 && inner.right <= outer.right + .5;
      const overlaps = (a, b) => Boolean(a && b && a.width && b.width &&
        a.top < b.bottom - .5 && a.bottom > b.top + .5 && a.left < b.right - .5 && a.right > b.left + .5);
      const feed = box('live-killfeed-dock');
      const status = box('live-clutch-status');
      const kills = [...get('live-killfeed-dock').querySelectorAll('[data-testid^="kill-feed-item-"]')];
      return {
        map: get('arena-holo-view').dataset.mapId, actualMode: get('arena-holo-view').dataset.mode,
        label: get('live-clutch-status').textContent.trim(),
        round: get('round-badge').textContent.trim(), rows: kills.length,
        overflowPx: document.documentElement.scrollWidth - innerWidth,
        feedMapOverlap: overlaps(feed, box('live-map-surface')),
        feedPingHudOverlap: overlaps(feed, box('ping-mode-hud-badge')),
        feedPingButtonOverlap: overlaps(feed, box('toggle-ping-mode-btn')),
        clutchMapRoundOverlap: overlaps(status, box('live-map-round')),
        clutchBeforeMapRound: status.top < box('live-map-round').bottom - .5,
        clippedRows: kills.filter(row => !inside(row.getBoundingClientRect(), feed)).length,
      };
    });
    assert.equal(result.rows, 3);
    assert.equal(result.actualMode, mode);
    assert.match(result.label, /CLUTCH 1V3/i);
    for (const [metric, value] of Object.entries(result)) {
      if (/Overlap|BeforeMapRound|clippedRows|overflowPx/.test(metric)) assert.ok(!value, `${metric}: ${value} (${width}px, ${mode})`);
    }
    if (out) {
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
      await page.screenshot({ path: path.join(out, `v350-hud-${width}-${mode}.png`), fullPage: true });
    }
    return result;
  };

  try {
    assert.equal((await page.goto(origin)).status(), 200);
    await tap(page.getByRole('button', { name: '我知道了', exact: true }));
    await tap(page.getByRole('button', { name: '进入游戏', exact: true }));
    await tap(byId('nav-live-match-tab'));
    await tap(byId('launch-live-match-btn')); // XLG vs EDG, seeded exhibition.
    await tap(byId('quick-auto-bp-btn'));
    await byId('tactical-map-canvas').locator('canvas').waitFor();
    assert.equal(await toggle.getAttribute('aria-pressed'), 'true');
    assert.equal(await toggle.getAttribute('aria-controls'), await rail.getAttribute('id'));
    await tap(byId('speed-btn-4'));
    await tap(byId('skip-buy-btn'));
    // Freeze on the engine's actual 1v3, not a fabricated React/DOM snapshot.
    await page.waitForFunction(() => {
      const status = document.querySelector('[data-testid="live-clutch-status"]');
      const pause = document.querySelector('[data-testid="pause-toggle-btn"]');
      if (!/CLUTCH 1V3/i.test(status?.textContent ?? '') ||
          document.querySelectorAll('[data-testid="live-killfeed-dock"] [data-testid^="kill-feed-item-"]').length !== 3) return false;
      if (pause.getAttribute('aria-pressed') !== 'true') pause.click();
      return pause.getAttribute('aria-pressed') === 'true';
    }, null, { timeout: 90000 });
    await clutch.waitFor();
    const label = await round.textContent();
    const initial = await fit('2d');

    // The actual coach control remains touch/click reachable with the feed populated.
    await tap(byId('jump-to-coach'));
    const ping = byId('toggle-ping-mode-btn');
    assert.equal(await ping.getAttribute('aria-pressed'), 'true');
    await tap(ping);
    assert.equal(await ping.getAttribute('aria-pressed'), 'false');
    await tap(ping);
    assert.equal(await ping.getAttribute('aria-pressed'), 'true');
    await tap(byId('back-to-arena'));

    await tap(toggle);
    assert.equal(await toggle.getAttribute('aria-pressed'), 'false');
    await rail.waitFor({ state: 'hidden' });
    assert.equal(await rows.count(), 0);
    await tap(byId('arena-mode-holo'));
    await byId('holo-stage').locator('canvas').waitFor();
    assert.equal(await toggle.getAttribute('aria-pressed'), 'false');
    await rail.waitFor({ state: 'hidden' });
    await tap(toggle);
    assert.equal(await toggle.getAttribute('aria-pressed'), 'true');
    const site = byId('holo-focus-A');
    await tap(site);
    assert.equal(await site.getAttribute('aria-pressed'), 'true');
    const holo = await fit('holo');
    await tap(byId('arena-mode-2d'));
    await rail.waitFor();
    assert.equal(await rows.count(), 3);
    assert.equal(await round.textContent(), label);
    assert.equal(await byId('pause-toggle-btn').getAttribute('aria-pressed'), 'true');
    assert.deepEqual(errors, []);
    return { width, initial, holo, coachPingClicks: 2, feedOffOn: true, siteZoom: true, errors };
  } finally {
    await context.close();
  }
}

(async () => {
  if (out) fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch({
    executablePath: bin, headless: true,
    args: ['--disable-background-networking', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'],
  });
  try {
    const rows = [];
    for (const width of [1440, 390]) {
      rows.push(await inspect(browser, width));
      console.log(JSON.stringify(rows.at(-1)));
    }
    if (out) fs.writeFileSync(path.join(out, 'live-hud-results.json'), JSON.stringify(rows, null, 2));
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
