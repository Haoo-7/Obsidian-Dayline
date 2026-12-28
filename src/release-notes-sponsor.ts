import { getDisplayLanguage, LanguageSettings, t } from './i18n';
import { SUPPORT_REPOSITORY_URL } from './settings-support';
import catAvatarSrc from '../assets/cat-avatar.jpg';
import afdianQrSrc from '../assets/afdian-qr.jpg';
import wechatQrSrc from '../assets/sponsor-wechat.jpg';

export const SPONSOR_CARD_CLASS = 'dayline-rn-sponsor';
export const BLOG_ORIGIN_URL = 'https://haoo-7.github.io';
export const AFDIAN_URL = 'https://afdian.com/a/Haoo7';

export interface SponsorMethod {
  readonly id: string;
  readonly labelKey?: string;
  readonly labelFallback?: string;
  readonly qrSrc: string;
  readonly qrAltKey?: string;
  readonly href?: string;
  readonly linkLabel?: string;
}

/**
 * Sponsor channels shown inside the release-notes card.
 * Adding a new QR method (e.g. Ko-fi) is just one more entry here: the grid
 * adapts from two to three columns automatically.
 */
export const RELEASE_NOTES_SPONSOR_METHODS: readonly SponsorMethod[] = [
  {
    id: 'wechat',
    labelKey: 'releaseNotesSponsorWechat',
    labelFallback: '微信赞赏',
    qrSrc: wechatQrSrc,
    qrAltKey: 'supportQrAlt',
  },
  {
    id: 'afdian',
    labelKey: 'releaseNotesSponsorAfdian',
    labelFallback: '爱发电',
    qrSrc: afdianQrSrc,
    href: AFDIAN_URL,
    linkLabel: 'afdian.com/a/Haoo7',
  },
];

export function sponsorSiteBaseUrl(language: string): string {
  return language === 'zh' || language === 'zh-tw' ? `${BLOG_ORIGIN_URL}/zh` : BLOG_ORIGIN_URL;
}

export function sponsorPageUrl(language: string): string {
  return `${sponsorSiteBaseUrl(language)}/sponsor/`;
}

let sponsorIdCounter = 0;

function externalLink(doc: Document, cls: string, href: string, label: string, withIcon = true): HTMLAnchorElement {
  const a = doc.createElement('a');
  a.className = cls;
  a.href = href;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  const textSpan = doc.createElement('span');
  textSpan.textContent = label;
  a.appendChild(textSpan);
  if (withIcon) a.appendChild(createExternalIcon(doc));
  return a;
}

function createExternalIcon(doc: Document): SVGSVGElement {
  const svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '11');
  svg.setAttribute('height', '11');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.8');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  for (const d of ['M15 3h6v6', 'M10 14 21 3', 'M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6']) {
    const path = doc.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', d);
    svg.appendChild(path);
  }
  return svg;
}

function createChevron(doc: Document): SVGSVGElement {
  const svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '14');
  svg.setAttribute('height', '14');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.8');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  const path = doc.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', 'm6 9 6 6 6-6');
  svg.appendChild(path);
  return svg;
}

/**
 * The "cat tip card" under the release notes: always shows the coffee headline,
 * the Star line and the blog link, and expands in place to reveal the QR codes.
 * Collapsed by default so release notes stay the first thing the user reads.
 */
