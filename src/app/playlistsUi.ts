// Settings › Playlists on a TV, as Android MotionTV's (ui/admin/PlaylistsUi.kt PlaylistsSection;
// AdminScreen.kt AddByTypingSection, SignInSection, PlaylistSection): what the provider gave (a link
// or a login), the saved playlists with the one in use, and how adding, switching and refreshing went.
//
// The focus moves as Compose moves it on a TV: ▲ ▼ from one line of the screen to the next, ◀ ▶ along
// a line of tiles or buttons; the screen scrolls to keep the focus in sight. A text field takes OK to
// type in it with the TV's keyboard; Done or OK keeps what was typed, Cancel or Back puts it back, and
// ▲ ▼ leave the field with what was typed, as Android's FluxTextField does.
//
// Not here yet, in docs/parity: "Use your phone" (LIM-01, D-01), "Source is a local file" (LIM-10),
// and "Let viewers switch playlists" (phase D, with the list's Playlists).

import { Key } from '../platform/keys';
import { loginFromLink, serverLabel } from '../core/xtream';
import { safeTarget } from '../core/redact';
import { esc, refresh } from './screen';
import { SavedPlaylist, playlists, activePlaylist, playlistById, isAccountLink, viewerSwitching, setViewerSwitching } from './playlists';
import { updatedAt, guideUrlsOf } from './sources';
import { currentGuide, isLoading as isGuideLoading, guideProblem, onGuideChange } from './guide';
import * as flows from './playlistFlows';
import { LibraryKind } from '../core/library';
import { MOVIES_ICON, SERIES_ICON } from './icons';
import { channelsText, kindText, accountLine, updatedText, whenText } from './words';
import { exactNow } from './netTime';

function svg(path: string): string {
  return '<svg viewBox="0 0 24 24"><path d="' + path + '"/></svg>';
}
// Material Design icons (Apache 2.0) and Android MotionTV's own drawables (res/drawable).
export var ICON_LINK = svg('M3.9 12c0-1.71 1.39-3.1 3.1-3.1h4V7H7c-2.76 0-5 2.24-5 5s2.24 5 5 5h4v-1.9H7c-1.71 0-3.1-1.39-3.1-3.1zM8 13h8v-2H8v2zm9-6h-4v1.9h4c1.71 0 3.1 1.39 3.1 3.1s-1.39 3.1-3.1 3.1h-4V17h4c2.76 0 5-2.24 5-5s-2.24-5-5-5z');
export var ICON_KEY = svg('M12.65 10C11.83 7.67 9.61 6 7 6c-3.31 0-6 2.69-6 6s2.69 6 6 6c2.61 0 4.83-1.67 5.65-4H17v4h4v-4h2v-4H12.65zM7 14c-1.1 0-2-.9-2-2s.9-2 2-2 2 .9 2 2-.9 2-2 2z');
export var ICON_LIVE_TV = svg('M21 6h-7.59l3.29-3.29L16 2l-4 4-4-4-.71.71L10.59 6H3c-1.1 0-2 .89-2 2v12c0 1.1.9 2 2 2h18c1.1 0 2-.9 2-2V8c0-1.11-.9-2-2-2zm0 14H3V8h18v12zM9 10v8l7-4z');
export var ICON_LOGIN = svg('M11 7L9.6 8.4l2.6 2.6H2v2h10.2l-2.6 2.6L11 17l5-5-5-5zm9 12h-8v2h8c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2h-8v2h8v14z');
export var ICON_DNS = svg('M20 13H4c-.55 0-1 .45-1 1v6c0 .55.45 1 1 1h16c.55 0 1-.45 1-1v-6c0-.55-.45-1-1-1zM7 19c-1.1 0-2-.9-2-2s.9-2 2-2 2 .9 2 2-.9 2-2 2zM20 3H4c-.55 0-1 .45-1 1v6c0 .55.45 1 1 1h16c.55 0 1-.45 1-1V4c0-.55-.45-1-1-1zM7 9c-1.1 0-2-.9-2-2s.9-2 2-2 2 .9 2 2-.9 2-2 2z');
export var ICON_PLAY = svg('M8 5v14l11-7z');
var ICON_REFRESH = svg('M17.65 6.35C16.2 4.9 14.21 4 12 4c-4.42 0-7.99 3.58-7.99 8s3.57 8 7.99 8c3.73 0 6.84-2.55 7.73-6h-2.08c-.82 2.33-3.04 4-5.65 4-3.31 0-6-2.69-6-6s2.69-6 6-6c1.66 0 3.14.69 4.22 1.78L13 11h7V4l-2.35 2.35z');
export var ICON_CHECK = svg('M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z');
var ICON_CHECK_CIRCLE = svg('M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-2 15l-5-5 1.41-1.41L10 14.17l7.59-7.59L19 8l-9 9z');
var ICON_INFO = svg('M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-6h2v6zm0-8h-2V7h2v2z');
export var ICON_WARNING = svg('M1 21h22L12 2 1 21zm12-3h-2v-2h2v2zm0-4h-2v-4h2v4z');
var ICON_EDIT = svg('M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04c.39-.39.39-1.02 0-1.41l-2.34-2.34c-.39-.39-1.02-.39-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z');
export var ICON_PERSON = svg('M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z');
export var ICON_LOCK = svg('M18 8h-1V6c0-2.76-2.24-5-5-5S7 3.24 7 6v2H6c-1.1 0-2 .9-2 2v10c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V10c0-1.1-.9-2-2-2zm-6 9c-1.1 0-2-.9-2-2s.9-2 2-2 2 .9 2 2-.9 2-2 2zm3.1-9H8.9V6c0-1.71 1.39-3.1 3.1-3.1 1.71 0 3.1 1.39 3.1 3.1v2z');
var ICON_CHEVRON = svg('M8.59 16.59L13.17 12 8.59 7.41 10 6l6 6-6 6-1.41-1.41z');

