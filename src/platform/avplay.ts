// Samsung's AVPlay, the TV's native player, behind one call per channel: tune(). Every callback and
// every state the player passes through is handed to the caller as it happens, so the diagnostics
// record what AVPlay itself said, not an interpretation of it. A tune replaces the one before it;
// callbacks of a replaced tune are dropped, so the latest choice always wins.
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

export class AvPlayer {
  private current = 0;
  private sink: SignalSink | null = null;

  constructor(private av: AVPlay | undefined) {}

  available(): boolean {
    return !!this.av;
  }

  state(): string {
    try {
      return this.av ? this.av.getState() : 'NONE';
    } catch (e) {
      return 'unknown';
    }
  }

  private emit(tune: number, name: string, data?: any): void {
    if (tune !== this.current || !this.sink) return;
    this.sink({ tune: tune, at: now(), name: name, state: this.state(), data: data === undefined ? null : data });
  }

  /** Stops and closes whatever is open. Returns how long that took, which counts in a channel change. */
  halt(): { ms: number; detail: string } {
    var av = this.av;
    var started = now();
    if (!av) return { ms: 0, detail: 'no player' };
    var detail: string[] = [];
    var before = this.state();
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

  /** Stops playback for good (leaving Watch, the app hidden). */
  stop(): void {
    this.current++;
    this.halt();
  }

  /** Opens [settings.url] and plays it. Returns the tune's number, which every signal carries. */
  tune(settings: TuneSettings, sink: SignalSink): number {
    var tune = ++this.current;
    this.sink = sink;
    var self = this;
    var av = this.av;
    if (!av) {
      this.emit(tune, 'error', { stage: 'player', code: 'AVPLAY_UNAVAILABLE', detail: 'webapis.avplay is not there (not a Samsung TV?)' });
      return tune;
    }
    var halted = this.halt();
    this.emit(tune, 'closed-previous', { ms: Math.round(halted.ms), detail: halted.detail });

    try {
      av.open(settings.url);
    } catch (e) {
      this.emit(tune, 'error', { stage: 'open', code: codeOf(e, 'OPEN_FAILED'), detail: describe(e) });
      return tune;
    }
    this.emit(tune, 'opened');

    try {
      av.setListener({
        onbufferingstart: function () { self.emit(tune, 'buffering-start'); },
        onbufferingprogress: function (percent: number) { self.emit(tune, 'buffering-progress', percent); },
        onbufferingcomplete: function () { self.emit(tune, 'buffering-complete'); },
        oncurrentplaytime: function (ms: number) { self.emit(tune, 'playtime', ms); },
        onstreamcompleted: function () { self.emit(tune, 'stream-completed'); },
        onevent: function (type: string, data: string) { self.emit(tune, 'event', { type: type, data: data }); },
        onerror: function (type: string) { self.emit(tune, 'error', { stage: 'playback', code: String(type), detail: 'onerror' }); },
        onerrormsg: function (type: string, detail: string) { self.emit(tune, 'error-message', { code: String(type), detail: detail }); },
        onsubtitlechange: function () { self.emit(tune, 'subtitle'); },
        ondrmevent: function (type: string) { self.emit(tune, 'drm', String(type)); }
      });
    } catch (e) {
      this.emit(tune, 'warning', { step: 'setListener', detail: describe(e) });
    }

    try {
      av.setDisplayRect(0, 0, 1920, 1080);
    } catch (e) {
      this.emit(tune, 'warning', { step: 'setDisplayRect', detail: describe(e) });
    }

    if (settings.userAgent) {
      try {
        if (!av.setStreamingProperty) throw new Error('setStreamingProperty missing');
        av.setStreamingProperty('USER_AGENT', settings.userAgent);
        this.emit(tune, 'user-agent-set', settings.userAgent);
      } catch (e) {
        this.emit(tune, 'warning', { step: 'setStreamingProperty USER_AGENT', detail: describe(e) });
      }
    }

    var buffer = settings.buffer;
    if (buffer) {
      try {
        if (!av.setBufferingParam) throw new Error('setBufferingParam missing');
        av.setBufferingParam('PLAYER_BUFFER_FOR_PLAY', 'PLAYER_BUFFER_SIZE_IN_SECOND', buffer.play);
        av.setBufferingParam('PLAYER_BUFFER_FOR_RESUME', 'PLAYER_BUFFER_SIZE_IN_SECOND', buffer.resume);
        this.emit(tune, 'buffer-set', { play: buffer.play, resume: buffer.resume });
      } catch (e) {
        this.emit(tune, 'warning', { step: 'setBufferingParam ' + buffer.play + ' s / ' + buffer.resume + ' s', detail: describe(e) });
      }
    }

    this.emit(tune, 'prepare-start');
    try {
      av.prepareAsync(function () {
        if (tune !== self.current) return;
        self.emit(tune, 'prepared');
        try {
          av!.play();
          self.emit(tune, 'play-called');
        } catch (e) {
          self.emit(tune, 'error', { stage: 'play', code: codeOf(e, 'PLAY_FAILED'), detail: describe(e) });
          return;
        }
        self.emit(tune, 'stream-info', self.streamInfo());
      }, function (e: WebApiError) {
        self.emit(tune, 'error', { stage: 'prepare', code: codeOf(e, 'PREPARE_FAILED'), detail: describe(e) });
      });
    } catch (e) {
      this.emit(tune, 'error', { stage: 'prepareAsync', code: codeOf(e, 'PREPARE_FAILED'), detail: describe(e) });
    }
    return tune;
  }

  /** The playing streams as AVPlay describes them: type and its extra_info (codec, size, language…). */
  streamInfo(): { type: string; info: any }[] {
    var out: { type: string; info: any }[] = [];
    var av = this.av;
    if (!av || !av.getCurrentStreamInfo) return out;
    try {
      var list = av.getCurrentStreamInfo();
      for (var i = 0; i < list.length; i++) {
        var info: any = list[i].extra_info;
        try {
          info = JSON.parse(list[i].extra_info);
        } catch (e) {
          // kept as the text it was
        }
        out.push({ type: String(list[i].type), info: info });
      }
    } catch (e) {
      out.push({ type: 'error', info: describe(e) });
    }
    return out;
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
