import { lazy, Suspense, useCallback, useMemo, useRef, useState } from 'react';
import { formationOrders, openingRegion, storeHalfOpening, type OpeningPreset } from '../../engine/OpeningSetup';
import { surfacePoint, useMapPointer } from '../canvas/mapPointer';
import { Crosshair, MapPin, RotateCcw } from 'lucide-react';
import { AGENTS_BY_ID, WEAPONS } from '../../data';
import {
  BUY_SLOTS, OPENING_HOLD_SEC, loadoutFrom, manualOperatorOrdersFit, quoteBuy, quoteTeam,
  validateOpening, type CoachBoard,
} from '../../engine/CoachControl';
import { HEAVY_ARMOR_COST, LIGHT_ARMOR_COST } from '../../engine/EconomyManager';
import { findNearestCallout } from '../../engine/Navigation';
import type { ArmorTier, CoachLoadout, CoachOrder, CoachPlan, CoachPose, Point2D, TacticalMapData } from '../../types';
import { MatchdayDialog } from './MatchdayDialog';
import './CoachControlDialog.css';

interface Props {
  privateSession?: boolean;
  board: CoachBoard;
  map: TacticalMapData;
  teamId: string;
  initialPlayerId?: string;
  setupOnly?: boolean;
  halfKey?: string;
  onApply: (plan: CoachPlan) => boolean;
  onDismiss: () => void;
}

export const openingPresetKey = (teamId: string, board: CoachBoard) =>
  ['coach-opening-v1', teamId, board.mapId, board.attacking ? 'attack' : 'defense'].join(':');

