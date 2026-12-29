import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Crosshair,
  Eye,
  Flame,
  Layers,
  MapPin,
  Navigation as NavigationIcon,
  Pause,
  Play,
  Radar,
  RotateCcw,
  Route,
  ShieldAlert,
  Sparkles,
  Zap,
} from 'lucide-react';
import { ALL_MAPS, MAPS_BY_ID, TEAMS_BY_ID, isMapActiveInPool } from '../../data';
import { attackSmokeSpots } from '../../data/maps/smokes';
import type { ReviewScrim } from '../reports/MatchReportDialog';
import { MapPracticeEntry } from '../lobby/MapPractice';
import {
  checkLineOfSight,
  distance,
  findNearestCallout,
  findPath,
  getNavEdges,
  getPathLength,
  routeThrough,
  isPointWalkable,
  type LineOfSightResult,
} from '../../engine';
import type {
  ActiveUtilityInstance,
  LivePlayerState,
  MapId,
  Point2D,
  SiteId,
  TacticalMapData,
  TacticalMarker,
} from '../../types';
import { LazyTacticalMap } from './LazyTacticalMap';
import { isHandheldTactics } from './mapPointer';
import type {
  DamagePopupEvent,
  DebugLosRay,
  TelestratorRoute,
  WeaponTracerEvent,
} from './TacticalMap';

type InteractionMode = 'PING' | 'PATH' | 'LOS';

interface DemoActorRuntime {
  base: LivePlayerState;
  waypoints: Point2D[];
  waypointIndex: number;
  speed: number;
  holdTarget: Point2D;
}

function buildTelestratorRoutes(map: TacticalMapData): TelestratorRoute[] {
  const siteA = map.siteZones.find((s) => s.site === 'A') ?? map.siteZones[0]!;
  const siteB = map.siteZones.find((s) => s.site === 'B') ?? map.siteZones[1] ?? siteA;
  const aLobby =
    map.navNodes.find((n) => n.id === 'a-lobby') ??
    map.navNodes.find((n) => n.zone === 'A') ??
    map.navNodes[0]!;
  const bLobby =
    map.navNodes.find((n) => n.id === 'b-lobby' || n.id === 'b-fountain' || n.id === 'c-lobby') ??
    map.navNodes[0]!;

  const mainPush = findPath(map, map.attackerSpawn, siteA.plantPoint);
  const splitPush =
    map.spawnZones.attack.secondSpawn
      ? findPath(map, map.spawnZones.attack.secondSpawn.center, siteA.plantPoint)
      : map.id === 'ascent'
      ? findPath(map, aLobby.position, map.navNodes.find((n) => n.id === 'a-tree')?.position ?? siteA.center)
      : findPath(map, bLobby.position, siteB.plantPoint);

  const routes: TelestratorRoute[] = [];
  if (mainPush.length >= 2) {
    routes.push({
      id: `${map.id}-tel-main`,
      label: '主力爆弹推进线',
      kind: 'push',
      color: '#FF4655',
      points: mainPush,
    });
  }
  if (splitPush.length >= 2) {
    routes.push({
      id: `${map.id}-tel-split`,
      label: '副翼夹击拉扯线',
      kind: 'split',
      color: '#FACC15',
      points: splitPush,
    });
  }

  const aSmokes = attackSmokeSpots(map, 'A');
  aSmokes.forEach((smk, idx) => {
    routes.push({
      id: `${map.id}-tel-smk-${idx}`,
      label: smk.nameZh,
      kind: 'smoke_arc',
      color: '#38BDF8',
      points: [aLobby.position, smk.position],
    });
  });

  const retakeA = map.retakeNodes.find((r) => r.targetSite === 'A');
  if (retakeA) {
    routes.push({
      id: `${map.id}-tel-retake`,
      label: retakeA.calloutZh,
      kind: 'retake',
      color: '#00E5CC',
      points: siteA.attackApproaches
        ? routeThrough(map, map.defenderSpawn, retakeA.stagingPosition, retakeA.entryPosition)
        : [map.defenderSpawn, retakeA.stagingPosition, retakeA.entryPosition],
    });
  }

  return routes;
}

