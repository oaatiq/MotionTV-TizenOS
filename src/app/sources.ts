// Loading a saved playlist's channels, the way Android MotionTV does it (ChannelRepository,
// PlaylistFetcher, XtreamClient.playlist): a link is downloaded and read; an account's link (a
// panel's get.php) signs in, then reads the live categories and streams, and a panel without a player
// interface, or one that lists no channels, is read through its get.php instead.
//
// The channels are numbered as Android numbers them (core/lineup): each keeps its identity and number
// across refreshes, so favorites and the last channel follow the right channel.
//
// Every request goes out as XHR first. Should XHR be refused (status 0) and the TV have the Download
// API, the same address is tried through it, and the record says which way worked.
//
// TV starts from the list saved on the TV when there is one (channelCache), and fetches a newer one
// in the background once the saved one is older than the playlist refresh (12 h, as Android), after
// a random wait: a million TVs switched on at eight o'clock must not all ask the provider at the same
// second. An M3U is read in short slices, so that the remote keeps working while a long playlist is
// read.

import { parseM3uSliced, M3uEntry } from '../core/m3u';
import { safeTarget } from '../core/redact';
import { merge, sortedByNumber, LineupChannel } from '../core/lineup';
import {
  XtreamLogin, XtreamAccount, AccountProblem, apiUrl, linkOf, guideUrlOf, loginFromLink, readSignIn, readLiveChannels, streamExtension,
  describeProblem as accountWords, refusalHint, describeAccount, isFilmOrEpisode, serverLabel
} from '../core/xtream';
import { request, HttpResult } from '../platform/http';
import { now } from '../platform/clock';
import { settings } from './settings';
import { SavedPlaylist, AccountNote, activePlaylist, isConfigured, noteAccount, refreshIntervalHours } from './playlists';
import { LoadFailure, channelsText } from './words';
import * as saved from './channelCache';
import * as records from './records';
import { whenQuiet, quiet } from './quiet';

export interface Channel {
  /** The channel's identity in its playlist (core/lineup): favorites and the last channel are kept by it. */
  stableId: string;
  /** The same as stableId: what the screens and the player key a channel by. */
  key: string;
  number: number;
  name: string;
  group: string | null;
  entry: M3uEntry;
}

export interface LoadResult {
  ok: boolean;
  /** By number. */
  channels: Channel[];
  /** For the log and the developer build: what was loaded, or why not. */
  message: string;
  /** True when the channels are the list saved on the TV. */
  saved?: boolean;
  /** The saved playlist the channels are from. */
  playlistId: string | null;
  failure: LoadFailure | null;
  /** For an account: how the provider described it, when it did. */
  account: XtreamAccount | null;
  guideUrls: string[];
}

/** A fetched playlist: its entries, or why there are none (PlaylistFetcher's FetchResult). */
interface Fetched {
  entries: M3uEntry[] | null;
  guideUrls: string[];
  account: XtreamAccount | null;
  /** What the provider said that stops the account, for its note. */
  problem: AccountProblem | null;
  failure: LoadFailure | null;
  message: string;
}

/** The background refresh waits between these two, at random. */
var REFRESH_WAIT_MIN_MS = 5000;
var REFRESH_WAIT_MAX_MS = 20000;
/** Reading a playlist yields to the screen this often. */
var PARSE_SLICE_MS = 12;

interface Answer {
  status: number;
  body: string;
  method: string;
  ms: number;
  result: HttpResult;
}

var TIMEOUT_MS = 60000;

function fetchText(url: string): Promise<Answer> {
  var started = now();
  return request('xhr', { url: url, timeoutMs: TIMEOUT_MS }).then(function (r) {
    if (r.status !== 0 || r.timedOut) return done(r);
    return request('download', { url: url, timeoutMs: TIMEOUT_MS }).then(function (d) {
      records.info('XHR gave no answer; Download API tried', { target: safeTarget(url), xhrError: r.error, download: d.available ? d.error || 'ok' : 'not available' });
      return d.available && d.status ? done(d) : done(r);
    });
  });
  function done(r: HttpResult): Answer {
    return { status: r.status, body: r.body || '', method: r.method, ms: now() - started, result: r };
  }
}

function describeFetch(f: Answer): string {
  return f.status ? 'HTTP ' + f.status : f.result.error || 'no answer';
}

