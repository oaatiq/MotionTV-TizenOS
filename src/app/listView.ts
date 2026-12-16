// The TV channel list's parts, the channel banner and the clock card, drawn as Android MotionTV draws
// them (ui/components/Components.kt ChannelRow, CategoryRow, TagBadge; ui/easymode/ChannelListOverlay.kt,
// ChannelMore.kt, Overlays.kt), at 2 px per dp and per sp: a 1920 × 1080 TV at density 320, text size
// Normal. Only HTML is made here; live.ts decides what is shown, and app.css has the sizes.

import { esc } from './screen';
import { ShownName } from '../core/names';
import { Programme } from '../core/xmltv';
import { MoreGuide, GuideGap, gapMessage, timeLeftText, programmeProgress } from '../core/moreGuide';
import { timeText, dayAndDateText } from '../platform/timeFormat';
import { problemIcon } from './icons';

// The rows' heights, for the lists' scrolling, follow the text size: textScale.ts listLayout.

/** U+FE0E: the plain sign, never an emoji. */
var PLAY = '▶︎';

// Material Design icons (Apache 2.0), as Android MotionTV draws them.
var INFO_ICON = '<svg viewBox="0 0 24 24"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-6h2v6zm0-8h-2V7h2v2z"/></svg>';
/** Material's check (Icons.Filled.Check). */
export var CHECK_ICON = '<svg viewBox="0 0 24 24"><path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z"/></svg>';
export var SEARCH_ICON = '<svg viewBox="0 0 24 24"><path d="M15.5 14h-.79l-.28-.27C15.41 12.59 16 11.11 16 9.5 16 5.91 13.09 3 9.5 3S3 5.91 3 9.5 5.91 16 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z"/></svg>';
var REFRESH_ICON = '<svg viewBox="0 0 24 24"><path fill="#ffc53d" d="M17.65 6.35C16.2 4.9 14.21 4 12 4c-4.42 0-7.99 3.58-7.99 8s3.57 8 7.99 8c3.73 0 6.84-2.55 7.73-6h-2.08c-.82 2.33-3.04 4-5.65 4-3.31 0-6-2.69-6-6s2.69-6 6-6c1.66 0 3.14.69 4.22 1.78L13 11h7V4l-2.35 2.35z"/></svg>';

/** The gap's sign (ChannelMore.GapSign), drawn on the same 24-unit grid. */
function gapSign(gap: GuideGap): string {
  var line = 'fill="none" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"';
  if (gap === 'COULD_NOT_LOAD') return REFRESH_ICON;
  if (gap === 'LOADING') {
    return '<svg viewBox="0 0 24 24"><path ' + line + ' stroke="#2ec4f3" d="M6 3H18M6 21H18M7 3C7 8 12 9.5 12 12C12 14.5 7 16 7 21M17 3C17 8 12 9.5 12 12C12 14.5 17 16 17 21"/>' +
      '<path fill="#2ec4f3" d="M9 7H15L12 10.5ZM12 16L15.5 19.5H8.5Z"/></svg>';
  }
  if (gap === 'NOTHING_NOW') {
    return '<svg viewBox="0 0 24 24"><circle ' + line + ' stroke="#b7c2d0" cx="12" cy="12" r="9"/><path ' + line + ' stroke="#b7c2d0" d="M12 7V12L15 14"/></svg>';
  }
  return '<svg viewBox="0 0 24 24"><rect ' + line + ' stroke="#b7c2d0" x="3" y="4" width="18" height="16" rx="2"/>' +
    '<path ' + line + ' stroke="#b7c2d0" d="M7 8.5H17M7 12H17M7 15.5H13"/><path fill="none" stroke="#ff8a8e" stroke-width="2.2" stroke-linecap="round" d="M3 3L21 21"/></svg>';
}

/** A provider's label ("FR", "AR 4K") on a small badge (TagBadge); [size] the class for its text size. */
export function tagBadge(text: string, size: string): string {
  return '<span class="mtv-badge ' + size + '">' + esc(text) + '</span>';
}

/** Logos that would not load, whose place is kept empty (NetworkImage keeps its size), until the network is back. */
var failedLogos: string[] = [];

export function logoFailed(src: string): void {
  if (failedLogos.indexOf(src) < 0) failedLogos.push(src);
}

/** The network is back: logos that failed are tried again (NetworkImage, after the network returns). */
export function retryLogos(): void {
  failedLogos = [];
}

/** A logo of [cls]'s size, its place kept when it does not load. */
function logo(src: string, cls: string): string {
  var img = failedLogos.indexOf(src) < 0 ? '<img class="mtv-logo-img" src="' + esc(src) + '">' : '';
  return '<span class="mtv-logo ' + cls + '">' + img + '</span>';
}

/** Text in its own direction (InTextDirection, isolatedText): an Arabic name at the right of its line. */
function own(text: string, cls: string): string {
  return '<span class="' + cls + '" dir="auto">' + esc(text) + '</span>';
}

