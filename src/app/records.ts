// Structured records, in the test plan's format (section 4), and the diagnostic log. Everything is
// redacted as it is made, kept in localStorage (the TV keeps it across restarts) and exported as
// JSON lines to the lab server on the same network.
//
// Records never hold a response body: an Xtream sign-in answer repeats the account's password.

import { redactDeep } from '../core/redact';
import { DeviceSummary } from '../platform/device';
import { wallTime } from '../platform/clock';
import { whenQuiet } from './quiet';

export type Result = 'PASS' | 'FAIL' | 'INCONCLUSIVE' | 'NOT_RUN' | 'NOT_AVAILABLE';

export interface TestRecord {
  kind: 'test';
  testId: string;
  caseId: string;
  platform: string;
  tvModel: string | null;
  firmware: string | null;
  tizenVersion: string | null;
  chromium: string | null;
  connection: string | null;
  buildAccess: string;
  runId: string;
  attempt: number;
  at: string;
  method: string | null;
  target: string | null;
  result: Result;
  /** A short code for what happened: "ok", "blocked-after-response", "http-403", "wrong-login"… */
  outcome: string;
  detail: string;
  httpStatus: number | null;
  reachedServer: string;
  durationMs: number | null;
  data: any;
}

export interface TuneRecord {
  kind: 'tune';
  testId: string | null;
  platform: string;
  tvModel: string | null;
  firmware: string | null;
  tizenVersion: string | null;
  buildAccess: string;
  at: string;
  channel: string;
  target: string;
  streamType: string;
  codec: string | null;
  attempt: number;
  /** Selection to AVPlay's first playback report, for the first channel after entering Watch. */
  startupMs: number | null;
  /** Selection to AVPlay's first playback report, for a change of channel. */
  channelSwitchMs: number | null;
  /** From the player being handed the channel to the first playback report: comparable with Android's "Picture in". */
  firstReportFromTuneMs: number | null;
  playbackSucceeded: boolean | null;
  errorCode: string | null;
  result: Result;
  outcome: string;
  measurement: string;
  timing: any;
  streams: any;
  /** Every track AVPlay listed at play() (getTotalTrackInfo), playing or not. */
  tracks: any;
}

export interface LogLine {
  kind: 'log';
  at: string;
  t: number;
  level: 'info' | 'warn' | 'error';
  message: string;
  data: any;
}

var RESULTS_KEY = 'motiontv.poc.results';
var LOG_KEY = 'motiontv.poc.log';
var MAX_RESULTS = 1500;
var MAX_LOG = 600;

var results: any[] = load(RESULTS_KEY);
var log: LogLine[] = load(LOG_KEY);
/** Which of the two changed since the last save: each is written only when it did. */
var resultsDirty = false;
var logDirty = false;
var listeners: (() => void)[] = [];

// Written once changes have paused for SAVE_QUIET_MS, at most SAVE_MAX_WAIT_MS after the first unsaved
// one, and when the app is hidden or closes. A full store of results is about 2.6 MB of JSON, some
// 130 ms of the TV's main thread to write (measured: 9 ms to serialise and 6 ms to store 192 KB), so it
// is kept away from a run of channel changes and never written for a log line alone.
var SAVE_QUIET_MS = 4000;
var SAVE_MAX_WAIT_MS = 30000;
/** A save that falls due while a channel starts waits until it plays, this long at most (quiet.ts). */
var SAVE_HOLD_MAX_MS = 10000;
var saveTimer: any = null;
var firstUnsavedAt = 0;
/** Cancels the timed save waiting for a channel to start (quiet.ts): one waits at most, null if none. */
var cancelWaitingSave: (() => void) | null = null;

function load(key: string): any[] {
  try {
    var text = window.localStorage.getItem(key);
    var parsed = text ? JSON.parse(text) : [];
    return Object.prototype.toString.call(parsed) === '[object Array]' ? parsed : [];
  } catch (e) {
    return [];
  }
}

function store(): void {
  if (resultsDirty) window.localStorage.setItem(RESULTS_KEY, JSON.stringify(results));
  if (logDirty) window.localStorage.setItem(LOG_KEY, JSON.stringify(log));
  resultsDirty = logDirty = false;
}

function save(): void {
  clearTimeout(saveTimer);
  saveTimer = null;
  if (cancelWaitingSave) cancelWaitingSave();
  cancelWaitingSave = null;
  firstUnsavedAt = 0;
  if (!resultsDirty && !logDirty) return;
  try {
    store();
  } catch (e) {
    // Full: drop the older half of both and try once more.
    results = results.slice(Math.floor(results.length / 2));
    log = log.slice(Math.floor(log.length / 2));
    resultsDirty = logDirty = true;
    try {
      store();
    } catch (e2) {
      // Storage unusable: records live in memory until the app closes.
      resultsDirty = logDirty = false;
    }
  }
}

