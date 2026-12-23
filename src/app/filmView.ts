// The film player's screen (Android's FilmControls.kt, and what VodPlayer.kt draws): the picture, and
// over it the film's name, the time bar and large round buttons, each named under it.
//
//   away      any arrow or OK brings the controls, on Play / Pause, and does nothing else
//   shown     ◀ ▶ from button to button, ▲ the time bar, where ◀ ▶ move the place by 10 s (the film goes
//             there 0.7 s after the last press); they go 5 s after the last key while the film plays
//   any time  play, pause, ⏪ ⏩ (10 s, 30 s) and ⏮ ⏭ (the episodes), once for each press
//   Back      closes the sound and subtitles, else leaves the film, at the first press

import { Key } from '../platform/keys';
import { formatClock } from '../core/library';
import { trackLanguage } from '../core/languages';
import { StreamEntry } from '../platform/avplay';
import { ICON_LIVE_TV } from './playlistsUi';
import { problemIcon } from './icons';
import { connectionBadge } from './listView';
import { FilmPlayer, SEEK_BACK_MS, SEEK_FORWARD_MS } from './filmPlayer';
import { FILM_NO_NETWORK } from '../core/filmRecovery';
import { esc, refresh } from './screen';
import { View, Parts, byId, spot, showFocus, moveFrom, button, isArrow, hasSpot } from './viewParts';

var HIDE_AFTER_MS = 5000;
var SCRUB_SETTLE_MS = 700;
var STEP_MS = 10000;
var UP_NEXT_MS = 15000;
var REFRESH_MS = 500;

function svg(path: string): string {
  return '<svg viewBox="0 0 24 24"><path d="' + path + '"/></svg>';
}
var ARROW_BACK = 'M12 5V1L7 6l5 5V7c3.31 0 6 2.69 6 6s-2.69 6-6 6-6-2.69-6-6H4c0 4.42 3.58 8 8 8s8-3.58 8-8-3.58-8-8-8z';
var ICONS: { [id: string]: string } = {
  previous: svg('M6 6h2v12H6zM9.5 12L18 18V6z'),
  next: svg('M6 6v12l8.5-6zM16 6h2v12h-2z'),
  back: svg(ARROW_BACK),
  forward: '<svg viewBox="0 0 24 24"><path transform="matrix(-1 0 0 1 24 0)" d="' + ARROW_BACK + '"/></svg>',
  play: svg('M8 5v14l11-7z'),
  pause: svg('M6 5h4v14H6zM14 5h4v14h-4z'),
  tracks: svg('M20 4H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2zM4 12h4v2H4v-2zM14 18H4v-2h10v2zM20 18h-4v-2h4v2zM20 14H10v-2h10v2z'),
  live: ICON_LIVE_TV
};

interface Choice { id: string; label: string; on: boolean; choose: () => void; }
interface Choices { sound: Choice[]; text: Choice[]; title: string; }

export class FilmView implements View {
  private parts = new Parts(null);
  private shown = true;
  private focus = 'play';
  private panel: Choices | null = null;
  private panelAt = 0;
  private scrubTo: number | null = null;
  private scrubTimer: any = null;
  private hideTimer: any = null;
  private refreshTimer: any = null;
  private stopped = false;
  private errorShown = false;

  constructor(private player: FilmPlayer, private hooks: { back: () => void; liveTv: () => void }) {}

  frame(): string {
    this.parts.reset();
    return '<div class="film"><div class="film-text" id="film-subtitle"></div><div id="film-top"></div><div id="film-controls"></div><div id="film-next"></div>' +
      '<div id="film-notice"></div><div id="film-corner"></div><div id="film-panel"></div><div id="film-error"></div></div>';
  }

  enter(): void {
    var self = this;
    this.touched();
    // The time reached and the next episode's count: the page is not drawn again for them.
    this.refreshTimer = setInterval(function () { self.update(); }, REFRESH_MS);
  }

  leave(): void {
    clearInterval(this.refreshTimer);
    clearTimeout(this.hideTimer);
    clearTimeout(this.scrubTimer);
  }

  /** A key, or a change in the film: the controls stay a while longer. */
  private touched(): void {
    var self = this;
    clearTimeout(this.hideTimer);
    this.hideTimer = setTimeout(function () {
      if (self.player.showsPlay() || self.panel || self.scrubTo !== null) return;
      self.shown = false;
      refresh();
    }, HIDE_AFTER_MS);
  }

