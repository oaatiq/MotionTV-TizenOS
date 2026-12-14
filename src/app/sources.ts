// Loading the channels to watch, from an M3U link or an Xtream account, the way Android MotionTV
// does it (XtreamClient.playlist): sign in, then the live categories and streams; a panel without a
// player interface, or one that lists no channels, is read through its get.php instead.
//
// Every request goes out as XHR first. Should XHR be refused (status 0) and the TV have the Download
// API, the same address is tried through it, and the record says which way worked.

import { parseM3u, M3uEntry } from '../core/m3u';
import { safeTarget } from '../core/redact';
import {
  XtreamLogin, apiUrl, linkOf, readSignIn, readLiveChannels, streamExtension, describeProblem,
  describeAccount, isFilmOrEpisode, serverLabel
} from '../core/xtream';
import { request, HttpResult } from '../platform/http';
import { now } from '../platform/clock';
import { settings, xtreamLogin, accountInLink } from './settings';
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
}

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

export function loadChannels(onStep: (text: string) => void): Promise<LoadResult> {
  var s = settings();
  var login = xtreamLogin() || accountInLink();
  if (login) return loadAccount(login, onStep);
  if (!s.m3uUrl) return Promise.resolve({ ok: false, channels: [], message: 'No provider set: open Setup.' });
  return loadM3u(s.m3uUrl, onStep, null);
}

function loadM3u(url: string, onStep: (text: string) => void, login: XtreamLogin | null): Promise<LoadResult> {
  onStep('Downloading the playlist…');
  return fetchText(url).then(function (f) {
    var data: any = { source: login ? 'get.php' : 'm3u', target: safeTarget(url), method: f.method, downloadMs: Math.round(f.ms), length: f.body.length };
    if (f.status < 200 || f.status > 299) return failure('playlist not downloaded (' + describeFetch(f) + ')', data);
    onStep('Reading ' + Math.round(f.body.length / 1024) + ' kB of playlist…');
    var parseStart = now();
    var playlist = parseM3u(f.body, login ? function (e) { return !isFilmOrEpisode(e.url, login.username); } : undefined);
    data.parseMs = Math.round(now() - parseStart);
    if (playlist.entries.length === 0) return failure(login ? 'no live channels' : 'the playlist lists no channels', data);
    return success(playlist.entries, playlist.entries.length + ' channels from the ' + (login ? "account's get.php" : 'M3U link'), data);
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