/** The width Settings' screens have (1920 less the title-safe margin), which formWidth takes parts of. */
var WIDTH = 1728;

/** How long a card waits before TV starts by itself, and how often it counts (AUTO_START_MS / TICK). */
export var AUTO_START_MS = 5000;
var AUTO_START_TICK_MS = 100;

export type PlaylistPage = 'list' | 'link' | 'login' | 'playlist';

export interface PlaylistPagesHooks {
  /** The channels on TV, for the flows. */
  flow: flows.FlowHooks;
  /** Leaves Settings for TV (AppViewModel.exitAdmin). */
  exitToTv: () => void;
  /** Movies or Series of the account in use (AppViewModel.openLibrary). */
  openLibrary?: (kind: LibraryKind) => void;
  /** Why TV could not load its channels, while it tries again; or empty. */
  loadNote: () => string;
  /** How many channels TV has. */
  channelCount: () => number;
}

interface Spot {
  id: string;
  line: number;
  ok: () => void;
}

/** The focusable parts of a screen, in lines, as one draw found them. */
class Layout {
  spots: Spot[] = [];
  private line = -1;

  constructor(public focus: string) {}

  /** A focusable part; [beside]: on the line of the one before (a tile or a button in a row). */
  at(id: string, ok: () => void, beside?: boolean): boolean {
    if (!beside || this.line < 0) this.line++;
    this.spots.push({ id: id, line: this.line, ok: ok });
    return id === this.focus;
  }

  has(id: string | null): boolean {
    if (id === null) return false;
    for (var i = 0; i < this.spots.length; i++) if (this.spots[i].id === id) return true;
    return false;
  }
}

interface Field {
  id: string;
  label: string;
  value: string;
  placeholder?: string;
  icon?: string;
  /** Of the screen's width (formWidth). */
  width: number;
  password?: boolean;
  max?: number;
  set: (value: string) => void;
}

/** What a saved playlist's screen has open under its buttons (PlaylistEdit). */
type Edit = 'name' | 'link' | 'signin' | 'guide' | null;

function focusClass(on: boolean): string {
  return on ? ' focus" id="mtv-focus' : '';
}

function width(fraction: number): string {
  return ' style="width:' + Math.round(WIDTH * fraction) + 'px"';
}

function isLogin(p: SavedPlaylist): boolean {
  return isAccountLink(p.url, p.type);
}

export class PlaylistPages {
  page: PlaylistPage = 'list';
  private playlistId: string | null = null;
  private focus = '';
  private focusIndex = 0;
  private wantFocus: string | null = null;
  private scrollTop = 0;
  private spots: Spot[] = [];

  // The text field being typed in, and what it held before.
  private typing: Field | null = null;

  // The forms' drafts.
  private url = '';
  private name = '';
  private server = '';
  private user = '';
  private pass = '';
  private showPassword = false;
  private edit: Edit = null;
  private lastEdit: Edit = null;
  private confirmDelete = false;
  /** The playlist whose Use this playlist was pressed in the list, which says it is loading. */
  private switchingId: string | null = null;

  // What the flows said last, to give the focus to a card that has just appeared.
  private seenStatus: flows.AddStatus | null = null;
  private seenSwitched: any = null;

  // TV in a moment (rememberAutoStart).
  private autoKey: string | null = null;
  private autoWaited = 0;
  private autoStayed = false;
  private autoWanted = false;
  private autoActiveWatch: string | null = null;
  private autoTimer: any = null;

  constructor(private hooks: PlaylistPagesHooks) {
    var self = this;
    flows.onFlowChange(function () { self.flowChanged(); });
    // The playlist page says how loading the guide goes, as it goes.
    onGuideChange(function () { if (self.page === 'playlist') refresh(); });
  }

  // ---- where the screens go ----

  /** Settings opens on Playlists, or Playlists is chosen in its menu. */
  open(): void {
    this.go('list');
  }

  private go(page: PlaylistPage, playlistId?: string): void {
    this.page = page;
    this.playlistId = playlistId || null;
    this.focus = '';
    this.focusIndex = 0;
    this.wantFocus = null;
    this.scrollTop = 0;
    this.typing = null;
    this.edit = null;
    this.lastEdit = null;
    this.confirmDelete = false;
    this.switchingId = null;
    this.stopAuto();
    if (page === 'link') {
      this.url = '';
      this.name = '';
    } else if (page === 'login') {
      this.server = '';
      this.user = '';
      this.pass = '';
      this.name = '';
      this.showPassword = false;
    }
    // What was said on the screen before goes (clearPlaylistMessages, as each screen opens).
    flows.clearPlaylistMessages();
    var f = flows.flowState();
    this.seenStatus = f.addStatus;
    this.seenSwitched = f.switched;
    refresh();
  }

  /** Back: from a way of adding or a playlist to Playlists (true); from Playlists, false. */
  back(): boolean {
    if (this.page === 'list') {
      this.stopAuto();
      return false;
    }
    this.go('list');
    return true;
  }

  /** Settings is left. */
  leave(): void {
    this.stopAuto();
    this.typing = null;
  }

  /** Whether a text field is being typed in (the TV's keyboard is up). */
  isTyping(): boolean {
    return this.typing !== null;
  }

  private flowChanged(): void {
    var f = flows.flowState();
    if (f.addStatus !== this.seenStatus) {
      this.seenStatus = f.addStatus;
      if (f.addStatus && f.addStatus.kind === 'added') this.wantFocus = 'added-watch';
    }
    if (f.switched !== this.seenSwitched) {
      this.seenSwitched = f.switched;
      if (f.switched) this.wantFocus = this.addedCardFor(f.switched.playlistId) ? 'added-watch' : 'switched-watch';
    }
    refresh();
  }

  private addedCardFor(id: string): boolean {
    var status = flows.flowState().addStatus;
    return !!status && status.kind === 'added' && status.playlistId === id;
  }

  // ---- drawing ----

