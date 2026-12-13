import { canonicalAgentId } from './agentCatalog';

// Normalize identifiers only. Never rewrite user-facing names, match IDs, commentary or unrelated text.
// Preserve reference equality for already-canonical snapshots, and never mutate the saved object.
export function canonicalSavedAgents<T>(value: T): T {
  function visit(item: unknown, key = ''): unknown {
    if (typeof item === 'string') {
      if (key === 'agentId' || key === 'killerAgentId' || key === 'victimAgentId') return canonicalAgentId(item) ?? item;
      return item;
    }
    if (!item || typeof item !== 'object') return item;
    if (Array.isArray(item)) {
      const pool = key === 'agentPool' || key === 'preferredAgents';
      const next = item.map(entry => visit(entry, pool ? 'agentId' : ''));
      const unique = pool ? [...new Set(next)] : next;
      return unique.length !== item.length || unique.some((entry, i) => entry !== item[i]) ? unique : item;
    }
    const draft = key === 'teamAAgents' || key === 'teamBAgents';
    let copy: Record<string, unknown> | undefined;
    for (const [field, current] of Object.entries(item)) {
      const next = visit(current, draft ? 'agentId' : field);
      if (next !== current) {
        copy ??= { ...item };
        copy[field] = next;
      }
    }
    return copy ?? item;
  }
  return visit(value) as T;
}
