// Public build configuration only. Never publish a placeholder filing number.
// Fill VITE_ICP_FILING_NUMBER from the approved record, not the order number.
export const SITE_DOMAIN = 'djmgr.cn';
export const LEGACY_SITE_URL = 'https://vct-game-d1g72w4d8c5ba00cd-1553059904.tcloudbaseapp.com/';
export const ICP_QUERY_URL = 'https://beian.miit.gov.cn/';

export function isPrimarySite(hostname: string): boolean {
  return hostname === SITE_DOMAIN || hostname === `www.${SITE_DOMAIN}`;
}

export function readSiteCompliance(icpInput?: string, policeInput?: string) {
  const icp = (icpInput ?? '').trim();
  const police = (policeInput ?? '').trim();
  const policeCode = /^[\u4e00-\u9fff]公网安备\s*(\d{14})\s*号$/.exec(police)?.[1];
  return {
    icp: /^[\u4e00-\u9fff]ICP备\d{6,12}号-\d+$/.test(icp) ? icp : '',
    police: policeCode ? police : '',
    policeCode: policeCode ?? '',
  };
}

export const SITE_COMPLIANCE = readSiteCompliance(
  import.meta.env.VITE_ICP_FILING_NUMBER,
  import.meta.env.VITE_POLICE_FILING_NUMBER,
);
