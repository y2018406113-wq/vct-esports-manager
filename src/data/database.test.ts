import { describe, expect, it } from 'vitest';
import {
  AGENTS,
  AGENTS_BY_ID,
  FREE_AGENTS_2026,
  MAPS,
  MAP_COORDINATE_SPACE,
  MAP_IDS,
  PLAYERS_2026,
  REGIONS,
  REGION_IDS,
  TEAMS_2026,
  TEAMS_BY_ID,
  VALID_AGENT_IDS,
  WEAPONS,
  WEAPONS_BY_ID,
} from './index';

describe('VCT 2026 Core Database Integrity', () => {
  it('contains 4 regions, 48 teams (12 per region, 6 Alpha + 6 Omega), and 240 unique starting players', () => {
    expect(REGIONS).toHaveLength(4);
    expect(REGION_IDS).toEqual(['CN', 'Pacific', 'Americas', 'EMEA']);
    for (const region of REGIONS) {
      expect(region.internationalSlots).toBe(2);
    }

    expect(TEAMS_2026).toHaveLength(48);
    expect(PLAYERS_2026).toHaveLength(240);

    const teamIds = new Set(TEAMS_2026.map((t) => t.id));
    expect(teamIds.size).toBe(48);

    const colorPairs = new Set(
      TEAMS_2026.map((t) => `${t.primaryColor.toUpperCase()}|${t.secondaryColor.toUpperCase()}`),
    );
    expect(colorPairs.size).toBe(48);

    const expectedTeamsByRegion: Record<(typeof REGION_IDS)[number], string[]> = {
      CN: ['XLG', 'EDG', 'FPX', 'TE', 'BLG', 'JDG', 'DRG', 'WOL', 'NOVA', 'TEC', 'AG', 'TYL'],
      Pacific: ['PRX', 'GEN', 'DRX', 'T1', 'RRQ', 'TS', 'TLN', 'ZETA', 'DFM', 'GE', 'NS', 'BME'],
      Americas: ['SEN', 'G2', 'NRG', 'LEV', 'KRU', 'LOUD', 'C9', '100T', 'EG', 'FUR', 'MIBR', '2G'],
      EMEA: ['FNC', 'TH', 'VIT', 'TL', 'FUT', 'NAVI', 'KC', 'BBL', 'GX', 'M8', 'KOI', 'APK'],
    };

    for (const regionId of REGION_IDS) {
      const regionTeams = TEAMS_2026.filter((t) => t.region === regionId);
      expect(regionTeams).toHaveLength(12);
      expect(regionTeams.filter((t) => t.group === 'Alpha')).toHaveLength(6);
      expect(regionTeams.filter((t) => t.group === 'Omega')).toHaveLength(6);

      const shortNames = regionTeams.map((t) => t.shortName).sort();
      expect(shortNames).toEqual([...expectedTeamsByRegion[regionId]].sort());
    }

    for (const team of TEAMS_2026) {
      expect(team.roster).toHaveLength(5);
      const roles = new Set(team.roster.map((p) => p.role));
      expect(roles.has('Duelist')).toBe(true);
      expect(roles.has('Initiator')).toBe(true);
      expect(roles.has('Controller')).toBe(true);
      expect(roles.has('Sentinel')).toBe(true);

      for (const player of team.roster) {
        expect(player.teamId).toBe(team.id);
      }
    }

    const playerIds = new Set(PLAYERS_2026.map((p) => p.id));
    const playerHandles = new Set(PLAYERS_2026.map((p) => p.handle.toLowerCase()));
    expect(playerIds.size).toBe(240);
    expect(playerHandles.size).toBe(240);

    for (const fa of FREE_AGENTS_2026) {
      expect(playerIds.has(fa.id)).toBe(false);
      expect(playerHandles.has(fa.handle.toLowerCase())).toBe(false);
    }
  });

  it('strictly enforces CN XLG starting 5 roster handles', () => {
    const xlg = TEAMS_BY_ID['xlg'];
    expect(xlg).toBeDefined();
    expect(xlg?.region).toBe('CN');
    expect(xlg?.shortName).toBe('XLG');

    const xlgHandles = xlg?.roster.map((p) => p.handle).sort();
    expect(xlgHandles).toEqual(
      ['ZmjjKK', 'Zeus', 'd4v41', 'happywei', 'WsLeo'].sort(),
    );
  });

  it('resolves every player and free agent agentPool in agents.ts and includes required agents', () => {
    const requiredAgents = [
      'jett',
      'raze',
      'neon',
      'iso',
      'omen',
      'viper',
      'brimstone',
      'astra',
      'sova',
      'fade',
      'skye',
      'kayo',
      'breach',
      'killjoy',
      'cypher',
      'vyse',
    ];

    expect(AGENTS.length).toBeGreaterThanOrEqual(16);
    for (const id of requiredAgents) {
      expect(AGENTS_BY_ID[id]).toBeDefined();
    }

    const kayo = AGENTS_BY_ID['kayo'];
    expect(kayo?.counters.some((c) => c.counterType === 'suppress')).toBe(true);

    for (const player of [...PLAYERS_2026, ...FREE_AGENTS_2026]) {
      expect(player.agentPool.length).toBeGreaterThanOrEqual(3);
      expect(player.agentPool.length).toBeLessThanOrEqual(5);
      for (const agentId of player.agentPool) {
        expect(VALID_AGENT_IDS.has(agentId)).toBe(true);
        expect(AGENTS_BY_ID[agentId]).toBeDefined();
      }
      expect(player.rating).toBeGreaterThanOrEqual(0);
      expect(player.rating).toBeLessThanOrEqual(99);
    }
  });

  it('includes all 13 core Valorant weapons with valid economics and damage bands', () => {
    const requiredWeapons = [
      'classic',
      'ghost',
      'sheriff',
      'spectre',
      'stinger',
      'bulldog',
      'guardian',
      'phantom',
      'vandal',
      'operator',
      'marshal',
      'judge',
      'odin',
    ];
    for (const weaponId of requiredWeapons) {
      expect(WEAPONS_BY_ID[weaponId]).toBeDefined();
    }
    for (const weapon of WEAPONS) {
      expect(weapon.damageFalloff.length).toBeGreaterThanOrEqual(1);
      expect(weapon.effectiveRangeMeters).toBeGreaterThan(0);
    }
  });

  it('provides mastery for all 4 maps on every team and valid 0-1000 map geometry', () => {
    expect(MAPS).toHaveLength(4);
    for (const team of TEAMS_2026) {
      for (const mapId of MAP_IDS) {
        const mastery = team.mapMastery[mapId];
        expect(mastery).toBeTypeOf('number');
        expect(mastery).toBeGreaterThanOrEqual(0);
        expect(mastery).toBeLessThanOrEqual(100);
      }
    }

    for (const map of MAPS) {
      expect(map.coordinateSpace).toBe(MAP_COORDINATE_SPACE);
      expect(map.siteZones.length).toBe(map.sites.length);
      expect(map.collisionPolygons.length).toBeGreaterThan(0);
      expect(map.smokeSpots.length).toBeGreaterThan(0);
      expect(map.retakeNodes.length).toBeGreaterThan(0);

      const nodeIds = new Set(map.navNodes.map((n) => n.id));
      for (const node of map.navNodes) {
        expect(node.position.x).toBeGreaterThanOrEqual(0);
        expect(node.position.x).toBeLessThanOrEqual(1000);
        expect(node.position.y).toBeGreaterThanOrEqual(0);
        expect(node.position.y).toBeLessThanOrEqual(1000);
        for (const neighborId of node.neighbors) {
          expect(nodeIds.has(neighborId)).toBe(true);
        }
      }
    }
  });
});