  // ---- drawing ----

  update(): void {
    var p = this.player;
    // Paused, stopped or waiting: the controls come, and stay; once it plays again they have 5 s.
    if (p.showsPlay() !== this.stopped) {
      this.stopped = p.showsPlay();
      if (this.stopped) this.shown = true;
      this.touched();
    }
    var error = p.error !== null;
    if (error !== this.errorShown) {
      this.errorShown = error;
      this.panel = null;
      this.focus = error ? 'again' : 'play';
    }
    var film = p.current();
    var controls = this.shown && !error;
    this.parts.put('film-top', this.shown || error ? '<div class="film-top"><div class="film-title" dir="auto">' + esc(film.title) + '</div>' +
      (film.subtitle ? '<div class="film-sub" dir="auto">' + esc(film.subtitle) + '</div>' : '') + '</div>' : '');
    this.parts.put('film-controls', controls ? this.controls() : '');
    if (controls) this.updateTimes();
    var text = byId('film-subtitle');
    if (text) text.className = 'film-text' + (controls ? ' raised' : '');
    this.parts.put('film-subtitle', p.subtitle && !error ? '<span dir="auto">' + esc(p.subtitle).replace(/\n/g, '<br>') + '</span>' : '');
    this.parts.put('film-next', this.upNext());
    var dots = '<span class="dots lib-dots"><i></i><i></i><i></i></span>';
    var offline = p.networkLost || p.notice === FILM_NO_NETWORK;
    this.parts.put('film-notice', error ? '' : p.notice !== null
      ? '<div class="film-notice' + (controls ? ' raised' : '') + '"><div class="film-card"><span class="film-card-icon">' + problemIcon(offline ? 'no-network' : 'connection') + '</span>' +
        dots + '<span class="film-card-text">' + esc(p.notice) + '</span></div></div>'
      : p.busy() ? '<div class="film-notice' + (controls ? ' raised' : '') + '">' + dots + '</div>' : '');
    this.parts.put('film-corner', p.networkLost && !error && p.notice === null ? '<div class="film-corner">' + connectionBadge('No network connection', 0) + '</div>' : '');
    this.parts.put('film-panel', this.panel ? this.panelHtml(this.panel) : '');
    this.parts.put('film-error', error ? '<div class="film-error">' + (p.healing ? dots : '') + '<div class="film-error-text">' + esc(p.error) + '</div><div class="lib-buttons">' +
      button('again', 'Try again') + button('leave', 'Back') + '</div></div>' : '');
    // A button that went, or can no longer be pressed (Next on the last episode), gives the focus to Play.
    if (controls && !this.panel && !hasSpot(this.focus)) this.focus = 'play';
    showFocus(this.panel ? 'choice:' + this.panelAt : this.shown || error ? this.focus : '');
  }

  private control(id: string, icon: string, label: string, enabled: boolean): string {
    return '<div class="film-button' + (id === 'play' ? ' big' : '') + (enabled ? '' : ' off') + '"' + (enabled ? spot(id) : '') + '><span class="film-round">' + ICONS[icon] + '</span>' +
      '<span class="film-label">' + esc(label) + '</span></div>';
  }

  private controls(): string {
    var p = this.player;
    var choices = this.choices();
    var stopped = p.showsPlay();
    return '<div class="film-controls"><div class="film-line"><span class="film-time" id="film-at"></span><div class="film-bar"' + (p.seekable() ? spot('bar') : '') + '>' +
      '<div class="film-track"><i id="film-done"></i></div><b id="film-knob"></b></div><span class="film-time" id="film-length"></span></div><div class="film-buttons">' +
      (p.hasQueue() ? this.control('previous', 'previous', 'Previous', p.hasPrevious()) : '') + this.control('back', 'back', 'Back 10 s', p.seekable()) +
      this.control('play', stopped ? 'play' : 'pause', stopped ? 'Play' : 'Pause', true) + this.control('forward', 'forward', 'Forward 30 s', p.seekable()) +
      (p.hasQueue() ? this.control('next', 'next', 'Next', p.nextUp() !== null) : '') + (choices ? this.control('tracks', 'tracks', choices.title, true) : '') +
      this.control('live', 'live', 'Live TV', true) + '</div></div>';
  }

