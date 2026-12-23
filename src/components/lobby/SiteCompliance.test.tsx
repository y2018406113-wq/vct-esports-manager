import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { isPrimarySite, LEGACY_SITE_URL, readSiteCompliance } from '../../data/siteCompliance';
import { SaveMigrationGuide, SiteComplianceFooter } from './SiteCompliance';

describe('site compliance and migration', () => {
  it('keeps unissued or malformed filing numbers hidden', () => {
    expect(renderToStaticMarkup(<SiteComplianceFooter filing={readSiteCompliance()} />)).toBe('');
    expect(renderToStaticMarkup(<SiteComplianceFooter filing={readSiteCompliance('2030905027078','待填入')} />)).toBe('');
  });
  it('renders the ICP number as a safe official link and keeps police filing hidden until issued', () => {
    const html=renderToStaticMarkup(<SiteComplianceFooter filing={readSiteCompliance('浙ICP备12345678号-1')} />);
    expect(html).toContain('浙ICP备12345678号-1');
    expect(html).toContain('href="https://beian.miit.gov.cn/"');
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).not.toContain('police-filing-badge.png');
  });
  it('reserves the local badge and links to the exact police filing number after configuration', () => {
    const html=renderToStaticMarkup(<SiteComplianceFooter filing={readSiteCompliance('浙ICP备12345678号-1','浙公网安备 33010002000001 号')} />);
    expect(html).toContain('https://beian.mps.gov.cn/#/query/webSearch?code=33010002000001');
    expect(html).toContain('police-filing-badge.png');
  });
  it('shows migration guidance everywhere without auto-redirecting; only the new domain links to the old origin', () => {
    expect(isPrimarySite('djmgr.cn')).toBe(true);
    expect(isPrimarySite('www.djmgr.cn')).toBe(true);
    expect(isPrimarySite('djmgr.cn.example.com')).toBe(false);
    const old=renderToStaticMarkup(<SaveMigrationGuide hostname="old.example.org"/>);
    expect(old).toContain('导出 JSON'); expect(old).toContain('导入存档');
    expect(old).not.toContain(LEGACY_SITE_URL);
    expect(renderToStaticMarkup(<SaveMigrationGuide hostname="djmgr.cn"/>)).toContain(LEGACY_SITE_URL);
  });
});
