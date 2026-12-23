// Samsung's AVPlay, the TV's native player, behind one call per channel: tune(). Every callback and
// every state the player passes through is handed to the caller as it happens, so the diagnostics
// record what AVPlay itself said, not an interpretation of it. A tune replaces the one before it;
// callbacks of a replaced tune are dropped, so the latest choice always wins.
//
// Two players where the TV has them (webapis.avplaystore). While one plays, the other can load the
// channel the viewer is likely to want next (preload()), with PREBUFFER_MODE, which keeps it off the
// video decoder: without it, the second player froze the first (docs/CHANNEL-START.md). A tune of
// that channel then only stops the one and plays the other. On the test TV the picture moved about
// 1 s after the switch, against about 3 s for a channel opened from nothing. A TV with no store, or
// one that refuses PREBUFFER_MODE, gets one player that does everything, as before.
//
// The video is drawn by the TV under the web page, through <object type="application/avplayer">;
// AVPlay's display rectangle is always given in a 1920×1080 frame, whatever the page's resolution.

import { now } from './clock';
import { BufferPlan } from '../core/buffering';

export interface TuneSettings {
  url: string;
  /** Sent through the USER_AGENT streaming property; null leaves AVPlay's own. */
  userAgent: string | null;
  /** PLAYER_BUFFER_FOR_PLAY and FOR_RESUME in seconds; null leaves AVPlay's defaults. */
  buffer: BufferPlan | null;
  /** A film or an episode, with where it starts: null for a live channel. */
  film?: { startAtMs: number } | null;
}

/** One thing AVPlay did or said, [at] on the monotonic clock. */
export interface PlayerSignal {
  tune: number;
  at: number;
  name: string;
  state: string | null;
  data: any;
}

export type SignalSink = (signal: PlayerSignal) => void;

/**
 * A preload held longer than this is let go. Held, it reads its playlist but fetches no more video:
 * after 40 s one played 40-second-old video, then asked for a segment the server had dropped.
 */
export var PRELOAD_MAX_AGE_MS = 15000;

/** No preload with less memory free than this: the playing channel comes first. */
export var PRELOAD_MIN_FREE_BYTES = 120 * 1024 * 1024;

/** A failed or replaced player is closed this long after the switch, once the new one has started. */
var CLOSE_OLD_AFTER_MS = 2000;

/** A film's seek at its start that says nothing this long is not waited for. */
var FILM_SEEK_GUARD_MS = 8000;

function describe(e: any): string {
  if (!e) return 'unknown';
  if (typeof e === 'string') return e;
  return (e.name ? e.name : 'Error') + (e.message ? ': ' + e.message : '') + (e.code !== undefined ? ' (code ' + e.code + ')' : '');
}

/**
 * The code to record for an AVPlay exception. AVPlay puts its own code in the message
 * ("InvalidAccessError: PLAYER_ERROR_CONNECTION_FAILED", seen on Tizen 6.0), and that is the one that
 * says what went wrong; the WebAPI name is kept only when there is no such code.
 */
function codeOf(e: any, fallback: string): string {
  var message = e && typeof e.message === 'string' ? e.message : '';
  var own = /PLAYER_ERROR_[A-Z_]+/.exec(message);
  if (own) return own[0];
  return e && e.name ? String(e.name) : fallback;
}

function stateOf(av: AVPlay): string {
  try {
    return av.getState();
  } catch (e) {
    return 'unknown';
  }
}

/** One open() of one player: its callbacks reach the tune it serves, or none while it is a preload. */
interface Session {
  player: AVPlay;
  tune: number | null;
  /** Let go: its late callbacks are dropped. */
  ended: boolean;
  /** Its play() has been called: what AVPlay says of playing before that is not of this session. */
  played: boolean;
}

interface Preload {
  session: Session;
  url: string;
  startedAt: number;
  preparedAt: number | null;
  failed: string | null;
  /** A tune that took the preload before it was prepared: run once it is. */
  then: (() => void) | null;
}

export type Note = (message: string, data?: any) => void;