const OpeningSetupHolo=lazy(()=>import('./OpeningSetupHolo'));
export function CoachControlDialog({ privateSession, board, map, teamId, initialPlayerId, setupOnly=false, halfKey, onApply, onDismiss }: Props) {
  const [setupView,setSetupView]=useState(setupOnly);
  const [mapView,setMapView]=useState<'2d'|'holo'>('2d');
  const holoUnavailable=useCallback(()=>setMapView('2d'),[]);
  const [selected, select] = useState(initialPlayerId ?? board.players[0]!.playerId);
  const [orders, setOrders] = useState(board.orders);
  const [aim, setAim] = useState(false);
  const ghost = useRef<SVGGElement | null>(null);
  const [notice, setNotice] = useState('');
  const player = board.players.find(p => p.playerId === selected) ?? board.players[0]!;
  const { playerId, agentId, stock } = player;
  const agent = AGENTS_BY_ID[agentId]!;
  const active = orders.find(o => o.playerId === playerId);
  const ledger = useMemo(() => quoteTeam(board, orders) ?? quoteTeam(board, [])!, [board, orders]);
  const detail = ledger.get(playerId)!;
  const buy = useMemo(() => active?.buy ?? loadoutFrom(detail), [active?.buy, detail]);
  const teammates = useMemo(() => board.players.filter(p => p.playerId !== playerId), [board, playerId]);
  const funded = useMemo(() => {
    const otherOrders = orders.filter(o => o.playerId !== playerId);
    return teammates.map(p => {
      const choices = WEAPONS.flatMap(w => {
        if (w.category === 'Sidearm' || w.id === stock.weaponId) return [];
        const gift = { ...buy, primaryWeaponId: w.id, primaryPayerId: p.playerId };
        const next = quoteTeam(board, [...otherOrders, { playerId, agentId, buy: gift }]);
        return next ? [{ weapon: w, gift, left: next.get(p.playerId)!.creditsRemaining }] : [];
      });
      return { player: p, choices };
    }).filter(group => group.choices.length);
  }, [board, orders, playerId, agentId, stock.weaponId, buy, teammates]);
  const recipients = teammates.filter(p => ledger.get(p.playerId)?.primaryPayerId === playerId);
  const pose = active?.pose ?? player.autoPose;
  const region=useMemo(()=>openingRegion(map,board.attacking),[map,board.attacking]);
  const area=region.contains;
  const mask=region.path;
  const key = openingPresetKey(teamId, board);
  const side = board.attacking ? '进攻' : '防守';
  const forRound = board.next ? '下回合预案' : '本回合';
  const { x, y } = pose.position;
  const markers = board.players.map((p, i) => ({
    i, id: p.playerId, chosen: p.playerId === playerId,
    pos: orders.find(o => o.playerId === p.playerId)?.pose ?? p.autoPose,
  }));
  const longA = map.navNodes.find(n => n.zone === 'A' && /^(A (大道|长道|长廊|大门)|A大)$/.test(n.calloutZh));

  function apply(next: CoachOrder[], message = '') {
    const { mapId, roundNumber, attacking } = board;
    if (!manualOperatorOrdersFit(board, next)) {
      setNotice('超出本回合的冥驹购买名额。已保下的冥驹优先占名额；双狙只开放给两名高熟练狙击手。');
      return;
    }
    if (!onApply({ mapId, roundNumber, attacking, orders: next })) {
      setNotice('方案未生效，请检查本人及发枪队友余额、站位或当前回合。');
      return;
    }
    setOrders(next);
    setNotice(message);
  }

  function edit(nextBuy?: CoachLoadout, nextPose?: CoachPose) {
    const next = orders.filter(o => o.playerId !== playerId);
    if (nextBuy || nextPose) next.push({ playerId, agentId, buy: nextBuy, pose: nextPose });
    apply(next);
  }

  function purchase(next: CoachLoadout) {
    const cost = quoteBuy(player, next);
    if (!cost) return setNotice('该配置不适用于当前选手。');
    if (cost.creditsRemaining < 0) return setNotice('还差 $' + (-cost.creditsRemaining) + '，可先清空购买再选。');
    edit(next, active?.pose);
  }

  function position(point: Point2D, facing = aim, id = playerId) {
    const row=board.players.find(p=>p.playerId===id);if(!row)return;
    const old=orders.find(o=>o.playerId===id);
    const current=old?.pose??row.autoPose;
    const target=facing?current.position:region.snap(point);
    if(!target)return setNotice('没有可用的合法站位。');
    if(facing&&Math.hypot(point.x-current.position.x,point.y-current.position.y)<1)return;
    const next=orders.filter(o=>o.playerId!==id);
    next.push({playerId:id,agentId:row.agentId,buy:old?.buy,pose:{
      position:target,facingRad:facing?Math.atan2(point.y-current.position.y,point.x-current.position.x):current.facingRad,
    }});
    select(id);
    apply(next,!facing&&!area(point)?'已吸附至最近合法站位':'');
  }
  function formation(preset:OpeningPreset) {
    const next=formationOrders(map,board.attacking,board.players,preset).map(o=>({...o,buy:orders.find(v=>v.playerId===o.playerId)?.buy}));
    apply(next,'阵型已应用，本回合生效。');
  }
  function saveHalf() {
    if(halfKey&&storeHalfOpening(halfKey,orders))setNotice('已设为本图本半场默认，后续买枪期自动应用站位。');
    else setNotice('无法保存本半场默认。');
  }
  function resetHalf() {
    if(halfKey)storeHalfOpening(halfKey,[]);
    apply(orders.filter(o=>o.buy).map(o=>({...o,pose:undefined})),'已恢复 AI 默认站位，配装保留。');
  }

  const gesture = useMapPointer<SVGSVGElement>({
    scope: [map.id, board.roundNumber, playerId, board.attacking, aim].join(':'),
    project: box => (x,y) => surfacePoint(box,Math.max(box.left,Math.min(box.left+box.width,x)),Math.max(box.top,Math.min(box.top+box.height,y)),1000),
    preview: aim ? undefined : point => {
      const g = ghost.current;
      if (!g) return;
      g.setAttribute('visibility', point ? 'visible' : 'hidden');
      if (point) {
        const snapped=region.snap(point);
        if(snapped)g.setAttribute('transform','translate('+snapped.x+' '+snapped.y+')');
        g.setAttribute('color','#62f2cd');
      }
    },
    commit: (point,_start,_moved,target) => {
      const id=target instanceof Element?target.closest('[data-player]')?.getAttribute('data-player'):null;
      position(point,aim,id??playerId);
    },
  });

  function save() {
    try {
      localStorage.setItem(key, JSON.stringify({ orders, mapId: map.id, attacking: board.attacking }));
      setNotice(map.nameZh + ' · ' + side + '预设已保存在本机，仅手动设置会复用。');
    } catch {
      setNotice('浏览器未能保存预设，本回合调整仍有效。');
    }
  }

  function load() {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return setNotice('这张图的' + side + '方还没有预设。');
      const saved = JSON.parse(raw);
      const check = saved?.mapId === map.id && saved.attacking === board.attacking &&
        validateOpening(map, board, saved.orders, true);
      if (!check || !check.orders.length) return setNotice('预设与当前阵容、预算或站位不匹配，未应用。');
      apply(check.orders, check.skipped.length ? '以下项目改用 AI：' + check.skipped.join('、') : '已套用本图' + side + '预设。');
    } catch {
      setNotice('无法读取预设，请重新保存。');
    }
  }

  return (
    <MatchdayDialog label="教练接管" testId="coach-control-dialog" onDismiss={onDismiss}>
      <div className="coach-sheet" data-setup={setupView}>
        <header>
          <div>
            <h2>{setupView?'开局站位':'教练接管'} <span>R{board.roundNumber} · {map.nameZh} · {side}</span></h2>
            <p>{forRound} · {board.next ? '不改当前战局，下一局按实际余额执行。' : '调整时已停表，未手改的选手仍由 AI 负责。'}</p>
          </div>
          <button type="button" className="coach-done" data-testid="coach-done" onClick={onDismiss}>完成</button>
        </header>
        <div className="coach-scroll">
          <div className="coach-tools">
            <button type="button" aria-pressed={setupView} onClick={()=>setSetupView(true)}>开局站位</button>
            <button type="button" aria-pressed={!setupView} onClick={()=>setSetupView(false)}>装备购买</button>
          </div>
          <div className="coach-roster" role="group" aria-label="我方选手">
            {board.players.map((p, i) => {
              const override = orders.find(o => o.playerId === p.playerId);
              const a=AGENTS_BY_ID[p.agentId];
              return (
                <button type="button" key={p.playerId} data-testid={'coach-player-' + p.playerId}
                  aria-pressed={playerId === p.playerId} onClick={() => { select(p.playerId); setNotice(''); }}>
                  <b>{i + 1} · {p.handle}</b>
                  <small>{a?.nameZh??p.agentId} · {override ? [override.buy && '配装', override.pose && '站位'].filter(Boolean).join(' + ') : 'AI 自动'}</small>
                </button>
              );
            })}
          </div>
          <div className="coach-columns">
            <section>
              <div className="coach-row">
                <h3>{player.handle} · {agent.nameZh}</h3>
                <button type="button" data-testid="coach-player-reset" disabled={!active} onClick={() => edit()}>交还 AI</button>
              </div>
              <div className="coach-account" aria-live="polite">
                <div>{board.unsettled ? '预算上限' : '回合初'}<b>${detail.startingCredits}</b></div>
                <div>{board.unsettled ? '预计花费' : '花费'}<b>${detail.creditsSpent}</b></div>
                <div>{board.unsettled ? '上限余量' : '剩余'}<b data-testid="coach-balance">${detail.creditsRemaining}</b></div>
              </div>
              {board.unsettled && <p>战局未结算，按无保枪预估。下回合余额或冥驹名额不足时，该配装改用自动。</p>}
              <p data-testid="coach-operator-policy">
                冥驹：本队上限 {board.operators.cap} 把，已保 {board.operators.saved.length} 把。
                {board.operators.saved.length > board.operators.cap ? '旧库存已超额，本轮保留原枪、不再购买。' :
                  board.operators.cap === 2 ? '双狙须由两名高熟练狙击手持有。' : ''}
              </p>
              <label>由队友发枪
                <select data-testid="coach-drop" disabled={!funded.length}
                  value={buy.primaryPayerId ? JSON.stringify([buy.primaryPayerId, buy.primaryWeaponId]) : ''}
                  onChange={e => {
                    if (!e.target.value) {
                      purchase({ ...buy, primaryWeaponId: null, primaryPayerId: undefined });
                      return;
                    }
                    const [id, weapon] = JSON.parse(e.target.value);
                    const choice = funded.find(g => g.player.playerId === id)?.choices.find(c => c.weapon.id === weapon);
                    if (choice) purchase(choice.gift);
                  }}>
                  <option value="">{buy.primaryPayerId ? '取消发枪 · 清空主武器' :
                    funded.length ? '自购 · 选择队友和主武器' : '暂无余额足够的队友'}</option>
                  {funded.map(({ player: giver, choices }) => (
                    <optgroup key={giver.playerId} label={giver.handle}>
                      {choices.map(({ weapon, left }) => (
                        <option key={weapon.id} value={JSON.stringify([giver.playerId, weapon.id])}>
                          {giver.handle} · {weapon.nameZh} ${weapon.cost} · 余 ${left}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </label>
              {recipients.map(p => <p key={p.playerId}>已为 {p.handle} 发枪：{WEAPONS.find(
                w => w.id === ledger.get(p.playerId)!.primaryWeaponId)?.nameZh}</p>)}
              {(['primary', 'sidearm'] as const).map(slot => {
                const primary = slot === 'primary';
                const kept = primary ? stock.weaponId : stock.sidearmId;
                return (
                  <label key={slot}>{primary ? '主武器' : '副武器'}
                    <select data-testid={'coach-' + slot} value={primary ? buy.primaryWeaponId ?? '' : buy.sidearmId}
                      onChange={e => purchase(primary ? { ...buy, primaryWeaponId: e.target.value || null,
                        primaryPayerId: !e.target.value || e.target.value === kept ? undefined : buy.primaryPayerId }
                        : { ...buy, sidearmId: e.target.value })}>
                      {primary && <option value="">无主武器</option>}
                      {WEAPONS.filter(w => (w.category !== 'Sidearm') === primary).map(w =>
                        <option key={w.id} value={w.id}>{w.nameZh} · {w.id === kept && w.cost ? '保留' : '$' + w.cost}
                          {w.reloadSec ? ' · ' + w.magazineSize + ' 发' : ''}{w.adsZoom ? ' · ' + w.adsZoom + '×' : ''}</option>
                      )}
                    </select>
                  </label>
                );
              })}
              <label>护甲
                <select data-testid="coach-armor" value={buy.keepArmor ? 'KEEP' : buy.armorTier}
                  onChange={e => {
                    const keep = e.target.value === 'KEEP';
                    purchase({ ...buy, keepArmor: keep, armorTier: keep ? (stock.armor >= 35 ? 'HEAVY' : 'LIGHT')
                      : e.target.value as ArmorTier });
                  }}>
                  {stock.armor > 0 && <option value="KEEP">保留原甲（{stock.armor}）· $0</option>}
                  <option value="NONE">无甲 · $0</option>
                  <option value="LIGHT">轻甲 · ${stock.armor === 25 ? 0 : LIGHT_ARMOR_COST}</option>
                  <option value="HEAVY">重甲 · ${stock.armor === 50 ? 0 : HEAVY_ARMOR_COST}</option>
                </select>
              </label>
              <div className="coach-row">
                <h3>技能</h3>
                <button type="button" data-testid="coach-clear-buy" onClick={() => purchase(loadoutFrom())}>清空购买</button>
              </div>
              {BUY_SLOTS.map(slot => {
                const ab = agent.abilities.find(a => a.slot === slot);
                if (!ab) return null;
                const n = detail.utilityTotalCharges[slot];
                const change = (delta: number) => purchase({ ...buy, utilityPurchased: {
                  ...buy.utilityPurchased, [slot]: buy.utilityPurchased[slot] + delta,
                } });
                return <div key={slot} className="coach-ability">
                  <span>{slot} · {ab.nameZh}</span><small>{ab.cost ? '$' + ab.cost : '免费'}</small>
                  <button type="button" aria-label={'减少' + ab.nameZh} disabled={!ab.cost || n <= 0} onClick={() => change(-1)}>−</button>
                  <b>{n}/{ab.charges}</b>
                  <button type="button" aria-label={'增加' + ab.nameZh} disabled={!ab.cost || n >= ab.charges} onClick={() => change(1)}>+</button>
                </div>;
              })}
            </section>
            <section>
              <div className="coach-row">
                <h3>开局站位 · {side}</h3>
                <button type="button" disabled={!active?.pose} onClick={() => edit(active?.buy)}>还原站位</button>
              </div>
              <div className="coach-tools opening-formations">
                {(board.attacking ? [['control','1-3-1 控图'],['rush-a','5人 Rush A'],['rush-b','5人 Rush B'],['split','分推夹击']] : [['standard','2-1-2 标准'],['one-three','1-1-3'],['stack-a','4A 赌点'],['stack-b','4B 赌点']]).map(([id,label])=>
                  <button key={id} type="button" data-testid={'opening-preset-'+id} onClick={()=>formation(id as OpeningPreset)}>{label}</button>)}
              </div>
              <div className="coach-tools">
                <button type="button" aria-pressed={mapView==='2d'} data-testid="opening-view-2d" onClick={()=>setMapView('2d')}>2D</button>
                <button type="button" aria-pressed={mapView==='holo'} data-testid="opening-view-holo" onClick={()=>setMapView('holo')}>2.5D</button>
              </div>
              <div className="coach-tools">
                <button type="button" data-testid="coach-place" aria-pressed={!aim} onClick={() => setAim(false)}><MapPin/> 拖拽站位</button>
                <button type="button" data-testid="coach-aim" aria-pressed={aim} onClick={() => setAim(true)}><Crosshair/> 架枪朝向</button>
                {longA && <button type="button" onClick={() => position(longA.position, true)}>看 A 大</button>}
              </div>
              {mapView==='holo'?<Suspense fallback={<p role="status">正在加载 2.5D 沙盘…</p>}>
                <OpeningSetupHolo map={map} board={board} orders={orders} selectedId={playerId}
                  onMove={(id,point)=>position(point,false,id)} onSelect={select} onUnavailable={holoUnavailable}/>
              </Suspense>:<svg className="coach-map" viewBox="0 0 1000 1000" role="img" tabIndex={0}
                aria-label="我方 2D 开局图，拖拽、点击或用方向键调整" data-testid="coach-map"
                 {...gesture}
                onKeyDown={event => {
                  const delta: Record<string, [number, number]> = {
                    ArrowLeft: [-4, 0], ArrowRight: [4, 0], ArrowUp: [0, -4], ArrowDown: [0, 4],
                  };
                  const d = delta[event.key];
                  if (!d) return;
                  event.preventDefault();
                  position({ x: x + d[0], y: y + d[1] });
                }}>
                <image href={import.meta.env.BASE_URL + map.assetPath.slice(1)} width="1000" height="1000" opacity=".73"/>
                <path d={mask} fill="#28ecc8" opacity=".4"/>
                {(board.attacking ? map.buyBarriers.attack : map.buyBarriers.defense).map(b =>
                  <line key={b.id} x1={b.from.x} y1={b.from.y} x2={b.to.x} y2={b.to.y}
                    stroke="#68ffdf" strokeWidth="7" strokeLinecap="round"/>)}
                {map.siteZones.map(s => <text key={s.site} x={s.center.x} y={s.center.y}
                  fontSize="45" fontWeight="900" fill="white" textAnchor="middle">{s.site}</text>)}
                {markers.map(({ i, id, chosen, pos }) => {
                  // 个别地图有两个备战位仅相隔 5 单位。错开编号，保留真实坐标。
                  const near = markers.find(m => i !== m.i &&
                    Math.hypot(m.pos.position.x - pos.position.x, m.pos.position.y - pos.position.y) < 45);
                  const shift = !chosen && near ? (i > near.i ? 1 : -1) * (near.chosen ? 50 : 24) : 0;
                  return <g key={id} transform={'translate(' + pos.position.x + ' ' + pos.position.y + ')'}
                    data-player={id} data-angle={pos.facingRad} opacity={chosen ? 1 : .82}>
                    <g transform={'rotate(' + pos.facingRad * 180 / Math.PI + ')'}>
                      {chosen && <path d="M0 0L160 -48V48Z" fill="#63fadc" opacity=".4"/>}
                      <path d={chosen ? 'M0 0H140M120 -14L140 0L120 14' : 'M0 0H40'} stroke={chosen ? '#75ffe0' : 'white'} strokeWidth={chosen ? 6 : 4} fill="none"/>
                    </g>
                    {shift !== 0 && <line x2={shift} stroke="white" strokeWidth="2"/>}
                    <circle cx={shift} r={chosen ? 25 : 19} stroke={chosen ? '#a3ffef' : 'white'} strokeWidth="4" fill={chosen ? '#26e8bc' : '#17263b'}/>
                    <text x={shift} y="10" fontSize="28" fontWeight="900" textAnchor="middle" fill={chosen ? '#001b18' : 'white'}>{i + 1}</text>
                    <text x={shift} y="-29" fontSize="21" fontWeight="800" textAnchor="middle" fill="white" stroke="#1a2530" strokeWidth="3" paintOrder="stroke">{board.players[i]?.handle}</text>
                  </g>;
                })}
                 <g ref={ghost} data-testid="coach-drag-preview" visibility="hidden" pointerEvents="none">
                   <circle r="27" fill="currentColor" fillOpacity=".22" stroke="currentColor" strokeWidth="5" strokeDasharray="9 6"/>
                   <path d="M-10 0H10M0 -10V10" stroke="currentColor" strokeWidth="4"/>
                 </g>
               </svg>}
               <p>{findNearestCallout(map, pose.position)?.calloutZh} · {Math.round(pose.facingRad * 180 / Math.PI)}° · {aim ? '点击目标调整朝向' : '拖拽或点击绿色区域移动'}，{pose.rush ? '开局立即推进' : '开局架枪 ' + OPENING_HOLD_SEC + ' 秒'}。</p>
            </section>
          </div>
        </div>
        <footer>
          <p role="status">{notice || (privateSession ? '仅限本场比赛' : board.next ? '仅下一回合生效，不改变当前装备或站位。' : '实时生效 · 预设按地图、攻守方与战队分别保存。')}</p>
          <div className="coach-tools">
            <button type="button" data-testid="coach-reset" onClick={() => apply([], '已恢复全队 AI 默认。')}><RotateCcw/> 恢复 AI 默认</button>
            {!privateSession && <>
            <button type="button" data-testid="coach-load" onClick={load}>套用预设</button>
            {halfKey&&<button type="button" data-testid="opening-half-save" onClick={saveHalf} disabled={!orders.some(o=>o.pose)}>设为本图本半场默认</button>}
            {halfKey&&<button type="button" data-testid="opening-half-reset" onClick={resetHalf}>重置本半场默认</button>}
            <button type="button" data-testid="opening-only-round" onClick={()=>setNotice('本次调整仅本回合生效，不改半场默认。')}>仅本回合生效</button>
            <button type="button" data-testid="coach-save" disabled={!orders.length} onClick={save}>保存{side}预设</button>
            </>}
          </div>
        </footer>
      </div>
    </MatchdayDialog>
  );
}
