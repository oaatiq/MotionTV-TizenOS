// Port of FluxTV's XtreamLogin.kt, XtreamClient.kt (sign-in and live channels) and XtreamJson.kt:
// how an account is typed in or read from a provider's link, the addresses built from it, and how a
// panel's answers are read, leniently, the way panels write them.
//
// The network is not here: the caller fetches and hands over the HTTP status and text, so that the
// same reading runs in Node's tests and on the TV, whichever way the TV manages to fetch.

import { M3uEntry } from './m3u';
import { Programme, cleanTitle } from './xmltv';
import { utf8Text } from './inflate';
import { tvTime } from '../platform/timeFormat';
import {
  HttpUrl, parseHttpUrl, queryParameter, withPath, encodeQueryComponent
} from './url';

export interface XtreamLogin {
  /** The panel's address, with the path it sits under if any. */
  server: HttpUrl;
  username: string;
  password: string;
  /** The stream format the link asks for: "ts", "m3u8", or null. */
  output: string | null;
}

var PANEL_FILES = ['get.php', 'player_api.php'];
var NOT_PART_OF_SERVER = ['get.php', 'player_api.php', 'xmltv.php', 'panel_api.php'];
var STOPPED_STATUSES = ['banned', 'disabled', 'inactive', 'suspended', 'blocked'];

export var SIGN_IN_LIMIT = 1024 * 1024;
export var CATEGORIES_LIMIT = 8 * 1024 * 1024;

/** "ts" and "mpegts" are MPEG-TS, "m3u8" and "hls" HLS; anything else names no format. */
export function outputOf(value: string | null | undefined): string | null {
  var v = value === null || value === undefined ? '' : value.trim().toLowerCase();
  if (v === 'ts' || v === 'mpegts') return 'ts';
  if (v === 'm3u8' || v === 'hls') return 'm3u8';
  return null;
}

function serverOf(url: HttpUrl): HttpUrl {
  var segments = url.segments.slice();
  while (segments.length && (segments[segments.length - 1] === '' || NOT_PART_OF_SERVER.indexOf(segments[segments.length - 1].toLowerCase()) >= 0)) {
    segments.pop();
  }
  return { scheme: url.scheme, host: url.host, port: url.port, segments: segments, query: null };
}

function withScheme(typed: string): string {
  var clean = typed.replace(/\s+/g, '');
  if (clean === '') return clean;
  return clean.indexOf('://') >= 0 ? clean : 'http://' + clean;
}

/** The account a panel's get.php or player_api.php link signs in to; null for any other link. */
export function loginFromLink(link: string): XtreamLogin | null {
  var url = parseHttpUrl(link.trim());
  if (!url) return null;
  var file = url.segments[url.segments.length - 1].toLowerCase();
  if (PANEL_FILES.indexOf(file) < 0) return null;
  var username = queryParameter(url, 'username');
  var password = queryParameter(url, 'password');
  if (!username || !password) return null;
  return { server: serverOf(url), username: username, password: password, output: outputOf(queryParameter(url, 'output')) };
}

/** The server address typed in, cleaned up; null when it is not an http or https address. */
export function parseServer(typed: string): HttpUrl | null {
  var url = parseHttpUrl(withScheme(typed));
  return url ? serverOf(url) : null;
}

/**
 * An account typed in: [server] as the provider gave it ("provider.tv:8080" will do: http:// is
 * assumed). A whole get.php link pasted as the server gives its own account when no user name and
 * password were typed. Null when something is missing.
 */
export function loginFromParts(server: string, username: string, password: string): XtreamLogin | null {
  var user = username.trim();
  var pass = password.trim();
  if (user === '' && pass === '') {
    var fromLink = loginFromLink(withScheme(server));
    if (fromLink) return fromLink;
  }
  if (user === '' || pass === '') return null;
  var parsed = parseServer(server);
  return parsed ? { server: parsed, username: user, password: pass, output: null } : null;
}

/** "http://provider.example:8080", without the account. */
export function serverLabel(login: XtreamLogin): string {
  var text = withPath(login.server, login.server.segments);
  return text.charAt(text.length - 1) === '/' ? text.substring(0, text.length - 1) : text;
}

/**
 * Whether two accounts have the same films under the same numbers: they are one provider's, or one
 * account whose provider moved to another address.
 */
export function sameCatalogue(a: XtreamLogin, b: XtreamLogin): boolean {
  return a.server.host === b.server.host || (a.username === b.username && a.password === b.password);
}

function file(login: XtreamLogin, name: string): string {
  return withPath(login.server, login.server.segments.concat([name]));
}

