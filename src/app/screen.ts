// What every screen shares: one screen at a time in #root, drawn from HTML; the waiting dots and the
// calibration clock beside it, outside #root; and the remote's keys handed to the screen shown.
//
// Held arrows go through Android MotionTV's gate (MainActivity.dispatchKeyEvent, HeldArrowGate): a
// repeat of a held arrow is dropped while the step before it has not been drawn yet, so that a
// held ▼ moves the focus as fast as the screen can show it, never faster, and stops where it is
// seen to be when the key is let go. A fresh press always goes through.

import { Key, liveKey } from '../platform/keys';
import { utcClockText } from '../platform/clock';
import { Playback } from './playback';
import { scaleClass } from './textScale';

export interface Screen {
  /** The page shows the video under it (no opaque background). */
  transparent?: boolean;
  /** Its text follows Preferences › Text size on TV (Android's ScaledText): TV and the start-up screen. */
  scaledText?: boolean;
  render(): string;
  /** A key, [phase] down or up; [repeat] for a key held down. True when handled. */
  key(k: Key, phase: 'down' | 'up', repeat: boolean, t: number, e: KeyboardEvent): boolean;
  enter?(): void;
  leave?(): void;
  /** After the HTML is in place (to focus an input). */
  after?(): void;
  /**
   * Instead of a redraw: puts what changed in place itself, and says so, while the page must stay as
   * it is (a text field the TV's keyboard is typing in would lose the keyboard).
   */
  drawInPlace?(): boolean;
  /** Takes the media keys as they are (a film); elsewhere they are what live TV makes of them (liveKey). */
  mediaKeys?: boolean;
  /** MotionTV leaves the TV's screen (Home, another app), and is back on it. */
  appHidden?(): void;
  appVisible?(): void;
}

export interface Deps {
  playback: Playback;
  exit: () => void;
}

var root: HTMLElement;
var current: Screen;
var pending = false;
/** The draw refresh() asked for; any draw meanwhile calls it off, so the page is not built twice. */
var pendingTimer: any = null;
var deps: Deps;

