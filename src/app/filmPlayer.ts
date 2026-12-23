// Plays a film, or episodes one after the other (the playing half of Android's VodPlayer.kt), on the
// same AVPlay wrapper as live TV, which is stopped meanwhile: AvPlayer drops whatever a film opened
// before still says, so a film left while it opens can never start. What is a film's own is here: its
// length and place, seeking, its end and the next episode, and its own recovery (core/filmRecovery),
// never live TV's.
//
// - The place reached is saved every 10 s, on pause and on leaving. An episode played to its end counts
//   as watched and the next one starts; one that stops well before its length was cut off, and starts
//   again where it stopped.
// - Paused for a minute, or with MotionTV off the screen, the film lets go of its connection, which an
//   account that allows one screen needs; Play opens it again at the same place. AVPlay keeps no picture
//   once closed, so the screen is black meanwhile, where Android keeps the last picture.
// - Whether a film can be moved in is what AVPlay says of it: with no length, or once it has refused a
//   seek, the controls do not offer it.

import { AvPlayer, PlayerSignal, StreamEntry } from '../platform/avplay';
import { askStream } from '../platform/streamAnswer';
import { Answer } from '../core/recovery';
import {
  filmFailure, endedEarly, stuckAfter, TRY_DELAYS_MS, STABLE_MS, FILM_SETTLE_MS, FILM_HEAL_ROUND_MS, REFUSED_HEAL_ROUND_MS, STALL_NOTICE_MS,
  STALL_CHECK_MS, STALL_RECONNECT_MS, BUSY_DELAYS_MS, FILM_NO_NETWORK, FILM_RECONNECTING, FILM_STARTING_AGAIN
} from '../core/filmRecovery';
import { formatClock } from '../core/library';
import { Playable, PlayRequest, Job } from './libraryModel';
import * as connection from './connection';
import * as records from './records';

var SAVE_EVERY_MS = 10000;
var RELEASE_WHEN_PAUSED_MS = 60000;
var TICK_MS = 250;
var NETWORK_LOSS_GRACE_MS = 3000;
export var SEEK_BACK_MS = 10000;
export var SEEK_FORWARD_MS = 30000;
/** A seek this close to the end is the end: AVPlay does not take one to a film's very last moment. */
var END_MARGIN_MS = 1000;
/** Playing with no word from AVPlay of a new place, this long, is a stall it did not tell of. */
var SILENT_MS = 4000;

/** opening and loading: on its way; closed: its connection let go; waiting: until the next try. */
export type FilmPhase = 'opening' | 'loading' | 'playing' | 'paused' | 'closed' | 'waiting' | 'error';

export interface FilmHooks {
  changed: () => void;
  record: (p: Playable, positionMs: number, durationMs: number) => void;
  /** The last one has been played to its end. */
  finished: () => void;
  screensaver: (on: boolean) => void;
  /** Tests put their own in place of the network. */
  ask?: (url: string, done: (a: Answer) => void) => void;
}

export class FilmPlayer {
  index = 0;
  phase: FilmPhase = 'opening';
  /** What the viewer wants: to play, or to stay paused. */
  wants = true;
  position = 0;
  duration = 0;
  /** What the middle of the screen says while the film waits; with it, [offline] tells which sign. */
  notice: string | null = null;
  networkLost = false;
  error: string | null = null;
  /** The error passes by itself: the film is being tried again behind it. */
  healing = false;
  subtitle = '';
  /** The sound and subtitles chosen by the viewer in this film; null: as AVPlay plays it, no subtitles. */
  sound: number | null = null;
  text: number | null = null;

