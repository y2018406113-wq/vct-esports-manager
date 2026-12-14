import { resolveVctMapPool } from '../data/eras/vctMapPools';
import type { LivePlayerState, SerializedLiveMatchState } from '../types';

/** 13.10 公告追述 13.08 新增的 3 秒规则。只在已知比赛版本都早于 13.08 时禁用。 */
export function allowRecentDamage(matchId: string, binding: SerializedLiveMatchState['historicalMapPool']): boolean {
  if (binding?.fixtureId !== matchId || !binding.official || !binding.scope) return true;
  const result = resolveVctMapPool(binding.scope);
  if (result.status !== 'ready' || result.pool.id !== binding.official.id ||
      (result.pool.competitionPatch ?? null) !== binding.official.competitionPatch) return true;
  const { competitionPatch, competitionPatches } = result.pool;
  const patches = competitionPatch ? [competitionPatch] : competitionPatches;
  return !patches?.length || !patches.every(patch => {
    const [major, minor] = patch.split('.').map(Number);
    return major !== undefined && minor !== undefined && (major < 13 || (major === 13 && minor < 8));
  });
}

interface Contribution {
  total: number;
  hits: { time: number; damage: number }[];
}

/** 一次存活期内按目标和伤害者记账。只在真正结算击杀时写入选手统计。 */
export class DamageAssists {
  private readonly byVictim = new Map<string, Map<string, Contribution>>();

  constructor(private readonly allowRecent = true) {}

  clear(): void {
    this.byVictim.clear();
  }

  record(source: LivePlayerState, victim: LivePlayerState, damage: number, time: number): void {
    // 扣血后调用。致命一击和同帧零血后的溢出都不能成为助攻。
    if (!victim.alive || victim.hp <= 0 || damage <= 0 ||
        source.teamSide === victim.teamSide || source.playerId === victim.playerId) return;

    let sources = this.byVictim.get(victim.playerId);
    if (!sources) {
      sources = new Map();
      this.byVictim.set(victim.playerId, sources);
    }
    let row = sources.get(source.playerId);
    if (!row) {
      row = { total: 0, hits: [] };
      sources.set(source.playerId, row);
    }
    if (row.total >= 50) return;
    row.total += damage;
    if (row.total >= 50) row.hits.length = 0;
    else if (this.allowRecent) row.hits.push({ time, damage });
  }

  settle(victim: LivePlayerState, killer: LivePlayerState | undefined, players: LivePlayerState[], time: number): string[] {
    const sources = this.byVictim.get(victim.playerId);
    this.byVictim.delete(victim.playerId);
    if (!sources || !killer || killer.teamSide === victim.teamSide || killer.playerId === victim.playerId) return [];

    const credited: string[] = [];
    for (const [id, row] of sources) {
      if (id === killer.playerId) continue;
      const player = players.find(p => p.playerId === id);
      if (player?.teamSide !== killer.teamSide) continue;

      // 60 Hz 连续累加的浮点误差不能把恰好 3 秒的命中排除在外。
      let recent = 0;
      for (const hit of row.hits) {
        if (hit.time <= time && time - hit.time <= 3 + 1e-9) recent += hit.damage;
      }
      if (row.total >= 50 || recent > 10) {
        player.assists += 1;
        credited.push(id);
      }
    }
    return credited;
  }
}