  render(): string {
    var html = this.draw(this.focus);
    // The focus goes where it was asked to (a card that has just appeared, a field just opened), else
    // stays; when its part has gone, to the part now in its place.
    var want = this.wantFocus;
    this.wantFocus = null;
    var next = this.focus;
    if (want !== null && this.layoutHas(want)) next = want;
    else if (!this.layoutHas(this.focus)) next = this.spots.length ? this.spots[Math.min(this.focusIndex, this.spots.length - 1)].id : '';
    if (next !== this.focus) {
      this.moveTo(next);
      html = this.draw(this.focus);
    }
    for (var i = 0; i < this.spots.length; i++) if (this.spots[i].id === this.focus) this.focusIndex = i;
    this.syncAuto();
    return html;
  }

  private layoutHas(id: string): boolean {
    for (var i = 0; i < this.spots.length; i++) if (this.spots[i].id === id) return true;
    return false;
  }

  private draw(focus: string): string {
    var L = new Layout(focus);
    this.autoWanted = false;
    this.autoActiveWatch = null;
    var body = this.page === 'link' ? this.linkPage(L)
      : this.page === 'login' ? this.loginPage(L)
      : this.page === 'playlist' ? this.playlistPage(L)
      : this.listPage(L);
    this.spots = L.spots;
    var crumb = this.page === 'list' ? 'Settings&nbsp;&nbsp;›' : 'Settings&nbsp;&nbsp;›&nbsp;&nbsp;Playlists&nbsp;&nbsp;›';
    return '<div class="mtv-crumb">' + crumb + '</div><div class="mtv-pl-scroll" id="mtv-pl-scroll"><div class="mtv-pl">' + body + '</div></div>' +
      '<div class="mtv-admin-hint">' + (this.page === 'list' ? 'Back: Settings' : 'Back: Playlists') + '</div>';
  }

  /** Keeps the focus in sight, and the keyboard on the field being typed in. */
  after(): void {
    var box = document.getElementById('mtv-pl-scroll') as HTMLElement | null;
    var focused = document.getElementById('mtv-focus') as HTMLElement | null;
    if (box && focused) {
      box.scrollTop = this.scrollTop;
      var top = 0;
      var node: HTMLElement | null = focused;
      while (node && node !== box) {
        top += node.offsetTop;
        node = node.offsetParent as HTMLElement | null;
      }
      var margin = 40;
      if (top - margin < box.scrollTop) box.scrollTop = Math.max(0, top - margin);
      else if (top + focused.offsetHeight + margin > box.scrollTop + box.clientHeight) box.scrollTop = top + focused.offsetHeight + margin - box.clientHeight;
      this.scrollTop = box.scrollTop;
    }
    if (this.typing) {
      var input = document.getElementById('edit') as HTMLInputElement | null;
      if (input && document.activeElement !== input) {
        input.focus();
        try { input.setSelectionRange(input.value.length, input.value.length); } catch (e) { /* not a text input */ }
      }
    }
  }

  // ---- the remote ----

  key(k: Key, phase: 'down' | 'up', repeat: boolean): boolean {
    if (this.typing) {
      if (phase !== 'down' || repeat) return k === 'ok' || k === 'done';
      if (k === 'ok' || k === 'done') { this.stopTyping(true); return true; }
      if (k === 'cancel' || k === 'back') { this.stopTyping(false); return true; }
      if (k === 'up' || k === 'down') {
        // A one-line field has no use for ▲ ▼: they leave it, keeping what was typed.
        this.stopTyping(true);
        this.step(k);
        return true;
      }
      return false; // the input takes it
    }
    if (phase !== 'down') return true;
    if (k === 'up' || k === 'down' || k === 'left' || k === 'right') {
      this.step(k);
      return true;
    }
    if (k === 'ok' && !repeat) {
      for (var i = 0; i < this.spots.length; i++) {
        if (this.spots[i].id === this.focus) {
          this.spots[i].ok();
          break;
        }
      }
    }
    return true;
  }

  /** ▲ ▼ to the line above or below, at the same place along it as near as it goes; ◀ ▶ along it. */
  private step(k: Key): void {
    var spots = this.spots;
    var at = -1;
    for (var i = 0; i < spots.length; i++) if (spots[i].id === this.focus) at = i;
    if (at < 0) return;
    var here = spots[at];
    var target = -1;
    if (k === 'left' || k === 'right') {
      var j = at + (k === 'left' ? -1 : 1);
      if (j >= 0 && j < spots.length && spots[j].line === here.line) target = j;
    } else {
      var line = here.line + (k === 'up' ? -1 : 1);
      var column = 0;
      for (var c = at - 1; c >= 0 && spots[c].line === here.line; c--) column++;
      var first = -1;
      var count = 0;
      for (var n = 0; n < spots.length; n++) {
        if (spots[n].line === line) {
          if (first < 0) first = n;
          count++;
        }
      }
      if (first >= 0) target = first + Math.min(column, count - 1);
    }
    if (target < 0) return;
    this.moveTo(spots[target].id);
    refresh();
  }

  private moveTo(id: string): void {
    // With a remote, moving off Watch now is taking over: TV does not start by itself.
    if (this.autoActiveWatch !== null && this.focus === this.autoActiveWatch && id !== this.focus) this.autoStayed = true;
    this.focus = id;
  }

  // ---- text fields ----

  private startTyping(f: Field): void {
    this.typing = f;
    refresh();
  }

  private stopTyping(keep: boolean): void {
    var f = this.typing;
    if (!f) return;
    var input = document.getElementById('edit') as HTMLInputElement | null;
    if (keep && input) f.set(f.max ? input.value.substring(0, f.max) : input.value);
    if (input) input.blur();
    this.typing = null;
    refresh();
  }

