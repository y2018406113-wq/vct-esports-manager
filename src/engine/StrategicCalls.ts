import type { AttackCallId, BuyTier, DefenseCallId, RoundHistoryEntry, SiteId, TacticalRead, TeamSide } from '../types';
import type { TeamIglStats } from './IglModifiers';

export const CALL_LABELS = {
  spread: '默认控图', quiet: '静步接触', execute: '烟闪提速', split: '中路夹击',
  fake: '假打转点', eco: '经济局抱团冲点',
  cover: '默认交叉', shade: '三一一偏防', stack: '四一重防', probe: '前顶拿信息',
  retake: '留道具打回防', ambush: '经济局近点伏击',
  pick: '首杀到手，补枪提速', reset: '先掉一人，收回默认', pivot: '确认重防，转向弱侧',
} as const;

export interface RoundCall<T extends string> { id: T; site: SiteId; decoy?: SiteId }
type Weighted<T extends string> = RoundCall<T> & { weight: number };

const level = (v: number) => Math.max(0, Math.min(1, (v - 65) / 34));

export function tacticalCommandLatency(calling: number, deputy = false) {
  return 0.71 - 0.50 * level(calling) + (deputy ? 0.24 : 0);
}

export function intelWindow(reading: number, deputy = false) {
  return 4 + 4 * level(reading) - (deputy ? 1 : 0);
}

export function recentTacticalReads(history: readonly RoundHistoryEntry[], observingSide: TeamSide,
  attackingSide: TeamSide, roundNumber: number) {
  const halfStart = roundNumber >= 25 ? 25 : roundNumber >= 13 ? 13 : 1;
  return history.filter(r => r.attackingSide === attackingSide && r.roundNumber >= halfStart &&
    r.roundNumber < roundNumber).slice(-4).map(r => r.strategy?.reads?.[observingSide]);
}

function summarize(reads: readonly (TacticalRead | undefined)[], sites: readonly SiteId[]) {
  const pressure = new Map<SiteId, number>();
  const repeated = new Map<SiteId, number>();
  let earlyHits = 0;
  for (const r of reads) {
    if (!r || !sites.includes(r.site) || r.count < 2) continue;
    repeated.set(r.site, (repeated.get(r.site) ?? 0) + 1);
    pressure.set(r.site, (pressure.get(r.site) ?? 0) + Math.min(3, r.count));
    if (r.at <= 10) earlyHits++;
  }
  const strong = [...repeated].sort((a, b) =>
    b[1] - a[1] || (pressure.get(b[0]) ?? 0) - (pressure.get(a[0]) ?? 0))[0]?.[0];
  return { strong, repeats: strong ? repeated.get(strong)! : 0, pressure, earlyHits };
}

export function chooseCall<T extends string>(options: readonly Weighted<T>[], roll: number): RoundCall<T> {
  let rest = roll * options.reduce((n, x) => n + x.weight, 0);
  for (const { weight, ...call } of options) {
    rest -= weight;
    if (rest < 0) return call;
  }
  const { id, site } = options[0]!;
  return { id, site };
}

interface CallInput {
  tiers: Record<TeamSide, BuyTier>;
  sites: readonly SiteId[];
  target: SiteId;
  canSplit: boolean;
  threeLanes: boolean;
  attackSupport: boolean;
  defenseSupport: boolean;
  attackRead: readonly (TacticalRead | undefined)[];
  defenseRead: readonly (TacticalRead | undefined)[];
  attackingSide: TeamSide;
  round: number;
}

export function attackCalls(input: CallInput, captain?: TeamIglStats): Weighted<AttackCallId>[] {
  const { target, sites, attackingSide, round } = input;
  const pick: Weighted<AttackCallId>[] = [{ id: 'spread', site: target, weight: .94 }];
  if (!captain?.iglPlayer) return pick;
  const { reading, calling } = captain;
  const read = level(reading), sync = level(calling);
  const tier = input.tiers[attackingSide];
  const eco = tier === 'Eco';
  const pistol = round === 1 || round === 13;
  const history = summarize(input.attackRead, sites);
  const alternate = sites.filter(s => s !== history.strong).reduce<SiteId | undefined>((best, site) =>
    !best || (history.pressure.get(site) ?? 0) < (history.pressure.get(best) ?? 0) ? site : best, undefined);
  if (eco && !pistol) pick.push({ id: 'eco', site: history.repeats >= 2 ? alternate ?? target : target, weight: 3 + sync });
  if (eco || pistol || !history.strong) return pick;
  if (sync >= 0.33) pick.push({ id: 'quiet', site: target, weight: 0.55 + read * 0.45 });
  if (sync >= 0.4 && tier === 'Full' && input.attackSupport && history.repeats < 2 &&
      (history.pressure.get(target) ?? 0) <= 3) {
    pick.push({ id: 'execute', site: target, weight: 0.65 + sync * 0.35 });
  }
  if (sync >= 0.4 && input.canSplit && input.attackSupport) {
    pick.push({ id: 'split', site: target, weight: 0.85 + sync * 0.40 });
  }
  if (sync >= 0.42 && read >= 0.4 && input.attackSupport && history.repeats >= 2 && alternate) {
    pick.push({ id: 'fake', site: alternate, decoy: history.strong, weight: 0.85 + read * 0.65 });
  }
  return pick;
}

export function defenseCalls(input: CallInput, captain?: TeamIglStats): Weighted<DefenseCallId>[] {
  const { sites, attackingSide, round } = input;
  const pick: Weighted<DefenseCallId>[] = [{ id: 'cover', site: sites[0]!, weight: .46 }];
  if (!captain?.iglPlayer || round === 1 || round === 13) return pick;
  const read = level(captain.reading), sync = level(captain.calling);
  const tier = input.tiers[attackingSide === 'A' ? 'B' : 'A'];
  const { strong, repeats, earlyHits } = summarize(input.defenseRead, sites);
  if (tier === 'Eco') {
    if (strong) pick.push({ id: 'ambush', site: strong, weight: 3 + read * 0.55 });
    return pick;
  }
  if (!strong) {
    if (sync >= .4 && input.defenseRead.length > 0)
      pick.push({id:'probe',site:sites[round % sites.length]!,weight:.31});
    return pick;
  }
  if (earlyHits < 2 && sync >= 0.36) pick.push({ id: 'probe', site: strong, weight: 0.75 + sync * 0.35 });
  if (input.threeLanes && repeats >= 2 && read >= 0.39)
    pick.push({ id: 'shade', site: strong, weight: 0.7 + read * 0.5 });
  if (repeats >= 3 && read >= 0.54 && sync >= 0.48)
    pick.push({ id: 'stack', site: strong, weight: 0.65 + read * 0.40 });
  if (input.defenseSupport && earlyHits >= 2 && sync >= 0.38)
    pick.push({ id: 'retake', site: strong, weight: 0.7 + sync * 0.45 });
  return pick;
}

/** A 4-1 deliberately gives up the third lane. A 3-1-1 needs three real lanes. */
export function defensiveLanes(style: 'shade' | 'stack', site: SiteId,
  sites: readonly SiteId[], hasMid: boolean): (SiteId | 'Mid')[] | undefined {
  const other = sites.filter(s => s !== site);
  if (!other.length) return;
  if (style === 'stack') return [site, site, site, site, other[0]!];
  const third = other[1] ?? (hasMid ? 'Mid' : undefined);
  if (third) return [site, site, site, other[0]!, third];
}
