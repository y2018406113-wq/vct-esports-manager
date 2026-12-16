import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  WEAPON_ICON_IDS,
  KillFeedWeaponOrAbilityIcon,
} from './KillFeedIcons';
import { KillFeedOverlay, LiveKillFeedDock, RoundKillFeedOverlay } from './KillFeedOverlay';
import type { KillFeedEvent } from '../../types';

describe('KillFeedIcons & KillFeedOverlay (Task 1 SVG Iconification)', () => {
  it('renders offline inline SVG silhouettes for all 20 guns and melee with distinct core-gun paths', () => {
    expect(WEAPON_ICON_IDS).toHaveLength(21);
    const core6Paths = new Set<string>();
    const core6 = new Set([
      'vandal',
      'phantom',
      'operator',
      'ghost',
      'classic',
      'sheriff',
    ]);

    for (const weaponId of WEAPON_ICON_IDS) {
      const html = renderToStaticMarkup(
        <KillFeedWeaponOrAbilityIcon weaponId={weaponId} />,
      );
      expect(html).toContain('<svg');
      expect(html).toContain(`data-weapon-svg="${weaponId}"`);
      expect(html.toLowerCase()).not.toContain('ability');
      if (core6.has(weaponId)) {
        const match = html.match(/d="([^"]+)"/);
        expect(match?.[1]).toBeTruthy();
        core6Paths.add(match![1]!);
      }
    }

    expect(core6Paths.size).toBe(6);
  });

  it('renders inline SVG icons and Chinese labels for ability/ult kills without any English Ability text', () => {
    const cases: Array<{
      weaponId: string;
      killerAgentId?: string;
      abilityId?: string;
      abilityNameZh?: string;
      expectedZh: string;
    }> = [
      {
        weaponId: 'sova-huntersfury',
        killerAgentId: 'sova',
        abilityId: 'sova-huntersfury',
        expectedZh: '狂猎之怒',
      },
      {
        weaponId: 'hunters_fury',
        killerAgentId: 'sova',
        expectedZh: '狂猎之怒',
      },
      {
        weaponId: 'molly',
        killerAgentId: 'viper',
        expectedZh: '蛇吻',
      },
      {
        weaponId: 'raze-showstopper',
        killerAgentId: 'raze',
        expectedZh: '晚安焰火',
      },
      {
        weaponId: 'killjoy-nanoswarm',
        killerAgentId: 'killjoy',
        expectedZh: '纳米蜂群',
      },
    ];

    for (const c of cases) {
      const html = renderToStaticMarkup(
        <KillFeedWeaponOrAbilityIcon
          weaponId={c.weaponId}
          killerAgentId={c.killerAgentId}
          abilityId={c.abilityId}
          abilityNameZh={c.abilityNameZh}
        />,
      );
      expect(html).toContain('<svg');
      expect(html).toContain('data-ability-svg=');
      expect(html).toContain(c.expectedZh);
      expect(html).not.toContain('Ability');
    }
  });

  it('falls back gracefully to Chinese text for unknown weapon IDs in KillFeedOverlay', () => {
    const sampleEvents: KillFeedEvent[] = [
      {
        id: 'k1',
        roundNumber: 1,
        timestampSec: 12.4,
        killerId: 'p1',
        killerHandle: 'ZmjjKK',
        killerSide: 'A',
        victimId: 'p2',
        victimHandle: 'TenZ',
        victimSide: 'B',
        weaponId: 'vandal',
        headshot: true,
        throughSmoke: false,
        isFirstBlood: true,
      },
      {
        id: 'k2',
        roundNumber: 2,
        timestampSec: 34.1,
        killerId: 'p3',
        killerHandle: 'Rarga',
        killerSide: 'B',
        victimId: 'p4',
        victimHandle: 'nobody',
        victimSide: 'A',
        weaponId: 'molly',
        killerAgentId: 'brimstone',
        abilityId: 'brimstone-incendiary',
        abilityNameZh: '燃烧榴弹',
        headshot: false,
        throughSmoke: false,
      },
      {
        id: 'k3',
        roundNumber: 3,
        timestampSec: 45.0,
        killerId: 'p5',
        killerHandle: 'CHICHOO',
        killerSide: 'A',
        victimId: 'p6',
        victimHandle: 'Chronicle',
        victimSide: 'B',
        weaponId: 'unknown_experimental_gun',
        headshot: false,
        throughSmoke: true,
      },
    ];

    const html = renderToStaticMarkup(
      <KillFeedOverlay killFeed={sampleEvents} attackingSide="A" />,
    );
    expect(html).toContain('data-weapon-svg="vandal"');
    expect(html).toContain('燃烧榴弹');
    expect(html).toContain('战术击杀');
    expect(html).not.toContain('Vandal');
    expect(html).not.toContain('Ability');
    expect(html).not.toContain('unknown_experimental_gun');
  });

  it('the shared live dock shows the latest three current-round events and mounts none when off', () => {
    const killFeed: KillFeedEvent[] = [7,6,5,4,3,2,1].map(n => ({
      id: 'k' + n, roundNumber: n === 7 ? 4 : 5, timestampSec: n,
      killerId: 'p1', killerHandle: 'one', killerSide: 'A',
      victimId: 'p2', victimHandle: 'two', victimSide: 'B',
      weaponId: 'vandal', headshot: false, throughSmoke: false,
    }));
    const render = (visible: boolean) => renderToStaticMarkup(
      <LiveKillFeedDock id="live-feed" visible={visible} mapIndex={0} roundNumber={5}
        attackingSide="A" killFeed={killFeed} />,
    );
    expect(render(true).match(/kill-feed-item-k\d/g)).toEqual(
      ['kill-feed-item-k6','kill-feed-item-k5','kill-feed-item-k4'],
    );
    expect(render(true)).toContain('aria-label="击杀播报"');
    expect(render(false)).toContain(' hidden=""');
    expect(render(false)).not.toContain('kill-feed-item-');
    expect(renderToStaticMarkup(<KillFeedOverlay replay killFeed={killFeed} attackingSide="A" />)
      .match(/kill-feed-item-k\d/g)).toHaveLength(6);
  });

  it('clears a prior round at the next buy phase and filters mixed events after fast-forward', () => {
    const kill = (id: string, roundNumber: number): KillFeedEvent => ({
      id, roundNumber, timestampSec: 12,
      killerId: 'p1', killerHandle: 'killer', killerSide: 'A',
      victimId: 'p2', victimHandle: 'victim', victimSide: 'B',
      weaponId: 'vandal', headshot: false, throughSmoke: false,
    });
    const old = kill('old-round', 3);
    const current = kill('new-round', 5);
    const renderRound = (roundNumber: number, killFeed: KillFeedEvent[]) =>
      renderToStaticMarkup(
        <RoundKillFeedOverlay
          killFeed={killFeed}
          attackingSide="A"
          mapIndex={0}
          roundNumber={roundNumber}
        />,
      );

    expect(renderRound(3, [old])).toContain('kill-feed-item-old-round');
    expect(renderRound(4, [old])).not.toContain('kill-feed-item-');
    expect(renderRound(5, [current, old])).toContain('kill-feed-item-new-round');
    expect(renderRound(5, [current, old])).not.toContain('kill-feed-item-old-round');
  });
});