  /** The time reached (where ◀ ▶ are moving it to), the bar and the length. */
  private updateTimes(): void {
    var p = this.player;
    var at = this.scrubTo !== null ? this.scrubTo : p.position;
    var time = byId('film-at');
    var length = byId('film-length');
    var part = Math.max(0, Math.min(1, p.duration > 0 ? at / p.duration : 0)) * 100 + '%';
    if (time) {
      time.textContent = formatClock(at);
      time.className = 'film-time' + (this.scrubTo !== null ? ' moving' : '');
    }
    if (length) length.textContent = p.duration > 0 ? formatClock(p.duration) : '';
    var doneBar = byId('film-done');
    var knob = byId('film-knob');
    if (doneBar) doneBar.style.width = part;
    if (knob) knob.style.left = part;
  }

  /** In an episode's last seconds: which one comes next, and when (UpNextCard). */
  private upNext(): string {
    var p = this.player;
    var next = p.nextUp();
    var left = p.duration - p.position;
    if (!next || this.shown || p.error !== null || p.notice !== null || p.phase !== 'playing' || p.duration <= 0 || left <= 0 || left > UP_NEXT_MS) return '';
    var seconds = Math.max(1, Math.ceil(left / 1000));
    return '<div class="film-next"><div class="film-next-small">Up next</div><div class="film-next-title" dir="auto">' + esc(next.subtitle || next.title) + '</div>' +
      '<div class="film-next-when">Starts in ' + seconds + (seconds === 1 ? ' second' : ' seconds') + '</div><div class="film-next-small">Back: stop here</div></div>';
  }

  // ---- sound and subtitles ----

  /** The film's sounds and subtitles, each only when there is a choice to make; null for none. */
  private choices(): Choices | null {
    var p = this.player;
    var sounds: StreamEntry[] = [];
    var texts: StreamEntry[] = [];
    p.tracks().forEach(function (t) {
      if (t.index === null) return;
      if (t.type === 'AUDIO') sounds.push(t);
      else if (t.type === 'TEXT') texts.push(t);
    });
    var sound: Choice[] = sounds.length > 1 ? sounds.map(function (t, i): Choice {
      return { id: 's' + t.index, label: trackLabel(t, i + 1), on: p.sound !== null ? p.sound === t.index : i === 0, choose: function () { p.chooseSound(t.index as number); } };
    }) : [];
    var text: Choice[] = texts.length ? [{ id: 't-off', label: 'Off', on: p.text === null, choose: function () { p.chooseText(null); } } as Choice].concat(texts.map(function (t, i): Choice {
      return { id: 't' + t.index, label: trackLabel(t, i + 1), on: p.text === t.index, choose: function () { p.chooseText(t.index); } };
    })) : [];
    if (!sound.length && !text.length) return null;
    return { sound: sound, text: text, title: sound.length && text.length ? 'Sound & subtitles' : sound.length ? 'Sound' : 'Subtitles' };
  }

  private panelHtml(c: Choices): string {
    var n = 0;
    function section(title: string, list: Choice[]): string {
      return !list.length ? '' : '<div class="film-panel-head">' + title + '</div>' + list.map(function (x) {
        return '<div class="film-choice' + (x.on ? ' on' : '') + '"' + spot('choice:' + n++) + '><span class="film-tick">' + (x.on ? '✓' : '') + '</span><span class="film-choice-text">' + esc(x.label) + '</span></div>';
      }).join('');
    }
    return '<div class="film-panel-shade"><div class="film-panel"><div class="film-panel-scroll" id="film-panel-scroll"><div class="film-panel-title">' + esc(c.title) + '</div>' +
      section('Sound', c.sound) + section('Subtitles', c.text) + '<div class="film-panel-keys">OK: choose   •   Back: close</div></div></div></div>';
  }

  private openPanel(): void {
    this.panel = this.choices();
    if (!this.panel) return;
    // On the one in use of the first section.
    var first = this.panel.sound.length ? this.panel.sound : this.panel.text;
    this.panelAt = 0;
    for (var i = 0; i < first.length; i++) if (first[i].on) this.panelAt = i;
  }

  private closePanel(): void {
    this.panel = null;
    this.focus = 'tracks';
  }

