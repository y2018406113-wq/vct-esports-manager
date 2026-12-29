import type { Graphics } from 'pixi.js';
import { WEAPONS_BY_ID } from '../../data';
import { armedUltimate, ultFor } from '../../engine/ProAbilities';
import type { ActiveUtilityInstance, LivePlayerState, Point2D } from '../../types';
import type { WeaponTracerEvent } from './TacticalMap';

const ULT_STYLE = {
  'jett-bladestorm':   { color: 0xaeeeff, light: 0xffffff, edge: 3.2, pattern: 'blade' },
  'neon-overdrive':    { color: 0x52a7ff, light: 0xc2fff3, edge: 3.0, pattern: 'arc' },
  'chamber-tourdeforce': { color: 0xffbb5f, light: 0xfff2d1, edge: 5.0, pattern: 'sniper' },
  'raze-showstopper':  { color: 0xff6650, light: 0xffdb86, edge: 4.2, pattern: 'blast' },
} as const;

const GUN_STYLE = {
  rifle:  { color: 0xffb574, light: 0xfff5dc, edge: 2.8, pattern: 'rifle' },
  smg:    { color: 0x47dbc7, light: 0xdcfff4, edge: 2.5, pattern: 'smg' },
  sniper: { color: 0xb4a5ff, light: 0xf5eeff, edge: 4.2, pattern: 'sniper' },
  base:   { color: 0xa5b0c5, light: 0xf5f7fb, edge: 1.8, pattern: 'base' },
} as const;

export function tracerStyle(weaponId: string | undefined) {
  const skill = weaponId && Object.prototype.hasOwnProperty.call(ULT_STYLE, weaponId)
    ? ULT_STYLE[weaponId as keyof typeof ULT_STYLE] : undefined;
  if (skill) return skill;
  const category = weaponId && WEAPONS_BY_ID[weaponId]?.category;
  if (category === 'Rifle') return GUN_STYLE.rifle;
  if (category === 'SMG') return GUN_STYLE.smg;
  if (category === 'Sniper') return GUN_STYLE.sniper;
  return GUN_STYLE.base;
}

export function impactKind(tracer: Pick<WeaponTracerEvent, 'hit' | 'headshot'>) {
  return tracer.hit === true ? (tracer.headshot === true ? 'headshot' : 'hit') : 'none';
}

function arc(g: Graphics, x: number, y: number, r: number, start: number, end: number) {
  return g.moveTo(x + r * Math.cos(start), y + r * Math.sin(start)).arc(x, y, r, start, end);
}

export function drawTracer(g: Graphics, event: WeaponTracerEvent, ageMs: number): boolean {
  const life = (event.durationMs ?? 220);
  if (ageMs < 0 || ageMs >= life) return false;
  const fraction = ageMs / life;
  const alpha = 1 - fraction;
  const { x, y } = event.from;
  const dx = event.to.x - x;
  const dy = event.to.y - y;
  const len = Math.max(1, Math.hypot(dx, dy));
  const nx = -dy / len;
  const ny = dx / len;
  const style = tracerStyle(event.weaponId);
  // 未命中的线在目标前衰减，不在选手身上伪造命中火花。
  const end = event.hit === true ? 1 : 0.92;
  const line = (from: number, to: number, offset = 0) =>
    g.moveTo(x + dx * from + nx * offset, y + dy * from + ny * offset)
      .lineTo(x + dx * to + nx * offset, y + dy * to + ny * offset);
  line(0, end).stroke({ width: style.edge * 2.5, color: style.color, alpha: alpha * 0.29, cap: 'round' });

  if (style.pattern === 'smg') {
    for (let t = 0; t < end; t += 0.18) line(t, Math.min(end, t + 0.095));
    g.stroke({ width: style.edge, color: style.light, alpha, cap: 'round' });
  } else if (style.pattern === 'arc') {
    g.moveTo(x, y).lineTo(x + dx * 0.25 + nx * 3, y + dy * 0.25 + ny * 3)
      .lineTo(x + dx * 0.52 - nx * 4, y + dy * 0.52 - ny * 4)
      .lineTo(x + dx * 0.76 + nx * 2, y + dy * 0.76 + ny * 2)
      .lineTo(x + dx * end, y + dy * end)
      .stroke({ width: style.edge, color: style.light, alpha });
  } else {
    if (style.pattern === 'sniper' || style.pattern === 'blade') {
      line(0.04, end * 0.94, style.pattern === 'sniper' ? 4 : 2)
        .stroke({ width: 1.2, color: style.color, alpha: alpha * 0.78 });
    }
    line(0, end).stroke({ width: style.edge * 0.78, color: style.light, alpha, cap: 'round' });
  }
  g.circle(x, y, 2.6 + style.edge * alpha).fill({ color: style.light, alpha: alpha * 0.72 });

  const impact = impactKind(event);
  if (impact !== 'none') {
    const head = impact === 'headshot';
    const { x: tx, y: ty } = event.to;
    const base = Math.atan2(dy, dx);
    const radius = (head ? 13 : 4) + fraction * 18;
    const color = head ? 0xffdf88 : style.light;
    for (let i = 0; i < (head ? 8 : 5); i++) {
      const angle = base + i * 2.39996;
      const r = radius * (0.65 + (i % 3) * 0.16);
      g.moveTo(tx + Math.cos(angle) * r * 0.5, ty + Math.sin(angle) * r * 0.5)
        .lineTo(tx + Math.cos(angle) * r, ty + Math.sin(angle) * r);
    }
    g.stroke({ width: head ? 2.3 : 1.8, color, alpha, cap: 'round' });
    if (head) {
      g.circle(tx, ty, radius + 5).stroke({ color, width: 2.4, alpha: alpha * 0.92 });
      g.circle(tx, ty, radius + 9).stroke({ color: 0xff845e, width: 1.1, alpha: alpha * 0.55 });
    }
  }
  return true;
}

