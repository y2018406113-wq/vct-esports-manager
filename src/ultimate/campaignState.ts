import type { Club } from './club'

export function activeCampaign(c: Club) {
  return c.campaignRun?.settled ? undefined : c.campaignRun
}

// The report belongs to the result screen. Rewards already live in the club.
export function clearCampaignReport(c: Club): Club {
  return c.campaignRun?.settled ? { ...c, campaignRun: undefined } : c
}
