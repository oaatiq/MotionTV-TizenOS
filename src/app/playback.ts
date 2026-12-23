// One channel at a time through AVPlay, kept on screen as Android MotionTV (FluxTV) keeps it: detect,
// recover, and inform only once recovery is used up. The rules and their values are in core/recovery.ts:
//
//   - a channel that fails, to start or later, is tried again after 1, 2, 4, 8, 15 and 15 s (jittered);
//     only twice when the provider does not have it, answered that it is not on, or its stream does not
//     play; the count starts over once the channel has played 20 s without a stall;
//   - why, as FluxTV sorts it (core/recovery.ts, mapFailure): a channel that did not start has its
//     address asked once more by a plain request, after the player let it go, since AVPlay reports a
//     refusal, a missing channel and a server that is not there alike (platform/streamAnswer.ts); while
//     it is tried again the screen says so, with the reason's icon, in FluxTV's words;
//   - a start with no picture after 15 s is started again; buffering after the picture came gets 8 s,
//     and more while the buffer fills (up to 30 s); a play time that stops moving for 8 s is a hung player;
//   - AVPlay's first playback report is not a picture: buffering not over by then is watched as a stall is,
//     and a play time that never moves from there gets the channel started again, once;
//   - a live stream that ends after 10 s of play is connected again at once;
//   - once the tries are used up the problem is shown, and the channel is tried again every 30 s;
//   - a channel lost while the TV has no network waits for it, and plays again as soon as it is back;
//   - all of it only while Watch is on screen: leaving Watch, or the app hidden, stops it all and frees
//     the player and the provider connection.
// While the viewer zaps with CH+ or CH−, the next channel in the same direction is loaded in advance on
// AVPlay's second player as soon as the channel on reports playback (platform/avplay.ts), where the
// provider allows a second connection; that channel then shows in about 1 s instead of about 3. Should
// the channel on stall while the next one loads, or be lost soon after, the next one is let go, and not
// loaded again with this channel's tries; after two such stalls or losses, or one freeze, nothing more is
// loaded in advance until the app starts again: the channel on comes first.
// A test tune (Phase 0's AVPlay check) is never retried, and waits for AVPlay's own verdict.
//
// Every tune makes one record in the test plan's format: whether it played, how long from the person's
// choice to AVPlay's first playback report, how long from the player being handed the channel
// (comparable with Android MotionTV's "Picture in"), the codecs AVPlay reports, and AVPlay's own error
// code when it failed. A tune left before playback was reported is recorded as left and not counted, as
// on Android; tunes the app makes on its own are recorded with their reason and never counted as
// start-up or switch times.
//
// The audio is watched, for "picture but no sound": every track the stream has, read at play(); the
// audio playing, read again 5 s into play, every 30 s after, and on every AVPlay event; and AVPlay's
// events themselves. A change is logged, and each 'watched' record keeps them. The yellow key in Watch
// (soundCheck) reads it all once more, at the moment the viewer hears nothing, into a record of its own.
//
// Every time here ends at the first oncurrentplaytime callback after play(), confirmed when the play
// time moves on. Samsung documents that callback as the current playback time, not as a visible frame:
// until a filmed calibration (TEST-PROTOCOL.md) these are "time to first playback report", not
// "time to first picture".

import { AvPlayer, PlayerSignal, StreamEntry, PRELOAD_MAX_AGE_MS, codecName, audioTracks, audioNow } from '../platform/avplay';
import { now, wallTime, wallMsAt, sinceNavigationStart } from '../platform/clock';
import { streamRequestFor } from '../core/streamRequest';
import { safeTarget } from '../core/redact';
import { bufferPlan, BufferPlan } from '../core/buffering';
import {
  START_TIMEOUT_MS, TEST_START_LIMIT_MS, STABLE_PLAYBACK_MS, ENDED_AFTER_PLAY_MS, HEAL_ROUND_MS,
  NETWORK_LOSS_GRACE_MS, BUSY_GRACE_MS, PROBLEMS, Problem, Answer, Failure, RecoveryPolicy, SlowConnection,
  heals, mapFailure, asksProvider, hintFor, watchVerdict
} from '../core/recovery';
import { askStream } from '../platform/streamAnswer';
import { Channel } from './sources';
import { settings } from './settings';
import * as records from './records';

var TICK_MS = 1000;
/**
 * While a channel starts, a timer this often measures how late the page's thread runs it
 * (timing.mainThreadLateMs). A rough sign of JavaScript work in the way, not a bound on how long an
 * AVPlay callback waited: it looks from the handover to the first playback report only, reads up to
 * 50 ms short of the longest piece of work, and says nothing of AVPlay's own work.
 */
var LATE_PROBE_MS = 50;
/** A channel counts as starting, and background work waits for it (quiet.ts), this long at most. */
var STARTING_HOLD_MS = 10000;

/** How late, at [at], the lateness probe's timer due at tune.lateDue is: the longest so far is kept. */
function noteLate(tune: Tune, at: number): void {
  var late = Math.max(0, at - tune.lateDue);
  if (tune.lateMaxMs === null || late > tune.lateMaxMs) tune.lateMaxMs = late;
}

/**
 * A stall of the channel on that begins this soon after the next channel started loading is put down to
 * the preload: its first segments come then (about 4, docs/CHANNEL-START.md), and on a slow server they
 * take seconds. A judgment, not a measurement: no stall has yet been seen during a preload.
 */
export var PRELOAD_BURST_MS = 10000;
/**
 * A channel lost (it ended, failed, or stalled for good) is put down to the preload when its trouble began
 * this soon after the next one started loading: a provider that allows one stream may end the one on for
 * the second. It shows late: the next one is held 15 s at most, and AVPlay first plays out what it has
 * buffered (19 s were seen on the test TV). Without this, each try loaded the next channel again, and the
 * channel on was cut again, for as long as the viewer watched. The 30 s allowed are a judgment.
 */
export var PRELOAD_LOSS_MS = PRELOAD_MAX_AGE_MS + 30000;
/** Stalls and losses put down to the preload before nothing more is loaded in advance; a freeze needs only one. */
export var PRELOAD_STALLS_TO_PAUSE = 2;

/** The audio playing is read again this long after the first playback report, then every AUDIO_CHECK_EVERY_MS. */
export var AUDIO_FIRST_CHECK_MS = 5000;
export var AUDIO_CHECK_EVERY_MS = 30000;
/** An AVPlay event reads the audio again at most this often: a burst of events makes one or two reads. */
export var AUDIO_EVENT_GAP_MS = 1000;
/** How many audio changes and AVPlay events one tune keeps for its records. */
var MAX_AUDIO_CHANGES = 10;
var MAX_EVENTS = 30;

interface AudioChange {
  /** Since the first playback report. */
  afterMs: number;
  from: string | null;
  to: string | null;
  /** What read it: 'timer', 'event <type>', 'sound check'. */
  on: string;
}

/** Whether AVPlay said anything in [streams]: an empty list, or a call that failed, says nothing. */
function said(streams: StreamEntry[] | null): boolean {
  return !!streams && streams.length > 0 && !(streams.length === 1 && streams[0].type === 'error');
}

/** Tunes the app makes on its own, not a person's choice. */
function automatic(reason: string): boolean {
  return reason === 'auto-retry' || reason === 'auto-heal' || reason === 'network-back';
}

export var MEASUREMENT =
  'times end at the first AVPlay oncurrentplaytime callback after play(): a playback report, not a confirmed ' +
  'visible frame (AVPlay documents no first-frame event); calibrate against a filmed screen before calling it picture time';

