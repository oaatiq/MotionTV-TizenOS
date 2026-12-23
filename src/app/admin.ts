// Settings, as Android MotionTV's on a TV (ui/admin/AdminScreen.kt, TvSettingsLayout.kt): the menu of
// its parts at the left, Back to TV and Exit MotionTV set apart under a line, and at the right a panel
// about the line the remote is on. ▲ ▼ move, OK or ▶ open a part, Back goes up one step: from a part
// to the menu (the focus back on that part's line), from the menu to TV.
//
// Playlists is Android's (playlistsUi.ts), since phase C of docs/parity; Channels & favorites,
// Preferences (with the channels of When MotionTV opens) and Diagnostics since phase D
// (settingsPages.ts). With a Settings PIN set, the PIN is asked each time Settings opens (PinGate).

import { LibraryKind } from '../core/library';
import { Key } from '../platform/keys';
import { Channel, updatedAt } from './sources';
import { playlists, activePlaylist, isConfigured, adminPin, favoritesOnly, textSizePercent, openOnChosenChannel, playlistById } from './playlists';
import { PinGate, ChannelsPage, PreferencesPage, StartChannelPage, DiagnosticsPage, SettingsData, Page, OPENS_ON_KEY, opensOnSummary, channelLabel, startChannelInfo } from './settingsPages';
import { flowState, takePlaylistChange, FlowHooks } from './playlistFlows';
import { PlaylistPages } from './playlistsUi';
import { whenText } from './words';
import { timeText } from '../platform/timeFormat';
import { Screen, esc, refresh } from './screen';
import { exactNow } from './netTime';

// Material Design icons (Apache 2.0), as Android MotionTV draws them.
function icon(path: string): string {
  return '<svg viewBox="0 0 24 24"><path d="' + path + '"/></svg>';
}
var ICON_LIST = icon('M3 13h2v-2H3v2zm0 4h2v-2H3v2zm0-8h2V7H3v2zm4 4h14v-2H7v2zm0 4h14v-2H7v2zM7 7v2h14V7H7z');
var ICON_REFRESH = icon('M17.65 6.35C16.2 4.9 14.21 4 12 4c-4.42 0-7.99 3.58-7.99 8s3.57 8 7.99 8c3.73 0 6.84-2.55 7.73-6h-2.08c-.82 2.33-3.04 4-5.65 4-3.31 0-6-2.69-6-6s2.69-6 6-6c1.66 0 3.14.69 4.22 1.78L13 11h7V4l-2.35 2.35z');
var ICON_PLAY = icon('M8 5v14l11-7z');
var ICON_EXIT = icon('M10.09 15.59L11.5 17l5-5-5-5-1.41 1.41L12.67 11H3v2h9.67l-2.58 2.59zM19 3H5c-1.11 0-2 .9-2 2v4h2V5h14v14H5v-4H3v4c0 1.1.89 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2z');
var ICON_STAR = icon('M12 17.27L18.18 21l-1.64-7.03L22 9.24l-7.19-.61L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21z');
export var ICON_SETTINGS = icon('M19.14 12.94c.04-.3.06-.61.06-.94 0-.32-.02-.64-.07-.94l2.03-1.58c.18-.14.23-.41.12-.61l-1.92-3.32c-.12-.22-.37-.29-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54c-.04-.24-.24-.41-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96c-.22-.08-.47 0-.59.22L2.74 8.87c-.12.21-.08.47.12.61l2.03 1.58c-.05.3-.09.63-.09.94s.02.64.07.94l-2.03 1.58c-.18.14-.23.41-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.01-1.58zM12 15.6c-1.98 0-3.6-1.62-3.6-3.6s1.62-3.6 3.6-3.6 3.6 1.62 3.6 3.6-1.62 3.6-3.6 3.6z');
var ICON_BUILD = icon('M22.7 19l-9.1-9.1c.9-2.3.4-5-1.5-6.9-2-2-5-2.4-7.4-1.3L9 6 6 9 1.6 4.7C.4 7.1.9 10.1 2.9 12.1c1.9 1.9 4.6 2.4 6.9 1.5l9.1 9.1c.4.4 1 .4 1.4 0l2.3-2.3c.5-.4.5-1.1.1-1.4z');
var ICON_CHEVRON = icon('M8.59 16.59L13.17 12 8.59 7.41 10 6l6 6-6 6-1.41-1.41z');

