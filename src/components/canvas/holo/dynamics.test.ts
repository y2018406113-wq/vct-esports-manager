import { describe, expect, it, vi } from 'vitest';
// @ts-expect-error The unmodified, locally vendored Three.js module ships without declarations.
import * as T from './vendor/three.module.js';
import type { LivePlayerState, TacticalMapData } from '../../../types';
import {
  createHoloDynamics, fitNameplate, hasFullUltimate, hoverInSmoke, recordedEffectAge,
  type HoloDynamicsFrame, type HoloDynamicsView,
} from './dynamics.mjs';

class Label {
  className = '';
  textContent = '';
  hidden = false;
  dataset: Record<string, string> = {};
  style = { width: '', transform: '', setProperty: vi.fn() };
  children: Label[] = [];
  private parent?: Label;
  ownerDocument = { createElement: () => new Label() };
  append(child: Label) { this.children.push(child); child.parent = this; }
  remove() {
    if (this.parent) this.parent.children = this.parent.children.filter(c => c !== this);
  }
}

const fixtureMap = {
  id: 'haven', coordinateSpace: 1000,
  collisionPolygons: [{
    id: 'fixture-wall', kind: 'wall', blocksBullets: true, blocksSight: true,
    points: [{ x: 447, y: 380 }, { x: 451, y: 380 }, { x: 451, y: 620 }, { x: 447, y: 620 }],
  }],
} as unknown as TacticalMapData;

const player = (overrides: Partial<LivePlayerState> = {}) => ({
  playerId: 'vct-fixture-0', handle: 'Fixture', agentId: 'jett', teamSide: 'A', position: { x: 420, y: 500 },
  alive: true, hp: 50, facingRad: 0, ultPoints: 2, maxUltPoints: 8, deaths: 0,
  ...overrides,
}) as LivePlayerState;

const frame = (overrides: Partial<HoloDynamicsFrame> = {}): HoloDynamicsFrame => ({
  map: fixtureMap, players: [player()], activeUtilities: [], attackingSide: 'A',
  roundNumber: 8, roundElapsedSec: 9.4, roundPhase: 'LIVE_ROUND', ...overrides,
});

function fixture(map=fixtureMap,heightAt?: (x:number,y:number)=>number) {
  const scene = new T.Scene();
  const labelLayer = new Label();
  const project = ({ x, y, z }: { x: number; y: number; z: number }) =>
    ({ x: 450 + .6*x + .23*z, y: 300 + .55*z - .35*y });
  const module = createHoloDynamics({
    scene, labelLayer: labelLayer as unknown as HTMLDivElement, map, project, heightAt,
  });
  const view: HoloDynamicsView = { dt: 1/60, time: 4, frozen: false, changed: true, width: 900, height: 600, zoom: 1 };
  return { scene, labelLayer, module, view, project };
}