  private field(L: Layout, f: Field): string {
    var self = this;
    var focused = L.at(f.id, function () { self.startTyping(f); });
    var typing = this.typing !== null && this.typing.id === f.id;
    var inner: string;
    if (typing) {
      inner = '<input id="edit" type="' + (f.password ? 'password' : 'text') + '" value="' + esc(f.value) + '"' +
        (f.max ? ' maxlength="' + f.max + '"' : '') + ' autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false">';
    } else if (f.value) {
      inner = '<span class="mtv-field-value">' + esc(f.password ? new Array(f.value.length + 1).join('•') : f.value) + '</span>';
    } else {
      inner = '<span class="mtv-field-placeholder">' + esc(f.placeholder || '') + '</span>';
    }
    return '<div class="mtv-field"' + width(f.width) + '><div class="mtv-field-label">' + esc(f.label) + '</div>' +
      '<div class="mtv-field-box' + (focused || typing ? ' focus' : '') + (focused ? '" id="mtv-focus' : '') + '">' +
      (f.icon ? '<span class="mtv-field-icon">' + f.icon + '</span>' : '') + inner + '</div></div>';
  }

  private button(L: Layout, id: string, text: string, ok: () => void, beside: boolean, icon?: string): string {
    var focused = L.at(id, ok, beside);
    return '<span class="mtv-btn' + focusClass(focused) + '">' + (icon ? '<span class="mtv-btn-icon">' + icon + '</span>' : '') + esc(text) + '</span>';
  }

  private toggle(L: Layout, id: string, label: string, on: boolean, fraction: number, flip: () => void): string {
    var focused = L.at(id, flip);
    return '<div class="mtv-toggle' + focusClass(focused) + '"' + width(fraction) + '><span class="mtv-toggle-label">' + esc(label) + '</span>' +
      '<span class="mtv-toggle-state' + (on ? ' on' : '') + '">' + (on ? 'ON' : 'OFF') + '</span></div>';
  }

  // ---- Playlists ----

  private listPage(L: Layout): string {
    var self = this;
    var saved = playlists();
    var active = activePlaylist();
    var firstRun = saved.length === 0;
    var html = '';
    if (firstRun) {
      // Nothing to watch yet: say what this screen is for, and that TV follows by itself.
      html += '<div class="mtv-section-title">Welcome to MotionTV</div>' +
        '<div class="mtv-pl-muted"' + width(0.8) + '>Add the channels your provider gave you. TV starts playing as soon as they have loaded.</div>';
    } else {
      html += '<div class="mtv-section-title">Playlists</div>';
      if (!active) html += '<div class="mtv-pl-muted">No playlist yet. Add one to start watching.</div>';
    }
    html += '<div class="mtv-pl-group"><div class="mtv-pl-heading">What did your provider give you?</div><div class="mtv-pl-tiles">' +
      this.tile(L, 'tile-link', ICON_LINK, 'A link', 'M3U', 'Live TV · type it with the remote', false, 'http://…/list.m3u', function () { self.go('link'); }, false) +
      this.tile(L, 'tile-login', ICON_KEY, 'A login', 'XTREAM', 'Live TV, films and series', true, 'server · user · pass', function () { self.go('login'); }, true) +
      '</div>';
    // No provider yet: the sample channels, in one press, so there is something to watch now.
    if (firstRun) {
      html += '<div class="mtv-btn-row">' + this.button(L, 'demo', 'No provider yet? Try the demo channels', function () {
        flows.addDemoPlaylist(self.hooks.flow);
      }, false, ICON_PLAY) + '</div>';
    }
    html += this.addStatusCard(L, 'Checking the playlist…', null) + '</div>';
    if (saved.length) {
      html += '<div class="mtv-pl-group"><div class="mtv-pl-heading">Saved playlists</div><div class="mtv-pl-rows"' + width(0.7) + '>';
      for (var i = 0; i < saved.length; i++) html += this.savedRow(L, saved[i], !!active && active.id === saved[i].id);
      html += '</div></div>';
      html += this.switchedCard(L);
      // Off unless chosen: the Viewer then sees the names given here, so they should say what each
      // one is ("Sports", "Family").
      if (saved.length >= 2) {
        var switching = viewerSwitching();
        html += this.toggle(L, 'viewer-switch', 'Let viewers switch playlists', switching, 0.7, function () {
          setViewerSwitching(!viewerSwitching());
          refresh();
        }) +
          '<div class="mtv-pl-small"' + width(0.8) + '>' + (switching ?
            'The channel list has Playlists at its left, under Settings: it shows these playlists by their names, to choose from.' :
            'Off: playlists are chosen here only. On: the channel list offers them too, by these names.') + '</div>';
      }
      html += '<div class="mtv-pl-small">Use this playlist puts it on TV. Choose a playlist to refresh it, rename it, change it or delete it. TV shows one playlist at a time.</div>';
    }
    html += this.messages(true);
    return html;
  }

  /** One way to add a playlist (TvAddTile): filled with the accent, and outlined, while it has the focus. */
  private tile(L: Layout, id: string, icon: string, title: string, tag: string, text: string, accent: boolean, sample: string, ok: () => void, beside: boolean): string {
    var focused = L.at(id, ok, beside);
    return '<div class="mtv-add-tile' + (accent ? ' accent' : '') + focusClass(focused) + '"><div class="mtv-add-tile-top"><span class="mtv-icon-tile">' + icon + '</span>' +
      '<span class="mtv-tag">' + esc(tag) + '</span></div><div class="mtv-add-tile-title">' + esc(title) + '</div>' +
      '<div class="mtv-add-tile-text">' + esc(text) + '</div><div class="mtv-add-tile-fill"></div><div class="mtv-sample">' + esc(sample) + '</div></div>';
  }