function createDemoActors(map: TacticalMapData): DemoActorRuntime[] {
  const xlg = TEAMS_BY_ID['xlg'];
  const edg = TEAMS_BY_ID['edg'];

  const atkAgents = ['jett', 'sova', 'omen', 'skye', 'killjoy'];
  const defAgents = ['jett', 'viper', 'fade', 'cypher', 'kayo'];

  const siteA = map.siteZones.find((s) => s.site === 'A') ?? map.siteZones[0]!;
  const siteB = map.siteZones.find((s) => s.site === 'B') ?? map.siteZones[1] ?? siteA;
  const siteC = map.siteZones.find((s) => s.site === 'C');

  const midNode =
    map.navNodes.find((n) => n.zone === 'Mid') ??
    map.navNodes[Math.floor(map.navNodes.length / 2)]!;
  const aTreeOrShort =
    map.navNodes.find((n) => n.id === 'a-tree' || n.id === 'a-short' || n.id === 'a-tree-door') ??
    siteA.center;
  const bLurkNode =
    map.navNodes.find((n) => n.id === 'b-main' || n.id === 'b-hookah' || n.id === 'c-main') ??
    siteB.center;

  const atkGoals: Point2D[] = [
    siteA.plantPoint,
    map.navNodes.find((n) => n.id === 'a-choke' || n.id === 'a-main' || n.id === 'a-short-top')?.position ?? siteA.center,
    map.navNodes.find((n) => n.id === 'a-lobby')?.position ?? map.attackerSpawn,
    typeof aTreeOrShort === 'object' && 'position' in aTreeOrShort ? aTreeOrShort.position : siteA.center,
    midNode.position,
  ];

  const retakeA = map.retakeNodes.find((r) => r.targetSite === 'A');
  const retakeB = map.retakeNodes.find((r) => r.targetSite === 'B');
  const defGoals: Point2D[] = [
    retakeA?.entryPosition ?? siteA.center,
    retakeA?.stagingPosition ?? map.defenderSpawn,
    midNode.position,
    retakeB?.entryPosition ?? siteB.center,
    siteC ? siteC.center : bLurkNode && 'position' in bLurkNode ? bLurkNode.position : siteB.center,
  ];

  const actors: DemoActorRuntime[] = [];

  for (let i = 0; i < 5; i++) {
    const p = xlg?.roster[i];
    const start = map.spawnZones.attack.defaultPositions[i] ?? map.attackerSpawn;
    const goal = atkGoals[i] ?? siteA.plantPoint;
    const path = findPath(map, start, goal);
    const waypoints = path.length >= 2 ? path : [start];
    actors.push({
      base: {
        playerId: p?.id ?? `atk-${i}`,
        handle: p?.handle ?? `ATK-${i + 1}`,
        teamSide: 'A',
        agentId: atkAgents[i] ?? 'jett',
        hp: 100,
        armor: 50,
        credits: 4200,
        alive: true,
        kills: 0,
        deaths: 0,
        assists: 0,
        weaponId: i === 0 ? 'operator' : 'vandal',
        hasSpike: i === 4,
        ultPoints: 7,
        maxUltPoints: 8,
        position: { ...start },
        facingRad: -Math.PI / 2,
        microCommand: 'AUTO',
      },
      waypoints,
      waypointIndex: 1,
      speed: i === 0 ? 58 : 48,
      holdTarget: siteA.center,
    });
  }

  for (let i = 0; i < 5; i++) {
    const p = edg?.roster[i];
    const start = map.spawnZones.defense.defaultPositions[i] ?? map.defenderSpawn;
    const goal = defGoals[i] ?? siteB.center;
    const path = findPath(map, start, goal);
    const waypoints = path.length >= 2 ? path : [start];
    actors.push({
      base: {
        playerId: p?.id ?? `def-${i}`,
        handle: p?.handle ?? `DEF-${i + 1}`,
        teamSide: 'B',
        agentId: defAgents[i] ?? 'viper',
        hp: 100,
        armor: 50,
        credits: 4500,
        alive: true,
        kills: 0,
        deaths: 0,
        assists: 0,
        weaponId: 'phantom',
        hasSpike: false,
        ultPoints: 7,
        maxUltPoints: 8,
        position: { ...start },
        facingRad: Math.PI / 2,
        microCommand: 'AUTO',
      },
      waypoints,
      waypointIndex: 1,
      speed: 46,
      holdTarget: map.attackerSpawn,
    });
  }

  return actors;
}