export class AvPlayer {
  private current = 0;
  private sink: SignalSink | null = null;
  private players: AVPlay[] | null = null;
  private active: AVPlay | null = null;
  private session: Session | null = null;
  private preloaded: Preload | null = null;
  private preloadTimer: any = null;
  private preloadOk = false;
  /** The player a film was shown whole on, until a live channel on it has the whole screen again. */
  private boxed: AVPlay | null = null;
  /** Why the last preload was let go, if it was let go before a tune asked for it. */
  private letGo: string | null = null;
  private setup = '';

  /**
   * [single] is webapis.avplay; [store], webapis.avplaystore. [note] hears what the preload does,
   * for the diagnostic log.
   */
  constructor(private single: AVPlay | undefined, private store?: AVPlayStore, private note: Note = function () {}) {}

  available(): boolean {
    return !!(this.single || (this.store && this.store.getPlayer));
  }

  /** The players this TV gave: two with preloading, one without, none on a device with no AVPlay. */
  private ensurePlayers(): AVPlay[] {
    if (this.players) return this.players;
    var list: AVPlay[] = [];
    var store = this.store;
    if (store && store.getPlayer) {
      try {
        var a = store.getPlayer();
        var b = store.getPlayer();
        if (a && b && a !== b) list = [a, b];
        else this.setup = 'avplaystore gave one player';
      } catch (e) {
        this.setup = 'avplaystore.getPlayer failed: ' + describe(e);
      }
    } else {
      this.setup = 'no avplaystore';
    }
    if (!list.length && this.single) list = [this.single];
    this.players = list;
    this.active = list[0] || null;
    this.preloadOk = list.length === 2;
    if (list.length === 2) this.setup = 'two players (avplaystore)';
    this.note('AVPlay: ' + (this.setup || 'one player'), { players: list.length });
    return list;
  }

  /** Whether the next channel can be loaded in advance on this TV; null until the first tune. */
  canPreload(): boolean | null {
    return this.players ? this.preloadOk : null;
  }

  state(): string {
    return this.active ? stateOf(this.active) : 'NONE';
  }

  private emit(tune: number, name: string, data?: any): void {
    if (tune !== this.current || !this.sink) return;
    this.sink({ tune: tune, at: now(), name: name, state: this.state(), data: data === undefined ? null : data });
  }

  /** Stops and closes whatever [av] has open. Returns how long that took, which counts in a channel change. */
  private halt(av: AVPlay | null): { ms: number; detail: string } {
    var started = now();
    if (!av) return { ms: 0, detail: 'no player' };
    var detail: string[] = [];
    var before = stateOf(av);
    if (before === 'PLAYING' || before === 'PAUSED' || before === 'READY') {
      try {
        av.stop();
        detail.push('stop');
      } catch (e) {
        detail.push('stop failed: ' + describe(e));
      }
    }
    if (before !== 'NONE') {
      try {
        av.close();
        detail.push('close');
      } catch (e) {
        detail.push('close failed: ' + describe(e));
      }
    }
    return { ms: now() - started, detail: before + (detail.length ? ' → ' + detail.join(', ') : '') };
  }

  /**
   * Stops playback for good (leaving Watch, the app hidden), lets go of any preload, and closes every
   * player: also the one a switch to a preloaded channel left open, closed 2 s after it otherwise. A
   * TV that suspends the app's timers once it is hidden would keep that one open until it came back.
   */
  stop(): void {
    this.current++;
    this.endSession();
    this.dropPreload('playback stopped');
    this.halt(this.active);
    var list = this.players || [];
    for (var i = 0; i < list.length; i++) if (list[i] !== this.active) this.halt(list[i]);
  }

  private endSession(): void {
    if (this.session) this.session.ended = true;
    this.session = null;
  }

