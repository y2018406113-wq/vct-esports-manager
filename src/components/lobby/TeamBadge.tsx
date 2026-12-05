import type { Team } from '../../types';

interface TeamBadgeProps {
  team: Pick<Team, 'shortName' | 'primaryColor' | 'secondaryColor' | 'name'>;
  size?: 'sm' | 'md' | 'lg';
}

export function TeamBadge({ team, size = 'md' }: TeamBadgeProps) {
  const sizeClasses =
    size === 'sm'
      ? 'h-8 w-8 text-[11px]'
      : size === 'lg'
        ? 'h-14 w-14 text-base'
        : 'h-10 w-10 text-xs';

  return (
    <div
      className={`relative flex shrink-0 items-center justify-center overflow-hidden rounded border border-white/15 font-black tracking-wider uppercase shadow-inner ${sizeClasses}`}
      style={{
        background: `linear-gradient(135deg, ${team.primaryColor}33 0%, #111821 70%, ${team.secondaryColor}26 100%)`,
        boxShadow: `inset 0 0 0 1px ${team.primaryColor}55`,
      }}
      title={team.name}
    >
      <span
        className="absolute top-0 left-0 h-1 w-full"
        style={{ backgroundColor: team.primaryColor }}
      />
      <span className="relative z-10 text-white drop-shadow">{team.shortName}</span>
    </div>
  );
}
