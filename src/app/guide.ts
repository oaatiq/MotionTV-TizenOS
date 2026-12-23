// The programme guide of the playlist in use, as Android MotionTV keeps it (GuideRepository and
// AppViewModel.keepGuideCurrent): the link set in Settings for the playlist, else the guides the
// playlist names (at most three; an account's is its xmltv.php). It is first looked at 20 s after the
// first channel plays (or has had a minute to), so that a large guide does not hold up the picture;
// it is loaded when missing, made for another playlist or link, or half a day old, and looked at again
// every hour. One that would not load is tried again then, or when the network is back.
//
// The guide is read as it downloads (fetch's stream; XHR's whole answer where the TV has no stream),
// unpacked when gzipped and read in slices of a few milliseconds, so the remote keeps answering and
// nothing but the kept programmes stays in memory (D-02, LIM-06). Where it cannot be Android's:
//
// - The guide saved on the TV (guideCache.ts) is read back once the first channel plays, in pieces,
//   where Android reads its own before: the start of the picture waits for nothing here.
// - A guide's address cannot be sent the player's User-Agent from a web page.

import {
  Guide, GuideChannel, GuideEntry, XmltvReader, XmltvResult, EMPTY_GUIDE, guideOf, wantedKeys, declaredEncoding
} from '../core/xmltv';
import { InflateStream, TextStream, isGzip, isTooLarge } from '../core/inflate';
import { now } from '../platform/clock';
import * as records from './records';
import { channelsText } from './words';
import { exactNow } from './netTime';
import { sliced } from './quiet';
import * as cache from './guideCache';

/** How old the guide may get before it is fetched again (GuideRepository.MAX_AGE_MS). */
export var MAX_AGE_MS = 12 * 3600000;
var KEEP_BEFORE_MS = 3 * 3600000;
var KEEP_AFTER_MS = 36 * 3600000;
/** A playlist naming more guides than this has the rest left out. */
var MAX_SOURCES = 3;

/** The guide is first looked at this long after the first channel plays, then every hour. */
export var GUIDE_START_DELAY_MS = 20000;
export var GUIDE_CHECK_MS = 3600000;
/** How long the playlist and the guide link have to stay as they are before a guide is fetched. */
export var GUIDE_SETTLE_MS = 2000;
/** The longest wait for the first channel to play. */
var FIRST_PLAY_WAIT_MS = 60000;
var NETWORK_SETTLE_MS = 3000;

/** A guide may take this long to download and read, as Android's call timeout. */
var GUIDE_TIMEOUT_MS = 10 * 60000;
/**
 * Where the TV cannot read a download as it comes (no fetch stream), the whole answer is in memory
 * at once: past this, the guide is refused as too large. Unpacked, a guide may be any size: it is
 * read as it is unpacked.
 */
var MAX_WHOLE_BYTES = 64 * 1024 * 1024;
var MAX_UNPACKED_BYTES = 4096 * 1024 * 1024;

export var NOT_A_GUIDE = 'The programme guide link opened, but what it sent is not a programme guide.';
export var COULD_NOT_OPEN = 'The TV could not open the programme guide. Check its link and the internet connection.';
export var PARTLY_READ = 'The programme guide could only partly be read just now; the one there is stays.';
export var MORE_THAN_KEPT = 'The programme guide holds more than the TV keeps; the one there is stays.';
export var TOO_LARGE = 'The programme guide is too large for this TV\'s memory.';

export function httpProblem(code: number): string {
  if (code === 401 || code === 403) return 'The provider refused the programme guide link. Check the user name and password in it.';
  if (code === 404 || code === 410) return 'The provider has no programme guide at this link.';
  return 'The provider\'s server did not send the programme guide (error ' + code + '). MotionTV tries again later.';
}

interface Failed {
  problem: string;
  /** For the records: never the link, which can hold a user name and password. */
  reason: string;
}

// ---- state ----

var guide: Guide = EMPTY_GUIDE;
var loading = false;
var problem: string | null = null;
var listeners: (() => void)[] = [];