export function renderReleaseNotesSponsor(
  container: HTMLElement,
  options: { settings?: LanguageSettings; doc?: Document; methods?: readonly SponsorMethod[] } = {},
): HTMLElement {
  const doc = options.doc ?? container.ownerDocument ?? document;
  const settings = options.settings ?? {};
  const methods = options.methods ?? RELEASE_NOTES_SPONSOR_METHODS;
  const language = getDisplayLanguage(settings);
  const text = (key: string) => t(settings, key);

  const root = doc.createElement('div');
  root.className = SPONSOR_CARD_CLASS;

  const head = doc.createElement('div');
  head.className = `${SPONSOR_CARD_CLASS}-head`;

  const avatar = doc.createElement('img');
  avatar.className = `${SPONSOR_CARD_CLASS}-avatar`;
  avatar.src = catAvatarSrc;
  avatar.alt = '';
  avatar.decoding = 'async';
  head.appendChild(avatar);

  const copy = doc.createElement('div');
  copy.className = `${SPONSOR_CARD_CLASS}-copy`;

  const title = doc.createElement('div');
  title.className = `${SPONSOR_CARD_CLASS}-title`;
  title.textContent = text('sponsorCardTitle');
  copy.appendChild(title);

  const starLine = doc.createElement('div');
  starLine.className = `${SPONSOR_CARD_CLASS}-star-line`;
  const starLink = externalLink(doc, `${SPONSOR_CARD_CLASS}-star-link`, SUPPORT_REPOSITORY_URL, text('sponsorCardStarCta'), false);
  starLine.appendChild(starLink);
  copy.appendChild(starLine);

  head.appendChild(copy);

  const bodyId = `dayline-rn-sponsor-body-${++sponsorIdCounter}`;
  const toggle = doc.createElement('button');
  toggle.type = 'button';
  toggle.className = `${SPONSOR_CARD_CLASS}-toggle`;
  toggle.setAttribute('aria-expanded', 'false');
  toggle.setAttribute('aria-controls', bodyId);
  const toggleLabel = doc.createElement('span');
  toggleLabel.className = `${SPONSOR_CARD_CLASS}-toggle-label`;
  toggleLabel.textContent = text('sponsorCardSponsorAction');
  toggle.appendChild(toggleLabel);
  toggle.appendChild(createChevron(doc));
  head.appendChild(toggle);

  root.appendChild(head);

  const body = doc.createElement('div');
  body.className = `${SPONSOR_CARD_CLASS}-body`;
  body.id = bodyId;
  body.hidden = true;

  const grid = doc.createElement('div');
  grid.className = `${SPONSOR_CARD_CLASS}-grid`;
  grid.dataset.count = String(methods.length);
  for (const method of methods) {
    const plate = doc.createElement('div');
    plate.className = `${SPONSOR_CARD_CLASS}-plate`;

    const img = doc.createElement('img');
    img.src = method.qrSrc;
    img.alt = method.qrAltKey ? text(method.qrAltKey) : (method.labelFallback ?? '');
    img.decoding = 'async';
    plate.appendChild(img);

    const name = doc.createElement('div');
    name.className = `${SPONSOR_CARD_CLASS}-plate-name`;
    name.textContent = method.labelKey ? text(method.labelKey) : (method.labelFallback ?? '');
    plate.appendChild(name);

    if (method.href) {
      const linkRow = doc.createElement('div');
      linkRow.className = `${SPONSOR_CARD_CLASS}-plate-link-row`;
      const label = method.linkLabel || method.href.replace(/^https?:\/\//, '');
      linkRow.appendChild(externalLink(doc, `${SPONSOR_CARD_CLASS}-plate-link`, method.href, label));
      plate.appendChild(linkRow);
    } else {
      const sub = doc.createElement('div');
      sub.className = `${SPONSOR_CARD_CLASS}-plate-sub`;
      sub.textContent = text('sponsorCardQrHint');
      plate.appendChild(sub);
    }
    grid.appendChild(plate);
  }
  body.appendChild(grid);

  const foot = doc.createElement('div');
  foot.className = `${SPONSOR_CARD_CLASS}-foot`;
  const note = doc.createElement('span');
  note.className = `${SPONSOR_CARD_CLASS}-note`;
  note.textContent = text('supportScanNote');
  foot.appendChild(note);

  const links = doc.createElement('div');
  links.className = `${SPONSOR_CARD_CLASS}-links`;
  links.appendChild(externalLink(doc, `${SPONSOR_CARD_CLASS}-blog-link`, sponsorPageUrl(language), text('sponsorCardBlogSponsor')));
  links.appendChild(externalLink(doc, `${SPONSOR_CARD_CLASS}-blog-link`, `${sponsorSiteBaseUrl(language)}/`, text('sponsorCardBlogHome')));
  foot.appendChild(links);

  body.appendChild(foot);
  root.appendChild(body);

  toggle.addEventListener('click', () => {
    const open = body.hidden;
    body.hidden = !open;
    toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    toggleLabel.textContent = text(open ? 'supportCollapse' : 'sponsorCardSponsorAction');
    root.classList.toggle('is-open', open);
  });

  container.appendChild(root);
  return root;
}
