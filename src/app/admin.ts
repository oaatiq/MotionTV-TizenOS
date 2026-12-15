// Settings, as Android MotionTV's on a TV (ui/admin/AdminScreen.kt, TvSettingsLayout.kt): the menu of
// its parts at the left, Back to TV and Exit MotionTV set apart under a line, and at the right a panel
// about the line the remote is on. ▲ ▼ move, OK or ▶ open a part, Back goes up one step: from a part
// to the menu (the focus back on that part's line), from the menu to TV.
//
// Phase B of docs/parity has the frame: the menu, Updates, and Playlists as a first, interim form (one
// provider: a link or a login, typed with the TV's keyboard) until the Android Playlists screens come
// in phase D. Channels & favorites, Preferences and Diagnostics are not in the menu yet (matrix:
// NOT IMPLEMENTED); no line opens onto nothing.

import { Key } from '../platform/keys';
import { loginFromParts, serverLabel } from '../core/xtream';
import { safeTarget } from '../core/redact';
import { Channel, hasSource } from './sources';
import { settings, update, xtreamLogin, accountInLink } from './settings';
import { Screen, esc, refresh } from './screen';

// Material Design icons (Apache 2.0), as Android MotionTV draws them.
function icon(path: string): string {
  return '<svg viewBox="0 0 24 24"><path d="' + path + '"/></svg>';
}
var ICON_LIST = icon('M3 13h2v-2H3v2zm0 4h2v-2H3v2zm0-8h2V7H3v2zm4 4h14v-2H7v2zm0 4h14v-2H7v2zM7 7v2h14V7H7z');
var ICON_REFRESH = icon('M17.65 6.35C16.2 4.9 14.21 4 12 4c-4.42 0-7.99 3.58-7.99 8s3.57 8 7.99 8c3.73 0 6.84-2.55 7.73-6h-2.08c-.82 2.33-3.04 4-5.65 4-3.31 0-6-2.69-6-6s2.69-6 6-6c1.66 0 3.14.69 4.22 1.78L13 11h7V4l-2.35 2.35z');
var ICON_PLAY = icon('M8 5v14l11-7z');
var ICON_EXIT = icon('M10.09 15.59L11.5 17l5-5-5-5-1.41 1.41L12.67 11H3v2h9.67l-2.58 2.59zM19 3H5c-1.11 0-2 .9-2 2v4h2V5h14v14H5v-4H3v4c0 1.1.89 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2z');
var ICON_CHEVRON = icon('M8.59 16.59L13.17 12 8.59 7.41 10 6l6 6-6 6-1.41-1.41z');

/** Samsung's store for TV apps, which updates MotionTV on a TV as Google Play does on Android (D-06). */
var STORE = 'Samsung Apps';

export interface AdminHooks {
  /** Leaves Settings for TV (AppViewModel.exitAdmin). */
  exitToTv: () => void;
  /** Closes MotionTV. */
  exitApp: () => void;
  /** The provider was changed: TV loads its channels again. */
  providerChanged: () => void;
  /** The channel on TV, if any. */
  channelOn: () => Channel | null;
  /** How many channels TV has, and whether they are still loading. */
  channels: () => { count: number; loading: boolean };
  /** Why the channels could not be loaded (Android: Settings says why), or empty. */
  loadNote: () => string;
}

type Section = 'menu' | 'playlists' | 'updates';

interface Entry {
  key: string;
  icon: string;
  title: string;
  value?: string;
  description: string;
  facts: string[][];
  /** A part of Settings (› and ▶ open it), rather than an action. */
  opens: boolean;
  ok: () => void;
}

interface Field {
  key: 'm3uUrl' | 'xtreamServer' | 'xtreamUser' | 'xtreamPassword';
  label: string;
}

function clock(): string {
  var d = new Date();
  var two = function (n: number): string { return n < 10 ? '0' + n : String(n); };
  return two(d.getHours()) + ':' + two(d.getMinutes());
}

/** The version of MotionTV running: the TV's word for it, else this build's. */
export function installedVersion(): string {
  try {
    var w = window as any;
    var app = w.tizen && w.tizen.application && w.tizen.application.getAppInfo ? w.tizen.application.getAppInfo() : null;
    if (app && app.version) return String(app.version);
  } catch (e) { /* not on a TV */ }
  return '0.1.0';
}

/**
 * The name of the playlist in use, as Android names one added without a name: the link's host without
 * "www.", or the account's server; null when none is set.
 */