  /**
   * One saved playlist: its name, what it is, and for a login how its subscription stands. The one in
   * use is outlined and says so, with when it was last loaded; another has Use this playlist under it.
   */
  private savedRow(L: Layout, p: SavedPlaylist, inUse: boolean): string {
    var self = this;
    var login = isLogin(p);
    var focused = L.at('pl:' + p.id, function () { self.go('playlist', p.id); });
    var about = kindText(login ? 'login' : 'link', inUse ? this.hooks.channelCount() : null);
    var updated = inUse ? updatedAt(p.id) : 0;
    if (updated > 0) {
      var said = updatedText(updated, Date.now());
      about += ' · ' + said.charAt(0).toLowerCase() + said.substring(1);
    }
    var html = '<div class="mtv-pl-saved' + (inUse ? ' in-use' : '') + '"><div class="mtv-pl-row' + focusClass(focused) + '">' +
      '<span class="mtv-icon-tile plain">' + (login ? ICON_KEY : ICON_LINK) + '</span><div class="mtv-pl-row-text"><div class="mtv-pl-row-name">' +
      '<span class="mtv-pl-name' + (inUse ? ' bold' : '') + '">' + esc(p.name) + '</span>' +
      (inUse ? '<span class="mtv-in-use">' + ICON_CHECK + 'IN USE</span>' : '') + '</div>' +
      '<div class="mtv-pl-about">' + esc(about) + '</div>';
    if (login && p.account) {
      var line = accountLine(p.account, exactNow());
      html += '<div class="mtv-pl-status' + (line.warning ? ' warning' : '') + '">' + (line.warning ? ICON_WARNING : ICON_CHECK_CIRCLE) + esc(line.text) + '</div>';
    }
    html += '</div><span class="mtv-chevron">' + ICON_CHEVRON + '</span></div>';
    // Not in use: put in use from the list itself, without opening it first; ▼ from the playlist reaches it.
    if (!inUse) {
      var state = flows.flowState();
      var switching = state.refreshing && this.switchingId === p.id;
      var useFocused = L.at('use:' + p.id, function () {
        if (flows.flowState().refreshing && self.switchingId === p.id) return;
        self.switchingId = p.id;
        flows.usePlaylist(p.id, self.hooks.flow);
      });
      html += '<div class="mtv-pl-use-line"><span class="mtv-pl-use-text' + (switching ? ' busy' : '') + '">' + (switching ? 'Loading the channels…' : 'Not in use') + '</span>' +
        '<span class="mtv-pl-use' + (switching ? ' busy' : '') + focusClass(useFocused) + '">' + ICON_PLAY + 'Use this playlist</span></div>';
    }
    return html + '</div>';
  }

  // ---- adding ----

  private formTitle(icon: string, title: string, tag: string): string {
    return '<div class="mtv-form-title"><span class="mtv-icon-tile big">' + icon + '</span><div><div class="mtv-section-title">' + esc(title) + '</div>' +
      '<span class="mtv-tag">' + esc(tag) + '</span></div></div>';
  }

  /** A playlist link, typed with the remote. */
  private linkPage(L: Layout): string {
    var self = this;
    var loginLink = loginFromLink(this.url) !== null;
    var html = this.formTitle(ICON_LINK, 'Type a playlist link', 'M3U');
    html += this.field(L, {
      id: 'url', label: 'Playlist address (M3U URL)', value: this.url, placeholder: 'https://provider.example/playlist.m3u',
      icon: ICON_LINK, width: 0.9, set: function (v) { self.url = v; }
    });
    // A provider login's link brings more than a plain playlist link (LinkKindHint).
    html += loginLink
      ? '<div class="mtv-pl-hint accent">' + ICON_KEY + 'This link is a provider login: films and series come with it.</div>'
      : '<div class="mtv-pl-hint">A provider login\'s link (…/get.php?username=…) works too, and also brings films and series.</div>';
    html += this.field(L, {
      id: 'name', label: 'Name (optional)', value: this.name, placeholder: 'For example: Sports package', icon: ICON_EDIT, width: 0.6, max: 60,
      set: function (v) { self.name = v; }
    });
    html += '<div class="mtv-btn-row">' +
      this.button(L, 'check', 'Check and add', function () { flows.addTypedPlaylist(self.url, self.name, self.hooks.flow); }, false, ICON_CHECK) +
      this.button(L, 'sample', 'Use sample test playlist', function () {
        self.url = flows.DEMO_PLAYLIST_URL;
        self.name = flows.DEMO_PLAYLIST_NAME;
        refresh();
      }, true) + '</div>';
    html += this.addStatusCard(L, 'Checking the playlist…', function () { self.go('list'); });
    html += '<div class="mtv-pl-small">A user name and password in the link are never shown while watching.</div>';
    return html;
  }

  /** An account with a provider: its server address, user name and password. */
  private loginPage(L: Layout): string {
    var self = this;
    var html = this.formTitle(ICON_KEY, 'Provider login', 'XTREAM CODES');
    html += '<div class="mtv-pl-muted"' + width(0.9) + '>The server address, user name and password your provider gave you for apps.</div>';
    html += this.signInFields(L);
    html += this.field(L, {
      id: 'name', label: 'Name (optional)', value: this.name, placeholder: 'For example: Sports package', icon: ICON_EDIT, width: 0.6, max: 60,
      set: function (v) { self.name = v; }
    });
    html += '<div class="mtv-btn-row">' + this.button(L, 'signin', 'Sign in and add', function () {
      flows.addSignIn(self.server, self.user, self.pass, self.name, self.hooks.flow);
    }, false, ICON_LOGIN) + '</div>';
    html += this.addStatusCard(L, 'Signing in…', function () { self.go('list'); });
    html += '<div class="mtv-pl-small"' + width(0.9) + '>TV loads the account\'s live channels and their programme guide, and its films and series. The password is never shown while watching.</div>';
    return html;
  }

