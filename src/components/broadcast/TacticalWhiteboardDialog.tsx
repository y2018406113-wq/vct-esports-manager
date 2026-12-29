import { useId, useMemo, useRef, useState } from 'react';
import { surfacePoint, useMapPointer } from '../canvas/mapPointer';
import { ArrowRight, BookMarked, Cloud, Crosshair, Route, ScanLine, Trash2, Undo2, Zap } from 'lucide-react';
import { AGENTS_BY_ID } from '../../data';
import {
  adaptWhiteboardPlaybook, resolveWhiteboardOrder, WHITEBOARD_HOLD_SEC, WHITEBOARD_LEGS,
  whiteboardAbilities, whiteboardAbilityKind, whiteboardPlaybooks, type WhiteboardState,
} from '../../engine/TacticalWhiteboard';
import { distance } from '../../engine/Navigation';
import type { Point2D, TacticalMapData, TacticalPlaybook, WhiteboardOrder, WhiteboardPlan, WhiteboardSlot } from '../../types';
import { MatchdayDialog } from './MatchdayDialog';
import './TacticalWhiteboardDialog.css';

const colors = ['#62f2cd', '#8abbff', '#ffbe74', '#c8aaff', '#f9a1b9'];
const formatPoint = (p: Point2D) => Math.round(p.x) + ', ' + Math.round(p.y);
const utility = {
  smoke: { name: '烟', icon: Cloud, color: '#74d7ff' },
  flash: { name: '闪', icon: Zap, color: '#ffce73' },
  recon: { name: '探', icon: ScanLine, color: '#d1b7ff' },
};
type Tool = 'route' | 'watch' | WhiteboardSlot;

interface Props {
  board: WhiteboardState;
  map: TacticalMapData;
  initialPlayerId?: string;
  playbooks: TacticalPlaybook[];
  onSave: (plan: Omit<TacticalPlaybook, 'id'> & { id?: string }) => TacticalPlaybook;
  onApply: (plan: WhiteboardPlan) => string | null;
  onDismiss: () => void;
}