/** 'stalled': it played, and is buffering now. */
export type Status = 'idle' | 'connecting' | 'playing' | 'stalled' | 'failed';

export interface PlaybackView {
  channel: Channel | null;
  status: Status;
  /** The waiting dots belong on screen: a channel starting or being tried again, or a stall past its grace. */
  busy: boolean;
  /** Said beside the dots: "Reconnecting…" while a channel that had played is brought back, else ''. */
  busyText: string;
  /**
   * Shown once the tries are used up: what is wrong, and what MotionTV does about it (FluxTV's
   * reconnecting screen). [healing]: tried again by itself; [notOn]: the provider says it is not on.
   */
  problem: { kind: Problem; title: string; hint: string; healing: boolean; notOn: boolean } | null;
  /** While the channel is tried again: why, for its icon, and what is said (FluxTV StreamNotice.Retrying). */
  retry: { problem: Problem; message: string } | null;
  /** The corner notice: "No network connection", "Slow connection", or ''. */
  notice: string;
  /** For the banner: the codecs and the start time, once the channel plays (the probe's measurement). */
  message: string;
  errorCode: string | null;
}

/**
 * What was loaded in advance for a channel when it was chosen: [state] ready (prepared), loading (still
 * preparing: it plays once it is), missed (another channel was loaded, or it had failed, or was held too
 * long) or none; [why] for missed and none; [heldMs] how long a preload had been loading.
 */
export interface InAdvance {
  state: 'ready' | 'loading' | 'missed' | 'none';
  why: string | null;
  heldMs: number | null;
}

/** How the channels of the app's first tune came: the list saved on the TV or a download, and when. */
export interface LineupFacts {
  saved: boolean;
  /** When the load was asked for and when it answered, in ms from the page's start. */
  askedMs: number;
  readyMs: number;
}

/**
 * A CH+ or CH− change as Watch saw it: what was loaded in advance for the channel at its last step
 * (a quick run is handed to AVPlay 400 or 700 ms later), and how many steps it took.
 */
export interface AtStep {
  state: 'ready' | 'loading' | 'missed' | 'none';
  steps: number;
}

/** What Watch knows of a change that the tune record keeps. */
export interface PlayExtras {
  /** For the first channel after launch: how the channels came. */
  lineup?: LineupFacts | null;
  /** The number the calibration clock showed beside the banner, to match a film to this tune. */
  selection?: number | null;
  atStep?: AtStep | null;
}

/** The app's first channel, until it plays or is given up: retries included (a "launch" record). */
interface Launch {
  key: string;
  channel: string;
  selectedAt: number;
  fromPageStartMs: number | null;
  lineup: LineupFacts | null;
  tries: number;
}

interface Stall {
  since: number;
  /** The start's own buffering, not over at the first playback report: watched as a stall, not counted as one. */
  start: boolean;
  /** The current window of STALL_TIMEOUT_MS, and AVPlay's buffering percentage when it opened. */
  windowStart: number;
  percentAtWindowStart: number;
  percent: number;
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
  /** The latest play time AVPlay reported, and when it last moved on: the watchdog's evidence. */
  lastPlaytime: number | null;
  lastProgressAt: number | null;
  /** When the play time first moved on: until then, nothing shows that the channel plays. */
  advancedAt: number | null;
  /** AVPlay said buffering-start, and not yet buffering-complete. */
  buffersNow: boolean;
  /** When the last stall ended: the play time has its while to move on from there (core/recovery, watchVerdict). */
  resumedAt: number | null;
  /** Since when it has played without a stall (null while stalled). */
  steadySince: number | null;
  /** The channel to load in advance once this one plays (the next one while zapping), and whether it was asked. */
  next: Channel | null;
  preloadAsked: boolean;
  /** When the next channel started loading, if it did; and the stalls of this one that began meanwhile. */
  preloadStartedAt: number | null;
  stallsWhileLoadingNext: number;
  /** The next channel was let go because this one stalled, froze or was lost while it loaded, or soon after. */
  preloadLetGo: boolean;
  /** Why the next channel was not loaded when it was asked for, if it was not. */
  nextSkipped: string | null;
  /** What was loaded in advance for this channel when it was handed to AVPlay (step 4 of docs/CHANNEL-START.md). */
  inAdvance: InAdvance;
  /** For a CH+ or CH− change: the same at its last step, and its steps. */
  atStep: AtStep | null;
  /** The calibration clock's number for this selection; null for a tune the app made on its own. */
  selectionNo: number | null;
  /** The longest the page's thread was late, between the handover and the first report or failure. */
  lateMaxMs: number | null;
  lateTimer: any;
  /** When the lateness probe's timer is due (now()). */
  lateDue: number;
  /** The start and resume buffers handed to AVPlay; null: the TV's own. */
  buffer: BufferPlan | null;
  /** Every track AVPlay listed at play(); the audio playing then, now, and its changes; AVPlay's events. */
  tracks: StreamEntry[] | null;
  audioAtStart: string | null;
  audio: string | null;
  /**
   * Whether AVPlay has said anything of the streams yet: an empty list is no information, not "no
   * audio". The first list it gives is the baseline, [audioFirstReadMs] after the first report (0: at play()).
   */
  audioKnown: boolean;
  audioFirstReadMs: number | null;
  audioCheckedAt: number | null;
  /** The one read of the audio waiting after an AVPlay event, if any. */
  audioCheckTimer: any;
  audioChanges: AudioChange[];
  events: { afterMs: number; type: string; data: string }[];
  eventCount: number;
  /** Set when this tune switched to a channel loaded in advance: how long it was held, and whether it was ready. */
  preload: { heldMs: number; prepared: boolean } | null;
  stall: Stall | null;
  preparedAt: number | null;
  playCalledAt: number | null;
  closeMs: number | null;
  buffering: number;
  rebuffers: number;
  rebufferMs: number;
  codec: string | null;
  streams: any;
  errorCode: string | null;
  errorDetail: string | null;
  recorded: boolean;
  left: boolean;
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

/**
 * What the controller asks of the world beyond the player, given in tests: [ask], the provider's answer
 * to a channel's address; [explainRefusal], what the account's sign-in says of a refusal.
 */
export interface Helpers {
  ask?: (url: string, done: (answer: Answer) => void) => void;
  explainRefusal?: (done: (hint: string | null) => void) => void;
}

export class Playback {
  private tune: Tune | null = null;
  private status: Status = 'idle';
  private message = '';
  private problem: Problem | null = null;
  /** Said while the channel is tried again; null: the dots alone. */
  private retry: { problem: Problem; message: string } | null = null;
  /** The provider's refusal named its screen limit. */
  private limitReported = false;
  /** What the account's sign-in says of a refusal; it stands until a channel plays. */
  private accountHint: string | null = null;
  private ask: (url: string, done: (answer: Answer) => void) => void;
  private explainRefusal: (done: (hint: string | null) => void) => void;
  /** The channel had a picture and lost it: its tries say "Reconnecting…". */
  private lostPicture = false;
  private policy = new RecoveryPolicy();
  private slow = new SlowConnection();
  private startedSinceEnter = 0;
  private attempts: { [key: string]: number } = {};
  private ticker: any = null;
  private retryTimer: any = null;
  private healTimer: any = null;
  /**
   * How the last background try failed (decide's note: AVPlay's code, the problem, the provider's answer
   * with its status words, and whether it named the screen limit), and how many have failed since the
   * tries were used up: a try that fails as the last one did is not written again (FluxTV's
   * failAndKeepTrying), so that a channel left failing overnight does not fill the records with the
   * same line every 30 s. A changed answer is written, even under the same status.
   */
  private healFailure: string | null = null;
  private healRounds = 0;
  private busyTimer: any = null;
  private noticeTimer: any = null;
  private shownNotice = '';
  /** As the TV last said; a channel lost while offline waits for the network rather than spend its tries. */
  private online = true;
  private offlineSince: number | null = null;
  private waitingForNetwork = false;
  private waiters: ((r: Tune | null) => void)[] = [];
  private screensaver: (on: boolean) => void;
  /**
   * Stalls and losses of the channel on put down to a preload, in this run of the app, and whether any was
   * a loss; and why preloading stopped, if it did.
   */
  private preloadStalls = 0;
  private preloadLost = false;
  private preloadStopped: string | null = null;
  /**
   * Channels started again because their play time never moved from the first report (tick), by key: once
   * each in this run of the app, until it is seen to move.
   */
  private stillRestarted: { [key: string]: boolean } = {};
  /** No channel chosen yet in this run of the app: the next is the launch's. */
  private firstOfRun = true;
  private launch: Launch | null = null;

