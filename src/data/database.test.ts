import { describe, expect, it } from 'vitest';
import {
  AGENTS,
  AGENTS_BY_ID,
  ALL_MAPS,
  ALL_MAP_IDS,
  FREE_AGENTS_2026,
  MAPS,
  MAPS_BY_ID,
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
      CN: ['XLG', 'BLG', 'TE', 'AG', 'EDG', 'WBG', 'JDG', 'TYL', 'DRG', 'NOVA', 'AQ', 'FPX'],
      Pacific: ['PRX', 'GEN', 'T1', 'RRQ', 'ZETA', 'CR', 'FS', 'GAM', 'VARREL', 'DFM', 'BTS', 'NS'],
      Americas: ['SEN', 'G2', 'NRG', 'LEV', 'KRU', 'LOUD', '100T', 'MIBR', 'SRB', '2G', '9Z', 'YFP'],
      EMEA: ['FNC', 'TH', 'VIT', 'TL', 'FUT', 'KC', 'BBL', 'M8', 'BAR', 'MDR', 'GS', 'MMM'],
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

  it('strictly enforces the 2027 VCT roster restructure (Dec 2026 audit vs vlr)', () => {
    const handlesOf = (teamId: string) =>
      TEAMS_BY_ID[teamId]?.roster.map((p) => p.handle) ?? [];

    // CN transfers
    expect(handlesOf('xlg').sort()).toEqual(
      ['ZmjjKK', 'Zeus', 'd4v41', 'happywei', 'WsLeo'].sort(),
    );
    expect(handlesOf('blg')).toEqual(
      expect.arrayContaining(['whzy', 'Smoggy', 'nephh', 'Knight', 'alvinboy']),
    );
    expect(handlesOf('blg')).not.toContain('rushia');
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
    expect(TEAMS_BY_ID['wol']).toBeUndefined();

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
    expect(handlesOf('drg')).toEqual(
      expect.arrayContaining(['Life', 'AAAAY']),
    );
    expect(handlesOf('drg')).not.toContain('Nicc');
    for (const fpxOld of ['Life', 'AAAAY', 'BerLIN', 'autumn', 'yosemite']) {
      expect(handlesOf('fpx')).not.toContain(fpxOld);
    }
    expect(handlesOf('nova')).toEqual(
      expect.arrayContaining(['GuanG', 'Ezeir', 'swagzor', 'qiutiaN', 'cb']),
    );
    expect(handlesOf('nova')).not.toContain('Green');
    expect(handlesOf('aq')).toEqual(
      expect.arrayContaining(['S1Mon', 'Juicy', '5CM', 'Yanggg', 'koalanoob']),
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
    expect(handlesOf('gen')).not.toContain('Munchkin');
    expect(handlesOf('t1').sort()).toEqual(
      ['stax', 'BuZz', 'iZu', 'crashies', 'TenZ'].sort(),
    );
    expect(handlesOf('bts')).toEqual(
      expect.arrayContaining(['NcSlasher', 'kellyS', 'naTz']),
    );
    expect(handlesOf('gam')).toContain('crazyguy');
    for (const gone of ['drx', 'ts', 'tln', 'ge', 'bme']) {
      expect(TEAMS_BY_ID[gone]).toBeUndefined();
    }

    // Americas & EMEA transfers
    expect(handlesOf('sen')).toEqual(
      expect.arrayContaining(['OXY', 'brawk', 'keiko', 'johnqt', 'canezerra']),
    );
    expect(handlesOf('sen')).not.toContain('Zellsis');
    expect(handlesOf('g2').sort()).toEqual(
      ['trent', 'leaf', 'kiNgg', 'Sato', 'HYUNMIN'].sort(),
    );
    expect(handlesOf('nrg')).toContain('eeiu');
    expect(handlesOf('nrg')).toContain('zekken');
    expect(handlesOf('nrg')).not.toContain('s0m');
    expect(handlesOf('nrg')).not.toContain('brawk');
    expect(handlesOf('nrg')).not.toContain('keiko');
    expect(handlesOf('lev')).not.toContain('aspas');
    expect(handlesOf('fut')).toEqual(
      expect.arrayContaining(['aspas', 'Wo0t', 'yetujey']),
    );
    expect(handlesOf('th')).not.toContain('Wo0t');
    expect(handlesOf('fnc').sort()).toEqual(
      ['kaajak', 'Cloud', 'valyn', 'marteen', 'Minny'].sort(),
    );
    expect(handlesOf('fnc')).not.toContain('Boaster');
    expect(handlesOf('fnc')).not.toContain('Alfajer');
    expect(handlesOf('m8')).toEqual(
      expect.arrayContaining(['Boaster', 'Alfajer']),
    );
    expect(handlesOf('m8')).not.toContain('marteen');
    expect(handlesOf('m8')).not.toContain('Minny');
    for (const gone of ['c9', 'eg', 'fur', 'navi', 'gx', 'koi', 'apk']) {
      expect(TEAMS_BY_ID[gone]).toBeUndefined();
    }

    // Free agents: only genuinely unsigned players remain
    const faHandles = FREE_AGENTS_2026.map((p) => p.handle);
    expect(faHandles.sort()).toEqual(['Marved', 'cNed', 'vo0kashu', 'yay'].sort());
  });

  it('configures realistic V26 7-map pool side bias, calibrated OVR tiers, IGLs, traits, and map mastery', () => {
    expect(MAPS_BY_ID.ascent.activeInPool).toBe(false);
    expect(MAPS_BY_ID.ascent.defenseWinBias).toBe(0.55);
    expect(MAPS_BY_ID.ascent.attackWinBias).toBe(0.45);
    expect(MAPS_BY_ID.bind.defenseWinBias).toBe(0.52);
    expect(MAPS_BY_ID.haven.attackWinBias).toBe(0.5);
    expect(MAPS_BY_ID.haven.defenseWinBias).toBe(0.5);
    expect(MAPS_BY_ID.lotus.attackWinBias).toBe(0.505);
    expect(MAPS_BY_ID.lotus.defenseWinBias).toBe(0.495);
    expect(MAPS_BY_ID.abyss.attackWinBias).toBe(0.515);
    expect(MAPS_BY_ID.corrode.attackWinBias).toBe(0.5);
    expect(MAPS_BY_ID.summit.defenseWinBias).toBe(0.52);
    expect(MAPS_BY_ID.sunset.defenseWinBias).toBe(0.52);

    // Unified OVR tier checks across all 240 starters
    const starterRatings = PLAYERS_2026.map((p) => p.rating);
    const maxStarter = Math.max(...starterRatings);
    const minStarter = Math.min(...starterRatings);
    const sorted = [...starterRatings].sort((a, b) => a - b);
    const medianStarter = (sorted[119]! + sorted[120]!) / 2;
    const tier93Plus = starterRatings.filter((r) => r >= 93).length;
    const tier89to92 = starterRatings.filter((r) => r >= 89 && r <= 92).length;

    expect(maxStarter).toBeLessThanOrEqual(96);
    expect(maxStarter - medianStarter).toBeGreaterThanOrEqual(8);
    expect(tier93Plus).toBeGreaterThanOrEqual(1);
    expect(tier93Plus).toBeLessThanOrEqual(3);
    expect(tier89to92).toBeGreaterThanOrEqual(18);
    expect(tier89to92).toBeLessThanOrEqual(26);
    expect(minStarter).toBeGreaterThanOrEqual(65);
    expect(minStarter).toBeLessThanOrEqual(72);

    for (const player of [...PLAYERS_2026, ...FREE_AGENTS_2026]) {
      expect(player.traits.length).toBeGreaterThanOrEqual(1);
      expect(player.traits.length).toBeLessThanOrEqual(2);
    }

    for (const team of TEAMS_2026) {
      const igls = team.roster.filter((p) => p.isIgl);
      expect(igls).toHaveLength(1);
      expect(igls[0]!.iglReading).toBeGreaterThanOrEqual(72);
      expect(igls[0]!.iglCalling).toBeGreaterThanOrEqual(72);

      const activeVals = MAP_IDS.map((mid) => team.mapMastery[mid]);
      expect(Math.max(...activeVals)).toBeGreaterThanOrEqual(88);
      expect(Math.min(...activeVals)).toBeLessThanOrEqual(70);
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

  it('provides mastery for all 11 layouts on every team and valid 0-1000 map geometry', () => {
    expect(MAPS).toHaveLength(7);
    expect(ALL_MAPS).toHaveLength(11);
    expect(new Set(ALL_MAP_IDS).size).toBe(11);
    expect(MAPS.every((m) => m.activeInPool)).toBe(true);
    for (const team of TEAMS_2026) {
      for (const mapId of ALL_MAP_IDS) {
        const mastery = team.mapMastery[mapId];
        expect(mastery).toBeTypeOf('number');
        expect(mastery).toBeGreaterThanOrEqual(0);
        expect(mastery).toBeLessThanOrEqual(100);
      }
    }

    for (const map of ALL_MAPS) {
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
