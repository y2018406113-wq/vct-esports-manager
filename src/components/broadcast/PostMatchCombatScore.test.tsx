import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { TEAMS_BY_ID } from '../../data';
import type { Bo3ProgressState, CombatPlayerTotals, MapScoreRecord } from '../../types';
import { PostMatchSummaryModal } from './PostMatchSummaryModal';

const player = (id: string, handle: string, teamSide: 'A' | 'B', acsPoints: number): CombatPlayerTotals => ({
  playerId: id, handle, teamSide, agentId: 'jett', kills: 10, deaths: 8, assists: 0,
  damageDealt: 2400, firstKills: 2, clutchesWon: 0, roundsPlayed: 20, acsRounds: 20, acsPoints,
});
const players = [player('a', 'happywei', 'A', 4800), player('b', '败方全场最高', 'B', 5100),
  ...(['A','B'] as const).flatMap(side=>Array.from({length:4},(_,i)=>player(side+i,side+i,side,3000)))];
const base: MapScoreRecord = { mapId: 'haven', winnerId: 'xlg', teamAScore: 13, teamBScore: 7, mvpPlayerId: 'b' };
const bo3: Bo3ProgressState = {
  seriesId: null, bestOf: 3, currentMapIndex: 0, mapOrder: ['haven'], teamAMapsWon: 2, teamBMapsWon: 0, mapScores: [],
};
const render = (mapScoreRecords: MapScoreRecord[], seriesTotals = players) => renderToStaticMarkup(
  <PostMatchSummaryModal teamA={TEAMS_BY_ID.xlg!} teamB={TEAMS_BY_ID.edg!} bo3={bo3}
    mapScoreRecords={mapScoreRecords} seriesTotals={seriesTotals} isCareerMatch={false} onConfirmAndReturn={() => {}}/>,
);

it('XLG 胜方 happywei 获 MVP，败方最高 ACS 仅获 SVP，旧断点的错误分图徽章不复用', () => {
  const html = render([{ ...base, playerTotals: players,
    combatAwards: { mvpPlayerId: 'b', svpPlayerId: 'b', teamMvpPlayerIds: { A: 'a', B: 'b' } },
  }]);
  expect(html.match(/data-testid="series-row-mvp"/g)).toHaveLength(1);
  expect(html.match(/data-testid="series-row-svp"/g)).toHaveLength(1);
  expect(html).not.toContain('series-row-team-mvp');
  expect(html).toMatch(/series-match-mvp[^>]*>.*?happywei<\/strong>.*?ACS 240/);
  expect(html).toMatch(/map-combat-mvp[^>]*>MVP.*?happywei.*?SVP.*?败方全场最高/);
});

it('有旧地图或仅比分地图时不把局部或历史 MVP 显示成全场 ACS MVP', () => {
  const html = render([base, { ...base, mapId: 'icebox' }]);
  expect(html).toContain('acs-incomplete');
  expect(html).not.toContain('series-match-mvp');
  expect(html).not.toContain('series-row-mvp');
  expect(html).toContain('data-label="ACS"');
});
