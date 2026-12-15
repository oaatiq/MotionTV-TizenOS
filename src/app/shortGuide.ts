// The account's short guide (D-02 b, approved): for a channel of an Xtream account that the TV guide
// (XMLTV, guide.ts) has nothing on now for, the panel's own programmes for that one channel
// (player_api.php?action=get_short_epg), for the banner and More. Android MotionTV has no such thing:
// where its guide lacks a channel, it says so. On a TV the account's xmltv.php is often too large to
// read, or late, or missing channels the panel knows, so this is how a viewer sees what is on there.
//
// Asked on demand, one channel at a time, once the banner or More has rested on it for half a second
// (CH+ held, or ▲ ▼ in More, asks only for the channel stopped on); kept for 30 min or until its last
// programme has ended; after a failure, not asked again for that channel for 5 min. Never for the list's
// rows: that would be a request per row.
//
// The address holds the account's user name and password: it is never written to a record.

import { request } from '../platform/http';
import { now } from '../platform/clock';
import { loginFromLink, shortEpgUrl, streamIdOf, readShortEpg } from '../core/xtream';
import { Programme, NowNext } from '../core/xmltv';
import { M3uEntry } from '../core/m3u';
import { activePlaylist } from './playlists';
import * as records from './records';

/** How many programmes are asked for: now, next, and two after, should the first ones end meanwhile. */
export var SHORT_LIMIT = 4;
/** How long the banner or More rests on a channel before it is asked for. */
export var REST_MS = 500;
/** How long an answer is kept, while its programmes last. */
export var FRESH_MS = 30 * 60000;
/** How long a channel whose answer failed is left before it is asked for again. */
export var RETRY_MS = 5 * 60000;
var TIMEOUT_MS = 10000;
var MAX_KEPT = 300;

interface Kept {
  /** Null when the answer could not be read. */
  programmes: Programme[] | null;
  /** When it was asked for (the monotonic clock). */
  at: number;
}

var kept: { [key: string]: Kept } = {};
var keptCount = 0;
var asking: string | null = null;
var wanted: { key: string; url: string } | null = null;
var restTimer: any = null;
var listeners: (() => void)[] = [];
var noted = { read: false, failed: false };

/** What draws again when an answer comes (live.ts). */
export function onChange(listener: () => void): void {
  listeners.push(listener);
}

/** [entry]'s key and its address, when the playlist in use is an Xtream account and [entry] one of its live channels. */
function target(entry: M3uEntry): { key: string; url: string } | null {
  var p = activePlaylist();
  var login = p ? loginFromLink(p.url) : null;
  var id = login ? streamIdOf(entry.url) : null;
  if (!login || !id || !p) return null;
  return { key: p.id + '\n' + id, url: shortEpgUrl(login, id, SHORT_LIMIT) };
}

/** Whether the account can say what is on [entry]: an Xtream account's live channel. */
export function applies(entry: M3uEntry): boolean {
  return target(entry) !== null;
}

/** The programme on [entry] at [nowMs] (the exact time) and the one after, from its answer; null when none. */
export function nowAndNext(entry: M3uEntry, nowMs: number): NowNext | null {
  var t = target(entry);
  var k = t ? kept[t.key] : null;
  var list = k ? k.programmes : null;
  if (!list) return null;
  // Its times are Unix timestamps: the panel's zone and the playlist's tvg-shift do not move them.
  var current: Programme | null = null;
  var next: Programme | null = null;
  for (var i = 0; i < list.length; i++) {
    if (list[i].e <= nowMs) continue;
    if (list[i].s <= nowMs && !current) current = list[i];
    else if (list[i].s > nowMs) { next = list[i]; break; }
  }
  return current || next ? { now: current, next: next } : null;
}

/** Whether [entry] is being asked for, or will be once rested on. */
export function isAsking(entry: M3uEntry): boolean {
  var t = target(entry);
  return !!t && (asking === t.key || (!!wanted && wanted.key === t.key));
}

/**
 * [entry] is shown (the banner, More) and the TV guide has nothing on now for it: its programmes are
 * asked for once it has been rested on, unless an answer is kept that still says what is on at [nowMs].
 */
export function want(entry: M3uEntry, nowMs: number): void {
  var t = target(entry);
  if (!t || asking === t.key || (wanted && wanted.key === t.key)) return;
  var k = kept[t.key];
  var age = k ? now() - k.at : Infinity;
  if (k && k.programmes === null && age < RETRY_MS) return;
  if (k && k.programmes !== null && age < FRESH_MS && lastsPast(k.programmes, nowMs)) return;
  wanted = t;
  clearTimeout(restTimer);
  restTimer = setTimeout(askWanted, REST_MS);
}

/** Nothing is shown that wants an answer any more (More closed, the banner gone). */
export function stopWanting(): void {
  wanted = null;
  clearTimeout(restTimer);
  restTimer = null;
}

function lastsPast(list: Programme[], nowMs: number): boolean {
  return list.length > 0 && list[list.length - 1].e > nowMs;
}

function askWanted(): void {
  restTimer = null;
  // One at a time: the one wanted is asked for when the one on its way has come.
  if (asking !== null || !wanted) return;
  var t = wanted;
  wanted = null;
  asking = t.key;
  var started = now();
  function answered(status: number, body: string, timedOut: boolean): void {
    var list = readShortEpg(status, body);
    keep(t.key, list, started);
    // What a record keeps: never the address, which holds the account's password.
    if (list !== null && !noted.read) {
      noted.read = true;
      records.info('Account\'s short guide read', { programmes: list.length, ms: Math.round(now() - started) });
    } else if (list === null && !noted.failed) {
      noted.failed = true;
      records.warn('Account\'s short guide not read', { status: status, timedOut: timedOut, ms: Math.round(now() - started) });
    }
    asking = null;
    for (var i = 0; i < listeners.length; i++) listeners[i]();
    if (wanted) askWanted();
  }
  request('xhr', { url: t.url, timeoutMs: TIMEOUT_MS }).then(function (r) {
    answered(r.status, r.body || '', r.timedOut);
  }, function () {
    answered(0, '', false);
  });
}

function keep(key: string, list: Programme[] | null, at: number): void {
  if (!Object.prototype.hasOwnProperty.call(kept, key)) {
    // Bounded, for an evening of zapping: it starts again.
    if (keptCount >= MAX_KEPT) {
      kept = {};
      keptCount = 0;
    }
    keptCount++;
  }
  kept[key] = { programmes: list, at: at };
}

export function resetForTests(): void {
  kept = {};
  keptCount = 0;
  asking = null;
  stopWanting();
  listeners = [];
  noted = { read: false, failed: false };
}
