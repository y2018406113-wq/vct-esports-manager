import { describe, expect, it } from 'vitest';
import { TEAMS_BY_ID } from '..';
import { applyBPVetoAction, autoCompleteBPVeto, createInitialBPVetoState } from '../../engine/BPEngine';
import { selectSeriesMaps, simulateSeriesResult } from '../../store/tournamentEngine';
import type { MapId } from '../../types';
import { resolveVctMapPool } from './vctMapPools';

describe('official VCT event map pools', () => {
  it('records Seoul without modern substitutions and makes Icebox available for score simulation', () => {
    const seoul = resolveVctMapPool({ year: 2024, event: 'champions', region: 'global' });
    expect(seoul.status).toBe('ready');
    if (seoul.status !== 'ready') throw new Error('Unexpected resolution');
    expect(seoul.pool.maps).toEqual(['abyss', 'ascent', 'bind', 'haven', 'icebox', 'lotus', 'sunset']);
    expect(seoul.playable).toContain('icebox');
    expect(seoul.pool.competitionPatch).toBe('9.02');
    expect(resolveVctMapPool({ year: 2024, event: 'champions', region: 'global', patch: '9.02' }))
      .toMatchObject({ pool: { id: seoul.pool.id } });
    expect(resolveVctMapPool({ year: 2024, event: 'champions', region: 'global', patch: '9.03' }).status)
      .toBe('unverified');
  });

  it('applies the 9.00 Abyss-for-Split rotation only to 2024 CN Stage 2 playoffs', () => {
    const cn = { year: 2024, region: 'cn', event: 'stage-2', phase: 'playoffs' } as const;
    expect(resolveVctMapPool(cn)).toMatchObject({
      status: 'ready',
      pool: {
        id: '2024-cn-stage-2-playoffs-v1', competitionPatch: '9.00',
        maps: ['abyss', 'ascent', 'bind', 'haven', 'icebox', 'lotus', 'sunset'],
      },
    });
    expect(resolveVctMapPool({ ...cn, patch: '9.00' })).toMatchObject({ pool: { id: '2024-cn-stage-2-playoffs-v1' } });
    for (const scope of [
      { ...cn, phase: 'regular' }, { ...cn, phase: undefined },
      { ...cn, patch: '8.11' }, { ...cn, patch: '9.02' },
    ] as const) {
      expect(resolveVctMapPool(scope).status).toBe('unverified');
    }
    expect(resolveVctMapPool({ ...cn, region: 'pacific' })).toMatchObject({pool: {id: '2024-pacific-stage-2-playoffs-v1'}});
    expect(resolveVctMapPool({ ...cn, region: 'pacific', patch: '8.11' }).status).toBe('unverified');
    expect(resolveVctMapPool({ ...cn, phase: 'regular', week: 1 })).toMatchObject({pool: {maps: expect.arrayContaining(['breeze', 'split'])}});
    expect(resolveVctMapPool({ ...cn, phase: 'regular', week: 2 })).toMatchObject({pool: {maps: expect.arrayContaining(['haven', 'split'])}});
  });

  it('keeps the sourced Madrid and Shanghai snapshots separate even when the lists match', () => {
    const scope = { year: 2024, region: 'global' } as const;
    const madrid = resolveVctMapPool({ ...scope, event: 'masters-1' });
    const shanghai = resolveVctMapPool({ ...scope, event: 'masters-2' });
    if (madrid.status !== 'ready' || shanghai.status !== 'ready') throw new Error('Unexpected resolution');
    expect(madrid.pool.maps).toEqual(['ascent', 'bind', 'breeze', 'icebox', 'lotus', 'split', 'sunset']);
    expect(shanghai.pool.maps).toEqual(madrid.pool.maps);
    expect(shanghai.pool.id).not.toBe(madrid.pool.id);
    expect(shanghai.pool.source).not.toBe(madrid.pool.source);
    expect(madrid.playable).toEqual(madrid.pool.maps);
  });

  it('uses different pools for separate 2025 and 2026 Masters and EMEA/CN stages', () => {
    const scope = { year: 2025, region: 'global' } as const;
    const bangkok = resolveVctMapPool({ ...scope, event: 'masters-1' });
    const toronto = resolveVctMapPool({ ...scope, event: 'masters-2' });
    // Fracture and Pearl are registered as score-only maps, so pools that
    // include them now resolve ready instead of missing-maps.
    expect(bangkok).toMatchObject({ status: 'ready', pool: { id: '2025-masters-bangkok-v1' } });
    expect(bangkok.status === 'ready' && bangkok.playable).toEqual(
      ['abyss', 'bind', 'haven', 'fracture', 'lotus', 'pearl', 'split']);
    expect(toronto).toMatchObject({ status: 'ready', pool: { id: '2025-masters-toronto-v1' } });
    expect(resolveVctMapPool({ ...scope, year: 2026, event: 'masters-2' }))
      .toMatchObject({ status: 'ready', pool: { id: '2026-masters-london-v1' } });
    expect(resolveVctMapPool({ year: 2025, region: 'emea', event: 'stage-1', phase: 'playoffs' }))
      .toMatchObject({ status: 'ready', pool: { id: '2025-emea-stage-1-v1' } });
    expect(resolveVctMapPool({ year: 2025, region: 'emea', event: 'stage-2' }))
      .toMatchObject({ status: 'ready' });
  });

  it('resolves the sourced 2025 CN stage pools for regular season and playoffs', () => {
    for (const phase of ['regular', 'playoffs'] as const) {
      expect(resolveVctMapPool({ year: 2025, region: 'cn', event: 'stage-1', phase }))
        .toMatchObject({ status: 'ready', pool: { id: '2025-cn-stage-1-v1',
          maps: ['ascent', 'fracture', 'haven', 'icebox', 'lotus', 'pearl', 'split'] } });
      expect(resolveVctMapPool({ year: 2025, region: 'cn', event: 'stage-2', phase }))
        .toMatchObject({ status: 'ready', pool: { id: '2025-cn-stage-2-v1',
          maps: ['corrode', 'lotus', 'icebox', 'haven', 'bind', 'ascent', 'sunset'] } });
    }
    // CN pools are not borrowed by other regions or adjacent events.
    expect(resolveVctMapPool({ year: 2025, region: 'pacific', event: 'stage-1' })).toMatchObject({pool: {id: '2025-pacific-stage-1-v1'}});
    expect(resolveVctMapPool({ year: 2025, region: 'cn', event: 'kickoff' })).toMatchObject({pool: {id: '2025-cn-kickoff-v1'}});
  });

  it('uses the 2026 CN Stage 1 phase-specific pools', () => {
    const scope = { year: 2026, region: 'cn', event: 'stage-1' } as const;
    expect(resolveVctMapPool({ ...scope, phase: 'regular' })).toMatchObject({
      status: 'ready', pool: { competitionPatch: '12.05' },
      playable: ['bind', 'breeze', 'fracture', 'haven', 'lotus', 'pearl', 'split'],
    });
    expect(resolveVctMapPool({ ...scope, phase: 'playoffs' })).toMatchObject({
      status: 'ready', pool: { competitionPatch: '12.08' },
      playable: ['ascent', 'breeze', 'fracture', 'haven', 'lotus', 'pearl', 'split'],
    });
  });

  it('does not borrow a regular-season pool for playoffs or a future event', () => {
    const scope = { year: 2026, region: 'pacific', event: 'stage-2' } as const;
    expect(resolveVctMapPool({ ...scope, phase: 'regular', patch: '13.01' }))
      .toMatchObject({ pool: { id: '2026-pacific-stage-2-regular-13.01-v1' } });
    expect(resolveVctMapPool({ ...scope, phase: 'regular', patch: '13.02' }))
      .toMatchObject({ pool: { id: '2026-pacific-stage-2-regular-13.02-v1' } });
    expect(resolveVctMapPool({ ...scope, phase: 'regular' }).status).toBe('unverified');
    expect(resolveVctMapPool({ ...scope, phase: 'regular', patch: '13.04' }).status).toBe('unverified');
    const playoffs = resolveVctMapPool({ ...scope, phase: 'playoffs', patch: '13.04' });
    expect(playoffs).toMatchObject({status: 'ready', pool: {id: '2026-pacific-stage-2-playoffs-v1'}});
    expect(playoffs.status === 'ready' && playoffs.playable).toContain('abyss');
    expect(playoffs.status === 'ready' && playoffs.playable).not.toContain('breeze');
    expect(resolveVctMapPool({ ...scope, phase: 'playoffs', patch: '13.01' }).status).toBe('unverified');
    expect(resolveVctMapPool({ year: 2027, region: 'global', event: 'champions' }).status).toBe('unverified');
  });

  it('uses Paris on 11.05 and the official 2025 EMEA Stage 2 pool for fixture 511577', () => {
    const paris = { year: 2025, region: 'global', event: 'champions' } as const;
    expect(resolveVctMapPool({ ...paris, patch: '11.05' })).toMatchObject({status: 'ready', playable: ['abyss', 'ascent', 'bind', 'corrode', 'haven', 'lotus', 'sunset']});
    expect(resolveVctMapPool({ ...paris, patch: '11.04' }).status).toBe('unverified');
    const emea = { year: 2025, region: 'emea', event: 'stage-2', phase: 'regular' } as const;
    expect(resolveVctMapPool({ ...emea, sourceId: '511577' })).toMatchObject({ status: 'ready',
      playable: ['corrode', 'lotus', 'icebox', 'haven', 'bind', 'ascent', 'sunset'] });
    expect(resolveVctMapPool({ ...emea, sourceId: '511576' }).status).toBe('ready');
  });
});

