// The saved playlists, as Android MotionTV keeps them (data/settings/SettingsRepository.kt): each
// with its own favorites, last channel, chosen start channel, guide link and what the provider last
// said about its account; one of them in use. Kept in the TV's localStorage.
//
// An account with a provider is saved as its playlist link (get.php), as on Android, so from then on
// it is a playlist like any other. Before this, the app had one provider in Setup: on the first start
// with this store it becomes the first saved playlist, in use (as Android's SinglePlaylistMigration).
//
// Every link and every account's user name and password is given to the redaction, so none of them
// reaches a record, a log line or an export.

import { setSecretGroup } from '../core/redact';
import { loginFromLink, linkOf, XtreamLogin } from '../core/xtream';
import { parseHttpUrl } from '../core/url';
import { GridOrder, GRID_ORDERS } from '../core/library';
import { settings, xtreamLogin, accountInLink } from './settings';

/** The name a playlist gets when it is given none and its link names no server. */
export var DEFAULT_PLAYLIST_NAME = 'My Playlist';

/** Playlist refresh, in hours (Preferences › Playlist refresh): Android's default. */
export var DEFAULT_REFRESH_HOURS = 12;

/**
 * What the provider last said about an account (AccountNote.kt): when it was asked, when the
 * subscription ends or ended, and what stops it ("ended", "stopped", "wrong_login"), if anything.
 */
export interface AccountNote {
  checkedAtMs: number;
  endsAtMs: number | null;
  problem: string | null;
}

export interface SavedPlaylist {
  id: string;
  name: string;
  url: string;
  /** "url" for a web link; Android also has "file", which a Samsung TV app cannot read (LIM-10). */
  type: string;
  favorites: string[];
  lastChannelStableId: string | null;
  /** A programme guide (XMLTV) set in Settings, used instead of the ones the playlist names; "" for those. */
  guideUrl: string;
  account: AccountNote | null;
  startChannelStableId: string | null;
}

/** Text sizes of Preferences › Text size, in percent of the normal one (SettingsRepository.TEXT_SIZES). */
export var TEXT_SIZES = [100, 125, 150];

interface Store {
  playlists: SavedPlaylist[];
  activePlaylistId: string | null;
  favoritesOnly: boolean;
  refreshIntervalHours: number;
  /** Settings' PIN (Settings › Settings PIN); "" for none. Never written to a record. */
  adminPin: string;
  /** Preferences › When MotionTV opens: on the playlist's chosen channel rather than the last one watched. */
  openOnChosenChannel: boolean;
  /** Preferences › Text size: one of [TEXT_SIZES]. */
  textSizePercent: number;
  /** Preferences › What is on in the list: the guide's programme under each channel's name. */
  programmeInList: boolean;
  /** Preferences › Names in capitals: "POP MASRAHIYAT" shown as "Pop Masrahiyat". */
  tidyNames: boolean;
  /** Settings › Playlists: the viewer may put another saved playlist on from the channel list. */
  viewerSwitching: boolean;
  /** Movies and Series: the languages left out ("FR"), and the order of a category's posters. */
  hiddenLanguages: string[];
  gridOrder: GridOrder;
  /**
   * The last channel as the single-provider app kept it ("name#group"), until the first load of the
   * migrated playlist finds its channel (see takeLegacyLastChannel).
   */
  legacyLastChannelKey: string | null;
}

var KEY = 'motiontv.playlists';

var listeners: (() => void)[] = [];
var current: Store = read();

function empty(): Store {
  // Android's defaults (FluxSettings).
  return {
    playlists: [], activePlaylistId: null, favoritesOnly: false, refreshIntervalHours: DEFAULT_REFRESH_HOURS, adminPin: '',
    openOnChosenChannel: false, textSizePercent: 100, programmeInList: true, tidyNames: true, viewerSwitching: false,
    hiddenLanguages: [], gridOrder: 'PROVIDER',
    legacyLastChannelKey: null
  };
}

function cleanPlaylist(p: any): SavedPlaylist | null {
  if (!p || typeof p.id !== 'string' || typeof p.url !== 'string') return null;
  return {
    id: p.id,
    name: typeof p.name === 'string' && p.name ? p.name : DEFAULT_PLAYLIST_NAME,
    url: p.url,
    type: typeof p.type === 'string' ? p.type : 'url',
    favorites: Object.prototype.toString.call(p.favorites) === '[object Array]' ? p.favorites.filter(function (f: any) { return typeof f === 'string'; }) : [],
    lastChannelStableId: typeof p.lastChannelStableId === 'string' ? p.lastChannelStableId : null,
    guideUrl: typeof p.guideUrl === 'string' ? p.guideUrl : '',
    account: p.account && typeof p.account.checkedAtMs === 'number'
      ? { checkedAtMs: p.account.checkedAtMs, endsAtMs: typeof p.account.endsAtMs === 'number' ? p.account.endsAtMs : null, problem: typeof p.account.problem === 'string' ? p.account.problem : null }
      : null,
    startChannelStableId: typeof p.startChannelStableId === 'string' ? p.startChannelStableId : null
  };
}

