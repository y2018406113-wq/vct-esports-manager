import type { CSSProperties } from 'react';
import type { Team } from '../../types';

/** Original letter shields, not licensed club insignia. */
export function ClubMark({ team }: { team: Team }) {
  const code = team.shortName;
  const variation = (code.charCodeAt(0) + code.length) % 3;
  return (
    <span className="club-mark" aria-hidden="true" data-mark={variation}
      style={{ '--club-color': team.primaryColor, '--mark-length': Math.max(3, code.length) } as CSSProperties}>
      <span>{code}</span>
    </span>
  );
}
