// A line of the focused channel row too long for its place slides to show its end, as Android
// MotionTV's (ui/components/Components.kt slidesWhenCut): once the row has been rested on for 1 s, the
// line slides sideways to its end at 40 dp a second and comes round to its beginning again, 48 dp after
// its end, three times with 2 s between, then rests at its beginning; a line that fits does not move.
// It stops by itself: a line that moves for ever beside the picture draws the eye from it (WCAG 2.2.2).
// The next time the row has the focus, it slides again.
//
// Its edges fade rather than cut letters in half (24 dp): the end while there is more to come, the
// beginning while letters go past it. A line written from right to left (its first letter Arabic or
// Hebrew) starts at the right and slides from there.
//
// Nothing changes for a row a held ▼ passes over: until the second has gone, the row is drawn as any
// other, with its "…". One row at a time.
//
// How, on a page drawn again as a whole (screen.ts): the three slides and the pauses between them are
// one CSS animation, carried on from the point it had reached whenever the row is drawn again (a
// negative delay); the fades are painted in the focused row's colour rather than taking letters away,
// which on its plain background looks the same.

import { esc } from './screen';
import { isLetter } from '../core/chars';

/** How long a row is rested on before its text starts to slide. */
export var SLIDE_FIRST_PAUSE_MS = 1000;
/** The pause at the beginning of the text between two slides. */
export var SLIDE_PAUSE_MS = 2000;
/** How many times a line slides before it rests at its beginning, until its row has the focus again. */
export var SLIDE_PASSES = 3;
/** Between the end of the text and its beginning coming round again: 48 dp. */
export var SLIDE_GAP_PX = 96;
/** The fade at each edge of a sliding line: 24 dp. */
export var SLIDE_FADE_PX = 48;
/** How fast it slides: 40 dp a second, slow enough to read from a sofa. */
export var SLIDE_SPEED_PX_S = 80;

interface Line {
  text: string;
  /** Null until measured; then whether it is cut, its whole width and its place's. */
  cut: boolean | null;
  width: number;
  box: number;
  /** When its first slide began (the monotonic clock); -1 until it is drawn sliding. */
  startedAt: number;
}

var focusKey = '';
var since = 0;
var lines: { [line: string]: Line } = {};
var timer: any = null;
var redraw: () => void = function () { /* set by the screen */ };
var styleEl: any = null;
var written: { [name: string]: boolean } = {};
var writtenCount = 0;

/** What draws the page again when a slide changes (live.ts: refresh). */
export function onChange(fn: () => void): void {
  redraw = fn;
}

/**
 * The row with the focus now, by a key that is its own ([key] '' for none), at [t] on the monotonic
 * clock. A new row waits again; the one before stops at once.
 */
export function focusRow(key: string, t: number): void {
  if (key === focusKey) return;
  focusKey = key;
  since = t;
  lines = {};
  if (timer !== null) clearTimeout(timer);
  timer = null;
  // Drawn again once rested on, to be measured; nothing else until then.
  if (key) timer = setTimeout(function () { timer = null; redraw(); }, SLIDE_FIRST_PAUSE_MS);
}

/** Whether [text]'s first letter is one written from right to left (startsRightToLeft): then the whole line is. */
export function startsRightToLeft(text: string): boolean {
  for (var i = 0; i < text.length; i++) {
    var cp = text.charCodeAt(i);
    if (cp >= 0xd800 && cp <= 0xdbff && i + 1 < text.length) {
      cp = ((cp - 0xd800) << 10) + (text.charCodeAt(i + 1) - 0xdc00) + 0x10000;
      i++;
    }
    if ((cp >= 0x0590 && cp <= 0x08ff) || (cp >= 0xfb1d && cp <= 0xfdff) || (cp >= 0xfe70 && cp <= 0xfeff) ||
      (cp >= 0x10800 && cp <= 0x10fff) || (cp >= 0x1e800 && cp <= 0x1efff)) return true;
    if (isLetter(cp)) return false;
  }
  return false;
}

