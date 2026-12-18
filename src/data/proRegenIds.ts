import type { RegionId } from '../types/vct';
import { createSeededRng } from '../engine/SeededRng';
import { CONTRACTED_PLAYERS_2026, FREE_AGENTS_2026 } from './teams2026';
import season2024 from './eras/season-2024.json';
import season2025 from './eras/season-2025.json';
import season2026 from './eras/season-2026.json';
import season2027 from './eras/season-2027.json';
import coaches from './vct-head-coaches.json';

const words='vesper glint morro vanta obsyn quake runic kivo zaren noir kelp nixor velo brine rove cairn drift plume talon riven amber slate dorne sable mave zenith verge kryo glyph astral ferrum feint cinder shiver quill strix fluxen oriel prism lumen selka styx reverb sear frost anvil ember wisp focus cobalt faro kalix silt aster rosin plectre volt dusk tessel skarn onyx orbit quasar ardent flare neral vault cairis rylo vireo omenra sorn kona vela neru lyris kerno ziral tivan silvo ostra marlo vyne trix sonde mirin zenro emberis varro revyn linor kairn doska klint elvar naru kavik vimor sylve ateris trelo rovik volen irven railen vurel cyran'.split(' ');
const heads='ve ra no vi ko sei lu za mor tar syl kai fen ry vin vor zel cha rae kro ma evo cer el lor osta nir quo kel fra cor zen tri dra vex lor rin krin'.split(' ');
const tails='nix ven ren xis va vek or zen lo ri ro ek rix vir en dus sol neo ly nix ver tal rin kuv sil vys fer tor rox nex dor lin val zan don ryn vae dris tor'.split(' ');
const regionWords:Record<RegionId, string[]>={
  CN:'awei acheng azhu azi alyu asen ayer achen ayun youyu muzi qiyu sanko qianye zhouli xiaoluo mochen yuzhen chenmu baixu heyu zheli anlu fengzi momo zizi shasha xuanxuan yuyu suyu qimo xiang jieyun jing ziran ruo zhi yao xun ling anze qing zou qiao zong yuan yang xiu wulan tianlu'.split(' '),
  Pacific:'haru hina kosei taiki riku minato yoru ritsu tomo yuzu nao akio shu ryo soji renji natsu touma yukio haon taeyu jinu seoha suho dojun hyun hojin raon yuha jiho meiru hyori ginu hane saon yukiha naori ruka isei renzo'.split(' '),
  Americas:'cielo lobo brasa rayo humo sierra santo plata nopal solis lucero surco calvo canoa brio rombo cedro valto amaro orla carvo pardo galo caoba lauro beira vento avoa dardo viaro renzo'.split(' '),
  EMEA:'eira iskra frey ilmar tarn lior nival valko zora runo elin turan kora sare dalen nils arvo yul norden verd brum olav lurid vigo basti sven talvi onur lauro noirin azur finar'.split(' '),
};
const suffixes={Americas:['zin','fps','x','k','br'],EMEA:['fps','x','k','ek','sen']};
const leet:Record<string,string>={o:'0',i:'1',l:'1',e:'3',a:'4',s:'5',t:'7'};
const plain:Record<string,string>={'0':'o','1':'i','3':'e','4':'a','5':'s','7':'t'};
const blocked=['fuck','fuk','shit','sh1t','bitch','cunt','nigg','fagg','kike','whore','slut','rape','rapist','nazi','hitler','pedoph','porn','penis','vagina','dick','cock','anal','asshole','retard','gohome','shabi','caonima','nmsl','cnm'];
export const validRegenId=(raw:string)=>{
  if(!/^[a-z][a-z0-9-]{2,9}$/i.test(raw)||raw.endsWith('-')||/-{2}|0[0-9]$/.test(raw))return false;
  const normalized=raw.toLowerCase().replace(/-/g,'');
  const decoded=normalized.replace(/[013457]/g,c=>plain[c]!);
  return !blocked.some(w=>normalized.includes(w)||decoded.includes(w));
};

let reserved: Set<string>|undefined;
export function reservedProIds() {
  if(!reserved){
    reserved=new Set<string>();
    const add=(s:string)=>reserved!.add(s.trim().toLowerCase());
    for(const p of [...CONTRACTED_PLAYERS_2026,...FREE_AGENTS_2026])add(p.handle);
    for(const season of [season2024,season2025,season2026,season2027])
      for(const r of season.regions)for(const t of r.teams){
        for(const p of t.roster)add(p.handle);
        for(const p of ('reserves' in t?t.reserves as {handle:string}[]:[]))add(p.handle);
      }
    for(const p of Object.values(coaches.profiles))add(p.name);
  }
  return new Set(reserved);
}

export type RegenStyle='leet'|'short'|'regional';
export interface RegenName { handle:string; style:RegenStyle }
export function proRegenId(region:RegionId, seed:string, used:Set<string>):RegenName {
  const rng=createSeededRng('pro-regen-id/v1:'+seed);
  const roll=(length:number)=>Math.floor(rng()*length);
  const pick=<T,>(a:readonly T[])=>a[roll(a.length)]!;
  const styled=(s:string)=>{
    const n=roll(100);
    return n<49?s:n<70?s[0]!.toUpperCase()+s.slice(1):n<88?s.toUpperCase():s.slice(0,-1)+s.slice(-1).toUpperCase();
  };
  const blend=()=>pick(heads)+pick(tails);
  const word=()=>roll(100)<54?pick(words):blend();
  const withDigit=(s:string)=>{
    const choices=Array.from(s).map((c,i)=>i>0&&leet[c]!==undefined?i:-1).filter(i=>i>=0);
    if(!choices.length||roll(100)<13)return s.slice(0,7)+pick(['2k','7','77','4k']);
    const pos=pick(choices);
    return s.slice(0,pos)+leet[s[pos]!]+s.slice(pos+1);
  };
  const kind=roll(100), style:RegenStyle=kind<32?'leet':kind<71?'short':'regional';
  const regionWord=()=>{
    const root=pick(regionWords[region]);
    if(region==='Americas'||region==='EMEA')return root.slice(0,6)+'-'+pick(suffixes[region]);
    if(roll(100)<12)return withDigit(root);
    if(roll(100)<70)return root;
    return root.slice(0,4)+pick(regionWords[region]).slice(0,2);
  };
  const accept=(handle:string,format:RegenStyle)=>{
    const key=handle.toLowerCase();
    if(!validRegenId(handle)||reserved?.has(key)||used.has(key))return;
    used.add(key);return {handle,style:format};
  };
  if(!reserved)reservedProIds();
  for(let i=0;i<32;i++){
    const raw=style==='leet'?withDigit(word()):style==='short'?word():regionWord();
    const made=accept(styled(raw),style);
    if(made)return made;
  }
  // Exhausted a style pool in a long career: compose extra syllables, not a serial suffix.
  for(let i=0;i<2048;i++){
    const made=accept(styled((blend()+pick(tails)+pick(tails)).slice(0,10)), 'short');
    if(made)return made;
  }
  throw new RangeError('没有可用的生成 ID');
}