  /**
   * [allowPreload] says whether the next channel may be loaded in advance now: the setting, and a
   * provider that allows a second connection.
   */
  constructor(private player: AvPlayer, private onChange: () => void, screensaver: (on: boolean) => void,
    private allowPreload: () => boolean = function () { return false; }, helpers?: Helpers) {
    this.screensaver = screensaver;
    this.ask = helpers && helpers.ask ? helpers.ask : function (url, done) { askStream(url, done); };
    this.explainRefusal = helpers && helpers.explainRefusal ? helpers.explainRefusal : function (done) { done(null); };
  }

  view(): PlaybackView {
    var t = now();
    var tune = this.tune;
    // A start still buffering at its first report is waited for as before it: its dots do not go and come back.
    var longStall = this.status === 'stalled' && !!tune && !!tune.stall && (tune.stall.start || t - tune.stall.since >= BUSY_GRACE_MS);
    var busy = this.status === 'connecting' || longStall;
    var p = this.problem;
    var text = p ? PROBLEMS[p] : null;
    this.shownNotice = this.notice(t);
    return {
      channel: tune ? tune.channel : null,
      status: this.status,
      busy: busy,
      busyText: this.status === 'connecting' && this.lostPicture ? 'Reconnecting…' : '',
      problem: p && text ? { kind: p, title: text.title, hint: hintFor(p, this.limitReported, this.accountHint), healing: text.healing, notOn: text.notOn } : null,
      retry: this.status === 'connecting' ? this.retry : null,
      notice: this.shownNotice,
      message: this.message,
      errorCode: tune ? tune.errorCode : null
    };
  }

  private notice(t: number): string {
    if (!this.online && this.offlineSince !== null && t - this.offlineSince >= NETWORK_LOSS_GRACE_MS && this.problem !== 'no-network') {
      return 'No network connection';
    }
    if ((this.status === 'playing' || this.status === 'stalled') && this.slow.slow(t)) return 'Slow connection';
    return '';
  }

  /** Whether this TV can load a channel in advance (two players); null until the first tune says. */
  preloadSupport(): boolean | null {
    return this.player.canPreload();
  }

  /** Why nothing is loaded in advance any more in this run of the app (the channel on stalled meanwhile), or null. */
  preloadPaused(): string | null {
    return this.preloadStopped;
  }

  /** The person changed the setting: loading in advance may start again, its count of stalls afresh. */
  preloadAgain(): void {
    if (this.preloadStopped) records.info('Next channel in advance: allowed again from Setup');
    this.preloadStopped = null;
    this.preloadStalls = 0;
    this.preloadLost = false;
  }

  /** The next tune is the first after entering Watch: its time is a start-up time. */
  entered(): void {
    this.startedSinceEnter = 0;
  }

  /**
   * Plays [channel], as chosen by a person at [selectedAt] (monotonic clock), or by the app itself.
   * [next]: the channel to load in advance once this one plays (the next one in a zap's direction).
   * [extras]: what Watch knows of the change, for the records.
   */
  play(channel: Channel, selectedAt: number, reason: string, testId: string | null, next?: Channel | null, extras?: PlayExtras): void {
    var before = this.tune;
    this.leave();
    this.followLaunch(channel, selectedAt, reason, testId, extras ? extras.lineup || null : null);
    if (!automatic(reason)) {
      this.policy.reset();
      this.slow.reset();
      this.lostPicture = false;
      this.retry = null;
      this.limitReported = false;
      this.healFailure = null;
      this.healRounds = 0;
    }
    // A try made once the tries were used up runs under the problem shown, until the picture comes.
    var healing = reason === 'auto-heal';
    if (!healing) this.problem = null;
    this.waitingForNetwork = false;
    var s = settings();
    var req = streamRequestFor(channel.entry, s.userAgent);
    var notSent: string[] = [];
    for (var name in req.headers) if (Object.prototype.hasOwnProperty.call(req.headers, name)) notSent.push(name);
    this.attempts[channel.key] = (this.attempts[channel.key] || 0) + 1;
    var buffer = bufferPlan(s.startBufferSeconds);
    var tune: Tune = {
      id: 0, channel: channel, reason: reason, testId: testId, selectedAt: selectedAt, tuneAt: now(),
      attempt: this.attempts[channel.key], signals: [], firstPlaytimeAt: null,
      lastPlaytime: null, lastProgressAt: null, advancedAt: null, buffersNow: false, resumedAt: null, steadySince: null, stall: null,
      next: next || null, preloadAsked: false, preloadStartedAt: null, stallsWhileLoadingNext: 0, preloadLetGo: false, nextSkipped: null,
      // AVPlay says, as the channel is handed to it, when a preload was ready, loading or missed.
      inAdvance: { state: 'none', why: this.nothingLoaded(before, channel), heldMs: null },
      atStep: extras && extras.atStep ? extras.atStep : null,
      selectionNo: extras && typeof extras.selection === 'number' ? extras.selection : null, lateMaxMs: null, lateTimer: null, lateDue: 0, buffer: buffer,
      tracks: null, audioAtStart: null, audio: null, audioKnown: false, audioFirstReadMs: null, audioCheckedAt: null, audioCheckTimer: null, audioChanges: [], events: [], eventCount: 0, preload: null,
      preparedAt: null, playCalledAt: null, closeMs: null, buffering: 0, rebuffers: 0, rebufferMs: 0,
      codec: null, streams: null, errorCode: null, errorDetail: null, recorded: false, left: false, outcome: null,
      address: req.address, notSent: notSent
    };
    this.tune = tune;
    this.status = healing ? 'failed' : 'connecting';
    this.message = '';
    this.onChange();
    var self = this;
    var ticker = setInterval(function () {
      if (self.tune !== tune || tune.errorCode) clearInterval(ticker);
      else self.tick(tune);
    }, TICK_MS);
    this.ticker = ticker;
    tune.id = this.player.tune({ url: req.address, userAgent: req.userAgent, buffer: buffer }, function (signal) {
      self.signal(tune, signal);
    });
    this.probeLateness(tune);
  }

  /**
   * Whether a channel has been handed to AVPlay and has neither played nor failed yet, for 10 s at most:
   * background work waits meanwhile (quiet.ts).
   */
  starting(): boolean {
    var tune = this.tune;
    return !!tune && !tune.left && tune.firstPlaytimeAt === null && tune.errorCode === null && now() - tune.tuneAt < STARTING_HOLD_MS;
  }

