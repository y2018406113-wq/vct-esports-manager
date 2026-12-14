import type { JSX } from 'react';
import {
  WEAPON_ICON_IDS,
  WEAPON_ZH_NAMES,
  getWeaponZhName,
  isKnownWeaponId,
  resolveAbilityKillMeta,
  type AbilityIconCategory,
} from '../../utils/killFeedLabels';

export {
  WEAPON_ICON_IDS,
  WEAPON_ZH_NAMES,
  getWeaponZhName,
  isKnownWeaponId,
  resolveAbilityKillMeta,
  type AbilityIconCategory,
};

function WeaponSilhouetteSvg({
  weaponId,
  className = 'h-3.5 w-auto',
}: {
  weaponId: string;
  className?: string;
}): JSX.Element | null {
  const title = getWeaponZhName(weaponId);
  const commonProps = {
    fill: 'currentColor',
    role: 'img' as const,
    'aria-label': title,
    'data-weapon-svg': weaponId,
  };

  switch (weaponId) {
    // 1. Classic (标配): compact tactical pistol with squared slide & dust cover
    case 'classic':
      return (
        <svg viewBox="0 0 38 20" className={className} {...commonProps}>
          <title>{title}</title>
          <path d="M7 5 H31 V9 H20 V12.5 H14.5 V9.5 L12.5 17 H7.5 L9.8 9.2 H7 Z M15.2 9.5 V11.5 H18.5 V9.5 Z" fillRule="evenodd" />
          <rect x="28" y="3.8" width="2.2" height="1.2" rx="0.4" />
        </svg>
      );

    // 2. Shorty (短炮): compact sawed-off double-barrel
    case 'shorty':
      return (
        <svg viewBox="0 0 42 20" className={className} {...commonProps}>
          <title>{title}</title>
          <path d="M13 5 H38 V7.6 H24 V8.2 H37 V10.5 H22 L15 11.2 L10 16.2 H5 L9.5 10 L13 8.8 Z" />
          <rect x="19" y="10.8" width="4" height="2" rx="0.5" opacity="0.85" />
        </svg>
      );

    // 3. Frenzy (狂怒): machine pistol with extended mag & muzzle brake
    case 'frenzy':
      return (
        <svg viewBox="0 0 40 20" className={className} {...commonProps}>
          <title>{title}</title>
          <path d="M6 4.5 H28.5 V9 H19 V12.2 H14.2 V9.4 L12 18.2 H8.2 L10.2 9.2 H6 Z M15 9.4 V11.2 H17.8 V9.4 Z" fillRule="evenodd" />
          <rect x="29.5" y="4.8" width="4.5" height="3.6" rx="0.6" />
          <rect x="7.4" y="16.2" width="3.8" height="2.4" rx="0.4" />
        </svg>
      );

    // 4. Ghost (鬼魅): elongated suppressed pistol with crisp cylindrical silencer
    case 'ghost':
      return (
        <svg viewBox="0 0 50 20" className={className} {...commonProps}>
          <title>{title}</title>
          <path d="M5 5.6 H24.5 V9.5 H17.5 V12.5 H12.8 V9.8 L10.2 17 H5.6 L8.2 9.5 H5 Z M13.5 9.8 V11.5 H16.5 V9.8 Z" fillRule="evenodd" />
          <rect x="24.5" y="6.8" width="1.6" height="1.8" />
          <rect x="26.3" y="5.8" width="21" height="3.6" rx="1.2" />
        </svg>
      );

    case 'bandit':
      return (
        <svg viewBox="0 0 43 20" className={className} {...commonProps}>
          <title>{title}</title>
          <path d="M7 5L14 4H33L38 6V9H22L20 12H15L13 17H7L10 9H6Z M15 9.6V11H19L20 9.6Z" fillRule="evenodd"/>
          <path d="M27 5L32 3.6H35V5.5Z"/>
        </svg>
      );

    // 5. Sheriff (正义): heavy revolver with prominent cylinder & long underlug barrel
    case 'sheriff':
      return (
        <svg viewBox="0 0 46 20" className={className} {...commonProps}>
          <title>{title}</title>
          <path d="M5 9.5 L11.5 7.5 H13 V5.2 H22.5 V6 H42.5 V9.4 H23.5 L21.5 11.4 H19 V13.2 H13.8 V11.2 L11.5 11.8 L9.5 17.2 H4.8 L7.5 11 Z" />
          <rect x="13.8" y="5.6" width="8" height="5.2" rx="1.1" />
          <rect x="14.5" y="7.8" width="6.5" height="0.8" fill="#0B111A" opacity="0.45" />
          <rect x="39.5" y="4.2" width="2" height="1.8" />
        </svg>
      );

    // 6. Stinger (蜂刺): compact SMG with wire stock, foregrip & forward-angled mag
    case 'stinger':
      return (
        <svg viewBox="0 0 52 20" className={className} {...commonProps}>
          <title>{title}</title>
          <path d="M4 6.5 H14 V5 H35 V9.6 H28 L30.5 17.4 H26.8 L24.5 9.8 H20 L18.5 15.8 H15 L16.2 9.8 H12.5 L5 11.5 V9.5 L12 8.2 H4 Z" />
          <rect x="22" y="3.3" width="6.5" height="1.5" rx="0.4" />
          <rect x="35" y="6.2" width="9" height="2.4" rx="0.5" />
          <rect x="33" y="9.8" width="2.8" height="5" rx="0.6" />
        </svg>
      );

    // 7. Spectre (骇灵): suppressed SMG with collapsed stock & chunky silencer
    case 'spectre':
      return (
        <svg viewBox="0 0 58 20" className={className} {...commonProps}>
          <title>{title}</title>
          <path d="M5 6.2 H13.5 V5 H33.5 V9.8 H27.8 L29.8 17.2 H26 L24.2 9.8 H19.5 L18 16 H14.5 L15.8 9.8 H13 L6 11.2 V9.4 L12.5 8 H5 Z" />
          <rect x="20" y="3.4" width="6.5" height="1.4" rx="0.4" />
          <rect x="33.8" y="6.6" width="1.8" height="2" />
          <rect x="36" y="5.6" width="19" height="3.8" rx="1.2" />
        </svg>
      );

    // 8. Bucky (雄鹿): pump shotgun with long tube & ribbed pump forend
    case 'bucky':
      return (
        <svg viewBox="0 0 62 20" className={className} {...commonProps}>
          <title>{title}</title>
          <path d="M3 9 L14 7.5 L18 6 H32 V10.2 H21 L16 11.5 L5 14.5 L3 13 Z" />
          <rect x="32" y="6" width="27" height="1.8" rx="0.4" />
          <rect x="32" y="8.4" width="22" height="1.5" rx="0.3" />
          <rect x="34" y="8.2" width="11" height="3.1" rx="0.8" />
        </svg>
      );

    // 9. Judge (判官): tactical auto-shotgun with signature drum magazine
    case 'judge':
      return (
        <svg viewBox="0 0 60 20" className={className} {...commonProps}>
          <title>{title}</title>
          <path d="M3 7.5 L13 6.5 L15 5 H43 V9.6 H20 L17.5 16 H13.8 L15.5 9.8 H12 L4 12.5 Z" />
          <rect x="43" y="5.8" width="13.5" height="2.6" rx="0.5" />
          <circle cx="29" cy="13.4" r="4.3" />
          <circle cx="29" cy="13.4" r="1.4" fill="#0B111A" opacity="0.45" />
        </svg>
      );

    // 10. Bulldog (獠犬): bullpup rifle with rear magazine behind pistol grip
    case 'bulldog':
      return (
        <svg viewBox="0 0 60 20" className={className} {...commonProps}>
          <title>{title}</title>
          <path d="M4 5.5 H42 V9.4 H26.5 L24.5 16 H20.8 L22.2 9.4 H15.5 L14 16.5 H9.8 L11 9.5 H4 Z" />
          <rect x="24" y="3.3" width="7.5" height="2" rx="0.5" />
          <rect x="42" y="6.3" width="14" height="2" rx="0.4" />
          <rect x="31" y="9.4" width="6.5" height="1.5" rx="0.4" />
        </svg>
      );

    // 11. Guardian (戍卫): precision DMR with optic, straight mag & extra-long slender barrel
    case 'guardian':
      return (
        <svg viewBox="0 0 66 20" className={className} {...commonProps}>
          <title>{title}</title>
          <path d="M3 8.2 L15 6.8 L17 5.5 H36 V9.6 H29.5 V15.2 H25.2 V9.6 H21.5 L19.5 15.8 H16 L17.5 9.8 L14 10.5 L4 13.8 Z" />
          <rect x="22.5" y="3.4" width="6.5" height="1.8" rx="0.5" />
          <rect x="36" y="6.3" width="27" height="1.7" rx="0.4" />
          <rect x="60.5" y="5.8" width="3" height="2.7" rx="0.4" />
        </svg>
      );

    // 12. Phantom (幻影): suppressed M4-style rifle with sleek flat top, straight mag & long suppressor
    case 'phantom':
      return (
        <svg viewBox="0 0 66 20" className={className} {...commonProps}>
          <title>{title}</title>
          <path d="M3 6.5 L14.5 6.5 L16 5.2 H43.5 V9.2 H32.5 L34.2 16.2 H29.8 L28.2 9.4 H21.8 L19.8 15.8 H16.2 L17.8 9.4 H13.5 L4 12.2 Z" />
          <rect x="21" y="3.4" width="7" height="1.5" rx="0.4" />
          <rect x="43.8" y="6.4" width="1.6" height="1.8" />
          <rect x="45.8" y="5.5" width="17.5" height="3.5" rx="1.1" />
        </svg>
      );

    // 13. Vandal (狂徒): AK-pattern rifle with curved banana mag, angled stock & AK front sight triangle
    case 'vandal':
      return (
        <svg viewBox="0 0 66 20" className={className} {...commonProps}>
          <title>{title}</title>
          <path d="M3 8.2 L15.5 6.4 L17.5 5.2 H36.5 L38 6 H46 V9.4 H34 L32.2 10.2 C34.5 13 36.2 15.6 38.2 17.8 L33.5 18.6 C31.2 16 29.4 13 27.6 10 H21.8 L19.6 15.6 H16 L17.6 9.8 L14 10.5 L4.2 14 Z" />
          <rect x="46" y="6.3" width="15" height="1.7" rx="0.3" />
          <path d="M53.5 6.3 L55 3.6 H56.6 V6.3 Z" />
          <path d="M60.5 5.8 L63.5 5.5 V8.2 H60.5 Z" />
        </svg>
      );

    case 'warden':
      return (
        <svg viewBox="0 0 68 20" className={className} {...commonProps}>
          <title>{title}</title>
          <path d="M3 7L12 6H35L42 5.5H49V9H34L31 10V15H26L25 10H20L18 16H14L15 10H11L4 13Z"/>
          <rect x="23" y="2" width="17" height="3" rx=".8"/>
          <path d="M49 6.7H64V8.2H49Z M60 5.8H66V9H60Z"/>
        </svg>
      );

    // 14. Marshal (飞将): lever-action slim sniper with elevated scope
    case 'marshal':
      return (
        <svg viewBox="0 0 68 20" className={className} {...commonProps}>
          <title>{title}</title>
          <path d="M3 9 L16 7 L19 6 H35 V9.5 H24.5 L21.5 13.8 H17.5 L19.5 10 L14 10.8 L4.5 14 Z M18.5 10.2 L17.2 12.6 H20.8 L22 10.2 Z" fillRule="evenodd" />
          <rect x="22" y="2.6" width="14.5" height="2.2" rx="0.7" />
          <rect x="25" y="4.8" width="1.6" height="1.4" />
          <rect x="31.5" y="4.8" width="1.6" height="1.4" />
          <rect x="35" y="6.4" width="30" height="1.6" rx="0.4" />
        </svg>
      );

    // 15. Outlaw (莽侠): double-barrel sniper with twin stacked barrels & heavy scope
    case 'outlaw':
      return (
        <svg viewBox="0 0 68 20" className={className} {...commonProps}>
          <title>{title}</title>
          <path d="M3 8.8 L16 6.8 H29 V10.4 H21 L18.5 15.2 H14.8 L16.5 10.2 L12.5 11 L4 14 Z" />
          <rect x="21" y="2.2" width="15" height="2.5" rx="0.8" />
          <rect x="24" y="4.7" width="2" height="2.1" />
          <rect x="31" y="4.7" width="2" height="2.1" />
          <rect x="29" y="5.6" width="34" height="1.7" rx="0.4" />
          <rect x="29" y="7.7" width="32" height="1.6" rx="0.4" />
          <rect x="29" y="9.4" width="13" height="1.7" rx="0.5" />
        </svg>
      );

    // 16. Operator (冥驹): heavy sniper with large dual-bell scope, box mag, bipod & chunky muzzle brake
    case 'operator':
      return (
        <svg viewBox="0 0 74 20" className={className} {...commonProps}>
          <title>{title}</title>
          <path d="M3 7 L16 6.4 L18 5.4 H41 V10 H33.5 V14.8 H27.2 V10 H22 L20 15.6 H16.2 L18 10 H13 L4 12.8 Z" />
          <rect x="20" y="1.8" width="20.5" height="2.6" rx="0.8" />
          <rect x="19" y="1.4" width="4" height="3.3" rx="0.6" />
          <rect x="37" y="1.3" width="4.5" height="3.5" rx="0.6" />
          <rect x="24" y="4.4" width="1.8" height="1.2" />
          <rect x="34" y="4.4" width="1.8" height="1.2" />
          <rect x="41" y="6.1" width="26.5" height="2.1" rx="0.4" />
          <rect x="66.5" y="5.1" width="5" height="4" rx="0.6" />
          <path d="M39 10 L46 12.6 H48.5 L42 10 Z" />
        </svg>
      );

    // 17. Ares (战神): LMG with box mag & perforated barrel shroud
    case 'ares':
      return (
        <svg viewBox="0 0 64 20" className={className} {...commonProps}>
          <title>{title}</title>
          <path d="M3 7.2 L14 6.5 L16 5 H40 V10 H32.5 V16 H24.5 V10 H20 L18.2 15.6 H14.8 L16.2 10 H12.5 L4 12.4 Z" />
          <rect x="40" y="5.6" width="14" height="3.1" rx="0.5" />
          <rect x="54" y="6.4" width="7.5" height="1.6" rx="0.4" />
          <rect x="43" y="6.6" width="2" height="1.1" fill="#0B111A" opacity="0.5" />
          <rect x="47" y="6.6" width="2" height="1.1" fill="#0B111A" opacity="0.5" />
          <rect x="51" y="6.6" width="2" height="1.1" fill="#0B111A" opacity="0.5" />
        </svg>
      );

    // 18. Odin (奥丁): heavy MG with top carry handle, massive ammo box & dual barrel
    case 'odin':
      return (
        <svg viewBox="0 0 68 20" className={className} {...commonProps}>
          <title>{title}</title>
          <path d="M3 7.2 L13.5 6.4 L15.5 4.8 H45 V10.6 H36.5 V17.6 H24.5 V10.6 H19.8 L18 15.8 H14.4 L15.8 10.4 H12 L4 13 Z" />
          <path d="M21.5 4.8 L23.5 2 H35.5 L37.5 4.8 H35 L34 3.4 H25 L24 4.8 Z" />
          <rect x="45" y="5.6" width="19.5" height="2" rx="0.4" />
          <rect x="45" y="8" width="16" height="1.7" rx="0.4" />
        </svg>
      );

    // 19. Melee (近战): sleek tactical combat knife
    case 'melee':
      return (
        <svg viewBox="0 0 44 20" className={className} {...commonProps}>
          <title>{title}</title>
          <path d="M6 9.5 H17.5 V12.5 H6 C4.8 12.5 4.8 9.5 6 9.5 Z" />
          <rect x="17.5" y="7" width="2.2" height="7" rx="0.5" />
          <path d="M19.7 7.6 L37.5 7.6 L40.5 10.2 L33.5 12.2 L19.7 12.2 Z" />
          <line x1="22" y1="9.3" x2="32.5" y2="9.3" stroke="#0B111A" strokeWidth="0.9" opacity="0.45" />
        </svg>
      );

    default:
      return null;
  }
}