  /** What every callback of [session]'s player does: reach its tune, or, for a preload, end it on an error. */
  private listener(session: Session): AVPlayListener {
    var self = this;
    function to(name: string, data?: any): void {
      if (!session.ended && session.tune !== null) self.emit(session.tune, name, data);
    }
    return {
      onbufferingstart: function () { to('buffering-start'); },
      onbufferingprogress: function (percent: number) { to('buffering-progress', percent); },
      onbufferingcomplete: function () { to('buffering-complete'); },
      // The player is the one the channel before had. What AVPlay still had to say of that one can come
      // once this listener is in its place: a play time taken for this channel's would end the watch on
      // its start, and show it as playing while it had yet to be prepared.
      oncurrentplaytime: function (ms: number) { if (session.played) to('playtime', ms); },
      onstreamcompleted: function () { if (session.played) to('stream-completed'); },
      onevent: function (type: string, data: string) { to('event', { type: type, data: data }); },
      onerror: function (type: string) {
        if (session.tune !== null) to('error', { stage: 'playback', code: String(type), detail: 'onerror' });
        else self.preloadFailed(session, String(type));
      },
      onerrormsg: function (type: string, detail: string) { to('error-message', { code: String(type), detail: detail }); },
      onsubtitlechange: function (duration: number, text: string) { to('subtitle', { ms: duration, text: text }); },
      ondrmevent: function (type: string) { to('drm', String(type)); }
    };
  }

  /**
   * Opens [url] on [session]'s player and sets it up. [preload]: PREBUFFER_MODE, so that it loads
   * without taking the decoder. Returns the failure, or null.
   */
  private open(session: Session, settings: TuneSettings, preload: boolean, warn: (step: string, e: any) => void): { code: string; detail: string } | null {
    var av = session.player;
    try {
      av.open(settings.url);
    } catch (e) {
      return { code: codeOf(e, 'OPEN_FAILED'), detail: describe(e) };
    }
    try {
      av.setListener(this.listener(session));
    } catch (e) {
      warn('setListener', e);
    }
    try {
      av.setDisplayRect(0, 0, 1920, 1080);
    } catch (e) {
      warn('setDisplayRect', e);
    }
    // A film is shown whole, with bars where its shape is not the TV's (Android's RESIZE_MODE_FIT). Whether
    // a player forgets that once closed is not said: the live channel after it asks for the whole screen,
    // which is what AVPlay does when nothing is asked (Samsung's "Playback Using AVPlay").
    if (settings.film || this.boxed === av) {
      try {
        if (av.setDisplayMethod) av.setDisplayMethod(settings.film ? 'PLAYER_DISPLAY_MODE_LETTER_BOX' : 'PLAYER_DISPLAY_MODE_FULL_SCREEN');
        this.boxed = settings.film ? av : null;
      } catch (e) {
        warn('setDisplayMethod', e);
      }
    }
    if (preload) {
      try {
        if (!av.setStreamingProperty) throw new Error('setStreamingProperty missing');
        av.setStreamingProperty('PREBUFFER_MODE', '0');
      } catch (e) {
        return { code: 'PREBUFFER_MODE_REFUSED', detail: describe(e) };
      }
    }
    if (settings.userAgent) {
      try {
        if (!av.setStreamingProperty) throw new Error('setStreamingProperty missing');
        av.setStreamingProperty('USER_AGENT', settings.userAgent);
      } catch (e) {
        warn('setStreamingProperty USER_AGENT', e);
      }
    }
    var buffer = settings.buffer;
    if (buffer) {
      try {
        if (!av.setBufferingParam) throw new Error('setBufferingParam missing');
        av.setBufferingParam('PLAYER_BUFFER_FOR_PLAY', 'PLAYER_BUFFER_SIZE_IN_SECOND', buffer.play);
        av.setBufferingParam('PLAYER_BUFFER_FOR_RESUME', 'PLAYER_BUFFER_SIZE_IN_SECOND', buffer.resume);
      } catch (e) {
        warn('setBufferingParam ' + buffer.play + ' s / ' + buffer.resume + ' s', e);
      }
    }
    return null;
  }