export function playlistName(): string | null {
  var login = xtreamLogin() || accountInLink();
  if (login) return serverLabel(login).replace(/^https?:\/\//, '').replace(/^www\./, '');
  var link = settings().m3uUrl;
  if (!link) return null;
  var host = /^[A-Za-z][A-Za-z0-9+.\-]*:\/\/(?:[^\/?#@]*@)?([^\/?#:]*)/.exec(link);
  return host && host[1] ? host[1].replace(/^www\./, '') : 'My Playlist';
}

export class AdminScreen implements Screen {
  private section: Section = 'menu';
  private menuFocus = 0;
  /** The part of Settings last opened from the menu, where the focus goes back to (menuKey). */
  private menuKey: string | null = null;
  private clockTimer: any = null;
  private rowFocus = 0;
  private editingKey: Field['key'] | null = null;
  private before = '';
  private message = '';
  private changed = false;

  constructor(private hooks: AdminHooks) {}

  /** Settings is opening: on Playlists while there is none, else on the menu's first line. */
  opening(): void {
    this.section = hasSource() ? 'menu' : 'playlists';
    this.menuKey = null;
    this.menuFocus = 0;
    this.rowFocus = 0;
    this.editingKey = null;
    this.message = '';
    this.changed = false;
  }

  enter(): void {
    clearInterval(this.clockTimer);
    this.clockTimer = setInterval(function () { refresh(); }, 15000);
  }

  leave(): void {
    clearInterval(this.clockTimer);
  }

  /** The parts of Settings in the menu, then the actions under the line (tvMenuEntries, tvMenuActions). */
  private entries(): { sections: Entry[]; actions: Entry[] } {
    var self = this;
    var name = playlistName();
    var lineup = this.hooks.channels();
    var sections: Entry[] = [
      {
        key: 'PLAYLISTS', icon: ICON_LIST, title: 'Playlists', value: name || 'None yet',
        // Android's words, cut to what this build can do: "from your phone" waits for D-01, and
        // choosing, refreshing, renaming, a guide and deleting for saved playlists (phases C-D).
        description: 'Add a playlist by typing its link, or by signing in with the user name and password your provider gave you.',
        facts: [['In use', name ? '“' + name + '”' : 'None yet'], ['Channels', lineup.loading ? 'Loading…' : String(lineup.count)]],
        opens: true, ok: function () { self.open('playlists'); }
      },
      {
        key: 'UPDATES', icon: ICON_REFRESH, title: 'Updates', value: STORE,
        description: STORE + ' keeps MotionTV up to date. See the version running.',
        facts: [['This MotionTV', installedVersion()], ['Updated by', STORE]],
        opens: true, ok: function () { self.open('updates'); }
      }
    ];
    var on = this.hooks.channelOn();
    var actions: Entry[] = [
      {
        key: 'BACK_TO_TV', icon: ICON_PLAY, title: 'Back to TV',
        description: 'Close Settings and go back to watching. Back on the remote does the same.',
        facts: on ? [['Channel', on.number + '  ' + on.name]] : [],
        opens: false, ok: function () { self.hooks.exitToTv(); }
      },
      {
        key: 'EXIT_APP', icon: ICON_EXIT, title: 'Exit MotionTV',
        // Android adds "It also opens by itself when the TV turns on.": not on a Samsung TV (D-04).
        description: 'Close MotionTV. Open it again from the TV\'s home screen: it comes back on ' + (on ? on.number + ' ' + on.name : 'the last channel') + '.',
        facts: [], opens: false, ok: function () { self.hooks.exitApp(); }
      }
    ];
    return { sections: sections, actions: actions };
  }

  private open(section: Section): void {
    this.menuKey = section === 'playlists' ? 'PLAYLISTS' : 'UPDATES';
    this.section = section;
    this.rowFocus = 0;
    this.message = '';
    refresh();
  }

  /** Back: from a part to the menu, on that part's line; from the menu to TV. */
  private goBack(): void {
    if (this.section === 'menu') {
      this.hooks.exitToTv();
      return;
    }
    if (this.changed) {
      this.changed = false;
      this.hooks.providerChanged();
    }
    this.section = 'menu';
    var all = this.all();
    this.menuFocus = 0;
    for (var i = 0; i < all.length; i++) if (all[i].key === this.menuKey) this.menuFocus = i;
    refresh();
  }

  /** Whether the provider was changed in this visit and TV has not heard yet (for exitToTv). */
  takeChange(): boolean {
    var was = this.changed;
    this.changed = false;
    return was;
  }

  private all(): Entry[] {
    var e = this.entries();
    return e.sections.concat(e.actions);
  }

  // ---- Playlists, interim: one provider ----

  private fields(): Field[] {
    return settings().source === 'xtream'
      ? [{ key: 'xtreamServer', label: 'Server address' }, { key: 'xtreamUser', label: 'User name' }, { key: 'xtreamPassword', label: 'Password' }]
      : [{ key: 'm3uUrl', label: 'Playlist address (M3U URL)' }];
  }

  /** The rows of Playlists: what the provider gave, then its fields. */
  private playlistRows(): { label: string; value: string; ok: () => void }[] {
    var self = this;
    var s = settings();
    var rows = [{
      label: 'What did your provider give you?', value: s.source === 'xtream' ? 'A login' : 'A link',
      ok: function () {
        update({ source: settings().source === 'xtream' ? 'm3u' : 'xtream' });
        self.changed = true;
        self.message = '';
        refresh();
      }
    }];
    var fields = this.fields();
    for (var i = 0; i < fields.length; i++) {
      (function (f: Field) {
        var value = String(s[f.key] || '');
        var shown = !value ? 'Not set' : f.key === 'xtreamPassword' ? '••••••' : f.key === 'xtreamUser' ? value.charAt(0) + '•••' : f.key === 'm3uUrl' ? safeTarget(value) : value;
        rows.push({ label: f.label, value: shown, ok: function () { self.edit(f.key); } });
      })(fields[i]);
    }
    return rows;
  }

  private edit(key: Field['key']): void {
    this.editingKey = key;
    this.before = String(settings()[key] || '');
    refresh();
  }

  private finish(save: boolean): void {
    var key = this.editingKey;
    if (!key) return;
    var input = document.getElementById('edit') as HTMLInputElement | null;
    var value = input ? input.value.trim() : this.before;
    this.editingKey = null;
    if (input) input.blur();
    if (save && value !== this.before) {
      if (key === 'xtreamServer' && value && !loginFromParts(value, 'x', 'y')) {
        this.message = 'That is not a server address. It looks like provider.example:8080, sometimes with http:// in front.';
      } else {
        var change: any = {};
        change[key] = value;
        update(change);
        this.message = '';
        this.changed = true;
      }
    }
    refresh();
  }

  after(): void {
    if (!this.editingKey) return;
    var input = document.getElementById('edit') as HTMLInputElement | null;
    if (input && document.activeElement !== input) {
      input.focus();
      try { input.setSelectionRange(input.value.length, input.value.length); } catch (e) { /* not a text input */ }
    }
  }

  key(k: Key, phase: 'down' | 'up', repeat: boolean): boolean {
    if (this.editingKey) {
      if (phase !== 'down' || repeat) return k === 'ok' || k === 'done';
      if (k === 'ok' || k === 'done') { this.finish(true); return true; }
      if (k === 'cancel' || k === 'back') { this.finish(false); return true; }
      return false; // the input takes it
    }
    if (phase !== 'down') return true;
    var first = !repeat;
    if (k === 'back') {
      if (first) this.goBack();
      return true;
    }
    if (this.section === 'menu') {
      var all = this.all();
      if (k === 'up' || k === 'down') {
        this.menuFocus = Math.max(0, Math.min(all.length - 1, this.menuFocus + (k === 'up' ? -1 : 1)));
        refresh();
      } else if ((k === 'ok' || (k === 'right' && all[this.menuFocus].opens)) && first) {
        all[this.menuFocus].ok();
      }
      return true;
    }
    if (this.section === 'playlists') {
      var rows = this.playlistRows();
      if (k === 'up' || k === 'down') {
        this.rowFocus = Math.max(0, Math.min(rows.length - 1, this.rowFocus + (k === 'up' ? -1 : 1)));
        refresh();
      } else if (k === 'ok' && first) {
        rows[Math.min(this.rowFocus, rows.length - 1)].ok();
      }
      return true;
    }
    return true;
  }

  render(): string {
    if (this.section === 'menu') return '<div class="mtv-admin">' + this.menu() + '</div>';
    var html = '<div class="mtv-admin"><div class="mtv-crumb">Settings&nbsp;&nbsp;›</div>';
    html += this.section === 'playlists' ? this.playlists() : this.updates();
    return html + '<div class="mtv-admin-hint">Back: Settings</div></div>';
  }

  private menu(): string {
    var e = this.entries();
    var all = e.sections.concat(e.actions);
    if (this.menuFocus >= all.length) this.menuFocus = all.length - 1;
    var html = '<div class="mtv-admin-head"><span class="mtv-section-title">MotionTV Settings</span><span class="mtv-admin-clock">' + clock() + '</span></div>' +
      '<div class="mtv-admin-body"><div class="mtv-menu">';
    for (var i = 0; i < all.length; i++) {
      var entry = all[i];
      if (i === e.sections.length) html += '<div class="mtv-menu-divider"></div>';
      html += '<div class="mtv-menu-row' + (i === this.menuFocus ? ' focus' : '') + '"><span class="mtv-menu-icon">' + entry.icon + '</span>' +
        '<span class="mtv-menu-title">' + esc(entry.title) + '</span>' +
        (entry.value ? '<span class="mtv-menu-value">' + esc(entry.value) + '</span>' : '') +
        (entry.opens ? '<span class="mtv-menu-chevron">' + ICON_CHEVRON + '</span>' : '<span class="mtv-menu-spacer"></span>') + '</div>';
    }
    var focused = all[this.menuFocus];
    html += '</div><div class="mtv-panel"><div class="mtv-panel-head"><span class="mtv-panel-icon">' + focused.icon + '</span>' +
      '<span class="mtv-panel-title">' + esc(focused.title) + '</span></div><div class="mtv-panel-content">' +
      '<div class="mtv-panel-text">' + esc(focused.description) + '</div>';
    if (focused.facts.length) {
      html += '<div class="mtv-facts">';
      for (var f = 0; f < focused.facts.length; f++) {
        html += '<div class="mtv-info-row"><span class="mtv-info-label">' + esc(focused.facts[f][0]) + '</span><span class="mtv-info-value">' + esc(focused.facts[f][1]) + '</span></div>';
      }
      html += '</div>';
    }
    // U+FE0E: the plain sign, never an emoji.
    var hint = focused.opens ? 'OK or ▶︎: open   •   Back: return to TV' : 'OK: ' + focused.title.charAt(0).toLowerCase() + focused.title.substring(1);
    return html + '</div><div class="mtv-panel-hint">' + esc(hint).replace(/ {2}/g, '&nbsp;&nbsp;') + '</div></div></div>';
  }

  private playlists(): string {
    var rows = this.playlistRows();
    if (this.rowFocus >= rows.length) this.rowFocus = rows.length - 1;
    var first = !hasSource();
    var html = '<div class="mtv-section-title">' + (first ? 'Welcome to MotionTV' : 'Playlists') + '</div>' +
      '<div class="mtv-section-text">' + (first ? 'Add the channels your provider gave you. TV starts playing as soon as they have loaded.'
        : 'The playlist TV shows. TV loads it again when you leave Settings.') + '</div><div class="mtv-form">';
    for (var i = 0; i < rows.length; i++) {
      html += '<div class="mtv-form-row' + (i === this.rowFocus ? ' focus' : '') + '"><span class="mtv-form-label">' + esc(rows[i].label) + '</span>' +
        '<span class="mtv-form-value">' + esc(rows[i].value) + '</span></div>';
    }
    html += '</div>';
    var note = this.message || (this.changed ? '' : this.hooks.loadNote());
    if (note) html += '<div class="mtv-form-message">' + esc(note) + '</div>';
    if (this.editingKey) {
      var label = '';
      var fields = this.fields();
      for (var f = 0; f < fields.length; f++) if (fields[f].key === this.editingKey) label = fields[f].label;
      html += '<div class="dialog"><div class="dialog-box"><div class="dialog-title">' + esc(label) + '</div>' +
        '<input id="edit" type="' + (this.editingKey === 'xtreamPassword' ? 'password' : 'text') + '" value="' + esc(this.before) + '" autocomplete="off" spellcheck="false">' +
        '<div class="dialog-text">Type with the TV keyboard · Done: keep · Cancel or Back: undo</div></div></div>';
    }
    return html;
  }

  private updates(): string {
    return '<div class="mtv-section-title">Updates</div><div class="mtv-updates"><div class="mtv-info-row"><span class="mtv-info-label">This MotionTV</span>' +
      '<span class="mtv-info-value">' + esc(installedVersion()) + '</span></div></div>' +
      '<div class="mtv-section-text mtv-on-surface">' + STORE + ' keeps MotionTV up to date, as it does the TV\'s other apps. Playlists and settings are kept through each update.</div>';
  }
}