function failed(reason: string, data: any, extra: { httpCode?: number | null; noChannels?: boolean; account?: AccountProblem | null }): Fetched {
  records.addRaw({ kind: 'load', ok: false, message: reason, data: data });
  records.error('Channels not loaded: ' + reason, data);
  var failure: LoadFailure = {
    reason: reason, keptExisting: false, tooLarge: false,
    httpCode: extra.httpCode !== undefined ? extra.httpCode : null,
    noChannels: !!extra.noChannels,
    account: extra.account || null
  };
  return { entries: null, guideUrls: [], account: null, problem: failure.account, failure: failure, message: reason };
}

function fetched(entries: M3uEntry[], guideUrls: string[], account: XtreamAccount | null, message: string, data: any): Fetched {
  data.channels = entries.length;
  records.addRaw({ kind: 'load', ok: true, message: message, data: data });
  records.info('Channels loaded: ' + message, data);
  return { entries: entries, guideUrls: guideUrls, account: account, problem: null, failure: null, message: message };
}

// ---- screens an account allows, for loading the next channel in advance ----

var SCREENS_KEY = 'motiontv.poc.screens';

/** The account of the playlist in use, or null for a plain link. */
function activeLogin(): XtreamLogin | null {
  var p = activePlaylist();
  return p ? loginFromLink(p.url) : null;
}

/** The provider's connections this TV surely holds now (Playback.ownConnections); boot sets it. */
var ownConnections: () => number = function () { return 0; };

export function countOwnConnections(count: () => number): void {
  ownConnections = count;
}

/** The same, never failing; the smaller of [before] and now, for a sign-in that took a while. */
function ownNow(before?: number): number {
  var n = 0;
  try { n = Math.max(0, ownConnections() || 0); } catch (e) { n = 0; }
  return before === undefined ? n : Math.min(before, n);
}

/**
 * Whether the provider lets this TV open a second connection, to load the next channel in advance: an
 * M3U link does; an Xtream account only when its last sign-in allowed two screens or more, two of them
 * free of other devices. The account's count of connections in use includes this TV's own when it
 * signed in while a channel played (a background refresh, every 12 h): those are not counted against
 * it, else one sign-in while watching would turn preloading off for good. Unknown (no sign-in yet, a
 * saved list) counts as no: on most Xtream accounts a second connection would cut off the channel on
 * screen, or be refused.
 */
export function secondConnectionAllowed(): boolean {
  if (!activeLogin()) return true;
  try {
    var screens = JSON.parse(window.localStorage.getItem(SCREENS_KEY) || '{}');
    var p = activePlaylist();
    var known = screens[p ? p.id : ''];
    if (!known || !(known.max >= 2)) return false;
    var others = Math.max(0, (known.active || 0) - (known.own || 0));
    return known.max - others >= 2;
  } catch (e) {
    return false;
  }
}

/**
 * Keeps what the account's sign-in said about its screens, and how many of the connections in use were
 * this TV's then ([own]), for secondConnectionAllowed.
 */
function keepScreens(playlistId: string, max: number | null, active: number | null, own: number): void {
  try {
    // Only the playlist in use matters.
    var screens: any = {};
    screens[playlistId] = { max: max, active: active, own: own };
    window.localStorage.setItem(SCREENS_KEY, JSON.stringify(screens));
  } catch (e) { /* unknown: no second connection */ }
}

/** How often a refusal has the account's sign-in done again (Android MotionTV PLAYLIST_RELOAD_MIN_GAP_MS). */
var REFUSAL_CHECK_GAP_MS = 30 * 60 * 1000;
var lastRefusalCheck: { source: string; at: number; hint: string | null } | null = null;

/**
 * Why the provider refuses channels, by the account's sign-in done again now (Android MotionTV signs in
 * again by reloading the playlist): at most once every 30 min, the last answer standing meanwhile. Null
 * for an M3U link, which has no account to ask, and when the sign-in says nothing more.
 */