export function esc(s: string | number | null | undefined): string {
  if (s === null || s === undefined) return '';
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function show(next: Screen): void {
  if (current && current.leave) current.leave();
  current = next;
  if (next.enter) next.enter();
  draw();
}

function draw(): void {
  pending = false;
  if (pendingTimer !== null) clearTimeout(pendingTimer);
  pendingTimer = null;
  if (!(current.drawInPlace && current.drawInPlace())) {
    var scaled = current.scaledText ? scaleClass() : '';
    root.className = (current.transparent ? 'see-through' : '') + (scaled ? (current.transparent ? ' ' : '') + scaled : '');
    root.innerHTML = current.render();
  }
  if (current.after) current.after();
  if (gateOnDraw) {
    gateOnDraw = false;
    openGateAfterPaint();
  }
}

/** Draws at once, for what must be on screen before the work that follows (a channel change). */
export function drawNow(): void {
  draw();
}

/**
 * Runs [fn] once the page has been painted: after the next animation frame, or after 100 ms should no
 * frame come.
 */
export function afterPaint(fn: () => void): void {
  var done = false;
  function run(): void {
    if (done) return;
    done = true;
    fn();
  }
  if (window.requestAnimationFrame) window.requestAnimationFrame(function () { setTimeout(run, 0); });
  setTimeout(run, 100);
}

var busyEl: HTMLElement | null = null;
var busyClass = '';
var busyIcon = '';

/**
 * The waiting dots in the middle of the screen, with [text] beside them when there is something to say,
 * and before them the reason's [icon] while a channel is tried again (FluxTV's notice card: ProblemIcon,
 * WaitingDots, message). They live outside the page that every refresh redraws, so that their animation
 * runs on undisturbed.
 */
export function setBusy(on: boolean, text: string, icon?: string): void {
  if (!busyEl) busyEl = document.getElementById('busy');
  if (!busyEl) return;
  var shownIcon = on && icon ? icon : '';
  var cls = on ? 'on' + (text ? ' with-text' : '') + (shownIcon ? ' with-icon' : '') : '';
  if (on && text) {
    var label = busyEl.querySelector('.busy-text');
    if (label && label.textContent !== text) label.textContent = text;
  }
  if (shownIcon && shownIcon !== busyIcon) {
    var holder = busyEl.querySelector('.busy-icon');
    if (holder) holder.innerHTML = shownIcon;
    busyIcon = shownIcon;
  }
  if (cls !== busyClass) {
    busyEl.className = cls;
    busyClass = cls;
  }
}

var calibEl: HTMLElement | null = null;
var calibOn = false;
var calibMark = 0;

/**
 * The number of the channel chosen last, shown after the calibration clock: a film's banner frame then
 * names its tune (timing.selectionNo), even when two changes come within a second of each other.
 */
export function setCalibrationMark(n: number): void {
  calibMark = n;
}

/**
 * The calibration clock: the wall clock (UTC) to the millisecond in a corner, drawn every frame while
 * Watch is on screen and Setup has it on. On a film of the screen, the first frame with the new
 * channel's picture says when it was seen, on the clock the tune records keep (timing.selectedWallMs);
 * the time it shows is when the page drew that frame, a frame or two before it reached the screen.
 */
export function setCalibrationClock(on: boolean): void {
  if (!calibEl) calibEl = document.getElementById('calib');
  if (!calibEl || on === calibOn) return;
  calibOn = on;
  calibEl.className = on ? 'on' : '';
  if (!on) return;
  var el = calibEl;
  function frame(): void {
    if (!calibOn) return;
    el.textContent = utcClockText(Date.now()) + (calibMark ? '\n#' + calibMark : '');
    if (window.requestAnimationFrame) window.requestAnimationFrame(frame);
    else setTimeout(frame, 16);
  }
  frame();
}

/** Draws again soon; many changes in a row draw once. */
export function refresh(): void {
  if (pending) return;
  pending = true;
  pendingTimer = setTimeout(draw, 60);
}

// ---- the held-arrow gate ----

var arrowWaiting = false;
var gateOnDraw = false;
var gatePress = 0;
/** Whether this TV has sent a key-up since the app started: then it sends them, for OK too. */
var keyUpSeen = false;

/**
 * Whether the TV has been seen to send key-ups. Until it has, a press with no repeats and no key-up
 * is taken as let go 700 ms on, should it be a TV that sends none; once it has, a press is let go
 * only on its key-up, however long it is held, on remotes whose OK sends no repeats too.
 */
export function keyUpsCome(): boolean {
  return keyUpSeen;
}

function openGateAfterPaint(): void {
  var press = gatePress;
  afterPaint(function () {
    if (press === gatePress) arrowWaiting = false;
  });
}

function isArrow(k: Key): boolean {
  return k === 'up' || k === 'down' || k === 'left' || k === 'right';
}

export function dispatch(k: Key, phase: 'down' | 'up', repeat: boolean, t: number, e: KeyboardEvent): boolean {
  if (phase === 'up') keyUpSeen = true;
  if (!current) return false;
  if (!current.mediaKeys) k = liveKey(k);
  var arrow = phase === 'down' && isArrow(k);
  if (arrow) {
    // Dropped, but taken: nothing else is to act on it either.
    if (repeat && arrowWaiting) return true;
    arrowWaiting = true;
    gatePress++;
  }
  var handled = current.key(k, phase, repeat, t, e);
  if (arrow) {
    // The step is seen once the draw it asked for has been painted; one that drew at once, or asked
    // for nothing, once the page as it is has been.
    if (pending) gateOnDraw = true;
    else openGateAfterPaint();
  }
  return handled;
}

/** Whether a held arrow's next repeat would be dropped now (tests). */
export function arrowGateClosed(): boolean {
  return arrowWaiting;
}

export function editing(): boolean {
  return !!(document.activeElement && document.activeElement.tagName === 'INPUT');
}

export function start(element: HTMLElement, d: Deps, first: Screen): void {
  root = element;
  deps = d;
  arrowWaiting = false;
  gateOnDraw = false;
  keyUpSeen = false;
  show(first);
}

export function currentScreen(): Screen {
  return current;
}

export function getDeps(): Deps {
  return deps;
}

export function rootElement(): HTMLElement {
  return root;
}
