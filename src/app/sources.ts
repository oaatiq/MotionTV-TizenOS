// Loading the channels to watch, from an M3U link or an Xtream account, the way Android MotionTV
// does it (XtreamClient.playlist): sign in, then the live categories and streams; a panel without a
// player interface, or one that lists no channels, is read through its get.php instead.
//
// Every request goes out as XHR first. Should XHR be refused (status 0) and the TV have the Download
// API, the same address is tried through it, and the record says which way worked.
//
// Watch starts from the list saved on the TV when there is one (channelCache), and fetches a newer
// one in the background only once the saved one is an hour old, after a random wait: a million TVs
// switched on at eight o'clock must not all ask the provider at the same second. An M3U is read in
// short slices, so that the remote keeps working while a long playlist is read.

import { parseM3uSliced, M3uEntry } from '../core/m3u';
import { safeTarget } from '../core/redact';
import { fingerprint } from '../core/recovery';
import {
  XtreamLogin, apiUrl, linkOf, readSignIn, readLiveChannels, streamExtension, describeProblem, refusalHint,
  describeAccount, isFilmOrEpisode, serverLabel
} from '../core/xtream';
import { request, HttpResult } from '../platform/http';
import { now } from '../platform/clock';
import { settings, xtreamLogin, accountInLink } from './settings';
import * as saved from './channelCache';
import * as records from './records';

export interface Channel {
  number: number;
  name: string;
  group: string | null;
  entry: M3uEntry;
  key: string;
}

export interface LoadResult {
  ok: boolean;
  channels: Channel[];
  /** For a person: what was loaded, or why not. */
  message: string;
  /** True when the channels are the list saved on the TV. */
  saved?: boolean;
}

/** A saved list younger than this is used as it is; an older one is refreshed in the background. */
var REFRESH_AFTER_MS = 60 * 60 * 1000;
/** The background refresh waits between these two, at random. */
var REFRESH_WAIT_MIN_MS = 5000;
var REFRESH_WAIT_MAX_MS = 20000;
/** Reading a playlist yields to the screen this often. */
var PARSE_SLICE_MS = 12;

interface Fetched {
  status: number;
  body: string;
  method: string;
  ms: number;
  result: HttpResult;
}

var TIMEOUT_MS = 60000;

function fetchText(url: string): Promise<Fetched> {
  var started = now();
  return request('xhr', { url: url, timeoutMs: TIMEOUT_MS }).then(function (r) {
    if (r.status !== 0 || r.timedOut) return done(r);
    return request('download', { url: url, timeoutMs: TIMEOUT_MS }).then(function (d) {
      records.info('XHR gave no answer; Download API tried', { target: safeTarget(url), xhrError: r.error, download: d.available ? d.error || 'ok' : 'not available' });
      return d.available && d.status ? done(d) : done(r);
    });
  });
  function done(r: HttpResult): Fetched {
    return { status: r.status, body: r.body || '', method: r.method, ms: now() - started, result: r };
  }
}

function channelsOf(entries: M3uEntry[]): Channel[] {
  var out: Channel[] = [];
  for (var i = 0; i < entries.length; i++) {
    out.push({ number: i + 1, name: entries[i].name, group: entries[i].group, entry: entries[i], key: entries[i].name + '#' + (entries[i].group || '') });
  }
  return out;
}

function failure(message: string, data: any): LoadResult {
  records.addRaw({ kind: 'load', ok: false, message: message, data: data });
  records.error('Channels not loaded: ' + message, data);
  return { ok: false, channels: [], message: message };
}

function success(entries: M3uEntry[], message: string, data: any): LoadResult {
  data.channels = entries.length;
  records.addRaw({ kind: 'load', ok: true, message: message, data: data });
  records.info('Channels loaded: ' + message, data);
  return { ok: true, channels: channelsOf(entries), message: message };
}

function describeFetch(f: Fetched): string {
  return f.status ? 'HTTP ' + f.status : f.result.error || 'no answer';
}

var SCREENS_KEY = 'motiontv.poc.screens';

/**
 * Whether the provider lets this TV open a second connection, to load the next channel in advance: an
 * M3U link does; an Xtream account only when its last sign-in allowed two screens or more, with one
 * free beside this TV's. Unknown (no sign-in yet, a saved list) counts as no: on most Xtream accounts
 * a second connection would cut off the channel on screen, or be refused.
 */
export function secondConnectionAllowed(): boolean {
  if (!(xtreamLogin() || accountInLink())) return true;
  try {
    var screens = JSON.parse(window.localStorage.getItem(SCREENS_KEY) || '{}');
    var known = screens[sourceKey() || ''];
    return !!known && known.max >= 2 && known.max - (known.active || 0) >= 2;
  } catch (e) {
    return false;
  }
}