export function explainRefusal(done: (hint: string | null) => void): void {
  var login = activeLogin();
  var p = activePlaylist();
  if (!login || !p) { done(null); return; }
  var source = p.id;
  var t = now();
  var last = lastRefusalCheck;
  if (last && last.source === source && t - last.at < REFUSAL_CHECK_GAP_MS) { done(last.hint); return; }
  var check = { source: source, at: t, hint: null as string | null };
  lastRefusalCheck = check;
  var account = login;
  var ownBefore = ownNow();
  request('xhr', { url: apiUrl(account), timeoutMs: 15000 }).then(function (r) {
    var signIn = r.status ? readSignIn(r.status, r.body || '', Date.now()) : null;
    check.hint = signIn ? refusalHint(signIn) : null;
    if (signIn && signIn.kind === 'accepted') keepScreens(source, signIn.account.maxConnections, signIn.account.activeConnections, ownNow(ownBefore));
    if (signIn) note(source, noteOf(signIn.kind === 'accepted' ? signIn.account : null, signIn.kind === 'refused' ? signIn.problem : null));
    records.info('Account signed in to again after a refusal', {
      server: serverLabel(account), answer: signIn ? signIn.kind : r.error || 'no answer',
      account: signIn && signIn.kind === 'accepted' ? describeAccount(signIn.account) : undefined
    });
    done(check.hint);
  });
}

// ---- the account's note (AccountNote.of) ----

export function noteOf(account: XtreamAccount | null, problem: AccountProblem | null): AccountNote | null {
  var t = Date.now();
  if (account) return { checkedAtMs: t, endsAtMs: account.expiresAtMs, problem: null };
  if (!problem) return null;
  if (problem.kind === 'wrong-login') return { checkedAtMs: t, endsAtMs: null, problem: 'wrong_login' };
  if (problem.kind === 'ended') return { checkedAtMs: t, endsAtMs: problem.endedAtMs, problem: 'ended' };
  if (problem.kind === 'stopped') return { checkedAtMs: t, endsAtMs: null, problem: 'stopped' };
  return null; // unreachable, no live channels: nothing new about the subscription
}

function note(playlistId: string, n: AccountNote | null): void {
  if (n) noteAccount(playlistId, n);
}

// ---- fetching ----

/** Downloads and reads [url]: an account's link as an account, any other as an M3U. Never fails. */
function fetchSource(url: string, onStep: (text: string) => void): Promise<Fetched> {
  var login = loginFromLink(url);
  var loading: Promise<Fetched>;
  try {
    loading = login ? loadAccount(login, onStep) : loadM3u(url, onStep, null);
  } catch (e) {
    loading = Promise.reject(e);
  }
  return loading.then(null, function (e: any) {
    return failed('unexpected error (' + String(e && e.message ? e.message : e) + ')', {
      stack: e && e.stack ? String(e.stack).slice(0, 600) : null
    }, {});
  });
}

function loadM3u(url: string, onStep: (text: string) => void, login: XtreamLogin | null): Promise<Fetched> {
  onStep('Connecting to the provider…');
  return fetchText(url).then(function (f) {
    var data: any = { source: login ? 'get.php' : 'm3u', target: safeTarget(url), method: f.method, downloadMs: Math.round(f.ms), length: f.body.length };
    if (f.status < 200 || f.status > 299) {
      return failed('playlist not downloaded (' + describeFetch(f) + ')', data, { httpCode: f.status ? f.status : null });
    }
    onStep('Loading channels…');
    var parseStart = now();
    var keepEntry = login ? function (e: M3uEntry) { return !isFilmOrEpisode(e.url, login.username); } : undefined;
    // Between slices, the screen and the remote; and a channel that is starting comes first (quiet.ts).
    var schedule = function (next: () => void): void { setTimeout(function () { whenQuiet(next); }, 0); };
    return parseM3uSliced(f.body, keepEntry, PARSE_SLICE_MS, now, schedule, function () {
      onStep('Loading channels…');
    }).then(function (playlist) {
      data.parseMs = Math.round(now() - parseStart);
      if (playlist.entries.length === 0) return failed(login ? 'no live channels' : 'the playlist lists no channels', data, { noChannels: true });
      // An account's own guide, when its get.php names none (XtreamClient.fromM3u).
      var guides = login && !playlist.guideUrls.length ? [guideUrlOf(login)] : playlist.guideUrls;
      return fetched(playlist.entries, guides, null, channelsText(playlist.entries.length) + ' from the ' + (login ? "account's get.php" : 'M3U link'), data);
    });
  });
}