/** [pairs] as a query's text, without its "?". */
export function encodedQuery(pairs: string[][]): string {
  var parts: string[] = [];
  for (var i = 0; i < pairs.length; i++) parts.push(encodeQueryComponent(pairs[i][0]) + '=' + encodeQueryComponent(pairs[i][1]));
  return parts.join('&');
}

function query(pairs: string[][]): string {
  return '?' + encodedQuery(pairs);
}

/** The player interface, for [action], or the sign-in itself without one. */
export function apiUrl(login: XtreamLogin, action?: string): string {
  var pairs = [['username', login.username], ['password', login.password]];
  if (action) pairs.push(['action', action]);
  return file(login, 'player_api.php') + query(pairs);
}

/** The account's programme guide (XMLTV): xmltv.php, as XtreamLogin.guideUrl. */
export function guideUrlOf(login: XtreamLogin): string {
  return file(login, 'xmltv.php') + query([['username', login.username], ['password', login.password]]);
}

/** The get.php link: the panel's M3U playlist of the account. */
export function linkOf(login: XtreamLogin): string {
  return file(login, 'get.php') + query([
    ['username', login.username], ['password', login.password], ['type', 'm3u_plus'], ['output', login.output || 'ts']
  ]);
}

/** A live channel's address, as the panel's own get.php writes it: /live/user/password/id.ext. */
export function liveUrl(login: XtreamLogin, streamId: string, extension: string): string {
  return withPath(login.server, login.server.segments.concat(['live', login.username, login.password, streamId + '.' + extension]));
}

/**
 * The format channels are asked for in: the one the link names when the account may use it, else
 * MPEG-TS, which nearly every account may use, else HLS.
 */
export function streamExtension(wanted: string | null, allowed: string[]): string {
  var usable: string[] = [];
  for (var i = 0; i < allowed.length; i++) {
    var o = outputOf(allowed[i]);
    if (o) usable.push(o);
  }
  if (usable.length === 0) return wanted || 'ts';
  if (wanted !== null && usable.indexOf(wanted) >= 0) return wanted;
  if (usable.indexOf('ts') >= 0) return 'ts';
  return 'm3u8';
}

// ---- lenient JSON reading (XtreamJson.kt) ----

/** The value as it is, or null for null, blank and anything that is not a plain value. */
export function raw(v: any): string | null {
  if (v === null || v === undefined) return null;
  var t = typeof v;
  if (t !== 'string' && t !== 'number' && t !== 'boolean') return null;
  var s = String(v);
  return s.replace(/\s+/g, '') === '' ? null : s;
}

export function text(v: any): string | null {
  var r = raw(v);
  return r === null ? null : r.trim();
}

var WHOLE = /^[+-]?\d+$/;
var DECIMAL = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/;

function truncate(x: number): number {
  return x < 0 ? Math.ceil(x) : Math.floor(x);
}

/** A whole number, from a number or from text; null for anything else. */
export function num(v: any): number | null {
  var t = text(v);
  if (t === null) return null;
  if (WHOLE.test(t)) return Number(t);
  if (DECIMAL.test(t)) {
    var d = Number(t);
    return isFinite(d) ? truncate(d) : null;
  }
  return null;
}

/** An id: 12, "12" and 12.0 are all "12"; one that is not a number is kept as it is. */
export function id(v: any): string | null {
  var t = text(v);
  if (t === null) return null;
  if (WHOLE.test(t)) {
    var negative = t.charAt(0) === '-';
    var digits = t.replace(/^[+-]/, '').replace(/^0+(?=\d)/, '');
    return negative && digits !== '0' ? '-' + digits : digits;
  }
  if (DECIMAL.test(t)) {
    var d = Number(t);
    if (isFinite(d) && d % 1 === 0 && d >= -9e15 && d <= 9e15) return String(truncate(d));
  }
  return t;
}

export function flag(v: any): boolean {
  var t = text(v);
  if (t === null) return false;
  var lower = t.toLowerCase();
  return lower === '1' || lower === 'true' || lower === 'yes';
}

/** The items of a list, which panels send as a JSON array or as an object of them. */
export function items(v: any): any[] {
  if (Object.prototype.toString.call(v) === '[object Array]') return v;
  if (v !== null && typeof v === 'object') {
    var list: any[] = [];
    for (var key in v) if (Object.prototype.hasOwnProperty.call(v, key)) list.push(v[key]);
    return list;
  }
  return [];
}

function isObject(v: any): boolean {
  return v !== null && typeof v === 'object' && Object.prototype.toString.call(v) !== '[object Array]';
}

