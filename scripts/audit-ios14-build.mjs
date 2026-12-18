import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { parseAst, parseSync } from 'vite';

const dist=path.resolve(process.argv[2]||'dist'), root=path.join(dist,'assets');
const html=fs.readFileSync(path.join(dist,'index.html'),'utf8');
const boot=fs.readFileSync(path.join(dist,'compat-bootstrap-v440.js'),'utf8');
assert.match(html,/<script src="[^"]*compat-bootstrap-v440\.js"><\/script>/);
const entryMatch=html.match(/<script type="module"[^>]*src="[^"]*\/([^/"]+\.js)"/);
assert(entryMatch,'missing Vite entry');
assert(html.indexOf('compat-bootstrap-v440.js')<html.indexOf(entryMatch[1]),'shims must run before the app graph');
const legacyCss=html.match(/assets\/([^\"']+\.ios14-[a-f0-9]+\.css)/)?.[1];
assert(legacyCss&&fs.existsSync(path.join(root,legacyCss)),'missing compiled Safari 14 stylesheet');
const audited=new Map();
const guarded=new Set(['at','hasOwn','structuredClone','randomUUID','toSorted','toReversed','findLast','findLastIndex']);
const expected=new Set([...guarded,'replaceAll','toSpliced','withResolvers','groupBy','isWellFormed','toWellFormed']);
const counts={};
const files=fs.readdirSync(root).filter(n=>n.endsWith('.js'));
const src=(folder, name)=>fs.readFileSync(path.join(folder,name),'utf8');
const issues=[];

function inspect(name,code) {
  const parsed=parseSync(name,code,{lang:'js'});
  for(const error of parsed.errors)issues.push(name+': '+error.message);
  const tree=parseAst(code);
  audited.set(name,parsed.module);
  const bad=(node,why)=>issues.push(name+':'+node.start+' '+why);
  const member=n=>n?.type==='MemberExpression'?(n.computed?n.property?.value:n.property?.name):undefined;
  function visit(node,fnDepth) {
    if(!node||typeof node!=='object')return;
    if(['StaticBlock','PropertyDefinition','AccessorProperty','PrivateIdentifier'].includes(node.type))bad(node,'class field/private identifier/static block');
    if(node.type==='ChainExpression'||node.optional)bad(node,'optional chain');
    if(node.operator==='??'||['??=','||=','&&='].includes(node.operator))bad(node,'nullish or logical assignment');
    if(node.type==='Literal'&&node.bigint!==undefined)bad(node,'BigInt literal');
    if(node.type==='NewExpression'&&member(node.callee)==='DisplayNames')bad(node,'Intl.DisplayNames startup dependency');
    if(!fnDepth&&(node.type==='AwaitExpression'||node.type==='ForOfStatement'&&node.await))bad(node,'top-level await');
    if(node.regex) {
      if(/(^|[^\\])(?:\\\\)*\(\?<([=!])/.test(node.regex.pattern))bad(node,'RegExp lookbehind');
      if(/[dv]/.test(node.regex.flags))bad(node,'RegExp flag '+node.regex.flags);
    }
    let id;
    if(node.type==='CallExpression') {
      const callee=node.callee;
      const key=member(callee);
      if(expected.has(key))id=key;
      if(callee?.type==='Identifier'&&callee.name==='structuredClone')id=callee.name;
      if(key==='any'&&callee.object?.name==='AbortSignal') {
        // Vendored Three tests this API before invoking it.
        if(!/typeof AbortSignal\.any/.test(code))bad(node,'unguarded AbortSignal.any');
      }
    }
    if(id) {
      counts[id]=(counts[id]||0)+1;
      if(!guarded.has(id)||!boot.includes("'"+id+"'"))bad(node,'unguarded '+id);
    }
    const depth=fnDepth+Number(node.type==='ArrowFunctionExpression'||node.type==='FunctionExpression'||node.type==='FunctionDeclaration');
    for(const value of Object.values(node)) {
      if(Array.isArray(value))value.forEach(child=>visit(child,depth));
      else if(value?.type)visit(value,depth);
    }
  }
  visit(tree,0);
}
files.forEach(name=>inspect(name,src(root,name)));
inspect('compat-bootstrap-v440.js',boot);
let inline=0;
for(const [,script] of html.matchAll(/<script>([\s\S]*?)<\/script>/g))inspect('inline-'+ ++inline+'.js',script);
const initial=new Set();
function staticGraph(name) {
  if(initial.has(name))return;
  initial.add(name);
  for(const request of audited.get(name)?.staticImports??[]) {
    const specifier=request.moduleRequest?.value??request.moduleRequest?.source??request.source;
    if(typeof specifier==='string')staticGraph(path.basename(specifier));
  }
}
staticGraph(entryMatch[1]);
for(const name of initial) {
  if(/^(HoloMap|TacticalMap|WebGLRenderer|WebGPURenderer)/.test(name))issues.push('Renderer in synchronous graph: '+name);
}
for(const preload of html.matchAll(/<link[^>]*rel="modulepreload"[^>]*href="([^"]+)"/g))
  if(/HoloMap|WebGLRenderer|WebGPURenderer|TacticalMap/.test(preload[1]))issues.push('Renderer preloaded on boot: '+preload[1]);
assert(files.some(f=>f.startsWith('HoloMap-'))&&files.some(f=>f.startsWith('TacticalMap-')));
assert.deepEqual(issues,[]);
console.log(JSON.stringify({jsBundles:files.length,inlineScripts:inline,initialGraph:[...initial],shimmedUses:counts,unsupportedSyntax:0,unguardedCalls:0},null,2));