  /** Opens [settings.url] and plays it. Returns the tune's number, which every signal carries. */
  tune(settings: TuneSettings, sink: SignalSink): number {
    var tune = ++this.current;
    this.sink = sink;
    this.endSession();
    var list = this.ensurePlayers();
    if (!list.length) {
      this.emit(tune, 'error', { stage: 'player', code: 'AVPLAY_UNAVAILABLE', detail: 'webapis.avplay is not there (not a Samsung TV?)' });
      return tune;
    }
    var p = this.preloaded;
    if (p) {
      var age = now() - p.startedAt;
      if (p.url === settings.url && !p.failed && age < PRELOAD_MAX_AGE_MS) {
        this.takePreload(p, tune);
        return tune;
      }
      // For the records: how often the channel chosen was not the one ready (docs/CHANNEL-START.md, step 4).
      this.emit(tune, 'preload-missed', {
        why: p.url !== settings.url ? 'another channel was loaded' : p.failed ? 'it had failed' : 'held too long', heldMs: Math.round(age)
      });
      // Its player is closed once the chosen channel has been handed to AVPlay, not before: its stop and
      // close (0.1 to 0.3 s on the test TV) stay out of the change. Still two connections at most.
      this.dropPreload(p.url !== settings.url ? 'another channel was chosen' : p.failed ? 'it had failed: ' + p.failed : 'held ' + Math.round(age) + ' ms', true);
    }
    this.letGo = null;

    var av = this.active as AVPlay;
    var halted = this.halt(av);
    this.emit(tune, 'closed-previous', { ms: Math.round(halted.ms), detail: halted.detail });
    var session: Session = { player: av, tune: tune, ended: false, played: false };
    this.session = session;
    var self = this;
    var failure = this.open(session, settings, false, function (step, e) { self.emit(tune, 'warning', { step: step, detail: describe(e) }); });
    if (failure) {
      this.emit(tune, 'error', { stage: 'open', code: failure.code, detail: failure.detail });
      return tune;
    }
    this.emit(tune, 'opened');
    if (settings.userAgent) this.emit(tune, 'user-agent-set', settings.userAgent);
    if (settings.buffer) this.emit(tune, 'buffer-set', { play: settings.buffer.play, resume: settings.buffer.resume });
    this.emit(tune, 'prepare-start');
    try {
      av.prepareAsync(function () {
        if (tune !== self.current || session.ended) return;
        self.emit(tune, 'prepared');
        if (settings.film) self.startFilm(session, tune, settings.film.startAtMs);
        else self.play(session, tune);
      }, function (e: WebApiError) {
        if (!session.ended) self.emit(tune, 'error', { stage: 'prepare', code: codeOf(e, 'PREPARE_FAILED'), detail: describe(e) });
      });
    } catch (e) {
      this.emit(tune, 'error', { stage: 'prepareAsync', code: codeOf(e, 'PREPARE_FAILED'), detail: describe(e) });
    }
    return tune;
  }

  private play(session: Session, tune: number): void {
    session.played = true;
    try {
      session.player.play();
      this.emit(tune, 'play-called');
    } catch (e) {
      this.emit(tune, 'error', { stage: 'play', code: codeOf(e, 'PLAY_FAILED'), detail: describe(e) });
      return;
    }
    this.emit(tune, 'stream-info', this.streamInfo());
    // Every track the stream has, not only those playing: a second audio track is the first thing to
    // look for when a channel plays with no sound.
    this.emit(tune, 'track-info', this.trackInfo());
  }

  // ---- films and episodes (filmPlayer.ts); live channels use none of this ----

  /** Plays a prepared film from [startAtMs]; from its beginning where the TV will not go there. */
  private startFilm(session: Session, tune: number, startAtMs: number): void {
    var self = this;
    if (startAtMs <= 0) { this.play(session, tune); return; }
    var started = false;
    var go = function (): void {
      if (started) return;
      started = true;
      clearTimeout(guard);
      if (tune === self.current && !session.ended) self.play(session, tune);
    };
    // A seek that never says it is done must not keep the film from starting.
    var guard = setTimeout(function () {
      self.emit(tune, 'warning', { step: 'seekTo at start', detail: 'no answer' });
      go();
    }, FILM_SEEK_GUARD_MS);
    this.seek(startAtMs, function (error) {
      if (error !== null && !started) self.emit(tune, 'warning', { step: 'seekTo at start', detail: error });
      go();
    });
  }

  /** Goes to [ms] in the film open; [done] hears why it could not, or null, unless another took its place. */
  seek(ms: number, done: (error: string | null) => void): void {
    var tune = this.current;
    var session = this.session;
    var self = this;
    var end = function (error: string | null): void {
      if (tune === self.current && session && !session.ended) done(error);
    };
    try {
      if (!session || !session.player.seekTo) throw new Error('seekTo missing');
      session.player.seekTo(Math.round(ms), function () { end(null); }, function (e: any) { end(describe(e)); });
    } catch (e) {
      end(describe(e));
    }
  }