function AbilityKillSvg({
  category,
  labelZh,
  className = 'h-3.5 w-3.5',
}: {
  category: AbilityIconCategory;
  labelZh: string;
  className?: string;
}): JSX.Element {
  const commonProps = {
    fill: 'currentColor',
    role: 'img' as const,
    'aria-label': labelZh,
    'data-ability-svg': category,
  };

  switch (category) {
    case 'smoke':
      return (
        <svg viewBox="0 0 20 20" className={className} {...commonProps}>
          <title>{labelZh}</title>
          <path d="M6.2 15.2 H14.4 C16.4 15.2 17.8 13.7 17.8 11.8 C17.8 10.1 16.6 8.7 14.9 8.5 C14.3 5.8 12 4.2 9.4 4.2 C6.6 4.2 4.4 6.2 4.1 8.9 C2.9 9.4 2.2 10.6 2.2 12 C2.2 13.8 3.8 15.2 6.2 15.2 Z" />
        </svg>
      );

    case 'wall':
      return (
        <svg viewBox="0 0 20 20" className={className} {...commonProps}>
          <title>{labelZh}</title>
          <rect x="3" y="4" width="14" height="12" rx="1.5" fillOpacity="0.28" stroke="currentColor" strokeWidth="1.6" />
          <line x1="3" y1="10" x2="17" y2="10" stroke="currentColor" strokeWidth="1.6" />
          <line x1="10" y1="4" x2="10" y2="16" stroke="currentColor" strokeWidth="1.6" />
        </svg>
      );

    case 'flash':
      return (
        <svg viewBox="0 0 20 20" className={className} {...commonProps}>
          <title>{labelZh}</title>
          <path d="M10 1.5 L11.8 6.8 L17.2 4.5 L13.8 9.2 L18.5 11.5 L13 12.6 L14.8 17.8 L10 14.2 L5.2 17.8 L7 12.6 L1.5 11.5 L6.2 9.2 L2.8 4.5 L8.2 6.8 Z" />
        </svg>
      );

    case 'recon':
      return (
        <svg viewBox="0 0 20 20" className={className} {...commonProps}>
          <title>{labelZh}</title>
          <path d="M10 4.5 C5.4 4.5 2 10 2 10 C2 10 5.4 15.5 10 15.5 C14.6 15.5 18 10 18 10 C18 10 14.6 4.5 10 4.5 Z M10 13.2 C8.2 13.2 6.8 11.8 6.8 10 C6.8 8.2 8.2 6.8 10 6.8 C11.8 6.8 13.2 8.2 13.2 10 C13.2 11.8 11.8 13.2 10 13.2 Z" fillRule="evenodd" />
          <circle cx="10" cy="10" r="1.7" />
        </svg>
      );

    case 'molly':
      return (
        <svg viewBox="0 0 20 20" className={className} {...commonProps}>
          <title>{labelZh}</title>
          <path d="M10.8 2 C11.4 5.2 14.6 6.8 15.2 10.6 C15.7 13.8 13.4 17.2 9.8 17.4 C6.4 17.6 4.2 14.8 4.6 11.4 C4.9 9 6.6 7.3 7.5 5.4 C7.7 7.2 8.9 8.2 9.6 8.3 C8.8 6.2 9.4 3.8 10.8 2 Z" />
        </svg>
      );

    case 'blast':
      return (
        <svg viewBox="0 0 20 20" className={className} {...commonProps}>
          <title>{labelZh}</title>
          <path d="M10 2 L12.4 6.5 L17.5 5.2 L14.5 9.8 L18.5 13 L13 13.8 L13.5 18.2 L9.5 15 L5 17.8 L6.2 13 L1.8 11.2 L6 8.5 L4 3.8 L8.5 6.2 Z" />
        </svg>
      );

    case 'beam':
      return (
        <svg viewBox="0 0 28 20" className="h-3.5 w-auto" {...commonProps}>
          <title>{labelZh}</title>
          <path d="M2 8.4 H20.5 L18 5.2 L26.5 10 L18 14.8 L20.5 11.6 H2 Z" />
          <rect x="2" y="4.5" width="4" height="1.6" rx="0.5" opacity="0.65" />
          <rect x="2" y="13.9" width="4" height="1.6" rx="0.5" opacity="0.65" />
        </svg>
      );

    case 'blade':
      return (
        <svg viewBox="0 0 24 20" className="h-3.5 w-auto" {...commonProps}>
          <title>{labelZh}</title>
          <path d="M3 10.5 L15.5 3.5 L12.5 9.2 L21 7 L9.5 16 L11.5 11.5 Z" />
        </svg>
      );

    case 'lockdown':
      return (
        <svg viewBox="0 0 20 20" className={className} {...commonProps}>
          <title>{labelZh}</title>
          <polygon points="10,2 17,6 17,14 10,18 3,14 3,6" fill="none" stroke="currentColor" strokeWidth="1.8" />
          <circle cx="10" cy="10" r="2.6" />
        </svg>
      );
  }
}

