#!/usr/bin/env node
// After npm run build -- --base=./, run with BROWSER_PATH (optional) and
// PLAYWRIGHT_MODULE (path to an existing Playwright installation if not local).
// This opens the built files in a new browser profile and never visits the release site.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';

const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE||'playwright');
const dist=path.resolve('dist'), origin='http://127.0.0.1:43805';
const phoneUA='Mozilla/5.0 (Linux; Android 13; Mobile) AppleWebKit/537.36 Chrome/134.0.0.0 Mobile Safari/537.36 MicroMessenger/8.0.62';
const floor=0.16;
const testid='tactical-map-canvas';
const canvasSelector='[data-testid="'+testid+'"] canvas[data-map-backend="canvas2d"]';
const browser=await chromium.launch({headless:true,executablePath:process.env.BROWSER_PATH,
  args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-background-networking']});
try {
  const ctx=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true,
    deviceScaleFactor:3,userAgent:phoneUA,serviceWorkers:'block',reducedMotion:'reduce'});
  try {
    const errors=[];
    await ctx.route('**/*',route=>{
      const url=new URL(route.request().url());
      if(url.href==='https://events.vercount.one/js')return route.fulfill({contentType:'application/javascript',body:''});
      if(url.origin!==origin||route.request().method()!=='GET')return route.abort();
      const file=path.resolve(dist,decodeURIComponent(url.pathname.slice(1))||'index.html');
      if(!file.startsWith(dist+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile())
        return route.fulfill({status:404,body:'Missing build file'});
      return route.fulfill({path:file});
    });
    await ctx.addInitScript(()=>{
      window.vctContextCalls=new WeakMap();
      const original=HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext=function(method,...args){
        const calls=window.vctContextCalls.get(this)||new Set();
        calls.add(method);
        window.vctContextCalls.set(this,calls);
        return original.call(this,method,...args);
      };
    });
    const page=await ctx.newPage();
    page.on('pageerror',e=>errors.push(e.message));
    page.on('console',e=>{if(e.type()==='error')errors.push(e.text())});
    const button=name=>page.getByRole('button',{name,exact:true}), t=id=>page.getByTestId(id);
    assert.equal((await page.goto(origin)).status(),200);
    await button('我知道了').tap();
    await button('进入游戏').tap();
    await t('nav-live-match-tab').tap();
    await t('launch-live-match-btn').tap();
    await t('pre-match-bp-stage').waitFor();
    if(await t('auto-to-draft').isVisible())await t('auto-to-draft').tap();
    else await t('goto-agent-draft-btn').tap();
    await t('lock-draft-enter-live-btn').tap();
    const arena=t('arena-holo-view');
    assert.equal(await arena.getAttribute('data-mode'),'2d');

    async function pixels(label){
      const canvas=page.locator(canvasSelector);
      await canvas.scrollIntoViewIfNeeded();
      let sampled;
      // Use actual canvas pixels, not a nonblack DOM background or the label layer.
      for(let i=0;i<60;i++){
        sampled=await canvas.evaluate(c=>{
          const g=c.getContext('2d'), w=c.width,h=c.height;
          if(!g||!w||!h)return null;
          const raw=g.getImageData(0,0,w,h).data, colors=new Set(), tiles=[0,0,0,0];
          let lit=0,samples=0;
          for(let y=1;y<h;y+=3)for(let x=1;x<w;x+=3){
            const n=4*(y*w+x),r=raw[n],green=raw[n+1],b=raw[n+2];samples++;
            if(raw[n+3]>192&&Math.max(r,green,b)>=32){lit++;tiles[2*Number(y>h/2)+Number(x>w/2)]++;}
            colors.add(((r>>4)<<8)|((green>>4)<<4)|(b>>4));
          }
          return {w,h,ratio:lit/samples,distinct:colors.size,tiles,css:c.getBoundingClientRect().width,
            usedGL:[...(window.vctContextCalls.get(c)||[])].some(k=>k.startsWith('webgl'))};
        });
        if(sampled?.ratio>=floor&&sampled.distinct>=10&&sampled.tiles.every(x=>x>15))break;
        await page.waitForTimeout(100);
      }
      assert(sampled&&sampled.ratio>=floor&&sampled.distinct>=10&&sampled.tiles.every(x=>x>15),label+': insufficient painted geometry '+JSON.stringify(sampled));
      assert(sampled.w>0&&sampled.h>0&&sampled.w/sampled.css<=1.3&&!sampled.usedGL);
      console.log(label,JSON.stringify(sampled));
      return canvas.elementHandle();
    }
    const activate=async()=>{
      const switcher=t('arena-mode-holo');await switcher.tap();
      const canvas=t('holo-webgl');await canvas.waitFor({timeout:30000});
      await canvas.scrollIntoViewIfNeeded();
      return canvas.elementHandle();
    };
    const distinct=async(a,b)=>assert(await page.evaluate(([a,b])=>!a.isConnected&&a!==b,[a,b]));
    let previous=await pixels('initial mobile 2D');
    for(let i=0;i<3;i++){
      const gl=await activate();await distinct(previous,gl);
      await t('arena-mode-2d').tap();
      const next=await pixels('manual 2D return '+(i+1));await distinct(gl,next);
      previous=next;
    }
    const gl=await activate();
    assert(await gl.evaluate(c=>{
      const ext=c.getContext('webgl2').getExtension('WEBGL_lose_context');
      if(!ext)return false;
      ext.loseContext();return true;
    }));
    await page.getByRole('status').filter({hasText:'已恢复 2D'}).waitFor();
    await distinct(gl,await pixels('2D after WebGL loss'));
    assert.deepEqual(errors,[]);
  } finally {await ctx.close();}
} finally {await browser.close();}
