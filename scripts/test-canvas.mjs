#!/usr/bin/env node
/**
 * Permanent headless-browser pixel regression guard for 2D tactical maps.
 *
 * Verifies all active and historical layouts in HD and blueprint modes,
 * plus a live match case in LiveMatchView.
 * Decodes real PNG pixels from both CDP Page.captureScreenshot (actual composited
 * viewport pixels) and canvas.toDataURL() and asserts RGB variance and non-background
 * pixel ratios strictly exceed thresholds so a black-screen regression fails immediately.
 */

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { inflateSync } from 'node:zlib';

const LAYOUTS = ['abyss', 'bind', 'corrode', 'haven', 'lotus', 'summit', 'sunset', 'ascent', 'fracture', 'pearl', 'split'];
const MODES = ['hd', 'blueprint'];
const EXPECTED_CASES = LAYOUTS.length * MODES.length + 1;

const VARIANCE_MIN = 80;
const NON_BG_RATIO_MIN = 0.06;

function findBrowserExecutable() {
  const envPath = process.env.BROWSER_PATH || process.env.EDGE_PATH || process.env.CHROME_PATH;
  const candidates = [
    envPath,
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/microsoft-edge',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean);

  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  throw new Error(
    `No Chromium/Edge binary found. Set BROWSER_PATH or install Microsoft Edge/Chrome. Checked: ${candidates.join(', ')}`,
  );
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      srv.close((err) => (err ? reject(err) : resolve(addr.port)));
    });
  });
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForHttpOk(url, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  let lastErr = null;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
      lastErr = new Error(`HTTP ${res.status}`);
    } catch (err) {
      lastErr = err;
    }
    await sleep(150);
  }
  throw new Error(`Timed out waiting for ${url}: ${lastErr?.message ?? 'unknown error'}`);
}

class CdpClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
    this.ready = new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true });
      this.ws.addEventListener('error', reject, { once: true });
    });
    this.ws.addEventListener('message', (event) => {
      const msg = JSON.parse(String(event.data));
      if (msg.id !== undefined) {
        const entry = this.pending.get(msg.id);
        if (entry) {
          this.pending.delete(msg.id);
          if (msg.error) entry.reject(new Error(`${msg.error.message} (${msg.error.code})`));
          else entry.resolve(msg.result);
        }
      } else if (msg.method) {
        const list = this.listeners.get(msg.method);
        if (list) {
          for (const fn of list) fn(msg.params);
        }
      }
    });
  }

  on(method, fn) {
    if (!this.listeners.has(method)) this.listeners.set(method, []);
    this.listeners.get(method).push(fn);
  }

  async send(method, params = {}) {
    await this.ready;
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async eval(expression) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.exceptionDetails) {
      const text =
        res.exceptionDetails.exception?.description ||
        res.exceptionDetails.text ||
        'Runtime.evaluate exception';
      throw new Error(text);
    }
    return res.result?.value;
  }

  close() {
    try {
      this.ws.close();
    } catch {
      // ignore close errors
    }
  }
}

