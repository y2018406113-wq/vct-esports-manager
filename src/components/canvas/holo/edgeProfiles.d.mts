import type { SiteId } from '../../../types';

export const extraProfiles: Readonly<Record<'corrode' | 'summit' | 'sunset', {
  readonly overviewYaw?: number;
  readonly siteZoom?: Readonly<Partial<Record<SiteId, number>>>;
}>>;