  private queue: Playable[];
  /** All that goes on for the film open now: ends when it is opened again, moved on from or left. */
  private open = new Job();
  private stall: Job | null = null;
  private release: Job | null = null;
  private life = new Job();
  private left = false;
  private tries = 0;
  private busyTries = 0;
  private healRounds = 0;
  private canSeek = true;
  private seeking = false;
  private seekNext: number | null = null;
  private percent = 0;
  private heardAt = 0;
  /** The place AVPlay told of last, since the film was opened or moved in; null for none yet. */
  private toldAt: number | null = null;
  /** This one has been seen to play on: what AVPlay does not name may pass, and it is started again. */
  private hasPlayed = false;
  private playedFor = 0;
  private sinceSave = 0;
  private earlyEnds: { [index: number]: number } = {};
  private subtitleTimer: any = null;
  private lossTimer: any = null;

  constructor(private player: AvPlayer, private hooks: FilmHooks, private userAgent: string, request: PlayRequest) {
    this.queue = request.queue;
    var self = this;
    this.networkLost = !connection.online();
    this.life.onStop(connection.onChange(function (on) { self.networkChanged(on); }));
    var timer = setInterval(function () { self.tick(); }, TICK_MS);
    this.life.onStop(function () { clearInterval(timer); });
    this.start(request.startPositionMs);
  }

  current(): Playable {
    return this.queue[this.index];
  }

  nextUp(): Playable | null {
    return this.queue[this.index + 1] || null;
  }

  hasQueue(): boolean {
    return this.queue.length > 1;
  }

  hasPrevious(): boolean {
    return this.index > 0;
  }

  /** Its length is known, and AVPlay has not refused to move in it. */
  seekable(): boolean {
    return this.duration > 0 && this.canSeek;
  }

  /** Whether the controls offer Play rather than Pause. */
  showsPlay(): boolean {
    return !this.wants || this.phase === 'closed' || this.phase === 'waiting' || this.phase === 'error';
  }

  /** Loading, with nothing said of it yet: the dots alone. */
  busy(): boolean {
    return this.wants && (this.phase === 'opening' || this.phase === 'loading' || this.seeking) && this.notice === null;
  }

  tracks(): StreamEntry[] {
    return this.phase === 'playing' || this.phase === 'paused' || this.phase === 'loading' ? this.player.trackInfo() : [];
  }

  // ---- opening ----

  /** Opens the film of [index] at [atMs]; whatever the one before still had going ends here. */
  private start(atMs: number): void {
    this.open.stop();
    this.stopStall();
    if (this.release) this.release.stop();
    var job = this.open = new Job();
    var self = this;
    this.position = atMs;
    this.phase = 'opening';
    this.error = null;
    this.notice = null;
    this.seeking = false;
    this.seekNext = null;
    this.toldAt = null;
    this.playedFor = 0;
    this.percent = 0;
    this.setSubtitle('', 0);
    this.hooks.screensaver(false);
    this.watchStall();
    this.player.tune({ url: this.current().url, userAgent: this.userAgent, buffer: null, film: { startAtMs: atMs } }, function (s) {
      if (!job.over) self.heard(s);
    });
    this.hooks.changed();
  }

