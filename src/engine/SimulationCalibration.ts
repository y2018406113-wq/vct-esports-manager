import type { BuyTier, MapId, SiteId } from '../types';

/**
 * Tunable simulation calibration parameters derived from 200-map telemetry.
 * Strictly separated from EconomyManager monetary rules and the 60Hz loop structure.
 */
export interface MapTacticalCalibration {
  /** Attacker shot accuracy multiplier on this map (compensates lane geometry symmetry) */
  attackerHitScale: number;
  /** Defender shot accuracy multiplier on this map */
  defenderHitScale: number;
  /** Offset (sec) applied to default duration before execute triggers */
  defaultDurationBiasSec: number;
  /** Prefer deep back-site hold spots instead of exposed site-center anchors during default */
  preferBackHoldAnchor: boolean;
  /** Default execute priorities; manual calls and mid-round reads remain unrestricted. */
  openingSiteWeights?: Partial<Record<SiteId, number>>;
}

export const MAP_UNITS_TO_METERS = 0.085;

export const SMOKE_COMBAT_CALIBRATION = {
  /** 同烟仅本地互见；出烟奖励只给提前架住该方向的首发。 */
  contactMeters: 2.1,
  exitWindowSec: 0.42,
  preAimHalfAngleRad: Math.PI / 10,
  exitReactionScale: 0.55,
  exitFirstHitScale: 1.15,
  /** 声音只定位约 2 米的区域，不跟踪烟里移动的选手。 */
  soundCellUnits: 24,
  soundHitChance: 0.04,
  /** Rule 1 (Blind spam): max angular cone in radians from shooter crosshair */
  blindSpamAngleRad: Math.PI * 0.18,
  /** Rule 1 (Blind spam): max gunfight range in map units */
  blindSpamMaxDistUnits: 225,
  /** Rule 1 (Blind spam): trigger probability when fire cooldown is ready */
  blindSpamAttemptChance: 0.012,
  /** Rule 1 (Blind spam): flat hit chance without aiming modifiers */
  blindSpamHitChance: 0.01,
  /** Rule 1 (Blind spam): flat headshot chance */
  blindSpamHeadshotChance: 0.04,
  /** Through-smoke fire interval multiplier (slower cautious bursts instead of full-auto ping-pong) */
  smokeFireCooldownScale: 2.6,
  /** Rule 2 (Info): duration (sec) after clear-LOS teammate spot where through-smoke spray is informed */
  infoWindowSec: 0.75,
  /** Rule 3 (Return fire): duration (sec) after enemy shot where muzzle/sound locates enemy through smoke */
  returnFireWindowSec: 0.6,
  /** Rule 2 (Recon/trap reveal) hit multiplier through smoke */
  revealedSmokeHitScale: 0.13,
  /** Rule 2 (Teammate spot / refrag info) hit multiplier through smoke */
  infoSmokeHitScale: 0.031,
  /** Rule 3 (Return fire at tracer/sound) hit multiplier through smoke */
  returnFireSmokeHitScale: 0.031,
  /** Headshot tendency multiplier for informed through-smoke spray */
  infoSmokeHeadshotScale: 0.35,
} as const;

export const ECONOMY_TIER_CALIBRATION = {
  /** Global pistol hit multiplier (helps Eco punish Full slightly and balances R2 Force vs Eco) */
  pistolHitScale: 1.045,
  /** Global SMG slight dampening so R2 Force-vs-Eco converts ~78-82% */
  smgHitScale: 0.945,
  /** Eco vs Full underdog focus multiplier (targets 8%-15% pure Eco upset) */
  ecoVsFullHitScale: 1.095,
  /** Full vs Eco calm precision guard */
  fullVsEcoHitScale: 1.0,
  /** Force vs Eco (including R2 conversion) scaling */
  forceVsEcoHitScale: 0.955,
} as const;