/** The store as saved; an unreadable one reads as none, so that Settings opens (as on Android). */
function read(): Store {
  var raw: string | null = null;
  try { raw = window.localStorage.getItem(KEY); } catch (e) { raw = null; }
  if (raw === null) return empty();
  try {
    var stored = JSON.parse(raw);
    var s = empty();
    if (Object.prototype.toString.call(stored.playlists) === '[object Array]') {
      for (var i = 0; i < stored.playlists.length; i++) {
        var p = cleanPlaylist(stored.playlists[i]);
        if (p) s.playlists.push(p);
      }
    }
    s.activePlaylistId = typeof stored.activePlaylistId === 'string' ? stored.activePlaylistId : null;
    s.favoritesOnly = stored.favoritesOnly === true;
    s.refreshIntervalHours = typeof stored.refreshIntervalHours === 'number' && stored.refreshIntervalHours > 0 ? stored.refreshIntervalHours : DEFAULT_REFRESH_HOURS;
    s.adminPin = typeof stored.adminPin === 'string' ? stored.adminPin : '';
    s.openOnChosenChannel = stored.openOnChosenChannel === true;
    s.textSizePercent = TEXT_SIZES.indexOf(stored.textSizePercent) >= 0 ? stored.textSizePercent : 100;
    s.programmeInList = stored.programmeInList !== false;
    s.tidyNames = stored.tidyNames !== false;
    s.viewerSwitching = stored.viewerSwitching === true;
    if (Object.prototype.toString.call(stored.hiddenLanguages) === '[object Array]') {
      s.hiddenLanguages = stored.hiddenLanguages.filter(function (l: any) { return typeof l === 'string'; });
    }
    s.gridOrder = GRID_ORDERS.indexOf(stored.gridOrder) >= 0 ? stored.gridOrder : 'PROVIDER';
    s.legacyLastChannelKey = typeof stored.legacyLastChannelKey === 'string' ? stored.legacyLastChannelKey : null;
    return s;
  } catch (e) {
    return empty();
  }
}

function hasStore(): boolean {
  try { return window.localStorage.getItem(KEY) !== null; } catch (e) { return false; }
}

function store(): void {
  try { window.localStorage.setItem(KEY, JSON.stringify(current)); } catch (e) { /* kept for this run only */ }
  registerSecrets();
  for (var i = 0; i < listeners.length; i++) listeners[i]();
}

function registerSecrets(): void {
  var values: string[] = [];
  for (var i = 0; i < current.playlists.length; i++) {
    var p = current.playlists[i];
    values.push(p.url);
    if (p.guideUrl) values.push(p.guideUrl);
    var login = loginFromLink(p.url);
    if (login) values.push(login.username, login.password);
  }
  setSecretGroup('playlists', values);
}

/** Calls [listener] after every change, for screens that show the playlists. */
export function onPlaylistsChange(listener: () => void): void {
  listeners.push(listener);
}

/**
 * A fresh id (UUID v4 form, as Android's), never one already saved: Math.random alone is not trusted
 * to differ (a TV's can repeat after a restart, and tests fix it).
 */
export function newPlaylistId(): string {
  var hex = '0123456789abcdef';
  for (;;) {
    var out = '';
    for (var i = 0; i < 36; i++) {
      if (i === 8 || i === 13 || i === 18 || i === 23) out += '-';
      else if (i === 14) out += '4';
      else if (i === 19) out += hex.charAt(8 + Math.floor(Math.random() * 4));
      else out += hex.charAt(Math.floor(Math.random() * 16));
    }
    // The last twelve digits also carry a count of the ids made in this run.
    idCount++;
    var count = (idCount % 0x1000000).toString(16);
    out = out.substring(0, 36 - count.length) + count;
    if (!playlistById(out)) return out;
  }
}

var idCount = 0;

// ---- reading ----

export function playlists(): SavedPlaylist[] {
  return current.playlists;
}

export function activePlaylist(): SavedPlaylist | null {
  for (var i = 0; i < current.playlists.length; i++) if (current.playlists[i].id === current.activePlaylistId) return current.playlists[i];
  return null;
}