export function MapLabView({openPractice=false,reviewScrim}:{openPractice?:boolean;reviewScrim?:ReviewScrim}={}) {
  const [selectedMapId, setSelectedMapId] = useState<MapId>('abyss');
  const map = MAPS_BY_ID[selectedMapId];

  const [mode,setMode]=useState(openPractice||reviewScrim?'练习':'演示');
  const [handheld] = useState(isHandheldTactics);
  const [demoRunning, setDemoRunning] = useState(() => !handheld);
  const [demoSpeed, setDemoSpeed] = useState<1 | 2>(1);
  const [mapRenderMode, setMapRenderMode] = useState<'hd' | 'blueprint'>('hd');
  const [povPlayerId, setPovPlayerId] = useState<string | null>('xlg-zmjjkk');

  const [showTelestrator, setShowTelestrator] = useState(true);
  const [showNavGraph, setShowNavGraph] = useState(false);
  const [showSmokeSpots, setShowSmokeSpots] = useState(true);
  const [showTacticalSpots, setShowTacticalSpots] = useState(false);
  const [showBuyBarriers, setShowBuyBarriers] = useState(false);

  const [interactionMode, setInteractionMode] = useState<InteractionMode>('PING');
  const [clickPoints, setClickPoints] = useState<Point2D[]>([]);
  const [lastClickInfo, setLastClickInfo] = useState<{
    point: Point2D;
    walkable: boolean;
    callout: string;
  } | null>(null);

  const demoRef = useRef<{ actors: DemoActorRuntime[]; time: number; events: Set<string> } | null>(null);
  // useRef(createDemoActors(map)) would execute ten A* searches on every
  // React render even though only the first initializer is ever retained.
  const demo = demoRef.current ??= { actors: createDemoActors(map), time: 0, events: new Set() };
  const [players, setPlayers] = useState(() => demo.actors.map(a => a.base));
  const [activeUtilities, setActiveUtilities] = useState<ActiveUtilityInstance[]>([]);
  const [tracers, setTracers] = useState<WeaponTracerEvent[]>([]);
  const [damagePopups, setDamagePopups] = useState<DamagePopupEvent[]>([]);
  const [tacticalMarkers, setTacticalMarkers] = useState<TacticalMarker[]>([]);
  const [spikePlanted, setSpikePlanted] = useState(false);

  const telestratorRoutes = useMemo(() => buildTelestratorRoutes(map), [map]);

  const resetDemo = useCallback(
    (targetMap: TacticalMapData) => {
      const nextActors = createDemoActors(targetMap);
      demo.actors = nextActors;
      demo.time = 0;
      demo.events.clear();
      setPlayers(nextActors.map((a) => a.base));
      setPovPlayerId(nextActors[0]?.base.playerId ?? null);
      setActiveUtilities([]);
      setTracers([]);
      setDamagePopups([]);
      setSpikePlanted(false);
      setClickPoints([]);
      setLastClickInfo(null);
    },
    [demo],
  );

  const handleSelectMap = (nextId: MapId) => {
    if (nextId === selectedMapId) return;
    setSelectedMapId(nextId);
    resetDemo(MAPS_BY_ID[nextId]);
  };

  // VFX trigger helpers
  const triggerProSmokes = useCallback(
    (targetSite: SiteId = 'A') => {
      const spots = attackSmokeSpots(map, targetSite);
      const now = Date.now();
      setActiveUtilities((prev) => [
        ...prev.filter((u) => u.utilityType !== 'smoke'),
        ...spots.map((s, idx) => ({
          id: `smk-${s.id}-${now}-${idx}`,
          ownerPlayerId: 'xlg-zeus',
          agentId: 'omen',
          utilityType: 'smoke',
          position: s.position,
          radius: s.radius,
          remainingSec: 14,
          totalSec: 15,
        })),
      ]);
    },
    [map],
  );

  const triggerFlash = useCallback(() => {
    const siteA = map.siteZones.find((s) => s.site === 'A') ?? map.siteZones[0]!;
    const choke =
      map.navNodes.find((n) => n.id === 'a-choke' || n.id === 'a-short-top' || n.id === 'a-main')
        ?.position ?? siteA.center;
    const now = Date.now();
    setActiveUtilities((prev) => [
      ...prev,
      {
        id: `flash-${now}`,
        ownerPlayerId: 'xlg-d4v41',
        agentId: 'skye',
        utilityType: 'flash',
        position: {
          x: (choke.x + siteA.center.x) / 2,
          y: (choke.y + siteA.center.y) / 2,
        },
        radius: 68,
        remainingSec: 1.35,
        totalSec: 1.35,
      },
    ]);
  }, [map]);

  const triggerRecon = useCallback(() => {
    const siteA = map.siteZones.find((s) => s.site === 'A') ?? map.siteZones[0]!;
    const now = Date.now();
    setActiveUtilities((prev) => [
      ...prev,
      {
        id: `recon-${now}`,
        ownerPlayerId: 'xlg-wsleo',
        agentId: 'sova',
        utilityType: 'recon',
        position: { x: siteA.center.x - 18, y: siteA.center.y - 18 },
        radius: 135,
        remainingSec: 4.5,
        totalSec: 4.5,
      },
    ]);
  }, [map]);

  const triggerLockdown = useCallback(() => {
    const siteA = map.siteZones.find((s) => s.site === 'A') ?? map.siteZones[0]!;
    const now = Date.now();
    setActiveUtilities((prev) => [
      ...prev.filter((u) => u.utilityType !== 'lockdown'),
      {
        id: `kj-ult-${now}`,
        ownerPlayerId: 'xlg-happywei',
        agentId: 'killjoy',
        utilityType: 'lockdown',
        position: siteA.plantPoint,
        radius: 175,
        remainingSec: 8.5,
        totalSec: 8.5,
      },
    ]);
  }, [map]);

  const triggerHuntersFury = useCallback(() => {
    const siteA = map.siteZones.find((s) => s.site === 'A') ?? map.siteZones[0]!;
    const aLobby =
      map.navNodes.find((n) => n.id === 'a-lobby')?.position ?? map.attackerSpawn;
    const now = Date.now();
    const angle = Math.atan2(siteA.center.y - aLobby.y, siteA.center.x - aLobby.x);
    setActiveUtilities((prev) => [
      ...prev,
      {
        id: `sova-ult-${now}`,
        ownerPlayerId: 'xlg-wsleo',
        agentId: 'sova',
        utilityType: 'hunters_fury',
        position: aLobby,
        endPosition: {
          x: aLobby.x + Math.cos(angle) * 760,
          y: aLobby.y + Math.sin(angle) * 760,
        },
        angleRad: angle,
        radius: 26,
        remainingSec: 1.6,
        totalSec: 1.6,
      },
    ]);
  }, [map]);

  const triggerFirefight = useCallback(() => {
    const now = Date.now();
    const siteA = map.siteZones.find((s) => s.site === 'A') ?? map.siteZones[0]!;
    const atkPos =
      demo.actors[0]?.base.position ?? {
        x: siteA.center.x - 45,
        y: siteA.center.y + 60,
      };
    const defPos =
      demo.actors[5]?.base.position ?? {
        x: siteA.center.x + 25,
        y: siteA.center.y - 35,
      };

    setTracers((prev) => [
      ...prev.filter((t) => now - t.createdAtMs < 400),
      {
        id: `tr-1-${now}`,
        from: atkPos,
        to: defPos,
        headshot: true,
        createdAtMs: now,
        durationMs: 260,
      },
      {
        id: `tr-2-${now}`,
        from: defPos,
        to: { x: atkPos.x + 10, y: atkPos.y - 8 },
        headshot: false,
        createdAtMs: now + 60,
        durationMs: 240,
      },
    ]);

    setDamagePopups((prev) => [
      ...prev.filter((d) => now - d.createdAtMs < 1500),
      {
        id: `dmg-hs-${now}`,
        position: defPos,
        amount: 160,
        headshot: true,
        createdAtMs: now,
        durationMs: 1300,
      },
      {
        id: `dmg-body-${now}`,
        position: atkPos,
        amount: 40,
        headshot: false,
        createdAtMs: now + 80,
        durationMs: 1100,
      },
    ]);
  }, [map]);

  // Lab preview only: cap UI publication on high-refresh touch screens, not simulation ticks.
  useEffect(() => {
    if (!demoRunning) return;

    let rafId = 0;
    let lastTime = performance.now();

    const step = (nowPerf: number) => {
      if (document.hidden) return;
      const elapsed = nowPerf - lastTime;
      if (elapsed < 1000 / (handheld ? 32 : 62)) {
        rafId = requestAnimationFrame(step);
        return;
      }
      const rawDt = Math.min(0.10, elapsed / 1000);
      lastTime = nowPerf;
      const dt = rawDt * demoSpeed;
      demo.time += dt;
      const t = demo.time;

      // Cycle every 21 seconds for continuous showcase
      if (t >= 21) {
        resetDemo(map);
        rafId = requestAnimationFrame(step);
        return;
      }

      // Choreographed round moments
      const fireOnce = (key: string, timeSec: number, fn: () => void) => {
        if (t >= timeSec && !demo.events.has(key)) {
          demo.events.add(key);
          fn();
        }
      };

      fireOnce('smokes', 2.4, () => triggerProSmokes('A'));
      fireOnce('recon', 4.2, () => triggerRecon());
      fireOnce('flash', 5.6, () => triggerFlash());
      fireOnce('duel1', 6.8, () => {
        triggerFirefight();
        const def0 = demo.actors[5];
        if (def0) {
          def0.base = { ...def0.base, hp: 0, alive: false };
        }
      });
      fireOnce('plant', 9.2, () => {
        setSpikePlanted(true);
      });
      fireOnce('lockdown', 10.6, () => triggerLockdown());
      fireOnce('sova-ult', 13.0, () => triggerHuntersFury());
      fireOnce('duel2', 14.5, () => {
        triggerFirefight();
        const atk1 = demo.actors[1];
        if (atk1) {
          atk1.base = { ...atk1.base, hp: 0, alive: false };
        }
      });

      // Advance actors along their A* waypoints
      const updatedPlayers: LivePlayerState[] = [];
      for (const actor of demo.actors) {
        if (actor.base.alive && actor.waypointIndex < actor.waypoints.length) {
          const target = actor.waypoints[actor.waypointIndex]!;
          const dx = target.x - actor.base.position.x;
          const dy = target.y - actor.base.position.y;
          const dist = Math.hypot(dx, dy);
          const moveDist = actor.speed * dt;
          if (dist <= moveDist || dist < 1.5) {
            actor.base = {
              ...actor.base,
              position: { ...target },
              facingRad: dist > 0.5 ? Math.atan2(dy, dx) : actor.base.facingRad,
            };
            actor.waypointIndex += 1;
          } else {
            actor.base = {
              ...actor.base,
              position: {
                x: actor.base.position.x + (dx / dist) * moveDist,
                y: actor.base.position.y + (dy / dist) * moveDist,
              },
              facingRad: Math.atan2(dy, dx),
            };
          }
        } else if (actor.base.alive) {
          // Subtle post-arrival angle scan
          const baseAng = Math.atan2(
            actor.holdTarget.y - actor.base.position.y,
            actor.holdTarget.x - actor.base.position.x,
          );
          actor.base = {
            ...actor.base,
            facingRad: baseAng + Math.sin(t * 1.4 + actor.base.position.x * 0.02) * 0.38,
          };
        }
        updatedPlayers.push(actor.base);
      }

      setPlayers(updatedPlayers);

      // Tick utility timers
      setActiveUtilities((prev) =>
        prev.length ? prev
          .map((u) => ({ ...u, remainingSec: u.remainingSec - dt }))
          .filter((u) => u.remainingSec > 0) : prev,
      );

      rafId = requestAnimationFrame(step);
    };

    const wake = () => {
      cancelAnimationFrame(rafId);
      if (!document.hidden) {
        lastTime = performance.now();
        rafId = requestAnimationFrame(step);
      }
    };
    document.addEventListener('visibilitychange', wake);
    wake();
    return () => { document.removeEventListener('visibilitychange', wake); cancelAnimationFrame(rafId); };
  }, [
    demo,
    handheld,
    demoRunning,
    demoSpeed,
    map,
    resetDemo,
    triggerFirefight,
    triggerFlash,
    triggerHuntersFury,
    triggerLockdown,
    triggerProSmokes,
    triggerRecon,
  ]);

  const handleMapClick = (point: Point2D) => {
    const walkable = isPointWalkable(map, point, 0);
    const calloutNode = findNearestCallout(map, point);
    setLastClickInfo({
      point,
      walkable,
      callout: calloutNode ? `${calloutNode.calloutZh} (${calloutNode.callout})` : '未知区域',
    });

    if (interactionMode === 'PING') {
      setTacticalMarkers((prev) => [
        ...prev.slice(-5),
        {
          id: `lab-ping-${Date.now()}`,
          targetPlayerId: 'TEAM',
          position: point,
          label: calloutNode?.calloutZh ?? '标记',
          createdAtMs: Date.now(),
        },
      ]);
    } else {
      setClickPoints((prev) => (prev.length >= 2 ? [point] : [...prev, point]));
    }
  };

  // Compute interactive debug path or LOS ray
  const debugPath = useMemo(() => {
    if (interactionMode !== 'PATH' || clickPoints.length < 2) return [];
    return findPath(map, clickPoints[0]!, clickPoints[1]!, { snapToWalkable: true });
  }, [interactionMode, clickPoints, map]);

  const debugLosRay: DebugLosRay | null = useMemo(() => {
    if (interactionMode !== 'LOS' || clickPoints.length < 2) return null;
    const from = clickPoints[0]!;
    const to = clickPoints[1]!;
    const result: LineOfSightResult = checkLineOfSight(map, from, to, activeUtilities);
    return { from, to, result };
  }, [interactionMode, clickPoints, map, activeUtilities]);

  const siteA = map.siteZones.find((s) => s.site === 'A') ?? map.siteZones[0]!;
  const navEdgesCount = useMemo(() => getNavEdges(map).length, [map]);

  return (
    <div className="broadcast-grid-bg mx-auto max-w-7xl px-4 py-5 sm:px-8">
      <div className="mb-3 flex gap-2" aria-label="战术地图用途">
        {['演示','练习','赛前应用'].map(label=><button key={label} className="circuit-link min-h-11" aria-pressed={mode===label}
          onClick={()=>setMode(label)}>{label}</button>)}
      </div>
      {mode==='赛前应用'&&<p className="mb-2 text-sm text-copy">设置分图阵容和战术剧本，备战时在 BP 配阵页核对。</p>}
      <div hidden={mode==='演示'}><MapPracticeEntry key={reviewScrim?reviewScrim.opponentId+':'+reviewScrim.map:mode} startOpen={mode==='练习'} reviewScrim={reviewScrim} /></div>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: PixiJS Broadcast Tactical Radar */}
        <div className="min-w-0 space-y-3 lg:col-span-7">
          {/* Map Selector Tabs */}
          <div className="circuit-panel grid items-center gap-2 p-2 sm:grid-cols-[minmax(0,1fr)_10rem] lg:grid-cols-1 xl:grid-cols-[minmax(0,1fr)_10rem]">
            <div className="grid w-full grid-cols-2 gap-1 sm:grid-cols-4">
              {ALL_MAPS.map((m) => {
                const active = m.id === selectedMapId;
                const retired = !isMapActiveInPool(m.id);
                return (
                  <button
                    key={m.id}
                    type="button"
                    data-testid={`map-tab-${m.id}`}
                    onClick={() => handleSelectMap(m.id)}
                    className={`min-h-11 min-w-0 wrap-anywhere rounded-control border px-1 py-1.5 text-xs font-bold leading-tight transition-colors ${
                      active
                        ? retired
                          ? 'border-muted bg-hover text-ink'
                          : 'border-key bg-key text-void'
                        : retired
                          ? 'border-line bg-void text-muted hover:bg-hover'
                          : 'border-line bg-void text-copy hover:border-rule hover:text-ink'
                    }`}
                  >
                    {m.nameZh} <span className="font-mono opacity-75">{m.name}</span>
                    {retired && (
                      <span className="ml-1 inline-block whitespace-nowrap text-[11px] text-muted">
                        {m.id === 'ascent' ? '已下架' : '历史图池'}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-4 gap-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-2">
              <button
                type="button"
                data-testid="map-render-mode-toggle"
                onClick={() =>
                  setMapRenderMode((m) => (m === 'hd' ? 'blueprint' : 'hd'))
                }
                className={`min-h-11 rounded-control border px-1 py-1.5 font-mono text-xs font-bold transition ${
                  mapRenderMode === 'hd'
                    ? 'border-good/50 bg-good/15 text-good hover:bg-good/25'
                    : 'border-info/50 bg-info/15 text-info hover:bg-info/25'
                }`}
                title="切换官方高清图 / 蓝图兜底模式"
              >
                {mapRenderMode === 'hd' ? 'HD MAP' : 'BLUEPRINT'}
              </button>
              <button
                type="button"
                onClick={() => setDemoRunning((r) => !r)}
                className="flex items-center justify-center gap-1 min-h-11 rounded-control border border-rule bg-raised px-1 py-1.5 text-xs font-bold text-ink hover:bg-hover"
              >
                {demoRunning ? (
                  <>
                    <Pause className="h-3.5 w-3.5 text-warn" />
                    <span>暂停</span>
                  </>
                ) : (
                  <>
                    <Play className="h-3.5 w-3.5 text-good" />
                    <span>播放演示</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => setDemoSpeed((s) => (s === 1 ? 2 : 1))}
                className="min-h-11 rounded-control border border-rule bg-raised px-2.5 py-1.5 font-mono text-xs font-bold text-good hover:bg-hover"
              >
                {demoSpeed}x
              </button>
              <button
                type="button"
                onClick={() => resetDemo(map)}
                className="grid min-h-11 place-items-center rounded-control border border-rule bg-raised px-3 py-1.5 text-copy hover:bg-hover hover:text-ink"
                title="重置演示回合"
              >
                <RotateCcw className="h-4 w-4" />
              </button>
            </div>
          </div>

          <LazyTacticalMap
            map={map}
            players={players}
            activeUtilities={activeUtilities}
            tacticalMarkers={tacticalMarkers}
            tracers={tracers}
            damagePopups={damagePopups}
            povPlayerId={povPlayerId}
            spikePlanted={spikePlanted}
            spikePosition={siteA.plantPoint}
            isBuyPhase={showBuyBarriers}
            paused={!demoRunning}
            roundElapsedSec={demo.time}
            renderMode={mapRenderMode}
            showTelestrator={showTelestrator}
            telestratorRoutes={telestratorRoutes}
            showNavGraph={showNavGraph}
            showSmokeSpots={showSmokeSpots}
            showTacticalSpots={showTacticalSpots}
            debugPath={debugPath}
            debugLosRay={debugLosRay}
            onMapClick={handleMapClick}
            onMapDrag={interactionMode === 'PING' ? undefined : (from, to) => setClickPoints([from, to])}
            onPlayerClick={(id) => setPovPlayerId(id)}
          />
        </div>

        {/* Right: Lab Controls, Geometry Diagnostics & VFX Trigger Board */}
        <div className="map-controls min-w-0 space-y-3 lg:col-span-5">
          {/* Map Physics Summary Card */}
          <div className="circuit-panel p-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-[11px] font-bold tracking-wider text-muted uppercase">
                  PHASE 2 · 物理层与导航拓扑
                </div>
                <h2 className="mt-0.5 text-lg font-black text-ink">
                  {map.nameZh} ({map.name})
                </h2>
              </div>
              <span className="rounded bg-good/15 px-2 py-0.5 font-mono text-xs font-bold text-good">
                {map.sites.join(' / ')} 包点
              </span>
            </div>
            <p className="mt-1.5 text-xs text-muted">{map.defaultAttackStyle}</p>
            <div className="mt-3 grid grid-cols-4 gap-px bg-line text-center">
              <div className="bg-raised p-2">
                <div className="font-mono text-sm font-black text-ink">
                  {map.collisionPolygons.length}
                </div>
                <div className="text-[11px] text-muted">碰撞多边形</div>
              </div>
              <div className="bg-raised p-2">
                <div className="font-mono text-sm font-black text-good">
                  {map.navNodes.length}/{navEdgesCount}
                </div>
                <div className="text-[11px] text-muted">导航点/边</div>
              </div>
              <div className="bg-raised p-2">
                <div className="font-mono text-sm font-black text-info">
                  {map.smokeSpots.length}
                </div>
                <div className="text-[11px] text-muted">职业封烟点</div>
              </div>
              <div className="bg-raised p-2">
                <div className="font-mono text-sm font-black text-warn">
                  {map.retakeNodes.length + map.postPlantSpots.length}
                </div>
                <div className="text-[11px] text-muted">回防/守包点</div>
              </div>
            </div>
          </div>

          <details><summary className="min-h-11 cursor-pointer">高级 · 渲染图层与调试</summary>
          <div className="circuit-panel p-4">
            <div className="mb-3 flex items-center gap-2 text-xs font-bold text-copy uppercase">
              <Layers className="h-4 w-4 text-good" />
              <span>渲染图层开关</span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setShowTelestrator((v) => !v)}
                className={`flex items-center justify-between rounded-board border px-3 py-2 text-xs font-semibold transition ${
                  showTelestrator
                    ? 'border-warn/60 bg-warn/15 text-warn'
                    : 'border-line bg-void text-muted'
                }`}
              >
                <span>Telestrator 战术线</span>
                <span className="font-mono text-[11px]">{showTelestrator ? 'ON' : 'OFF'}</span>
              </button>
              <button
                type="button"
                onClick={() => setShowNavGraph((v) => !v)}
                className={`flex items-center justify-between rounded-board border px-3 py-2 text-xs font-semibold transition ${
                  showNavGraph
                    ? 'border-good/60 bg-good/15 text-good'
                    : 'border-line bg-void text-muted'
                }`}
              >
                <span>NavGraph 导航网</span>
                <span className="font-mono text-[11px]">{showNavGraph ? 'ON' : 'OFF'}</span>
              </button>
              <button
                type="button"
                onClick={() => setShowSmokeSpots((v) => !v)}
                className={`flex items-center justify-between rounded-board border px-3 py-2 text-xs font-semibold transition ${
                  showSmokeSpots
                    ? 'border-info/60 bg-info/15 text-info'
                    : 'border-line bg-void text-muted'
                }`}
              >
                <span>职业封烟点标</span>
                <span className="font-mono text-[11px]">{showSmokeSpots ? 'ON' : 'OFF'}</span>
              </button>
              <button
                type="button"
                onClick={() => setShowTacticalSpots((v) => !v)}
                className={`flex items-center justify-between rounded-board border px-3 py-2 text-xs font-semibold transition ${
                  showTacticalSpots
                    ? 'border-orange-400/60 bg-orange-400/15 text-orange-300'
                    : 'border-line bg-void text-muted'
                }`}
              >
                <span>回防与包后点</span>
                <span className="font-mono text-[11px]">{showTacticalSpots ? 'ON' : 'OFF'}</span>
              </button>
              <button
                type="button"
                onClick={() => setShowBuyBarriers((v) => !v)}
                data-testid="lab-toggle-barriers"
                className={`col-span-2 flex items-center justify-between rounded-board border px-3 py-2 text-xs font-semibold transition ${
                  showBuyBarriers
                    ? 'border-info/60 bg-cyan-400/15 text-info'
                    : 'border-line bg-void text-muted'
                }`}
              >
                <span>买枪期青色屏障线 (Buy Barriers)</span>
                <span className="font-mono text-[11px]">{showBuyBarriers ? 'ON' : 'OFF'}</span>
              </button>
            </div>
          </div>

          {/* Click Testing: Ping / A* Path / LOS */}
          <div className="circuit-panel p-4">
            <div className="mb-2.5 flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-bold text-copy uppercase">
                <Crosshair className="h-4 w-4 text-muted" />
                <span>点击地图交互测试</span>
              </div>
              <span className="text-[11px] text-muted">
                {interactionMode === 'PING'
                  ? '单击打标'
                  : '拖线或依次点击两点'}
              </span>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => {
                  setInteractionMode('PING');
                  setClickPoints([]);
                }}
                className={`flex items-center justify-center gap-1.5 rounded-board border py-2 text-xs font-bold transition ${
                  interactionMode === 'PING'
                    ? 'border-warn bg-warn/20 text-warn'
                    : 'border-line bg-void text-muted hover:text-ink'
                }`}
              >
                <MapPin className="h-3.5 w-3.5" />
                <span>打标</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setInteractionMode('PATH');
                  setClickPoints([]);
                }}
                className={`flex items-center justify-center gap-1.5 rounded-board border py-2 text-xs font-bold transition ${
                  interactionMode === 'PATH'
                    ? 'border-good bg-good/20 text-good'
                    : 'border-line bg-void text-muted hover:text-ink'
                }`}
              >
                <Route className="h-3.5 w-3.5" />
                <span>A* 寻路</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setInteractionMode('LOS');
                  setClickPoints([]);
                }}
                className={`flex items-center justify-center gap-1.5 rounded-board border py-2 text-xs font-bold transition ${
                  interactionMode === 'LOS'
                    ? 'border-good bg-good/20 text-good'
                    : 'border-line bg-void text-muted hover:text-ink'
                }`}
              >
                <Eye className="h-3.5 w-3.5" />
                <span>LOS 视线</span>
              </button>
            </div>

            {/* Quick A* Path Presets */}
            {interactionMode === 'PATH' && (
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {map.siteZones.map((sz) => (
                  <button
                    key={`preset-atk-${sz.site}`}
                    type="button"
                    onClick={() => setClickPoints([map.attackerSpawn, sz.plantPoint])}
                    className="rounded border border-line bg-raised px-2 py-1 text-[11px] text-copy hover:bg-hover"
                  >
                    攻出 → {sz.site}包点
                  </button>
                ))}
                {map.siteZones.map((sz) => (
                  <button
                    key={`preset-def-${sz.site}`}
                    type="button"
                    onClick={() => setClickPoints([map.defenderSpawn, sz.plantPoint])}
                    className="rounded border border-line bg-raised px-2 py-1 text-[11px] text-copy hover:bg-hover"
                  >
                    防出 → {sz.site}包点
                  </button>
                ))}
              </div>
            )}

            {/* Live Feedback Box */}
            <div className="mt-3 space-y-1.5 rounded-board border border-line bg-void p-3 text-xs">
              {lastClickInfo ? (
                <div className="flex items-center justify-between">
                  <span className="text-copy">
                    坐标{' '}
                    <span className="font-mono font-bold text-ink">
                      ({lastClickInfo.point.x}, {lastClickInfo.point.y})
                    </span>{' '}
                    · {lastClickInfo.callout}
                  </span>
                  <span
                    className={`rounded px-1.5 py-0.5 font-mono text-[11px] font-bold ${
                      lastClickInfo.walkable
                        ? 'bg-good/20 text-good'
                        : 'bg-attack/20 text-attack'
                    }`}
                  >
                    {lastClickInfo.walkable ? 'WALKABLE' : 'WALL/BOX'}
                  </span>
                </div>
              ) : (
                <div className="text-muted">点击左侧地图任意位置查看坐标与物理状态...</div>
              )}

              {interactionMode === 'PATH' && clickPoints.length === 2 && (
                <div className="flex items-center justify-between border-t border-line pt-1.5">
                  <span className="text-copy">
                    A* 拐点数 <strong className="text-good">{debugPath.length}</strong> · 总长度{' '}
                    <strong className="font-mono text-ink">
                      {Math.round(getPathLength(debugPath))}
                    </strong>
                  </span>
                  <span className="font-mono text-[11px] text-good">
                    {debugPath.length >= 2 ? 'NO WALL CLIP' : 'UNREACHABLE'}
                  </span>
                </div>
              )}

              {interactionMode === 'LOS' && debugLosRay && (
                <div className="flex items-center justify-between border-t border-line pt-1.5">
                  <span className="text-copy">
                    视线距离{' '}
                    <strong className="font-mono text-ink">
                      {Math.round(distance(debugLosRay.from, debugLosRay.to))}
                    </strong>
                  </span>
                  <span
                    className={`rounded px-2 py-0.5 font-mono text-[11px] font-bold uppercase ${
                      debugLosRay.result === 'clear'
                        ? 'bg-good/20 text-good'
                        : debugLosRay.result === 'smoke'
                          ? 'bg-warn/20 text-warn'
                          : 'bg-attack/20 text-attack'
                    }`}
                  >
                    {debugLosRay.result === 'clear'
                      ? 'CLEAR 通视'
                      : debugLosRay.result === 'smoke'
                        ? 'SMOKE 穿烟遮挡'
                        : 'WALL 墙体阻挡'}
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* One-Click VFX Trigger Deck */}
          <div className="circuit-panel p-4">
            <div className="mb-3 flex items-center gap-2 text-xs font-bold text-copy uppercase">
              <Sparkles className="h-4 w-4 text-warn" />
              <span>一键触发技能与战斗特效</span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => triggerProSmokes('A')}
                className="flex items-center gap-2 rounded-board border border-info/30 bg-info/10 px-3 py-2 text-xs font-bold text-info hover:bg-info/20"
              >
                <NavigationIcon className="h-3.5 w-3.5 text-info" />
                <span>烟雾球 (带计时环)</span>
              </button>
              <button
                type="button"
                onClick={triggerFlash}
                className="flex items-center gap-2 rounded-board border border-yellow-400/30 bg-yellow-500/10 px-3 py-2 text-xs font-bold text-yellow-200 hover:bg-yellow-500/20"
              >
                <Zap className="h-3.5 w-3.5 text-yellow-300" />
                <span>闪光星芒爆裂波</span>
              </button>
              <button
                type="button"
                onClick={triggerRecon}
                className="flex items-center gap-2 rounded-board border border-info/30 bg-info/10 px-3 py-2 text-xs font-bold text-info hover:bg-info/20"
              >
                <Radar className="h-3.5 w-3.5 text-info" />
                <span>先锋侦察雷达脉冲</span>
              </button>
              <button
                type="button"
                onClick={triggerLockdown}
                className="flex items-center gap-2 rounded-board border border-warn/30 bg-warn/10 px-3 py-2 text-xs font-bold text-warn hover:bg-warn/20"
              >
                <ShieldAlert className="h-3.5 w-3.5 text-warn" />
                <span>奇乐大招 Lockdown</span>
              </button>
              <button
                type="button"
                onClick={triggerHuntersFury}
                className="flex items-center gap-2 rounded-board border border-blue-400/30 bg-blue-500/10 px-3 py-2 text-xs font-bold text-blue-200 hover:bg-blue-500/20"
              >
                <Flame className="h-3.5 w-3.5 text-blue-300" />
                <span>猎枭大招激光光束</span>
              </button>
              <button
                type="button"
                onClick={triggerFirefight}
                className="flex items-center gap-2 rounded-board border border-attack/30 bg-attack/10 px-3 py-2 text-xs font-bold text-attack hover:bg-attack/20"
              >
                <Crosshair className="h-3.5 w-3.5 text-attack" />
                <span>交火弹道 &amp; 爆头飘字</span>
              </button>
            </div>
          </div>

          </details>
          {/* Active POV Switcher */}
          <div className="circuit-panel p-4">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-1 wrap-anywhere text-xs font-bold text-copy">
              <span>导播 POV 焦点选手（点击高亮视野锥）</span>
              <span className="font-mono text-[11px] text-warn">
                {players.find((p) => p.playerId === povPlayerId)?.handle ?? 'NONE'}
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {players.map((p) => {
                const selected = p.playerId === povPlayerId;
                return (
                  <button
                    key={p.playerId}
                    type="button"
                    onClick={() => setPovPlayerId(p.playerId)}
                    className={`min-w-0 wrap-anywhere rounded-control border px-2 py-1 text-xs font-bold transition-colors ${
                      selected
                        ? 'border-warn bg-warn/20 text-warn'
                        : p.teamSide === 'A'
                          ? 'border-key/30 bg-key/10 text-attack hover:bg-key/20'
                          : 'border-good/30 bg-good/10 text-good hover:bg-good/20'
                    }`}
                  >
                    {p.handle}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
