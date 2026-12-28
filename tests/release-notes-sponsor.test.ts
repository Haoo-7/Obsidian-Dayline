// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { getDisplayLanguage, STRINGS, SUPPORTED_DISPLAY_LANGUAGES } from '../src/i18n';
import {
  RELEASE_NOTES_SPONSOR_METHODS,
  renderReleaseNotesSponsor,
  sponsorPageUrl,
  sponsorSiteBaseUrl,
} from '../src/release-notes-sponsor';
import { SUPPORT_REPOSITORY_URL } from '../src/settings-support';

describe('release notes sponsor card', () => {
  it('ships localized copy for the coffee card in all nine languages', () => {
    for (const lang of SUPPORTED_DISPLAY_LANGUAGES) {
      const s = STRINGS[lang];
      expect(s.sponsorCardTitle, `${lang} title`).toContain('☕');
      expect(s.sponsorCardStarCta, `${lang} star`).toContain('Star🌟');
      expect(s.sponsorCardSponsorAction, `${lang} action`).toBeTruthy();
      expect(s.sponsorCardBlogSponsor, `${lang} sponsor link`).toBeTruthy();
      expect(s.sponsorCardBlogHome, `${lang} blog home link`).toBeTruthy();
      expect(s.releaseNotesSponsorWechat, `${lang} wechat`).toBeTruthy();
      expect(s.releaseNotesSponsorAfdian, `${lang} afdian`).toBeTruthy();
    }
    expect(STRINGS.zh.sponsorCardTitle).toBe('请作者喝杯咖啡☕️');
    expect(STRINGS.zh.sponsorCardStarCta).toBe('也可以点个 Star🌟 支持作者！');
  });

  it('points the blog links to Chinese pages for zh/zh-tw and English pages otherwise', () => {
    expect(sponsorSiteBaseUrl('zh')).toBe('https://haoo-7.github.io/zh');
    expect(sponsorSiteBaseUrl('zh-tw')).toBe('https://haoo-7.github.io/zh');
    expect(sponsorPageUrl('zh')).toBe('https://haoo-7.github.io/zh/sponsor/');
    expect(sponsorPageUrl('en')).toBe('https://haoo-7.github.io/sponsor/');
    expect(sponsorPageUrl('ja')).toBe('https://haoo-7.github.io/sponsor/');

    const el = renderReleaseNotesSponsor(document.createElement('div'), { settings: { displayLanguage: 'zh' } });
    const links = Array.from(el.querySelectorAll<HTMLAnchorElement>('.dayline-rn-sponsor-blog-link')).map((a) => a.href);
    expect(links).toEqual([
      'https://haoo-7.github.io/zh/sponsor/',
      'https://haoo-7.github.io/zh/',
    ]);

    const sysLang = getDisplayLanguage({ displayLanguage: 'system' });
    const expectedPrefix = (sysLang === 'zh' || sysLang === 'zh-tw') ? 'https://haoo-7.github.io/zh' : 'https://haoo-7.github.io';
    expect(sponsorPageUrl(sysLang)).toBe(`${expectedPrefix}/sponsor/`);
  });

  it('renders collapsed by default, expands QR codes and external links on click, and collapses again', () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = renderReleaseNotesSponsor(host, { settings: { displayLanguage: 'zh' } });

    const toggle = root.querySelector<HTMLButtonElement>('.dayline-rn-sponsor-toggle')!;
    const body = root.querySelector<HTMLElement>('.dayline-rn-sponsor-body')!;
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(body.hidden).toBe(true);
    expect(root.textContent).toContain('请作者喝杯咖啡☕️');
    expect(root.textContent).toContain('也可以点个 Star🌟 支持作者！');

    const starLink = root.querySelector<HTMLAnchorElement>('.dayline-rn-sponsor-star-link')!;
    expect(starLink.href).toBe(SUPPORT_REPOSITORY_URL);
    expect(starLink.target).toBe('_blank');
    expect(starLink.rel).toContain('noopener');

    toggle.click();
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(body.hidden).toBe(false);
    expect(toggle.textContent).toContain('收起');

    const imgs = root.querySelectorAll<HTMLImageElement>('.dayline-rn-sponsor-plate img');
    expect(imgs).toHaveLength(RELEASE_NOTES_SPONSOR_METHODS.length);
    imgs.forEach((img) => {
      expect(img.getAttribute('src')).toBeTruthy();
      expect(img.src).toContain('assets/');
      expect(img.alt.length).toBeGreaterThan(0);
    });
    const afdianLink = root.querySelector<HTMLAnchorElement>('a[href="https://afdian.com/a/Haoo7"]')!;
    expect(afdianLink).not.toBeNull();
    expect(afdianLink.target).toBe('_blank');

    toggle.click();
    expect(body.hidden).toBe(true);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(toggle.textContent).toContain('赞助方式');
    root.remove();
  });

  it('uses an English header label for English UI and supports a third method (Ko-fi) without layout code changes', () => {
    const root = renderReleaseNotesSponsor(document.createElement('div'), {
      settings: { displayLanguage: 'en' },
      methods: [
        ...RELEASE_NOTES_SPONSOR_METHODS,
        { id: 'kofi', labelFallback: 'Ko-fi', qrSrc: 'data:image/png;base64,AAAA', href: 'https://ko-fi.com/Haoo7' },
      ],
    });
    expect(root.querySelector('.dayline-rn-sponsor-title')?.textContent).toBe('Buy the author a coffee☕️');
    expect(root.querySelector('.dayline-rn-sponsor-toggle')?.textContent).toContain('Sponsor options');
    expect(root.querySelector('.dayline-rn-sponsor-grid')?.getAttribute('data-count')).toBe('3');
    expect(root.querySelectorAll('.dayline-rn-sponsor-plate')).toHaveLength(3);
  });
});