  private heard(s: PlayerSignal): void {
    var self = this;
    switch (s.name) {
      case 'play-called': {
        this.duration = this.player.duration() || this.duration;
        this.heardAt = Date.now();
        // Asked to pause while it opened: paused as soon as it can be.
        if (!this.wants) { this.toPaused(); return; }
        break;
      }
      case 'playtime': {
        if (this.phase === 'paused' || this.phase === 'closed' || this.seeking) return;
        var first = this.phase === 'opening';
        var told = Number(s.data) || 0;
        // AVPlay can go on telling of the same place, of a film that hangs or still loads: that is not
        // playing on, as for live TV (Playback.playtime), and it is found stopped (tick, watchStall).
        if (!first && told === this.toldAt) return;
        if (this.toldAt !== null) this.hasPlayed = true;
        this.toldAt = told;
        this.heardAt = Date.now();
        this.position = told || this.position;
        if (this.phase !== 'playing') this.nowPlaying(first);
        return;
      }
      case 'buffering-start':
        this.percent = 0;
        if (this.phase === 'playing') {
          this.phase = 'loading';
          this.watchStall();
          this.hooks.changed();
        }
        return;
      case 'buffering-progress':
        this.percent = Math.max(this.percent, Number(s.data) || 0);
        return;
      case 'buffering-complete':
        this.heardAt = Date.now();
        if (this.phase === 'loading') this.nowPlaying(false);
        return;
      case 'subtitle':
        if (this.text !== null && s.data) this.setSubtitle(String(s.data.text || ''), Number(s.data.ms) || 0);
        return;
      case 'stream-completed': {
        // On the next turn: the next one is opened then, or the player closed, which is not to be done from
        // inside AVPlay's own callback.
        var end = this.position;
        this.open.later(function () { self.ended(end); }, 0);
        return;
      }
      case 'warning':
        records.warn('Film: ' + s.data.step + ' failed', { detail: s.data.detail });
        return;
      case 'error':
        this.failed(s.data.code);
        return;
    }
  }

  private nowPlaying(first: boolean): void {
    if (this.healRounds || this.tries) records.info(this.quoted() + ': playing again' + (this.healRounds ? ' after ' + this.healRounds + ' background tries' : ''));
    this.phase = 'playing';
    this.stopStall();
    this.notice = null;
    this.error = null;
    this.healRounds = 0;
    this.healing = false;
    this.duration = this.player.duration() || this.duration;
    if (first) {
      // Opened again after its connection was let go: with the sound and subtitles it had.
      if (this.sound !== null) this.player.selectTrack('AUDIO', this.sound);
      if (this.text !== null) this.player.selectTrack('TEXT', this.text);
    }
    this.hooks.changed();
  }

  // ---- what the viewer asks ----

  togglePlay(): void {
    if (this.showsPlay()) this.play();
    else this.pause();
  }

  play(): void {
    this.wants = true;
    if (this.release) this.release.stop();
    if (this.phase === 'paused' && this.player.resume()) {
      this.phase = 'playing';
      this.heardAt = Date.now();
      // Moved in while it was paused, and the TV has not answered yet: watched from now, as seekTo() does.
      if (this.seeking) this.watchStall();
      this.hooks.screensaver(false);
      this.hooks.changed();
    } else if (this.phase === 'paused' || this.phase === 'closed' || this.phase === 'waiting') {
      this.start(this.position);
    } else {
      // Paused as it opened, and played again before it had: its stall is watched afresh.
      if (this.phase === 'opening' || this.phase === 'loading') {
        this.stopStall();
        this.watchStall();
      }
      this.hooks.changed();
    }
  }

  pause(): void {
    this.wants = false;
    if (this.phase === 'playing' || this.phase === 'loading') this.toPaused();
    else this.hooks.changed();
  }

  private toPaused(): void {
    var self = this;
    this.stopStall();
    this.notice = null;
    if (!this.player.pause()) { this.letGo('it could not be paused'); return; }
    this.phase = 'paused';
    this.save();
    this.hooks.screensaver(true);
    if (this.release) this.release.stop();
    this.release = new Job();
    this.release.later(function () { self.letGo('paused for a while'); }, RELEASE_WHEN_PAUSED_MS);
    this.hooks.changed();
  }

  /** Closes the connection to the provider, the place kept, until Play. */
  private letGo(why: string): void {
    records.info(this.quoted() + ': ' + why + ', connection to the provider closed until Play');
    this.save();
    this.open.stop();
    this.stopStall();
    if (this.release) this.release.stop();
    this.player.stop();
    this.seeking = false;
    this.setSubtitle('', 0);
    this.phase = 'closed';
    this.hooks.screensaver(true);
    this.hooks.changed();
  }

  seekBy(ms: number): void {
    this.seekTo((this.seekNext !== null ? this.seekNext : this.position) + ms);
  }

