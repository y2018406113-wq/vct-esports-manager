import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FirstVisitFanNotice, FooterFanDisclaimer } from './FanWorkDisclaimer';

describe('fan-work notices', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('includes the full bilingual disclaimer in the lobby before opening About', () => {
    const html = renderToStaticMarkup(<FooterFanDisclaimer />);
    expect(html).not.toContain('<dialog');
    expect(html).toContain('关于与声明');
    expect(html.match(/<p(?: |>)/g)).toHaveLength(5);
    expect(html).toContain('免费粉丝同人项目');
    expect(html).toContain('知识产权归 Riot Games 所有');
    expect(html).toContain('无充值、无内购、无广告、不用于任何商业盈利。');
    expect(html).toContain('删除相关宣传内容。');
    expect(html).toContain('Riot Games does not endorse or sponsor this project.');
  });

  it('does not mistake a game save for the first-visit acknowledgement', () => {
    const getItem = vi.fn((key: string) => key === 'esports-manager:fan-notice-acknowledged' ? null : 'existing save');
    vi.stubGlobal('window', { localStorage: { getItem } });
    expect(renderToStaticMarkup(<FirstVisitFanNotice />)).toContain('我知道了');
    expect(getItem.mock.calls).toEqual([['esports-manager:fan-notice-acknowledged']]);
  });

  it('skips the first-visit card only after acknowledgement', () => {
    vi.stubGlobal('window', { localStorage: { getItem: () => '1' } });
    expect(renderToStaticMarkup(<FirstVisitFanNotice />)).toBe('');
  });

  it('still presents the card when storage cannot be accessed', () => {
    vi.stubGlobal('window', { get localStorage() { throw new Error('Storage unavailable'); } });
    expect(renderToStaticMarkup(<FirstVisitFanNotice />)).toContain('我知道了');
  });
});
