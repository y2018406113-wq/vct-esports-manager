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
import {
  checkLineOfSight,
  distance,
  findNearestCallout,
  findPath,
  getNavEdges,
  getPathLength,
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
    map.id === 'ascent'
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

  const aSmokes = map.smokeSpots.filter((s) => s.targetSite === 'A' && s.side === 'Attack').slice(0, 2);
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
      points: [map.defenderSpawn, retakeA.stagingPosition, retakeA.entryPosition],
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
    const waypoints = path.length >= 2 ? path : [start, goal];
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
    const waypoints = path.length >= 2 ? path : [start, goal];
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

export function MapLabView() {
  const [selectedMapId, setSelectedMapId] = useState<MapId>('abyss');
  const map = MAPS_BY_ID[selectedMapId];

  const [demoRunning, setDemoRunning] = useState(true);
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

  const [players, setPlayers] = useState<LivePlayerState[]>(() =>
    createDemoActors(MAPS_BY_ID.abyss).map((a) => a.base),
  );
  const [activeUtilities, setActiveUtilities] = useState<ActiveUtilityInstance[]>([]);
  const [tracers, setTracers] = useState<WeaponTracerEvent[]>([]);
  const [damagePopups, setDamagePopups] = useState<DamagePopupEvent[]>([]);
  const [tacticalMarkers, setTacticalMarkers] = useState<TacticalMarker[]>([]);
  const [spikePlanted, setSpikePlanted] = useState(false);

  const actorsRef = useRef<DemoActorRuntime[]>(createDemoActors(map));
  const simTimeRef = useRef(0);
  const firedEventsRef = useRef(new Set<string>());

  const telestratorRoutes = useMemo(() => buildTelestratorRoutes(map), [map]);

  const resetDemo = useCallback(
    (targetMap: TacticalMapData) => {
      const nextActors = createDemoActors(targetMap);
      actorsRef.current = nextActors;
      simTimeRef.current = 0;
      firedEventsRef.current.clear();
      setPlayers(nextActors.map((a) => a.base));
      setPovPlayerId(nextActors[0]?.base.playerId ?? null);
      setActiveUtilities([]);
      setTracers([]);
      setDamagePopups([]);
      setSpikePlanted(false);
      setClickPoints([]);
      setLastClickInfo(null);
    },
    [],
  );

  const handleSelectMap = (nextId: MapId) => {
    setSelectedMapId(nextId);
    resetDemo(MAPS_BY_ID[nextId]);
  };

  // VFX trigger helpers
  const triggerProSmokes = useCallback(
    (targetSite: SiteId = 'A') => {
      const spots = map.smokeSpots
        .filter((s) => s.targetSite === targetSite || s.targetSite === 'Mid')
        .slice(0, 3);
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
      actorsRef.current[0]?.base.position ?? {
        x: siteA.center.x - 45,
        y: siteA.center.y + 60,
      };
    const defPos =
      actorsRef.current[5]?.base.position ?? {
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

  // 60fps Demo Choreography Loop
  useEffect(() => {
    if (!demoRunning) return;

    let rafId = 0;
    let lastTime = performance.now();

    const step = (nowPerf: number) => {
      const rawDt = Math.min(0.05, (nowPerf - lastTime) / 1000);
      lastTime = nowPerf;
      const dt = rawDt * demoSpeed;
      simTimeRef.current += dt;
      const t = simTimeRef.current;

      // Cycle every 21 seconds for continuous showcase
      if (t >= 21) {
        resetDemo(map);
        rafId = requestAnimationFrame(step);
        return;
      }

      // Choreographed round moments
      const fireOnce = (key: string, timeSec: number, fn: () => void) => {
        if (t >= timeSec && !firedEventsRef.current.has(key)) {
          firedEventsRef.current.add(key);
          fn();
        }
      };

      fireOnce('smokes', 2.4, () => triggerProSmokes('A'));
      fireOnce('recon', 4.2, () => triggerRecon());
      fireOnce('flash', 5.6, () => triggerFlash());
      fireOnce('duel1', 6.8, () => {
        triggerFirefight();
        const def0 = actorsRef.current[5];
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
        const atk1 = actorsRef.current[1];
        if (atk1) {
          atk1.base = { ...atk1.base, hp: 0, alive: false };
        }
      });

      // Advance actors along their A* waypoints
      const updatedPlayers: LivePlayerState[] = [];
      for (const actor of actorsRef.current) {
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
        prev
          .map((u) => ({ ...u, remainingSec: u.remainingSec - dt }))
          .filter((u) => u.remainingSec > 0),
      );

      rafId = requestAnimationFrame(step);
    };

    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [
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
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: PixiJS Broadcast Tactical Radar */}
        <div className="space-y-4 lg:col-span-7">
          {/* Map Selector Tabs */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-[#10161F] p-3">
            <div className="flex flex-wrap gap-2">
              {ALL_MAPS.map((m) => {
                const active = m.id === selectedMapId;
                const retired = !isMapActiveInPool(m.id);
                return (
                  <button
                    key={m.id}
                    type="button"
                    data-testid={`map-tab-${m.id}`}
                    onClick={() => handleSelectMap(m.id)}
                    className={`rounded-lg border px-3.5 py-1.5 text-xs font-bold transition ${
                      active
                        ? retired
                          ? 'border-slate-400 bg-slate-700 text-white'
                          : 'border-[#FF4655] bg-[#FF4655] text-white shadow-md shadow-[#FF4655]/25'
                        : retired
                          ? 'border-white/5 bg-black/20 text-slate-500 opacity-60 hover:opacity-85'
                          : 'border-white/10 bg-black/30 text-slate-300 hover:border-white/25 hover:text-white'
                    }`}
                  >
                    {m.nameZh} <span className="font-mono opacity-75">{m.name}</span>
                    {retired && (
                      <span className="ml-1.5 rounded bg-slate-800 px-1 py-0.5 text-[9px] text-slate-400">
                        已下架
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                data-testid="map-render-mode-toggle"
                onClick={() =>
                  setMapRenderMode((m) => (m === 'hd' ? 'blueprint' : 'hd'))
                }
                className={`rounded-lg border px-2.5 py-1.5 font-mono text-xs font-bold transition ${
                  mapRenderMode === 'hd'
                    ? 'border-[#00E5CC]/50 bg-[#00E5CC]/15 text-[#00E5CC] hover:bg-[#00E5CC]/25'
                    : 'border-sky-400/50 bg-sky-400/15 text-sky-300 hover:bg-sky-400/25'
                }`}
                title="切换官方高清图 / 蓝图兜底模式"
              >
                {mapRenderMode === 'hd' ? 'HD MAP' : 'BLUEPRINT'}
              </button>
              <button
                type="button"
                onClick={() => setDemoRunning((r) => !r)}
                className="flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-bold text-white hover:bg-white/10"
              >
                {demoRunning ? (
                  <>
                    <Pause className="h-3.5 w-3.5 text-amber-400" />
                    <span>暂停</span>
                  </>
                ) : (
                  <>
                    <Play className="h-3.5 w-3.5 text-emerald-400" />
                    <span>继续</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => setDemoSpeed((s) => (s === 1 ? 2 : 1))}
                className="rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 font-mono text-xs font-bold text-[#00E5CC] hover:bg-white/10"
              >
                {demoSpeed}x
              </button>
              <button
                type="button"
                onClick={() => resetDemo(map)}
                className="rounded-lg border border-white/15 bg-white/5 p-1.5 text-slate-300 hover:bg-white/10 hover:text-white"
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
            renderMode={mapRenderMode}
            showTelestrator={showTelestrator}
            telestratorRoutes={telestratorRoutes}
            showNavGraph={showNavGraph}
            showSmokeSpots={showSmokeSpots}
            showTacticalSpots={showTacticalSpots}
            debugPath={debugPath}
            debugLosRay={debugLosRay}
            onMapClick={handleMapClick}
            onPlayerClick={(id) => setPovPlayerId(id)}
          />
        </div>

        {/* Right: Lab Controls, Geometry Diagnostics & VFX Trigger Board */}
        <div className="space-y-4 lg:col-span-5">
          {/* Map Physics Summary Card */}
          <div className="rounded-xl border border-white/10 bg-[#10161F] p-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-[11px] font-bold tracking-wider text-[#FF4655] uppercase">
                  PHASE 2 · 物理层与导航拓扑
                </div>
                <h2 className="mt-0.5 text-lg font-black text-white">
                  {map.nameZh} ({map.name})
                </h2>
              </div>
              <span className="rounded bg-[#00E5CC]/15 px-2 py-0.5 font-mono text-xs font-bold text-[#00E5CC]">
                {map.sites.join(' / ')} 包点
              </span>
            </div>
            <p className="mt-1.5 text-xs text-slate-400">{map.defaultAttackStyle}</p>
            <div className="mt-3 grid grid-cols-4 gap-2 text-center">
              <div className="rounded-lg border border-white/10 bg-black/30 p-2">
                <div className="font-mono text-sm font-black text-white">
                  {map.collisionPolygons.length}
                </div>
                <div className="text-[10px] text-slate-400">碰撞多边形</div>
              </div>
              <div className="rounded-lg border border-white/10 bg-black/30 p-2">
                <div className="font-mono text-sm font-black text-[#00E5CC]">
                  {map.navNodes.length}/{navEdgesCount}
                </div>
                <div className="text-[10px] text-slate-400">导航点/边</div>
              </div>
              <div className="rounded-lg border border-white/10 bg-black/30 p-2">
                <div className="font-mono text-sm font-black text-sky-400">
                  {map.smokeSpots.length}
                </div>
                <div className="text-[10px] text-slate-400">职业封烟点</div>
              </div>
              <div className="rounded-lg border border-white/10 bg-black/30 p-2">
                <div className="font-mono text-sm font-black text-amber-400">
                  {map.retakeNodes.length + map.postPlantSpots.length}
                </div>
                <div className="text-[10px] text-slate-400">回防/守包点</div>
              </div>
            </div>
          </div>

          {/* Layer Visibility Switches */}
          <div className="rounded-xl border border-white/10 bg-[#10161F] p-4">
            <div className="mb-3 flex items-center gap-2 text-xs font-bold text-slate-200 uppercase">
              <Layers className="h-4 w-4 text-[#00E5CC]" />
              <span>渲染图层开关</span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setShowTelestrator((v) => !v)}
                className={`flex items-center justify-between rounded-lg border px-3 py-2 text-xs font-semibold transition ${
                  showTelestrator
                    ? 'border-amber-400/60 bg-amber-400/15 text-amber-300'
                    : 'border-white/10 bg-black/30 text-slate-400'
                }`}
              >
                <span>Telestrator 战术线</span>
                <span className="font-mono text-[10px]">{showTelestrator ? 'ON' : 'OFF'}</span>
              </button>
              <button
                type="button"
                onClick={() => setShowNavGraph((v) => !v)}
                className={`flex items-center justify-between rounded-lg border px-3 py-2 text-xs font-semibold transition ${
                  showNavGraph
                    ? 'border-[#00E5CC]/60 bg-[#00E5CC]/15 text-[#00E5CC]'
                    : 'border-white/10 bg-black/30 text-slate-400'
                }`}
              >
                <span>NavGraph 导航网</span>
                <span className="font-mono text-[10px]">{showNavGraph ? 'ON' : 'OFF'}</span>
              </button>
              <button
                type="button"
                onClick={() => setShowSmokeSpots((v) => !v)}
                className={`flex items-center justify-between rounded-lg border px-3 py-2 text-xs font-semibold transition ${
                  showSmokeSpots
                    ? 'border-sky-400/60 bg-sky-400/15 text-sky-300'
                    : 'border-white/10 bg-black/30 text-slate-400'
                }`}
              >
                <span>职业封烟点标</span>
                <span className="font-mono text-[10px]">{showSmokeSpots ? 'ON' : 'OFF'}</span>
              </button>
              <button
                type="button"
                onClick={() => setShowTacticalSpots((v) => !v)}
                className={`flex items-center justify-between rounded-lg border px-3 py-2 text-xs font-semibold transition ${
                  showTacticalSpots
                    ? 'border-orange-400/60 bg-orange-400/15 text-orange-300'
                    : 'border-white/10 bg-black/30 text-slate-400'
                }`}
              >
                <span>回防与包后点</span>
                <span className="font-mono text-[10px]">{showTacticalSpots ? 'ON' : 'OFF'}</span>
              </button>
              <button
                type="button"
                onClick={() => setShowBuyBarriers((v) => !v)}
                data-testid="lab-toggle-barriers"
                className={`col-span-2 flex items-center justify-between rounded-lg border px-3 py-2 text-xs font-semibold transition ${
                  showBuyBarriers
                    ? 'border-cyan-400/60 bg-cyan-400/15 text-cyan-200'
                    : 'border-white/10 bg-black/30 text-slate-400'
                }`}
              >
                <span>买枪期青色屏障线 (Buy Barriers)</span>
                <span className="font-mono text-[10px]">{showBuyBarriers ? 'ON' : 'OFF'}</span>
              </button>
            </div>
          </div>

          {/* Click Testing: Ping / A* Path / LOS */}
          <div className="rounded-xl border border-white/10 bg-[#10161F] p-4">
            <div className="mb-2.5 flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-200 uppercase">
                <Crosshair className="h-4 w-4 text-[#FF4655]" />
                <span>点击地图交互测试</span>
              </div>
              <span className="text-[11px] text-slate-400">
                {interactionMode === 'PING'
                  ? '单击打标'
                  : '依次点击两点测试'}
              </span>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => {
                  setInteractionMode('PING');
                  setClickPoints([]);
                }}
                className={`flex items-center justify-center gap-1.5 rounded-lg border py-2 text-xs font-bold transition ${
                  interactionMode === 'PING'
                    ? 'border-amber-400 bg-amber-400/20 text-amber-200'
                    : 'border-white/10 bg-black/30 text-slate-400 hover:text-white'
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
                className={`flex items-center justify-center gap-1.5 rounded-lg border py-2 text-xs font-bold transition ${
                  interactionMode === 'PATH'
                    ? 'border-[#00E5CC] bg-[#00E5CC]/20 text-[#00E5CC]'
                    : 'border-white/10 bg-black/30 text-slate-400 hover:text-white'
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
                className={`flex items-center justify-center gap-1.5 rounded-lg border py-2 text-xs font-bold transition ${
                  interactionMode === 'LOS'
                    ? 'border-emerald-400 bg-emerald-400/20 text-emerald-300'
                    : 'border-white/10 bg-black/30 text-slate-400 hover:text-white'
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
                    className="rounded border border-white/10 bg-white/5 px-2 py-1 text-[11px] text-slate-200 hover:bg-white/10"
                  >
                    攻出 → {sz.site}包点
                  </button>
                ))}
                {map.siteZones.map((sz) => (
                  <button
                    key={`preset-def-${sz.site}`}
                    type="button"
                    onClick={() => setClickPoints([map.defenderSpawn, sz.plantPoint])}
                    className="rounded border border-white/10 bg-white/5 px-2 py-1 text-[11px] text-slate-200 hover:bg-white/10"
                  >
                    防出 → {sz.site}包点
                  </button>
                ))}
              </div>
            )}

            {/* Live Feedback Box */}
            <div className="mt-3 space-y-1.5 rounded-lg border border-white/10 bg-black/35 p-3 text-xs">
              {lastClickInfo ? (
                <div className="flex items-center justify-between">
                  <span className="text-slate-300">
                    坐标{' '}
                    <span className="font-mono font-bold text-white">
                      ({lastClickInfo.point.x}, {lastClickInfo.point.y})
                    </span>{' '}
                    · {lastClickInfo.callout}
                  </span>
                  <span
                    className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                      lastClickInfo.walkable
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : 'bg-rose-500/20 text-rose-300'
                    }`}
                  >
                    {lastClickInfo.walkable ? 'WALKABLE' : 'WALL/BOX'}
                  </span>
                </div>
              ) : (
                <div className="text-slate-500">点击左侧地图任意位置查看坐标与物理状态...</div>
              )}

              {interactionMode === 'PATH' && clickPoints.length === 2 && (
                <div className="flex items-center justify-between border-t border-white/10 pt-1.5">
                  <span className="text-slate-300">
                    A* 拐点数 <strong className="text-[#00E5CC]">{debugPath.length}</strong> · 总长度{' '}
                    <strong className="font-mono text-white">
                      {Math.round(getPathLength(debugPath))}
                    </strong>
                  </span>
                  <span className="font-mono text-[10px] text-emerald-400">
                    {debugPath.length >= 2 ? 'NO WALL CLIP' : 'UNREACHABLE'}
                  </span>
                </div>
              )}

              {interactionMode === 'LOS' && debugLosRay && (
                <div className="flex items-center justify-between border-t border-white/10 pt-1.5">
                  <span className="text-slate-300">
                    视线距离{' '}
                    <strong className="font-mono text-white">
                      {Math.round(distance(debugLosRay.from, debugLosRay.to))}
                    </strong>
                  </span>
                  <span
                    className={`rounded px-2 py-0.5 font-mono text-[11px] font-bold uppercase ${
                      debugLosRay.result === 'clear'
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : debugLosRay.result === 'smoke'
                          ? 'bg-amber-500/20 text-amber-300'
                          : 'bg-rose-500/20 text-rose-300'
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
          <div className="rounded-xl border border-white/10 bg-[#10161F] p-4">
            <div className="mb-3 flex items-center gap-2 text-xs font-bold text-slate-200 uppercase">
              <Sparkles className="h-4 w-4 text-amber-400" />
              <span>一键触发技能与战斗特效</span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => triggerProSmokes('A')}
                className="flex items-center gap-2 rounded-lg border border-sky-400/30 bg-sky-500/10 px-3 py-2 text-xs font-bold text-sky-200 hover:bg-sky-500/20"
              >
                <NavigationIcon className="h-3.5 w-3.5 text-sky-400" />
                <span>烟雾球 (带计时环)</span>
              </button>
              <button
                type="button"
                onClick={triggerFlash}
                className="flex items-center gap-2 rounded-lg border border-yellow-400/30 bg-yellow-500/10 px-3 py-2 text-xs font-bold text-yellow-200 hover:bg-yellow-500/20"
              >
                <Zap className="h-3.5 w-3.5 text-yellow-300" />
                <span>闪光星芒爆裂波</span>
              </button>
              <button
                type="button"
                onClick={triggerRecon}
                className="flex items-center gap-2 rounded-lg border border-cyan-400/30 bg-cyan-500/10 px-3 py-2 text-xs font-bold text-cyan-200 hover:bg-cyan-500/20"
              >
                <Radar className="h-3.5 w-3.5 text-cyan-300" />
                <span>先锋侦察雷达脉冲</span>
              </button>
              <button
                type="button"
                onClick={triggerLockdown}
                className="flex items-center gap-2 rounded-lg border border-amber-400/30 bg-amber-500/10 px-3 py-2 text-xs font-bold text-amber-200 hover:bg-amber-500/20"
              >
                <ShieldAlert className="h-3.5 w-3.5 text-amber-300" />
                <span>奇乐大招 Lockdown</span>
              </button>
              <button
                type="button"
                onClick={triggerHuntersFury}
                className="flex items-center gap-2 rounded-lg border border-blue-400/30 bg-blue-500/10 px-3 py-2 text-xs font-bold text-blue-200 hover:bg-blue-500/20"
              >
                <Flame className="h-3.5 w-3.5 text-blue-300" />
                <span>猎枭大招激光光束</span>
              </button>
              <button
                type="button"
                onClick={triggerFirefight}
                className="flex items-center gap-2 rounded-lg border border-rose-400/30 bg-rose-500/10 px-3 py-2 text-xs font-bold text-rose-200 hover:bg-rose-500/20"
              >
                <Crosshair className="h-3.5 w-3.5 text-rose-400" />
                <span>交火弹道 &amp; 爆头飘字</span>
              </button>
            </div>
          </div>

          {/* Active POV Switcher */}
          <div className="rounded-xl border border-white/10 bg-[#10161F] p-4">
            <div className="mb-2 flex items-center justify-between text-xs font-bold text-slate-300">
              <span>导播 POV 焦点选手（点击高亮视野锥）</span>
              <span className="font-mono text-[10px] text-amber-300">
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
                    className={`rounded border px-2 py-1 text-[11px] font-bold transition ${
                      selected
                        ? 'border-amber-400 bg-amber-400/20 text-amber-200'
                        : p.teamSide === 'A'
                          ? 'border-[#FF4655]/30 bg-[#FF4655]/10 text-rose-200 hover:bg-[#FF4655]/20'
                          : 'border-[#00E5CC]/30 bg-[#00E5CC]/10 text-teal-200 hover:bg-[#00E5CC]/20'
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