function paethPredictor(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

/** Decode standard 8-bit RGB/RGBA PNG bytes into raw RGBA pixels. */
function decodePng(pngBuf) {
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  for (let i = 0; i < sig.length; i++) {
    if (pngBuf[i] !== sig[i]) throw new Error('Invalid PNG signature');
  }

  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  const idatChunks = [];

  while (offset + 8 <= pngBuf.length) {
    const len = pngBuf.readUInt32BE(offset);
    const type = pngBuf.toString('ascii', offset + 4, offset + 8);
    const dataStart = offset + 8;
    const dataEnd = dataStart + len;
    if (type === 'IHDR') {
      width = pngBuf.readUInt32BE(dataStart);
      height = pngBuf.readUInt32BE(dataStart + 4);
      bitDepth = pngBuf[dataStart + 8];
      colorType = pngBuf[dataStart + 9];
    } else if (type === 'IDAT') {
      idatChunks.push(pngBuf.subarray(dataStart, dataEnd));
    } else if (type === 'IEND') {
      break;
    }
    offset = dataEnd + 4;
  }

  if (bitDepth !== 8 || (colorType !== 2 && colorType !== 6)) {
    throw new Error(`Unsupported PNG format: bitDepth=${bitDepth}, colorType=${colorType}`);
  }

  const bpp = colorType === 6 ? 4 : 3;
  const stride = width * bpp;
  const inflated = inflateSync(Buffer.concat(idatChunks));
  const rgba = new Uint8Array(width * height * 4);
  const prevRow = new Uint8Array(stride);
  const currRow = new Uint8Array(stride);

  let inPos = 0;
  for (let y = 0; y < height; y++) {
    const filter = inflated[inPos++];
    for (let x = 0; x < stride; x++) {
      const raw = inflated[inPos++];
      const left = x >= bpp ? currRow[x - bpp] : 0;
      const up = prevRow[x];
      const upLeft = x >= bpp ? prevRow[x - bpp] : 0;
      let val = raw;
      if (filter === 1) val = (raw + left) & 0xff;
      else if (filter === 2) val = (raw + up) & 0xff;
      else if (filter === 3) val = (raw + ((left + up) >> 1)) & 0xff;
      else if (filter === 4) val = (raw + paethPredictor(left, up, upLeft)) & 0xff;
      currRow[x] = val;
    }
    for (let px = 0; px < width; px++) {
      const src = px * bpp;
      const dst = (y * width + px) * 4;
      rgba[dst] = currRow[src];
      rgba[dst + 1] = currRow[src + 1];
      rgba[dst + 2] = currRow[src + 2];
      rgba[dst + 3] = bpp === 4 ? currRow[src + 3] : 255;
    }
    prevRow.set(currRow);
  }

  return { width, height, rgba };
}

function analyzePixels(rgba, width, height) {
  const totalPixels = width * height;
  if (totalPixels === 0) {
    return { width, height, totalPixels: 0, rgbVariance: 0, nonBgRatio: 0, nonBlackRatio: 0 };
  }

  // Sample every 2nd pixel if large for fast deterministic stats
  const step = totalPixels > 250000 ? 2 : 1;
  let count = 0;
  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let nonBgCount = 0;
  let nonBlackCount = 0;

  for (let i = 0; i < totalPixels; i += step) {
    const idx = i * 4;
    const r = rgba[idx];
    const g = rgba[idx + 1];
    const b = rgba[idx + 2];
    sumR += r;
    sumG += g;
    sumB += b;
    count++;

    const maxCh = Math.max(r, g, b);
    if (maxCh > 20) nonBlackCount++;

    // Background canvas base color is #080C12 (8, 12, 18) or pure black (0, 0, 0)
    const isNearBg =
      (r <= 14 && g <= 16 && b <= 20) ||
      (Math.abs(r - 8) <= 10 && Math.abs(g - 12) <= 12 && Math.abs(b - 18) <= 12);
    if (!isNearBg) nonBgCount++;
  }

  const meanR = sumR / count;
  const meanG = sumG / count;
  const meanB = sumB / count;
  let sumSq = 0;

  for (let i = 0; i < totalPixels; i += step) {
    const idx = i * 4;
    const dr = rgba[idx] - meanR;
    const dg = rgba[idx + 1] - meanG;
    const db = rgba[idx + 2] - meanB;
    sumSq += dr * dr + dg * dg + db * db;
  }

  return {
    width,
    height,
    sampledPixels: count,
    rgbVariance: Number((sumSq / (3 * count)).toFixed(2)),
    nonBgRatio: Number((nonBgCount / count).toFixed(4)),
    nonBlackRatio: Number((nonBlackCount / count).toFixed(4)),
  };
}

async function waitUntil(fn, description, timeoutMs = 15000, intervalMs = 150) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const val = await fn();
    if (val) return val;
    await sleep(intervalMs);
  }
  throw new Error(`Timed out waiting for: ${description}`);
}