export function TacticalWhiteboardDialog({ board, map, initialPlayerId, playbooks, onSave, onApply, onDismiss }: Props) {
  const [selected, setSelected] = useState(board.players.some(p => p.playerId === initialPlayerId)
    ? initialPlayerId! : board.players[0]!.playerId);
  const [orders, setOrders] = useState(board.orders);
  const [history, setHistory] = useState<WhiteboardOrder[][]>([]);
  const [tool, setTool] = useState<Tool>('route');
  const [after, setAfter] = useState(0);
  const [snap, setSnap] = useState(true);
  const [cursor, setCursor] = useState<Point2D | null>(null);
  const [name, setName] = useState('');
  const [notice, setNotice] = useState('');
  const svgId = useId();
  const trace = useRef<SVGPathElement | null>(null);
  const playerIndex = board.players.findIndex(p => p.playerId === selected);
  const player = board.players[playerIndex]!;
  const order: WhiteboardOrder = orders.find(o => o.playerId === selected) ??
    { playerId: selected, agentId: player.agentId, route: [], marks: [] };
  const saved = whiteboardPlaybooks(playbooks, board);
  const editing = saved.find(p => p.name === name.trim());
  const abilities = whiteboardAbilities(player.agentId);
  const ability = abilities.find(a => a.slot === tool);
  const afterLeg = Math.min(after, order.route.length);
  const side = board.attacking ? '进攻' : '防守';
  const compiled = useMemo(() => board.players.map(p => {
    const entry = orders.find(o => o.playerId === p.playerId);
    return entry ? resolveWhiteboardOrder(map, board.attacking, p, entry) : null;
  }), [board, map, orders]);
  const selectedPlan = compiled[playerIndex];

  function edit(next: WhiteboardOrder[], message = '', remember = true) {
    const { mapId, attacking, roundNumber } = board;
    const error = onApply({ mapId, attacking, roundNumber, orders: next });
    if (error) {
      setNotice(error);
      return false;
    }
    if (remember) setHistory([...history.slice(-39), orders]);
    setOrders(next);
    setNotice(message);
    return true;
  }

  function select(playerId: string) {
    setSelected(playerId);
    setTool('route');
    setCursor(null);
    setNotice('');
  }

  function mark(point: Point2D) {
    let next: WhiteboardOrder;
    if (tool === 'route') {
      if (order.route.length >= WHITEBOARD_LEGS) return setNotice('最多 3 段。可撤销，或清空该选手的指令重画。');
      next = { ...order, route: [...order.route, point] };
    } else if (tool === 'watch') {
      next = { ...order, watch: point };
    } else {
      next = { ...order, marks: [...order.marks, { slot: tool, point, snap, after: afterLeg }] };
    }
    if (edit([...orders.filter(o => o.playerId !== selected), next])) {
      setCursor(point);
      if (tool === 'route') setAfter(next.route.length);
    }
  }

  const gesture = useMapPointer<SVGSVGElement>({
    scope: [map.id, board.roundNumber, selected, board.attacking, tool].join(':'),
    project: box => (x, y) => surfacePoint(box, x, y, map.coordinateSpace),
    preview: point => {
      // This is a sketch only. Resolve the real, walkable leg once on release.
      const from = order.route.at(-1) ?? player.position;
      trace.current?.setAttribute('d', point ? 'M' + from.x + ' ' + from.y + 'L' + point.x + ' ' + point.y : '');
    },
    commit: (point, _start, moved, startTarget) => {
      const id = startTarget instanceof Element ? startTarget.closest<SVGGElement>('[data-pick-player]')?.dataset.pickPlayer : undefined;
      if (!moved && id) select(id);
      else mark(point);
    },
  });

  function save() {
    const clean = name.trim();
    if (!clean || !orders.length) return;
    onSave({
      id: editing?.id, createdAt: editing?.createdAt, name: clean,
      mapId: map.id, side: board.attacking ? 'Attack' : 'Defense',
      description: '战术画板 · ' + orders.length + ' 位选手', waypoints: [],
      preferredAgents: [...new Set(orders.map(o => o.agentId))], whiteboard: orders,
    });
    setNotice('「' + clean + '」已加入本图' + side + '的绝活战术本。');
  }

  function load(preset: TacticalPlaybook) {
    const match = adaptWhiteboardPlaybook(preset, board);
    if (!match) return setNotice('当前阵容无法套用该预案。');
    if (edit(match.orders, '已套用「' + preset.name + '」' +
        (match.skipped.length ? '，略过' + match.skipped.join('、') : '。'))) setName(preset.name);
  }

  return (
    <MatchdayDialog label="战术画板" testId="tactical-whiteboard" onDismiss={onDismiss}>
      <div className="wb-sheet">
        <header className="wb-header">
          <div>
            <span className="wb-kicker">MATCH OPS <b> / </b> {board.next ? '战术暂停' : '开局准备'}</span>
            <h2>战术画板</h2>
            <p>{board.next ? '只为下一回合排练，当前战局不会改变。' : '保存到本回合，屏障降下后执行。'}</p>
            {board.attacking && <p>安全打进目标包点后自动下包，建议在目标包区内留个路线落点。</p>}
          </div>
          <div className="wb-header-right">
            <span className="wb-round"><b>R{String(board.roundNumber).padStart(2, '0')}</b> {map.nameZh} · {side}</span>
            <button type="button" className="wb-done" data-testid="whiteboard-done" onClick={onDismiss}>完成 <ArrowRight/></button>
          </div>
        </header>
        <div className="wb-body">
          <section className="wb-field" aria-label="地图沙盘">
            <div className="wb-field-top"><span>指令沙盘 / 2D</span><span>{player.handle} · {order.route.length}/3 段</span></div>
            <svg className="wb-map" viewBox={`0 0 ${map.coordinateSpace} ${map.coordinateSpace}`} tabIndex={0}
              aria-label="战术地图。拖动或点选落点，或用方向键移动光标、回车标记。" role="img"
              data-testid="whiteboard-map" {...gesture}
              onKeyDown={event => {
                const direction: Record<string, [number, number]> = {
                  ArrowLeft: [-8, 0], ArrowRight: [8, 0], ArrowUp: [0, -8], ArrowDown: [0, 8],
                };
                const at = cursor ?? player.position;
                if (event.key === 'Enter') {
                  event.preventDefault();
                  mark(at);
                } else if (direction[event.key]) {
                  event.preventDefault();
                  const [dx, dy] = direction[event.key]!;
                  const clamp = (n: number) => Math.max(0, Math.min(map.coordinateSpace, n));
                  setCursor({ x: clamp(at.x + dx), y: clamp(at.y + dy) });
                }
              }}>
              <defs>{colors.map((color, i) => <marker key={i} id={svgId + i} markerWidth="4" markerHeight="4"
                refX="3.5" refY="2" orient="auto">
                <path d="M0 0L4 2 0 4Z" fill={color}/>
              </marker>)}</defs>
              <image href={import.meta.env.BASE_URL + map.assetPath.slice(1)} width={map.coordinateSpace}
                height={map.coordinateSpace} opacity=".8"/>
              {map.siteZones.map(site => <text key={site.site} className="wb-site" x={site.center.x} y={site.center.y}>
                {site.site}
              </text>)}
              {compiled.map((plan, i) => plan && typeof plan !== 'string' && (
                <g key={plan.order.playerId} pointerEvents="none" opacity={i === playerIndex ? 1 : .65}>
                  {plan.legs.map((leg, j) =>
                    <polyline key={j} points={leg.map(p => p.x + ',' + p.y).join(' ')} data-testid="whiteboard-leg"
                      fill="none" stroke={colors[i]} strokeWidth={i === playerIndex ? 8 : 6}
                      strokeLinejoin="round" strokeLinecap="round" markerEnd={'url(#' + svgId + i + ')'}/>)}
                  {plan.order.watch && (() => {
                    const end = plan.order.route.at(-1) ?? board.players[i]!.position;
                    const watch = plan.order.watch!;
                    const angle = Math.atan2(watch.y - end.y, watch.x - end.x) * 180 / Math.PI;
                    return <g data-testid="whiteboard-sector" transform={`translate(${end.x} ${end.y}) rotate(${angle})`}>
                      <path d="M0 0 L121 -41 A128 128 0 0 1 121 41Z" fill={colors[i]} fillOpacity=".24" stroke={colors[i]} strokeWidth="3"/>
                    </g>;
                  })()}
                  {plan.marks.map((item, j) => {
                    const { color, name: symbol } = utility[whiteboardAbilityKind(item.ability)];
                    return <g key={j} data-testid="whiteboard-mark" data-slot={item.slot} data-after={item.after}
                      data-manual={formatPoint(item.point)} data-landing={formatPoint(item.target)} data-anchor={item.anchor?.id}>
                      {distance(item.point, item.target) > .01 && <>
                        <line x1={item.point.x} y1={item.point.y} x2={item.target.x} y2={item.target.y}
                          stroke={color} strokeWidth="3" strokeDasharray="5 5"/>
                        <circle cx={item.point.x} cy={item.point.y} r="5" fill="none" stroke={color} strokeWidth="3"/>
                      </>}
                      <circle cx={item.target.x} cy={item.target.y} r="27" className="wb-utility-dot" stroke={color}/>
                      <text className="wb-utility-symbol" x={item.target.x} y={item.target.y} fill={color}>{symbol}</text>
                    </g>;
                  })}
                </g>
              ))}
              {board.players.map((p, i) => {
                const overlaps = board.players.slice(0, i).filter(other => distance(other.position, p.position) < 34).length;
                return <g key={p.playerId} transform={`translate(${p.position.x} ${p.position.y})`}
                  data-testid={'whiteboard-map-player-' + p.playerId} className="wb-map-player"
                  aria-label={p.handle} data-pick-player={p.playerId}>
                  {overlaps > 0 && <line x2={overlaps * 38} stroke={colors[i]} strokeWidth="3"/>}
                  <circle cx={overlaps * 38} r="21" fill={p.playerId === selected ? colors[i] : '#0a1421'}
                    stroke={colors[i]} strokeWidth={p.playerId === selected ? 6 : 3}/>
                  <text x={overlaps * 38} className="wb-map-number" fill={p.playerId === selected ? '#061719' : colors[i]}>
                    {i + 1}
                  </text>
                </g>;
              })}
              <path ref={trace} d="" data-testid="whiteboard-drag-preview" fill="none" stroke={colors[playerIndex]}
                strokeWidth="5" strokeDasharray="12 7" strokeOpacity=".8" pointerEvents="none"/>
              {cursor && <circle className="wb-cursor" cx={cursor.x} cy={cursor.y} r="18" pointerEvents="none"/>}
            </svg>
            <div className="wb-field-foot">
              <span>{tool === 'route' ? '拖线或点选落点，遇墙自动绕行。'
                : tool === 'watch' ? '点终点要看的方向，架枪 ' + WHITEBOARD_HOLD_SEC + ' 秒。'
                  : '点技能落点；小圈为手绘点，大标为实际落点。'}</span>
              <span>{cursor ? formatPoint(cursor) : '1000 × 1000'}</span>
            </div>
          </section>
          <aside className="wb-controls">
            <section>
              <h3><b>01</b> 选择选手</h3>
              <div className="wb-roster" role="group" aria-label="我方选手">{board.players.map((p, i) => {
                const plan = orders.find(o => o.playerId === p.playerId);
                return <button key={p.playerId} type="button" data-testid={'whiteboard-player-' + p.playerId}
                  aria-pressed={p.playerId === selected} onClick={() => select(p.playerId)}>
                  <b style={{ color: colors[i] }}>{i + 1}</b>
                  <span><strong>{p.handle}</strong><small>{AGENTS_BY_ID[p.agentId]?.nameZh ?? p.agentId}</small></span>
                  <small>{plan ? [plan.route.length ? plan.route.length + ' 段' : '', plan.marks.length ? plan.marks.length + ' 道具' : '',
                    plan.watch ? '架枪' : ''].filter(Boolean).join(' · ') : 'AI'}</small>
                </button>;
              })}</div>
            </section>
            <section>
              <h3><b>02</b> 绘制指令</h3>
              <div className="wb-tools" role="group" aria-label="画板工具">
                <button type="button" aria-pressed={tool === 'route'} data-testid="whiteboard-tool-route"
                  onClick={() => setTool('route')}><Route/>路线</button>
                <button type="button" aria-pressed={tool === 'watch'} data-testid="whiteboard-tool-watch"
                  onClick={() => setTool('watch')}><Crosshair/>架枪</button>
                {abilities.map(ab => {
                  const badge = utility[whiteboardAbilityKind(ab)];
                  return <button key={ab.slot} type="button" aria-pressed={tool === ab.slot} data-testid={'whiteboard-tool-' + ab.slot}
                    title={ab.nameZh} onClick={() => { setTool(ab.slot); setAfter(order.route.length); }}>
                    <badge.icon style={{ color: badge.color }}/>{badge.name} {ab.slot}
                  </button>;
                })}
              </div>
              {!!order.route.length && <div className="wb-marker-tools">
                <p>同步拉出 · 等队友最多 3.5 秒</p>
                {order.route.map((_,i) => <label key={i} className="wb-snap">
                  <input type="checkbox" data-testid={'whiteboard-sync-'+(i+1)} checked={order.sync?.includes(i+1) ?? false}
                    onChange={e=>{
                      const sync = new Set(order.sync);
                      if (e.target.checked) sync.add(i+1); else sync.delete(i+1);
                      edit(orders.map(o=>o===order ? {...o,sync:[...sync].sort((a,b)=>a-b)} : o));
                    }}/>第 {i+1} 段同步
                </label>)}
              </div>}
              {ability && <div className="wb-marker-tools">
                <p>{ability.nameZh} · {board.next ? '按下一回合库存结算'
                  : '现有 ' + (player.utilityCharges?.[ability.slot] ?? 0) + ' · 已标 ' +
                    order.marks.filter(m => m.slot === ability.slot).length + ' · 缺额不施放'}</p>
                {!board.next && !player.utilityCharges?.[ability.slot] && <p>可在「教练接管」购买该技能。</p>}
                <label>释放时机
                  <select value={afterLeg} data-testid="whiteboard-release" onChange={e => setAfter(Number(e.target.value))}>
                    {Array.from({ length: order.route.length + 1 }, (_, index) =>
                      <option key={index} value={index}>{index ? '到达第 ' + index + ' 段后' : '开局立即'}</option>)}
                  </select>
                </label>
                <label className="wb-snap"><input type="checkbox" checked={snap} onChange={e => setSnap(e.target.checked)}/>吸附标准点</label>
              </div>}
              {selectedPlan && typeof selectedPlan !== 'string' && selectedPlan.marks.length > 0 && (
                <ul className="wb-landings">
                  {selectedPlan.marks.map((m, i) => <li key={i}>
                    <span>{m.ability.nameZh} · {m.after ? '第 ' + m.after + ' 段后' : '开局'}</span>
                    <small>{m.anchor ? '吸附 ' + m.anchor.name + ' · 原点 ' + formatPoint(m.point) : '手绘 ' + formatPoint(m.point)}</small>
                  </li>)}
                </ul>
              )}
              <div className="wb-tools wb-actions">
                <button type="button" data-testid="whiteboard-undo" disabled={!history.length} onClick={() => {
                  if (edit(history.at(-1)!, '已撤销。', false)) setHistory(history.slice(0, -1));
                }}><Undo2/>撤销</button>
                <button type="button" disabled={!orders.some(o => o.playerId === selected)}
                  onClick={() => edit(orders.filter(o => o.playerId !== selected), '已清空该选手。')}>清空该选手</button>
                <button type="button" data-testid="whiteboard-clear" disabled={!orders.length} onClick={() => edit([], '已清空全队画板。')}>
                  <Trash2/>清空全队
                </button>
              </div>
            </section>
            <section>
              <h3><b><BookMarked/></b> 绝活战术本 <small>仅本图 · {side}</small></h3>
              <div className="wb-save">
                <input aria-label="战术名称" data-testid="whiteboard-name" value={name} maxLength={28}
                  placeholder="给这套战术起个名字" onChange={e => setName(e.target.value)}/>
                <button type="button" data-testid="whiteboard-save" disabled={!name.trim() || !orders.length}
                  onClick={save}>{editing ? '更新' : '保存'}</button>
              </div>
              {saved.length > 0 && <ul className="wb-presets">{saved.map(p => <li key={p.id}>
                <span>{p.name}</span><button type="button" data-testid="whiteboard-load"
                  aria-label={'套用 ' + p.name} onClick={() => load(p)}>套用 <ArrowRight/></button>
              </li>)}</ul>}
            </section>
          </aside>
        </div>
        <footer className="wb-footer">
          <p role="status">{notice || (board.next ? '开局按实际站位寻路；技能库存不足时跳过该标记。'
            : '遇敌先自卫，脱离后接回路线。下包后或回合临近结束时交还 AI。')}</p>
          <span>{orders.length ? orders.length + ' 人已布置' : '等待指令'}</span>
        </footer>
      </div>
    </MatchdayDialog>
  );
}