  pause(): boolean {
    return this.attempt(function (av) { av.pause(); });
  }

  /** Plays on after [pause]. */
  resume(): boolean {
    return this.attempt(function (av) { av.play(); });
  }

  /** The film's length in ms; 0 while AVPlay does not know it, or for a live stream. */
  duration(): number {
    return this.figure(function (av) { return av.getDuration ? av.getDuration() : 0; });
  }

  /** Where the film is, in ms. */
  position(): number {
    return this.figure(function (av) { return av.getCurrentTime ? av.getCurrentTime() : 0; });
  }

  /** Plays the sound, or shows the subtitles, that trackInfo() lists at [index]. */
  selectTrack(type: 'AUDIO' | 'TEXT', index: number): boolean {
    return this.attempt(function (av) {
      if (!av.setSelectTrack) throw new Error('setSelectTrack missing');
      av.setSelectTrack(type, index);
    });
  }

  private attempt(act: (av: AVPlay) => void): boolean {
    if (!this.session) return false;
    try {
      act(this.session.player);
      return true;
    } catch (e) {
      this.emit(this.current, 'warning', { step: 'film', detail: describe(e) });
      return false;
    }
  }

  private figure(read: (av: AVPlay) => number): number {
    if (!this.session) return 0;
    try {
      var n = Number(read(this.session.player));
      return isFinite(n) && n > 0 ? n : 0;
    } catch (e) {
      return 0;
    }
  }

  /**
   * The channel asked for is the one loaded in advance: the playing channel stops at once (the change
   * shows), and the loaded one plays as soon as it is prepared, which it usually is already. The old
   * player is closed once the new one has had time to start.
   */
  private takePreload(p: Preload, tune: number): void {
    clearTimeout(this.preloadTimer);
    this.preloaded = null;
    this.letGo = null;
    var old = this.active as AVPlay;
    var stopped = now();
    var before = stateOf(old);
    if (before === 'PLAYING' || before === 'PAUSED' || before === 'READY') {
      try { old.stop(); } catch (e) { /* closed below, whatever its state */ }
    }
    var ms = Math.round(now() - stopped);
    this.active = p.session.player;
    p.session.tune = tune;
    this.session = p.session;
    this.emit(tune, 'closed-previous', { ms: ms, detail: before + ' → stop (closed after the switch)' });
    this.emit(tune, 'preload-used', { heldMs: Math.round(now() - p.startedAt), prepared: p.preparedAt !== null });
    var self = this;
    setTimeout(function () { self.closeIdle(old); }, CLOSE_OLD_AFTER_MS);
    var go = function (): void {
      if (tune !== self.current || p.session.ended) return;
      self.emit(tune, 'prepared');
      self.play(p.session, tune);
    };
    if (p.preparedAt !== null) go();
    else p.then = go;
  }

  /** Closes [av] if nothing uses it now: neither the playing channel nor a preload. */
  private closeIdle(av: AVPlay): void {
    if (av === this.active || (this.preloaded && this.preloaded.session.player === av)) return;
    this.halt(av);
  }

