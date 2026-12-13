import { MOOD_LEVELS, type MoodScore } from './mood';

type Rgb = { r: number; g: number; b: number };
type Hsl = { h: number; s: number; l: number };

export type FluidMoodControlOptions = {
  initialScore: MoodScore | null;
  accessibleLabel: string;
  emptyLabel: string;
  labelForScore: (score: MoodScore) => string;
  onPreview?: (value: number, color: string) => void;
  onCommit: (score: MoodScore) => void;
  onActivate?: (score: MoodScore) => void;
};

export function clampMoodValue(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(-2, Math.min(2, value));
}

export function moodValueFromPosition(clientX: number, left: number, width: number): number {
  if (!Number.isFinite(width) || width <= 0) return 0;
  return clampMoodValue(((clientX - left) / width) * 4 - 2);
}

export function snapMoodScore(value: number): MoodScore {
  return Math.round(clampMoodValue(value)) as MoodScore;
}

function parseHexColor(color: string): Rgb {
  const value = color.replace('#', '');
  const expanded = value.length === 3 ? value.split('').map((part) => `${part}${part}`).join('') : value;
  const parsed = Number.parseInt(expanded, 16);
  return {
    r: (parsed >> 16) & 255,
    g: (parsed >> 8) & 255,
    b: parsed & 255,
  };
}

function rgbToHex({ r, g, b }: Rgb): string {
  return `#${[r, g, b]
    .map((channel) => Math.round(channel).toString(16).padStart(2, '0'))
    .join('')}`;
}

function rgbToHsl({ r, g, b }: Rgb): Hsl {
  const red = r / 255;
  const green = g / 255;
  const blue = b / 255;
  const max = Math.max(red, green, blue);
  const min = Math.min(red, green, blue);
  const delta = max - min;
  const lightness = (max + min) / 2;
  let hue = 0;
  if (delta > 0) {
    if (max === red) hue = 60 * (((green - blue) / delta) % 6);
    else if (max === green) hue = 60 * ((blue - red) / delta + 2);
    else hue = 60 * ((red - green) / delta + 4);
  }
  if (hue < 0) hue += 360;
  return {
    h: hue,
    s: delta === 0 ? 0 : delta / (1 - Math.abs(2 * lightness - 1)),
    l: lightness,
  };
}

function hslToRgb({ h, s, l }: Hsl): Rgb {
  const hue = ((h % 360) + 360) % 360;
  const chroma = (1 - Math.abs(2 * l - 1)) * s;
  const x = chroma * (1 - Math.abs(((hue / 60) % 2) - 1));
  const offset = l - chroma / 2;
  let red = 0;
  let green = 0;
  let blue = 0;
  if (hue < 60) [red, green] = [chroma, x];
  else if (hue < 120) [red, green] = [x, chroma];
  else if (hue < 180) [green, blue] = [chroma, x];
  else if (hue < 240) [green, blue] = [x, chroma];
  else if (hue < 300) [red, blue] = [x, chroma];
  else [red, blue] = [chroma, x];
  return {
    r: (red + offset) * 255,
    g: (green + offset) * 255,
    b: (blue + offset) * 255,
  };
}

function mixHsl(from: Rgb, to: Rgb, amount: number): Rgb {
  const start = rgbToHsl(from);
  const end = rgbToHsl(to);
  const t = Math.max(0, Math.min(1, amount));
  const hueDelta = ((end.h - start.h + 540) % 360) - 180;
  const saturationDip = Math.sin(Math.PI * t)
    * Math.min(0.24, Math.max(0, (Math.abs(hueDelta) - 60) / 360));
  return hslToRgb({
    h: start.h + hueDelta * t,
    s: Math.max(0, start.s + (end.s - start.s) * t - saturationDip),
    l: start.l + (end.l - start.l) * t,
  });
}

export function interpolateMoodColor(value: number): string {
  const clamped = clampMoodValue(value);
  const lowerScore = Math.floor(clamped) as MoodScore;
  const upperScore = Math.ceil(clamped) as MoodScore;
  const lower = MOOD_LEVELS.find((level) => level.score === lowerScore) ?? MOOD_LEVELS[0];
  const upper = MOOD_LEVELS.find((level) => level.score === upperScore) ?? MOOD_LEVELS[MOOD_LEVELS.length - 1];
  return rgbToHex(mixHsl(parseHexColor(lower.color), parseHexColor(upper.color), clamped - lowerScore));
}