function scheduleSave(): void {
  // A save already waiting for a channel to start writes this change too, when it runs.
  if (cancelWaitingSave) return;
  var t = Date.now();
  if (!firstUnsavedAt) firstUnsavedAt = t;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveWhenQuiet, Math.max(0, Math.min(SAVE_QUIET_MS, firstUnsavedAt + SAVE_MAX_WAIT_MS - t)));
}

/** The timed save, kept out of a channel's start; the saves on hiding and closing are made at once. */
function saveWhenQuiet(): void {
  saveTimer = null;
  var ran = false;
  var cancel = whenQuiet(function () {
    ran = true;
    cancelWaitingSave = null;
    save();
  }, SAVE_HOLD_MAX_MS);
  if (!ran) cancelWaitingSave = cancel;
}

document.addEventListener('visibilitychange', save);
// pagehide rather than unload: newer Chromium refuses unload listeners, and Chromium 47 has pagehide.
window.addEventListener('pagehide', save);

function changed(what: 'results' | 'log' | 'both'): void {
  if (what !== 'log') resultsDirty = true;
  if (what !== 'results') logDirty = true;
  scheduleSave();
  for (var i = 0; i < listeners.length; i++) {
    try { listeners[i](); } catch (e) { /* a screen's problem is not the record's */ }
  }
}

export function onChange(listener: () => void): void {
  listeners.push(listener);
}

/** Writes everything now (leaving the app). */
export function flush(): void {
  resultsDirty = logDirty = true;
  save();
}

var device: DeviceSummary = {
  platform: 'unknown', tvModel: null, firmware: null, tizenVersion: null, chromium: null, connection: null, buildAccess: 'unknown'
};

export function setDevice(summary: DeviceSummary): void {
  device = summary;
}

export function deviceSummary(): DeviceSummary {
  return device;
}

/** A test record with the device fields filled in, redacted, stored. */
export function addTest(r: {
  testId: string; caseId: string; runId: string; attempt: number; method: string | null; target: string | null;
  result: Result; outcome: string; detail: string; httpStatus: number | null; reachedServer: string;
  durationMs: number | null; data: any;
}): TestRecord {
  var record: TestRecord = redactDeep({
    kind: 'test' as 'test',
    testId: r.testId,
    caseId: r.caseId,
    platform: device.platform,
    tvModel: device.tvModel,
    firmware: device.firmware,
    tizenVersion: device.tizenVersion,
    chromium: device.chromium,
    connection: device.connection,
    buildAccess: device.buildAccess,
    runId: r.runId,
    attempt: r.attempt,
    at: wallTime(),
    method: r.method,
    target: r.target,
    result: r.result,
    outcome: r.outcome,
    detail: r.detail,
    httpStatus: r.httpStatus,
    reachedServer: r.reachedServer,
    durationMs: r.durationMs === null ? null : Math.round(r.durationMs),
    data: r.data
  });
  push(record);
  return record;
}

export function addTune(r: TuneRecord): void {
  push(redactDeep(r));
}

export function addRaw(record: any): void {
  push(redactDeep(record));
}

function push(record: any): void {
  results.push(record);
  if (results.length > MAX_RESULTS) results.splice(0, results.length - MAX_RESULTS);
  changed('results');
}

export function info(message: string, data?: any): void {
  line('info', message, data);
}

export function warn(message: string, data?: any): void {
  line('warn', message, data);
}

export function error(message: string, data?: any): void {
  line('error', message, data);
}

function line(level: 'info' | 'warn' | 'error', message: string, data?: any): void {
  var entry: LogLine = redactDeep({
    kind: 'log' as 'log',
    at: wallTime(),
    t: Math.round(typeof performance !== 'undefined' ? performance.now() : 0),
    level: level,
    message: message,
    data: data === undefined ? null : data
  });
  log.push(entry);
  if (log.length > MAX_LOG) log.splice(0, log.length - MAX_LOG);
  if (typeof console !== 'undefined') {
    try { console.log('[' + level + '] ' + entry.message + (entry.data !== null ? ' ' + JSON.stringify(entry.data) : '')); } catch (e) { /* no console */ }
  }
  changed('log');
}

export function allResults(): any[] {
  return results;
}

export function allLog(): LogLine[] {
  return log;
}

/** The latest record of each test case, by "testId caseId". */
export function latestByCase(): { [key: string]: TestRecord } {
  var latest: { [key: string]: TestRecord } = {};
  for (var i = 0; i < results.length; i++) {
    if (results[i].kind === 'test') latest[results[i].testId + ' ' + results[i].caseId] = results[i];
  }
  return latest;
}

export function clearAll(): void {
  results = [];
  log = [];
  changed('both');
  flush();
}

/** Everything as JSON lines, for the lab server or a person to read. */
export function asJsonLines(extra: any[]): string {
  var lines: string[] = [];
  for (var i = 0; i < extra.length; i++) lines.push(JSON.stringify(redactDeep(extra[i])));
  for (var j = 0; j < results.length; j++) lines.push(JSON.stringify(results[j]));
  for (var k = 0; k < log.length; k++) lines.push(JSON.stringify(log[k]));
  return lines.join('\n') + '\n';
}