  /** Goes to [ms]; of several asked for while one is under way, only the last is gone to. */
  seekTo(ms: number): void {
    if (!this.seekable()) return;
    var to = Math.max(0, ms);
    if (to >= this.duration - END_MARGIN_MS) {
      // To the end, as Android's 30 s forward near it: the film, or this episode, is over.
      this.finishCurrent();
      return;
    }
    delete this.earlyEnds[this.index];
    this.setSubtitle('', 0);
    if (this.phase === 'opening') {
      this.start(to);
      return;
    }
    if (this.phase !== 'playing' && this.phase !== 'paused' && this.phase !== 'loading') {
      // Nothing open: it is where Play, or the next try, starts.
      this.position = to;
      this.hooks.changed();
      return;
    }
    if (this.seeking) {
      this.seekNext = to;
      this.position = to;
      this.hooks.changed();
      return;
    }
    var self = this;
    var from = this.position;
    var job = this.open;
    this.seeking = true;
    this.position = to;
    // A seek the TV leaves unanswered is a stall like any other, reconnected where it was to go.
    if (this.wants) this.watchStall();
    this.player.seek(to, function (error) {
      if (job.over) return;
      self.seeking = false;
      self.toldAt = null;
      self.heardAt = Date.now();
      if (error !== null) {
        records.warn(self.quoted() + ': the TV cannot move in it', { detail: error });
        self.canSeek = false;
        self.seekNext = null;
        self.position = self.player.position() || from;
      } else if (self.seekNext !== null) {
        var next = self.seekNext;
        self.seekNext = null;
        self.seekTo(next);
        return;
      }
      if (self.phase !== 'loading') self.stopStall();
      if (self.phase === 'paused') self.save();
      self.hooks.changed();
    });
    this.hooks.changed();
  }

  next(): void {
    if (this.nextUp()) this.moveTo(this.index + 1);
  }

  previous(): void {
    if (this.hasPrevious()) this.moveTo(this.index - 1);
  }

  /** [saved]: the place in the one before is saved already, as at its end. */
  private moveTo(index: number, saved?: boolean): void {
    if (!saved) this.save();
    this.index = index;
    this.duration = 0;
    this.canSeek = true;
    this.sound = this.text = null;
    this.tries = this.busyTries = this.healRounds = 0;
    this.healing = false;
    this.hasPlayed = false;
    this.wants = true;
    this.start(0);
  }

  chooseSound(index: number): void {
    if (this.player.selectTrack('AUDIO', index)) this.sound = index;
    this.hooks.changed();
  }

  /** Shows the subtitles of [index], or none for null. */
  chooseText(index: number | null): void {
    if (index === null) {
      this.text = null;
      this.setSubtitle('', 0);
    } else if (this.player.selectTrack('TEXT', index)) {
      this.text = index;
    }
    this.hooks.changed();
  }

  /** Try again, on the error screen: at once, with every try back. */
  retryNow(): void {
    this.tries = this.busyTries = this.healRounds = 0;
    this.healing = false;
    this.canSeek = true;
    this.wants = true;
    this.start(this.position);
  }

  /** MotionTV leaves the screen (Home, standby): the film stops where it is, and its connection with it. */
  hidden(): void {
    this.wants = false;
    if (this.phase !== 'error') this.letGo('MotionTV left the screen');
    else this.open.stop();
  }

  /** Back on screen: an error being healed goes on being tried; else it stays there until Play. */
  visible(): void {
    if (this.phase === 'error' && this.healing) this.retryNow();
  }

  /** The film is left: the place is saved, and nothing of it goes on. */
  leave(): void {
    if (this.left) return;
    this.left = true;
    this.save();
    this.open.stop();
    this.stopStall();
    if (this.release) this.release.stop();
    this.life.stop();
    clearTimeout(this.subtitleTimer);
    clearTimeout(this.lossTimer);
    this.player.stop();
    this.hooks.screensaver(true);
  }

