import type { CSSProperties } from 'react';
import type { Team } from '../../types';

/** Original letter shields, not licensed club insignia. */
export function ClubMark({ team, size }: {
  team: Pick<Team, 'shortName' | 'primaryColor' | 'name'>;
  size?: 'sm' | 'md' | 'lg';
}) {
  const code = team.shortName;
  const variation = (code.charCodeAt(0) + code.length) % 3;
  return (
    <span className={size ? 'club-mark team-badge' : 'club-mark'} aria-hidden={size ? undefined : true}
      data-size={size} title={size ? team.name : undefined} data-mark={variation}
      style={{ '--club-color': team.primaryColor, '--mark-length': Math.max(3, code.length) } as CSSProperties}>
      <span>{code}</span>
    </span>
  );
}
