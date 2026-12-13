export const COARSE_POINTER_MIN = 44;
export const CALENDAR_POINTER_MOVE_THRESHOLD = 10;

export type CalendarCellTouchRouting = {
  primary: 'date-open';
  secondary: 'external-surface' | 'in-cell';
  showMoodControl: boolean;
  showEntryCountControl: boolean;
  showMediaInfoControl: boolean;
  focusMediaBackground: boolean;
};

export function touchTargetSize(coarsePointer: boolean, desktopSize = 28): number {
  return coarsePointer ? COARSE_POINTER_MIN : desktopSize;
}

export function hasTouchTargetSize(width: number, height: number, coarsePointer: boolean): boolean {
  return !coarsePointer || (width >= COARSE_POINTER_MIN && height >= COARSE_POINTER_MIN);
}

export type BindOpenOnPointerOptions = {
  coarsePointer?: boolean;
  shouldOpen?: (target: EventTarget | null) => boolean;
  /**
   * Opt-in keyboard activation for hosts that expose themselves as buttons
   * (`role="button"` + `tabindex`). Pointer-driven hosts leave this off so the
   * pointer and keyboard paths never both fire for one interaction.
   */
  keyboard?: boolean;
  /** For delayed taps, target is the original press, even on a window release. */
  onOpen: (event: Event, target: EventTarget | null) => void;
};

/** Enter/Space activation keys for a `role="button"` host. */
const KEYBOARD_ACTIVATION_KEYS = ['Enter', ' ', 'Spacebar'];

/**
 * Desktop opens on pointerdown so the first click after sidebar focus loss is
 * not absorbed by leaf activation. A touch belongs to the accepted press until
 * it ends. Keyboard activation and rejected presses cannot change its target.
 * Cancel on repaint, dispose the entire binding on mode change or teardown.
 */
export function bindOpenOnPointer(element: HTMLElement, options: BindOpenOnPointerOptions) {
  const shouldOpen = options.shouldOpen ?? (() => true);
  const host = element.ownerDocument.defaultView!;
  let gesture: { id: number; x: number; y: number; attached: boolean; target: Node } | null = null;

  const onKey = (event: KeyboardEvent) => {
    if (!KEYBOARD_ACTIVATION_KEYS.includes(event.key) || !shouldOpen(event.target)) return;
    event.preventDefault();
    event.stopPropagation();
    options.onOpen(event, event.target);
  };
  const cancel = () => {
    if (!gesture) return;
    gesture = null;
    host.removeEventListener('pointermove', onMove);
    host.removeEventListener('pointerup', onUp);
    host.removeEventListener('pointercancel', onCancel);
    host.removeEventListener('blur', cancel);
  };
  const isTap = (event: PointerEvent) => gesture
    && (!gesture.attached || element.isConnected)
    && element.contains(gesture.target)
    && isCalendarTapGesture(gesture.x, gesture.y, event.clientX, event.clientY);
  const onMove = (event: PointerEvent) => {
    if (gesture && gesture.id === event.pointerId && !isTap(event)) cancel();
  };
  const onUp = (event: PointerEvent) => {
    if (!gesture || gesture.id !== event.pointerId) return;
    const target = gesture.target;
    const tap = isTap(event);
    cancel();
    if (!tap) return;
    event.preventDefault();
    event.stopPropagation();
    options.onOpen(event, target);
  };
  const onCancel = (event: PointerEvent) => {
    if (gesture && gesture.id === event.pointerId) cancel();
  };
  const onDown = (event: PointerEvent) => {
    // A context click must not open a note before its menu appears.
    if (event.isPrimary === false || (event.button !== undefined && event.button !== 0)
      || (event.ctrlKey && event.pointerType === 'mouse')) return;
    if (!shouldOpen(event.target)) return;
    if (!options.coarsePointer) {
      event.stopPropagation();
      options.onOpen(event, event.target);
      return;
    }
    cancel();
    gesture = {
      id: event.pointerId, x: event.clientX, y: event.clientY,
      attached: element.isConnected, target: event.target as Node,
    };
    host.addEventListener('pointermove', onMove, { passive: true });
    host.addEventListener('pointerup', onUp, { passive: false });
    host.addEventListener('pointercancel', onCancel, { passive: true });
    host.addEventListener('blur', cancel);
  };
  if (options.keyboard) element.addEventListener('keydown', onKey);
  element.addEventListener('pointerdown', onDown);
  return Object.assign(() => {
    cancel();
    element.removeEventListener('pointerdown', onDown);
    if (options.keyboard) element.removeEventListener('keydown', onKey);
  }, { cancel });
}

/** A coarse-pointer release is a tap only when it stayed within this radius. */
export function isCalendarTapGesture(
  startX: unknown,
  startY: unknown,
  endX: unknown,
  endY: unknown,
  threshold = CALENDAR_POINTER_MOVE_THRESHOLD,
): boolean {
  // This runs on every pointermove of a touch gesture. Coercing the four
  // coordinates and the threshold individually avoids the five-element array
  // and its `map` the previous version allocated per event.
  const fromX = Number(startX);
  const fromY = Number(startY);
  const toX = Number(endX);
  const toY = Number(endY);
  const limit = Number(threshold);
  if (!Number.isFinite(fromX) || !Number.isFinite(fromY)
    || !Number.isFinite(toX) || !Number.isFinite(toY)
    || !Number.isFinite(limit) || limit < 0) return false;
  return Math.hypot(toX - fromX, toY - fromY) <= limit;
}

export function calendarCellTouchRouting(coarsePointer: boolean, phoneLayout = coarsePointer): CalendarCellTouchRouting {
  // Phone layouts keep one large date surface so scrolling never competes with
  // nested controls. The mood pip is the one in-cell exception: it claims its
  // own press (stopPropagation) so it never starts the date gesture, and hiding
  // it left the month grid on a phone without any mood marker at all. Entry
  // count and media controls stay external, and touch-capable desktop hosts
  // (notably Windows) keep the full in-cell set.
  if (coarsePointer && phoneLayout) {
    return {
      primary: 'date-open',
      secondary: 'external-surface',
      showMoodControl: true,
      showEntryCountControl: false,
      showMediaInfoControl: false,
      focusMediaBackground: false,
    };
  }
  if (coarsePointer) {
    return {
      primary: 'date-open',
      secondary: 'in-cell',
      showMoodControl: true,
      showEntryCountControl: true,
      showMediaInfoControl: true,
      focusMediaBackground: true,
    };
  }
  return {
    primary: 'date-open',
    secondary: 'in-cell',
    showMoodControl: true,
    showEntryCountControl: true,
    showMediaInfoControl: true,
    focusMediaBackground: true,
  };
}
