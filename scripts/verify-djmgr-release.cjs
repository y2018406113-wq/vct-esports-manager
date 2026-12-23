// Run only against the reviewed, real-number build. A preview fixture must never pass.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),zlib=require('node:zlib');
const root=path.resolve(process.argv[2]||'dist');const config=fs.readFileSync(path.join(__dirname,'../src/data/siteCompliance.ts'),'utf8');
const expected=/export const ICP_FILING_NUMBER = '([^']+)'/.exec(config)?.[1]||'';
if(process.env.VITE_ICP_FILING_NUMBER)assert.equal(process.env.VITE_ICP_FILING_NUMBER.trim(),expected,'环境中的备案号与已核实配置不一致，禁止发布。');
const match=/^[\u4e00-\u9fff]ICP备(\d{6,12})号-[1-9]\d*$/.exec(expected);
assert(match&&!/^0+$/.test(match[1]),'缺少正式 ICP 备案号，或仍是全零测试占位，禁止部署 djmgr.cn。');
const html=fs.readFileSync(path.join(root,'index.html'),'utf8');const scripts=[...html.matchAll(/<script[^>]+src="([^"]+)"/g)].map(m=>m[1]);
assert(html.includes('<title>电竞经理</title>')&&html.includes('events.vercount.one/js'));
const parts=scripts.filter(s=>s.startsWith('/')||s.startsWith('./')).map(src=>{const p=path.resolve(root,src.replace(/^\.?\//,''));assert(p.startsWith(root+path.sep));return fs.readFileSync(p);});
const inline=[...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)].map(m=>m[1]).filter(x=>x.trim());
assert(parts.some(b=>b.toString('utf8').includes(expected)),'打包产物未包含刚刚核对的正式备案号。');
const size=parts.reduce((a,b)=>a+zlib.gzipSync(b).length,0)+inline.reduce((a,b)=>a+zlib.gzipSync(Buffer.from(b)).length,0);
assert(size<=614400,`首屏 JS gzip ${size} B 超过门槛`);
for(const entry of ['cloudbaserc.json','.env','.env.local','.env.production.local'])assert(!fs.existsSync(path.join(root,entry)),`发布包存在不应公开的 ${entry}`);
console.log(JSON.stringify({icp:expected,startupGzipBytes:size,approvedArtifactCheck:true}));