  /** Server, user name, password, and a switch to see the password as it is typed (SignInFields). */
  private signInFields(L: Layout): string {
    var self = this;
    return this.field(L, {
      id: 'server', label: 'Server address', value: this.server, placeholder: 'http://provider.example:8080', icon: ICON_DNS, width: 0.8,
      set: function (v) { self.server = v; }
    }) + this.field(L, {
      id: 'user', label: 'User name', value: this.user, icon: ICON_PERSON, width: 0.6, set: function (v) { self.user = v; }
    }) + this.field(L, {
      id: 'pass', label: 'Password', value: this.pass, icon: ICON_LOCK, width: 0.6, password: !this.showPassword, set: function (v) { self.pass = v; }
    }) + this.toggle(L, 'show-pass', 'Show the password', this.showPassword, 0.6, function () {
      self.showPassword = !self.showPassword;
      refresh();
    });
  }

  /** How adding a playlist went (AddStatusCard). [onNotNow]: leaves it saved, not in use, and goes back. */
  private addStatusCard(L: Layout, checking: string, onNotNow: (() => void) | null): string {
    var status = flows.flowState().addStatus;
    if (!status) return '';
    if (status.kind === 'checking') return this.progressLine(status.step || checking);
    if (status.kind === 'already') return this.notice(ICON_INFO, 'Already saved', 'This playlist is saved already, as “' + status.name + '”.', false);
    if (status.kind === 'failed') return this.notice(ICON_WARNING, 'Not added', status.message + ' Nothing was changed.', true);
    return this.addedCard(L, status, onNotNow);
  }

  /**
   * Added: what the new playlist brings, and what to do next, with the focus there so OK does it. The
   * first playlist is in use at once, and so is one put in use from here: TV then starts by itself.
   */
  private addedCard(L: Layout, status: { playlistId: string; name: string; count: number; inUse: boolean }, onNotNow: (() => void) | null): string {
    var self = this;
    var state = flows.flowState();
    var active = activePlaylist();
    var inUse = !!active && active.id === status.playlistId;
    var switchedHere = !!state.switched && state.switched.playlistId === status.playlistId;
    var auto = this.autoStart('added:' + status.playlistId + ':' + switchedHere, inUse && status.count > 0 && (status.inUse || switchedHere), 'added-watch');
    var html = this.resultHead('Added “' + status.name + '”', auto.active ? 'Your channels are ready.' : inUse ? 'In use: TV shows it when you leave Settings.' : 'Saved. It is not in use yet.', status.count, status.playlistId);
    if (auto.active) html += this.startingSoon(auto.remainingMs);
    html += '<div class="mtv-btn-row">' + this.button(L, 'added-watch', auto.active ? 'Watch now' : inUse ? 'Watch TV' : 'Use this playlist', function () {
      if (inUse) self.hooks.exitToTv();
      else flows.usePlaylist(status.playlistId, self.hooks.flow);
    }, false, ICON_PLAY);
    if (inUse) html += this.libraryButtons(L, status.playlistId);
    if (!inUse && onNotNow) html += this.button(L, 'not-now', 'Not now', onNotNow, true);
    html += '</div>';
    if (!inUse && active) html += '<div class="mtv-pl-small">TV keeps showing “' + esc(active.name) + '” until you choose Use this playlist.</div>';
    return html + this.messages(false) + '</div>';
  }

  /** "Use this playlist" has put a saved playlist in use: what it brings, and TV in a moment. */
  private switchedCard(L: Layout): string {
    var self = this;
    var switched = flows.flowState().switched;
    var active = activePlaylist();
    if (!switched || !active || switched.playlistId !== active.id || this.addedCardFor(switched.playlistId)) return '';
    var auto = this.autoStart('switched:' + switched.playlistId, switched.count > 0, 'switched-watch');
    var html = this.resultHead('Now using “' + switched.name + '”', auto.active ? 'Your channels are ready.' : 'TV shows it when you leave Settings.', switched.count, switched.playlistId);
    if (auto.active) html += this.startingSoon(auto.remainingMs);
    html += '<div class="mtv-btn-row">' + this.button(L, 'switched-watch', auto.active ? 'Watch now' : 'Watch TV', function () { self.hooks.exitToTv(); }, false, ICON_PLAY) +
      this.libraryButtons(L, switched.playlistId) + '</div>';
    return html + '</div>';
  }

  /** A login brings films and series too: straight to them, from the card. */
  private libraryButtons(L: Layout, playlistId: string): string {
    var open = this.hooks.openLibrary;
    var p = playlistById(playlistId);
    if (!open || !p || !isLogin(p)) return '';
    var go = open;
    return this.button(L, 'films', 'Films', function () { go('movies'); }, true, MOVIES_ICON) + this.button(L, 'series', 'Series', function () { go('series'); }, true, SERIES_ICON);
  }

  /** The card a result is said in, open for what follows: a tick, a title and a line, then what it brings. */
  private resultHead(title: string, subtitle: string, count: number, playlistId: string): string {
    var p = playlistById(playlistId);
    var brings = p && isLogin(p) ? '<span class="mtv-chip">' + MOVIES_ICON + 'Films</span><span class="mtv-chip">' + SERIES_ICON + 'Series</span>' : '';
    return '<div class="mtv-result"' + width(0.7) + '><div class="mtv-result-head"><span class="mtv-result-tick">' + ICON_CHECK_CIRCLE + '</span>' +
      '<div><div class="mtv-result-title">' + esc(title) + '</div><div class="mtv-result-sub">' + esc(subtitle) + '</div></div></div>' +
      '<div class="mtv-chips"><span class="mtv-chip">' + ICON_LIVE_TV + esc(channelsText(count)) + '</span>' + brings + '</div>';
  }

  private notice(icon: string, title: string, text: string, warning: boolean): string {
    return '<div class="mtv-notice' + (warning ? ' warning' : '') + '"' + width(0.7) + '><span class="mtv-notice-icon">' + icon + '</span><div>' +
      '<div class="mtv-notice-title">' + esc(title) + '</div><div class="mtv-notice-text">' + esc(text) + '</div></div></div>';
  }

  /** The waiting dots and what the load is doing (LoadProgressLine). */
  private progressLine(text: string): string {
    return '<div class="mtv-progress"><span class="mtv-dots"><i></i><i></i><i></i></span><span>' + esc(text) + '</span></div>';
  }