// ---- rows ----

export interface ChannelRowModel {
  number: number;
  name: ShownName;
  logo: string | null;
  current: boolean;
  favorite: boolean;
  focused: boolean;
  twoLines: boolean;
  /** On two lines in a list where no row has a programme (no guide read): as tall as Android's then. */
  bare?: boolean;
  programme: Programme | null;
  nowMs: number;
  /** The focused row says that ▶ shows more about the channel. */
  moreHint: boolean;
  /** The one chosen, in a list to choose from (✓): Preferences › When MotionTV opens. */
  checked?: boolean;
  /** For the focused row of the channel list: draws its lines, which slide when cut (slide.ts). */
  line?: (line: string, text: string, cls: string) => string;
}

/** One channel of the list (ChannelRow): ▶ for the one on, number, logo and bar, badge, name, programme, ★. */
export function channelRow(r: ChannelRowModel): string {
  var hasLogo = !!r.logo && !/^\s*$/.test(r.logo);
  var cls = 'mtv-crow' + (r.twoLines ? ' two' + (r.bare ? ' bare' : '') : hasLogo ? ' logo' : '') + (r.focused ? ' focus' : r.current ? ' current' : '');
  var html = '<div class="' + cls + '"><span class="mtv-mark">' + (r.current ? PLAY : '') + '</span><span class="mtv-num">' + r.number + '</span>';
  if (hasLogo) {
    if (r.twoLines) {
      // The bar's place is kept when there is no programme, so every logo sits at one height.
      var bar = r.programme ? '<span class="mtv-pbar"><i style="width:' + Math.round(programmeProgress(r.programme, r.nowMs) * 1000) / 10 + '%"></i></span>' : '';
      html += '<span class="mtv-logo-col">' + logo(r.logo as string, 'row') + bar + '</span>';
    } else {
      html += logo(r.logo as string, 'row') ;
    }
  }
  if (r.name.badge !== null) html += tagBadge(r.name.badge, 'b32');
  var line = r.focused && r.line ? r.line : function (_l: string, text: string, c: string): string { return own(text, c); };
  if (r.twoLines) {
    html += '<span class="mtv-lines">' + line('name', r.name.text, 'mtv-cname');
    if (r.programme) {
      var left = timeLeftText(r.programme.e, r.nowMs);
      html += '<span class="mtv-prog">' + line('programme', r.programme.t, 'mtv-prog-title') + (left ? '<span class="mtv-prog-left">' + esc(left) + '</span>' : '') + '</span>';
    }
    html += '</span>';
  } else {
    html += line('name', r.name.text, 'mtv-cname one');
  }
  if (r.moreHint && r.focused) html += '<span class="mtv-more-chip"><span class="mtv-more-arrow">' + PLAY + '</span>' + INFO_ICON + '</span>';
  if (r.favorite) html += '<span class="mtv-star">★</span>';
  if (r.checked) html += '<span class="mtv-check">' + CHECK_ICON + '</span>';
  return html + '</div>';
}

/** One category (CategoryRow): its badge, name and channel count; [selected] the one shown. */
export function categoryRow(name: ShownName, count: number, selected: boolean, focused: boolean): string {
  var cls = 'mtv-krow' + (focused ? ' focus' : selected ? ' shown' : '');
  return '<div class="' + cls + '">' + (name.badge !== null ? tagBadge(name.badge, 'b26') : '') +
    own(name.text, 'mtv-kname') + '<span class="mtv-kcount">' + count + '</span></div>';
}

/** The search field above the categories (ChannelSearchField): the typed words, or "Find a channel". */
export function searchField(query: string, focused: boolean, typing: boolean): string {
  var inner = typing
    ? '<input id="mtv-search-input" type="text" value="' + esc(query) + '" maxlength="40" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false">'
    : query ? '<span class="mtv-search-text" dir="auto">' + esc(query) + '</span>' : '<span class="mtv-search-hint">Find a channel</span>';
  return '<div class="mtv-search' + (focused || typing ? ' focus' : '') + '"><span class="mtv-search-icon">' + SEARCH_ICON + '</span>' + inner + '</div>';
}

// ---- More (ChannelMorePanel) ----

export interface MoreModel {
  number: number;
  name: ShownName;
  logo: string | null;
  more: MoreGuide;
  nowMs: number;
}

/** "Next  10:30 PM  Late news", on up to two lines; its place kept empty when nothing comes after. */
function nextLine(next: Programme | null): string {
  if (!next) return '<div class="mtv-next"></div>';
  return '<div class="mtv-next"><span class="mtv-next-label">Next</span><span class="mtv-next-time">' + esc(timeText(next.s)) + '</span>' +
    own(next.t, 'mtv-next-title') + '</div>';
}

