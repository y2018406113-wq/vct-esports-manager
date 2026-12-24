import { ICP_QUERY_URL, isPrimarySite, LEGACY_SITE_URL, SITE_COMPLIANCE } from '../../data/siteCompliance';

export function SiteComplianceFooter({ filing = SITE_COMPLIANCE }: { filing?: typeof SITE_COMPLIANCE }) {
  if (!filing.icp && !filing.policeCode) return null;
  return <div aria-label="网站备案信息" className="site-compliance-footer" data-testid="site-compliance-footer">
    {filing.icp && <a href={ICP_QUERY_URL} target="_blank" rel="noopener noreferrer">{filing.icp}</a>}
    {filing.policeCode && <a href={`https://beian.mps.gov.cn/#/query/webSearch?code=${filing.policeCode}`} target="_blank" rel="noopener noreferrer">
      <img src={`${import.meta.env.BASE_URL}police-filing-badge.png`} width="20" height="20" alt=""/>{filing.police}
    </a>}
  </div>;
}

export function SaveMigrationGuide({ hostname = typeof window === 'undefined' ? '' : window.location?.hostname ?? '' }: { hostname?: string }) {
  return <details className="save-migration-guide" data-testid="save-migration-guide">
    <summary>域名迁移 · 旧档仍在原浏览器，查看导出与导入步骤</summary>
    <span>回到原来玩的地址，先保存并导出 JSON，再在这里点「导入存档」校验、恢复。确认读档成功前，不要清理旧站浏览器数据。</span>
    {isPrimarySite(hostname) && <a href={LEGACY_SITE_URL} target="_blank" rel="noopener noreferrer">打开原 CloudBase 入口导出（若你之前使用其他入口，请回到对应地址）</a>}
  </details>;
}
