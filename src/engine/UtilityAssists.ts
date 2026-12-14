import type { LivePlayerState, TeamSide } from '../types';

/** Applied effects only. Being near a cast or a smoke graphic is not evidence of an assist. */
export class UtilityAssists {
  private clock = 0;
  private adverse = new Map<string, Map<string, number>>();
  private heals = new Map<string, Map<string, number>>();

  tick(dt: number): void { this.clock += dt; }

  clear(): void {
    this.clock = 0;
    this.adverse.clear();
    this.heals.clear();
  }

  private record(ledger: Map<string, Map<string, number>>, target: LivePlayerState, sourceId: string, seconds: number) {
    if (!target.alive || target.hp <= 0 || sourceId === target.playerId || seconds <= 0) return;
    let sources = ledger.get(target.playerId);
    if (!sources) ledger.set(target.playerId, sources = new Map());
    sources.set(sourceId, Math.max(sources.get(sourceId) ?? 0, this.clock + seconds));
  }

  affected(target: LivePlayerState, ownerId: string, ownerSide: TeamSide | undefined, seconds: number): void {
    if (ownerSide && target.teamSide !== ownerSide) this.record(this.adverse, target, ownerId, seconds);
  }

  healed(target: LivePlayerState, owner: LivePlayerState): void {
    // The manager applies the heal at once. The 10s window starts at the end of that effect.
    if (target.teamSide === owner.teamSide) this.record(this.heals, target, owner.playerId, 10);
  }

  settle(
    victim: LivePlayerState, killer: LivePlayerState | undefined, players: LivePlayerState[], damageAssists: string[],
  ): LivePlayerState[] {
    const adverse = this.adverse.get(victim.playerId);
    this.adverse.delete(victim.playerId);
    this.heals.delete(victim.playerId);
    if (!killer || killer.teamSide === victim.teamSide) return [];
    const heal = this.heals.get(killer.playerId);
    if (!adverse && !heal) return [];
    return players.filter(p => p.teamSide === killer.teamSide && p.playerId !== killer.playerId &&
      !damageAssists.includes(p.playerId) && (
        (adverse?.get(p.playerId) ?? -Infinity) + 1e-9 >= this.clock ||
        (heal?.get(p.playerId) ?? -Infinity) + 1e-9 >= this.clock
      ));
  }
}
