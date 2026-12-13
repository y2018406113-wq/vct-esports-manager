import { ClubMark } from './ClubMark';
import type { Team } from '../../types';

interface TeamBadgeProps {
  team: Pick<Team, 'shortName' | 'primaryColor' | 'secondaryColor' | 'name'>;
  size?: 'sm' | 'md' | 'lg';
}

export function TeamBadge({ team, size = 'md' }: TeamBadgeProps) {
  return <ClubMark team={team} size={size}/>;
}