  /**
   * Loads [settings.url] on the player not in use, without playing it, for a tune() of the same address
   * to switch to. False when this TV cannot (one player, PREBUFFER_MODE refused, memory short).
   */
  preload(settings: TuneSettings): boolean {
    var list = this.ensurePlayers();
    if (!this.preloadOk || list.length < 2) return false;
    var p = this.preloaded;
    if (p && p.url === settings.url && !p.failed) return true;
    if (p) this.dropPreload('another channel to load');
    this.letGo = null;
    var free = freeMemory();
    if (free !== null && free < PRELOAD_MIN_FREE_BYTES) {
      this.note('Next channel not loaded: memory short', { freeMB: Math.round(free / 1048576) });
      return false;
    }
    var idle = list[0] === this.active ? list[1] : list[0];
    this.halt(idle);
    var session: Session = { player: idle, tune: null, ended: false, played: false };
    var preload: Preload = { session: session, url: settings.url, startedAt: now(), preparedAt: null, failed: null, then: null };
    var self = this;
    var failure = this.open(session, settings, true, function (step, e) { self.note('Preload: ' + step + ' failed', { detail: describe(e) }); });
    if (failure) {
      session.ended = true;
      this.halt(idle);
      if (failure.code === 'PREBUFFER_MODE_REFUSED') {
        // Without it, the second player would freeze the first: this TV keeps to one.
        this.preloadOk = false;
        this.note('Next channel not loaded in advance on this TV: PREBUFFER_MODE refused', { detail: failure.detail });
      } else {
        this.note('Preload not opened', failure);
      }
      return false;
    }
    this.preloaded = preload;
    try {
      idle.prepareAsync(function () {
        if (session.ended) return;
        preload.preparedAt = now();
        if (preload.then) {
          var then = preload.then;
          preload.then = null;
          then();
        }
      }, function (e: WebApiError) {
        if (session.ended) return;
        if (session.tune !== null) self.emit(session.tune, 'error', { stage: 'prepare', code: codeOf(e, 'PREPARE_FAILED'), detail: describe(e) });
        else self.preloadFailed(session, codeOf(e, 'PREPARE_FAILED'));
      });
    } catch (e) {
      this.dropPreload('prepareAsync failed: ' + describe(e));
      return false;
    }
    this.preloadTimer = setTimeout(function () {
      if (self.preloaded === preload) self.dropPreload('held ' + PRELOAD_MAX_AGE_MS + ' ms with no change of channel');
    }, PRELOAD_MAX_AGE_MS);
    return true;
  }

  /** A preload that failed is kept, marked, until a tune asks for it or another replaces it; its player is closed. */
  private preloadFailed(session: Session, code: string): void {
    var p = this.preloaded;
    if (!p || p.session !== session || p.failed) return;
    p.failed = code;
    // With the memory free then, to tell a preload that failed for want of it from one the provider refused.
    var free = freeMemory();
    this.note('Preload failed', { code: code, freeMB: free !== null ? Math.round(free / 1048576) : null });
    var self = this;
    // Not from inside AVPlay's own callback.
    setTimeout(function () {
      if (self.preloaded === p) {
        session.ended = true;
        self.halt(session.player);
      }
    }, 0);
  }

  /** Lets go of the channel loaded in advance, if any, freeing its connection: the playing channel needs it. */
  cancelPreload(reason: string): void {
    this.dropPreload(reason);
  }

  /**
   * What is loaded in advance for [url] now: ready (prepared), loading, missed (another channel, one
   * that failed or was held too long, which a tune would not use) or none.
   */
  preloadState(url: string): 'ready' | 'loading' | 'missed' | 'none' {
    var p = this.preloaded;
    if (!p) return 'none';
    if (p.url !== url || p.failed || now() - p.startedAt >= PRELOAD_MAX_AGE_MS) return 'missed';
    return p.preparedAt !== null ? 'ready' : 'loading';
  }

  /**
   * Why the channel loaded last was let go before the viewer chose a channel: held too long, the channel
   * on stalled, its prepareAsync failed. Null when nothing was let go since the last tune.
   */
  letGoReason(): string | null {
    return this.letGo;
  }

  /** Lets go of the preload, if any, and closes its player: at once, or on the next turn with [closeLater]. */
  private dropPreload(reason: string, closeLater?: boolean): void {
    var p = this.preloaded;
    if (!p) return;
    this.preloaded = null;
    this.letGo = reason;
    clearTimeout(this.preloadTimer);
    p.session.ended = true;
    var av = p.session.player;
    if (av !== this.active) {
      var self = this;
      if (closeLater) setTimeout(function () { self.closeIdle(av); }, 0);
      else this.halt(av);
    }
    this.note('Preload let go: ' + reason);
  }

  /** The playing streams as AVPlay describes them: type, index and extra_info (codec, size, language…). */
  streamInfo(): StreamEntry[] {
    var av = this.active;
    return av && av.getCurrentStreamInfo ? entries(function () { return (av as AVPlay).getCurrentStreamInfo!(); }) : [];
  }

