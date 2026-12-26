import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import { TEAMS_BY_ID } from '../../data';
import { createInitialBPVetoState } from '../../engine/BPEngine';
import { useCareerStore } from '../../store';
import { allMatchReports } from '../../store/matchReports';
import type { MatchReport, ScheduleMatch } from '../../types';
import { ScoutBrief, OpponentFile } from '../bp/ScoutBrief';
import { ClubComparison } from './ClubComparison';
import { MapPractice } from './MapPractice';
import { scoutVeto } from '../bp/scouting';
import { mapComparisons, VetoBoard } from '../bp/VetoBoard';
import { customStarterLock } from './customDraftLock';
import { seasonRecords } from './seasonRecord';

const us = TEAMS_BY_ID.xlg!, them = TEAMS_BY_ID.edg!;

describe('生涯界面 QA', () => {
  afterEach(() => useCareerStore.getState().resetStore());

  it('双方熟练度、差值、可访问名称与对手报告至多一位小数，不改原始值', () => {
    const veto = createInitialBPVetoState({ bestOf: 3,
      teamA: { ...us, attackRating: 76.124, mapMastery: { ...us.mapMastery, bind: 77.8, lotus: 83.123 } },
      teamB: { ...them, defenseRating: 76.798, mapMastery: { ...them.mapMastery, bind: 78, lotus: 82 } },
    });
    veto.availableMaps = ['bind', 'lotus'];
    expect(scoutVeto(veto)?.best).toMatchObject({ id: 'bind', gap: -0.2 });
    expect(mapComparisons(veto, veto.availableMaps, 'advantage')[0]?.gap).toBe(1.1);
    const html = renderToStaticMarkup(<>
      <VetoBoard veto={veto} mapPool={veto.availableMaps} matchId="qa" games={[]} isCareerMatch={false} onChoose={() => {}} />
      <ScoutBrief veto={veto} onChoose={() => {}} onAuto={() => {}} />
      <OpponentFile us={veto.teamA} them={veto.teamB} historical={false} hasFixture={false} />
    </>);
    expect(html).toContain('熟练度落后 0.2');
    expect(html).toContain('我方落后 0.2');
    expect(html).toContain('76.8');
    expect(html.replace(/<[^>]*>/g, '')).not.toMatch(/\d+\.\d{2,}/);
    expect(veto.teamA.mapMastery.lotus).toBe(83.123);
  });

  it('赛季战报与赛程去重，冠军赛计入全年胜负、图差与小分差，不改资格积分', () => {
    useCareerStore.getState().startNewCareer(us.id, 'qa-standings');
    const state = useCareerStore.getState();
    const fixture: ScheduleMatch = { id: 'ch-po-gf', stage: 'CHAMPIONS_PLAYOFFS', round: 1, bestOf: 5,
      teamAId: us.id, teamBId: them.id, status: 'COMPLETED', winnerId: them.id, teamAMapsWon: 0, teamBMapsWon: 3,
      mapResults: (['bind', 'haven', 'lotus'] as const).map(mapId => ({ mapId,
        winnerId: them.id, teamAScore: 11, teamBScore: 13, mvpPlayerId: '' })) };
    const first: MatchReport = { id: 'ko', year: state.seasonYear, teamA: them, teamB: us,
      score: [0, 2], maps: [['bind', 2, 13], ['haven', 8, 13]], players: [] };
    const before = state.getChampionshipPointsBoard('CN');
    const reports = Object.values(allMatchReports({ ...state, matchReports: { ko: first },
      championsShanghai: { qualifiers: [], gslGroups: { A: [], B: [], C: [], D: [] },
        gslMatches: [], playoffMatches: [fixture, { ...fixture, id: 'next', status: 'PENDING' }], championTeamId: them.id },
      playoffsBracket: [fixture] }));
    expect(reports).toHaveLength(2);
    const rows = seasonRecords([...reports, first, { ...first, year: first.year - 1, id: 'other' },
      { ...first, id: 'unplayed', score: [0, 0] }], first.year);
    expect(rows.get(us.id)).toEqual({ seriesWins: 1, seriesLosses: 1, mapDiff: -1, roundDiff: 10 });
    expect(rows.get(them.id)).toEqual({ seriesWins: 1, seriesLosses: 1, mapDiff: 1, roundDiff: -10 });
    expect(state.getChampionshipPointsBoard('CN')).toEqual(before);
  });

  it('名单一锁即告知自创直接入队禁用原因、允许的去向和下次窗口', () => {
    const get = useCareerStore.getState;
    get().startNewCareer(us.id, 'qa-starter');
    expect(customStarterLock(get())).toBe('');
    expect(get().closeTransferWindow().ok).toBe(true);
    expect(customStarterLock(get())).toMatch(/名单锁定期.*自由市场.*下次开窗/);
  });


  it('formats team tactical ratings everywhere in the comparison and exposes compact focus buttons', () => {
    const get = useCareerStore.getState;
    get().startNewCareer(us.id, 'qa-tactical-display');
    const state=get();
    const first={...state.teams[us.id]!,attackRating:75.10000000000003,defenseRating:75.04};
    const second={...them,attackRating:91.52064335418,defenseRating:89.4006738761};
    useCareerStore.setState({teams:{...state.teams,[first.id]:first}});
    const comparison=renderToStaticMarkup(<ClubComparison team={first} challenger={second} onChoose={()=>{}} onClose={()=>{}}/>);
    expect(comparison).toContain('75.1</dd>');
    expect(comparison).toContain('75.0</dd>');
    expect(comparison).toContain('91.5</dd>');
    expect(comparison).toContain('89.4</dd>');
    expect(comparison).not.toContain('75.10000000000003');
    const training=renderToStaticMarkup(<MapPractice career={get()}/>);
    expect(training).toMatch(/aria-pressed="true"[^>]*>偏攻（先攻）<\/button>/);
    expect(training).toMatch(/aria-pressed="false"[^>]*>偏守（先守）<\/button>/);
    expect(first.attackRating).toBe(75.10000000000003);
  });
});