  /**
   * Measures how late the page's thread runs a timer, every LATE_PROBE_MS, from the handover until
   * [tune] plays, fails or is left (endLateness), 10 s at most.
   */
  private probeLateness(tune: Tune): void {
    var self = this;
    tune.lateMaxMs = 0;
    tune.lateDue = now() + LATE_PROBE_MS;
    function check(): void {
      tune.lateTimer = null;
      // Ended without endLateness (should not happen): nothing after the end is counted.
      if (self.tune !== tune || tune.left || tune.firstPlaytimeAt !== null || tune.errorCode !== null) return;
      var t = now();
      noteLate(tune, t);
      if (t - tune.tuneAt >= STARTING_HOLD_MS) return;
      tune.lateDue = t + LATE_PROBE_MS;
      tune.lateTimer = setTimeout(check, LATE_PROBE_MS);
    }
    tune.lateTimer = setTimeout(check, LATE_PROBE_MS);
  }

  /**
   * The start is over at [at] (the first playback report, a failure, leaving): the probe stops, and a
   * timer due before [at] that has not run yet counts as late up to [at], not up to whenever the work
   * released by the start (quiet.ts) lets it run.
   */
  private endLateness(tune: Tune, at: number): void {
    if (tune.lateTimer === null) return;
    clearTimeout(tune.lateTimer);
    tune.lateTimer = null;
    noteLate(tune, at);
  }

  /** Stops playing (leaving Watch, the app hidden): every timer ends, and the player is released. */
  stop(reason: string): void {
    if (!this.tune) return;
    records.info('Playback stopped: ' + reason);
    this.leave();
    this.endLaunch(null, 'left before a picture: ' + reason);
    this.player.stop();
    this.tune = null;
    this.policy.reset();
    this.slow.reset();
    this.lostPicture = false;
    this.problem = null;
    this.retry = null;
    this.limitReported = false;
    this.accountHint = null;
    this.healFailure = null;
    this.healRounds = 0;
    this.waitingForNetwork = false;
    this.status = 'idle';
    this.message = '';
    this.screensaver(true);
    this.onChange();
  }

  /**
   * The TV's network went away or came back. Back, a channel lost meanwhile plays again at once, with
   * its tries whole: so does one that failed, or waits for a try, since the outage may have been why.
   */
  networkChanged(online: boolean): void {
    var self = this;
    if (!online) {
      if (this.online) {
        this.online = false;
        this.offlineSince = now();
        clearTimeout(this.noticeTimer);
        // Said only should it last: a short loss that the buffer covers is no news.
        this.noticeTimer = setTimeout(function () { self.onChange(); }, NETWORK_LOSS_GRACE_MS + 50);
      }
      return;
    }
    var was = this.online;
    this.online = true;
    this.offlineSince = null;
    clearTimeout(this.noticeTimer);
    if (!was) this.onChange();
    var tune = this.tune;
    if (!tune || tune.testId || (!this.waitingForNetwork && tune.errorCode === null)) return;
    records.info('Network back: ' + tune.channel.name + ' is opened again');
    // Its tries start afresh, and so does the count of background tries: what follows is not one of them.
    this.policy.reset();
    this.healFailure = null;
    this.healRounds = 0;
    this.play(tune.channel, now(), 'network-back', null, this.nextAfterTry(tune));
  }

