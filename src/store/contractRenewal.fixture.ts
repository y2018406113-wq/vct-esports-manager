import { expect } from 'vitest';
import { renewalQuote } from './contractRenewal';
import { useCareerStore } from './useCareerStore';

/** A retained test player must sign a valid extension, just like a career player. */
export async function retainForTest(playerId: string, years: 1|2|3 = 2) {
  const s = useCareerStore.getState();
  const quote = renewalQuote(s, playerId, years);
  expect(quote, 'registered renewal fixture').toBeDefined();
  if (quote!.current.expiresAfter! > s.seasonYear) return;
  const result = await s.renewPlayerContract({
    playerId, years, promise:'starter', quoteId:quote!.quoteId, salary:quote!.floor,
  });
  expect(result.ok, result.message).toBe(true);
}
