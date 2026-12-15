// The exact time, checked on the internet, wherever the TV is: the moment (UTC) and the zone's offset
// now, as a public time service gives them, so the clocks, the guide and the history do not depend on
// how the TV's clock was set or how old its zone data is.
//
//   by zone   the TV's zone, when it names a place ("Africa/Casablanca"): the zone the viewer chose
//             on the TV, which a VPN or the provider's network cannot change. The service gives that
//             zone's offset by its current rules, which a TV's own data can be older than.
//   by ip     only when the TV's zone names no place ("GMT", an offset): the zone of the TV's
//             internet address.
//   trace     the moment alone (Cloudflare's trace), when no time service answers.
//
// The moment is kept on the monotonic clock (performance.now): a TV setting its clock after start-up,
// or a clock set by hand, cannot move it. Standby can stop that clock, so when it and the TV's clock
// stop agreeing, the time is checked again. Nothing here waits for the check: until it answers, and
// when no service can be reached, the TV's own time and zone are shown.
//
// Nothing sent says who is watching: the requests carry no playlist, link or account, and the
// records keep the services' names, statuses and figures, never their answers (which hold the TV's
// internet address).

import { request, HttpResult } from '../platform/http';
import { now as monoNow } from '../platform/clock';
import { tvZoneName, setCheckedZone, tvOffsetMinutes } from '../platform/timeFormat';
import * as records from './records';

/** The World Time API: worldtimeapi.org, and time.now, which serves the same API. */
var WORLD_TIME_APIS = ['https://worldtimeapi.org/api/', 'https://time.now/developer/api/'];
var TRACE_URL = 'https://www.cloudflare.com/cdn-cgi/trace';

var TIMEOUT_MS = 8000;
/** An answer slower than this says too little about the moment it was given. */
var MAX_ROUND_TRIP_MS = 10000;
/** The monotonic clock and the TV's may drift apart this much before the moment is checked again. */
var CLOCKS_AGREE_MS = 60000;
/** While they disagree, check again this often at most (the TV may be offline after standby). */
var MISMATCH_CHECK_EVERY_MS = 5 * 60000;
var CHECK_EVERY_MS = 6 * 3600000;
var RETRY_AFTER_MS = [60000, 5 * 60000, 15 * 60000, 30 * 60000];
/** On a return to the app, check again if the last check is older than this. */
var RECHECK_ON_RETURN_MS = 10 * 60000;
/** A TV's clock before this has not been set yet (some start at 1970 for half a minute). */
var CLOCK_SET_MS = Date.UTC(2024, 0, 1);
/** How far a checked offset holds, when the service does not say when the zone changes next. */
var HOLDS_BEFORE_MS = 12 * 3600000;
var HOLDS_AFTER_MS = 48 * 3600000;

export interface TimeAnswer {
  /** The moment the service gave, ms since 1970 UTC; null when it gave none. */
  utcMs: number | null;
  /** The zone's offset from UTC, in minutes; null when it gave none. */
  offsetMin: number | null;
  zone: string | null;
  /** When the offset began and ends (summer time), when the service says. */
  fromMs: number | null;
  untilMs: number | null;
}

interface Attempt { service: string; by: 'zone' | 'ip' | 'trace'; url: string }

interface Anchor { net: number; mono: number; wall: number; clockWasSet: boolean }

/** When something happened, on both clocks: standby stops the monotonic one, a clock set moves the TV's. */
interface Stamp { mono: number; wall: number }

var anchor: Anchor | null = null;
var inFlight = false;
var lastSuccess: Stamp | null = null;
var failures = 0;
var timer: any = null;
var started = false;
var lastMismatchCheck: Stamp | null = null;
var changed: () => void = function () { /* nothing to redraw */ };

// The tests replace these.
var send: (url: string) => Promise<HttpResult> = function (url) {
  return request('xhr', { url: url, timeoutMs: TIMEOUT_MS });
};
var mono: () => number = monoNow;
var wall: () => number = function () { return Date.now(); };
var later: (fn: () => void, ms: number) => any = function (fn, ms) {
  var t: any = setTimeout(fn, ms);
  if (t && typeof t.unref === 'function') t.unref();
  return t;
};

/** Now, in ms since 1970 UTC: the checked moment carried on by the monotonic clock; the TV's until then. */
export function exactNow(): number {
  var w = wall();
  if (!anchor) return w;
  var m = mono() - anchor.mono;
  var c = w - anchor.wall;
  if (Math.abs(m - c) <= CLOCKS_AGREE_MS) return Math.round(anchor.net + m);
  // One of the clocks jumped (standby, or the TV set its clock): the TV's, as far off as it was
  // when checked if it was set then, until the next check says.
  if (started && since(lastMismatchCheck) > MISMATCH_CHECK_EVERY_MS) {
    lastMismatchCheck = stamp();
    schedule(0);
  }
  return anchor.clockWasSet ? w + (anchor.net - anchor.wall) : w;
}

function stamp(): Stamp {
  return { mono: mono(), wall: wall() };
}

