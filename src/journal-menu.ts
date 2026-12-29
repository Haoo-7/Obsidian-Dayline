import { Notice, type Menu } from 'obsidian';
import { t } from './i18n';
import { TIMELINE_ICON } from './dayline-view-icons';
import type { JournalMenuAction } from './context-menu-actions';

const appearance = {
  open: ['openJournalEntry', 'file-text'],
  createNote: ['createJournalForDate', 'file-plus-2'],
  editTitle: ['editJournalTitle', 'pencil'],
  mood: ['recordJournalMood', 'heart-pulse'],
  toggleFavorite: ['favorite', 'star'],
  chooseCover: ['chooseJournalCover', 'image'],
  viewInTimeline: ['viewJournalInTimeline', TIMELINE_ICON],
} as const;

export function populateJournalMenu(menu: Menu, settings: Parameters<typeof t>[0], actions: JournalMenuAction[], handlers: Partial<Record<JournalMenuAction['id'], () => unknown>>): void {
  // Use Obsidian's themed Menu in both panes, including on macOS.
  menu.setUseNativeMenu(false);
  for (const { id, favorite } of actions) {
    if (id === 'toggleFavorite' || id === 'viewInTimeline') menu.addSeparator();
    const [label, icon] = appearance[id];
    menu.addItem((item) => item.setTitle(t(settings, id === 'toggleFavorite' && favorite ? 'unfavorite' : label))
      .setIcon(icon).onClick(() => {
        void Promise.resolve().then(() => handlers[id]?.()).catch(() => { new Notice(t(settings, 'journalActionFailed')); });
      }));
  }
}
