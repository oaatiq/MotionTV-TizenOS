// One channel at a time through AVPlay, timed. Every tune makes one record in the test plan's format:
// whether it played, how long from the person's choice to AVPlay's first playback report, how long
// from the player being handed the channel (comparable with Android MotionTV's "Picture in"), the
// codecs AVPlay reports, and AVPlay's own error code when it failed. A tune left before playback was
// reported is recorded as left and not counted, as on Android.
//
// Every time here ends at the first oncurrentplaytime callback after play(), confirmed when the play
// time moves on. Samsung documents that callback as the current playback time, not as a visible frame:
// until a filmed calibration (TEST-PROTOCOL.md) these are "time to first playback report", not
// "time to first picture".
//
// A stream that has played is kept playing: should it stop (an AVPlay error, a live stream "ending",
// a frozen picture, buffering that never ends), it is opened again after a short, jittered wait, up to
// four times, and as soon as the network comes back. A stream that never started is not retried on
// its own: AVPlay's verdict is shown, and OK tries again. Automatic tunes are recorded like any other,
// with their reason, and never counted as start-up or switch times.

import { AvPlayer, PlayerSignal, codecName } from '../platform/avplay';
import { now, wallTime } from '../platform/clock';
import { streamRequestFor } from '../core/streamRequest';
import { safeTarget } from '../core/redact';
import { bufferPlan } from '../core/buffering';
import {
  SLOW_START_MS, START_LIMIT_MS, STABLE_AFTER_MS, RECONNECT_BASE_MS, reconnectDelayMs, watchdogVerdict
} from '../core/recovery';
import { Channel } from './sources';
import { settings } from './settings';
import * as records from './records';

var CONFIRM_WITHIN_MS = 3000;
var WATCHDOG_EVERY_MS = 1000;

/** Tunes the app makes on its own, not a person's choice. */
function automatic(reason: string): boolean {
  return reason === 'reconnect' || reason === 'network-back';
}

export var MEASUREMENT =
  'times end at the first AVPlay oncurrentplaytime callback after play(): a playback report, not a confirmed ' +
  'visible frame (AVPlay documents no first-frame event); calibrate against a filmed screen before calling it picture time';

export type Status = 'idle' | 'connecting' | 'playing' | 'failed';

export interface PlaybackView {
  channel: Channel | null;
  status: Status;
  /** For a person: "Connecting…", "Playing · H264_AAC · playing after 1.4 s", "Not playing: …". */
  message: string;
  errorCode: string | null;
}

interface Tune {
  id: number;
  channel: Channel;
  reason: string;
  testId: string | null;
  selectedAt: number;
  tuneAt: number;
  attempt: number;
  signals: string[];
  firstPlaytimeAt: number | null;
  firstPlaytime: number | null;
  /** The latest play time AVPlay reported, and when it last moved on: the watchdog's evidence. */
  lastPlaytime: number | null;
  lastProgressAt: number | null;
  advancedAt: number | null;
  preparedAt: number | null;
  playCalledAt: number | null;
  closeMs: number | null;
  buffering: number;
  rebuffers: number;
  rebufferMs: number;
  rebufferStartedAt: number | null;
  codec: string | null;
  streams: any;
  errorCode: string | null;
  errorDetail: string | null;
  recorded: boolean;
  outcome: string | null;
  address: string;
  notSent: string[];
}

function streamType(address: string): string {
  var path = address.split('?')[0].toLowerCase();
  if (/\.m3u8$/.test(path)) return 'HLS';
  if (/\.ts$/.test(path)) return 'TS';
  if (/\.mpd$/.test(path)) return 'DASH';
  if (/\.(mp4|mkv)$/.test(path)) return 'FILE';
  return 'UNKNOWN';
}