/** How long ago [s] was: the longer of the two clocks' answers, so standby counts too. */
function since(s: Stamp | null): number {
  if (!s) return Infinity;
  return Math.max(mono() - s.mono, wall() - s.wall);
}

/** How far the TV's clock is from the checked moment, in ms (positive: the TV is behind); null unchecked. */
export function clockOffByMs(): number | null {
  if (!anchor) return null;
  return Math.round(exactNow() - wall());
}

/** Starts checking: now, then every 6 hours, and again soon after a failure. [onChange] redraws. */
export function startChecking(onChange: () => void): void {
  changed = onChange;
  if (started) return;
  started = true;
  schedule(0);
}

/** The internet is back: check now if the last check failed or is old. */
export function networkBack(): void {
  if (started && (failures > 0 || since(lastSuccess) > RECHECK_ON_RETURN_MS)) schedule(0);
}

/** Back to the app (after standby, say): check again if the last check is old. */
export function appVisible(): void {
  if (started && (anchor === null || since(lastSuccess) > RECHECK_ON_RETURN_MS)) schedule(0);
}

function schedule(ms: number): void {
  if (timer !== null) clearTimeout(timer);
  timer = later(function () {
    timer = null;
    // A check under way schedules the next when it ends.
    if (inFlight) return;
    checkNow().then(function (ok) {
      if (ok) {
        failures = 0;
        schedule(CHECK_EVERY_MS);
      } else {
        var wait = RETRY_AFTER_MS[Math.min(failures, RETRY_AFTER_MS.length - 1)];
        failures++;
        schedule(wait);
      }
    });
  }, ms);
}

/** A zone that names a place ("Europe/Paris"), not an offset or UTC itself. */
export function namesPlace(zone: string | null): boolean {
  if (!zone) return false;
  if (/^(Etc|SystemV)\//.test(zone)) return false;
  return /^[A-Z][A-Za-z_\-]+(\/[A-Za-z0-9_+\-]+)+$/.test(zone);
}

function attemptsFor(zone: string | null): Attempt[] {
  var list: Attempt[] = [];
  var place = namesPlace(zone);
  var path = place ? zone!.split('/').map(encodeURIComponent).join('/') : '';
  for (var i = 0; i < WORLD_TIME_APIS.length; i++) {
    var host = WORLD_TIME_APIS[i].replace(/^https:\/\/([^/]+).*$/, '$1');
    if (place) list.push({ service: host, by: 'zone', url: WORLD_TIME_APIS[i] + 'timezone/' + path });
    else list.push({ service: host, by: 'ip', url: WORLD_TIME_APIS[i] + 'ip' });
  }
  list.push({ service: 'cloudflare.com', by: 'trace', url: TRACE_URL });
  return list;
}

/** One check: the services in turn until one gives the moment. True when the moment was checked. */
export function checkNow(): Promise<boolean> {
  if (inFlight) return Promise.resolve(false);
  inFlight = true;
  var zone = tvZoneName();
  var attempts = attemptsFor(zone);
  var tried: any[] = [];
  function next(i: number): Promise<boolean> {
    if (i >= attempts.length) {
      records.warn('Time not checked', { zone: zone, tried: tried });
      return Promise.resolve(false);
    }
    var a = attempts[i];
    var t0 = mono();
    return send(a.url).then(function (r) {
      var t1 = mono();
      var answer = r.status === 200 && r.body ? (a.by === 'trace' ? readTrace(r.body) : readWorldTime(r.body)) : null;
      if (!answer || answer.utcMs === null || t1 - t0 > MAX_ROUND_TRIP_MS) {
        tried.push({ service: a.service, by: a.by, status: r.status, error: r.error, timedOut: r.timedOut, ms: Math.round(t1 - t0), read: answer !== null });
        return next(i + 1);
      }
      apply(a, answer, t0, t1, zone);
      return true;
    }, function (e) {
      tried.push({ service: a.service, by: a.by, error: String(e) });
      return next(i + 1);
    });
  }
  return next(0).then(function (ok) {
    inFlight = false;
    if (ok) changed();
    return ok;
  }, function () {
    inFlight = false;
    return false;
  });
}

function apply(a: Attempt, answer: TimeAnswer, t0: number, t1: number, zone: string | null): void {
  var roundTrip = t1 - t0;
  var w = wall();
  // The service read its clock about halfway through the round trip.
  var at = answer.utcMs! + roundTrip / 2;
  anchor = { net: at, mono: t1, wall: w, clockWasSet: w >= CLOCK_SET_MS };
  lastSuccess = { mono: t1, wall: w };
  // The TV's own zone data, checked against the service's offset: kept where they agree (it knows the
  // zone's coming changes), overruled where they differ (it is older than the zone's rules).
  setCheckedZone(null);
  var tvSays = tvOffsetMinutes(at);
  var shown: number | null = null;
  if (a.by !== 'trace' && answer.offsetMin !== null && answer.offsetMin !== tvSays) {
    setCheckedZone({
      offsetMin: answer.offsetMin,
      fromMs: answer.fromMs !== null && answer.fromMs <= at ? answer.fromMs : at - HOLDS_BEFORE_MS,
      untilMs: answer.untilMs !== null && answer.untilMs > at ? answer.untilMs : at + HOLDS_AFTER_MS,
      zone: answer.zone,
      service: a.service
    });
    shown = answer.offsetMin;
  }
  records.info('Time checked', {
    service: a.service,
    by: a.by,
    tvZone: zone,
    zone: answer.zone,
    offsetMin: answer.offsetMin,
    tvZoneDataSaysMin: tvSays,
    overruled: shown !== null,
    tvClockOffByS: anchor.clockWasSet ? Math.round((at - w) / 1000) : null,
    roundTripMs: Math.round(roundTrip)
  });
}

/** "+01:00", "-0330", "Z": minutes east of UTC; null otherwise. */
function offsetText(s: any): number | null {
  if (typeof s !== 'string') return null;
  if (s === 'Z') return 0;
  var m = /^([+-])(\d\d):?(\d\d)$/.exec(s);
  if (!m) return null;
  var minutes = (Number(m[2]) * 60 + Number(m[3])) * (m[1] === '-' ? -1 : 1);
  return plausibleOffset(minutes) ? minutes : null;
}

function plausibleOffset(minutes: number): boolean {
  return isFinite(minutes) && Math.abs(minutes) <= 14 * 60 && minutes % 15 === 0;
}

function plausibleMoment(ms: number): boolean {
  return isFinite(ms) && ms >= CLOCK_SET_MS && ms < Date.UTC(2100, 0, 1);
}

/** "2026-12-15T18:05:00.123456+00:00": ms since 1970 UTC; null without its offset or when not one. */
function isoMs(s: any): number | null {
  if (typeof s !== 'string') return null;
  var m = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d):(\d\d)(?:\.(\d+))?(Z|[+-]\d\d:?\d\d)$/.exec(s);
  if (!m) return null;
  var offset = offsetText(m[8]);
  if (offset === null) return null;
  var milli = m[7] ? Number((m[7] + '00').slice(0, 3)) : 0;
  var ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6]), milli) - offset * 60000;
  return isFinite(ms) ? ms : null;
}