export function currentGuide(): Guide {
  return guide;
}

/**
 * The guide while it was made for [playlistId], and none while it is another playlist's: during a
 * switch the new playlist's channels are on TV before its guide has come, and a channel of the same name
 * must not show the other provider's programmes (GuideRepository.guideFor).
 */
export function guideFor(playlistId: string | null): Guide {
  return playlistId !== null && guide.playlistId === playlistId ? guide : EMPTY_GUIDE;
}

export function isLoading(): boolean {
  return loading;
}

/** Why the last try to load the guide failed, in plain words; null once one has loaded. */
export function guideProblem(): string | null {
  return problem;
}

/** Called whenever the guide, its loading or its problem change. */
export function onGuideChange(listener: () => void): void {
  listeners.push(listener);
}

function changed(): void {
  for (var i = 0; i < listeners.length; i++) listeners[i]();
}

function sameSources(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  for (var i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/** Whether the guide there is was made from [sources] for [playlistId] less than [maxAgeMs] ago. */
function isCurrent(sources: string[], playlistId: string | null, maxAgeMs: number): boolean {
  var age = Date.now() - guide.updatedAtMs;
  // A TV's clock can be wrong until it has synced after power-on: an age below zero is unknown.
  return sameSources(guide.sources, sources) && guide.playlistId === playlistId && age >= 0 && age < maxAgeMs;
}

/** The playlist in use names no guide, and none is set in Settings: there is nothing to show. */
function clear(): void {
  guide = EMPTY_GUIDE;
  problem = null;
  changed();
}

// ---- reading a guide as it arrives ----

/** Bytes as they arrive, to the reader: unpacked when gzipped, as text in the guide's encoding. */
class GuidePipe {
  private started = false;
  private gz: InflateStream | null = null;
  private text = new TextStream();
  private sniffed = false;
  /** The unpacking failed part-way: what was read stays, as when the guide breaks off. */
  brokenOff = false;
  /** The download was given up on: no slice waiting to run reads any more. */
  private cancelled = false;

  constructor(private reader: XmltvReader) {}

  /** Stops the reading: slices waiting for a channel to start (quiet.ts) or for the screen end at once. */
  cancel(): void {
    this.cancelled = true;
  }

  /** False once the reader has stopped: the rest of the download is not needed. */
  push(bytes: Uint8Array): Promise<boolean> {
    var self = this;
    if (!this.started) {
      this.started = true;
      if (isGzip(bytes)) this.gz = new InflateStream(true, MAX_UNPACKED_BYTES);
    }
    if (this.gz) {
      var gz = this.gz;
      gz.push(bytes);
      return sliced(function () {
        if (self.cancelled) return false;
        var out = self.unpack(gz);
        return out !== null && out.length > 0 && self.feed(out, false);
      }).then(function () { return !self.stopped(); });
    }
    var at = 0;
    return sliced(function () {
      if (self.cancelled || at >= bytes.length) return false;
      var piece = bytes.subarray(at, Math.min(bytes.length, at + 65536));
      at += piece.length;
      return self.feed(piece, false);
    }).then(function () { return !self.stopped(); });
  }

  end(): Promise<XmltvResult> {
    var self = this;
    var gz = this.gz;
    var finish = function (): XmltvResult {
      self.feed(new Uint8Array(0), true);
      var result = self.reader.end();
      if (self.brokenOff) result.brokenOff = true;
      return result;
    };
    if (!gz || this.brokenOff) return Promise.resolve(finish());
    var g = gz;
    g.end();
    return sliced(function () {
      if (self.cancelled || g.done() || self.brokenOff) return false;
      var out = self.unpack(g);
      return out !== null && self.feed(out, false);
    }).then(finish);
  }

  private stopped(): boolean {
    return this.cancelled || this.brokenOff || !this.reader.feed('');
  }

  /** What [gz] has unpacked; null when its data broke off (too large throws on). */
  private unpack(gz: InflateStream): Uint8Array | null {
    if (this.brokenOff) return null;
    try {
      return gz.pull();
    } catch (e) {
      if (isTooLarge(e)) throw e;
      this.brokenOff = true;
      return null;
    }
  }

  private feed(bytes: Uint8Array, last: boolean): boolean {
    if (!this.sniffed && bytes.length) {
      this.sniffed = true;
      var head = '';
      for (var i = 0; i < Math.min(bytes.length, 200); i++) head += String.fromCharCode(bytes[i]);
      var encoding = declaredEncoding(head);
      if (encoding === 'iso-8859-1' || encoding === 'latin1' || encoding === 'windows-1252' || encoding === 'iso-8859-15') this.text.latin1 = true;
    }
    return this.reader.feed(this.text.text(bytes, last));
  }
}

interface HttpError {
  http: number;
}

function isHttpError(e: any): e is HttpError {
  return !!e && typeof e.http === 'number';
}

/** Cancels a stream's reader, ignoring the promise a broken stream rejects. */
function cancelReader(reader: any): void {
  try {
    var done = reader.cancel();
    if (done && typeof done.then === 'function') done.then(null, function () { /* nothing more to do */ });
  } catch (e) { /* nothing more to do */ }
}

/** How a download is given up on at its deadline: what to stop, and whether it has been. */
interface GiveUp {
  /** True once the deadline has passed: nothing more is handed to the pipe. */
  over: boolean;
  /** Called at the deadline, to stop the request. */
  stops: (() => void)[];
}

/**
 * Downloads [url], handing each piece to [pipe] as it comes; stops early once the pipe has what it
 * needs. Through fetch's stream where the TV has one, else XHR's whole answer. Gives up at [deadline]
 * on a timer of its own, whatever the request is waiting for: a server that opens the connection and
 * then sends nothing would otherwise leave the guide loading, and never tried again.
 */
function download(url: string, pipe: GuidePipe, deadline: number): Promise<void> {
  // At the deadline the reading stops too: a whole answer still being read, slice by slice, would
  // otherwise go on taking the page's thread for a guide no one will use.
  var giveUp: GiveUp = { over: false, stops: [function () { pipe.cancel(); }] };
  if (refresh && refresh.over) return Promise.reject(new Error('stopped'));
  var work: Promise<void>;
  try {
    work = startDownload(url, pipe, deadline, giveUp);
  } catch (e) {
    work = Promise.reject(e);
  }
  return new Promise<void>(function (resolve, reject) {
    function stop(why: string): void {
      clearTimeout(timer);
      giveUp.over = true;
      for (var i = 0; i < giveUp.stops.length; i++) {
        try { giveUp.stops[i](); } catch (e) { /* nothing more to do */ }
      }
      reject(new Error(why));
    }
    if (refresh) refresh.stop = function () { stop('stopped'); };
    var timer = setTimeout(function () { stop('timeout after ' + GUIDE_TIMEOUT_MS + ' ms'); }, Math.max(0, deadline - now()));
    work.then(function () {
      clearTimeout(timer);
      resolve();
    }, function (e) {
      clearTimeout(timer);
      reject(e);
    });
  });
}

function startDownload(url: string, pipe: GuidePipe, deadline: number, giveUp: GiveUp): Promise<void> {
  var fetchFn = typeof window !== 'undefined' ? (window as any).fetch : undefined;
  if (typeof fetchFn !== 'function') return downloadWhole(url, pipe, deadline, giveUp);
  // A fetch that has not answered cannot be called off on the oldest TVs (no abort before Chromium 66):
  // at the deadline it is left to the network, and what it sends later is not read.
  return fetchFn.call(window, url, { method: 'GET', credentials: 'omit', cache: 'no-store', redirect: 'follow' }).then(function (response: any) {
    if (giveUp.over) return undefined;
    if (!response.ok) throw { http: response.status } as HttpError;
    var body = response.body;
    if (!body || typeof body.getReader !== 'function') {
      var length = Number(response.headers && response.headers.get ? response.headers.get('content-length') : NaN);
      if (length > MAX_WHOLE_BYTES) throw { tooLarge: true };
      return response.arrayBuffer().then(function (buffer: ArrayBuffer) {
        if (giveUp.over) return undefined;
        return pipe.push(new Uint8Array(buffer)).then(function () { return undefined; });
      });
    }
    var reader = body.getReader();
    giveUp.stops.push(function () { cancelReader(reader); });
    var pump = function (): Promise<void> {
      if (giveUp.over) return Promise.resolve();
      return reader.read().then(function (chunk: { done: boolean; value?: Uint8Array }) {
        if (chunk.done || giveUp.over) return undefined;
        return pipe.push(chunk.value ? new Uint8Array(chunk.value.buffer, chunk.value.byteOffset, chunk.value.byteLength) : new Uint8Array(0)).then(function (more) {
          if (!more) {
            cancelReader(reader);
            return undefined;
          }
          return pump();
        });
      });
    };
    return pump();
  });
}

function downloadWhole(url: string, pipe: GuidePipe, deadline: number, giveUp: GiveUp): Promise<void> {
  return new Promise<Uint8Array>(function (resolve, reject) {
    var xhr = new XMLHttpRequest();
    xhr.open('GET', url, true);
    xhr.responseType = 'arraybuffer';
    // Where the engine has no XHR timeout, the download's own timer gives up.
    try { xhr.timeout = Math.max(1000, deadline - now()); } catch (e) { /* older engines */ }
    giveUp.stops.push(function () { xhr.abort(); });
    xhr.onprogress = function (e: ProgressEvent) {
      if (e.loaded > MAX_WHOLE_BYTES) {
        xhr.abort();
        reject({ tooLarge: true });
      }
    };
    xhr.onload = function () {
      if (xhr.status < 200 || xhr.status >= 300) reject({ http: xhr.status } as HttpError);
      else resolve(new Uint8Array(xhr.response as ArrayBuffer));
    };
    xhr.onerror = function () { reject(new Error('XHR error event')); };
    xhr.ontimeout = function () { reject(new Error('timeout')); };
    xhr.send();
  }).then(function (bytes) {
    if (giveUp.over) return undefined;
    return pipe.push(bytes).then(function () { return undefined; });
  });
}

/** One guide, read for [wanted]: its result, or why it could not be read. */
function readSource(url: string, wanted: { [key: string]: boolean }, fromMs: number, toMs: number, language: string): Promise<XmltvResult> {
  var reader = new XmltvReader(wanted, fromMs, toMs, language);
  var pipe = new GuidePipe(reader);
  return download(url, pipe, now() + GUIDE_TIMEOUT_MS).then(function () {
    return pipe.end();
  });
}

function language(): string {
  var lang = typeof navigator !== 'undefined' && navigator.language ? navigator.language : 'en';
  return lang.split('-')[0].toLowerCase();
}

/** The refresh under way: [over] once the playlist or its guide link changed, and it is not wanted. */
interface Refresh { over: boolean; stop: () => void; }
var refresh: Refresh | null = null;

/** Stops the refresh under way: neither the guide there is nor what was said of it is touched. */
function cancelRefresh(): void {
  if (!refresh || refresh.over) return;
  refresh.over = true;
  refresh.stop();
}

/** Loads the guide from [sources] for [channels] (GuideRepository.refresh); true when one loaded. */
function refreshGuide(sources: string[], playlistId: string | null, channels: GuideEntry[]): Promise<boolean> {
  loading = true;
  var mine: Refresh = refresh = { over: false, stop: function () { /* set by each download */ } };
  changed();
  var started = now();
  var wanted = wantedKeys(channels);
  var nowMs = exactNow();
  var fromMs = nowMs - KEEP_BEFORE_MS;
  var toMs = nowMs + KEEP_AFTER_MS;
  var lang = language();
  var all: GuideChannel[] = [];
  var brokenOff = false;
  var truncated = false;
  var failure: Failed | null = null;
  var list = sources.slice(0, MAX_SOURCES);
  var index = 0;

  function next(): Promise<void> {
    if (index >= list.length) return Promise.resolve();
    var source = list[index++];
    return readSource(source, wanted, fromMs, toMs, lang).then(function (result) {
      if (result.brokenOff && !result.channels.length) {
        // An error page sent as if it were the guide, say: not a guide at all.
        failure = failure || { problem: NOT_A_GUIDE, reason: 'not an XMLTV guide' };
      } else {
        all = all.concat(result.channels);
        brokenOff = brokenOff || result.brokenOff;
        truncated = truncated || result.truncated;
      }
      return next();
    }, function (e: any) {
      if (mine.over) return undefined;
      if (isHttpError(e)) {
        failure = failure || { problem: httpProblem(e.http), reason: 'HTTP ' + e.http };
        return next();
      }
      if (e && e.tooLarge) {
        all = [];
        failure = { problem: TOO_LARGE, reason: 'too large for the memory available' };
        return undefined;
      }
      failure = failure || { problem: COULD_NOT_OPEN, reason: String(e && e.message ? e.message : e) };
      return next();
    });
  }

  return next().then(function () {
    var ms = Math.round(now() - started);
    loading = false;
    refresh = null;
    if (mine.over) {
      records.info('Programme guide: stopped, the playlist or its guide changed', { ms: ms });
      changed();
      return false;
    }
    if (!all.length && failure) {
      // Every guide failed: the one there is stays, unless it was another playlist's.
      if (guide.playlistId !== playlistId) guide = EMPTY_GUIDE;
      problem = failure.problem;
      // Links are not logged: a guide's link can carry the provider's user name and password.
      records.warn('Could not load the programme guide: ' + failure.reason, { ms: ms, sources: list.length });
      changed();
      return false;
    }
    var made = guideOf(all, exactNow(), sources, playlistId, wanted);
    made.truncated = truncated;
    // Read only part-way, or cut at what is kept: real, but less than the guide there is, which stays for as
    // long as it has more to show at the next look. One cut as that one was takes its place: it is newer.
    var then = exactNow() + GUIDE_CHECK_MS;
    if ((brokenOff || (truncated && !guide.truncated)) && !failure && guide.playlistId === playlistId && guide.updatedAtMs > 0 &&
      guide.channelsOnAfter(then) > made.channelsOnAfter(then)) {
      problem = truncated ? MORE_THAN_KEPT : PARTLY_READ;
      records.warn('Programme guide kept as it was: the new one was ' + (truncated ? 'more than is kept' : 'partly read'), { ms: ms, channels: all.length });
      changed();
      return false;
    }
    made.madeFor(channels);
    guide = made;
    problem = null;
    records.info('Programme guide loaded: ' + channelsText(made.channelCount) + (brokenOff ? ' (the guide broke off part-way)' : truncated ? ' (more than is kept)' : ''), { ms: ms, sources: list.length });
    changed();
    cache.save({ channels: all, at: made.updatedAtMs, sources: sources, playlistId: playlistId, wanted: wanted, truncated: truncated });
    return true;
  });
}

// ---- keeping it current (AppViewModel.keepGuideCurrent) ----

export interface GuideRequest {
  sources: string[];
  playlistId: string | null;
  channels: GuideEntry[];
}

export interface GuideHooks {
  /** The guide wanted now: the playlist in use, its guide links and its channels; null for none. */
  request: () => GuideRequest | null;
  /** Whether a channel has started playing since TV opened. */
  playing: () => boolean;
}

var keeping = false;
var tickTimer: any = 0;

function sameRequest(a: GuideRequest | null, b: GuideRequest | null): boolean {
  if (!a || !b) return a === b;
  return a.playlistId === b.playlistId && a.channels === b.channels && sameSources(a.sources, b.sources);
}

/** The guide saved on the TV, while there is none for the playlist in use. */
function readSaved(request: GuideRequest): Promise<void> {
  var wanted = wantedKeys(request.channels);
  return cache.read(request.playlistId, request.sources, wanted, exactNow() - KEEP_BEFORE_MS).then(function (saved) {
    // One downloaded meanwhile is newer.
    if (!saved || guide.playlistId === request.playlistId) return;
    guide = guideOf(saved.channels, saved.at, request.sources, request.playlistId, saved.covers ? wanted : {});
    guide.truncated = saved.truncated;
    records.info('Programme guide: the one saved on the TV, ' + channelsText(guide.channelCount), { ageMin: Math.round((exactNow() - saved.at) / 60000) });
    changed();
  });
}

/** False when the guide was to be downloaded and could not be (AppViewModel.updateGuide). */
function updateGuide(request: GuideRequest): Promise<boolean> {
  if (!request.sources.length) {
    if (guide.updatedAtMs !== 0) clear();
    return Promise.resolve(true);
  }
  if (!request.channels.length) return Promise.resolve(true);
  if (isCurrent(request.sources, request.playlistId, MAX_AGE_MS)) {
    // Channels the playlist gained since have no programmes in it. A guide fetched within the hour
    // is left as it is, so that a playlist that keeps changing does not have it fetched over and over.
    var age = Date.now() - guide.updatedAtMs;
    if (age < GUIDE_CHECK_MS || guide.covers(request.channels)) return Promise.resolve(true);
  }
  return refreshGuide(request.sources, request.playlistId, request.channels).then(null, function (e) {
    loading = false;
    problem = COULD_NOT_OPEN;
    records.error('Programme guide: unexpected error', { error: String(e) });
    changed();
    return false;
  });
}

/**
 * Starts keeping the guide current; once. Looks every GUIDE_SETTLE_MS at what is wanted: a change is
 * acted on once it has stayed for that long, and the guide is looked at again every hour.
 */
export function keepGuideCurrent(hooks: GuideHooks): void {
  if (keeping) return;
  keeping = true;
  var openedAt = now();
  var startAt = 0;
  var seen: GuideRequest | null = null;
  var changedAt = -1;
  var nextLookAt = 0;
  var busy = false;
  var savedFor: string | null = null;

  function tick(): void {
    var t = now();
    if (busy) {
      // The playlist or its guide link changed while a guide was on its way: it is not wanted any more.
      if (!sameRequest(hooks.request(), seen)) cancelRefresh();
      return;
    }
    if (hooks.playing()) {
      // The guide saved on the TV does not wait for the first look at the provider's.
      var asked = hooks.request();
      if (asked && asked.playlistId !== null && asked.playlistId !== savedFor && asked.sources.length && asked.channels.length) {
        savedFor = asked.playlistId;
        if (guide.playlistId !== savedFor) {
          busy = true;
          readSaved(asked).then(function () { busy = false; }, function () { busy = false; });
          return;
        }
      }
    }
    if (!startAt) {
      if (!hooks.playing() && t - openedAt < FIRST_PLAY_WAIT_MS) return;
      startAt = t + GUIDE_START_DELAY_MS;
    }
    if (t < startAt) return;
    var wanted = hooks.request();
    if (!sameRequest(wanted, seen)) {
      seen = wanted;
      changedAt = t;
      return;
    }
    var due = (changedAt >= 0 && t - changedAt >= GUIDE_SETTLE_MS) || (changedAt < 0 && t >= nextLookAt);
    if (!due || !seen) return;
    changedAt = -1;
    busy = true;
    updateGuide(seen).then(function () {
      busy = false;
      // One that failed is tried again at the hourly look, or as soon as the network is back.
      nextLookAt = now() + GUIDE_CHECK_MS;
    });
  }

  tickTimer = setInterval(tick, GUIDE_SETTLE_MS / 2);
  if (typeof window !== 'undefined' && window.addEventListener) {
    window.addEventListener('online', function () {
      if (problem !== null) nextLookAt = Math.min(nextLookAt, now() + NETWORK_SETTLE_MS);
    });
  }
}

/** Stops it and forgets the guide: tests only. */
export function resetForTests(): void {
  clearInterval(tickTimer);
  keeping = false;
  guide = EMPTY_GUIDE;
  loading = false;
  problem = null;
  refresh = null;
  listeners = [];
}