  // ---- its end ----

  private ended(atMs: number): void {
    var early = this.earlyEnds[this.index];
    if (!endedEarly(atMs, this.duration, early === undefined ? null : early)) {
      this.finishCurrent();
      return;
    }
    this.earlyEnds[this.index] = atMs;
    this.save();
    var reason = 'the provider stopped sending it at ' + formatClock(atMs) + ' of ' + formatClock(this.duration);
    this.lost(reason, { kind: 'lost', message: 'The provider stopped sending this before its end. MotionTV keeps trying by itself.' });
  }

  /** Watched to its end: the next episode, or out of the player. */
  private finishCurrent(): void {
    delete this.earlyEnds[this.index];
    if (this.duration > 0) this.position = this.duration;
    this.save();
    if (!this.nextUp()) {
      this.open.stop();
      this.hooks.finished();
      return;
    }
    this.moveTo(this.index + 1, true);
  }

  private save(): void {
    this.sinceSave = 0;
    this.hooks.record(this.current(), this.position, this.duration);
  }

  // ---- when it stops ----

  /** AVPlay gave up on the film: the provider is asked why, once AVPlay has let go of it. */
  private failed(code: string): void {
    var self = this;
    this.save();
    this.stopStall();
    this.open.stop();
    var job = this.open = new Job();
    this.phase = 'waiting';
    this.seeking = false;
    // Not from inside AVPlay's own callback.
    job.later(function () {
      self.player.stop();
      var ask = self.hooks.ask || askStream;
      ask(self.current().url, function (answer) {
        if (job.over) return;
        self.lost(code + (answer.kind === 'status' ? ', HTTP ' + answer.status : ''), filmFailure(code, answer, connection.online(), self.hasPlayed));
      });
    }, 0);
    this.hooks.changed();
  }

  private lost(reason: string, f: { kind: string; message: string }): void {
    var self = this;
    this.stopStall();
    this.open.stop();
    var job = this.open = new Job();
    this.player.stop();
    this.phase = 'waiting';
    this.error = null;
    this.seeking = false;
    this.setSubtitle('', 0);
    var again = function (): void {
      // A film paused, or MotionTV off the screen, opens no connection for nobody: Play does.
      if (!self.wants) {
        self.phase = 'closed';
        self.hooks.changed();
      } else self.start(self.position);
    };
    // The network back: a moment for it to settle, then at once.
    job.onStop(connection.onChange(function (on) { if (on) job.later(again, FILM_SETTLE_MS); }));
    if (f.kind === 'offline') {
      this.notice = FILM_NO_NETWORK;
      records.info(this.quoted() + ': lost (' + reason + '); no network: trying again once it is back');
      job.later(again, FILM_HEAL_ROUND_MS);
    } else if (f.kind === 'busy' && this.busyTries < BUSY_DELAYS_MS.length) {
      // A panel takes a few seconds to count a closed connection off, live TV's most of all: unsaid.
      this.notice = null;
      this.phase = 'opening';
      job.later(again, BUSY_DELAYS_MS[this.busyTries++]);
    } else if ((f.kind === 'lost' || f.kind === 'again') && this.tries < TRY_DELAYS_MS.length) {
      this.notice = f.kind === 'again' ? FILM_STARTING_AGAIN : FILM_RECONNECTING;
      records.info(this.quoted() + ': lost (' + reason + '); try ' + (this.tries + 1) + ' of ' + TRY_DELAYS_MS.length);
      job.later(again, TRY_DELAYS_MS[this.tries++]);
    } else {
      this.phase = 'error';
      this.notice = null;
      this.error = f.message;
      this.healing = f.kind !== 'final' && f.kind !== 'again';
      if (this.healing) {
        if (!this.healRounds) records.info(this.quoted() + ': lost (' + reason + '); trying again by itself');
        this.healRounds++;
        job.later(function () {
          // Behind the error screen, which goes once the film plays.
          self.background();
        }, f.kind === 'busy' ? REFUSED_HEAL_ROUND_MS : FILM_HEAL_ROUND_MS);
      } else {
        records.warn('Could not play ' + this.quoted() + ': ' + reason);
        this.hooks.screensaver(true);
      }
    }
    this.hooks.changed();
  }