function loadAccount(login: XtreamLogin, onStep: (text: string) => void): Promise<Fetched> {
  var s = settings();
  var data: any = { source: 'xtream', server: serverLabel(login) };
  onStep('Signing in…');
  return fetchText(apiUrl(login)).then(function (f) {
    data.signInMs = Math.round(f.ms);
    data.signInMethod = f.method;
    if (f.status === 0) return failed('no answer the app could read (' + describeFetch(f) + ')', data, { account: { kind: 'unreachable' } });
    var signIn = readSignIn(f.status, f.body, Date.now());
    if (signIn.kind === 'refused') return failed(accountWords(signIn.problem), data, { account: signIn.problem });
    if (signIn.kind !== 'accepted') {
      data.noInterface = signIn.kind === 'no-interface' ? signIn.reason : signIn.kind;
      return loadM3u(linkOf(login), onStep, login);
    }
    var account = signIn.account;
    data.account = describeAccount(account);
    data.outputs = account.outputs;
    var extension = s.xtreamFormat === 'auto' ? streamExtension(login.output, account.outputs) : s.xtreamFormat;
    data.format = extension + (s.xtreamFormat === 'auto' ? ' (chosen as on Android)' : ' (forced in Setup)');
    onStep('Getting the categories…');
    return fetchText(apiUrl(login, 'get_live_categories')).then(function (c) {
      data.categoriesMs = Math.round(c.ms);
      onStep('Loading channels…');
      return fetchText(apiUrl(login, 'get_live_streams')).then(function (st) {
        // Read in one piece (JSON): not while a channel starts.
        return quiet().then(function () { return st; });
      }).then(function (st) {
        data.streamsMs = Math.round(st.ms);
        data.streamsLength = st.body.length;
        var parseStart = now();
        var live = readLiveChannels(c.status, c.body, st.status, st.body, login, extension);
        data.parseMs = Math.round(now() - parseStart);
        if (live.kind === 'no-interface') {
          data.noInterface = live.reason;
          if (c.status === 0 || st.status === 0) {
            return failed('no answer the app could read (' + describeFetch(c.status === 0 ? c : st) + ')', data, {});
          }
          return withAccount(loadM3u(linkOf(login), onStep, login), account);
        }
        if (live.listed === 0) return withAccount(loadM3u(linkOf(login), onStep, login), account);
        if (live.entries.length === 0) return failed('only adult channels', data, { noChannels: true });
        // The account's guide, as XtreamClient lists it when the panel's answer names none.
        return fetched(live.entries, [guideUrlOf(login)], account, channelsText(live.entries.length) + ' (' + data.account + ', ' + extension + ')', data);
      });
    });
  });
}

/** A get.php read after a sign-in that worked: what the sign-in said about the account stays. */
function withAccount(loading: Promise<Fetched>, account: XtreamAccount): Promise<Fetched> {
  return loading.then(function (f) {
    if (f.entries) f.account = account;
    return f;
  });
}

// ---- loading a saved playlist (ChannelRepository) ----

function toChannel(c: LineupChannel): Channel {
  return { stableId: c.stableId, key: c.stableId, number: c.number, name: c.entry.name, group: c.entry.group, entry: c.entry };
}

/** When each playlist's channels were last loaded, by playlist id (UiState.lastUpdatedMs). */
var loadedAt: { [playlistId: string]: number } = {};

/** The programme guides each playlist names (its #EXTM3U line, or an account's xmltv.php), by id. */
var namedGuides: { [playlistId: string]: string[] } = {};

/** The guides [playlistId]'s channels named when last loaded (ChannelRepository.guideUrls). */
export function guideUrlsOf(playlistId: string): string[] {
  return namedGuides[playlistId] || [];
}

/** When [playlistId]'s channels were last loaded, downloaded or from the TV's saved list; 0 if not. */
export function updatedAt(playlistId: string): number {
  return loadedAt[playlistId] || 0;
}

/**
 * The newest channel list not yet written to the TV's one saved slot, and whether a write of a list is
 * waiting or under way. Lists are written one at a time, the newest last: a list kept while an older
 * one waits for a channel to start replaces it, so an older list never overwrites a newer one.
 */
var listToSave: saved.SavedList | null = null;
var writingList = false;