function describeError(code: string): string {
  var known: { [code: string]: string } = {
    PLAYER_ERROR_CONNECTION_FAILED: 'the stream could not be reached',
    PLAYER_ERROR_NOT_SUPPORTED_FILE: 'the TV cannot play this stream',
    PLAYER_ERROR_NOT_SUPPORTED_FORMAT: 'the TV cannot play this format',
    PLAYER_ERROR_INVALID_URI: 'not a stream address',
    PLAYER_ERROR_NO_SUCH_FILE: 'no stream at this address',
    PLAYER_ERROR_INVALID_STATE: 'the player was not ready',
    PLAYER_ERROR_GENEREIC: 'the player failed',
    START_TIMEOUT: 'no picture, and no answer from the player, after ' + START_LIMIT_MS / 1000 + ' s',
    STALLED: 'the picture froze',
    REBUFFER_TIMEOUT: 'the stream stopped arriving',
    STREAM_COMPLETED: 'the live stream ended',
    AVPLAY_UNAVAILABLE: 'no AVPlay on this device'
  };
  return known[code] || 'the player stopped';
}

export class Playback {
  private tune: Tune | null = null;
  private status: Status = 'idle';
  private message = '';
  private startedSinceEnter = 0;
  private attempts: { [key: string]: number } = {};
  private timer: any = null;
  private slowTimer: any = null;
  private watchdog: any = null;
  private reconnectTimer: any = null;
  /** Automatic reconnects made since the stream last played steadily. */
  private reconnects = 0;
  /** As the TV last said; a lost stream waits for the network rather than spend its tries. */
  private online = true;
  private waitingForNetwork = false;
  private waiters: ((r: Tune | null) => void)[] = [];
  private screensaver: (on: boolean) => void;

  constructor(private player: AvPlayer, private onChange: () => void, screensaver: (on: boolean) => void) {
    this.screensaver = screensaver;
  }

  view(): PlaybackView {
    return { channel: this.tune ? this.tune.channel : null, status: this.status, message: this.message, errorCode: this.tune ? this.tune.errorCode : null };
  }

  /** The next tune is the first after entering Watch: its time is a start-up time. */
  entered(): void {
    this.startedSinceEnter = 0;
  }

  /** Plays [channel], as chosen by a person at [selectedAt] (monotonic clock). */
  play(channel: Channel, selectedAt: number, reason: string, testId: string | null): void {
    this.leave();
    if (!automatic(reason)) this.reconnects = 0;
    this.waitingForNetwork = false;
    var s = settings();
    var req = streamRequestFor(channel.entry, s.userAgent);
    var notSent: string[] = [];
    for (var name in req.headers) if (Object.prototype.hasOwnProperty.call(req.headers, name)) notSent.push(name);
    this.attempts[channel.key] = (this.attempts[channel.key] || 0) + 1;
    var tune: Tune = {
      id: 0, channel: channel, reason: reason, testId: testId, selectedAt: selectedAt, tuneAt: now(),
      attempt: this.attempts[channel.key], signals: [], firstPlaytimeAt: null, firstPlaytime: null,
      lastPlaytime: null, lastProgressAt: null, advancedAt: null,
      preparedAt: null, playCalledAt: null, closeMs: null, buffering: 0, rebuffers: 0, rebufferMs: 0, rebufferStartedAt: null,
      codec: null, streams: null, errorCode: null, errorDetail: null, recorded: false, outcome: null,
      address: req.address, notSent: notSent
    };
    this.tune = tune;
    this.status = 'connecting';
    this.message = automatic(reason) ? 'Reconnecting…' : 'Connecting…';
    this.onChange();
    var self = this;
    tune.id = this.player.tune({ url: req.address, userAgent: req.userAgent, buffer: bufferPlan(s.startBufferSeconds) }, function (signal) {
      self.signal(tune, signal);
    });
    // A slow start is said so, and waited out: AVPlay names a stream it cannot reach after about 30 s,
    // and that name is the diagnosis. The hard limit is only for a player that never answers.
    this.slowTimer = setTimeout(function () {
      if (self.tune !== tune || tune.firstPlaytimeAt !== null || tune.errorCode) return;
      self.message = 'Still connecting…';
      self.onChange();
    }, SLOW_START_MS);
    this.timer = setTimeout(function () {
      if (self.tune !== tune || tune.firstPlaytimeAt !== null || tune.errorCode) return;
      self.fail(tune, 'START_TIMEOUT', 'neither oncurrentplaytime nor an AVPlay error within ' + START_LIMIT_MS + ' ms');
      self.player.stop();
    }, START_LIMIT_MS);
  }

  /** Stops playing (leaving Watch, the app hidden). */
  stop(reason: string): void {
    if (!this.tune) return;
    records.info('Playback stopped: ' + reason);
    this.leave();
    this.player.stop();
    this.tune = null;
    this.reconnects = 0;
    this.waitingForNetwork = false;
    this.status = 'idle';
    this.message = '';
    this.screensaver(true);
    this.onChange();
  }

