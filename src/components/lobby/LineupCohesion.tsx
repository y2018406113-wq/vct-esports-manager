import { coachSkill } from '../../engine/HeadCoach';
import { Users } from 'lucide-react';
import type { Team } from '../../types';
import { cohesionAfterPractice } from '../../store/lineupCohesion';
import { useCareerStore } from '../../store/useCareerStore';

export function LineupCohesion({ team }: { team: Team }) {
  const userTeamId = useCareerStore((s) => s.userTeamId);
  const activePromise = useCareerStore((s) => (s.userTeamId === team.id ? s.coachOffice?.locker?.active : undefined));
  const value = team.lineupCohesion ?? 100;
  const gain = (maps: number) => Math.round(((cohesionAfterPractice(team, maps).lineupCohesion ?? 100) - value) * 10) / 10;
  const practice=coachSkill(team,'locker')>=83?2:1;
  const tone = value === 100 ? 'text-good' : 'text-warn';
  return <section data-testid="lineup-cohesion" aria-label="阵容磨合度"
    className="mb-3 flex min-w-0 flex-wrap items-center gap-x-5 gap-y-1.5 rounded-control border border-rule bg-raised px-4 py-3 text-copy">
    <div className="flex min-w-0 flex-1 basis-64 items-center gap-2 text-sm font-bold">
      <Users size={16} aria-hidden="true" className={tone} />
      <span className="text-ink">首发协同 · {value===100?'心领神会':value>=85?'默契':value>=65?'磨合':'重组'}</span>
      <div role="meter" aria-label="首发配合" aria-valuemin={0} aria-valuemax={100} aria-valuenow={value}
        className="h-1.5 min-w-4 flex-1 overflow-hidden rounded-full bg-line">
        <div className={'h-full rounded-full bg-current ' + tone} style={{ width: value + '%' }} />
      </div>
      <strong className={'tabular-nums ' + tone}>{value}%</strong>
    </div>
    <p className="text-caption leading-5">
      {team.roster.length < 5 ? '补齐首发后，参加正赛或约练培养默契。' : value === 100
        ? '首发十组搭档均已磨合。补枪或单人残局命中修正 +1%，快算执行加值 +0.004。已满级，约练不再叠加。'
        : <>首发有新搭档，补枪与转点配合较慢。保持五人同场，正赛 +{gain(2)}，确认约练一图 +{gain(practice)}。满级解锁补枪与残局加成。</>}
    </p>
    {userTeamId === team.id && activePromise && activePromise.status === 'active' && (
      <p className="basis-full text-xs text-warn" data-testid="cohesion-promise-note">
        出场约定进行中：{activePromise.handle}（{activePromise.matchesElapsed}/{activePromise.matchesTarget} 场）· 若安排其首发兑现承诺，将按既有规则重算十组搭档协同。
      </p>
    )}
  </section>;
}