/** How long one slide takes, for a line [width] px wide: its width and the gap, at the speed. */
export function slideMs(width: number): number {
  return Math.max(1, Math.round((width + SLIDE_GAP_PX) / SLIDE_SPEED_PX_S * 1000));
}

/**
 * A line of the focused row ([line]: 'name' or 'programme'), at [t]: as any row's until the row has
 * been rested on, then measured once, then still or sliding.
 */
export function lineHtml(line: string, text: string, cls: string, t: number): string {
  var plain = '<span class="' + cls + '" dir="auto">' + esc(text) + '</span>';
  if (!focusKey || t - since < SLIDE_FIRST_PAUSE_MS) return plain;
  var l = lines[line];
  if (!l || l.text !== text) {
    // A new line, or its text changed (the next programme): measured after this drawing.
    l = { text: text, cut: null, width: 0, box: 0, startedAt: -1 };
    lines[line] = l;
  }
  if (l.cut === null) return '<span class="' + cls + '" dir="auto" data-slide="' + esc(line) + '">' + esc(text) + '</span>';
  // Measured: its place is watched, as Android's is (measure).
  var placed = ' data-slide-at="' + esc(line) + '"';
  if (!l.cut) return '<span class="' + cls + '" dir="auto"' + placed + '>' + esc(text) + '</span>';
  // It slides from the first drawing that can show it.
  if (l.startedAt < 0) l.startedAt = t;
  var rtl = startsRightToLeft(text);
  var distance = Math.round(l.width + SLIDE_GAP_PX);
  var whole = slidesMs(l.width);
  var e = t - l.startedAt;
  var moving = e < whole;
  var edge = Math.min(SLIDE_FADE_PX, Math.floor(l.box / 3));
  var copy = '<span class="mtv-slide-text">' + esc(text) + '</span>';
  // The three slides and the pauses between them are one animation, carried on from where they had
  // got to whenever the page is drawn again.
  var run = '<span class="mtv-slide-run"' + (moving ? ' style="' + animation(slideName(distance, rtl), whole, e) + '"' : '') + '>' +
    copy + '<span class="mtv-slide-gap"></span>' + copy + '</span>';
  var startFade = moving ? '<span class="mtv-slide-fade start" style="width:' + edge + 'px;' + animation(fadeName(distance, edge), whole, e) + '"></span>' : '';
  return '<span class="' + cls + ' mtv-slide' + (rtl ? ' rtl' : '') + '" dir="' + (rtl ? 'rtl' : 'ltr') + '"' + placed + '>' + run +
    startFade + '<span class="mtv-slide-fade end" style="width:' + edge + 'px"></span></span>';
}

/** All the slides of a line [width] px wide and the pauses between them. */
export function slidesMs(width: number): number {
  return SLIDE_PASSES * slideMs(width) + (SLIDE_PASSES - 1) * SLIDE_PAUSE_MS;
}

function animation(name: string, duration: number, at: number): string {
  // -webkit- as well: Chromium 47 takes both.
  var value = name + ' ' + duration + 'ms linear -' + Math.round(at) + 'ms 1 both';
  return '-webkit-animation:' + value + ';animation:' + value;
}

/** Where pass [p] of a line [distance] px round starts and ends, in per cent of all of them. */
function passAt(distance: number, p: number): number[] {
  var one = Math.max(1, Math.round(distance / SLIDE_SPEED_PX_S * 1000));
  var all = SLIDE_PASSES * one + (SLIDE_PASSES - 1) * SLIDE_PAUSE_MS;
  var s = p * (one + SLIDE_PAUSE_MS);
  return [s / all * 100, (s + one) / all * 100, one];
}

function pc(n: number): string {
  return Math.round(n * 10000) / 10000 + '%';
}

function shift(x: number): string {
  var v = 'translateX(' + x + 'px)';
  return '{-webkit-transform:' + v + ';transform:' + v + '}';
}

/**
 * The slides round [distance] px, leftwards (or rightwards from the right), each back to the beginning
 * at once, which looks the same: what has come round is where the beginning was. Written once for each.
 */
