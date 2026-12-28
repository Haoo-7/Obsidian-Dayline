import { App, Component, MarkdownRenderer, Modal } from 'obsidian';
import compactWordmarkSvg from '../assets/dayline-wordmark-compact.svg';
import daylineLogoSvg from '../assets/dayline-logo.svg?raw';
import { LanguageSettings, t } from './i18n';
import { renderReleaseNotesSponsor } from './release-notes-sponsor';
import { renderSettingsBrand } from './settings-brand';
import { SUPPORT_REPOSITORY_URL } from './settings-support';

export const RELEASE_NOTES_MODAL_CLASS = 'dayline-release-notes-modal';
export const RELEASE_NOTES_BRAND_CLASS = 'dayline-rn-brand';

export interface ReleaseNotesModalOptions {
  settings?: LanguageSettings;
  markdown?: string;
  versionLabel?: string;
  fromVersion?: string | null;
  truncated?: boolean;
  onCloseCallback?: () => void;
}

/** Full bilingual changelog on GitHub, opened in the system browser. */
export function releaseNotesChangelogUrl(): string {
  return `${SUPPORT_REPOSITORY_URL}/blob/master/CHANGELOG.md`;
}

/**
 * "What's new" dialog shared by the automatic post-update prompt, the settings
 * button and the command palette entry.
 *
 * Renders through Obsidian's `MarkdownRenderer` into a child `Component` that
 * this modal unloads in `onClose`, so rendered markdown never leaks after the
 * dialog is dismissed. `onClose` notifies the caller once to advance the read
 * marker (the caller decides whether an unload-triggered close counts).
 */
export class ReleaseNotesModal extends Modal {
  private readonly options: ReleaseNotesModalOptions;
  private readonly settings: LanguageSettings;
  private readonly markdown: string;
  private readonly versionLabel: string;
  private readonly truncated: boolean;
  private closedNotified = false;
  private renderComponent: Component | null = null;
  private renderToken = 0;

  constructor(app: App, options: ReleaseNotesModalOptions = {}) {
    super(app);
    this.options = options;
    this.settings = options.settings ?? {};
    this.markdown = String(options.markdown ?? '');
    this.versionLabel = String(options.versionLabel ?? '');
    this.truncated = options.truncated === true;
  }

  private text(key: string, values?: Record<string, unknown>): string {
    return t(this.settings, key, values);
  }

  onOpen(): void {
    this.modalEl.addClass(RELEASE_NOTES_MODAL_CLASS);
    const titleText = this.text('releaseNotesModalTitle', {
      version: this.versionLabel || this.text('releaseNotesCommand'),
    });
    const versionTag = this.versionLabel ? `v${this.versionLabel} · ` : '';
    const subtitle = `${versionTag}${this.text('releaseNotesSettingName')}`;
    this.titleEl.empty();
    const brandRow = renderSettingsBrand(this.titleEl, {
      markSvg: daylineLogoSvg,
      wordmarkSvg: compactWordmarkSvg,
      doc: this.titleEl.ownerDocument,
    });
    brandRow.classList.add(RELEASE_NOTES_BRAND_CLASS);
    brandRow.createSpan({ cls: 'dayline-rn-brand-title', text: subtitle });
    this.modalEl.setAttribute('aria-label', titleText);
    const { contentEl } = this;
    contentEl.empty();

    if (this.truncated) {
      contentEl.createDiv({ cls: 'dayline-rn-notice', text: this.text('releaseNotesTruncated') });
    }

    const body = contentEl.createDiv({ cls: 'dayline-rn-body markdown-rendered', attr: { tabindex: '-1' } });
    this.renderBody(body);

    renderReleaseNotesSponsor(contentEl, { settings: this.settings, doc: contentEl.ownerDocument });

    const footer = contentEl.createDiv({ cls: 'dayline-rn-footer' });
    // An ordinary `target="_blank"` external link: Obsidian opens it in the
    // system browser on desktop, iOS and Android without any plugin plumbing.
    footer.createEl('a', {
      cls: 'dayline-rn-changelog-link',
      text: this.text('releaseNotesViewFullChangelog'),
      attr: {
        href: releaseNotesChangelogUrl(),
        target: '_blank',
        rel: 'noopener noreferrer',
      },
    });

    const closeBtn = footer.createEl('button', {
      cls: 'mod-cta dayline-rn-close',
      text: this.text('releaseNotesGotIt'),
      attr: { type: 'button' },
    });
    closeBtn.addEventListener('click', () => this.close());
  }

  private renderBody(body: HTMLElement): void {
    const token = ++this.renderToken;
    this.renderComponent?.unload();
    const component = new Component();
    component.load();
    this.renderComponent = component;
    Promise.resolve(MarkdownRenderer.render(this.app, this.markdown, body, '', component))
      .then(() => {
        if (token === this.renderToken && body.isConnected) this.decorateExternalLinks(body);
      })
      .catch((error: unknown) => {
        if (token !== this.renderToken || !body.isConnected) return;
        console.warn('[Dayline] Release notes render failed:', error instanceof Error ? error.message : String(error));
        body.setText(this.markdown);
      });
  }

  private decorateExternalLinks(body: HTMLElement): void {
    body.querySelectorAll<HTMLAnchorElement>('a[href^="http://"], a[href^="https://"]').forEach((link) => {
      link.setAttribute('target', '_blank');
      link.setAttribute('rel', 'noopener noreferrer');
    });
  }

  private notifyClosedOnce(): void {
    if (this.closedNotified) return;
    this.closedNotified = true;
    try {
      this.options.onCloseCallback?.();
    } catch (error) {
      console.warn('[Dayline] Release notes close callback failed:', error instanceof Error ? error.message : String(error));
    }
  }

  onClose(): void {
    this.notifyClosedOnce();
    this.renderToken += 1;
    this.renderComponent?.unload();
    this.renderComponent = null;
    this.contentEl.empty();
  }
}
