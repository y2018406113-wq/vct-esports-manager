// Public build configuration only. Never publish a placeholder filing number.
// Website filing number verified by the owner in Alibaba Cloud on 2026-12-23.
export const ICP_FILING_NUMBER = '浙ICP备2026116465号-1';
export const SITE_DOMAIN = 'djmgr.cn';
export const LEGACY_SITE_URL = 'https://vct-game-d1g72w4d8c5ba00cd-1553059904.tcloudbaseapp.com/';
export const ICP_QUERY_URL = 'https://beian.miit.gov.cn/';

export function isPrimarySite(hostname: string): boolean {
  return hostname === SITE_DOMAIN || hostname === `www.${SITE_DOMAIN}`;
}

export function readSiteCompliance(icpInput?: string, policeInput?: string) {
  const icp = (icpInput ?? '').trim();
  const icpDigits = /^[\u4e00-\u9fff]ICP备(\d{6,12})号-[1-9]\d*$/.exec(icp)?.[1];
  const police = (policeInput ?? '').trim();
  const policeCode = /^[\u4e00-\u9fff]公网安备\s*(\d{14})\s*号$/.exec(police)?.[1];
  return {
    icp: icpDigits && !/^0+$/.test(icpDigits) ? icp : '',
    police: policeCode ? police : '',
    policeCode: policeCode ?? '',
  };
}

export const SITE_COMPLIANCE = readSiteCompliance(
  ICP_FILING_NUMBER,
  import.meta.env.VITE_POLICE_FILING_NUMBER,
);