async function main() {
  const saveDir = process.env.SAVE_CANVAS_SCREENSHOTS_DIR
    ? path.resolve(process.env.SAVE_CANVAS_SCREENSHOTS_DIR)
    : null;
  if (saveDir) fs.mkdirSync(saveDir, { recursive: true });

  const vitePort = await getFreePort();
  const cdpPort = await getFreePort();
  const browserPath = findBrowserExecutable();
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vct-canvas-test-'));

  let viteProc = null;
  let browserProc = null;
  let cdp = null;

  const consoleErrors = [];
  const pageErrors = [];
  const results = [];

  try {
    viteProc = spawn(
      process.execPath,
      [
        'node_modules/vite/bin/vite.js',
        '--host',
        '127.0.0.1',
        '--port',
        String(vitePort),
        '--strictPort',
        '--bypass-lock',
      ],
      { cwd: process.cwd(), stdio: 'pipe' },
    );

    const baseUrl = `http://127.0.0.1:${vitePort}/`;
    await waitForHttpOk(baseUrl, 30000);

    browserProc = spawn(
      browserPath,
      [
        '--headless=new',
        '--no-sandbox',
        '--disable-dev-shm-usage',
        `--remote-debugging-port=${cdpPort}`,
        `--user-data-dir=${userDataDir}`,
        '--window-size=1440,1080',
        '--use-gl=angle',
        '--use-angle=swiftshader-webgl',
        '--enable-webgl',
        '--enable-unsafe-swiftshader',
        '--ignore-gpu-blocklist',
        'about:blank',
      ],
      { stdio: 'pipe' },
    );

    await waitForHttpOk(`http://127.0.0.1:${cdpPort}/json/list`, 20000);
    const targets = await (await fetch(`http://127.0.0.1:${cdpPort}/json/list`)).json();
    const pageTarget = targets.find((t) => t.type === 'page') ?? targets[0];
    if (!pageTarget?.webSocketDebuggerUrl) {
      throw new Error('Failed to open CDP page target');
    }

    cdp = new CdpClient(pageTarget.webSocketDebuggerUrl);
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Log.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 1080,
      deviceScaleFactor: 1,
      mobile: false,
    });

    cdp.on('Runtime.consoleAPICalled', (params) => {
      if (params.type === 'error') {
        const text = (params.args ?? []).map((a) => a.value ?? a.description ?? '').join(' ');
        consoleErrors.push(text);
      }
    });
    cdp.on('Runtime.exceptionThrown', (params) => {
      const msg =
        params.exceptionDetails?.exception?.description ||
        params.exceptionDetails?.text ||
        'Uncaught page exception';
      pageErrors.push(msg);
    });
    cdp.on('Log.entryAdded', (params) => {
      if (params.entry?.level === 'error') {
        consoleErrors.push(params.entry.text);
      }
    });

    // Keep screenshot runs independent of the public visitor counter's availability.
    cdp.on('Fetch.requestPaused', ({ requestId }) => {
      void cdp.send('Fetch.fulfillRequest', {
        requestId,
        responseCode: 200,
        responseHeaders: [{ name: 'Content-Type', value: 'application/javascript' }],
        body: '',
      }).catch((error) => consoleErrors.push(error.message));
    });
    await cdp.send('Fetch.enable', {
      patterns: [{ urlPattern: 'https://busuanzi.ibruce.info/busuanzi/2.3/busuanzi.pure.mini.js' }],
    });

    await cdp.send('Page.navigate', { url: baseUrl });
    await waitUntil(
      () =>
        cdp.eval(`(() => {
          const btns = [...document.querySelectorAll('button')];
          return btns.some(b => b.textContent && b.textContent.includes('战术地图'));
        })()`),
      'Career navbar ready',
      15000,
    );

    // A fresh profile opens the first-visit notice above the canvas.
    await waitUntil(
      () => cdp.eval(`(() => {
        const button = [...document.querySelectorAll('dialog[open] button')]
          .find((candidate) => candidate.textContent?.trim() === '我知道了');
        if (!button) return false;
        button.click();
        return true;
      })()`),
      'First-visit notice acknowledged',
    );
    await waitUntil(
      () => cdp.eval(`document.querySelector('dialog[open]') === null`),
      'First-visit notice closed',
    );

    // 1) Navigate to MapLabView ("战术地图")
    await cdp.eval(`(() => {
      const btn = [...document.querySelectorAll('button')].find(b => b.textContent?.includes('战术地图'));
      btn?.click();
    })()`);

    await waitUntil(
      () =>
        cdp.eval(`Boolean(document.querySelector('[data-testid="map-tab-abyss"]'))`),
      'MapLabView mounted',
      10000,
    );

    const captureMapMetrics = async (label) => {
      await cdp.eval(`new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 380))))`);
      const info = await cdp.eval(`(() => {
        const host = document.querySelector('[data-testid="tactical-map-canvas"]');
        if (!host) return null;
        host.scrollIntoView({ block: 'center', inline: 'center' });
        const rect = host.getBoundingClientRect();
        const canvas = host.querySelector('canvas');
        const statusEl = document.querySelector('[data-testid="map-asset-status"]');
        let dataUrl = null;
        try { dataUrl = canvas?.toDataURL('image/png') ?? null; } catch {}
        return {
          mapId: host.getAttribute('data-map-id'),
          assetStatusAttr: host.getAttribute('data-asset-status'),
          statusText: statusEl?.textContent?.trim() ?? '',
          canvasWidth: canvas?.width ?? 0,
          canvasHeight: canvas?.height ?? 0,
          rect: { x: rect.left, y: rect.top, width: rect.width, height: rect.height },
          dataUrl,
        };
      })()`);

      if (!info || info.rect.width < 100 || info.rect.height < 100) {
        throw new Error(`[${label}] tactical-map-canvas missing or zero-sized`);
      }

      const shot = await cdp.send('Page.captureScreenshot', {
        format: 'png',
        clip: {
          x: Math.max(0, Math.floor(info.rect.x)),
          y: Math.max(0, Math.floor(info.rect.y)),
          width: Math.floor(info.rect.width),
          height: Math.floor(info.rect.height),
          scale: 1,
        },
      });
      const shotBuf = Buffer.from(shot.data, 'base64');
      if (saveDir) {
        fs.writeFileSync(path.join(saveDir, `${label}.png`), shotBuf);
      }

      const decodedShot = decodePng(shotBuf);
      const screenStats = analyzePixels(decodedShot.rgba, decodedShot.width, decodedShot.height);

      let canvasStats = { rgbVariance: 0, nonBgRatio: 0, nonBlackRatio: 0, width: 0, height: 0 };
      if (info.dataUrl && info.dataUrl.startsWith('data:image/png;base64,')) {
        const rawCanvasBuf = Buffer.from(info.dataUrl.slice('data:image/png;base64,'.length), 'base64');
        const decodedCanvas = decodePng(rawCanvasBuf);
        canvasStats = analyzePixels(decodedCanvas.rgba, decodedCanvas.width, decodedCanvas.height);
      }

      const passed =
        screenStats.rgbVariance >= VARIANCE_MIN &&
        screenStats.nonBgRatio >= NON_BG_RATIO_MIN &&
        canvasStats.rgbVariance >= VARIANCE_MIN &&
        canvasStats.nonBgRatio >= NON_BG_RATIO_MIN;

      return {
        label,
        mapId: info.mapId,
        assetStatusAttr: info.assetStatusAttr,
        statusText: info.statusText,
        canvasSize: `${info.canvasWidth}x${info.canvasHeight}`,
        clipSize: `${decodedShot.width}x${decodedShot.height}`,
        screenVariance: screenStats.rgbVariance,
        screenNonBgRatio: screenStats.nonBgRatio,
        canvasVariance: canvasStats.rgbVariance,
        canvasNonBgRatio: canvasStats.nonBgRatio,
        passed,
      };
    };

    // 2) Test every layout in both modes.
    for (const mapId of LAYOUTS) {
      await cdp.eval(`document.querySelector('[data-testid="map-tab-${mapId}"]')?.click()`);
      await waitUntil(
        () =>
          cdp.eval(`document.querySelector('[data-testid="tactical-map-canvas"]')?.getAttribute('data-map-id') === '${mapId}'`),
        `Select map ${mapId}`,
        10000,
      );

      for (const mode of MODES) {
        const expectedStatus = mode === 'hd' ? 'image' : 'blueprint';
        const expectedText = mode === 'hd' ? 'HD MAP' : 'BLUEPRINT';

        await cdp.eval(`(() => {
          const toggle = document.querySelector('[data-testid="map-render-mode-toggle"]');
          const txt = toggle?.textContent ?? '';
          if (!txt.includes('${expectedText}')) toggle?.click();
        })()`);

        await waitUntil(
          () =>
            cdp.eval(`(() => {
              const host = document.querySelector('[data-testid="tactical-map-canvas"]');
              const canvas = host?.querySelector('canvas');
              return host?.getAttribute('data-map-id') === '${mapId}' &&
                     host?.getAttribute('data-asset-status') === '${expectedStatus}' &&
                     Boolean(canvas && canvas.width > 0 && canvas.height > 0);
            })()`),
          `${mapId} ${mode} ready`,
          12000,
        );

        const row = await captureMapMetrics(`maplab_${mapId}_${mode}`);
        results.push(row);
      }
    }

    // 3) Navigate to LiveMatchView (Exhibition -> Quick Auto BP -> Live Round)
    await cdp.eval(`document.querySelector('[data-testid="nav-live-match-tab"]')?.click()`);
    await waitUntil(
      () => cdp.eval(`Boolean(document.querySelector('[data-testid="launch-live-match-btn"]'))`),
      'Exhibition launcher visible',
      10000,
    );
    await cdp.eval(`document.querySelector('[data-testid="launch-live-match-btn"]')?.click()`);

    await waitUntil(
      () => cdp.eval(`Boolean(document.querySelector('[data-testid="quick-auto-bp-btn"]'))`),
      'BP stage ready',
      10000,
    );
    await cdp.eval(`document.querySelector('[data-testid="quick-auto-bp-btn"]')?.click()`);

    await waitUntil(
      () => cdp.eval(`Boolean(document.querySelector('[data-testid="tactical-map-canvas"] canvas'))`),
      'LiveMatchView canvas mounted',
      15000,
    );

    // Advance from BUY_PHASE into LIVE_ROUND so players/utility/combat appear on map
    await cdp.eval(`document.querySelector('[data-testid="skip-buy-btn"]')?.click()`);
    await sleep(1600);

    const liveRow = await captureMapMetrics('livematch_live_round');
    results.push(liveRow);

    if (saveDir) {
      fs.writeFileSync(
        path.join(saveDir, 'canvas_results.json'),
        JSON.stringify({ consoleErrors, pageErrors, results }, null, 2),
      );
    }

    console.log(`\n=== Canvas Pixel Regression Verification (${EXPECTED_CASES} Cases) ===`);
    if (results.length !== EXPECTED_CASES) throw new Error('Incomplete canvas coverage');
    for (const r of results) {
      console.log(
        `${r.passed ? 'PASS' : 'FAIL'} | ${r.label.padEnd(24)} | status=${r.assetStatusAttr.padEnd(9)} (${r.statusText.padEnd(9)}) | screenVar=${String(r.screenVariance).padStart(7)} nonBg=${(r.screenNonBgRatio * 100).toFixed(1).padStart(5)}% | canvasVar=${String(r.canvasVariance).padStart(7)} nonBg=${(r.canvasNonBgRatio * 100).toFixed(1).padStart(5)}% | size=${r.clipSize}`,
      );
    }

    const failedRows = results.filter((r) => !r.passed);
    if (consoleErrors.length > 0 || pageErrors.length > 0) {
      console.error('Console/Page errors detected:', { consoleErrors, pageErrors });
      process.exitCode = 1;
    } else if (failedRows.length > 0) {
      console.error(`Canvas pixel regression FAILED on ${failedRows.length} case(s):`, failedRows.map((r) => r.label));
      process.exitCode = 1;
    } else {
      console.log(`ALL ${results.length}/${EXPECTED_CASES} CANVAS PIXEL CHECKS PASSED (0 console errors, 0 page errors).`);
      process.exitCode = 0;
    }
  } finally {
    cdp?.close();
    try {
      browserProc?.kill();
    } catch {
      // ignore
    }
    try {
      viteProc?.kill();
    } catch {
      // ignore
    }
    try {
      fs.rmSync(userDataDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  }
}

try {
  await main();
  process.exit(process.exitCode ?? 0);
} catch (err) {
  console.error('Canvas test runner failed:', err);
  process.exit(1);
}
