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
      className={`team-badge relative flex shrink-0 items-center justify-center overflow-hidden border border-white/15 uppercase ${sizeClasses}`}
      style={{
        background: `linear-gradient(145deg, ${team.primaryColor}55, #131b26 68%, ${team.secondaryColor}33)`,
        boxShadow: `inset 0 0 0 1px ${team.primaryColor}55`,
      }}
      title={team.name}
    >
      <span
        className="absolute inset-y-0 left-0 w-0.5"
        style={{ backgroundColor: team.primaryColor }}
      />
      <span className="relative z-10 text-white drop-shadow">{team.shortName}</span>
    </div>
  );
}