function keep(playlist: SavedPlaylist, channels: Channel[], guideUrls: string[], message: string, saveIf?: () => boolean): void {
  var at = Date.now();
  loadedAt[playlist.id] = at;
  namedGuides[playlist.id] = guideUrls;
  // A background refresh that ends after another playlist came into use: its list is not the one to keep.
  if (saveIf && !saveIf()) return;
  var entries: M3uEntry[] = [];
  var ids: string[] = [];
  var numbers: number[] = [];
  for (var i = 0; i < channels.length; i++) {
    entries.push(channels[i].entry);
    ids.push(channels[i].stableId);
    numbers.push(channels[i].number);
  }
  listToSave = { source: playlist.id, savedAt: at, message: message, entries: entries, stableIds: ids, numbers: numbers, guideUrls: guideUrls };
  writeNewestList();
}

/** Writes the newest list kept, once no channel is starting (IndexedDB copies it on the page's thread). */
function writeNewestList(): void {
  if (writingList) return; // the write waiting or under way takes, or is followed by, the newest list
  writingList = true;
  quiet().then(function () {
    var list = listToSave;
    listToSave = null;
    return list ? saved.save(list) : true;
  }).then(null, function () { return false; }).then(function (ok) {
    writingList = false;
    if (!ok) records.warn('Channel list not saved on the TV: it will be downloaded again next time');
    if (listToSave) writeNewestList();
  });
}

export interface LoadOptions {
  /** The channels loaded before, which a refresh keeps the numbers of; [] numbers afresh. */
  old: Channel[];
  /** A new link: a list that is mostly another one is numbered afresh anyway. */
  renumberIfMostlyNew?: boolean;
  /** Whether channels are on screen now: a failure then keeps them (Failed.keptExisting). */
  loadedNow: boolean;
  onStep: (text: string) => void;
  /** Whether the list loaded is still the one to save on the TV when it comes: false for a stale refresh. */
  saveIf?: () => boolean;
}

/**
 * Fetches [playlist] and numbers its channels against [options.old]; saves them on the TV. Never fails:
 * a failure is a result that says why. Also notes what the provider said about an account.
 */
export function loadPlaylist(playlist: SavedPlaylist, options: LoadOptions): Promise<LoadResult> {
  var ownBefore = ownNow();
  return fetchSource(playlist.url, options.onStep).then(function (f) {
    if (f.account) {
      keepScreens(playlist.id, f.account.maxConnections, f.account.activeConnections, ownNow(ownBefore));
      note(playlist.id, noteOf(f.account, null));
    } else if (f.problem) {
      note(playlist.id, noteOf(null, f.problem));
    }
    if (!f.entries) {
      var failure = f.failure as LoadFailure;
      failure.keptExisting = options.loadedNow;
      return { ok: false, channels: [], message: f.message, playlistId: playlist.id, failure: failure, account: null, guideUrls: [] } as LoadResult;
    }
    options.onStep('Putting the channels in order…');
    var lineup = merge(options.old, f.entries, !!options.renumberIfMostlyNew);
    var channels = sortedByNumber(lineup).map(toChannel);
    keep(playlist, channels, f.guideUrls, f.message, options.saveIf);
    return { ok: true, channels: channels, message: f.message, playlistId: playlist.id, failure: null, account: f.account, guideUrls: f.guideUrls } as LoadResult;
  });
}

export interface CheckResult {
  ok: boolean;
  count: number;
  failure: LoadFailure | null;
  account: XtreamAccount | null;
  problem: AccountProblem | null;
}

/** Fetches [url] to see that it loads, and how many channels it holds, without using it. */
export function checkLink(url: string, onStep: (text: string) => void): Promise<CheckResult> {
  return fetchSource(url, onStep).then(function (f) {
    if (!f.entries) return { ok: false, count: 0, failure: f.failure, account: null, problem: f.problem };
    // Counted as the line-up would hold them: duplicates are not channels.
    return { ok: true, count: merge([], f.entries, false).length, failure: null, account: f.account, problem: null };
  });
}

/** Whether a playlist is in use (Android: isConfigured), whether or not its channels have loaded. */
export function hasSource(): boolean {
  return isConfigured();
}

function ageText(ms: number): string {
  var min = Math.round(ms / 60000);
  if (min < 1) return 'just now';
  if (min < 90) return min + ' min ago';
  var hours = Math.round(min / 60);
  return hours < 36 ? hours + ' h ago' : Math.round(hours / 24) + ' days ago';
}