  private panelKey(k: Key, repeat: boolean, panel: Choices): void {
    var list = panel.sound.concat(panel.text);
    if (k === 'up') this.panelAt = Math.max(0, this.panelAt - 1);
    else if (k === 'down') this.panelAt = Math.min(list.length - 1, this.panelAt + 1);
    else if (k === 'ok' && !repeat) {
      var chosen = list[this.panelAt];
      this.closePanel();
      chosen.choose();
    }
    refresh();
    // A long list follows the focus.
    var self = this;
    setTimeout(function () {
      var box = byId('film-panel-scroll');
      var row = box ? box.querySelectorAll('.film-choice')[self.panelAt] as HTMLElement : null;
      if (box && row) box.scrollTop = Math.max(0, row.offsetTop - box.clientHeight / 2);
    }, 80);
  }

  // ---- the remote ----

  key(k: Key, phase: 'down' | 'up', repeat: boolean): boolean {
    var p = this.player;
    if (phase !== 'down') return true;
    if (k === 'back') {
      if (repeat) return true;
      if (this.panel) this.closePanel();
      else this.hooks.back();
      refresh();
      return true;
    }
    if (p.error !== null) {
      if (k === 'left' || k === 'right') this.focus = k === 'left' ? 'again' : 'leave';
      else if (k === 'ok' && !repeat) {
        if (this.focus === 'leave') this.hooks.back();
        else p.retryNow();
      }
      refresh();
      return true;
    }
    if (this.mediaKey(k, repeat)) {
      this.shown = true;
      this.touched();
      refresh();
      return true;
    }
    if (k !== 'ok' && !isArrow(k)) return false;
    this.touched();
    if (this.panel) {
      this.panelKey(k, repeat, this.panel);
      return true;
    }
    if (!this.shown) {
      // This press brings the controls, and does nothing else.
      this.shown = true;
      this.focus = 'play';
    } else if (k === 'ok') {
      if (!repeat) this.press();
    } else if (this.focus === 'bar' && (k === 'left' || k === 'right')) {
      this.scrub(k === 'right');
    } else {
      this.focus = moveFrom(this.focus, k as 'up' | 'down' | 'left' | 'right') || this.focus;
    }
    refresh();
    return true;
  }

  private mediaKey(k: Key, repeat: boolean): boolean {
    var p = this.player;
    if (k !== 'ff' && k !== 'rew' && k !== 'play' && k !== 'pause' && k !== 'playpause' && k !== 'next' && k !== 'prev') return false;
    // A key held is one press: ⏩ would run past the end within seconds, and the film count as watched.
    if (repeat) return true;
    if (k === 'ff') p.seekBy(SEEK_FORWARD_MS);
    else if (k === 'rew') p.seekBy(-SEEK_BACK_MS);
    else if (k === 'playpause') p.togglePlay();
    else if (k === 'play') { if (p.showsPlay()) p.play(); }
    else if (k === 'pause') p.pause();
    else if (k === 'next') p.next();
    else p.previous();
    return true;
  }

  private press(): void {
    var p = this.player;
    switch (this.focus) {
      case 'previous': p.previous(); break;
      case 'next': p.next(); break;
      case 'back': p.seekBy(-SEEK_BACK_MS); break;
      case 'forward': p.seekBy(SEEK_FORWARD_MS); break;
      case 'play': p.togglePlay(); break;
      case 'tracks': this.openPanel(); break;
      case 'live': this.hooks.liveTv(); break;
    }
  }

  /** Each press moves the place by 10 s; only the last one asks the provider for the film from there. */
  private scrub(forward: boolean): void {
    var self = this;
    var p = this.player;
    if (!p.seekable()) return;
    this.scrubTo = Math.max(0, Math.min(p.duration, (this.scrubTo !== null ? this.scrubTo : p.position) + (forward ? STEP_MS : -STEP_MS)));
    clearTimeout(this.scrubTimer);
    this.scrubTimer = setTimeout(function () {
      var to = self.scrubTo;
      self.scrubTo = null;
      self.touched();
      if (to !== null) p.seekTo(to);
    }, SCRUB_SETTLE_MS);
  }
}

/** A sound or subtitles by its language; "Track 2" when AVPlay names none. */
function trackLabel(t: StreamEntry, number: number): string {
  var info = t.info && typeof t.info === 'object' ? t.info : {};
  return trackLanguage(info.track_lang || info.language || info.lang || null) || 'Track ' + number;
}
