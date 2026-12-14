/* Run after npm run build -- --base=./. Fresh Playwright context, no production origin or count POST. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

const dist = path.resolve('dist');
const out = path.resolve(process.env.V22_SHOTS || 'v22-shots');
const base = 'https://v22-stats.test/';
const scriptUrl = 'https://events.vercount.one/js', countUrl = 'https://events.vercount.one/api/v2/log';
const mime = { '.html': 'text/html', '.css': 'text/css', '.js': 'application/javascript', '.woff2': 'font/woff2',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json', '.mp3': 'audio/mpeg' };
const pinned = fs.readFileSync(process.env.VERCOUNT_FIXTURE);
assert.equal(crypto.createHash('sha256').update(pinned).digest('hex'), 'a343c83a9ed61ecafc4daf8b99b350a47eeaf02597c3f9d367ef229371b7c5ee');
fs.mkdirSync(out, { recursive: true });

(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.EDGE_BIN,
    headless: true,
    args: ['--disable-background-networking', '--disable-gpu', '--disable-extensions', '--disable-sync', '--disable-component-update'],
  });
  const context = await browser.newContext({ viewport: { width: 1460, height: 1020 },
    reducedMotion: 'reduce', serviceWorkers: 'block', locale: 'zh-CN' });
  const page = await context.newPage();
  page.setDefaultTimeout(12_000);
  const errors = [], stray = [], count = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', e => { if (e.type() === 'error') errors.push(e.text()); });
  await context.route('**/*', async route => {
    const url = new URL(route.request().url());
    const method = route.request().method();
    if (url.href === scriptUrl && method === 'GET') return route.fulfill({ body: pinned, contentType: mime['.js'] });
    if (url.href === countUrl) {
      const headers = { 'Access-Control-Allow-Origin': new URL(base).origin, 'Access-Control-Allow-Headers': 'Content-Type',
        'Access-Control-Allow-Methods': 'OPTIONS, POST' };
      if (method === 'OPTIONS') return route.fulfill({ status: 204, headers });
      assert.equal(method, 'POST');
      count.push(route.request().postDataJSON());
      // Satisfy the loader without incrementing anything or showing a made-up visit count.
      return route.fulfill({ status: 200, headers, json: { status: 'intercepted-for-local-qa' } });
    }
    if (url.origin !== new URL(base).origin || method !== 'GET') {
      stray.push(method + ' ' + url.origin); return route.abort();
    }
    const filename = path.resolve(dist, '.' + (url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname)));
    if (!filename.startsWith(dist + path.sep) || !fs.existsSync(filename)) return route.fulfill({ status: 404 });
    return route.fulfill({ body: fs.readFileSync(filename), contentType: mime[path.extname(filename)] ?? 'application/octet-stream' });
  });
  const button = name => page.getByRole('button', { name, exact: true });
  const dialog = page.getByRole('dialog', { name: '完赛战报' });
  const ranking = page.locator('.stats-table');
  const rows = () => ranking.locator('tbody tr').allTextContents();
  const sections = label => page.getByRole('region', { name: label, exact: true });
  const save = () => page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const req = indexedDB.open('vct_esports_manager_db', 1);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const records = await new Promise((resolve, reject) => {
      const req = db.transaction('career_saves').objectStore('career_saves').getAll();
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return records;
  });

  try {
    await page.goto(base);
    assert.equal(await page.title(), '电竞经理');
    await button('我知道了').click();
    await page.getByRole('textbox', { name: '搜索战队或选手' }).fill('XLG');
    await page.locator('[data-team-id="xlg"]').getByRole('button', { name: '选队开档' }).click();
    const mine = button('模拟我队下场');
    for (let i = 0; i < 3 && !(await mine.count()); i++) await button('推进当前轮次').first().click();
    await mine.click();
    await button('保存存档').click();
    await page.getByText('已保存存档', { exact: true }).waitFor();
    const [slot] = await save();
    assert.equal(slot.userTeamId, 'xlg');
    assert.equal(slot.classicRatingsVersion, 'v2.3');
    const own = Object.values(slot.matchReports).find(r => [r.teamA.id, r.teamB.id].includes('xlg'));
    assert.ok(own && own.players.length === 10 && own.maps.every(m => m[3] === 'quick'));
    const mirror = await page.evaluate(id => JSON.parse(localStorage.getItem('vct2026_save_' + id)), slot.slotId);
    assert.deepEqual(slot.matchReports, mirror.matchReports);

    await button('最近战报').click();
    await dialog.waitFor();
    assert.match(await dialog.innerText(), /快算估算/);
    assert.match(await dialog.innerText(), /最高 ACS/);
    assert.equal(await dialog.locator('tbody tr').count(), 10);
    const reported = await dialog.locator('tbody tr th').allTextContents();
    for (const p of own.players) assert.ok(reported.some(s => s.startsWith(p[1])));
    const work = await dialog.locator('ul.report-maps li strong').allTextContents();
    assert.deepEqual(work, own.maps.map(m => m[1] + ' : ' + m[2]));
    await page.screenshot({ path: path.join(out, 'match-report.png') });
    await button('关闭战报').click();
    const card = page.getByTestId('open-match-report-' + own.id);
    await card.click();
    await dialog.waitFor();
    assert.equal(await dialog.locator('tbody tr').count(), 10);
    await page.keyboard.press('Escape');

    await button('赛季数据').click();
    await page.getByRole('heading', { name: '赛季选手排行榜' }).waitFor();
    const defaultRows = await rows();
    assert.ok(defaultRows.length > 0);
    // Kickoff R1 advances all regions, not just the current team.
    assert.ok(Object.values(slot.matchReports).some(r => r.teamA.region === 'Pacific'));
    for (const field of ['ACS', 'K/D', 'ADR', 'FK', 'MVP']) {
      await button('按 ' + field + ' 排序').click();
      assert.match(await ranking.locator('th[aria-sort="descending"]').textContent(), new RegExp(field));
    }
    await button('Pacific').click();
    assert.ok((await ranking.locator('tbody tr td:nth-child(3)').allTextContents()).every(t => t === 'Pacific'));
    assert.ok(await ranking.locator('tbody tr').count() > 0);
    await button('CN').click();
    await page.getByRole('searchbox', { name: '搜索选手或战队' }).fill('XLG');
    assert.equal(await ranking.locator('tbody tr').count(), 5);
    assert.equal(await ranking.locator('tbody tr[data-home="true"]').count(), 5);
    await page.getByRole('searchbox', { name: '搜索选手或战队' }).fill('不匹配-000000');
    await page.getByText('没有匹配的选手', { exact: false }).waitFor();
    await page.getByRole('searchbox', { name: '搜索选手或战队' }).fill('');
    await button('全部赛区').click();
    await button('按 ACS 排序').click();
    assert.deepEqual(await rows(), defaultRows);
    assert.deepEqual((await save())[0].matchReports, slot.matchReports);
    await page.screenshot({ path: path.join(out, 'season-leaderboard.png') });
    await page.setViewportSize({ width: 390, height: 844 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await page.setViewportSize({ width: 1460, height: 1020 });
    assert.ok(await sections('战报档案').getByRole('button').count() > 0);

    await page.reload();
    await button('读取').click();
    await button('最近战报').click();
    assert.equal(await dialog.locator('tbody tr').count(), 10);
    await page.keyboard.press('Escape');

    // A separate generated legacy clone, never the user's save, keeps just the recorded scores.
    await page.evaluate(async original => {
      const old = { ...original, slotId: 'v22-legacy-copy', updatedAt: new Date(Date.now() + 60000).toISOString() };
      delete old.matchReports;
      const db = await new Promise((resolve, reject) => {
        const r = indexedDB.open('vct_esports_manager_db', 1);
        r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error);
      });
      await new Promise((resolve, reject) => {
        const tx = db.transaction('career_saves', 'readwrite');
        tx.objectStore('career_saves').put(old);
        tx.oncomplete = resolve; tx.onerror = () => reject(tx.error);
      });
      db.close();
    }, slot);
    await page.reload();
    await button('读取').first().click();
    await button('赛季数据').click();
    await page.getByText('已完赛场次均只有比分', { exact: false }).waitFor();
    await sections('战报档案').locator('.stats-archive-link').first().click();
    assert.match(await dialog.innerText(), /旧存档未保留选手统计/);
    assert.equal(await dialog.locator('tbody tr').count(), 0);
    assert.ok(count.length > 0 && count.every(x => x.url === base));
    assert.deepEqual(stray, []);
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ browser: browser.version(), simulatedMatches: Object.keys(slot.matchReports).length,
      own: [own.teamA.shortName, own.teamB.shortName], score: own.score, namedPlayers: own.players.length,
      counterPostsIntercepted: count.length, externalCountSent: 0, saveReplay: true, legacyNoStats: true,
      pageErrors: errors.length, shots: out }));
  } finally {
    await context.close();
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