  /**
   * The TV's network went away or came back. A stream lost while it was away is opened again at once;
   * so is a channel that failed to start, since the outage may have been why.
   */
  networkChanged(online: boolean): void {
    this.online = online;
    // Also when the loss itself was never reported: a channel failed for want of a network is tried
    // again as soon as the TV says it has one.
    if (!online) return;
    var tune = this.tune;
    if (!tune || (!this.waitingForNetwork && this.status !== 'failed')) return;
    records.info('Network back: ' + tune.channel.name + ' is opened again');
    this.reconnects = 0;
    this.play(tune.channel, now(), 'network-back', null);
  }

  /** Resolves with the current tune's record once it has one (played or failed), or null after [ms]. */
  outcome(ms: number): Promise<{ succeeded: boolean; codec: string | null; firstReportMs: number | null; detail: string } | null> {
    var self = this;
    return new Promise(function (resolve) {
      var timer = setTimeout(function () { resolve(null); }, ms);
      self.waiters.push(function (t) {
        clearTimeout(timer);
        resolve(t ? {
          succeeded: t.outcome === 'played',
          codec: t.codec,
          firstReportMs: t.firstPlaytimeAt !== null ? Math.round(t.firstPlaytimeAt - t.tuneAt) : null,
          detail: t.outcome === 'played' ? 'played' : (t.errorCode || t.outcome || 'unknown') + (t.errorDetail ? ' (' + t.errorDetail + ')' : '')
        } : null);
      });
    });
  }

  private signal(tune: Tune, s: PlayerSignal): void {
    if (this.tune !== tune) return;
    var t = Math.round(s.at - tune.tuneAt);
    if (s.name !== 'playtime' && s.name !== 'buffering-progress' && tune.signals.length < 80) {
      tune.signals.push(t + 'ms ' + s.name + ' [' + s.state + ']' + (s.data !== null ? ' ' + JSON.stringify(s.data) : ''));
    }
    switch (s.name) {
      case 'closed-previous':
        tune.closeMs = s.data.ms;
        break;
      case 'prepared':
        tune.preparedAt = s.at;
        break;
      case 'play-called':
        tune.playCalledAt = s.at;
        break;
      case 'stream-info':
        tune.streams = s.data;
        tune.codec = codecName(s.data);
        break;
      case 'buffering-start':
        tune.buffering++;
        if (tune.firstPlaytimeAt !== null) {
          tune.rebuffers++;
          tune.rebufferStartedAt = s.at;
          records.warn('Rebuffering on ' + tune.channel.name);
        }
        break;
      case 'buffering-complete':
        if (tune.rebufferStartedAt !== null) {
          tune.rebufferMs += s.at - tune.rebufferStartedAt;
          tune.rebufferStartedAt = null;
        }
        break;
      case 'playtime':
        this.playtime(tune, s);
        break;
      case 'error':
        this.fail(tune, s.data.code, s.data.stage + ': ' + s.data.detail);
        break;
      case 'error-message':
        tune.errorDetail = (tune.errorDetail ? tune.errorDetail + '; ' : '') + s.data.detail;
        records.warn('AVPlay error message', s.data);
        break;
      case 'stream-completed':
        records.warn('Stream ended on ' + tune.channel.name);
        if (tune.recorded) this.fail(tune, 'STREAM_COMPLETED', 'onstreamcompleted (a live stream ended)');
        break;
    }
  }

  private playtime(tune: Tune, s: PlayerSignal): void {
    if (tune.lastPlaytime === null || s.data !== tune.lastPlaytime) {
      tune.lastProgressAt = s.at;
      // Playing on is the end of any buffering, even should AVPlay never say buffering-complete.
      if (tune.rebufferStartedAt !== null && tune.lastPlaytime !== null) {
        tune.rebufferMs += s.at - tune.rebufferStartedAt;
        tune.rebufferStartedAt = null;
      }
    }
    tune.lastPlaytime = s.data;
    if (tune.firstPlaytimeAt === null) {
      tune.firstPlaytimeAt = s.at;
      tune.firstPlaytime = s.data;
      clearTimeout(this.slowTimer);
      this.status = 'playing';
      this.message = 'Playing';
      this.screensaver(false);
      this.onChange();
      var self = this;
      setTimeout(function () {
        if (!tune.recorded && self.tune === tune) self.record(tune, 'played', 'PASS', null);
      }, CONFIRM_WITHIN_MS);
      this.watch(tune);
      return;
    }
    if (tune.advancedAt === null && tune.firstPlaytime !== null && s.data > tune.firstPlaytime) {
      tune.advancedAt = s.at;
      if (!tune.recorded) this.record(tune, 'played', 'PASS', null);
    }
  }