function colorWithAlpha(color: string, alpha: number): string {
  const { r, g, b } = parseHexColor(color);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function traceFluidPath(
  context: CanvasRenderingContext2D,
  centerX: number,
  centerY: number,
  radius: number,
  value: number,
  phase: number,
  layer: number,
): void {
  const positive = (value + 2) / 4;
  const energy = 0.045 + Math.abs(value) * 0.018;
  const count = 96;
  context.beginPath();
  for (let index = 0; index <= count; index += 1) {
    const angle = (index / count) * Math.PI * 2 - Math.PI / 2;
    const fourLobe = Math.sin(angle * 4 + phase * 0.72 + layer * 0.48);
    const fiveLobe = Math.sin(angle * 5 - phase * 0.58 + layer * 0.31);
    const drift = Math.sin(angle * 2 + phase * 0.36 + layer) * 0.018;
    const modulation = (fourLobe * (1 - positive) + fiveLobe * positive) * energy + drift;
    const localRadius = radius * (1 + modulation);
    const x = centerX + Math.cos(angle) * localRadius;
    const y = centerY + Math.sin(angle) * localRadius * (0.96 + positive * 0.04);
    if (index === 0) context.moveTo(x, y);
    else context.lineTo(x, y);
  }
  context.closePath();
}

export function drawFluidMood(
  canvas: HTMLCanvasElement,
  value: number,
  phase = 0,
  dimensions?: { width: number; height: number; pixelRatio?: number },
  /** Colour the caller already interpolated for `value`, to avoid doing it twice. */
  color?: string,
): boolean {
  const context = canvas.getContext('2d');
  if (!context) return false;

  // Callers that already know the box (a cached ResizeObserver measurement)
  // must not force a layout read on every animation frame.
  const needsMeasure = dimensions?.width === undefined || dimensions?.height === undefined;
  const rect = needsMeasure ? canvas.getBoundingClientRect() : null;
  const width = Math.max(1, Math.round(dimensions?.width ?? rect?.width ?? canvas.clientWidth));
  const height = Math.max(1, Math.round(dimensions?.height ?? rect?.height ?? canvas.clientHeight));
  const pixelRatio = Math.max(1, Math.min(
    2,
    dimensions?.pixelRatio ?? canvas.ownerDocument?.defaultView?.devicePixelRatio ?? window.devicePixelRatio ?? 1,
  ));
  const targetWidth = Math.round(width * pixelRatio);
  const targetHeight = Math.round(height * pixelRatio);
  if (canvas.width !== targetWidth || canvas.height !== targetHeight) {
    canvas.width = targetWidth;
    canvas.height = targetHeight;
  }
  context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  context.clearRect(0, 0, width, height);

  const clamped = clampMoodValue(value);
  const activeColor = color ?? interpolateMoodColor(clamped);
  const centerX = width / 2;
  const centerY = height / 2;
  const baseRadius = Math.min(width, height) * (0.225 + ((clamped + 2) / 4) * 0.025);
  const glow = context.createRadialGradient(centerX, centerY, baseRadius * 0.1, centerX, centerY, baseRadius * 1.72);
  glow.addColorStop(0, colorWithAlpha(activeColor, 0.45));
  glow.addColorStop(0.55, colorWithAlpha(activeColor, 0.2));
  glow.addColorStop(1, colorWithAlpha(activeColor, 0));
  context.fillStyle = glow;
  context.fillRect(0, 0, width, height);

  for (let layer = 0; layer < 4; layer += 1) {
    const radius = baseRadius * (1.42 - layer * 0.23);
    traceFluidPath(context, centerX, centerY, radius, clamped, phase, layer);
    const fill = context.createRadialGradient(
      centerX - radius * 0.28,
      centerY - radius * 0.34,
      radius * 0.08,
      centerX,
      centerY,
      radius * 1.18,
    );
    fill.addColorStop(0, colorWithAlpha('#ffffff', 0.58 - layer * 0.08));
    fill.addColorStop(0.44, colorWithAlpha(activeColor, 0.22 + layer * 0.08));
    fill.addColorStop(1, colorWithAlpha(activeColor, 0.05 + layer * 0.09));
    context.fillStyle = fill;
    context.fill();
    context.lineWidth = Math.max(1, 1.35 - layer * 0.12);
    context.strokeStyle = colorWithAlpha(layer === 0 ? '#ffffff' : activeColor, 0.58 - layer * 0.07);
    context.stroke();
  }

  const coreRadius = Math.max(3, baseRadius * 0.075);
  context.beginPath();
  context.arc(centerX, centerY, coreRadius, 0, Math.PI * 2);
  context.fillStyle = colorWithAlpha('#ffffff', 0.82);
  context.fill();
  return true;
}

export class FluidMoodControl {
  private readonly root: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly valueLabel: HTMLElement;
  private readonly liveRegion: HTMLElement;
  private readonly handle: HTMLElement;
  private readonly track: HTMLElement;
  private readonly options: FluidMoodControlOptions;
  private readonly mediaQuery: MediaQueryList | null;
  private readonly ownerDocument: Document;
  private readonly ownerWindow: Window;
  private resizeObserver: ResizeObserver | null = null;
  private animationFrame: number | null = null;
  private frameRunning = false;
  private canvasSize: { width: number; height: number; pixelRatio: number } | null = null;
  /** Track box captured for the current gesture; see `updateFromPointer`. */
  private trackBox: DOMRect | null = null;
  private gestureDoc: Document | null = null;
  private activePointerId: number | null = null;
  private pendingTouch: { pointerId: number; x: number; y: number; onTrack: boolean } | null = null;
  private dragStartScore: MoodScore | null = null;
  private dragStartValue = 0;
  private selectedScore: MoodScore | null;
  private displayValue: number;
  private targetValue: number;
  private phase = 0;
  private lastFrame = 0;
  private lastPreviewColor: string | null = null;
  // Last values written to the DOM, so an unchanged frame writes nothing.
  private writtenColor: string | null = null;
  private writtenPosition: string | null = null;
  private writtenEmpty: boolean | null = null;
  private writtenAriaValue: string | null = null;
  private writtenLabel: string | null = null;
  private destroyed = false;

  constructor(root: HTMLElement, options: FluidMoodControlOptions) {
    this.root = root;
    this.options = options;
    // Popout windows have their own document; listeners and measurements must
    // follow it instead of the main window globals.
    this.ownerDocument = root.ownerDocument || document;
    this.ownerWindow = this.ownerDocument.defaultView || window;
    this.selectedScore = options.initialScore;
    this.displayValue = options.initialScore ?? 0;
    this.targetValue = this.displayValue;
    this.mediaQuery = typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)')
      : null;

    root.classList.add('journal-fluid-mood-control');
    root.tabIndex = 0;
    root.setAttribute('role', 'slider');
    root.setAttribute('aria-label', options.accessibleLabel);
    root.setAttribute('aria-valuemin', '-2');
    root.setAttribute('aria-valuemax', '2');
    root.setAttribute('aria-orientation', 'horizontal');

    const visual = createDiv();
    visual.className = 'journal-fluid-visual';
    this.canvas = createEl('canvas');
    this.canvas.className = 'journal-fluid-canvas';
    this.canvas.setAttribute('aria-hidden', 'true');
    visual.append(this.canvas);

    const readout = createDiv();
    readout.className = 'journal-fluid-readout';
    this.valueLabel = createEl('strong');
    this.valueLabel.className = 'journal-fluid-value';
    readout.append(this.valueLabel);

    this.track = createDiv();
    this.track.className = 'journal-fluid-track';
    this.track.setAttribute('aria-hidden', 'true');
    const spectrum = createSpan();
    spectrum.className = 'journal-fluid-track-spectrum';
    this.handle = createSpan();
    this.handle.className = 'journal-fluid-handle';
    this.track.append(spectrum, this.handle);

    const endpoints = createDiv();
    endpoints.className = 'journal-fluid-endpoints';
    const low = createSpan();
    low.textContent = options.labelForScore(-2);
    const high = createSpan();
    high.textContent = options.labelForScore(2);
    endpoints.append(low, high);

    this.liveRegion = createSpan();
    this.liveRegion.className = 'journal-visually-hidden';
    this.liveRegion.setAttribute('aria-live', 'polite');
    root.append(visual, readout, this.track, endpoints, this.liveRegion);

    root.addEventListener('pointerdown', this.handlePointerDown);
    root.addEventListener('keydown', this.handleKeydown);
    this.ownerDocument.addEventListener('visibilitychange', this.handleVisibilityChange);
    this.mediaQuery?.addEventListener?.('change', this.handleMotionChange);
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver((entries) => {
        this.cacheCanvasSize(entries?.[0]?.contentRect);
        this.trackBox = null;
        this.renderFrame();
      });
      this.resizeObserver.observe(this.canvas);
    }
    this.measureCanvas();
    this.updatePresentation(false);
  }

  focus(): void {
    this.root.focus();
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    const pointerId = this.activePointerId ?? this.pendingTouch?.pointerId;
    this.activePointerId = null;
    this.pendingTouch = null;
    this.stopListeningForGesture();
    if (pointerId !== undefined && pointerId !== null) this.releasePointer(pointerId);
    this.root.classList.remove('is-dragging');
    this.trackBox = null;
    this.stopAnimation();
    this.resizeObserver?.disconnect();
    this.root.removeEventListener('pointerdown', this.handlePointerDown);
    this.root.removeEventListener('keydown', this.handleKeydown);
    this.ownerDocument.removeEventListener('visibilitychange', this.handleVisibilityChange);
    this.mediaQuery?.removeEventListener?.('change', this.handleMotionChange);
  }

  private readonly handlePointerDown = (event: PointerEvent): void => {
    if (event.button !== 0 || event.isPrimary === false || this.activePointerId !== null || this.pendingTouch) return;
    // Follow the pointer on the document so overshooting the leftmost handle
    // still receives move/up after the control or an overflow ancestor clips it.
    this.listenForGesture();
    if (event.pointerType === 'touch') {
      // Do not preview or capture until horizontal intent is established.
      this.pendingTouch = {
        pointerId: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        onTrack: event.target instanceof Node && this.track.contains(event.target),
      };
      return;
    }
    this.beginPointerDrag(event);
  };

  private beginPointerDrag(event: PointerEvent): void {
    event.preventDefault();
    // A new gesture starts a new measurement; the box is reused for its moves.
    this.trackBox = null;
    this.activePointerId = event.pointerId;
    this.dragStartScore = this.selectedScore;
    this.dragStartValue = this.displayValue;
    this.root.classList.add('is-dragging');
    this.capturePointer(event.pointerId);
    this.updateFromPointer(event.clientX);
  }

  private resolveTouch(event: PointerEvent, ending = false): void {
    const pending = this.pendingTouch;
    if (!pending || pending.pointerId !== event.pointerId) return;
    const dx = Math.abs(event.clientX - pending.x);
    const dy = Math.abs(event.clientY - pending.y);
    if (Math.max(dx, dy) < 8) {
      if (!ending) return;
      this.pendingTouch = null;
      if (pending.onTrack) this.beginPointerDrag(event);
      else this.releasePointer(event.pointerId);
      return;
    }
    this.pendingTouch = null;
    if (dx > dy) this.beginPointerDrag(event);
    else this.releasePointer(event.pointerId);
  }

  private readonly handlePointerMove = (event: PointerEvent): void => {
    this.resolveTouch(event);
    if (event.pointerId !== this.activePointerId) {
      this.stopListeningIfIdle();
      return;
    }
    event.preventDefault();
    this.updateFromPointer(event.clientX);
  };

  private readonly handlePointerUp = (event: PointerEvent): void => {
    this.resolveTouch(event, true);
    if (event.pointerId !== this.activePointerId) {
      this.stopListeningIfIdle();
      return;
    }
    event.preventDefault();
    this.updateFromPointer(event.clientX);
    this.activePointerId = null;
    this.releasePointer(event.pointerId);
    this.root.classList.remove('is-dragging');
    this.stopListeningForGesture();
    // Persist the user's actual release position even when the visual easing
    // frame has not caught up with the latest pointer event yet.
    this.commitScore(snapMoodScore(this.targetValue));
  };

  private readonly handlePointerCancel = (event: PointerEvent): void => {
    if (event.pointerId === this.pendingTouch?.pointerId) {
      this.pendingTouch = null;
      this.releasePointer(event.pointerId);
      this.stopListeningIfIdle();
      return;
    }
    if (event.pointerId !== this.activePointerId) return;
    this.activePointerId = null;
    this.releasePointer(event.pointerId);
    this.root.classList.remove('is-dragging');
    this.stopListeningForGesture();
    this.selectedScore = this.dragStartScore;
    this.displayValue = this.dragStartValue;
    this.targetValue = this.dragStartScore ?? this.dragStartValue;
    if (this.prefersReducedMotion()) this.displayValue = this.targetValue;
    this.updatePresentation(false);
  };

  private listenForGesture(): void {
    if (this.gestureDoc) return;
    const doc = this.root.ownerDocument;
    this.gestureDoc = doc;
    doc.addEventListener('pointermove', this.handlePointerMove, { capture: true, passive: false });
    doc.addEventListener('pointerup', this.handlePointerUp, { capture: true });
    doc.addEventListener('pointercancel', this.handlePointerCancel, { capture: true });
  }

  private stopListeningForGesture(): void {
    const doc = this.gestureDoc;
    if (!doc) return;
    this.gestureDoc = null;
    doc.removeEventListener('pointermove', this.handlePointerMove, { capture: true });
    doc.removeEventListener('pointerup', this.handlePointerUp, { capture: true });
    doc.removeEventListener('pointercancel', this.handlePointerCancel, { capture: true });
  }

  private stopListeningIfIdle(): void {
    if (this.activePointerId !== null || this.pendingTouch) return;
    this.stopListeningForGesture();
  }

  private capturePointer(pointerId: number): void {
    try {
      this.root.setPointerCapture?.(pointerId);
    } catch {
      // Synthetic pointer events do not have a native active pointer to capture.
    }
  }

  private releasePointer(pointerId: number): void {
    try {
      if (this.root.hasPointerCapture?.(pointerId) === false) return;
      this.root.releasePointerCapture?.(pointerId);
    } catch {
      // The browser may already have released capture during cancellation.
    }
  }

  private readonly handleKeydown = (event: KeyboardEvent): void => {
    let next: MoodScore | null = null;
    const current = this.selectedScore ?? 0;
    if (event.key === 'ArrowRight' || event.key === 'ArrowUp') next = snapMoodScore(current + 1);
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') next = snapMoodScore(current - 1);
    else if (event.key === 'Home') next = -2;
    else if (event.key === 'End') next = 2;
    else if ((event.key === 'Enter' || event.key === ' ') && this.selectedScore !== null) {
      event.preventDefault();
      this.options.onActivate?.(this.selectedScore);
      return;
    } else return;

    event.preventDefault();
    this.commitScore(next);
  };

  private readonly handleVisibilityChange = (): void => {
    if (this.ownerDocument.hidden) this.stopAnimation();
    else this.startAnimation();
  };

  private readonly handleMotionChange = (): void => {
    if (this.prefersReducedMotion()) {
      this.displayValue = this.targetValue;
      this.stopAnimation();
      this.renderFrame();
    } else {
      this.startAnimation();
    }
  };

  private updateFromPointer(clientX: number): void {
    // Measuring the track on every pointermove interleaved a layout read with
    // the style writes below, so a 120 Hz stylus forced 120 layouts a second.
    // The box only changes on a resize or a scroll, so it is cached per gesture.
    const rect = this.trackBox ?? this.track.getBoundingClientRect();
    this.trackBox = rect;
    this.targetValue = moodValueFromPosition(clientX, rect.left, rect.width);
    // Pointer tracking should feel attached to the finger. The eased motion
    // is reserved for the settle from a fractional release to the stored
    // five-step score.
    if (this.activePointerId !== null || this.prefersReducedMotion()) {
      this.displayValue = this.targetValue;
    }
    this.updatePresentation(false);
  }

  private commitScore(score: MoodScore): void {
    this.selectedScore = score;
    this.targetValue = score;
    if (this.prefersReducedMotion()) this.displayValue = score;
    this.updatePresentation(true);
    this.options.onCommit(score);
  }

  private updatePresentation(announce: boolean, render = true): void {
    const nearest = snapMoodScore(this.displayValue);
    const presentedScore = this.activePointerId === null && this.selectedScore !== null
      ? this.selectedScore
      : nearest;
    const label = this.selectedScore === null && this.activePointerId === null
      ? this.options.emptyLabel
      : this.options.labelForScore(presentedScore);
    const color = interpolateMoodColor(this.displayValue);
    const position = `${((this.displayValue + 2) / 4) * 100}%`;
    // Every one of these writes invalidates style for the slider subtree, and
    // this runs on each pointermove and on each animation frame. Writing only
    // what changed keeps a drag from re-styling the control 120 times a second
    // for values that are already on screen.
    if (color !== this.writtenColor) {
      this.writtenColor = color;
      this.root.style.setProperty('--journal-mood-active', color);
    }
    if (position !== this.writtenPosition) {
      this.writtenPosition = position;
      this.root.style.setProperty('--journal-mood-position', position);
    }
    if (color !== this.lastPreviewColor) {
      this.lastPreviewColor = color;
      this.options.onPreview?.(this.displayValue, color);
    }
    const empty = this.selectedScore === null && this.activePointerId === null;
    if (empty !== this.writtenEmpty) {
      this.writtenEmpty = empty;
      this.root.classList.toggle('is-empty', empty);
    }
    const ariaValue = String(Number((this.activePointerId === null ? (this.selectedScore ?? 0) : this.displayValue).toFixed(3)));
    if (ariaValue !== this.writtenAriaValue) {
      this.writtenAriaValue = ariaValue;
      this.root.setAttribute('aria-valuenow', ariaValue);
    }
    if (label !== this.writtenLabel) {
      this.writtenLabel = label;
      this.root.setAttribute('aria-valuetext', label);
      this.valueLabel.textContent = label;
      this.handle.setAttribute('data-label', label);
    }
    if (announce) this.liveRegion.textContent = label;
    // During a drag the animation loop already redraws every frame, so a second
    // redraw here doubled the canvas work for the same frame.
    if (render && this.animationFrame === null && !this.frameRunning) this.renderFrame();
    this.startAnimation();
  }

  private prefersReducedMotion(): boolean {
    return this.mediaQuery?.matches === true;
  }

  /** True once the eased value has reached its target and no gesture is active. */
  private hasConverged(): boolean {
    return this.activePointerId === null && this.displayValue === this.targetValue;
  }

  private startAnimation(): void {
    if (
      this.destroyed
      || this.frameRunning
      || this.animationFrame !== null
      || this.prefersReducedMotion()
      || this.ownerDocument.hidden
      || !this.root.isConnected
      || this.hasConverged()
    ) return;
    this.lastFrame = this.ownerWindow.performance?.now?.() ?? Date.now();
    this.animationFrame = this.ownerWindow.requestAnimationFrame(this.animate);
  }

  private stopAnimation(): void {
    if (this.animationFrame === null) return;
    this.ownerWindow.cancelAnimationFrame(this.animationFrame);
    this.animationFrame = null;
  }

  private readonly animate = (time: number): void => {
    this.animationFrame = null;
    if (this.destroyed || this.ownerDocument.hidden || this.prefersReducedMotion() || !this.root.isConnected) return;
    this.frameRunning = true;
    const elapsed = Math.min(48, Math.max(0, time - this.lastFrame));
    this.lastFrame = time;
    const distance = this.targetValue - this.displayValue;
    const easing = Math.min(0.48, Math.max(0.08, 1 - Math.exp(-elapsed / 72)));
    this.displayValue = Math.abs(distance) < 0.002
      ? this.targetValue
      : this.displayValue + distance * easing;
    this.updatePresentation(false, false);
    this.phase += elapsed * 0.00042;
    this.renderFrame();
    const converged = this.hasConverged();
    this.frameRunning = false;
    // Settle instead of redrawing at 60fps forever: the loop restarts from
    // updatePresentation as soon as a new value or gesture arrives.
    if (!converged) this.animationFrame = this.ownerWindow.requestAnimationFrame(this.animate);
  };

  /** Cache the canvas box so drawing never measures per frame. */
  private measureCanvas(): void {
    this.cacheCanvasSize(this.canvas.getBoundingClientRect());
  }

  private cacheCanvasSize(box: { width?: number; height?: number } | null | undefined): void {
    const width = Math.round(box?.width ?? 0);
    const height = Math.round(box?.height ?? 0);
    if (width <= 0 || height <= 0) return;
    const ratio = this.ownerWindow.devicePixelRatio || 1;
    this.canvasSize = { width, height, pixelRatio: Math.max(1, Math.min(2, ratio)) };
  }

  private renderFrame(): void {
    if (!this.canvasSize) this.measureCanvas();
    drawFluidMood(
      this.canvas,
      this.displayValue,
      this.phase,
      this.canvasSize ?? undefined,
      this.writtenColor ?? undefined,
    );
  }
}
