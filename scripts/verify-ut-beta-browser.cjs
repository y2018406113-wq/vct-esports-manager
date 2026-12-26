const assert = require('node:assert/strict')
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright')
const base = process.env.BETA_BASE_URL || 'http://127.0.0.1:4302/'

async function check(browser, width, format) {
  const mobile = width === 390
  const context = await browser.newContext({
    viewport: {width, height: mobile ? 844 : 900}, isMobile: mobile, hasTouch: mobile,
    serviceWorkers: 'block', reducedMotion: 'reduce'
  })
  const page = await context.newPage()
  const paths = [], sockets = [], errors = []
  const target = '/portraits/gacha/b/2023-tokyo-boaster.' + format
  let faults = 0
  page.on('pageerror', e => errors.push(e.message))
  page.on('websocket', ws => sockets.push(ws.url()))
  await context.route('**/*', route => {
    const url = route.request().url()
    if (!url.startsWith(base)) {
      errors.push('非回环请求 ' + new URL(url).origin)
      return route.abort()
    }
    const path = new URL(url).pathname
    paths.push(path)
    if (path !== target) return route.continue()
    faults++
    return route.fulfill(format === 'webp' ? {status: 404} :
      {status: 200, contentType: 'image/jpeg', body: 'invalid image'})
  })
  await page.addInitScript(jpeg => {
    localStorage.setItem('esports-manager:fan-notice-acknowledged', '1')
    window.wsAttempts = 0
    window.WebSocket = new Proxy(WebSocket, {construct() {
      window.wsAttempts++
      throw Error('禁止建立联机连接')
    }})
    if (jpeg) {
      // 模拟不支持 WebP 的浏览器，让 picture 自行选择 JPEG。
      const set = Element.prototype.setAttribute
      HTMLSourceElement.prototype.setAttribute = function(name, value) {
        return set.call(this, name, value === 'image/webp' ? 'image/x-unsupported' : value)
      }
    }
  }, format === 'jpg')

  await page.goto(base)
  const enter = page.getByRole('button', {name: '进入游戏', exact: true})
  const legends = page.locator('a[href="?legends"]')
  await enter.or(legends).first().waitFor()
  if (await enter.isVisible()) await enter.click()
  await legends.waitFor()
  await page.waitForLoadState('networkidle')
  const home = paths.slice()
  const ordinary = /^\/(?:compat-bootstrap-v440\.js|assets\/index-[\w-]+\.(?:css|js)|assets\/ui\/arena\.webp|fonts\/barlow-condensed-800\.woff2)?$/
  assert.deepEqual(home.filter(path => !ordinary.test(path)), [], '首页出现非生涯资源')
  assert.equal(await page.locator('.ut,.ut-card,.ut-photo').count(), 0)
  assert.equal(await page.evaluate(() => localStorage.getItem('vct_ut_beta_v1')), null)
  const wsAttempts = await page.evaluate(() => window.wsAttempts)
  assert.equal(wsAttempts, 0)
  assert.deepEqual(sockets, [])

  await legends.click()
  const toggle = page.locator('.ut-photo-toggle')
  const boaster = page.locator('.ut-library [data-card="23东京Boaster"]')
  const detail = page.locator('.ut-card-detail .ut-card')
  await toggle.waitFor()
  assert.equal(await page.locator('.ut header small').innerText(), '公测 · 2.5 RC')
  assert(!await page.locator('script[src*="vercount"]').count(), '离线预览不得加载外部统计')
  await page.getByRole('button',{name:'梦之队编队',exact:true}).click()
  await page.getByRole('button',{name:'一键最强编队'}).click()
  await page.getByText('请先收集 5 名不同选手').waitFor()
  await page.getByRole('button',{name:'卡包仓库',exact:true}).click()
  assert.equal(await page.locator('.ut-toast').count(),0)
  await toggle.click()
  await page.getByRole('button', {name: '俱乐部图鉴', exact: true}).click()
  await boaster.click()
  await detail.locator('[data-original-art] svg').waitFor()
  const geometry = await detail.screenshot()
  assert(!paths.some(path => path.includes('/portraits/')))
  await page.locator('.ut-x').click()
  await toggle.click()
  assert.equal(await toggle.getAttribute('aria-pressed'), 'true')
  await boaster.click()
  await page.waitForFunction(() => document.querySelector('.ut-card-detail img')?.complete)
  const image = await detail.locator('img').evaluate(img =>
    [new URL(img.currentSrc).pathname, img.naturalWidth, getComputedStyle(img.parentElement).opacity])
  assert.deepEqual(image, [target, 0, '0'])
  await detail.locator('[data-original-art] svg').waitFor()
  const geometryMatch = (await detail.screenshot()).equals(geometry)
  assert(geometryMatch, '断图卡面与纯几何卡面像素不一致')
  assert(faults > 0 && faults <= 2, '列表与详情各至多请求一次')
  assert.deepEqual(errors, [])
  console.log(JSON.stringify({width, home, wsAttempts, target, faults, geometryMatch}))
  await context.close()
}

;(async () => {
  const browser = await chromium.launch({executablePath: process.env.EDGE_EXE,
    // 软件绘制避免 GPU 渐变抖动，保留逐字节截图比较。
    args: ['--disable-gpu', '--no-proxy-server', '--disable-background-networking',
      '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']})
  try {
    await check(browser, 1440, 'webp')
    await check(browser, 390, 'jpg')
  } finally { await browser.close() }
})().catch(e => {console.error(e); process.exitCode = 1})
