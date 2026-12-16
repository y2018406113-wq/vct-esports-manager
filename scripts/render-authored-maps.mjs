// Offline, reproducible map art. No imported artwork or network calls.
// From the project root: node scripts/render-authored-maps.mjs (Node >= 22).
import { writeFileSync } from 'node:fs';
import { crc32, deflateSync } from 'node:zlib';
import { createServer } from 'vite';

const vite = await createServer({
  configFile: false, server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  optimizeDeps: { noDiscovery: true },
});
const { BREEZE_MAP, ICEBOX_MAP } = await vite.ssrLoadModule('/src/data/maps/index.ts')
  .finally(() => vite.close());

const size = 1000;
const uint = n => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b; };
function chunk(name, data) {
  const raw = Buffer.concat([Buffer.from(name), data]);
  return Buffer.concat([uint(data.length), raw, uint(crc32(raw))]);
}
function png(pixels) {
  const header = Buffer.concat([uint(size), uint(size), Buffer.from([8, 2, 0, 0, 0])]);
  return Buffer.concat([
    Buffer.from([137,80,78,71,13,10,26,10]), chunk('IHDR', header),
    chunk('IDAT', deflateSync(pixels, { level: 9 })), chunk('IEND', Buffer.alloc(0)),
  ]);
}

function render(map, floor, outline) {
  const raster = Buffer.alloc((size * 3 + 1) * size);
  const { floorBitsBase64, resolution } = map.walkableGrid;
  const bits = Buffer.from(floorBitsBase64, 'base64');
  const inside = (x, y) => {
    if (x < 0 || y < 0 || x >= size || y >= size) return false;
    const k = Math.floor(y / size * resolution) * resolution + Math.floor(x / size * resolution);
    return !!(bits[k >> 3] & (1 << (k & 7)));
  };
  const put = (x, y, rgb, light = 0) => {
    const k = (size * 3 + 1) * y + 1 + x * 3;
    for (let c = 0; c < 3; c++) raster[k + c] = Math.max(0, Math.min(rgb[c] + light, 255));
  };
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const rim = n => !inside(x - n, y) || !inside(x + n, y) || !inside(x, y - n) || !inside(x, y + n);
    if (!inside(x, y)) {
      const mark = (x % 50 < 6 && y % 50 === 2) || (y % 50 < 6 && x % 50 === 2);
      put(x, y, [11,21,33], mark ? 15 : ((x+y)%11 === 0 ? 3 : 0));
    } else if (rim(2)) put(x, y, outline);
    else {
      const grid = x % 50 === 0 || y % 50 === 0;
      put(x, y, floor, (grid ? 4 : 0) - (rim(6) ? 17 : rim(12) ? 7 : 0));
    }
  }
  for (const {plantPolygon} of map.siteZones) {
    const [a,,b] = plantPolygon;
    for (let y = a.y; y < b.y; y++) for (let x = a.x; x < b.x; x++) {
      const edge = Math.min(x - a.x, y - a.y, b.x - x - 1, b.y - y - 1);
      put(x, y, edge < 2 ? [227,175,96] : [102,85,71], (x+y)%10 < 3 ? 9 : 0);
    }
  }
  for (const {kind, points, id} of map.collisionPolygons) {
    if (kind === 'wall') continue;
    const [a,,b] = points;
    const low = kind === 'box';
    const color = id === 'ib-yellow' ? [235,182,74] : id === 'ib-green' ? [93,195,157] :
      low ? [170,142,114] : [136,167,185];
    for (let y = a.y; y < b.y; y++) for (let x = a.x; x < b.x; x++) {
      const edge = Math.min(x - a.x, y - a.y, b.x - x - 1, b.y - y - 1);
      const u = (x - a.x) / (b.x - a.x), v = (y - a.y) / (b.y - a.y);
      const cross = Math.abs(Math.abs(u-.5) - Math.abs(v-.5)) < 0.03;
      const brace = low ? (x + y) % 8 < 2 : cross;
      put(x, y, color, edge < 2 ? 0 : edge < 5 ? -89 : brace ? -29 : -59);
    }
  }
  writeFileSync('public'+map.assetPath, png(raster));
}

// Pass one id to regenerate a single illustration.
const filter = process.argv[2];
if (filter && filter !== 'breeze' && filter !== 'icebox') throw new Error('Expected breeze or icebox');
if (!filter || filter === 'breeze') render(BREEZE_MAP, [44,83,89], [121,200,191]);
if (!filter || filter === 'icebox') render(ICEBOX_MAP, [53,79,105], [147,194,232]);
