import {createServer} from 'node:http'
import {readdirSync,readFileSync} from 'node:fs'
import {extname,join,relative} from 'node:path'

// Only serve exact files from the packaged build. Never resolve incoming paths on disk.
const previewPort=Number(process.env.PREVIEW_PORT||4301)
const duelPort=Number(process.env.DUEL_PORT||8801)
const types={'.js':'text/javascript','.css':'text/css','.html':'text/html','.woff2':'font/woff2',
  '.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png','.json':'application/json','.txt':'text/plain'}
const files=new Map()
for(const entry of readdirSync('dist',{recursive:true,withFileTypes:true})){
  if(!entry.isFile() || !Object.hasOwn(types,extname(entry.name)))continue
  const file=join(entry.parentPath,entry.name)
  files.set('/'+relative('dist',file).replaceAll('\\','/'),file)
}
createServer((req,res)=>{
  const path=req.url.split('?')[0]
  const file=files.get(path==='/'?'/index.html':path)
  if(req.headers.host!==`127.0.0.1:${previewPort}`||!file||!['GET','HEAD'].includes(req.method)){
    res.writeHead(404).end()
    return
  }
  res.writeHead(200,{'Content-Type':types[extname(file)],'Cache-Control':'no-cache',
    'Content-Security-Policy':`default-src 'self' data: blob:; script-src 'self' 'unsafe-inline' blob:; style-src 'self' 'unsafe-inline'; connect-src 'self' ws://127.0.0.1:${duelPort}` })
  res.end(req.method==='HEAD'?undefined:readFileSync(file))
}).listen(previewPort,'127.0.0.1')