export const DUEL_AND_SNOWBALL_CALIBRATION = {
  /** Nearby trade opportunity, modulated by team coordination (1.5–2.5 s). */
  refragWindowSec: 2.1,
  /** Outnumbered team (fewer alive players) tactical focus boost */
  outnumberedHitScale: 1.11,
  /** Outnumbered reaction acceleration (multiplier < 1 = faster react) */
  outnumberedReactScale: 0.87,
  /** Mild underdog trailing rounds boost (reduces blowouts while keeping OT in 8-15%) */
  trailingRoundFocusScale: 0.0028,
  maxTrailingFocusBonus: 0.02,
} as const;

export const POST_PLANT_CALIBRATION = {
  // 60 Hz match telemetry: first tap median 3.8s, completed retakes P95 20.7s.
  fuseSec: 21,
  // Start moving with enough room for the approach, clear and uninterrupted defuse.
  retakeApproachReserveSec: 10,
  delayPeekSec: 0.9,
  /** Synced retake wait baseline before defenders push site together */
  retakeSyncWaitBaseSec: 0.42,
  /** Movement speed multiplier for defenders executing post-plant retake */
  retakeMoveSpeedMult: 1.22,
  /** Retake composure bonus, reduced for the shorter fuse and coordinated post-plant tempo. */
  retakeDefenderHitScale: 1.10,
  /** Attacker post-plant crossfire hit multiplier */
  postPlantAttackerHitScale: 0.935,
} as const;

export const MAP_TACTICAL_CALIBRATION: Partial<Record<MapId, MapTacticalCalibration>> = {
  abyss: {
    attackerHitScale: 1.09,
    defenderHitScale: 0.91,
    defaultDurationBiasSec: -1.2,
    preferBackHoldAnchor: false,
  },
  bind: {
    attackerHitScale: 0.99,
    defenderHitScale: 1.01,
    defaultDurationBiasSec: 0.1,
    preferBackHoldAnchor: false,
  },
  corrode: {
    attackerHitScale: 0.915,
    defenderHitScale: 1.085,
    defaultDurationBiasSec: -0.1,
    preferBackHoldAnchor: false,
  },
  haven: {
    attackerHitScale: 1.02,
    defenderHitScale: 0.98,
    defaultDurationBiasSec: -1.0,
    preferBackHoldAnchor: false,
    // B's two defender links favor a late information-led hit, not a blind default.
    openingSiteWeights: { B: 0.55 },
  },
  lotus: {
    attackerHitScale: 1.005,
    defenderHitScale: 0.995,
    defaultDurationBiasSec: -0.25,
    preferBackHoldAnchor: false,
  },
  summit: {
    attackerHitScale: 1.07,
    defenderHitScale: 0.93,
    defaultDurationBiasSec: -2.0,
    preferBackHoldAnchor: false,
  },
  sunset: {
    attackerHitScale: 1.015,
    defenderHitScale: 0.985,
    defaultDurationBiasSec: -0.7,
    preferBackHoldAnchor: false,
  },
  // Retired map keeps neutral default
  ascent: {
    attackerHitScale: 1.0,
    defenderHitScale: 1.0,
    defaultDurationBiasSec: 0,
    preferBackHoldAnchor: false,
  },
};

export function getMapTacticalCalibration(
  mapId: string,
): MapTacticalCalibration {
  return (
    MAP_TACTICAL_CALIBRATION[mapId as MapId] ?? {
      attackerHitScale: 1.0,
      defenderHitScale: 1.0,
      defaultDurationBiasSec: 0,
      preferBackHoldAnchor: false,
    }
  );
}

export function getEconomyMatchupHitScale(
  ownBuyTier?: BuyTier,
  opponentBuyTier?: BuyTier,
): number {
  if (!ownBuyTier || !opponentBuyTier) return 1.0;
  if (ownBuyTier === 'Eco' && opponentBuyTier === 'Full') {
    return ECONOMY_TIER_CALIBRATION.ecoVsFullHitScale;
  }
  if (ownBuyTier === 'Full' && opponentBuyTier === 'Eco') {
    return ECONOMY_TIER_CALIBRATION.fullVsEcoHitScale;
  }
  if (ownBuyTier === 'Force' && opponentBuyTier === 'Eco') {
    return ECONOMY_TIER_CALIBRATION.forceVsEcoHitScale;
  }
  return 1.0;
}
