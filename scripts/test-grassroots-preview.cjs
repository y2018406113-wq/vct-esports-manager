const assert = require('node:assert/strict');
const { createServer } = require('vite');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

(async () => {
  const host = '127.0.0.1', port = 43844, origin = `http://${host}:${port}`;
  const server = await createServer({ server: { host, port, strictPort: true } });
  let browser;
  try {
    await server.listen();
    browser = await chromium.launch({ executablePath: process.env.BROWSER_EXECUTABLE || undefined, headless: true });
    for (const width of [1280, 390]) {
      const context = await browser.newContext({ viewport: { width, height: width === 390 ? 844 : 800 },
        isMobile: width === 390, hasTouch: width === 390, deviceScaleFactor: width === 390 ? 3 : 1 });
      await context.route('**/*', route => new URL(route.request().url()).origin === origin
        ? route.continue() : route.fulfill({status:200,contentType:'application/javascript',body:''}));
      const page = await context.newPage(), errors = [];
      page.on('pageerror', error => errors.push(error.message));
      page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
      const click = text => page.getByRole('button', { name:text, exact:true }).click();
      await page.goto(origin);
      await click('\u6211\u77e5\u9053\u4e86');
      await click('\u8fdb\u5165\u6e38\u620f');
      await click('\u81ea\u5efa\u8349\u6839\u6218\u961f');
      const form = page.locator('.tier2-create');
      await form.locator('input[type=text]').nth(0).fill(' Tide QA ');
      await form.locator('input[type=text]').nth(1).fill('TIDE');
      await form.locator('select').selectOption('Pacific');
      const preview = await form.locator('.tier2-launch-roster li').evaluateAll(rows => rows.map(row => {
        const [role, source] = row.querySelector('small').textContent.split(' \u00b7 ');
        return [row.querySelector('strong').textContent, role, Number(row.querySelector('b').textContent), source];
      }));
      assert.equal(preview.length,5);
      await click('\u5efa\u961f\u5e76\u8fdb\u5165\u6b21\u7ea7\u8054\u8d5b');
      await page.locator('.tier2-create').waitFor({ state:'detached' });
      const registered = await page.evaluate(async () => {
        const { useCareerStore } = await import('/src/store/useCareerStore.ts');
        const { TIER2_ROLES } = await import('/src/components/lobby/challengers/GrassrootsEntry.tsx');
        const s = useCareerStore.getState();
        return s.teams[s.userTeamId].roster.map(p => [p.handle, TIER2_ROLES[p.role], p.rating,
          p.youth ? '\u672c\u961f\u9752\u8bad' : '\u4f4e\u85aa\u81ea\u7531\u4eba']);
      });
      assert.deepEqual(registered,preview);
      assert.deepEqual(errors,[]);
      console.log(JSON.stringify({ width, registered, errors }));
      await context.close();
    }
  } finally {
    await browser?.close();
    await server.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });

