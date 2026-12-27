import {readFileSync} from 'node:fs'
import {resolve,sep} from 'node:path'
import {gzipSync} from 'node:zlib'
import assert from 'node:assert/strict'
const root=resolve('dist'),html=readFileSync(resolve(root,'index.html'),'utf8')
const scripts=[...html.matchAll(/<script[^>]+src="([^"]+)"/g)].map(m=>m[1]).filter(src=>src.startsWith('/')||src.startsWith('./'))
const chunks=[...new Set([...scripts,...[...html.matchAll(/<link[^>]+rel="modulepreload"[^>]+href="([^"]+)"/g)].map(m=>m[1])])]
const base=scripts.find(src=>src.endsWith('/compat-bootstrap-v440.js'))?.replace(/compat-bootstrap-v440\.js$/,'')
assert(base && chunks.every(src=>src.startsWith(base)), 'Inconsistent build base')
const parts=chunks.map(src=>{const p=resolve(root,src.slice(base.length));assert(p.startsWith(root+sep));return readFileSync(p)})
const inline=[...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)].map(m=>m[1]).filter(x=>x.trim())
const bytes=parts.reduce((n,b)=>n+gzipSync(b).length,0)+inline.reduce((n,b)=>n+gzipSync(Buffer.from(b)).length,0)
assert(bytes<=598066,'UT candidate startup gzip exceeds approved fefea1f baseline: '+bytes)
assert(chunks.every(s=>!/(?:Collection|CupDesk|DuelDesk|ratings|Collectibles)-/.test(s)),'UT chunk preloaded at startup')
console.log(JSON.stringify({startupGzipBytes:bytes,baseline:598066,delta:bytes-598066}))