/** [body] as JSON, past a byte order mark; undefined when it is not JSON. */
export function parseJson(body: string): any {
  var t = body.charAt(0) === '﻿' ? body.substring(1) : body;
  try {
    return JSON.parse(t);
  } catch (e) {
    return undefined;
  }
}

// ---- signing in ----

export interface XtreamAccount {
  /** "Active", "Expired", "Banned", "Disabled"… */
  status: string;
  expiresAtMs: number | null;
  trial: boolean;
  activeConnections: number | null;
  maxConnections: number | null;
  outputs: string[];
}

export type AccountProblem =
  | { kind: 'wrong-login' }
  | { kind: 'ended'; endedAtMs: number | null }
  | { kind: 'stopped'; status: string }
  | { kind: 'unreachable' }
  | { kind: 'no-live-channels' };

export type SignIn =
  | { kind: 'accepted'; account: XtreamAccount }
  | { kind: 'refused'; problem: AccountProblem }
  | { kind: 'unreachable'; reason: string }
  | { kind: 'no-interface'; reason: string; httpCode: number | null };

/** How a sign-in went, from the panel's answer to player_api.php: its HTTP [status] and [body]. */
export function readSignIn(status: number, body: string, nowMs: number): SignIn {
  if (status < 200 || status > 299) return { kind: 'no-interface', reason: 'HTTP ' + status, httpCode: status };
  if (body.length > SIGN_IN_LIMIT) return { kind: 'no-interface', reason: 'answer too large', httpCode: null };
  var root = parseJson(body);
  if (!isObject(root)) return { kind: 'no-interface', reason: 'not a sign-in answer', httpCode: null };
  var user = root.user_info;
  if (!isObject(user)) return { kind: 'no-interface', reason: 'no account in the answer', httpCode: null };
  var auth = user.auth;
  var authText = text(auth);
  if (num(auth) === 0 || (authText !== null && authText.toLowerCase() === 'false')) {
    return { kind: 'refused', problem: { kind: 'wrong-login' } };
  }
  var exp = num(user.exp_date);
  var max = num(user.max_connections);
  var outputs: string[] = [];
  if (Object.prototype.toString.call(user.allowed_output_formats) === '[object Array]') {
    for (var i = 0; i < user.allowed_output_formats.length; i++) {
      var o = text(user.allowed_output_formats[i]);
      if (o !== null) outputs.push(o.toLowerCase());
    }
  }
  var account: XtreamAccount = {
    status: text(user.status) || 'Active',
    expiresAtMs: exp !== null && exp > 0 ? exp * 1000 : null,
    trial: flag(user.is_trial),
    activeConnections: num(user.active_cons),
    maxConnections: max !== null && max > 0 ? max : null,
    outputs: outputs
  };
  var lower = account.status.toLowerCase();
  if (lower === 'expired') {
    // The date only once it has passed: a date still to come would mislead.
    var ended = account.expiresAtMs !== null && account.expiresAtMs <= nowMs ? account.expiresAtMs : null;
    return { kind: 'refused', problem: { kind: 'ended', endedAtMs: ended } };
  }
  if (STOPPED_STATUSES.indexOf(lower) >= 0) return { kind: 'refused', problem: { kind: 'stopped', status: account.status } };
  return { kind: 'accepted', account: account };
}

/** For a person: why an account's channels cannot be had. */
export function describeProblem(problem: AccountProblem): string {
  switch (problem.kind) {
    case 'wrong-login': return 'user name or password not accepted';
    case 'ended': return 'subscription ended';
    case 'stopped': return 'account ' + problem.status;
    case 'unreachable': return 'server not reached';
    case 'no-live-channels': return 'no live channels';
  }
}

/** "Active, 2 of 2 screens in use" */
export function describeAccount(account: XtreamAccount): string {
  if (account.maxConnections === null) return account.status;
  return account.activeConnections !== null
    ? account.status + ', ' + account.activeConnections + ' of ' + account.maxConnections + ' screens in use'
    : account.status + ', up to ' + account.maxConnections + ' screens';
}

// ---- live channels ----

export type LiveList =
  | { kind: 'channels'; entries: M3uEntry[]; listed: number }
  | { kind: 'no-interface'; reason: string; httpCode: number | null };

/** Category id → name, from get_live_categories (an array, or an object of them). */
export function categoryNames(answer: any): { [id: string]: string } {
  var names: { [id: string]: string } = {};
  var list = items(answer);
  for (var i = 0; i < list.length; i++) {
    if (!isObject(list[i])) continue;
    var cid = id(list[i].category_id);
    var name = raw(list[i].category_name);
    if (cid === null || name === null) continue;
    names[cid] = name;
  }
  return names;
}