/** A World Time API answer (worldtimeapi.org, time.now); null when it is not one. */
export function readWorldTime(body: string): TimeAnswer | null {
  var j: any;
  try { j = JSON.parse(body); } catch (e) { return null; }
  if (!j || typeof j !== 'object') return null;
  var utc = isoMs(j.utc_datetime);
  if (utc === null && typeof j.unixtime === 'number') utc = j.unixtime * 1000;
  if (utc !== null && !plausibleMoment(utc)) utc = null;
  var offset = offsetText(j.utc_offset);
  if (offset === null && typeof j.raw_offset === 'number') {
    var seconds = j.raw_offset + (j.dst === true && typeof j.dst_offset === 'number' ? j.dst_offset : 0);
    offset = plausibleOffset(seconds / 60) ? seconds / 60 : null;
  }
  if (utc === null) return null;
  return {
    utcMs: utc,
    offsetMin: offset,
    zone: typeof j.timezone === 'string' ? j.timezone : null,
    fromMs: j.dst === true ? isoMs(j.dst_from) : null,
    untilMs: j.dst === true ? isoMs(j.dst_until) : null
  };
}

/** Cloudflare's trace ("ts=1765822500.123" among its lines): the moment alone; null without it. */
export function readTrace(body: string): TimeAnswer | null {
  var m = /(?:^|\n)ts=(\d+(?:\.\d+)?)\s*(?:\n|$)/.exec(body);
  if (!m) return null;
  var ms = Math.round(Number(m[1]) * 1000);
  if (!plausibleMoment(ms)) return null;
  return { utcMs: ms, offsetMin: null, zone: null, fromMs: null, untilMs: null };
}

/** For the tests: the request, the clocks and the timers to use; reset() puts back the real ones. */
export function setForTests(o: { send?: (url: string) => Promise<HttpResult>; mono?: () => number; wall?: () => number; later?: (fn: () => void, ms: number) => any }): void {
  if (o.send) send = o.send;
  if (o.mono) mono = o.mono;
  if (o.wall) wall = o.wall;
  if (o.later) later = o.later;
}

export function resetForTests(): void {
  anchor = null;
  inFlight = false;
  lastSuccess = null;
  failures = 0;
  if (timer !== null) clearTimeout(timer);
  timer = null;
  started = false;
  lastMismatchCheck = null;
  changed = function () { /* nothing to redraw */ };
  setCheckedZone(null);
  send = function (url) { return request('xhr', { url: url, timeoutMs: TIMEOUT_MS }); };
  mono = monoNow;
  wall = function () { return Date.now(); };
  later = function (fn, ms) {
    var t: any = setTimeout(fn, ms);
    if (t && typeof t.unref === 'function') t.unref();
    return t;
  };
}
