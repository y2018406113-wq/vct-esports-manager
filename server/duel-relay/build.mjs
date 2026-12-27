import { rolldown } from 'rolldown'
import { fileURLToPath } from 'node:url'
import { dirname,resolve } from 'node:path'
const root=dirname(fileURLToPath(import.meta.url))
const bundle=await rolldown({input:resolve(root,'server.mjs'),platform:'node',external:['ws','node:http','node:crypto','node:fs','node:path','node:url'],plugins:[
  {name:'node-card-assets',transform(code,id){if(id.replace(/\\/g,'/').endsWith('/src/ultimate/pool.ts'))return code.replaceAll('import.meta.env.BASE_URL','"/"')}}
]})
await bundle.write({file:resolve(root,'.local-build/server.mjs'),format:'esm',codeSplitting:false})
await bundle.close()