/** The identity name the M3U parser would take from [name]: what follows its last comma. */
export function idNameOf(name: string): string | null {
  var comma = name.lastIndexOf(',');
  if (comma < 0) return null;
  var after = name.substring(comma + 1).trim();
  return after !== '' && after !== name ? after : null;
}

function clean(name: string): string {
  return name.replace(/[\u0000-\u001f]/g, ' ').trim();
}

/**
 * The account's live channels from get_live_categories and get_live_streams, as get.php would list
 * them, in the panel's order (its "num"; the listed order where those tie), without adult channels.
 */
export function readLiveChannels(
  categoriesStatus: number,
  categoriesBody: string,
  streamsStatus: number,
  streamsBody: string,
  login: XtreamLogin,
  extension: string
): LiveList {
  if (categoriesStatus < 200 || categoriesStatus > 299) {
    return { kind: 'no-interface', reason: 'HTTP ' + categoriesStatus, httpCode: categoriesStatus };
  }
  if (categoriesBody.length > CATEGORIES_LIMIT) return { kind: 'no-interface', reason: 'answer too large', httpCode: null };
  var categoryAnswer = parseJson(categoriesBody);
  if (categoryAnswer === undefined) return { kind: 'no-interface', reason: 'categories are not JSON', httpCode: null };
  var categories = categoryNames(categoryAnswer);

  if (streamsStatus < 200 || streamsStatus > 299) {
    return { kind: 'no-interface', reason: 'HTTP ' + streamsStatus, httpCode: streamsStatus };
  }
  var streams = parseJson(streamsBody);
  if (Object.prototype.toString.call(streams) !== '[object Array]') {
    return { kind: 'no-interface', reason: 'channel list is not JSON', httpCode: null };
  }
  var found: { num: number; order: number; entry: M3uEntry }[] = [];
  var listed = 0;
  for (var i = 0; i < streams.length; i++) {
    var stream = streams[i];
    if (!isObject(stream)) continue;
    listed++;
    if (flag(stream.is_adult)) continue;
    var streamId = id(stream.stream_id);
    if (streamId === null) continue;
    var url = liveUrl(login, streamId, extension);
    var rawName = raw(stream.name);
    var name = rawName !== null ? clean(rawName) : '';
    if (name === '') name = url;
    var categoryId = id(stream.category_id);
    if (categoryId === null && Object.prototype.toString.call(stream.category_ids) === '[object Array]') {
      categoryId = id(stream.category_ids[0]);
    }
    var order = num(stream.num);
    found.push({
      num: order !== null ? order : Number.MAX_VALUE,
      order: found.length,
      entry: {
        name: name,
        url: url,
        logo: raw(stream.stream_icon),
        group: categoryId !== null && Object.prototype.hasOwnProperty.call(categories, categoryId) ? categories[categoryId] : null,
        tvgId: raw(stream.epg_channel_id),
        tvgChno: null,
        userAgent: null,
        referer: null,
        idName: name === url ? null : idNameOf(name),
        tvgName: null,
        guideShiftMin: null
      }
    });
  }
  // A stable sort, written out: Array.prototype.sort is not stable in the Chromium of 2017–2018 TVs.
  found.sort(function (a, b) { return a.num !== b.num ? (a.num < b.num ? -1 : 1) : a.order - b.order; });
  var entries: M3uEntry[] = [];
  for (var k = 0; k < found.length; k++) entries.push(found[k].entry);
  return { kind: 'channels', entries: entries, listed: listed };
}

/** Whether [url] is one of the account's films or episodes (/movie/user/… or /series/user/…). */
export function isFilmOrEpisode(url: string, username: string): boolean {
  if (url.indexOf('/movie/') < 0 && url.indexOf('/series/') < 0) return false;
  var parsed = parseHttpUrl(url);
  if (!parsed) return false;
  var s = parsed.segments;
  for (var i = 0; i < s.length - 1; i++) {
    if ((s[i] === 'movie' || s[i] === 'series') && s[i + 1] === username) return true;
  }
  return false;
}

// ---- why a channel is refused (Android MotionTV ui/Accounts.kt, refusalHint) ----

/**
 * Why the provider refuses channels, from the account's sign-in done just after the refusal, for the
 * screen in place of its guess; null when the sign-in says nothing more (no answer, no account).
 *
 * A provider's answer to a channel (403, mostly) is the same for an ended subscription, every screen in
 * use and a network it does not serve; the sign-in tells them apart. A sign-in that works rules out a
 * subscription that has ended, been stopped or lost its password, and, when the provider counts the
 * screens in use, one with none free. It proves nothing else, so the rest is said only as what may be
 * the cause, none put first.
 */