describe('Haven Pro 动态沙盘：仅消费已有状态', () => {
  it('真实满格而非从激活时长猜测，0 或无效阈值不亮', () => {
    expect(hasFullUltimate(player())).toBe(false);
    expect(hasFullUltimate(player({ ultimateSec: 15 }))).toBe(false);
    expect(hasFullUltimate(player({ ultPoints: 8, maxUltPoints: 0 }))).toBe(false);
    expect(hasFullUltimate(player({ ultPoints: 8, alive: false }))).toBe(false);
    expect(hasFullUltimate(player({ ultPoints: 8, maxUltPoints: 8 }))).toBe(true);
  });

  it('体积烟使用屏幕投影椭圆，名牌在预留框外布局且无法放下时隐藏', () => {
    const p = { x: 80, y: 70 };
    expect(hoverInSmoke({ x: 92, y: 77 }, p, { x: 110, y: 70 }, { x: 95, y: 84 })).toBe(true);
    expect(hoverInSmoke({ x: 119, y: 94 }, p, { x: 110, y: 70 }, { x: 95, y: 84 })).toBe(false);
    const blocked = { left: 40, right: 120, top: 38, bottom: 65 };
    const fit = fitNameplate(80,86,58,17,200,160,[blocked]);
    expect(fit).toBeTruthy();
    expect(fit!.bottom).toBeLessThan(blocked.top);
    expect(fitNameplate(15,20,120,17,100,55,[])).toBeNull();
  });

  it('远景烟无字牌；近景或实际指向有真倒数，过期删除', () => {
    const f = fixture();
    const sceneFrame = frame({ activeUtilities: [{
      id: 'smoke-actual', ownerPlayerId: 'p', agentId: 'omen', utilityType: 'smoke',
      position: { x: 530, y: 562 }, radius: 46, remainingSec: 5.2, totalSec: 12,
    }] });
    expect(f.module.update(sceneFrame,f.view).smokes).toBe(1);
    const label = f.labelLayer.children.find(l=>l.className==='holo-pro-smoke-label')!;
    expect(label.hidden).toBe(true);
    const ring = f.scene.getObjectByName('holo-pro-smoke-time');
    expect(ring.geometry.drawRange.count).toBe(6*Math.ceil(64*5.2/12));
    const hover = f.project({ x:30, y:46*.40, z:62 });
    f.module.hover(hover);
    expect(label.hidden).toBe(false);
    expect(label.textContent).toBe('烟幕 5.2s');
    f.module.hover(null);
    expect(label.hidden).toBe(true);
    f.module.update(sceneFrame,{...f.view,zoom:2.34,changed:false});
    expect(label.hidden).toBe(false);
    expect(f.module.update(frame(),f.view).smokes).toBe(0);
    expect(f.labelLayer.children).not.toContain(label);
    expect(f.scene.getObjectByName('holo-pro-smoke-time')).toBeUndefined();
    f.module.dispose();
  });

  it('只从真实已下包位画脉冲；生命弧、金环和阵亡残影取实际字段', () => {
    const f = fixture();
    const p = player({ ultPoints: 8, hasSpike: true });
    const world = { x: 520, y: 645 };
    const s = frame({ players:[p], spikePosition:world, spikePlanted:false });
    const before = JSON.stringify(s);
    f.module.update(s,f.view);
    expect(JSON.stringify(s)).toBe(before);
    expect(f.scene.getObjectByName('holo-pro-planted-spike').visible).toBe(false);
    expect(f.scene.getObjectByName('holo-pro-ult-full').visible).toBe(true);
    expect(f.scene.getObjectByName('holo-pro-health').geometry.drawRange.count).toBe(6*28);
    f.module.update(frame({ ...s, spikePlanted:true, spikeTimerSec:38, roundPhase:'POST_PLANT' }),f.view);
    const beacon = f.scene.getObjectByName('holo-pro-planted-spike');
    expect(beacon.visible).toBe(true);
    expect(beacon.position.toArray()).toEqual([20,0,145]);
    expect(f.scene.getObjectByName('holo-pro-carried-spike').visible).toBe(false);
    f.module.update(frame({ players:[player({ alive:false, hp:0, deaths:1, ultPoints:8 })] }),f.view);
    expect(f.scene.getObjectByName('holo-pro-ghost').visible).toBe(true);
    expect(f.scene.getObjectByName('holo-pro-vision').visible).toBe(false);
    expect(f.labelLayer.children[0]!.hidden).toBe(true);
    f.module.dispose();
  });

  it('视野在原墙上裁剪；玩家穿越墙的权威瞬变不补画半程，建筑遮挡隐藏非 POV 名条', () => {
    const f = fixture();
    f.module.update(frame(),f.view);
    const cone = f.scene.getObjectByName('holo-pro-vision');
    const arr = cone.children[0].geometry.attributes.position.array as Float32Array;
    expect(cone.visible).toBe(true);
    expect(Math.max(...Array.from(arr).filter((_,i)=>i%3===0))).toBeLessThanOrEqual(27.01);
    const before = frame({ players:[player({ position:{x:440,y:500} })] });
    f.module.update(before,{...f.view,frozen:true});
    f.module.update(frame({ players:[player({ position:{x:459,y:500} })] }),{...f.view,isOccluded:()=>true});
    expect(f.scene.getObjectByName('holo-pro-actor').position.x).toBe(-41);
    expect(f.labelLayer.children[0]!.hidden).toBe(true);
    f.module.dispose();
  });

  it('微缩棋子朝向、贴地视野与血量来自当前帧，闪白或阵亡立即收起视野', () => {
    const f=fixture();
    const actor=player({ hp:64, facingRad:Math.PI/2 });
    const first=frame({players:[actor]});
    f.module.update(first,f.view);
    const fan=f.scene.getObjectByName('holo-pro-vision');
    expect(f.scene.getObjectByName('diorama-disc').geometry.type).toBe('LatheGeometry');
    expect(f.scene.getObjectByName('diorama-heading').rotation.y).toBeCloseTo(-Math.PI/2);
    const geometry=fan.children[0].geometry;
    const xyz=geometry.attributes.position.array as Float32Array;
    const heights=Array.from(xyz).filter((_,i)=>i%3===1);
    expect(Math.max(...heights)).toBeLessThan(3);
    expect(Math.min(...heights)).toBeGreaterThan(2);
    expect(geometry.attributes.color.getW(0)).toBeGreaterThan(geometry.attributes.color.getW(1));
    expect(f.labelLayer.children[0]!.dataset.hp).toBe('64');
    const blind=frame({players:[player({hp:17,blindTimer:1})]});
    f.module.update(blind,f.view);
    expect(fan.visible).toBe(false);
    expect(f.labelLayer.children[0]!.dataset.hp).toBe('17');
    f.module.dispose();
  });

  it('多名选手相邻时，名牌避开所有棋子与已占用的 ID/血量标签', () => {
    const f=fixture();
    const players=Array.from({length:5},(_,i)=>player({
      playerId:'p'+i,handle:'Star'+i,position:{x:288+i*37,y:500},hp:100-i*12,
    }));
    f.module.update(frame({players}),f.view);
    const labels=f.labelLayer.children.filter(el=>!el.hidden);
    expect(labels).toHaveLength(5);
    const boxes=labels.map(el=>{
      const [,x,y]=el.style.transform.match(/translate3d\((\d+)px,(\d+)px,0\)/)!;
      expect(el.dataset.detail).toBe('true');
      return {left:Number(x),top:Number(y),right:Number(x)+parseFloat(el.style.width),bottom:Number(y)+22};
    });
    for (const [i,a] of boxes.entries()) {
      for (const b of boxes.slice(i+1)) {
        expect(a.left<b.right && a.right>b.left && a.top<b.bottom && a.bottom>b.top).toBe(false);
      }
      for(const p of players){
        const c=f.project({x:p.position.x-500,y:10.3,z:0});
        expect(a.left<c.x+11 && a.right>c.x-11 && a.top<c.y+10 && a.bottom>c.y-10).toBe(false);
      }
    }
    f.module.dispose();
  });

  it('Ascent uses compact alloy counters, a pitched floor projection and readable health; unrefined maps keep the original deck', () => {
    const height=(x:number,y:number)=>.15*x+.08*y-74;
    const f=fixture({ ...fixtureMap,id:'ascent' },height);
    const g=fixture();
    const p=player({hp:42,position:{x:415,y:485}});
    const f0=frame({players:[p]});
    const unchanged=JSON.stringify(f0);
    f.module.update(f0,f.view);
    g.module.update(f0,g.view);
    expect(JSON.stringify(f0)).toBe(unchanged);
    const pawn=f.scene.getObjectByName('holo-pro-actor');
    const other=g.scene.getObjectByName('holo-pro-actor');
    expect(pawn.position.toArray()).toEqual([-85,height(415,485),-15]);
    expect(other.position.y).toBe(0);
    expect(f.scene.getObjectByName('diorama-inlaid-light').geometry.parameters.outerRadius).toBeLessThan(17);
    expect(g.scene.getObjectByName('diorama-inlaid-light')).toBeUndefined();
    expect(f.labelLayer.children[0]!.dataset).toMatchObject({skin:'ascent',hp:'42'});
    expect(g.labelLayer.children[0]!.dataset.skin).toBeUndefined();

    const fan=f.scene.getObjectByName('holo-pro-vision');
    expect(fan.position.y).toBe(pawn.position.y);
    const xyz=fan.children[0].geometry.attributes.position.array as Float32Array;
    // The Ascent wall remains the authoritative LOS cutoff. Vertices along
    // the rendered ramp gain elevation, not extra projected sight range.
    const xPoints=Array.from(xyz).filter((_,i)=>i%3===0);
    expect(Math.max(...xPoints)).toBeLessThanOrEqual(32.01);
    expect(Math.max(...Array.from(xyz).filter((_,i)=>i%3===1))).toBeGreaterThan(6);

    const lamp=pawn.children[0].children.find((mesh:{material?:{map?:unknown}})=>mesh.material?.map);
    const disposed=vi.fn();
    lamp.material.map.addEventListener('dispose',disposed);
    f.module.dispose();
    f.module.dispose();
    expect(disposed).toHaveBeenCalledTimes(1);
    g.module.dispose();
  });

  it('an existing refined map can opt in to the same readability without writing back elevation', () => {
    const height=(x:number,z:number)=>x*.02+z*.01;
    const f=fixture(fixtureMap,height);
    const p=player({hp:67});
    const snapshot=frame({players:[p]});
    const before=JSON.stringify(snapshot);
    f.module.update(snapshot,f.view);
    expect(f.scene.getObjectByName('holo-pro-actor').position.y).toBe(height(p.position.x,p.position.y));
    expect(f.labelLayer.children[0]!.dataset).toMatchObject({skin:'engraved',hp:'67'});
    expect(JSON.stringify(snapshot)).toBe(before);
    f.module.dispose();
  });

  it('Ascent raises smoke and real shot transforms to the same visual floor; freeze does not rewrite coordinates', () => {
    const height=(x:number,y:number)=>x*.099-y*.015;
    const f=fixture({...fixtureMap,id:'ascent'},height);
    const shot={id:'raised',from:{x:403,y:520},to:{x:460,y:533},createdAtMs:0,createdAtRoundSec:9.4};
    const flame={
      id:'elevated-smoke',ownerPlayerId:'recorded',agentId:'omen',utilityType:'smoke' as const,
      position:shot.from,radius:31,remainingSec:11,totalSec:14,
    };
    const stat=f.module.update(frame({tracers:[shot],activeUtilities:[flame]}),{...f.view,frozen:true});
    expect(stat).toMatchObject({shots:1,smokes:1});
    expect(f.scene.getObjectByName('holo-pro-smoke').position.y).toBe(height(shot.from.x,shot.from.y));
    const flare=f.scene.getObjectByName('holo-pro-shot').children[3];
    expect(flare.position.toArray()).toEqual([-97,height(shot.from.x,shot.from.y)+9.6,20]);
    f.module.dispose();
  });

  it('长回合清理事件 ID：突发有硬上限，过期按比赛时钟淘汰', () => {
    const f = fixture();
    const tracers = Array.from({ length: 310 }, (_, n) => ({
      id: 'frame-' + n, from: { x: 410, y: 500 }, to: { x: 452, y: 510 },
      createdAtMs: 0, createdAtRoundSec: 9.4,
    }));
    const burst = f.module.update(frame({ tracers }), f.view);
    expect(burst.shots).toBe(72);
    expect(burst.recentEffects).toBe(288);
    for (const seconds of [9.9,10.4,10.9,11.3]) {
      const next = f.module.update(frame({ roundElapsedSec: seconds }), { ...f.view, time: seconds });
      expect(next.recentEffects).toBe(288);
      expect(next.shots).toBe(0);
    }
    expect(f.module.update(frame({ roundElapsedSec: 11.5 }), f.view).recentEffects).toBe(0);
    f.module.dispose();
  });

  it('同事件不重复点亮；回放单帧回退隐藏未来事件，再次向前恢复，跨回合重置', () => {
    const f = fixture();
    const tracers = [{
      id: 'shot-repeat', from: { x: 400, y: 500 }, to: { x: 414, y: 512 },
      createdAtMs: 0, createdAtRoundSec: 9.4,
    }];
    const show = (seconds: number, roundNumber = 8, time = 4) =>
      f.module.update(frame({ tracers, roundElapsedSec: seconds, roundNumber }), { ...f.view, time });
    expect(show(9.4).shots).toBe(1);
    expect(show(9.41,8,4.5).shots).toBe(0);
    expect(show(9.42,8,4.6).shots).toBe(0);
    expect(show(9.39)).toMatchObject({ shots:0, recentEffects:0 });
    expect(show(9.4).shots).toBe(1);
    expect(show(9.4,9).shots).toBe(1);
    expect(f.module.update(frame({ tracers, replayRevision: 1, roundElapsedSec: 9.9 }),
      { ...f.view, frozen:true }).shots).toBe(0);
    f.module.dispose();
  });

  it('真枪线不补造落点；金闪必须有真实非零伤害与爆头字段，并正常释放', () => {
    const f = fixture();
    const shot = {
      id:'shot-3', from:{x:410,y:500}, to:{x:451,y:500}, headshot:true,
      createdAtMs:0, createdAtRoundSec:9.39,
    };
    expect(recordedEffectAge({createdAtMs: 910},0,1000)).toBe(.09);
    expect(recordedEffectAge({createdAtMs: 1100},0,1000)).toBe(Infinity);
    expect(recordedEffectAge(shot,9.38,1000)).toBe(Infinity);
    const first = frame({ tracers:[shot], damagePopups:[
      { id:'counterfeit', position:shot.to, headshot:true, amount:0, createdAtMs:0, createdAtRoundSec:9.39 },
    ] });
    expect(f.module.update(first,f.view)).toMatchObject({ shots:1, impacts:0 });
    expect(f.scene.getObjectByName('holo-pro-headshot')).toBeUndefined();
    const next = frame({ ...first, damagePopups:[
      { id:'body', position:{x:460,y:500}, headshot:false, amount:30, createdAtMs:0, createdAtRoundSec:9.39 },
      { id:'head', position:{x:466,y:500}, headshot:true, amount:160, createdAtMs:0, createdAtRoundSec:9.39 },
    ] });
    expect(f.module.update(next,{...f.view, time:4.04})).toMatchObject({ shots:1, impacts:2 });
    expect(f.scene.getObjectByName('holo-pro-impact')).toBeTruthy();
    const gold=f.scene.getObjectByName('holo-pro-headshot');
    expect(gold).toBeTruthy();
    const released=vi.fn();
    gold.children[0].geometry.addEventListener('dispose',released);
    expect(f.module.update(next,{...f.view,time:4.9,changed:false})).toMatchObject({shots:0,impacts:0});
    expect(released).toHaveBeenCalledTimes(1);
    const outside = new T.Group();
    f.scene.add(outside);
    f.module.dispose();
    f.module.dispose();
    expect(f.scene.children).toEqual([outside]);
    expect(f.labelLayer.children).toHaveLength(0);
  });
});
