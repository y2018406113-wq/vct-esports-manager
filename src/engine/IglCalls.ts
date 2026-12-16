import type { CoachBuyOrder, SiteId } from '../types';
import { determineTeamBuyStrategy, isKeyBuyRound, openingInventory, type DetermineBuyStrategyParams } from './EconomyManager';
import { callStyle, type TeamIglStats } from './IglModifiers';
import { intelWindow, tacticalCommandLatency } from './StrategicCalls';

// Rating changes the timing of decisions, never a player's accuracy, speed or rewards.
function level(stat: number) {
  return Math.max(-1, Math.min(1, (stat - 80) / 16));
}

/** Submit ordinary orders only in marginal buy rounds. Pricing, rewards and hard gates stay in EconomyManager. */
export function iglBuyOrder(stats: TeamIglStats, buy: DetermineBuyStrategyParams,
  risk?: 'auto' | 'force' | 'eco'): CoachBuyOrder {
  const order = buy.overrideOrder ?? 'AUTO';
  if (order !== 'AUTO' || !stats.iglPlayer || isKeyBuyRound(buy) ||
      (buy.roundNumber - 1) % 12 < 3 || buy.roundNumber >= 25 || !buy.players.length) return order;
  // Match the buy phase's retained inventory: equipment lost last round is not purchasing power.
  const players = buy.players.map(p => ({ ...p, ...openingInventory(p, buy.roundNumber) }));
  const avg = players.reduce((s, p) => s + p.credits, 0) / players.length;
  const style = callStyle(stats);
  const base = determineTeamBuyStrategy({ ...buy, players });
  if (risk === 'force' && (base === 'HALF_BUY' || (base === 'ECO' && avg >= 1850))) return 'FORCE_BUY';
  if (risk === 'eco' && (base === 'HALF_BUY' || base === 'FORCE_BUY')) return avg < 2900 ? 'ECO' : 'HALF_BUY';
  if (base === 'HALF_BUY' && style === 'tempo' && buy.oppScore - buy.ownScore >= 2 &&
      avg >= 2850 - 120 * level(stats.calling)) return 'FORCE_BUY';
  if (base === 'FORCE_BUY' && style === 'patient' && buy.ownScore > buy.oppScore &&
      avg < 3200 + 120 * level(stats.reading)) return 'HALF_BUY';
  return order;
}

/** One per side per round. The captain stays pinned even after elimination. */
export class IglRound {
  readonly style;
  readonly stats: TeamIglStats;
  private readonly baseRead: number;
  private readonly baseSync: number;
  readonly commandDelay: number;
  private readonly deputyDelay: number;
  private readonly fullIntelWindow: number;
  private readonly deputyIntelWindow: number;
  private intelSite?: SiteId;
  private intelSince = 0;
  earlyLoss = false;
  out = false;
  rotated = false;
  message = '';

  constructor(stats: TeamIglStats) {
    this.stats = stats;
    this.style = callStyle(stats);
    this.baseRead = level(stats.reading);
    // New pairs take longer to execute the same call; don't weaken the
    // caller's reading, change their style, or roll extra match RNG.
    const gap = stats.coordinationGap ?? 0;
    this.baseSync = level(stats.calling) - gap;
    this.commandDelay = tacticalCommandLatency(stats.calling) + 0.4 * gap;
    this.deputyDelay = tacticalCommandLatency(stats.calling, true) + 0.4 * gap;
    this.fullIntelWindow = intelWindow(stats.reading);
    this.deputyIntelWindow = intelWindow(stats.reading, true);
  }

  update(alive: boolean, seconds: number) {
    this.out = !alive;
    if (!alive && seconds < 15) this.earlyLoss = true;
    this.message = '';
  }

  get read() { return this.baseRead - (this.earlyLoss ? 0.25 : 0); }
  get sync() { return this.baseSync - (this.earlyLoss ? 0.25 : 0); }
  get reactionDelay() { return this.out ? this.deputyDelay : this.commandDelay; }
  get freshIntelSec() { return this.out ? this.deputyIntelWindow : this.fullIntelWindow; }
  get openingOffset() {
    return (this.style === 'tempo' ? -0.85 : this.style === 'patient' ? 0.85 : 0) - 0.2 * this.sync;
  }
  get saveMargin() {
    return (this.style === 'patient' ? 0.75 : this.style === 'tempo' ? -0.3 : 0) + 0.2 * this.read;
  }

  // Allow a good reader to still pivot on late information, once. No new RNG draws.
  shouldRotate(confirmed: number, secondsLeft: number) {
    return !this.rotated && confirmed >= 3 && secondsLeft > 2 - 1.3 * this.read;
  }

  defend(site: SiteId, hasIntel: boolean, seconds: number) {
    if (!hasIntel) {
      this.intelSite = undefined;
      return false;
    }
    if (this.intelSite !== site) {
      this.intelSite = site;
      this.intelSince = seconds;
    }
    const latency = 0.34 - 0.26 * this.read + (this.style === 'patient' ? 0.06 : 0) +
      0.25 * (this.stats.coordinationGap ?? 0);
    return seconds - this.intelSince >= latency;
  }

  opening(attacking: boolean, site: SiteId) {
    if (!attacking) return this.style === 'tempo' ? '前点探查，见人补防' :
      this.style === 'patient' ? '守住包点，等信息再动' : '分区落位，互相补防';
    return (this.style === 'tempo' ? '提速试探 ' : this.style === 'patient' ? '慢控侦察 ' : '默认控图，主攻 ') + site + ' 区';
  }
}