export function refusalHint(signIn: SignIn): string | null {
  if (signIn.kind === 'refused') {
    var problem = signIn.problem;
    if (problem.kind === 'wrong-login') return "The provider no longer accepts this account's user name and password.";
    if (problem.kind === 'ended') {
      return problem.endedAtMs !== null
        ? 'The subscription ended on ' + longDate(problem.endedAtMs) + '. Renew it with the provider.'
        : 'The subscription has ended. Renew it with the provider.';
    }
    if (problem.kind === 'stopped') return 'The provider has stopped this account (it says “' + problem.status + '”). Contact the provider.';
    return null;
  }
  if (signIn.kind !== 'accepted') return null;
  var account = signIn.account;
  if (account.status.toLowerCase() !== 'active') {
    return 'The provider says this account is “' + account.status + '”. Contact the provider.';
  }
  var max = account.maxConnections;
  var active = account.activeConnections;
  var others = 'this channel alone, an outdated address, a provider fault or this network (VPN, country)';
  if (max !== null && active !== null && active >= max) {
    return max === 1
      ? 'The subscription allows one screen at a time, and the provider reports it in use. MotionTV keeps trying.'
      : 'The provider reports all ' + max + ' screens the subscription allows in use. MotionTV keeps trying.';
  }
  if (max !== null && active !== null) {
    return 'The subscription is active, with a screen free. ' + others.charAt(0).toUpperCase() + others.substring(1) + ' may be the cause.';
  }
  return 'The subscription is active. Another device, ' + others + ' may be the cause.';
}

var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** "12 March 2027", in the TV's time zone. */
export function longDate(ms: number): string {
  var d = tvTime(ms);
  return d.getUTCDate() + ' ' + MONTHS[d.getUTCMonth()] + ' ' + d.getUTCFullYear();
}

// ---- the account's short guide (D-02 b) ----
//
// A complement to the XMLTV guide, which Android does not have: the panel's own Now and Next for one
// channel (player_api.php?action=get_short_epg), for a channel the guide has nothing for. Titles come
// in base64.

/** The stream id at the end of a live channel's address (/live/user/password/101.ts); null if none. */
export function streamIdOf(url: string): string | null {
  var m = /\/live\/[^/]+\/[^/]+\/(\d+)(\.[A-Za-z0-9]+)?(\?.*)?$/.exec(url);
  return m ? m[1] : null;
}

/** The address of [streamId]'s next [limit] programmes. */
export function shortEpgUrl(login: XtreamLogin, streamId: string, limit: number): string {
  return file(login, 'player_api.php') + query([
    ['username', login.username], ['password', login.password], ['action', 'get_short_epg'], ['stream_id', streamId], ['limit', String(limit)]
  ]);
}

function base64Text(value: any): string | null {
  if (typeof value !== 'string' || !value) return null;
  var decode = typeof atob === 'function' ? atob : null;
  if (!decode) return null;
  try {
    var binary = decode(value.replace(/\s+/g, ''));
    var bytes = new Uint8Array(binary.length);
    for (var i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return utf8Text(bytes);
  } catch (e) {
    return null;
  }
}

function seconds(value: any): number | null {
  var n = typeof value === 'number' ? value : typeof value === 'string' && /^\d+$/.test(value) ? parseInt(value, 10) : NaN;
  return isNaN(n) || n <= 0 ? null : n * 1000;
}

/**
 * The programmes of a get_short_epg answer, by start, or null when it is not one: what the panel
 * lists, with a start, an end after it and a title. The times are its Unix timestamps, which do not
 * depend on the panel's time zone.
 */
export function readShortEpg(status: number, body: string): Programme[] | null {
  if (status < 200 || status >= 300) return null;
  var data: any;
  try {
    data = JSON.parse(body);
  } catch (e) {
    return null;
  }
  var listings = data && data.epg_listings;
  if (!listings || typeof listings.length !== 'number') return null;
  var out: Programme[] = [];
  for (var i = 0; i < listings.length; i++) {
    var l = listings[i] || {};
    var start = seconds(l.start_timestamp);
    var end = seconds(l.stop_timestamp !== undefined ? l.stop_timestamp : l.end_timestamp);
    var title = base64Text(l.title);
    var clean = title !== null ? cleanTitle(title) : null;
    if (start === null || end === null || end <= start || clean === null) continue;
    out.push({ s: start, e: end, t: clean });
  }
  out.sort(function (a, b) { return a.s - b.s; });
  return out;
}
