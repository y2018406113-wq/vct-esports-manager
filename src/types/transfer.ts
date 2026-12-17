/** Manager-only currency, not in-match credits. Keys survive transfers via playerKey. */
export type PromiseRole = 'core' | 'starter' | 'rotation';
export type DealKind = 'cash' | 'swap' | 'loan' | 'clause' | 'free';
export type ClubStyle = '豪门' | '务实' | '重建';
export interface Terms {
  salary: number;
  years: number;
  promise: PromiseRole;
  clause: number;
}
/** Prepaid extension starts only after the current deal's last playable season. */
export interface ContractRenewal extends Terms {
  startsSeason: number;
  clubId: string;
}
export interface MarketContract extends Terms {
  value: number;
  /** Last playable season; old saves without the field get a conservative expiry. */
  expiresAfter?: number;
  /** Inclusive last season covered by wages paid in full on signing. */
  prepaidThrough?: number;
  renewal?: ContractRenewal;
}
export interface IncomingBid {
  id: string;
  buyerId: string;
  playerId: string;
  cash: number;
  swapId?: string;
  expires: number;
  acs?: number;
  estimated: boolean;
  ceiling: number;
}
/** Purchases never release a starter. Older talks still use vacancy-first placement. */
export type SigningSeat = 'bench' | 'vacancy' | { starterId: string };
export interface Talk {
  seat?: SigningSeat;
  id: string;
  targetId: string;
  sellerId: string | null;
  outgoingId?: string; // legacy one-for-one / short loans
  targetIds?: string[];
  outgoingIds?: string[];
  kind: DealKind;
  personality: ClubStyle;
  stage: 'club' | 'personal';
  patience: number;
  asking: number;
  /** Frozen when the club opens a negotiation. Absent on v2.6 and earlier quotes. */
  premium?: number;
  cash: number;
  bonus: number;
  message: string;
}
export interface TransferNews {
  year: number;
  window: number;
  clubs: string[];
  players: string[];
  kind: 'swap' | 'free' | 'sale' | 'sign';
  operation?: 'challenge' | 'rebuild' | 'expiry' | 'auction';
  headline: string;
}
export const AI_TRANSFER_ACTIVITIES = ['conservative', 'standard', 'active'] as const;
export type AiTransferActivity = typeof AI_TRANSFER_ACTIVITIES[number];
export const isAiTransferActivity = (value: unknown): value is AiTransferActivity =>
  AI_TRANSFER_ACTIVITIES.some(activity => activity === value);

export interface FreeAuction {
  playerKey: string;
  origin: string;
  bids: {club:string; salary:number}[];
}
export type DepartureReason = 'bench' | 'slump' | 'expiry';
export interface DepartureRequest {
  club: string;
  reason: DepartureReason;
  listed: boolean;
  year: number;
}
export interface ClubPressure {
  lastFixture: string;
  results: string;
  bench: Record<string,number>;
}
export interface TransferBook {
  /** Only currently employed players. The six-match rolling record is reset each season. */
  requests?: Record<string,DepartureRequest>;
  pressure?: Record<string,ClubPressure>;
  /** Stable club and player identities survive the historical team-ID prefix change. */
  freeAuctions?: FreeAuction[];
  aiActivity?: AiTransferActivity;
  window?: number;
  /** The calendar key closed by the coach before a fixture or via the market. */
  closedWindow?: string;
  rosterFormat?: 'flexible-v1';
  news?: TransferNews[];
  round: number; // Completed managed series, not global weeks (those restart between stages).
  serial: number;
  contracts: Record<string, MarketContract>;
  cooldowns: Record<string, number>;
  declinedBuyers: Record<string, number>;
  inbox: IncomingBid[];
  talk: Talk | null;
  loan: { partnerId: string; outgoingId: string; targetId: string; due: number } | null;
  bonusReserve: number;
  bonusClaims: Record<string, number>;
}
export type TransferCommand =
  | { type: 'list'; playerId: string; listed: boolean }
  | { type: 'start'; seat?: SigningSeat; targetId: string; sellerId: string | null; outgoingId?: string; targetIds?: string[]; outgoingIds?: string[]; kind: DealKind }
  | { type: 'club'; id: string; cash: number; bonus: number }
  | ({ type: 'personal'; id: string; confirmReleaseId?: string; extraTerms?: Record<string, Terms> } & Terms)
  | { type: 'cancel'; id: string }
  | { type: 'sell'; buyerId: string; playerId: string; cash: number; replaces?: string; coverId?: string; serial: number }
  | { type: 'reply'; id: string; action: 'reject' | 'accept' | 'counter'; cash?: number; swapId?: string; confirmReplacementId?: string };
export interface TransferResult {
  ok: boolean;
  message: string;
}