export function playlistById(id: string): SavedPlaylist | null {
  for (var i = 0; i < current.playlists.length; i++) if (current.playlists[i].id === id) return current.playlists[i];
  return null;
}

/** Android's isConfigured: a playlist in use, with a link. */
export function isConfigured(): boolean {
  var p = activePlaylist();
  return !!p && p.url.replace(/\s+/g, '') !== '';
}

export function favoritesOnly(): boolean {
  return current.favoritesOnly;
}

export function refreshIntervalHours(): number {
  return current.refreshIntervalHours;
}

// ---- changing ----

export function addPlaylist(playlist: SavedPlaylist, activate: boolean): void {
  current.playlists = current.playlists.concat([playlist]);
  if (activate) current.activePlaylistId = playlist.id;
  store();
}

export function setActivePlaylist(id: string): void {
  if (!playlistById(id)) return;
  current.activePlaylistId = id;
  store();
}

function editPlaylist(id: string, change: (p: SavedPlaylist) => void): void {
  var p = playlistById(id);
  if (!p) return;
  change(p);
  store();
}

export function renamePlaylist(id: string, name: string): void {
  editPlaylist(id, function (p) { p.name = name; });
}

/** A new address for the same provider's playlist keeps its favorites and last channel. */
export function setPlaylistLink(id: string, url: string, type: string, account: AccountNote | null): void {
  editPlaylist(id, function (p) { p.url = url; p.type = type; p.account = account; });
}

export function noteAccount(id: string, note: AccountNote): void {
  editPlaylist(id, function (p) { p.account = note; });
}

/** Blank goes back to the programme guides the playlist names. */
export function setGuideUrl(id: string, url: string): void {
  editPlaylist(id, function (p) { p.guideUrl = url.trim(); });
}

/** Deletes a saved playlist, never the one in use: false if [id] is in use (or already gone). */
export function deletePlaylist(id: string): boolean {
  if (current.activePlaylistId === id) return false;
  var rest = current.playlists.filter(function (p) { return p.id !== id; });
  if (rest.length === current.playlists.length) return false;
  current.playlists = rest;
  store();
  return true;
}

export function setLastChannel(playlistId: string, stableId: string): void {
  var p = playlistById(playlistId);
  if (!p || p.lastChannelStableId === stableId) return;
  editPlaylist(playlistId, function (q) { q.lastChannelStableId = stableId; });
}

export function toggleFavorite(playlistId: string, stableId: string): void {
  editPlaylist(playlistId, function (p) {
    var at = p.favorites.indexOf(stableId);
    p.favorites = at >= 0 ? p.favorites.slice(0, at).concat(p.favorites.slice(at + 1)) : p.favorites.concat([stableId]);
  });
}

/**
 * Preferences › When MotionTV opens, a channel chosen (SettingsRepository.chooseStartChannel): the
 * playlist's own, and opening on it from now on.
 */
export function chooseStartChannel(playlistId: string, stableId: string): void {
  if (!playlistById(playlistId)) return;
  current.openOnChosenChannel = true;
  editPlaylist(playlistId, function (p) { p.startChannelStableId = stableId; });
}

export function setFavoritesOnly(value: boolean): void {
  current.favoritesOnly = value;
  store();
}

export function setRefreshHours(hours: number): void {
  current.refreshIntervalHours = hours;
  store();
}

export function adminPin(): string { return current.adminPin; }
export function openOnChosenChannel(): boolean { return current.openOnChosenChannel; }
export function textSizePercent(): number { return current.textSizePercent; }
export function programmeInList(): boolean { return current.programmeInList; }
export function tidyNames(): boolean { return current.tidyNames; }
export function viewerSwitching(): boolean { return current.viewerSwitching; }
export function hiddenLanguages(): string[] { return current.hiddenLanguages; }
export function gridOrder(): GridOrder { return current.gridOrder; }

/** Settings › Settings PIN: digits only, up to 8 (the field keeps no others), or "" to take it away. */
export function setAdminPin(pin: string): void {
  current.adminPin = pin.replace(/^\s+|\s+$/g, '');
  store();
}

export function setOpenOnChosenChannel(value: boolean): void { current.openOnChosenChannel = value; store(); }
export function setTextSizePercent(value: number): void { if (TEXT_SIZES.indexOf(value) >= 0) { current.textSizePercent = value; store(); } }
export function setProgrammeInList(value: boolean): void { current.programmeInList = value; store(); }
export function setTidyNames(value: boolean): void { current.tidyNames = value; store(); }
export function setViewerSwitching(value: boolean): void { current.viewerSwitching = value; store(); }
export function setHiddenLanguages(value: string[]): void { current.hiddenLanguages = value; store(); }
export function setGridOrder(value: GridOrder): void { current.gridOrder = value; store(); }