  /** Resolves with the current tune's record once it has one (played or failed), or null after [ms]. */
  outcome(ms: number): Promise<{ succeeded: boolean; codec: string | null; firstReportMs: number | null; detail: string } | null> {
    var self = this;
    return new Promise(function (resolve) {
      var waiter = function (t: Tune | null): void {
        clearTimeout(timer);
        resolve(t ? {
          succeeded: t.outcome === 'played',
          codec: t.codec,
          firstReportMs: t.firstPlaytimeAt !== null ? Math.round(t.firstPlaytimeAt - t.tuneAt) : null,
          detail: t.outcome === 'played' ? 'played' : (t.errorCode || t.outcome || 'unknown') + (t.errorDetail ? ' (' + t.errorDetail + ')' : '')
        } : null);
      };
      // Past [ms], the waiter goes too: nothing is kept for a record that never came.
      var timer = setTimeout(function () {
        var at = self.waiters.indexOf(waiter);
        if (at >= 0) self.waiters.splice(at, 1);
        resolve(null);
      }, ms);
      self.waiters.push(waiter);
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
        if (said(s.data)) {
          tune.audio = tune.audioAtStart = audioNow(s.data);
          tune.audioKnown = true;
          tune.audioFirstReadMs = 0;
        }
        break;
      case 'track-info':
        this.tracksRead(tune, s.data);
        break;
      case 'event':
        this.avplayEvent(tune, s);
        break;
      case 'preload-used':
        tune.preload = { heldMs: s.data.heldMs, prepared: s.data.prepared };
        tune.inAdvance = { state: s.data.prepared ? 'ready' : 'loading', why: null, heldMs: s.data.heldMs };
        break;
      case 'preload-missed':
        tune.inAdvance = { state: 'missed', why: s.data.why, heldMs: s.data.heldMs };
        break;
      case 'buffering-start':
        tune.buffering++;
        tune.buffersNow = true;
        // Before the picture, buffering is the start itself; after it, a stall.
        if (tune.firstPlaytimeAt !== null && !tune.stall) this.stallBegan(tune, s.at, false);
        break;
      case 'buffering-progress':
        if (tune.stall && typeof s.data === 'number') tune.stall.percent = s.data;
        break;
      case 'buffering-complete':
        tune.buffersNow = false;
        if (tune.stall) this.stallEnded(tune, s.at);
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
        this.fail(tune, 'STREAM_COMPLETED', 'onstreamcompleted (a live stream ended)');
        break;
    }
  }

  /** AVPlay buffers since [at]; [start]: it did before the first report too, and the start goes on (Stall.start). */
  private stallBegan(tune: Tune, at: number, start: boolean): void {
    if (!start) tune.rebuffers++;
    tune.stall = { since: at, start: start, windowStart: at, percentAtWindowStart: 0, percent: 0 };
    tune.steadySince = null;
    this.status = 'stalled';
    if (!start) records.warn('Rebuffering on ' + tune.channel.name);
    if (this.loadingNext(tune, at, PRELOAD_BURST_MS)) {
      tune.stallsWhileLoadingNext++;
      this.preloadHurt(tune, 'stall');
    }
    // Nothing is shown for a short stall; past the grace, the waiting dots.
    var self = this;
    clearTimeout(this.busyTimer);
    this.busyTimer = setTimeout(function () { if (self.tune === tune && tune.stall) self.onChange(); }, BUSY_GRACE_MS + 20);
  }

  private stallEnded(tune: Tune, at: number): void {
    var stall = tune.stall;
    if (!stall) return;
    tune.stall = null;
    tune.steadySince = at;
    tune.resumedAt = at;
    if (!stall.start) {
      tune.rebufferMs += at - stall.since;
      this.slow.stalled(stall.since, at - stall.since);
    }
    clearTimeout(this.busyTimer);
    if (this.status === 'stalled') this.status = 'playing';
    this.onChange();
    if (stall.start) this.preloadSoon(tune);
  }

  private playtime(tune: Tune, s: PlayerSignal): void {
    var movedOn = tune.lastPlaytime !== null && s.data > tune.lastPlaytime;
    if (tune.lastPlaytime === null || s.data !== tune.lastPlaytime) {
      tune.lastProgressAt = s.at;
      // Playing on is the end of a stall, even should AVPlay never say buffering-complete.
      if (tune.stall && tune.lastPlaytime !== null) this.stallEnded(tune, s.at);
    }
    tune.lastPlaytime = s.data;
    if (tune.firstPlaytimeAt === null) {
      tune.firstPlaytimeAt = s.at;
      this.endLateness(tune, s.at);
      tune.steadySince = s.at;
      this.status = 'playing';
      this.problem = null;
      this.retry = null;
      this.limitReported = false;
      this.accountHint = null;
      if (this.healRounds) records.info(tune.channel.name + ' plays again after ' + this.healRounds + ' background tries');
      this.healFailure = null;
      this.healRounds = 0;
      this.lostPicture = false;
      this.screensaver(false);
      if (this.launch && this.launch.key === tune.channel.key) this.endLaunch(s.at, null);
      if (tune.buffersNow) this.stallBegan(tune, s.at, true);
      this.onChange();
      this.preloadSoon(tune);
      return;
    }
    if (tune.advancedAt === null && movedOn) {
      tune.advancedAt = s.at;
      this.stillRestarted[tune.channel.key] = false;
      if (!tune.recorded) this.record(tune, 'played', 'PASS', null);
    }
  }

  /** The next channel, if there is one, starts loading on the next turn: not from inside AVPlay's own callback. */
  private preloadSoon(tune: Tune): void {
    if (!tune.next) return;
    var self = this;
    setTimeout(function () { self.preloadNext(tune); }, 0);
  }

  /**
   * Once the channel on has reported playback, the next one in the zap's direction is loaded in advance,
   * once per change. Earlier versions waited for the play time to move, about 0.5 s later, or a second.
   * Not while the channel on still buffers its start: it needs the connection, and the next one waits.
   */
  private preloadNext(tune: Tune): void {
    var next = tune.next;
    if (!next || tune.preloadAsked || this.tune !== tune || tune.errorCode !== null) return;
    if (tune.stall && tune.stall.start) return; // asked again once that is over (stallEnded)
    tune.preloadAsked = true;
    if (this.preloadStopped) {
      tune.nextSkipped = 'paused: ' + this.preloadStopped;
      return;
    }
    if (!this.allowPreload()) {
      tune.nextSkipped = 'not allowed: off in Setup, or the provider allows one connection';
      return;
    }
    var s = settings();
    var req = streamRequestFor(next.entry, s.userAgent);
    if (this.player.preload({ url: req.address, userAgent: req.userAgent, buffer: bufferPlan(s.startBufferSeconds) })) {
      tune.preloadStartedAt = now();
      records.info('Loading the next channel in advance: ' + next.name);
    } else {
      tune.nextSkipped = this.player.canPreload() === false ? 'this TV keeps to one player' : 'not opened: memory short, or AVPlay refused it';
    }
  }

  /**
   * Why nothing was loaded in advance for [channel], chosen after [before], should AVPlay have no preload
   * to report: for the records, which count how often the next channel is ready when chosen.
   */
  private nothingLoaded(before: Tune | null, channel: Channel): string {
    if (!before) return 'no channel before';
    if (!before.next) return 'nothing was to load after the channel before';
    if (before.next.key !== channel.key) return 'another channel was to load';
    if (!before.preloadAsked) return before.errorCode !== null ? 'the channel before failed' : 'the channel before had not played yet';
    if (before.nextSkipped) return before.nextSkipped;
    if (before.preloadLetGo) return 'let go: the channel before stalled, froze or was lost while it loaded';
    var why = this.player.letGoReason();
    return why ? 'let go: ' + why : 'let go';
  }

  /**
   * The channel to load in advance once a try of [tune]'s own channel plays: the one it had, so that the
   * next zap after a recovery is not cold. Not when loading it made this channel stall or freeze, or may
   * have cost it its stream: that would happen again at each try. The rules are checked again before it is
   * loaded: the setting, the provider, a pause, the memory free.
   */
  private nextAfterTry(tune: Tune): Channel | null {
    return tune.preloadLetGo ? null : tune.next;
  }

  /** What is loaded in advance for [channel] now, for Watch to note at each step of a zap. */
  inAdvanceNow(channel: Channel): 'ready' | 'loading' | 'missed' | 'none' {
    return this.player.preloadState(streamRequestFor(channel.entry, settings().userAgent).address);
  }

  /**
   * A newer list replaced the channels: the channel on, and the one to load next, become [find]'s for
   * their keys, so that a try, a background try or the next preload goes to the address the new list
   * has. One gone from the list stays as it is (the screen moves off it).
   */
  channelsRefreshed(find: (key: string) => Channel | null): void {
    var tune = this.tune;
    if (!tune) return;
    var on = find(tune.channel.key);
    if (on) tune.channel = on;
    if (tune.next) {
      var next = find(tune.next.key);
      if (next) tune.next = next;
    }
  }

  /**
   * The provider's connections this TV surely holds now: the channel on, once it has played and while
   * it has not failed, and the next one loaded in advance, once it is ready. A provider's count of the
   * account's connections taken now includes them (sources.secondConnectionAllowed). One just opened,
   * or still loading, is left out: a count it is not yet in must not make room that is not there.
   */
  ownConnections(): number {
    var tune = this.tune;
    if (!tune || tune.left || tune.errorCode !== null || tune.firstPlaytimeAt === null) return 0;
    if (!tune.next || tune.preloadStartedAt === null || tune.preloadLetGo) return 1;
    return this.inAdvanceNow(tune.next) === 'ready' ? 2 : 1;
  }

  /**
   * Follows the app's first channel from its choice until it plays, through the automatic tries, so
   * that a launch that needed a second try is counted, and one that never played is said. A person's
   * own choice before the picture ends it, unplayed.
   */
  private followLaunch(channel: Channel, selectedAt: number, reason: string, testId: string | null, lineup: LineupFacts | null): void {
    if (testId) return;
    if (this.launch && !automatic(reason)) {
      this.endLaunch(null, channel.key === this.launch.key ? 'chosen again before a picture' : 'another channel chosen before a picture');
    }
    if (this.firstOfRun && !automatic(reason)) {
      this.firstOfRun = false;
      this.launch = { key: channel.key, channel: channel.name, selectedAt: selectedAt, fromPageStartMs: sinceNavigationStart(selectedAt), lineup: lineup, tries: 0 };
    }
    if (this.launch && this.launch.key === channel.key) this.launch.tries++;
  }

  /** The launch's record: played at [pictureAt] (its first playback report), or given up for [why]. */
  private endLaunch(pictureAt: number | null, why: string | null): void {
    var l = this.launch;
    if (!l) return;
    this.launch = null;
    var d = records.deviceSummary();
    records.addRaw({
      kind: 'launch', at: wallTime(), platform: d.platform, tvModel: d.tvModel, buildAccess: d.buildAccess, channel: l.channel,
      played: pictureAt !== null, why: why, tries: l.tries,
      // From the page's start: the selection; how the channels came; from the selection to the first report.
      fromPageStartMs: l.fromPageStartMs, lineup: l.lineup,
      toFirstReportMs: pictureAt !== null ? Math.round(pictureAt - l.selectedAt) : null,
      waitedMs: Math.round((pictureAt !== null ? pictureAt : now()) - l.selectedAt)
    });
  }

  /** Whether [tune]'s next channel started loading at most [within] ms before [at], and was not let go for this one since. */
  private loadingNext(tune: Tune, at: number, within: number): boolean {
    return tune.preloadStartedAt !== null && !tune.preloadLetGo && at >= tune.preloadStartedAt && at - tune.preloadStartedAt <= within;
  }

  /**
   * The channel on stalled or froze while the next one loaded, or was lost then or soon after: the next one
   * is let go at once, so that the channel on has the connection to itself. Two such stalls or losses in
   * this run of the app, or one freeze, and nothing more is loaded in advance until it starts again or the
   * setting is changed in Setup.
   */
  private preloadHurt(tune: Tune, how: 'stall' | 'freeze' | 'loss'): void {
    var what = how === 'stall' ? 'stalled' : how === 'freeze' ? 'froze' : 'was lost';
    tune.preloadLetGo = true;
    // A lost channel's players are both let go on the next turn (release): not from inside AVPlay's own callback.
    if (how !== 'loss') this.player.cancelPreload('the channel on ' + what + ' while it loaded');
    if (how !== 'freeze') this.preloadStalls++;
    if (how === 'loss') this.preloadLost = true;
    records.warn('The channel on ' + what + ' while the next one loaded', {
      channel: tune.channel.name, stalls: this.preloadStalls, sinceLoadMs: tune.preloadStartedAt !== null ? Math.round(now() - tune.preloadStartedAt) : null
    });
    if (this.preloadStopped) return;
    if (how === 'freeze' || this.preloadStalls >= PRELOAD_STALLS_TO_PAUSE) {
      this.preloadStopped = how === 'freeze' ? 'the channel on froze while the next one loaded'
        : 'the channel on ' + (this.preloadLost ? 'stalled or was lost ' : 'stalled ') + this.preloadStalls + ' times while the next one loaded';
      records.warn('Next channel no longer loaded in advance until the app starts again: ' + this.preloadStopped);
    }
  }

  /** AVPlay listed every track at play(): a stream with more than one audio track, or none, is noted. */
  private tracksRead(tune: Tune, tracks: StreamEntry[]): void {
    tune.tracks = tracks;
    var audio = audioTracks(tracks);
    // No audio only where AVPlay listed something: the tracks, or failing them the streams playing.
    var none = said(tracks) ? !audio.length : tune.audioKnown && tune.audio === null;
    if (audio.length > 1) {
      records.info(tune.channel.name + ' has ' + audio.length + ' audio tracks', { tracks: audio, playing: tune.audio });
    } else if (none) {
      records.warn(tune.channel.name + ': AVPlay reports no audio track', { tracks: tracks.length, codec: tune.codec });
    }
  }

  /** AVPlay's onevent: kept for the records; once the channel plays, the audio is read again after it. */
  private avplayEvent(tune: Tune, s: PlayerSignal): void {
    tune.eventCount++;
    var type = s.data && s.data.type !== undefined ? String(s.data.type) : '?';
    if (tune.events.length < MAX_EVENTS) {
      var data = s.data && s.data.data !== undefined && s.data.data !== null ? String(s.data.data) : '';
      tune.events.push({ afterMs: Math.round(s.at - tune.tuneAt), type: type, data: data.slice(0, 160) });
    }
    if (tune.firstPlaytimeAt === null || tune.audioCheckTimer !== null) return;
    // One read waiting at most, AUDIO_EVENT_GAP_MS after the last; never from inside AVPlay's own callback.
    var since = tune.audioCheckedAt === null ? AUDIO_EVENT_GAP_MS : now() - tune.audioCheckedAt;
    var self = this;
    tune.audioCheckTimer = setTimeout(function () {
      tune.audioCheckTimer = null;
      self.checkAudio(tune, 'event ' + type);
    }, Math.max(0, AUDIO_EVENT_GAP_MS - since));
  }

  /** Reads the audio playing again, and notes it if it changed. Not during a stall, when AVPlay may say nothing. */
  private checkAudio(tune: Tune, on: string): void {
    if (this.tune !== tune || tune.errorCode !== null || tune.firstPlaytimeAt === null || tune.stall) return;
    var t = now();
    tune.audioCheckedAt = t;
    var streams = this.player.streamInfo();
    if (!said(streams)) return;
    this.noteAudio(tune, audioNow(streams), on, t);
  }

  /** The audio AVPlay says plays now: the baseline, if it is the first it said; else a change, if it changed. */
  private noteAudio(tune: Tune, audio: string | null, on: string, t: number): void {
    if (!tune.audioKnown) {
      tune.audioKnown = true;
      tune.audio = tune.audioAtStart = audio;
      tune.audioFirstReadMs = Math.round(t - (tune.firstPlaytimeAt as number));
      return;
    }
    if (audio === tune.audio) return;
    var change: AudioChange = { afterMs: Math.round(t - (tune.firstPlaytimeAt as number)), from: tune.audio, to: audio, on: on };
    if (tune.audioChanges.length < MAX_AUDIO_CHANGES) tune.audioChanges.push(change);
    tune.audio = audio;
    records.warn('Audio changed on ' + tune.channel.name + ' after ' + Math.round(change.afterMs / 1000) + ' s', change);
  }

  /**
   * The viewer hears no sound now (the yellow key in Watch): the audio and every track, as AVPlay has
   * them at this moment, go into a 'sound-check' record with what this tune saw of its audio so far.
   * Returns what the banner says, or null with no channel on.
   */
  soundCheck(): string | null {
    var tune = this.tune;
    if (!tune) return null;
    var t = now();
    var streams = this.player.streamInfo();
    var tracks = this.player.trackInfo();
    var read = said(streams);
    var audio = read ? audioNow(streams) : tune.audio;
    if (read && tune.firstPlaytimeAt !== null && !tune.stall && tune.errorCode === null) this.noteAudio(tune, audio, 'sound check', t);
    var all = audioTracks(said(tracks) ? tracks : tune.tracks || []);
    records.addRaw({
      kind: 'sound-check', at: wallTime(), tvModel: records.deviceSummary().tvModel, channel: tune.channel.name,
      status: this.status, watchedMs: tune.firstPlaytimeAt !== null ? Math.round(t - tune.firstPlaytimeAt) : null,
      codec: tune.codec, streamsRead: read, audio: read ? audio : null, lastKnownAudio: tune.audioKnown ? tune.audio : null,
      audioAtStart: tune.audioAtStart, audioFirstReadMs: tune.audioFirstReadMs, audioTracks: all, audioChanges: tune.audioChanges,
      events: tune.events.slice(-10), eventCount: tune.eventCount, streams: streams, tracks: tracks
    });
    records.warn('Sound check on ' + tune.channel.name, { audio: read ? audio : 'not said', tracks: all, changes: tune.audioChanges.length });
    var found = !read ? 'AVPlay gave no stream information' : audio || 'AVPlay reports no audio';
    return 'Sound check noted: ' + found + (all.length > 1 ? ' · ' + all.length + ' audio tracks' : '');
  }

  /** Every second while a tune is on: its start, its stalls, its play time, the count of tries, the notices. */
  private tick(tune: Tune): void {
    var t = now();
    if (tune.firstPlaytimeAt === null) {
      var limit = tune.testId ? TEST_START_LIMIT_MS : START_TIMEOUT_MS;
      if (t - tune.tuneAt >= limit) {
        this.fail(tune, 'START_TIMEOUT', 'no oncurrentplaytime and no AVPlay error within ' + Math.round(t - tune.tuneAt) + ' ms');
      }
      return;
    }
    if (tune.audioCheckedAt === null ? t - tune.firstPlaytimeAt >= AUDIO_FIRST_CHECK_MS : t - tune.audioCheckedAt >= AUDIO_CHECK_EVERY_MS) {
      this.checkAudio(tune, 'timer');
    }
    if (this.policy.attempt > 0 && tune.steadySince !== null && t - tune.steadySince >= STABLE_PLAYBACK_MS) {
      records.info('Steady again after ' + this.policy.attempt + ' tries: ' + tune.channel.name);
      this.policy.reset();
    }
    var verdict = watchVerdict(tune.lastProgressAt !== null ? tune.lastProgressAt : tune.firstPlaytimeAt, tune.stall, t, tune.resumedAt);
    // A play time that never moved from the first report: a picture that never came, or a stream that
    // reports it so with its picture fine. Nothing here tells which, so the channel is started again once.
    // Should it stay put again, it is left as it is, and recorded as neither played nor failed. (A test
    // tune is there to say whether it plays: that one failed.)
    if (verdict === 'frozen' && tune.advancedAt === null && !tune.testId) {
      if (this.stillRestarted[tune.channel.key]) {
        verdict = 'ok';
        if (!tune.recorded) this.record(tune, 'played', 'INCONCLUSIVE', null);
      } else {
        this.stillRestarted[tune.channel.key] = true;
      }
    }
    var stall = tune.stall;
    if (verdict === 'stall-extend' && stall) {
      records.info('Still buffering, and filling: waiting on', { channel: tune.channel.name, ms: Math.round(t - stall.since), percent: stall.percent });
      stall.windowStart = t;
      stall.percentAtWindowStart = stall.percent;
    } else if (verdict === 'stall-timeout' && stall) {
      this.fail(tune, 'STALL_TIMEOUT', 'buffering for ' + Math.round(t - stall.since) + ' ms, at ' + stall.percent + ' %');
      return;
    } else if (verdict === 'frozen') {
      // A play time that stopped as the next channel began to load: the second player took the first's
      // picture, as it did on the test TV without PREBUFFER_MODE.
      // AVPlay reports the play time about twice a second, so the last report can come just before.
      // One that never moved may be the stream's own doing: a loss (fail), of which it takes two.
      var stoppedAt = tune.lastProgressAt || t;
      var loadAt = tune.preloadStartedAt;
      if (loadAt !== null && !tune.preloadLetGo && tune.advancedAt !== null && stoppedAt >= loadAt - TICK_MS && stoppedAt - loadAt <= PRELOAD_BURST_MS) this.preloadHurt(tune, 'freeze');
      this.fail(tune, 'FROZEN', 'play time stuck at ' + tune.lastPlaytime + ' ms for ' + Math.round(t - stoppedAt) + ' ms');
      return;
    }
    if (this.notice(t) !== this.shownNotice) this.onChange();
  }

  private fail(tune: Tune, code: string, detail: string): void {
    if (tune.errorCode || this.tune !== tune) return;
    var t = now();
    this.endLateness(tune, t);
    tune.errorCode = code;
    tune.errorDetail = detail;
    clearTimeout(this.busyTimer);
    // Its trouble began now, or with the stall it did not come out of.
    var began = tune.stall ? tune.stall.since : t;
    if (tune.stall) {
      if (!tune.stall.start) tune.rebufferMs += t - tune.stall.since;
      tune.stall = null;
    }
    var hadPicture = tune.firstPlaytimeAt !== null;
    if (hadPicture) this.lostPicture = true;
    // A background try that fails with the same code as the last one is counted, not written again.
    var again = tune.reason === 'auto-heal' && this.healFailure !== null && this.healFailure.indexOf(code + '|') === 0;
    if (again) {
      tune.recorded = true;
      tune.outcome = 'failed';
    } else {
      records.error('Playback failed on ' + tune.channel.name, { code: code, detail: detail, target: safeTarget(tune.address) });
      if (!tune.recorded) this.record(tune, 'failed', 'FAIL', code);
      else records.addRaw({ kind: 'playback-error', at: wallTime(), channel: tune.channel.name, code: code, detail: detail, afterMs: Math.round(t - tune.tuneAt) });
    }
    // With no network, every channel is lost: that says nothing of the preload.
    if (hadPicture && this.online && this.loadingNext(tune, began, PRELOAD_LOSS_MS)) this.preloadHurt(tune, 'loss');
    if (hadPicture || !this.online || !asksProvider(code)) {
      this.release(tune);
      this.decide(tune, code, null, t);
      return;
    }
    // Why it did not start: the provider's own answer, asked once the player has let the channel go,
    // so that the provider never sees two connections from this TV. The dots stay meanwhile.
    var self = this;
    setTimeout(function () {
      if (self.tune !== tune) return;
      self.player.stop();
      self.ask(tune.address, function (answer) {
        if (self.tune === tune) self.decide(tune, code, answer, t);
      });
    }, 0);
  }

  /** What follows a failure at [failedAt], once its cause is known: a try, a wait for the network, or the problem shown. */
  private decide(tune: Tune, code: string, answer: Answer | null, failedAt: number): void {
    var f = mapFailure(code, answer, this.online);
    var hadPicture = tune.firstPlaytimeAt !== null;
    this.limitReported = f.problem === 'refused' && f.limit;
    var said = answer ? answer.kind + (answer.status ? ' ' + answer.status : '') : 'not asked';
    // The status words and the screen limit too: a 458 that comes to name the limit is news, and is written.
    var note = code + '|' + f.problem + '|' + said + '|' + (f.limit ? 'limit' : '') + '|' + (answer ? answer.reason : '');
    var again = tune.reason === 'auto-heal' && note === this.healFailure;
    if (!again) {
      if (answer) {
        records.addRaw({
          kind: 'provider-answer', at: wallTime(), channel: tune.channel.name, code: code,
          answer: answer.kind, status: answer.status || null, reason: answer.reason || null
        });
      }
      records.warn('Why ' + tune.channel.name + ' failed: ' + f.problem, { code: code, answer: said, screenLimit: this.limitReported || undefined });
    }
    if (f.problem === 'refused') this.askAccount(tune);
    if (tune.testId) {
      this.show('failed', f.problem);
      return;
    }
    if (f.problem === 'no-network') {
      // Its tries are kept for when the network is back.
      this.waitingForNetwork = true;
      this.retry = null;
      records.warn('Lost while the TV has no network: waiting for it', { channel: tune.channel.name, code: code });
      this.show('failed', 'no-network');
      return;
    }
    if (code === 'STREAM_COMPLETED' && hadPicture && failedAt - (tune.firstPlaytimeAt as number) >= ENDED_AFTER_PLAY_MS &&
      this.policy.canRetry(f.problem, f.answered)) {
      this.policy.countImmediate();
      this.retryIn(tune, 0, code, f);
      return;
    }
    if (this.policy.canRetry(f.problem, f.answered)) {
      this.retryIn(tune, this.policy.nextDelayMs(Math.random()), code, f);
      return;
    }
    this.retry = null;
    if (heals(f.problem)) {
      if (tune.reason === 'auto-heal') this.healRounds++;
      if (this.healFailure === null) records.error('Tries used up on ' + tune.channel.name, { code: code, problem: f.problem, tries: this.policy.attempt });
      else if (!again) records.error('Still not playing ' + tune.channel.name + ' after ' + this.healRounds + ' background tries', { code: code, problem: f.problem, answer: said, screenLimit: this.limitReported || undefined });
      this.healFailure = note;
      var self = this;
      this.healTimer = setTimeout(function () {
        self.healTimer = null;
        if (self.tune === tune) self.play(tune.channel, now(), 'auto-heal', null, self.nextAfterTry(tune));
      }, HEAL_ROUND_MS);
    } else {
      records.error('Not tried again: ' + tune.channel.name, { code: code, problem: f.problem });
    }
    this.show('failed', f.problem);
  }

  /** A refusal: what the account's sign-in says of it, once it is known, goes under the problem. */
  private askAccount(tune: Tune): void {
    var self = this;
    this.explainRefusal(function (hint) {
      if (self.tune !== tune && (!self.tune || self.tune.channel !== tune.channel)) return;
      if (hint === self.accountHint) return;
      self.accountHint = hint;
      self.onChange();
    });
  }

  private show(status: Status, problem: Problem | null): void {
    this.status = status;
    this.problem = problem;
    if (status === 'failed') this.screensaver(true);
    this.onChange();
  }

  /**
   * Tries [tune]'s channel again after [delay], after failure [f]. The screen says why meanwhile, and
   * through the try, until the picture comes: the reason's icon, the dots and FluxTV's words. A provider's
   * answer that the channel is not on gets its few quick tries with the dots alone, or with what is said
   * already: what follows is the screen saying it is not on, and a message between would change again
   * a moment later (FluxPlayerController.scheduleRetry).
   */
  private retryIn(tune: Tune, delay: number, why: string, f: Failure): void {
    var self = this;
    var quiet = f.answered && PROBLEMS[f.problem].notOn && this.retry === null;
    this.retry = f.message !== null && !quiet ? { problem: f.problem, message: f.message } : null;
    records.warn('Trying ' + tune.channel.name + ' again', { attempt: this.policy.attempt, inMs: delay, after: why, problem: f.problem });
    this.retryTimer = setTimeout(function () {
      self.retryTimer = null;
      if (self.tune === tune) self.play(tune.channel, now(), 'auto-retry', null, self.nextAfterTry(tune));
    }, delay);
    this.show('connecting', null);
  }

  /**
   * Lets go of a failed player and its provider connection while the next try waits: on the next turn,
   * not from inside AVPlay's own callback.
   */
  private release(tune: Tune): void {
    var self = this;
    setTimeout(function () { if (self.tune === tune) self.player.stop(); }, 0);
  }

  /** The tune ends: one that never showed a picture is recorded as left; one that played, summed up. */
  private leave(): void {
    clearInterval(this.ticker);
    clearTimeout(this.retryTimer);
    clearTimeout(this.healTimer);
    clearTimeout(this.busyTimer);
    this.ticker = this.retryTimer = this.healTimer = this.busyTimer = null;
    var tune = this.tune;
    if (tune && tune.audioCheckTimer !== null) {
      clearTimeout(tune.audioCheckTimer);
      tune.audioCheckTimer = null;
    }
    if (tune) this.endLateness(tune, now());
    if (!tune || tune.left) return;
    tune.left = true;
    if (!tune.recorded) {
      this.record(tune, 'left-before-picture', 'INCONCLUSIVE', null);
    } else if (tune.firstPlaytimeAt !== null) {
      var t = now();
      records.addRaw({
        kind: 'watched', at: wallTime(), tvModel: records.deviceSummary().tvModel, channel: tune.channel.name, reason: tune.reason,
        watchedMs: Math.round(t - tune.firstPlaytimeAt), startBufferS: tune.buffer ? tune.buffer.play : null,
        rebuffers: tune.rebuffers, rebufferMs: Math.round(tune.rebufferMs + (tune.stall && !tune.stall.start ? t - tune.stall.since : 0)),
        // Whether the next channel was loaded in advance meanwhile, and the stalls that began while it loaded.
        nextLoaded: tune.preloadStartedAt !== null, stallsWhileLoadingNext: tune.stallsWhileLoadingNext,
        // The audio: as it started, as it ended, every audio track the stream had, and each change seen.
        audioAtStart: tune.audioAtStart, audioFirstReadMs: tune.audioFirstReadMs, audioAtEnd: tune.audioKnown ? tune.audio : null,
        audioKnown: tune.audioKnown, audioTracks: audioTracks(tune.tracks || []),
        audioChanges: tune.audioChanges, events: tune.events, eventCount: tune.eventCount,
        laterError: tune.errorCode
      });
    }
  }

  private record(tune: Tune, outcome: string, result: records.Result, errorCode: string | null): void {
    tune.recorded = true;
    tune.outcome = outcome;
    var picture = tune.firstPlaytimeAt;
    var wallAtZero = wallMsAt(0);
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
      // Reported as playing, its play time never moving, says neither (tick).
      playbackSucceeded: outcome === 'played' && result === 'PASS' ? true : outcome === 'failed' ? false : null,
      errorCode: errorCode,
      result: result,
      outcome: outcome,
      measurement: MEASUREMENT,
      timing: {
        reason: tune.reason,
        // The wall clock, in ms since 1970, at the selection and at the first playback report: what the
        // calibration clock shows on screen, for matching a filmed frame to this record.
        selectedWallMs: Math.round(wallAtZero + tune.selectedAt),
        firstReportWallMs: picture !== null ? Math.round(wallAtZero + picture) : null,
        buffer: tune.buffer,
        selectionToTuneMs: Math.round(tune.tuneAt - tune.selectedAt),
        closePreviousMs: tune.closeMs,
        preparedMs: tune.preparedAt !== null ? Math.round(tune.preparedAt - tune.tuneAt) : null,
        playCalledMs: tune.playCalledAt !== null ? Math.round(tune.playCalledAt - tune.tuneAt) : null,
        firstPlaytimeMs: picture !== null ? Math.round(picture - tune.tuneAt) : null,
        playtimeAdvancedMs: tune.advancedAt !== null ? Math.round(tune.advancedAt - tune.tuneAt) : null,
        bufferingEvents: tune.buffering,
        // Set when the channel was loaded in advance while the viewer zapped.
        preload: tune.preload,
        // Whether the channel chosen was ready, still loading, missed or not loaded when handed to AVPlay,
        // and why; for a CH+ or CH− change, the same at its last step, and its steps.
        inAdvance: tune.inAdvance,
        atStep: tune.atStep,
        // The number beside the calibration clock at the selection, for matching a film to this tune.
        selectionNo: tune.selectionNo,
        // The longest a 50 ms timer ran late from the handover to the first report: a rough sign of work in the way.
        mainThreadLateMs: tune.lateMaxMs !== null ? Math.round(tune.lateMaxMs) : null,
        // When this tune started loading the next channel, if it had by the time of this record.
        nextLoadStartedMs: tune.preloadStartedAt !== null ? Math.round(tune.preloadStartedAt - tune.tuneAt) : null,
        headersNotSent: tune.notSent.length ? tune.notSent : null,
        errorDetail: tune.errorDetail,
        signals: tune.signals
      },
      streams: tune.streams,
      tracks: tune.tracks
    };
    records.addTune(record);
    if (outcome === 'played') {
      var secs = record.firstReportFromTuneMs !== null ? (record.firstReportFromTuneMs / 1000).toFixed(1) : '?';
      this.message = (tune.codec ? tune.codec + ' · ' : '') + 'playing after ' + secs + ' s';
      this.onChange();
    }
    var waiters = this.waiters;
    this.waiters = [];
    for (var i = 0; i < waiters.length; i++) waiters[i](tune);
  }
}