/** More about the channel in focus: number, logo and name; Now and Next or why there is none; OK ▶ Watch. */
export function morePanel(m: MoreModel): string {
  var html = '<div class="mtv-more"><div class="mtv-more-head"><span class="mtv-more-num">' + m.number + '</span>';
  if (m.logo && !/^\s*$/.test(m.logo)) html += logo(m.logo, 'more');
  html += '<span class="mtv-more-name-row">' + (m.name.badge !== null ? tagBadge(m.name.badge, 'b32') : '') +
    '<span class="mtv-more-name-box">' + own(m.name.text, 'mtv-more-name') + '</span></span></div>';
  html += '<div class="mtv-more-mid">';
  var more = m.more;
  if (more.showing) {
    var p = more.now;
    html += '<div class="mtv-now"><div class="mtv-now-label"><i></i>Now</div>' + own(p.t, 'mtv-now-title') +
      '<div class="mtv-now-bar"><i style="width:' + Math.round(programmeProgress(p, m.nowMs) * 1000) / 10 + '%"></i></div>' +
      '<div class="mtv-now-times"><span>' + esc(timeText(p.s)) + '</span><b>' + esc(timeLeftText(p.e, m.nowMs) || '') + '</b><span>' + esc(timeText(p.e)) + '</span></div>' +
      '<div class="mtv-now-line"></div>' + nextLine(more.next) + '</div>';
  } else {
    var words = gapMessage(more.gap);
    html += '<div class="mtv-gap-wrap"><div class="mtv-gap"><span class="mtv-gap-sign">' + gapSign(more.gap) + '</span><div class="mtv-gap-text">' +
      '<div class="mtv-gap-heading">' + esc(words.heading) + '</div><div class="mtv-gap-line">' + esc(words.line) + '</div>' + nextLine(more.next) + '</div></div></div>';
  }
  html += '</div><div class="mtv-watch-key"><span class="mtv-ok-circle">OK</span><span class="mtv-watch-arrow">' + PLAY + '</span><span class="mtv-watch-word">Watch</span></div></div>';
  return html;
}

// ---- the channel banner and the clock (Overlays.kt) ----

export interface BannerModel {
  number: number;
  name: ShownName;
  category: ShownName | null;
  logo: string | null;
  now: Programme | null;
  next: Programme | null;
  nowMs: number;
  /** The probe's measurements, in the developer build only. */
  status: string;
}

/** "Now  News at Eight  7:00 PM – 7:30 PM": the titles line up under each other, the times follow. */
function programmeLine(label: string, title: string, time: string, current: boolean): string {
  return '<div class="mtv-bline' + (current ? ' now' : '') + '"><span class="mtv-blabel">' + label + '</span>' + own(title, 'mtv-btitle') +
    '<span class="mtv-btime">' + esc(time) + '</span></div>';
}

/** The channel banner (ChannelInfoBanner): bottom left, as wide as what it says. */
export function banner(b: BannerModel): string {
  var html = '<div class="mtv-banner"><span class="mtv-bnum">' + b.number + '</span>';
  if (b.logo && !/^\s*$/.test(b.logo)) html += logo(b.logo, 'banner');
  html += '<div class="mtv-bwhat"><div class="mtv-bname-row">' + (b.name.badge !== null ? tagBadge(b.name.badge, 'b40') : '') + own(b.name.text, 'mtv-bname') + '</div>';
  if (b.category) html += '<div class="mtv-bcat-row">' + (b.category.badge !== null ? tagBadge(b.category.badge, 'b32') : '') + own(b.category.text, 'mtv-bcat') + '</div>';
  if (b.now || b.next) {
    html += '<div class="mtv-bguide">';
    if (b.now) {
      html += programmeLine('Now', b.now.t, timeText(b.now.s) + ' – ' + timeText(b.now.e), true) +
        '<div class="mtv-bbar"><i style="width:' + Math.round(programmeProgress(b.now, b.nowMs) * 1000) / 10 + '%"></i></div>';
    }
    if (b.next) html += programmeLine('Next', b.next.t, 'at ' + timeText(b.next.s), false);
    html += '</div>';
  }
  if (b.status) html += '<div class="mtv-bstatus">' + esc(b.status) + '</div>';
  return html + '</div></div>';
}

/**
 * A lost or slow connection under the list's title (ConnectionBadge on FluxSurfaceVariant): Wi-Fi
 * struck out for "No network connection", faint for "Slow connection", then the words. [top] in px.
 */
export function connectionBadge(text: string, top: number): string {
  var icon = problemIcon(text === 'No network connection' ? 'no-network' : 'connection');
  return '<div class="mtv-conn" style="top:' + top + 'px"><span class="mtv-conn-icon">' + icon + '</span>' +
    '<span class="mtv-conn-text">' + esc(text) + '</span></div>';
}

/** The large clock shown with the banner (ClockCard): the time, and the day and date under it. */
export function clockCard(nowMs: number): string {
  return '<div class="mtv-clock-card"><div class="mtv-clock-time">' + esc(timeText(nowMs)) + '</div><div class="mtv-clock-date">' + esc(dayAndDateText(nowMs)) + '</div></div>';
}