/** The saved channels of [list], or null when it does not hold their identities and numbers. */
function channelsOfSaved(list: saved.SavedList): Channel[] | null {
  var ids = list.stableIds;
  var numbers = list.numbers;
  if (!ids || !numbers || ids.length !== list.entries.length || numbers.length !== list.entries.length) return null;
  var out: LineupChannel[] = [];
  for (var i = 0; i < list.entries.length; i++) out.push({ stableId: ids[i], number: numbers[i], entry: list.entries[i] });
  return sortedByNumber(out).map(toChannel);
}

var refreshTimer: any = null;
var refreshRound = 0;

/** Stops the background refresh planned for the playlist that was in use. */
export function stopBackgroundRefresh(): void {
  clearTimeout(refreshTimer);
  refreshTimer = null;
  refreshRound++;
}

/**
 * Refreshes [playlist] in the background in [delayMs] (plus a random wait), merging into [current]()
 * so the channels keep their numbers, and again every refresh interval after. [onFresh] hears of each
 * new list (never of a failed refresh: the channels there are simply stay).
 */
function refreshLater(playlist: SavedPlaylist, delayMs: number, current: () => Channel[], onFresh: (result: LoadResult) => void): void {
  stopBackgroundRefresh();
  var round = refreshRound;
  var wait = Math.max(0, delayMs) + REFRESH_WAIT_MIN_MS + Math.round(Math.random() * (REFRESH_WAIT_MAX_MS - REFRESH_WAIT_MIN_MS));
  refreshTimer = setTimeout(function () {
    var active = activePlaylist();
    if (round !== refreshRound || !active || active.id !== playlist.id) return; // another playlist meanwhile
    var p = active;
    var stillInUse = function (): boolean {
      var inUse = activePlaylist();
      return round === refreshRound && !!inUse && inUse.id === p.id;
    };
    loadPlaylist(p, { old: current(), loadedNow: true, onStep: function () { /* nothing to show */ }, saveIf: stillInUse }).then(function (fresh) {
      if (round !== refreshRound) return;
      var still = activePlaylist();
      if (!still || still.id !== p.id) return;
      if (!fresh.ok) records.warn('Background refresh failed: the saved list stays', { message: fresh.message });
      else onFresh(fresh);
      refreshLater(still, refreshIntervalHours() * 3600 * 1000, current, onFresh);
    });
  }, wait);
}

/**
 * The channels for TV: the list saved on the TV at once when there is one for the playlist in use,
 * else downloaded now. The saved list is refreshed in the background once it is older than the
 * playlist refresh; [current] gives the channels on screen then, which the refresh keeps the numbers
 * of, and [onFresh] hears of the new list.
 */
export function loadForWatch(onStep: (text: string) => void, onFresh: (result: LoadResult) => void, current: () => Channel[]): Promise<LoadResult> {
  var playlist = activePlaylist();
  stopBackgroundRefresh();
  if (!playlist || !isConfigured()) {
    return Promise.resolve({ ok: false, channels: [], message: 'No playlist yet', playlistId: null, failure: null, account: null, guideUrls: [] } as LoadResult);
  }
  var p = playlist;
  var intervalMs = refreshIntervalHours() * 3600 * 1000;
  function download(): Promise<LoadResult> {
    return loadPlaylist(p, { old: [], loadedNow: false, onStep: onStep }).then(function (result) {
      if (result.ok) refreshLater(p, intervalMs, current, onFresh);
      return result;
    });
  }
  return saved.readSaved(p.id).then(function (list) {
    var channels = list && list.entries.length ? channelsOfSaved(list) : null;
    if (!list || !channels) return download();
    var age = Date.now() - list.savedAt;
    loadedAt[p.id] = list.savedAt;
    namedGuides[p.id] = list.guideUrls || [];
    records.info('Channels from the list saved on the TV', { channels: channels.length, ageMin: Math.round(age / 60000) });
    refreshLater(p, age < 0 ? 0 : intervalMs - age, current, onFresh);
    return {
      ok: true, channels: channels, saved: true, playlistId: p.id, failure: null, account: null,
      guideUrls: list.guideUrls || [],
      message: channelsText(channels.length) + ' (saved ' + ageText(age) + ')'
    } as LoadResult;
  }, function () {
    return download();
  });
}