  /** Every track of the playing stream (getTotalTrackInfo), playing or not; [] where the TV has no such call. */
  trackInfo(): StreamEntry[] {
    var av = this.active;
    return av && av.getTotalTrackInfo ? entries(function () { return (av as AVPlay).getTotalTrackInfo!(); }) : [];
  }
}

/** One stream or track as AVPlay describes it; extra_info is parsed when it is JSON. */
export interface StreamEntry {
  type: string;
  index: number | null;
  info: any;
}

function entries(read: () => AVPlayStreamInfo[]): StreamEntry[] {
  var out: StreamEntry[] = [];
  try {
    var list = read() || [];
    for (var i = 0; i < list.length; i++) {
      var info: any = list[i].extra_info;
      try {
        info = JSON.parse(list[i].extra_info);
      } catch (e) {
        // kept as the text it was
      }
      out.push({ type: String(list[i].type), index: typeof list[i].index === 'number' ? list[i].index : null, info: info });
    }
  } catch (e) {
    out.push({ type: 'error', index: null, info: describe(e) });
  }
  return out;
}

function field(info: any, names: string[]): string | null {
  if (!info || typeof info !== 'object') return null;
  for (var i = 0; i < names.length; i++) {
    var v = info[names[i]];
    if (v !== undefined && v !== null && String(v) !== '') return String(v);
  }
  return null;
}

/**
 * The audio tracks among [streams], each as one line: "#1 AAC 2ch 48000 Hz ara". AVPlay's extra_info
 * names vary with the firmware, so each part is taken where it is found and left out where it is not.
 */
export function audioTracks(streams: StreamEntry[]): string[] {
  var out: string[] = [];
  for (var i = 0; i < streams.length; i++) {
    if (streams[i].type !== 'AUDIO') continue;
    var info = streams[i].info;
    var parts: string[] = [];
    if (streams[i].index !== null) parts.push('#' + streams[i].index);
    var codec = field(info, ['fourCC', 'FourCC', 'codec']);
    if (codec) parts.push(codec.toUpperCase());
    var channels = field(info, ['channels', 'channel']);
    if (channels) parts.push(channels + 'ch');
    var rate = field(info, ['sample_rate', 'samplerate', 'sampleRate']);
    if (rate) parts.push(rate + ' Hz');
    var language = field(info, ['language', 'lang']);
    if (language) parts.push(language);
    if (parts.length <= (streams[i].index !== null ? 1 : 0) && info !== null && info !== undefined) {
      parts.push(typeof info === 'string' ? info.slice(0, 60) : JSON.stringify(info).slice(0, 60));
    }
    out.push(parts.join(' ') || 'audio');
  }
  return out;
}

/** The audio playing, as audioTracks says it, or null when AVPlay reports none. */
export function audioNow(streams: StreamEntry[]): string | null {
  var list = audioTracks(streams);
  return list.length ? list[0] : null;
}

/** Bytes of memory free, when the TV says; null otherwise. */
function freeMemory(): number | null {
  try {
    var sys = typeof window !== 'undefined' && window.tizen ? window.tizen.systeminfo : null;
    var free = sys && sys.getAvailableMemory ? sys.getAvailableMemory() : null;
    return typeof free === 'number' && free > 0 ? free : null;
  } catch (e) {
    return null;
  }
}

/** "H264_AAC" from AVPlay's stream info, as the test plan's records name codecs; null when unknown. */
export function codecName(streams: { type: string; info: any }[]): string | null {
  var video: string | null = null;
  var audio: string | null = null;
  for (var i = 0; i < streams.length; i++) {
    var info = streams[i].info;
    var fourCC = info && typeof info === 'object' ? info.fourCC || info.FourCC || info.codec : null;
    if (!fourCC) continue;
    if (streams[i].type === 'VIDEO' && !video) video = String(fourCC).toUpperCase();
    if (streams[i].type === 'AUDIO' && !audio) audio = String(fourCC).toUpperCase();
  }
  if (!video && !audio) return null;
  return (video || 'NOVIDEO') + '_' + (audio || 'NOAUDIO');
}
