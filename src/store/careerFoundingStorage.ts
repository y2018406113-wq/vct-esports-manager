import { CAREER_FOUNDING_CONFIG as config } from '../data/careerModeConfig';

const KEY_PREFIX = 'vct_career_founding_v1:';
const candidateIds = new Set(config.previewCandidates.map((player) => player.id));

export interface FoundingPlan {
  name: string;
  shortName: string;
  primaryColor: string;
  playerIds: string[];
}

export interface FoundingDraft extends FoundingPlan {
  version: 1;
  mode: 'career';
  slotId: string;
  updatedAt: string;
}
type DraftStorage = Pick<Storage, 'length' | 'key' | 'getItem' | 'setItem' | 'removeItem'>;

export function validateFoundingPlan(plan: FoundingPlan): string | null {
  if (!plan.name.trim() || plan.name.trim().length > config.maxTeamNameLength) {
    return `队名须为 1–${config.maxTeamNameLength} 个字符。`;
  }
  if (!plan.shortName.trim() || plan.shortName.trim().length > config.maxShortNameLength) {
    return `简称须为 1–${config.maxShortNameLength} 个字符。`;
  }
  if (!/^#[0-9a-f]{6}$/i.test(plan.primaryColor)) return '请选择有效的主色。';
  if (plan.playerIds.length !== config.rosterSize || new Set(plan.playerIds).size !== config.rosterSize ||
      plan.playerIds.some((id) => !candidateIds.has(id))) {
    return `请选择 ${config.rosterSize} 名不同的候选选手。`;
  }
  return null;
}

function readDraft(raw: string, slotId: string): FoundingDraft | null {
  try {
    const draft = JSON.parse(raw) as Partial<FoundingDraft> | null;
    if (!draft || draft.version !== 1 || draft.mode !== 'career' || draft.slotId !== slotId ||
        typeof draft.name !== 'string' || typeof draft.shortName !== 'string' ||
        typeof draft.primaryColor !== 'string' || typeof draft.updatedAt !== 'string' ||
        !Array.isArray(draft.playerIds) || !Number.isFinite(Date.parse(draft.updatedAt))) return null;
    const result = draft as FoundingDraft;
    return validateFoundingPlan(result) ? null : result;
  } catch {
    return null;
  }
}

export function listFoundingDrafts(storage: DraftStorage = globalThis.localStorage): FoundingDraft[] {
  const drafts: FoundingDraft[] = [];
  for (let index = 0; index < storage.length; index += 1) {
    const key = storage.key(index);
    if (!key?.startsWith(KEY_PREFIX)) continue;
    const raw = storage.getItem(key);
    const draft = raw && readDraft(raw, key.slice(KEY_PREFIX.length));
    if (draft) drafts.push(draft);
  }
  return drafts.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function saveFoundingDraft(
  plan: FoundingPlan,
  slotId?: string,
  storage: DraftStorage = globalThis.localStorage,
): FoundingDraft {
  const error = validateFoundingPlan(plan);
  if (error) throw new Error(error);
  const draft: FoundingDraft = {
    version: 1,
    mode: 'career',
    slotId: slotId ?? globalThis.crypto.randomUUID(),
    updatedAt: new Date().toISOString(),
    name: plan.name.trim(),
    shortName: plan.shortName.trim(),
    primaryColor: plan.primaryColor.toLowerCase(),
    playerIds: [...plan.playerIds],
  };
  storage.setItem(KEY_PREFIX + draft.slotId, JSON.stringify(draft));
  return draft;
}

export function deleteFoundingDraft(slotId: string, storage: DraftStorage = globalThis.localStorage): void {
  storage.removeItem(KEY_PREFIX + slotId);
}