  /** A try behind the error screen: its words stay until the film plays. */
  private background(): void {
    if (!this.wants) return;
    var words = this.error;
    this.start(this.position);
    this.error = words;
    this.healing = true;
    this.hooks.changed();
  }

  // ---- stopped to load ----

  private stopStall(): void {
    if (this.stall) this.stall.stop();
    this.stall = null;
  }

  /** Looks at a stop to load: after a moment it is said, and one that fills up no further is reconnected. */
  private watchStall(): void {
    var self = this;
    if (this.stall && !this.stall.over) return;
    var job = this.stall = new Job();
    var stuck = 0;
    var before = this.percent;
    var look = function (windowMs: number): void {
      job.later(function () {
        if (!self.wants) return;
        self.notice = self.networkLost ? FILM_NO_NETWORK : 'Waiting for the provider…';
        stuck = stuckAfter(stuck, self.percent > before, windowMs);
        before = self.percent;
        if (stuck >= STALL_RECONNECT_MS) {
          self.save();
          records.info(self.quoted() + ': stopped to load for ' + stuck / 1000 + ' s without filling up');
          self.lost('stopped to load', filmFailure('STALLED', null, connection.online()));
          return;
        }
        self.hooks.changed();
        look(STALL_CHECK_MS);
      }, windowMs);
    };
    look(STALL_NOTICE_MS);
  }

  private networkChanged(on: boolean): void {
    var self = this;
    clearTimeout(this.lossTimer);
    if (!on) {
      // A Wi-Fi that drops for a second as it reconnects is not worth a word.
      this.lossTimer = setTimeout(function () {
        self.networkLost = true;
        self.hooks.changed();
      }, NETWORK_LOSS_GRACE_MS);
      return;
    }
    this.networkLost = false;
    // Back during a stall that is said on screen: started again at once, on a new connection.
    if (this.stall && !this.stall.over && this.notice !== null) {
      this.stall.later(function () {
        records.info(self.quoted() + ': the network came back, reconnecting at once');
        self.save();
        self.start(self.position);
      }, FILM_SETTLE_MS);
    }
    this.hooks.changed();
  }

  // ---- as it plays ----

  private tick(): void {
    if (this.phase !== 'playing') return;
    if (!this.seeking) {
      var at = this.player.position();
      if (at > 0) {
        if (Math.abs(at - this.position) > 50) this.heardAt = Date.now();
        this.position = at;
      }
      if (Date.now() - this.heardAt > SILENT_MS) {
        this.phase = 'loading';
        this.percent = 0;
        this.watchStall();
        this.hooks.changed();
        return;
      }
    }
    this.playedFor += TICK_MS;
    if (this.playedFor >= STABLE_MS) this.tries = this.busyTries = 0;
    this.sinceSave += TICK_MS;
    if (this.sinceSave >= SAVE_EVERY_MS) this.save();
  }

  private setSubtitle(text: string, ms: number): void {
    var self = this;
    clearTimeout(this.subtitleTimer);
    // Subtitles come with the marks of their format (<i>, {\an8}).
    this.subtitle = text.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]*>/g, '').replace(/\{\\[^}]*\}/g, '').trim();
    if (this.subtitle && ms > 0) {
      this.subtitleTimer = setTimeout(function () {
        self.subtitle = '';
        self.hooks.changed();
      }, ms);
    }
    if (text) this.hooks.changed();
  }

  private quoted(): string {
    var p = this.current();
    return '“' + p.title + (p.subtitle ? ' ' + p.subtitle : '') + '”';
  }
}
