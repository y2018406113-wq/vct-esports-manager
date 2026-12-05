import { useState } from 'react';
import { SeasonHub, TeamRosterModal, TeamSelectLobby } from './components/lobby';
import { useCareerStore } from './store';
import type { Team } from './types';

export function App() {
  const phase = useCareerStore((s) => s.phase);
  const userTeamId = useCareerStore((s) => s.userTeamId);
  const startNewCareer = useCareerStore((s) => s.startNewCareer);
  const [inspectedTeam, setInspectedTeam] = useState<Team | null>(null);

  return (
    <div className="min-h-screen bg-[#0B0F14] text-[#ECE8E1]">
      {phase === 'LOBBY' ? (
        <TeamSelectLobby onInspectTeam={(team) => setInspectedTeam(team)} />
      ) : (
        <SeasonHub onInspectTeam={(team) => setInspectedTeam(team)} />
      )}

      <TeamRosterModal
        team={inspectedTeam}
        onClose={() => setInspectedTeam(null)}
        isUserTeam={inspectedTeam !== null && inspectedTeam.id === userTeamId}
        onSelectTeam={
          phase === 'LOBBY' ? (teamId) => startNewCareer(teamId) : undefined
        }
      />
    </div>
  );
}

export default App;
