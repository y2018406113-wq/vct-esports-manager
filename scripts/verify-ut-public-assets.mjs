import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, extname, resolve } from 'node:path'

// Existing ordinary-career raster assets at main fefea1f plus exact local beta portraits.
// This is a strict release-diff whitelist, not a license determination for ordinary assets.
const allowed = {
  "wechat-group-qr.png": "e3e78043f2b2a24573e62ca23e20bacd6022032ba6afb8816ff8321fee001004",
  "assets/maps/abyss.png": "466a3d18f78c251b416533959471bdef80b75e9dd3f8a89b1601e6c1ed4d299f",
  "assets/maps/ascent.png": "287357fcfce230ecb67704cafdb519a5bdb91602ed30f897474a65e86469c550",
  "assets/maps/bind.png": "84f5ff72aa58bf677617ab5792def847c1c154b38f6e7458f7234121baa3507f",
  "assets/maps/breeze.png": "a4d4bb9e1d42c1977dfe257ec8b62a4b1e6fa644e4119e7708ba244425fcc668",
  "assets/maps/corrode.png": "6761ae83259f4092bc64641159479a21dfb44a41b730f2a56412432685f98f2f",
  "assets/maps/fracture.png": "d41e013eca94e680a61a4d4572929e46d818efce0fb3f065410d9d36399d1a6b",
  "assets/maps/haven.png": "f8ccc9cfffaf3eeed0b735cf3ecffc1ce46f0fbb54bdb69d9ba72b63d32b4936",
  "assets/maps/icebox.png": "245b4c3e3106e04b2eb24e63896db7c87e0fa7935303d3af35caa7d779fa2ea6",
  "assets/maps/lotus.png": "d533af2a6fbc09f12579b2d33438a610d5846db61e56842ad3038087155851c2",
  "assets/maps/pearl.png": "5e0e7d4a80d830d9b8bb0f265cb14245be583bce87a69d3f53a07e9083ca810c",
  "assets/maps/split.png": "cc102270353627dab124a7c4ecc429fa150982aa7f243b944ac15f8f83b5b7c8",
  "assets/maps/summit.png": "e3ceb9a90958953933aa2e0a7821cb42eb80d622700be89c288d933ac855075f",
  "assets/maps/sunset.png": "1188642e2f94f4fbb17d6c61feb9071d349dec21c9749349db710afbc1bbb228",
  "assets/ui/arena.webp": "035c311984ba4b3e340e52102cd1159f1d07496a6a1e7b91b9f6269cc691d84e"
}
const photos = JSON.parse(readFileSync(new URL('./ut-portrait-hashes.json',import.meta.url),'utf8'))
const stems = Object.values(JSON.parse(readFileSync(new URL('../src/ultimate/portraits.json',import.meta.url),'utf8')))
if (stems.length!==60 || new Set(stems).size!==60 || Object.keys(photos).length!==120)
  throw Error('Expected 60 unique portrait pairs')
const portraits=new Map()
for (const stem of stems) for (const ext of ['webp','jpg']) {
  const file=stem+'.'+ext
  if (!/^[a-z0-9-]+$/.test(stem) || !/^[a-f0-9]{64}$/.test(photos[file])) throw Error('Invalid portrait entry: '+file)
  portraits.set('portraits/gacha/b/'+file,photos[file])
}
const extensions = new Set(['.webp','.jpg','.jpeg','.png','.gif','.avif','.bmp','.tiff','.tif','.ico'])
function raster(bytes) {
  return bytes[0]===0xff&&bytes[1]===0xd8
    || bytes.subarray(0,4).equals(Buffer.from([137,80,78,71]))
    || bytes.subarray(0,4).toString()==='RIFF'&&bytes.subarray(8,12).toString()==='WEBP'
    || bytes.subarray(0,3).toString()==='GIF'
    || bytes.subarray(4,8).toString()==='ftyp'&&/avif|avis/.test(bytes.subarray(8,32).toString())
}
function walk(root, missing, dir=root) {
  for (const entry of readdirSync(dir,{withFileTypes:true})) {
    const file=join(dir,entry.name), name=relative(root,file).replace(/\\/g,'/')
    if (entry.isSymbolicLink()) throw Error('Unexpected symbolic link in release: '+name)
    if (entry.isDirectory()) {walk(root,missing,file);continue}
    if (!entry.isFile()) throw Error('Unexpected file kind in release: '+name)
    const bytes=readFileSync(file)
    if (portraits.has(name)) {
      if (createHash('sha256').update(bytes).digest('hex')!==portraits.get(name))
        throw Error('Wrong portrait content: '+name)
      missing.delete(name)
      continue
    }
    if (/(?:^|\/)portraits\/gacha\//i.test(name) && !/\/(?:\.gitignore|MANIFEST\.md)$/.test(name))
      throw Error('Forbidden portrait payload: '+name)
    if (extensions.has(extname(name).toLowerCase()) || raster(bytes)){
      const digest=createHash('sha256').update(bytes).digest('hex')
      if (allowed[name]!==digest) throw Error('Unauthorized raster asset: '+name)
    }
    if (/\.(?:js|css|html|svg)$/i.test(name) && /data:image\/(?:webp|jpe?g|png|gif|avif);base64,/i.test(bytes.toString()))
      throw Error('Embedded raster image not authorized: '+name)
  }
}
const allowGeometry = process.argv[2] === '--allow-geometry'
const dirs = process.argv.slice(allowGeometry ? 3 : 2)
let geometry
for(const dir of (dirs.length ? dirs : ['public','dist'])) {
  const missing=new Set(portraits.keys())
  walk(resolve(dir),missing)
  const empty = allowGeometry && missing.size === portraits.size
  if (!empty && missing.size) throw Error('Missing portraits in '+dir+': '+[...missing].join(', '))
  if (geometry !== undefined && geometry !== empty) throw Error('Portrait sets differ between build directories')
  geometry = empty
}
console.log(geometry ? 'UT asset guard PASS: geometry only' : 'UT asset guard PASS: 60 exact local WebP/JPEG pairs; ordinary raster hashes unchanged')