function slideName(distance: number, rtl: boolean): string {
  var name = 'mtv-slide-' + (rtl ? 'r' : '') + distance;
  var to = rtl ? distance : -distance;
  var body = '';
  for (var p = 0; p < SLIDE_PASSES; p++) {
    var at = passAt(distance, p);
    body += pc(at[0]) + shift(0) + pc(at[1]) + shift(to);
    if (p < SLIDE_PASSES - 1) body += pc(at[1] + 0.0001) + shift(0);
  }
  keyframes(name, body);
  return name;
}

/**
 * The beginning's fade, in each slide: in while the first [edge] px go past it, out over the last
 * (slidesWhenCut's "gone": min(moved, distance - moved) / edge); none at rest.
 */
function fadeName(distance: number, edge: number): string {
  var name = 'mtv-slide-fade-' + distance + '-' + edge;
  var body = '0%{opacity:0}';
  for (var p = 0; p < SLIDE_PASSES; p++) {
    var at = passAt(distance, p);
    var ramp = Math.min(0.5, edge / distance) * (at[1] - at[0]);
    body += pc(at[0]) + '{opacity:0}' + pc(at[0] + ramp) + '{opacity:1}' + pc(at[1] - ramp) + '{opacity:1}' + pc(at[1]) + '{opacity:0}';
  }
  keyframes(name, body + '100%{opacity:0}');
  return name;
}

function keyframes(name: string, body: string): void {
  if (written[name] || typeof document === 'undefined' || !document.head || !document.createElement) return;
  if (!styleEl || writtenCount > 200) {
    // A long evening of focused rows: the old ones go, the one in use is written again below.
    if (styleEl && styleEl.parentNode) styleEl.parentNode.removeChild(styleEl);
    styleEl = document.createElement('style');
    styleEl.id = 'mtv-slide-keyframes';
    document.head.appendChild(styleEl);
    written = {};
    writtenCount = 0;
  }
  styleEl.appendChild(document.createTextNode('@-webkit-keyframes ' + name + '{' + body + '}@keyframes ' + name + '{' + body + '}'));
  written[name] = true;
  writtenCount++;
}

/**
 * After a drawing: the lines waiting to be measured are, in [root]: whole width against their place's.
 * One that is cut slides from now on, so the page is drawn again. A line measured before whose place
 * is now wider or narrower (More opened or closed beside the list) is measured again and starts from
 * its beginning: still if it fits now, sliding afresh if it is still cut, as Android's slide starts
 * again whenever its text's or its place's width changes (slidesWhenCut's LaunchedEffect).
 */
export function measure(root: any): void {
  if (!focusKey || !root || typeof root.querySelectorAll !== 'function') return;
  var els = root.querySelectorAll('[data-slide]');
  var again = false;
  for (var i = 0; i < els.length; i++) {
    var el = els[i];
    var l = lines[el.getAttribute('data-slide')];
    if (!l || l.cut !== null) continue;
    l.width = el.scrollWidth;
    l.box = el.clientWidth;
    l.cut = l.box > 0 && l.width > l.box + 1;
    if (l.cut) again = true;
  }
  // Both ways of drawing a measured line take its place's width, so a change is the place's own.
  var placed = root.querySelectorAll('[data-slide-at]');
  for (var j = 0; j < placed.length; j++) {
    var m = lines[placed[j].getAttribute('data-slide-at')];
    var box = placed[j].clientWidth;
    if (!m || m.cut === null || !(box > 0) || Math.abs(box - m.box) <= 1) continue;
    m.cut = null;
    m.startedAt = -1;
    again = true;
  }
  if (again) redraw();
}

/** For the tests: the lines as measured, by a stand-in for the page. */
export function setMeasuredForTests(line: string, width: number, box: number): void {
  var l = lines[line];
  if (!l) return;
  l.width = width;
  l.box = box;
  l.cut = box > 0 && width > box + 1;
}

export function resetForTests(): void {
  focusRow('', 0);
  redraw = function () { /* set by the screen */ };
}
