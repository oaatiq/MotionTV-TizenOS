// Settings, as Android MotionTV's on a TV (ui/admin/AdminScreen.kt, TvSettingsLayout.kt): the menu of
// its parts at the left, Back to TV and Exit MotionTV set apart under a line, and at the right a panel
// about the line the remote is on. ▲ ▼ move, OK or ▶ open a part, Back goes up one step: from a part
// to the menu (the focus back on that part's line), from the menu to TV.
//
// Playlists is Android's (playlistsUi.ts), since phase C of docs/parity. Channels & favorites,
// Preferences and Diagnostics are not in the menu yet (matrix: NOT IMPLEMENTED); no line opens onto
// nothing.

import { Key } from '../platform/keys';
import { Channel, updatedAt } from './sources';
import { playlists, activePlaylist, isConfigured } from './playlists';
import { flowState, takePlaylistChange, FlowHooks } from './playlistFlows';
import { PlaylistPages } from './playlistsUi';
import { whenText } from './words';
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
  /** The channel on TV, if any. */
  channelOn: () => Channel | null;
  /** How many channels TV has, and whether they are still loading. */
  channels: () => { count: number; loading: boolean };
  /** Why the channels could not be loaded (Android: Settings says why), or empty. */
  loadNote: () => string;
  /** The channels TV has and whether they are on screen, for adding, switching and refreshing. */
  flow: FlowHooks;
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

/** The name of the playlist in use; null when there is none. */
export function playlistName(): string | null {
  var active = activePlaylist();
  return active ? active.name : null;
}

export class AdminScreen implements Screen {
  private section: Section = 'menu';
  private menuFocus = 0;
  /** The part of Settings last opened from the menu, where the focus goes back to (menuKey). */
  private menuKey: string | null = null;
  private clockTimer: any = null;
  private pages: PlaylistPages;

  constructor(private hooks: AdminHooks) {
    var self = this;
    this.pages = new PlaylistPages({
      flow: hooks.flow,
      exitToTv: function () { self.hooks.exitToTv(); },
      loadNote: hooks.loadNote,
      channelCount: function () { return hooks.channels().count; }
    });
  }

  /** Settings is opening: on Playlists while there is none, else on the menu's first line. */
  opening(): void {
    this.menuKey = null;
    this.menuFocus = 0;
    if (isConfigured()) {
      this.section = 'menu';
    } else {
      this.section = 'playlists';
      this.menuKey = 'PLAYLISTS';
      this.pages.open();
    }
  }

  enter(): void {
    clearInterval(this.clockTimer);
    this.clockTimer = setInterval(function () { refresh(); }, 15000);
  }

  leave(): void {
    clearInterval(this.clockTimer);
    this.pages.leave();
  }

  /** The parts of Settings in the menu, then the actions under the line (tvMenuEntries, tvMenuActions). */
  private entries(): { sections: Entry[]; actions: Entry[] } {
    var self = this;
    var name = playlistName();
    var lineup = this.hooks.channels();
    var active = activePlaylist();
    var updated = active ? updatedAt(active.id) : 0;
    var saidUpdated = updated > 0 ? whenText(updated, Date.now()) : '—';
    var facts = [
      ['In use', name ? '“' + name + '”' : 'None yet'],
      ['Channels', flowState().refreshing || lineup.loading ? 'Loading…' : String(lineup.count)],
      ['Updated', saidUpdated.charAt(0).toUpperCase() + saidUpdated.substring(1)]
    ];
    var saved = playlists().length;
    if (saved > 1) facts.push(['Saved playlists', String(saved)]);
    var sections: Entry[] = [
      {
        key: 'PLAYLISTS', icon: ICON_LIST, title: 'Playlists', value: name || 'None yet',
        // Android's words, without "from your phone", which waits for D-01 (LIM-01).
        description: 'Add a playlist by typing its link, or by signing in with the user name and password your provider gave you, ' +
          'and choose the one TV shows. Each saved playlist can be refreshed, renamed, given a programme guide or deleted.',
        facts: facts,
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
    if (section === 'playlists') this.pages.open();
    refresh();
  }

  /** Back: from a part to the menu, on that part's line; from the menu to TV. */
  private goBack(): void {
    if (this.section === 'menu') {
      this.hooks.exitToTv();
      return;
    }
    if (this.section === 'playlists' && this.pages.back()) return;
    this.section = 'menu';
    var all = this.all();
    this.menuFocus = 0;
    for (var i = 0; i < all.length; i++) if (all[i].key === this.menuKey) this.menuFocus = i;
    refresh();
  }

  /** Whether the playlist in use, or its channels, changed and TV has not heard yet (for exitToTv). */
  takeChange(): boolean {
    return takePlaylistChange();
  }

  private all(): Entry[] {
    var e = this.entries();
    return e.sections.concat(e.actions);
  }

  after(): void {
    if (this.section === 'playlists') this.pages.after();
  }

  key(k: Key, phase: 'down' | 'up', repeat: boolean): boolean {
    if (this.section === 'playlists' && this.pages.isTyping()) return this.pages.key(k, phase, repeat);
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
    if (this.section === 'playlists') return this.pages.key(k, phase, repeat);
    return true;
  }

  render(): string {
    if (this.section === 'menu') return '<div class="mtv-admin">' + this.menu() + '</div>';
    if (this.section === 'playlists') return '<div class="mtv-admin">' + this.pages.render() + '</div>';
    return '<div class="mtv-admin"><div class="mtv-crumb">Settings&nbsp;&nbsp;›</div>' + this.updates() + '<div class="mtv-admin-hint">Back: Settings</div></div>';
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

  private updates(): string {
    return '<div class="mtv-section-title">Updates</div><div class="mtv-updates"><div class="mtv-info-row"><span class="mtv-info-label">This MotionTV</span>' +
      '<span class="mtv-info-value">' + esc(installedVersion()) + '</span></div></div>' +
      '<div class="mtv-section-text mtv-on-surface">' + STORE + ' keeps MotionTV up to date, as it does the TV\'s other apps. Playlists and settings are kept through each update.</div>';
  }
}