/** Samsung's store for TV apps, which updates MotionTV on a TV as Google Play does on Android (D-06). */
var STORE = 'Samsung Apps';

export interface AdminHooks {
  /** Leaves Settings for TV (AppViewModel.exitAdmin). */
  exitToTv: () => void;
  /** Movies or Series (AppViewModel.openLibrary). */
  openLibrary?: (kind: LibraryKind) => void;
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
  /** The channels of the playlist on TV, for Channels & favorites, When MotionTV opens and Diagnostics. */
  data: SettingsData;
}

type Section = 'menu' | 'playlists' | 'channels' | 'preferences' | 'startChannel' | 'diagnostics' | 'updates';

/** Each part's key in the menu (AdminSection.name), where the focus comes back to. */
var MENU_KEYS: { [section: string]: string } = {
  playlists: 'PLAYLISTS', channels: 'CHANNELS', preferences: 'PREFERENCES', startChannel: 'PREFERENCES', diagnostics: 'DIAGNOSTICS', updates: 'UPDATES'
};

function textSizeLabel(percent: number): string {
  return percent === 125 ? 'Large' : percent === 150 ? 'Extra large' : 'Normal';
}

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

/** The menu's clock, as TvSettingsLayout's ClockText writes it: the TV's own 12- or 24-hour time. */
function clock(): string {
  return esc(timeText(exactNow()));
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
  /** The PIN asked before Settings opens, while one is set and it has not been given (PinGate). */
  private locked = false;
  private gate: PinGate;
  private channelsPage: ChannelsPage;
  private preferences: PreferencesPage;
  private startChannel: StartChannelPage;
  private diagnostics: DiagnosticsPage;

  constructor(private hooks: AdminHooks) {
    var self = this;
    this.gate = new PinGate(function () {
      self.locked = false;
      refresh();
    }, function () { self.hooks.exitToTv(); });
    this.channelsPage = new ChannelsPage(hooks.data);
    this.preferences = new PreferencesPage(hooks.data, function () {
      self.section = 'startChannel';
      self.startChannel.open();
      refresh();
    });
    this.startChannel = new StartChannelPage(hooks.data, function () { self.backToPreferences(); });
    this.diagnostics = new DiagnosticsPage(hooks.data);
    this.pages = new PlaylistPages({
      flow: hooks.flow,
      exitToTv: function () { self.hooks.exitToTv(); },
      openLibrary: hooks.openLibrary,
      loadNote: hooks.loadNote,
      channelCount: function () { return hooks.channels().count; }
    });
  }

  /** Settings is opening: on Playlists while there is none, else on the menu's first line. */
  opening(): void {
    this.menuKey = null;
    this.menuFocus = 0;
    this.locked = adminPin() !== '';
    this.gate = new PinGate(this.unlockGate(), this.cancelGate());
    if (isConfigured()) {
      this.section = 'menu';
    } else {
      this.section = 'playlists';
      this.menuKey = 'PLAYLISTS';
      this.pages.open();
    }
  }

  private unlockGate(): () => void {
    var self = this;
    return function () { self.locked = false; refresh(); };
  }

  private cancelGate(): () => void {
    var self = this;
    return function () { self.hooks.exitToTv(); };
  }

  /** Back from the channels of When MotionTV opens: Preferences, on that setting (backToPreferences). */
  private backToPreferences(): void {
    this.section = 'preferences';
    this.preferences.open(OPENS_ON_KEY);
    refresh();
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
    var on = this.hooks.channelOn();
    var channels = this.hooks.data.channels();
    var p = this.hooks.data.playlistId() ? playlistById(this.hooks.data.playlistId() as string) : null;
    var favoriteCount = 0;
    if (p && p.favorites.length) for (var c = 0; c < channels.length; c++) if (p.favorites.indexOf(channels[c].stableId) >= 0) favoriteCount++;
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
        key: 'CHANNELS', icon: ICON_STAR, title: 'Channels & favorites', value: favoriteCount > 0 ? favoriteCount + ' ★' : undefined,
        description: 'Mark the channels watched most with ★. TV can then show only those, so a long list stays short. Each playlist keeps its own favorites.',
        facts: [
          ['Favorites', favoriteCount > 0 ? favoriteCount + ' of ' + channels.length : 'None yet'],
          ['TV shows', favoritesOnly() ? 'Favorites only' : 'All channels']
        ],
        opens: true, ok: function () { self.open('channels'); }
      },
      {
        // Android names volume, picture quality and the player's start with the TV too: not on a Samsung TV (D-04, LIM-07).
        key: 'PREFERENCES', icon: ICON_SETTINGS, title: 'Preferences',
        description: 'How TV looks: text size, what is on in the list, the channel it opens on, playlist refresh, the player name and the Settings PIN.',
        facts: [
          ['Text size on TV', textSizeLabel(textSizePercent())],
          ['Opens on', opensOnSummary(this.hooks.data)],
          ['Settings PIN', adminPin() ? 'Set' : 'None']
        ],
        opens: true, ok: function () { self.open('preferences'); }
      },
      {
        key: 'DIAGNOSTICS', icon: ICON_BUILD, title: 'Diagnostics',
        description: 'How the channel played (picture, codecs, start time) and a history of what happened, to find out why a channel stops.',
        facts: [
          ['MotionTV version', installedVersion()],
          ['Channel', on ? on.name : '—']
        ],
        opens: true, ok: function () { self.open('diagnostics'); }
      },
      {
        key: 'UPDATES', icon: ICON_REFRESH, title: 'Updates', value: STORE,
        description: STORE + ' keeps MotionTV up to date. See the version running.',
        facts: [['This MotionTV', installedVersion()], ['Updated by', STORE]],
        opens: true, ok: function () { self.open('updates'); }
      }
    ];
    // The channel MotionTV opens on (openingChannel): the one chosen, while TV shows it; else the last.
    var info = startChannelInfo(this.hooks.data);
    var opening = openOnChosenChannel() && info.state === 'CHOSEN' && info.chosen ? channelLabel(info.chosen) : null;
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
        description: 'Close MotionTV. Open it again from the TV\'s home screen: it comes back on ' + (opening || 'the last channel') + '.',
        facts: [], opens: false, ok: function () { self.hooks.exitApp(); }
      }
    ];
    return { sections: sections, actions: actions };
  }

  private open(section: Section): void {
    this.menuKey = MENU_KEYS[section];
    this.section = section;
    if (section === 'playlists') this.pages.open();
    if (section === 'preferences') this.preferences.open(null);
    if (section === 'diagnostics') this.diagnostics.open();
    refresh();
  }

  /** The part of Settings drawn by settingsPages.ts, if the section is one. */
  private page(): Page | null {
    switch (this.section) {
      case 'channels': return this.channelsPage;
      case 'preferences': return this.preferences;
      case 'startChannel': return this.startChannel;
      case 'diagnostics': return this.diagnostics;
      default: return null;
    }
  }

  /** Back: from a part to the menu, on that part's line; from the menu to TV. */
  private goBack(): void {
    if (this.section === 'menu') {
      this.hooks.exitToTv();
      return;
    }
    if (this.section === 'playlists' && this.pages.back()) return;
    if (this.section === 'startChannel') {
      this.backToPreferences();
      return;
    }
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
    if (this.locked) {
      this.gate.after();
      return;
    }
    if (this.section === 'playlists') this.pages.after();
    var page = this.page();
    if (page && page.after) page.after();
  }

  key(k: Key, phase: 'down' | 'up', repeat: boolean): boolean {
    if (this.locked) return this.gate.key(k, phase, repeat);
    if (this.section === 'playlists' && this.pages.isTyping()) return this.pages.key(k, phase, repeat);
    // A part of Settings takes the keys first; Back it leaves to go up a step.
    var page = this.page();
    if (page && page.key(k, phase, repeat)) return true;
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
    if (this.locked) return '<div class="mtv-admin">' + this.gate.render() + '</div>';
    var page = this.page();
    if (page) return '<div class="mtv-admin">' + page.render() + '</div>';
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
