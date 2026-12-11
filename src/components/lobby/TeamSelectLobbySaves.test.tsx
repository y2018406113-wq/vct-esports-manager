import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { SaveSlotMeta } from '../../types';
import type { CareerStore } from '../../store/useCareerStore';
import { TeamSelectLobby } from './TeamSelectLobby';

const fixtures = vi.hoisted(() => ({
  saveSlots: [] as SaveSlotMeta[],
}));

vi.mock('../../store', () => ({
  useCareerStore: <T,>(select: (state: Pick<CareerStore,
    'saveSlots' | 'startNewCareer' | 'refreshSaveSlots' | 'loadCareerFromSlot' | 'deleteSaveSlot'>) => T) => select({
    saveSlots: fixtures.saveSlots,
    startNewCareer: () => {},
    refreshSaveSlots: async () => [],
    loadCareerFromSlot: async () => true,
    deleteSaveSlot: async () => {},
  }),
}));

describe('career slots in the lobby', () => {
  it('offers a read button for every slot, including the oldest dynasty save after six newer saves', () => {
    fixtures.saveSlots = Array.from({ length: 6 }, (_, i): SaveSlotMeta => ({
      slotId: `slot-classic-${i}`,
      teamId: 'xlg',
      teamShortName: 'XLG-NEW',
      seasonYear: 2026,
      phase: 'KICKOFF',
      updatedAt: '2026-12-08T12:00:00.000Z',
      championTeamId: null,
      summaryLabel: '赛区启点赛',
    }));
    fixtures.saveSlots.push({
      slotId: 'hist-2024:edg:career:test-old',
      teamId: 'hist-2025:edg',
      teamShortName: 'EDG-OLD',
      seasonYear: 2025,
      phase: 'STAGE_1_REGULAR',
      updatedAt: '2026-12-07T12:00:00.000Z',
      championTeamId: null,
      summaryLabel: '休赛期 · 转会窗口',
      historical: {
        year: 2025,
        editionVersion: 'test',
        region: 'CN',
        dynasty: { openingYear: 2024, offseason: true },
      },
    });

    const html = renderToStaticMarkup(<TeamSelectLobby onInspectTeam={() => {}} />);
    expect(html.includes('EDG-OLD')).toBe(true);
    expect(html.match(/>读取<\/button>/g)?.length).toBe(7);
    expect(html).toContain('王朝 · 2024 开档');
    expect(html).toContain('本地生涯存档');
  });
});