export interface KillFeedWeaponOrAbilityIconProps {
  weaponId: string;
  killerAgentId?: string;
  abilityId?: string;
  abilityNameZh?: string;
  className?: string;
}

export function KillFeedWeaponOrAbilityIcon({
  weaponId,
  killerAgentId,
  abilityId,
  abilityNameZh,
  className = 'text-slate-100',
}: KillFeedWeaponOrAbilityIconProps) {
  if (isKnownWeaponId(weaponId)) {
    return (
      <span
        className={`inline-flex items-center ${className}`}
        title={getWeaponZhName(weaponId)}
      >
        <WeaponSilhouetteSvg weaponId={weaponId} className="h-3.5 w-auto" />
      </span>
    );
  }

  const abilityMeta = resolveAbilityKillMeta(
    weaponId,
    killerAgentId,
    abilityId,
    abilityNameZh,
  );
  if (abilityMeta) {
    return (
      <span
        className={`inline-flex items-center gap-1 ${className}`}
        title={abilityMeta.nameZh}
        data-testid="killfeed-ability-badge"
      >
        <AbilityKillSvg
          category={abilityMeta.category}
          labelZh={abilityMeta.nameZh}
          className="h-3.5 w-3.5"
        />
        <span className="text-[10px] font-bold tracking-tight">
          {abilityMeta.nameZh}
        </span>
      </span>
    );
  }

  // Graceful Chinese fallback for any unknown/abnormal weapon ID — never blank, never English
  const fallbackZh = getWeaponZhName(weaponId);
  return (
    <span
      className={`inline-flex items-center text-[10px] font-bold ${className}`}
      title={fallbackZh}
      data-testid="killfeed-zh-fallback"
    >
      {fallbackZh}
    </span>
  );
}