  /** "TV starts in 3 s", over a bar that fills as the moment comes, and how to stay (StartingSoon). */
  private startingSoon(remainingMs: number): string {
    var seconds = Math.ceil(Math.max(0, remainingMs) / 1000);
    var fraction = Math.max(0, Math.min(1, 1 - remainingMs / AUTO_START_MS));
    return '<div class="mtv-soon"><div class="mtv-soon-text" id="mtv-soon-text">' + (seconds <= 0 ? 'Starting TV…' : 'TV starts in ' + seconds + ' s') + '</div>' +
      '<div class="mtv-soon-bar"><div class="mtv-soon-fill" id="mtv-soon-fill" style="width:' + Math.round(fraction * 1000) / 10 + '%"></div></div>' +
      '<div class="mtv-pl-small">To stay in Settings, press Back.</div></div>';
  }

  /** A load running, and what the last refresh, switch or edit said (PlaylistMessages). */
  private messages(withNote: boolean): string {
    var state = flows.flowState();
    var html = '';
    if (state.refreshing) html += this.progressLine(state.step || 'Loading…');
    if (state.lastRefreshMessage) html += '<div class="mtv-pl-message">' + esc(state.lastRefreshMessage) + '</div>';
    else if (withNote && !state.refreshing) {
      var note = this.hooks.loadNote();
      if (note) html += '<div class="mtv-pl-message">' + esc(note) + '</div>';
    }
    return html;
  }

  // ---- TV in a moment (rememberAutoStart) ----

  private autoStart(key: string, eligible: boolean, watchId: string): { active: boolean; remainingMs: number } {
    if (key !== this.autoKey) {
      this.autoKey = key;
      this.autoWaited = 0;
      this.autoStayed = false;
    }
    var active = eligible && !this.autoStayed;
    if (active) {
      this.autoWanted = true;
      this.autoActiveWatch = watchId;
    }
    return { active: active, remainingMs: AUTO_START_MS - this.autoWaited };
  }

  /** After a draw: the count runs while a card counts, and starts again from nothing for a new card. */
  private syncAuto(): void {
    var self = this;
    if (!this.autoWanted) {
      if (this.autoTimer !== null) clearInterval(this.autoTimer);
      this.autoTimer = null;
      // A card that is gone counts from nothing when it comes back; one stayed on keeps that.
      if (!this.cardShown()) this.autoKey = null;
      return;
    }
    if (this.autoTimer !== null) return;
    this.autoTimer = setInterval(function () { self.tick(); }, AUTO_START_TICK_MS);
  }

  /** Whether a card that counts is on this screen (stayed or not), whose count is then kept. */
  private cardShown(): boolean {
    return this.layoutHas('added-watch') || this.layoutHas('switched-watch');
  }

  private tick(): void {
    this.autoWaited += AUTO_START_TICK_MS;
    if (this.autoWaited >= AUTO_START_MS) {
      this.stopAuto();
      this.hooks.exitToTv();
      return;
    }
    // Only the count and its bar change: the rest of the screen is not drawn again for them.
    var remaining = AUTO_START_MS - this.autoWaited;
    var text = document.getElementById('mtv-soon-text');
    var fill = document.getElementById('mtv-soon-fill') as HTMLElement | null;
    if (text) text.textContent = 'TV starts in ' + Math.ceil(remaining / 1000) + ' s';
    if (fill) fill.style.width = Math.round((1 - remaining / AUTO_START_MS) * 1000) / 10 + '%';
  }

  private stopAuto(): void {
    if (this.autoTimer !== null) clearInterval(this.autoTimer);
    this.autoTimer = null;
    this.autoKey = null;
    this.autoWaited = 0;
    this.autoStayed = false;
  }

  // ---- one saved playlist (PlaylistSection) ----

  private playlistPage(L: Layout): string {
    var self = this;
    var playlist = this.playlistId ? playlistById(this.playlistId) : null;
    if (!playlist) {
      this.go('list');
      return '';
    }
    var p = playlist;
    var active = activePlaylist();
    var inUse = !!active && active.id === p.id;
    var login = p.type === 'file' ? null : loginFromLink(p.url);
    var html = '<div class="mtv-section-title">' + esc(p.name) + '</div>';
    html += '<div class="mtv-pl-text">' + esc(inUse ? 'In use: TV shows this playlist\'s ' + channelsText(this.hooks.channelCount()) + '.'
      : 'Saved. Not in use: TV shows “' + (active ? active.name : '—') + '”.') + '</div>';
    if (login) {
      html += '<div class="mtv-pl-muted small"' + width(0.9) + '>' + esc('Server: ' + serverLabel(login) + '   •   User name: ' + login.username).replace(/ {2}/g, '&nbsp;&nbsp;') + '</div>';
      if (p.account) {
        var line = accountLine(p.account, exactNow());
        html += '<div class="mtv-pl-text' + (line.warning ? ' warning' : '') + '">' + esc(line.text) + '</div>';
      }
    } else {
      html += '<div class="mtv-pl-muted small"' + width(0.9) + '>' + esc(safeTarget(p.url)) + '</div>';
    }
    html += '<div class="mtv-pl-text">' + esc(this.guideText(p, inUse, !!login)) + '</div>';
    // One button whose job follows the playlist, so the focus stays on it once it is in use.
    html += '<div class="mtv-btn-row">' +
      this.button(L, 'main', inUse ? 'Refresh now' : 'Use this playlist', function () {
        if (inUse) flows.refreshNow(self.hooks.flow);
        else flows.usePlaylist(p.id, self.hooks.flow);
      }, false, inUse ? ICON_REFRESH : ICON_PLAY) +
      this.button(L, 'rename', 'Rename', function () { self.openEdit('name', p); }, true) +
      (login
        ? this.button(L, 'change', 'Change sign-in', function () { self.openEdit('signin', p); }, true)
        : this.button(L, 'change', 'Change link', function () { self.openEdit('link', p); }, true)) +
      this.button(L, 'guide', 'Programme guide', function () { self.openEdit('guide', p); }, true) + '</div>';
    // Right under the buttons, where they are pressed: the load, how it went, and TV in a moment.
    html += this.messages(false);
    html += this.switchedCard(L);
    html += this.editArea(L, p);
    if (inUse) {
      html += '<div class="mtv-pl-muted small">To delete this playlist, first choose Use this playlist on another one.</div>';
    } else {
      html += '<div class="mtv-btn-row">' + this.button(L, 'delete', this.confirmDelete ? 'Press again to delete “' + p.name + '”' : 'Delete this playlist', function () {
        if (self.confirmDelete) {
          if (flows.deletePlaylist(p.id)) {
            self.page = 'list';
            self.playlistId = null;
            self.focus = '';
            self.focusIndex = 0;
            self.scrollTop = 0;
            self.edit = null;
            refresh();
          }
        } else {
          self.confirmDelete = true;
          refresh();
        }
      }, false) + '</div>';
    }
    return html;
  }

