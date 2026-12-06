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
      CN: ['XLG', 'EDG', 'FPX', 'TE', 'BLG', 'JDG', 'DRG', 'WOL', 'NOVA', 'WBG', 'AG', 'TYL'],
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

  it('strictly enforces 2026 Nov-Dec real VCT transfer shuffle across CN and international teams', () => {
    const handlesOf = (teamId: string) =>
      TEAMS_BY_ID[teamId]?.roster.map((p) => p.handle) ?? [];

    // CN transfers
    expect(handlesOf('xlg').sort()).toEqual(
      ['ZmjjKK', 'Zeus', 'd4v41', 'happywei', 'WsLeo'].sort(),
    );
    expect(handlesOf('blg')).toEqual(
      expect.arrayContaining(['whzy', 'Smoggy', 'nephh', 'Knight', 'rushia']),
    );
    expect(handlesOf('te')).toEqual(
      expect.arrayContaining(['CHICHOO', 'nobody', 'Nicc', 'Kai', 'deLb']),
    );
    expect(handlesOf('ag')).toEqual(
      expect.arrayContaining(['Jinggg', 'Spring', 'Shr1mp', 'K1ra', 'f4ngeer']),
    );
    expect(handlesOf('wbg')).toEqual(
      expect.arrayContaining(['Lysoar', 'Erv', 'Satoshi']),
    );
    expect(TEAMS_BY_ID['wbg']?.region).toBe('CN');
    expect(TEAMS_BY_ID['tec']).toBeUndefined();

    expect(handlesOf('edg')).toEqual(expect.arrayContaining(['stew', 'Jieni7']));
    for (const departed of ['ZmjjKK', 'Smoggy', 'CHICHOO', 'nobody']) {
      expect(handlesOf('edg')).not.toContain(departed);
    }
    expect(handlesOf('jdg')).toContain('glacier');
    expect(handlesOf('jdg')).not.toContain('stew');
    expect(handlesOf('tyl')).toEqual(
      expect.arrayContaining(['slowly', 'Splash', 'SiuFatBB', 'xihe']),
    );
    expect(handlesOf('tyl')).not.toContain('Erv');
    expect(handlesOf('wol')).not.toContain('Spring');
    expect(handlesOf('wol')).not.toContain('glacier');
    expect(handlesOf('wol')).not.toContain('aluba');
    expect(handlesOf('wol')).not.toContain('SiuFatBB');
    expect(handlesOf('drg')).toEqual(
      expect.arrayContaining(['Life', 'AAAAY']),
    );
    expect(handlesOf('drg')).not.toContain('Nicc');
    for (const fpxOld of ['Life', 'AAAAY', 'BerLIN', 'autumn', 'yosemite']) {
      expect(handlesOf('fpx')).not.toContain(fpxOld);
    }
    expect(handlesOf('nova')).toEqual(
      expect.arrayContaining(['GuanG', 'Ezeir', 'Green', 'qiutiaN', 'cb']),
    );

    // Pacific transfers
    expect(handlesOf('prx').sort()).toEqual(
      ['f0rsakeN', 'something', 'invy', 'PatMen', 'Primmie'].sort(),
    );
    expect(handlesOf('prx')).not.toContain('d4v41');
    expect(handlesOf('prx')).not.toContain('Jinggg');
    expect(handlesOf('gen')).toEqual(
      expect.arrayContaining(['t3xture', 'Karon', 'MaKo', 'Dambi']),
    );
    expect(handlesOf('drx').sort()).toEqual(
      ['Flicker', 'yong', 'XoNs', 'apeX', 'NGen'].sort(),
    );
    expect(handlesOf('t1').sort()).toEqual(
      ['stax', 'BuZz', 'iZu', 'crashies', 'TenZ'].sort(),
    );

    // Americas & EMEA transfers
    expect(handlesOf('sen')).toEqual(
      expect.arrayContaining(['OXY', 'brawk', 'keiko', 'Zellsis']),
    );
    expect(handlesOf('c9')).not.toContain('OXY');
    expect(handlesOf('g2').sort()).toEqual(
      ['trent', 'leaf', 'kiNgg', 'Sato', 'HYUNMIN'].sort(),
    );
    expect(handlesOf('nrg')).toContain('eeiu');
    expect(handlesOf('nrg')).not.toContain('brawk');
    expect(handlesOf('nrg')).not.toContain('keiko');
    expect(handlesOf('fnc').sort()).toEqual(
      ['kaajak', 'Cloud', 'valyn', 'marteen', 'Minny'].sort(),
    );
    expect(handlesOf('fnc')).not.toContain('Boaster');
    expect(handlesOf('fnc')).not.toContain('Alfajer');
    expect(handlesOf('m8')).not.toContain('marteen');
    expect(handlesOf('m8')).not.toContain('Minny');
  });

  it('configures realistic map side bias and distinct strong/weak map mastery + attack/defense ratings', () => {
    expect(MAPS.find((m) => m.id === 'ascent')?.defenseWinBias).toBe(0.55);
    expect(MAPS.find((m) => m.id === 'ascent')?.attackWinBias).toBe(0.45);
    expect(MAPS.find((m) => m.id === 'bind')?.defenseWinBias).toBe(0.52);
    expect(MAPS.find((m) => m.id === 'haven')?.attackWinBias).toBe(0.52);
    expect(MAPS.find((m) => m.id === 'lotus')?.attackWinBias).toBe(0.55);
    expect(MAPS.find((m) => m.id === 'lotus')?.defenseWinBias).toBe(0.45);

    for (const team of TEAMS_2026) {
      const vals = Object.values(team.mapMastery);
      expect(Math.max(...vals)).toBeGreaterThanOrEqual(88);
      expect(Math.min(...vals)).toBeLessThanOrEqual(70);
      expect(team.attackRating).toBeGreaterThanOrEqual(70);
      expect(team.defenseRating).toBeGreaterThanOrEqual(70);
      expect(team.transferNotes).toBeTruthy();
    }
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
