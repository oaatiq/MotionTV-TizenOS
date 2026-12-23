// What the views of Movies and Series share: a page whose parts are put in place one by one, only those
// that changed, so that a moved focus or a loaded page never builds the posters again; the focus as a
// class on the part the remote is on; and where an arrow takes it, from where the parts are on screen
// (core/geoFocus).

import { Key } from '../platform/keys';
import { geoFocus, Arrow, Box } from '../core/geoFocus';
import { esc } from './screen';
import { Load } from './libraryModel';
import { Posters } from './posters';

export interface View {
  /** Its frame, drawn when the view comes on screen; [update] fills it. */
  frame(): string;
  update(): void;
  key(k: Key, phase: 'down' | 'up', repeat: boolean, t: number): boolean;
  /** On screen, the first time or again; and off it, for another view or for good. */
  enter(): void;
  leave(): void;
}

export function isArrow(k: Key): boolean {
  return k === 'up' || k === 'down' || k === 'left' || k === 'right';
}

export function byId(id: string): HTMLElement | null {
  return document.getElementById(id);
}

/** The parts of a view, each an element of its frame, with what it holds now. */
export class Parts {
  private held: { [id: string]: string } = {};

  constructor(private posters: Posters | null) {}

  /** The frame was drawn anew: every part is empty. */
  reset(): void {
    this.held = {};
  }

  /** Puts [html] in the part [id], if it holds something else; true when it did. */
  put(id: string, html: string): boolean {
    if (this.held[id] === html) return false;
    var el = byId(id);
    if (!el) return false;
    if (this.posters) this.posters.drop(el);
    el.innerHTML = html;
    this.held[id] = html;
    if (this.posters) this.posters.take(el);
    return true;
  }
}

/** An attribute that names a part the remote can reach. */
export function spot(id: string): string {
  return ' data-f="' + esc(id) + '"';
}

function spots(): HTMLElement[] {
  var root = byId('root');
  var found = root ? root.querySelectorAll('[data-f]') : [];
  var out: HTMLElement[] = [];
  for (var i = 0; i < found.length; i++) out.push(found[i] as HTMLElement);
  return out;
}

/** Marks the part named [id] as the one in focus, and no other. */
export function showFocus(id: string): HTMLElement | null {
  var all = spots();
  var found: HTMLElement | null = null;
  for (var i = 0; i < all.length; i++) {
    var on = all[i].getAttribute('data-f') === id;
    if (on) found = all[i];
    if (on !== all[i].classList.contains('focus')) {
      if (on) all[i].classList.add('focus');
      else all[i].classList.remove('focus');
    }
  }
  return found;
}

export function hasSpot(id: string): boolean {
  return spots().some(function (s) { return s.getAttribute('data-f') === id; });
}

/** The nearest box a part is cut off by (data-clip), when it is in one. */
function clipOf(el: HTMLElement): Box | null {
  for (var p = el.parentElement; p; p = p.parentElement) if (p.hasAttribute('data-clip')) return p.getBoundingClientRect();
  return null;
}

/** The part [d] goes to from the one named [from], among those in sight that [allowed] lets in; null for none. */
export function moveFrom(from: string, d: Arrow, allowed?: (id: string) => boolean): string | null {
  var all = spots();
  var start: Box | null = null;
  var ids: string[] = [];
  var boxes: Box[] = [];
  for (var i = 0; i < all.length; i++) {
    var id = all[i].getAttribute('data-f') as string;
    var box: Box = all[i].getBoundingClientRect();
    if (id === from) { start = box; continue; }
    if (allowed && !allowed(id)) continue;
    var clip = clipOf(all[i]);
    if (clip && (box.bottom <= clip.top + 1 || box.top >= clip.bottom - 1 || box.right <= clip.left + 1 || box.left >= clip.right - 1)) continue;
    ids.push(id);
    boxes.push(box);
  }
  if (!start) return null;
  var to = geoFocus(start, boxes, d);
  return to < 0 ? null : ids[to];
}

/** The three moving dots, then why the grid or a page is empty (FailedText). */
export function failedText(f: Load<any>): string {
  if (f.s !== 'failed') return '';
  return '<div class="lib-failed">' + (f.healing ? '<span class="dots lib-dots"><i></i><i></i><i></i></span>' : '') + '<span>' + esc(f.message) + '</span></div>';
}

/** A picture to be loaded by [Posters]; nothing for no address. */
export function picture(url: string | null): string {
  return url ? '<img alt="" data-src="' + esc(url) + '">' : '';
}

export function button(id: string, text: string, icon?: string): string {
  return '<span class="mtv-btn"' + spot(id) + '>' + (icon ? '<span class="mtv-btn-icon">' + icon + '</span>' : '') + esc(text) + '</span>';
}

export function progressBar(fraction: number | null): string {
  return fraction === null ? '' : '<div class="lib-bar"><i style="width:' + Math.round(fraction * 1000) / 10 + '%"></i></div>';
}