describe('explicit match pool contract (synthetic fixture, not an official event)', () => {
  const pool = ['ascent', 'abyss', 'bind', 'haven', 'lotus', 'sunset', 'corrode'] as const;
  const teamA = { ...TEAMS_BY_ID.edg!, mapMastery: { ...TEAMS_BY_ID.edg!.mapMastery, ascent: 99 } };
  const teamB = { ...TEAMS_BY_ID.prx!, mapMastery: { ...TEAMS_BY_ID.prx!.mapMastery, ascent: 95 } };

  it.each([3, 5] as const)('restricts BO%i BP and quick simulation to the explicit pool', (bestOf) => {
    const initial = createInitialBPVetoState({ bestOf, teamA, teamB, mapPool: pool });
    expect(initial.availableMaps).toEqual(pool);
    expect(initial.deciderPool).toEqual(pool);
    expect(() => applyBPVetoAction(initial, { mapId: 'summit' })).toThrow();
    const interactive = autoCompleteBPVeto(initial);
    const quick = selectSeriesMaps(teamA, teamB, bestOf, false, pool);
    const result = simulateSeriesResult(teamA, teamB, bestOf, () => 0.37, { mapPool: pool });
    for (const ids of [interactive.pickedMaps.map(({ mapId }) => mapId), quick]) {
      expect(ids).toHaveLength(bestOf);
      expect(new Set(ids).size).toBe(bestOf);
      ids.forEach((id) => expect(pool).toContain(id));
    }
    expect(result.mapResults.map(({ mapId }) => mapId)).toEqual(quick.slice(0, result.mapResults.length));
    expect(quick).toContain('ascent');
  });

  it('fails closed for missing, duplicate and not yet playable map IDs', () => {
    const invalid: readonly (readonly MapId[])[] = [
      pool.slice(1), [...pool.slice(1), 'corrode'], [...pool.slice(1), 'not-a-map' as MapId],
    ];
    for (const mapPool of invalid) {
      expect(() => createInitialBPVetoState({ bestOf: 3, teamA, teamB, mapPool })).toThrow(/distinct playable/);
      expect(() => simulateSeriesResult(teamA, teamB, 5, Math.random, { mapPool })).toThrow(/distinct playable/);
    }
  });
});