// ---- words and checks (ui/Accounts.kt, AppViewModel.defaultName / sameLink) ----

/** Whether a saved playlist is an account with a provider, signed in to with a user name and password. */
export function isAccountLink(url: string, type: string): boolean {
  return type !== 'file' && loginFromLink(url) !== null;
}

/** Why [link] cannot be a playlist at all, said at once rather than after trying to open it; null when it can. */
export function linkProblem(link: string): string | null {
  var web = /^https?:\/\//i.test(link);
  return web ? null : 'That is not a playlist link: a playlist link starts with http:// or https://.';
}

function sameAccount(a: XtreamLogin, b: XtreamLogin): boolean {
  var sa = a.server.segments.filter(function (s) { return s !== ''; }).join('/');
  var sb = b.server.segments.filter(function (s) { return s !== ''; }).join('/');
  return a.server.scheme === b.server.scheme && a.server.host === b.server.host && a.server.port === b.server.port &&
    sa === sb && a.username === b.username;
}

/** Whether [playlist] is [link] already: the same link, or the same account however its link is written. */
export function sameLink(playlist: SavedPlaylist, link: string, type: string): boolean {
  if (playlist.url === link) return true;
  if (playlist.type === 'file' || type === 'file') return false;
  var saved = loginFromLink(playlist.url);
  var other = loginFromLink(link);
  return !!saved && !!other && sameAccount(saved, other);
}

/** The provider's address ("provider.tv"), which tells playlists apart better than a number. */
export function defaultName(link: string, saved: SavedPlaylist[]): string {
  var url = parseHttpUrl(link);
  var host = url && url.host ? url.host.replace(/^www\./, '') : '';
  var base = host || DEFAULT_PLAYLIST_NAME;
  var taken = function (name: string): boolean {
    for (var i = 0; i < saved.length; i++) if (saved[i].name === name) return true;
    return false;
  };
  if (!taken(base)) return base;
  var n = 2;
  while (taken(base + ' (' + n + ')')) n++;
  return base + ' (' + n + ')';
}

// ---- the single provider of earlier versions ----

/**
 * Once, on the first start with this store: the provider set in Setup becomes the first saved
 * playlist, in use, so nothing is set up again and TV starts on the same channel. Run after the
 * packaged config.local.json has been read, so that a first install with one starts on its provider.
 * Returns what it did, for the log (never the link).
 */
export function migrateSingleProvider(): string {
  if (hasStore()) return 'playlists: saved';
  current = empty();
  var s = settings();
  var login = xtreamLogin() || accountInLink();
  var url = login ? linkOf(login) : s.m3uUrl.trim();
  if (!url) {
    store();
    return 'playlists: none yet';
  }
  var playlist: SavedPlaylist = {
    id: newPlaylistId(), name: defaultName(url, []), url: url, type: 'url', favorites: [],
    lastChannelStableId: null, guideUrl: '', account: null, startChannelStableId: null
  };
  current.playlists = [playlist];
  current.activePlaylistId = playlist.id;
  current.legacyLastChannelKey = s.lastChannelKey || null;
  store();
  return 'playlists: the provider set in Setup became the first saved playlist';
}

/**
 * The last channel as the single-provider app kept it, once: the caller finds its channel in the
 * first list loaded and keeps it as the playlist's last channel.
 */
export function takeLegacyLastChannel(): string | null {
  var key = current.legacyLastChannelKey;
  if (key === null) return null;
  current.legacyLastChannelKey = null;
  store();
  return key;
}

/**
 * The developer build's Setup still sets one provider, for the probe's tests: when it names another
 * one than the playlist in use, that provider's saved playlist is put in use, saved first if it is
 * new. TV then loads it. Never called in the viewer build, which has no Setup.
 */
export function useSetupProvider(): void {
  var s = settings();
  var login = xtreamLogin() || accountInLink();
  var url = login ? linkOf(login) : s.m3uUrl.trim();
  if (!url) return;
  var active = activePlaylist();
  if (active && sameLink(active, url, 'url')) return;
  for (var i = 0; i < current.playlists.length; i++) {
    if (sameLink(current.playlists[i], url, 'url')) {
      setActivePlaylist(current.playlists[i].id);
      return;
    }
  }
  addPlaylist({
    id: newPlaylistId(), name: defaultName(url, current.playlists), url: url, type: 'url', favorites: [],
    lastChannelStableId: null, guideUrl: '', account: null, startChannelStableId: null
  }, true);
}

/** For tests: read the store again from localStorage. */
export function reloadForTests(): void {
  current = read();
  registerSecrets();
}

registerSecrets();