  /**
   * Once the picture has come, checks every second that the play time still moves on and that no
   * buffering goes on for too long; also forgets past reconnects once the stream has held steady.
   */
  private watch(tune: Tune): void {
    clearInterval(this.watchdog);
    var self = this;
    this.watchdog = setInterval(function () {
      if (self.tune !== tune || tune.errorCode || tune.lastProgressAt === null) {
        clearInterval(self.watchdog);
        return;
      }
      var t = now();
      if (self.reconnects > 0 && tune.firstPlaytimeAt !== null && t - tune.firstPlaytimeAt >= STABLE_AFTER_MS) {
        records.info('Steady again after ' + self.reconnects + ' reconnect(s): ' + tune.channel.name);
        self.reconnects = 0;
      }
      var verdict = watchdogVerdict(tune.lastProgressAt, tune.rebufferStartedAt, t);
      // A stream whose play time has never moved, picture or not, cannot be judged frozen by it: only
      // its buffering is watched. (Some live streams report a play time that stays put.)
      if (verdict === 'stalled' && tune.advancedAt === null) verdict = 'ok';
      if (verdict === 'stalled') {
        self.fail(tune, 'STALLED', 'play time stuck at ' + tune.lastPlaytime + ' ms for ' + Math.round(t - tune.lastProgressAt) + ' ms');
      } else if (verdict === 'buffering-too-long') {
        self.fail(tune, 'REBUFFER_TIMEOUT', 'buffering for ' + Math.round(t - (tune.rebufferStartedAt || t)) + ' ms');
      }
    }, WATCHDOG_EVERY_MS);
  }

  private fail(tune: Tune, code: string, detail: string): void {
    if (tune.errorCode) return;
    tune.errorCode = code;
    tune.errorDetail = detail;
    clearTimeout(this.slowTimer);
    clearInterval(this.watchdog);
    this.status = 'failed';
    this.message = 'Not playing: ' + describeError(code) + ' (' + code + ')';
    records.error('Playback failed on ' + tune.channel.name, { code: code, detail: detail, target: safeTarget(tune.address) });
    if (!tune.recorded) this.record(tune, 'failed', 'FAIL', code);
    else records.addRaw({ kind: 'playback-error', at: wallTime(), channel: tune.channel.name, code: code, detail: detail, afterMs: Math.round(now() - tune.tuneAt) });
    // A stream that had played is brought back, and a reconnect that fails goes on to the next try;
    // a channel the viewer chose that never started is left to the viewer (OK tries again).
    if ((tune.firstPlaytimeAt !== null || automatic(tune.reason)) && this.tune === tune) this.reconnectLater(tune, code);
    else this.screensaver(true);
    this.onChange();
  }

  /** Opens [tune]'s channel again after a jittered wait, or waits for the network, or gives up. */
  private reconnectLater(tune: Tune, why: string): void {
    var self = this;
    if (!this.online) {
      this.waitingForNetwork = true;
      this.status = 'connecting';
      this.message = 'Picture lost: the TV has no network. Waiting for it to come back…';
      records.warn('Stream lost while offline: waiting for the network', { channel: tune.channel.name, code: why });
      // Not from inside AVPlay's own callback: the failed player is released on the next turn.
      setTimeout(function () { if (self.tune === tune) self.player.stop(); }, 0);
      return;
    }
    var attempt = this.reconnects + 1;
    var delay = reconnectDelayMs(attempt, Math.random());
    if (delay === null) {
      this.message = 'Not playing: ' + describeError(why) + ' (' + why + '), still after ' + RECONNECT_BASE_MS.length + ' tries. OK: try again';
      records.error('Gave up reconnecting to ' + tune.channel.name, { code: why, tries: RECONNECT_BASE_MS.length });
      this.screensaver(true);
      return;
    }
    this.reconnects = attempt;
    this.status = 'connecting';
    this.message = 'Picture lost (' + describeError(why) + '): reconnecting, try ' + attempt + ' of ' + RECONNECT_BASE_MS.length + '…';
    records.warn('Reconnecting to ' + tune.channel.name, { attempt: attempt, inMs: delay, after: why });
    this.reconnectTimer = setTimeout(function () {
      if (self.tune !== tune) return;
      self.play(tune.channel, now(), 'reconnect', null);
    }, delay);
  }

