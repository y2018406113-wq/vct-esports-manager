import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import postcss from 'postcss';
import type { Plugin } from 'vite';

function ios14Styles():Plugin {
  return {
    name:'vct-ios14-layers',
    generateBundle:{
      order:'post',
      handler(_options, bundle) {
        const page=bundle['index.html'];
        if(!page||page.type!=='asset')return;
        const html=page.source.toString();
        // Older WebKit drops entire @layer blocks (including Tailwind's theme
        // variables). Load a small flattened layer sheet BEFORE the main CSS.
        const main=Object.values(bundle).find(item=>item.type==='asset'&&/^assets\/index-.*\.css$/.test(item.fileName));
        if(!main||main.type!=='asset')throw new Error('Missing main CSS in production build.');
        const css=postcss.parse(main.source.toString());
        const order=['properties','theme','base','components','utilities'];
        const legacy=order.flatMap(name=>css.nodes.filter(rule=>rule.type==='atrule'&&rule.name==='layer'&&
          rule.params===name).flatMap(rule=>rule.type==='atrule'?(rule.nodes??[]).map(node=>node.toString()):[])).join('\n');
        if(!legacy)throw new Error('No compatibility styles were extracted.');
        const file=main.fileName.replace(/\.css$/,'.ios14-'+createHash('sha256').update(legacy).digest('hex').slice(0,8)+'.css');
        this.emitFile({type:'asset',fileName:file,source:legacy});
        page.source=html.replace(/<link rel="stylesheet"[^>]*href="([^"]+)"[^>]*>/, (tag, href:string)=>{
          if(!href.endsWith(main.fileName))throw new Error('Cannot place iOS styles before the main stylesheet.');
          const legacyHref=href.replace(main.fileName,file);
          return '<script>if(typeof CSSLayerBlockRule==="undefined"){var l=document.createElement("link");'+
            'l.rel="stylesheet";l.href='+JSON.stringify(legacyHref)+';document.head.insertBefore(l,document.currentScript);}</script>'+tag;
        });
      },
    },
  };
}

export default defineConfig({
  define: {
    'import.meta.env.UT_PHOTOS': Object.keys(JSON.parse(readFileSync('scripts/ut-portrait-hashes.json','utf8')))
      .every(file=>existsSync(resolve('public/portraits/gacha/b',file))),
  },
  plugins: [react(), tailwindcss(), ios14Styles(), {
    name:'site-police-filing-badge',
    apply:'build',
    configResolved(config) {
      if (config.env.VITE_POLICE_FILING_NUMBER?.trim() && !existsSync(resolve(config.publicDir, 'police-filing-badge.png'))) {
        throw new Error('公安备案已配置，请先放入 public/police-filing-badge.png 官方警徽图片。');
      }
    },
  }],
  build: {target:['es2019','safari13'], cssTarget:'safari14', cssMinify:'lightningcss'},
  css: {lightningcss:{targets:{safari:14<<16,ios_saf:14<<16}}},
  test: {
    environment: 'node',
    globals: true,
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
  },
});
