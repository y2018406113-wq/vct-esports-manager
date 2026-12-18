const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {parseAst}=require('rolldown/parseAst');
const dir=path.resolve(process.argv[2]||'dist'),html=fs.readFileSync(path.join(dir,'index.html'),'utf8');
const compat=fs.readFileSync(path.join(dir,'compat-bootstrap-v440.js'),'utf8');
assert(html.indexOf('compat-bootstrap-v440.js')>=0&&html.indexOf('compat-bootstrap-v440.js')<html.indexOf('type="module"'));
const files=fs.readdirSync(path.join(dir,'assets')).filter(x=>x.endsWith('.js')).sort();
const violations=[],calls={},shims=['at','toSorted','toReversed','findLast','findLastIndex','hasOwn','structuredClone','randomUUID'];
const inline=[...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].map(m=>m[1]).filter(Boolean);
function scan(text,file,bootstrap=false){
 function visit(x,inside=false){
   if(!x||typeof x!=='object')return;
   if(Array.isArray(x)){for(const y of x)visit(y,inside);return;}
   if(/^(Function|ArrowFunction)/.test(x.type??''))inside=true;
   const fail=reason=>violations.push({file,pos:x.start,reason});
   if(x.optional||x.operator==='??'||['PropertyDefinition','StaticBlock','PrivateIdentifier','ChainExpression'].includes(x.type)||
      (!inside&&(x.type==='AwaitExpression'||x.type==='ForOfStatement'&&x.await)))fail('ES2019/Safari 13 syntax');
   if(x.regex?.pattern&&/\(\?<([=!])/.test(x.regex.pattern))fail('regex lookbehind');
   if(x.type==='NewExpression'||x.type==='CallExpression'){
    const e=x.callee;
    const n=e?.type==='MemberExpression'?(e.computed?e.property.value:e.property.name):e?.name;
    if(n==='DisplayNames'&&e.object?.name==='Intl')fail('Intl.DisplayNames');
    if(!bootstrap&&shims.includes(n)){
     calls[n]=(calls[n]??0)+1;
     if(!compat.includes("'"+n+"'"))fail('unguarded '+n);
    }
   }
   for(const y of Object.values(x))visit(y,inside);
 }
 visit(parseAst(text));
}
for(const n of files)scan(fs.readFileSync(path.join(dir,'assets',n),'utf8'),n);
for(const [i,s] of inline.entries())scan(s,'inline-'+i+'.js');
scan(compat,'compat-bootstrap-v440.js',true);
console.log(JSON.stringify({jsBundles:files.length,inlineScripts:inline.length,shimmedUses:calls,violations},null,2));
if(violations.length)process.exitCode=1;