  /** The tune ends: one that never showed a picture is recorded as left; one that played, summed up. */
  private leave(): void {
    clearTimeout(this.timer);
    clearTimeout(this.slowTimer);
    clearTimeout(this.reconnectTimer);
    clearInterval(this.watchdog);
    var tune = this.tune;
    if (!tune) return;
    if (!tune.recorded) {
      this.record(tune, 'left-before-picture', 'INCONCLUSIVE', null);
    } else if (tune.outcome === 'played') {
      records.addRaw({
        kind: 'watched', at: wallTime(), channel: tune.channel.name, watchedMs: Math.round(now() - (tune.firstPlaytimeAt || tune.tuneAt)),
        rebuffers: tune.rebuffers, rebufferMs: Math.round(tune.rebufferMs), laterError: tune.errorCode
      });
    }
  }

  private record(tune: Tune, outcome: string, result: records.Result, errorCode: string | null): void {
    tune.recorded = true;
    tune.outcome = outcome;
    var picture = tune.firstPlaytimeAt;
    var fromSelection = picture !== null ? Math.round(picture - tune.selectedAt) : null;
    var first = this.startedSinceEnter === 0;
    if (outcome !== 'left-before-picture') this.startedSinceEnter++;
    var d = records.deviceSummary();
    var record: records.TuneRecord = {
      kind: 'tune',
      testId: tune.testId,
      platform: d.platform,
      tvModel: d.tvModel,
      firmware: d.firmware,
      tizenVersion: d.tizenVersion,
      buildAccess: d.buildAccess,
      at: wallTime(),
      channel: tune.channel.name,
      target: safeTarget(tune.address),
      streamType: streamType(tune.address),
      codec: tune.codec,
      attempt: tune.attempt,
      // A tune the app made on its own is neither a start-up nor a switch a person waited for.
      startupMs: first && !automatic(tune.reason) ? fromSelection : null,
      channelSwitchMs: first || automatic(tune.reason) ? null : fromSelection,
      firstReportFromTuneMs: picture !== null ? Math.round(picture - tune.tuneAt) : null,
      playbackSucceeded: outcome === 'played' ? true : outcome === 'failed' ? false : null,
      errorCode: errorCode,
      result: result,
      outcome: outcome,
      measurement: MEASUREMENT,
      timing: {
        reason: tune.reason,
        selectionToTuneMs: Math.round(tune.tuneAt - tune.selectedAt),
        closePreviousMs: tune.closeMs,
        preparedMs: tune.preparedAt !== null ? Math.round(tune.preparedAt - tune.tuneAt) : null,
        playCalledMs: tune.playCalledAt !== null ? Math.round(tune.playCalledAt - tune.tuneAt) : null,
        firstPlaytimeMs: picture !== null ? Math.round(picture - tune.tuneAt) : null,
        playtimeAdvancedMs: tune.advancedAt !== null ? Math.round(tune.advancedAt - tune.tuneAt) : null,
        bufferingEvents: tune.buffering,
        headersNotSent: tune.notSent.length ? tune.notSent : null,
        errorDetail: tune.errorDetail,
        signals: tune.signals
      },
      streams: tune.streams
    };
    records.addTune(record);
    if (outcome === 'played') {
      var secs = record.firstReportFromTuneMs !== null ? (record.firstReportFromTuneMs / 1000).toFixed(1) : '?';
      this.message = 'Playing' + (tune.codec ? ' · ' + tune.codec : '') + ' · playing after ' + secs + ' s';
      this.onChange();
    }
    var waiters = this.waiters;
    this.waiters = [];
    for (var i = 0; i < waiters.length; i++) waiters[i](tune);
  }
}