export function durationRatio(util: Pick<ActiveUtilityInstance, 'remainingSec' | 'totalSec'>): number {
  return Math.max(0, Math.min(1, util.remainingSec / Math.max(0.01, util.totalSec)));
}

export function drawSmoke(g: Graphics, util: ActiveUtilityInstance, clock: number, quiet=false) {
  const { x, y } = util.position;
  const r = util.radius;
  const tint = util.agentId === 'omen' ? 0xb6a1fb : 0xa8dff1;
  const cycle = clock * 0.6 + util.totalSec;
  g.circle(x, y, r).fill({ color: 0x334258, alpha: quiet ? .44 : .66 });
  for (let i = 0; i < 4; i++) {
    const a = i * (Math.PI / 2) + cycle;
    g.circle(x + Math.cos(a) * r * 0.27, y + Math.sin(a) * r * 0.22, r * (0.58 + 0.07 * (i % 2)))
      .fill({ color: tint, alpha: 0.16 + 0.035 * (i % 2) });
  }
  g.circle(x, y, r * 0.79).fill({ color: 0x182039, alpha: quiet ? .25 : .4 });
  g.circle(x, y, r + 3).stroke({ color: 0x0c1526, width: 5, alpha: 0.86 });
  g.circle(x, y, r + 3).stroke({ color: tint, width: 1.3, alpha: 0.35 });
  const ratio = durationRatio(util);
  const color = util.remainingSec < 2 ? 0xffbd8b : 0x83e5ff;
  arc(g, x, y, r + 3, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * ratio)
    .stroke({ color, width: 3.1, alpha: 0.96 });
}

export function drawFlash(g: Graphics, pos: Point2D, radius: number, ratio: number) {
  const r = radius * (0.26 + (1 - ratio) * 0.89);
  g.circle(pos.x, pos.y, r).fill({ color: 0xffefae, alpha: 0.12 * ratio })
    .stroke({ color: 0xffe896, width: 3, alpha: 0.85 * ratio })
    .circle(pos.x, pos.y, r * 0.7).stroke({ color: 0xfffcf6, width: 1.6, alpha: 0.7 * ratio });
  for (let i = 0; i < 8; i++) {
    const a = (Math.PI / 4) * i;
    g.moveTo(pos.x + Math.cos(a) * r * 0.19, pos.y + Math.sin(a) * r * 0.19)
      .lineTo(pos.x + Math.cos(a) * r * 0.53, pos.y + Math.sin(a) * r * 0.53);
  }
  g.stroke({ color: 0xffffe7, width: 2.1, alpha: ratio, cap: 'round' });
}

export function drawHazard(g: Graphics, util: ActiveUtilityInstance, clock: number) {
  const { x, y } = util.position;
  const r = util.radius;
  const warning = util.utilityType === 'blast-warning';
  const blast = util.utilityType === 'blast';
  const fire = 0xff665e;
  const ratio = durationRatio(util);
  g.circle(x, y, r).fill({ color: 0xc62b36, alpha: warning ? 0.19 : 0.23 })
    .stroke({ color: fire, width: blast ? 4 : 2, alpha: 0.85 });
  const dashes = 12;
  for (let i = 0; i < dashes; i++) {
    const start = i * Math.PI * 2 / dashes;
    arc(g, x, y, r + 4, start, start + 0.22).stroke({ color: 0xffa392, width: 2, alpha: 0.8 });
  }
  const interior = warning ? 1 - ratio : blast ? 1 - ratio : 0.63 + 0.14 * Math.sin(clock * 13);
  g.circle(x, y, Math.max(1, r * interior))
    .stroke({ color: 0xffc27c, width: blast ? 3.3 : 1.6, alpha: blast ? ratio : 0.65 });
}

export function drawBlindBadge(g: Graphics) {
  g.circle(13, -15, 7.8).fill({ color: 0x1d1728, alpha: 0.98 })
    .stroke({ color: 0xfde68a, width: 1.6 });
  g.ellipse(13, -15, 4.0, 2.1).stroke({ color: 0xfff6cf, width: 1.1 });
  g.moveTo(9, -19).lineTo(17, -11).stroke({ color: 0xfff6cf, width: 1.5 });
}

export function drawPowerEdge(
  g: Graphics, player: LivePlayerState, clock: number, blastPrimed: boolean,
) {
  const id = blastPrimed ? 'raze-showstopper' : armedUltimate(player) && ultFor(player.agentId)?.id;
  const style = id && ULT_STYLE[id as keyof typeof ULT_STYLE];
  if (!style) return;
  const phase = clock * (style.pattern === 'arc' ? 4.3 : 1.7);
  const radius = 23;
  g.circle(0, 0, radius + 1).stroke({ color: style.color, width: 5, alpha: 0.19 });
  const count = style.pattern === 'blade' || style.pattern === 'blast' ? 3 : 2;
  for (let i = 0; i < count; i++) {
    const a = phase + i * Math.PI * 2 / count;
    arc(g, 0, 0, radius, a, a + (style.pattern === 'sniper' ? 1.5 : 0.86))
      .stroke({ color: style.light, width: 2.5, alpha: 0.92 });
  }
}