/** Keeps what the account's sign-in said about its screens, for secondConnectionAllowed. */
function keepScreens(max: number | null, active: number | null): void {
  var key = sourceKey();
  if (!key) return;
  try {
    // Only the provider set now matters.
    var screens: any = {};
    screens[key] = { max: max, active: active };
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
  var login = xtreamLogin() || accountInLink();
  var source = sourceKey();
  if (!login || !source) { done(null); return; }
  var t = now();
  var last = lastRefusalCheck;
  if (last && last.source === source && t - last.at < REFUSAL_CHECK_GAP_MS) { done(last.hint); return; }
  var check = { source: source, at: t, hint: null as string | null };
  lastRefusalCheck = check;
  request('xhr', { url: apiUrl(login), timeoutMs: 15000 }).then(function (r) {
    var signIn = r.status ? readSignIn(r.status, r.body || '', Date.now()) : null;
    check.hint = signIn ? refusalHint(signIn) : null;
    if (signIn && signIn.kind === 'accepted') keepScreens(signIn.account.maxConnections, signIn.account.activeConnections);
    records.info('Account signed in to again after a refusal', {
      server: serverLabel(login as XtreamLogin), answer: signIn ? signIn.kind : r.error || 'no answer',
      account: signIn && signIn.kind === 'accepted' ? describeAccount(signIn.account) : undefined
    });
    done(check.hint);
  });
}

/** Downloads and reads the provider's channels now. Never fails: a failure is a result that says why. */
export function loadChannels(onStep: (text: string) => void): Promise<LoadResult> {
  var s = settings();
  var login = xtreamLogin() || accountInLink();
  var loading: Promise<LoadResult>;
  try {
    if (login) loading = loadAccount(login, onStep);
    else if (!s.m3uUrl) return Promise.resolve({ ok: false, channels: [], message: 'No provider set: open Setup.' });
    else loading = loadM3u(s.m3uUrl, onStep, null);
  } catch (e) {
    loading = Promise.reject(e);
  }
  return loading.then(null, function (e: any) {
    return failure('unexpected error (' + String(e && e.message ? e.message : e) + ')', {
      stack: e && e.stack ? String(e.stack).slice(0, 600) : null
    });
  });
}

/** What the saved list is keyed by: the provider settings, fingerprinted. Null when none is set. */
function sourceKey(): string | null {
  var s = settings();
  var login = xtreamLogin() || accountInLink();
  if (login) return fingerprint('xtream\n' + apiUrl(login) + '\n' + s.xtreamFormat);
  return s.m3uUrl ? fingerprint('m3u\n' + s.m3uUrl) : null;
}

/** Whether a provider is set (Android: a playlist in use), whether or not its channels have loaded. */
export function hasSource(): boolean {
  return sourceKey() !== null;
}

function keep(source: string, result: LoadResult): void {
  if (!result.ok) return;
  var entries: M3uEntry[] = [];
  for (var i = 0; i < result.channels.length; i++) entries.push(result.channels[i].entry);
  saved.save({ source: source, savedAt: Date.now(), message: result.message, entries: entries }).then(function (ok) {
    if (!ok) records.warn('Channel list not saved on the TV: it will be downloaded again next time');
  });
}

function ageText(ms: number): string {
  var min = Math.round(ms / 60000);
  if (min < 1) return 'just now';
  if (min < 90) return min + ' min ago';
  var hours = Math.round(min / 60);
  return hours < 36 ? hours + ' h ago' : Math.round(hours / 24) + ' days ago';
}

/**
 * The channels for Watch: the list saved on the TV at once when there is one, else downloaded now.
 * A saved list over an hour old is refreshed in the background after a random wait, and
 * [onFresh] hears of the new list (never of a failed refresh: the saved list simply stays).
 */
export function loadForWatch(onStep: (text: string) => void, onFresh: (result: LoadResult) => void): Promise<LoadResult> {
  var source = sourceKey();
  if (!source) return loadChannels(onStep);
  var key = source;
  return saved.readSaved(key).then(function (list) {
    if (!list || !list.entries.length) {
      return loadChannels(onStep).then(function (result) {
        keep(key, result);
        return result;
      });
    }
    var age = Date.now() - list.savedAt;
    records.info('Channels from the list saved on the TV', { channels: list.entries.length, ageMin: Math.round(age / 60000) });
    if (age < 0 || age >= REFRESH_AFTER_MS) {
      var wait = REFRESH_WAIT_MIN_MS + Math.round(Math.random() * (REFRESH_WAIT_MAX_MS - REFRESH_WAIT_MIN_MS));
      setTimeout(function () {
        if (sourceKey() !== key) return; // the provider changed meanwhile
        loadChannels(function () { /* in the background: nothing to show */ }).then(function (fresh) {
          if (!fresh.ok) {
            records.warn('Background refresh failed: the saved list stays', { message: fresh.message });
            return;
          }
          if (sourceKey() !== key) return;
          keep(key, fresh);
          onFresh(fresh);
        });
      }, wait);
    }
    return {
      ok: true, channels: channelsOf(list.entries), saved: true,
      message: list.entries.length + ' channels (saved ' + ageText(age) + ')'
    } as LoadResult;
  }, function () {
    return loadChannels(onStep);
  });
}

function loadM3u(url: string, onStep: (text: string) => void, login: XtreamLogin | null): Promise<LoadResult> {
  onStep('Downloading the playlist…');
  return fetchText(url).then(function (f) {
    var data: any = { source: login ? 'get.php' : 'm3u', target: safeTarget(url), method: f.method, downloadMs: Math.round(f.ms), length: f.body.length };
    if (f.status < 200 || f.status > 299) return failure('playlist not downloaded (' + describeFetch(f) + ')', data);
    var kb = Math.round(f.body.length / 1024);
    onStep('Reading ' + kb + ' kB of playlist…');
    var parseStart = now();
    var keepEntry = login ? function (e: M3uEntry) { return !isFilmOrEpisode(e.url, login.username); } : undefined;
    var schedule = function (next: () => void): void { setTimeout(next, 0); };
    return parseM3uSliced(f.body, keepEntry, PARSE_SLICE_MS, now, schedule, function (fraction) {
      onStep('Reading ' + kb + ' kB of playlist… ' + Math.round(fraction * 100) + '%');
    }).then(function (playlist) {
      data.parseMs = Math.round(now() - parseStart);
      if (playlist.entries.length === 0) return failure(login ? 'no live channels' : 'the playlist lists no channels', data);
      return success(playlist.entries, playlist.entries.length + ' channels from the ' + (login ? "account's get.php" : 'M3U link'), data);
    });
  });
}

function loadAccount(login: XtreamLogin, onStep: (text: string) => void): Promise<LoadResult> {
  var s = settings();
  var data: any = { source: 'xtream', server: serverLabel(login) };
  onStep('Signing in to ' + serverLabel(login) + '…');
  return fetchText(apiUrl(login)).then(function (f) {
    data.signInMs = Math.round(f.ms);
    data.signInMethod = f.method;
    if (f.status === 0) return failure('no answer the app could read (' + describeFetch(f) + ')', data);
    var signIn = readSignIn(f.status, f.body, Date.now());
    if (signIn.kind === 'refused') return failure(describeProblem(signIn.problem), data);
    if (signIn.kind !== 'accepted') {
      data.noInterface = signIn.kind === 'no-interface' ? signIn.reason : signIn.kind;
      return loadM3u(linkOf(login), onStep, login);
    }
    data.account = describeAccount(signIn.account);
    keepScreens(signIn.account.maxConnections, signIn.account.activeConnections);
    data.outputs = signIn.account.outputs;
    var extension = s.xtreamFormat === 'auto' ? streamExtension(login.output, signIn.account.outputs) : s.xtreamFormat;
    data.format = extension + (s.xtreamFormat === 'auto' ? ' (chosen as on Android)' : ' (forced in Setup)');
    onStep('Reading the categories…');
    return fetchText(apiUrl(login, 'get_live_categories')).then(function (c) {
      data.categoriesMs = Math.round(c.ms);
      onStep('Downloading the channel list…');
      return fetchText(apiUrl(login, 'get_live_streams')).then(function (st) {
        data.streamsMs = Math.round(st.ms);
        data.streamsLength = st.body.length;
        var parseStart = now();
        var live = readLiveChannels(c.status, c.body, st.status, st.body, login, extension);
        data.parseMs = Math.round(now() - parseStart);
        if (live.kind === 'no-interface') {
          data.noInterface = live.reason;
          if (c.status === 0 || st.status === 0) return failure('no answer the app could read (' + describeFetch(c.status === 0 ? c : st) + ')', data);
          return loadM3u(linkOf(login), onStep, login);
        }
        if (live.listed === 0) return loadM3u(linkOf(login), onStep, login);
        if (live.entries.length === 0) return failure('only adult channels', data);
        return success(live.entries, live.entries.length + ' channels (' + data.account + ', ' + extension + ')', data);
      });
    });
  });
}