  /** Where the playlist's programme guide comes from (GuideStatus), before the guide is read. */
  private guideText(p: SavedPlaylist, inUse: boolean, account: boolean): string {
    var own = p.guideUrl !== '';
    if (!inUse && own) return 'Programme guide: the link set here.';
    if (!inUse && account) return 'Programme guide: the provider\'s, for this account.';
    if (!inUse) return 'Programme guide: the one the playlist names, if it names one.';
    if (isGuideLoading()) return 'Loading the programme guide…';
    var trouble = guideProblem();
    if (trouble !== null) return trouble;
    var g = currentGuide();
    if (g.updatedAtMs > 0 && g.playlistId === p.id && g.channelCount === 0) return 'The programme guide has none of this playlist\'s channels.';
    if (g.updatedAtMs > 0 && g.playlistId === p.id) {
      return 'Programme guide: Now and Next for ' + channelsText(g.channelCount) + ', updated ' + whenText(g.updatedAtMs, Date.now()) + (own ? ' (the link set here).' : '.');
    }
    if (!own && !guideUrlsOf(p.id).length) return 'This playlist names no programme guide. Set one with Programme guide.';
    return 'The programme guide loads shortly after TV starts playing.';
  }

  private openEdit(edit: Edit, p: SavedPlaylist): void {
    this.edit = edit;
    this.lastEdit = edit;
    if (edit === 'name') this.name = p.name;
    if (edit === 'link') this.url = p.url;
    if (edit === 'guide') this.url = p.guideUrl;
    if (edit === 'signin') {
      var login = loginFromLink(p.url);
      this.server = login ? serverLabel(login) : '';
      this.user = login ? login.username : '';
      this.pass = login ? login.password : '';
      this.showPassword = false;
    }
    // Into the field when it opens, for the remote.
    this.wantFocus = edit === 'signin' ? 'server' : edit === 'guide' ? 'guide-url' : edit === 'link' ? 'link-url' : 'new-name';
    refresh();
  }

  /** The field closes, and the focus goes back to its button. */
  private closeEdit(): void {
    var last = this.lastEdit;
    this.edit = null;
    this.wantFocus = last === 'name' ? 'rename' : last === 'guide' ? 'guide' : 'change';
    refresh();
  }

  private editArea(L: Layout, p: SavedPlaylist): string {
    var self = this;
    var hooks = this.hooks.flow;
    var html = '';
    if (this.edit === 'name') {
      html += this.field(L, { id: 'new-name', label: 'Name', value: this.name, width: 0.6, max: 60, set: function (v) { self.name = v; } });
      html += '<div class="mtv-btn-row">' +
        this.button(L, 'save-name', 'Save name', function () { flows.renamePlaylist(p.id, self.name); self.closeEdit(); }, false) +
        this.button(L, 'cancel-edit', 'Cancel', function () { self.closeEdit(); }, true) + '</div>';
    } else if (this.edit === 'link') {
      html += this.field(L, { id: 'link-url', label: 'Playlist link (M3U)', value: this.url, width: 0.9, set: function (v) { self.url = v; } });
      html += '<div class="mtv-btn-row">' +
        this.button(L, 'save-link', 'Check and save link', function () { flows.editPlaylistLink(p.id, self.url, hooks); self.closeEdit(); }, false) +
        this.button(L, 'cancel-edit', 'Cancel', function () { self.closeEdit(); }, true) + '</div>';
    } else if (this.edit === 'signin') {
      html += this.signInFields(L);
      html += '<div class="mtv-btn-row">' +
        this.button(L, 'save-signin', 'Check and save sign-in', function () {
          // Kept open when something is missing, which the message under it names.
          if (flows.editSignIn(p.id, self.server, self.user, self.pass, hooks)) self.closeEdit();
        }, false) +
        this.button(L, 'cancel-edit', 'Cancel', function () { self.closeEdit(); }, true) + '</div>';
    } else if (this.edit === 'guide') {
      html += '<div class="mtv-pl-muted small">TV uses the programme guide the playlist names, unless a link is set here. Leave it empty to go back to the playlist\'s own.</div>';
      html += this.field(L, { id: 'guide-url', label: 'Programme guide link (XMLTV, may end in .gz)', value: this.url, width: 0.9, set: function (v) { self.url = v; } });
      html += '<div class="mtv-btn-row">' +
        this.button(L, 'save-guide', 'Save guide link', function () { flows.setGuideUrl(p.id, self.url); self.closeEdit(); }, false) +
        this.button(L, 'own-guide', 'Use the playlist\'s own', function () { flows.setGuideUrl(p.id, ''); self.closeEdit(); }, true) +
        this.button(L, 'cancel-edit', 'Cancel', function () { self.closeEdit(); }, true) + '</div>';
    }
    return html;
  }
}
