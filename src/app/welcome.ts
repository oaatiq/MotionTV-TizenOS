// MotionTV's quick setup on a TV, as Android MotionTV's WelcomeScreen (ui/welcome/WelcomeScreen.kt; the
// play build's QUICK_SETUP): what a first start opens on, in place of Settings › Playlists, while there
// is no playlist and no Settings PIN (AppViewModel.welcomeFits). Three steps, counted at the top: add
// the TV service, its channels load, and TV starts.
//
//   CHOOSE   What did your provider send you? A user name and password, a link, or no provider yet
//   SIGN_IN  the server address, user name and password, and Sign in
//   LINK     the playlist link, and Add the link
//   Loading  while the channels load: TV starts by itself once they have
//   All set  what came with them, and TV in 5 s (rememberAutoStart)
//
// Back steps back a page; on the first it leaves MotionTV, and once all is set it starts TV. While the
// channels load it waits for them. What was typed is kept while they load: a sign-in that did not work
// comes back as it was, with the focus on Sign in.
//
// Not here, in docs/parity: Android's first page, the phone's QR code (START) and "Use my phone
// instead", as a Tizen web application cannot serve the phone's page (LIM-01, D-01): the quick setup
// starts on CHOOSE, whose Back then leaves MotionTV.

import { Key } from '../platform/keys';
import { esc, refresh, Screen } from './screen';
import { Form } from './form';
import { loginFromLink } from '../core/xtream';
import * as flows from './playlistFlows';
import * as records from './records';
import {
  ICON_KEY, ICON_LINK, ICON_PLAY, ICON_LOGIN, ICON_CHECK, ICON_WARNING, ICON_LIVE_TV, ICON_DNS, ICON_PERSON, ICON_LOCK, AUTO_START_MS
} from './playlistsUi';
import { ICON_SETTINGS } from './admin';
import { MOVIES_ICON, SERIES_ICON } from './icons';
import { playlistById } from './playlists';
import { LibraryKind } from '../core/library';

/** The width the quick setup has (1920 less the overscan, 48 dp each side), which formWidth takes parts of. */
var WIDTH = 1728;
var STEPS = 3;
var AUTO_START_TICK_MS = 100;

export type WelcomePage = 'choose' | 'signin' | 'link';

export interface WelcomeHooks {
  /** The channels on TV, for the flows. */
  flow: flows.FlowHooks;
  /** The first playlist is in: TV starts on it (AppViewModel.finishWelcome). */
  finish: () => void;
  /** Settings, for what the quick setup leaves out (openSettingsFromWelcome). */
  openSettings: () => void;
  /** Movies or Series, from All set (AppViewModel.openLibrary). */
  openLibrary?: (kind: LibraryKind) => void;
  /** Whether the provider of a playlist just added has films, or series: null until it has said (LibraryModel.offered). */
  offers?: (playlistId: string, kind: LibraryKind) => boolean | null;
  /** Back on the first page. */
  exitApp: () => void;
}

/** What the quick setup shows: a page, or for the whole screen the channels loading or All set. */
type View = WelcomePage | 'loading' | 'added';

function formWidth(fraction: number): number {
  return Math.round(WIDTH * fraction);
}

/** A count as Android's NumberFormat writes it in English: 12,345. */
export function grouped(n: number): string {
  var s = String(Math.floor(Math.abs(n)));
  var out = '';
  while (s.length > 3) {
    out = ',' + s.substring(s.length - 3) + out;
    s = s.substring(0, s.length - 3);
  }
  return (n < 0 ? '-' : '') + s + out;
}

export class WelcomeScreen implements Screen {
  page: WelcomePage = 'choose';
  private form = new Form();
  private view: View | null = null;
  private scrollTop = 0;

  // The draft (Draft): kept while the channels load.
  private server = '';
  private user = '';
  private pass = '';
  private showPassword = false;
  private link = '';

  // TV in a moment (rememberAutoStart).
  private autoKey: string | null = null;
  private autoWaited = 0;
  private autoStayed = false;
  private autoTimer: any = null;

  constructor(private hooks: WelcomeHooks) {
    var self = this;
    flows.onFlowChange(function () { if (self.shown) refresh(); });
  }

  private shown = false;

  /** The quick setup opens: on its first page, with nothing typed (the screen is composed anew). */
  opening(): void {
    this.server = '';
    this.user = '';
    this.pass = '';
    this.showPassword = false;
    this.link = '';
    this.view = null;
    this.stopAuto();
    this.go('choose');
  }

  enter(): void {
    this.shown = true;
  }

  leave(): void {
    this.shown = false;
    this.stopAuto();
    if (this.form.isTyping()) this.form.stopTyping(false);
  }

  private go(page: WelcomePage): void {
    this.page = page;
    this.scrollTop = 0;
    // What the last page said is not carried to the next (LaunchedEffect(page) clearPlaylistMessages).
    flows.clearPlaylistMessages();
    refresh();
  }

  private status(): flows.AddStatus | null {
    return flows.flowState().addStatus;
  }

  private currentView(): View {
    var status = this.status();
    if (status && status.kind === 'added') return 'added';
    if (status && status.kind === 'checking') return 'loading';
    return this.page;
  }

  /** The step reached: 3 once added, 2 while loading, else 1. */
  private step(view: View): number {
    return view === 'added' ? 3 : view === 'loading' ? 2 : 1;
  }

  // ---- the remote ----

  key(k: Key, phase: 'down' | 'up', repeat: boolean): boolean {
    if (this.form.isTyping()) return this.form.key(k, phase, repeat);
    var view = this.currentView();
    if (k === 'back') {
      if (phase !== 'down' || repeat) return true;
      if (view === 'added') this.finish();
      else if (view === 'loading') { /* it waits for the channels */ }
      else if (view === 'choose') {
        records.info('Leaving: Back on the quick setup');
        this.hooks.exitApp();
      } else this.go('choose');
      return true;
    }
    if (view === 'loading') return k === 'up' || k === 'down' || k === 'left' || k === 'right' || k === 'ok';
    var before = this.form.focus;
    var handled = this.form.key(k, phase, repeat);
    // With a remote, moving off Watch live TV now is taking over: TV waits.
    if (view === 'added' && before === 'watch' && this.form.focus !== before) this.autoStayed = true;
    return handled;
  }

  private finish(): void {
    this.stopAuto();
    records.info('Quick setup done: TV starts');
    this.hooks.finish();
  }

  // ---- drawing ----

  render(): string {
    var view = this.currentView();
    if (view !== this.view) {
      var was = this.view;
      this.view = view;
      this.scrollTop = 0;
      // Where the focus starts: the first card or field; back from a sign-in that did not work, on the
      // button that tries again; All set, on Watch live TV.
      var status = this.status();
      var retry = was === 'loading' && !!status && status.kind === 'failed';
      this.form.focus = view === 'choose' ? 'signin'
        : view === 'signin' ? (retry ? 'submit' : 'server')
        : view === 'link' ? (retry ? 'submit' : 'link')
        : view === 'added' ? 'watch' : '';
    }
    this.form.begin();
    var body = view === 'added' ? this.allSet()
      : view === 'loading' ? this.loading()
      : view === 'signin' ? this.signInPage()
      : view === 'link' ? this.linkPage()
      : this.choosePage();
    this.form.end();
    var hint = view === 'added' ? 'OK or Back: watch now'
      : view === 'loading' ? 'TV starts by itself once your channels have loaded'
      : view === 'choose' ? 'Arrows: move  ·  OK: choose  ·  Back: leave MotionTV'
      : 'Arrows: move  ·  OK: choose  ·  Back: go back';
    var kind = view === 'added' ? 'middle ws-added' : view === 'loading' ? 'middle ws-loading' : view === 'choose' ? 'ws-choose' : 'ws-form';
    return '<div class="mtv-ws">' + this.header(this.step(view)) +
      '<div class="mtv-ws-body" id="mtv-ws-body"><div class="mtv-ws-inner ' + kind + '">' + body + '</div></div>' +
      '<div class="mtv-ws-hint">' + esc(hint).replace(/ {2}/g, '&nbsp; ') + '</div></div>';
  }

  /** Keeps the focus in sight, the keyboard on the field typed in, and TV's count going. */
  after(): void {
    var box = document.getElementById('mtv-ws-body') as HTMLElement | null;
    var focused = document.getElementById('mtv-focus') as HTMLElement | null;
    if (box) {
      box.scrollTop = this.scrollTop;
      if (focused) {
        var top = 0;
        var node: HTMLElement | null = focused;
        while (node && node !== box) {
          top += node.offsetTop;
          node = node.offsetParent as HTMLElement | null;
        }
        var margin = 40;
        if (top - margin < box.scrollTop) box.scrollTop = Math.max(0, top - margin);
        else if (top + focused.offsetHeight + margin > box.scrollTop + box.clientHeight) box.scrollTop = top + focused.offsetHeight + margin - box.clientHeight;
      }
      this.scrollTop = box.scrollTop;
    }
    this.form.after();
    this.syncAuto();
  }

  /** The name, and how far the setup is: three dots, and "Step 1 of 3" in words (Header, StepDots). */
  private header(step: number): string {
    var dots = '';
    for (var i = 1; i <= STEPS; i++) {
      dots += '<span class="mtv-ws-dot' + (i <= step ? ' reached' : '') + (i === step ? ' now' : '') + '"></span>';
      if (i < STEPS) dots += '<span class="mtv-ws-line' + (i < step ? ' reached' : '') + '"></span>';
    }
    return '<div class="mtv-ws-head"><span class="mtv-ws-logo">' + ICON_PLAY + '</span><span class="mtv-ws-name">MotionTV</span>' +
      '<span class="mtv-ws-name ghost" aria-hidden="true">MotionTV</span><span class="mtv-ws-fill"></span><span class="mtv-ws-dots">' + dots +
      '</span><span class="mtv-ws-step">Step ' + step + ' of ' + STEPS + '</span><span class="mtv-ws-fill"></span></div>';
  }

  private title(text: string, center: boolean): string {
    return '<div class="mtv-ws-title' + (center ? ' center' : '') + '">' + esc(text) + '</div>';
  }

  private subtitle(text: string, center: boolean): string {
    return '<div class="mtv-ws-sub' + (center ? ' center' : '') + '">' + esc(text) + '</div>';
  }

  // ---- CHOOSE (TvChoose) ----

  private choosePage(): string {
    var self = this;
    var html = this.title('What did your provider send you?', true) + this.subtitle('You will type it with the remote.', true);
    html += '<div class="mtv-ws-cards">' +
      this.card('signin', ICON_KEY, 'A user name and password', 'Brings live TV, films and series.', 'server · user · pass', false, function () { self.go('signin'); }) +
      this.card('link', ICON_LINK, 'A link', 'Brings live TV.', 'http://…/list.m3u', true, function () { self.go('link'); }) +
      this.card('demo', ICON_PLAY, 'No provider yet', 'Free test channels, to see how MotionTV works.', null, true, function () {
        flows.addDemoPlaylist(self.hooks.flow);
      }) + '</div>';
    html += '<div class="mtv-ws-buttons">' + this.form.button('settings', 'More options in Settings', function () {
      records.info('Quick setup: Settings opened');
      self.hooks.openSettings();
    }, false, ICON_SETTINGS) + '</div>';
    return html;
  }

  /** One way to add, as a card (ChoiceCard); [sample]: what it looks like in a provider's message. */
  private card(id: string, icon: string, title: string, text: string, sample: string | null, beside: boolean, ok: () => void): string {
    var focused = this.form.at(id, ok, beside);
    return '<div class="mtv-ws-card' + (focused ? ' focus" id="mtv-focus' : '') + '"><span class="mtv-ws-tile">' + icon + '</span>' +
      '<div class="mtv-ws-card-title">' + esc(title) + '</div><div class="mtv-ws-card-text">' + esc(text) + '</div>' +
      (sample !== null ? '<div class="mtv-ws-card-fill"></div><div class="mtv-ws-sample">' + esc(sample) + '</div>' : '') + '</div>';
  }

  // ---- SIGN_IN and LINK ----

  private signInPage(): string {
    var self = this;
    var html = this.title('Your provider\'s sign-in', false) +
      this.subtitle('The server address, user name and password your provider sent you.', false);
    // SignInFields.
    html += this.form.field({
      id: 'server', label: 'Server address', value: this.server, placeholder: 'http://provider.example:8080', icon: ICON_DNS,
      width: formWidth(0.8), set: function (v) { self.server = v; }
    });
    html += this.form.field({
      id: 'user', label: 'User name', value: this.user, icon: ICON_PERSON, width: formWidth(0.6), set: function (v) { self.user = v; }
    });
    html += this.form.field({
      id: 'pass', label: 'Password', value: this.pass, icon: ICON_LOCK, width: formWidth(0.6), password: !this.showPassword,
      set: function (v) { self.pass = v; }
    });
    html += this.form.toggle('show-pass', 'Show the password', this.showPassword, function () {
      self.showPassword = !self.showPassword;
      refresh();
    }, formWidth(0.6));
    html += this.failure();
    html += '<div class="mtv-btn-row">' + this.form.button('submit', 'Sign in', function () {
      flows.addSignIn(self.server, self.user, self.pass, '', self.hooks.flow);
    }, false, ICON_LOGIN) + '</div>';
    return html;
  }

  private linkPage(): string {
    var self = this;
    var html = this.title('Your playlist link', false) + this.subtitle('The address your provider sent you, starting with http.', false);
    html += this.form.field({
      id: 'link', label: 'Playlist link', value: this.link, placeholder: 'http://provider.example/list.m3u', icon: ICON_LINK,
      width: formWidth(0.9), set: function (v) { self.link = v; }
    });
    // LinkKindHint, as Settings › Playlists has it.
    html += loginFromLink(this.link) !== null
      ? '<div class="mtv-pl-hint accent">' + ICON_KEY + 'This link is a provider login: films and series come with it.</div>'
      : '<div class="mtv-pl-hint">A provider login\'s link (…/get.php?username=…) works too, and also brings films and series.</div>';
    html += this.failure();
    html += '<div class="mtv-btn-row">' + this.form.button('submit', 'Add the link', function () {
      flows.addTypedPlaylist(self.link, '', self.hooks.flow);
    }, false, ICON_CHECK) + '</div>';
    return html;
  }

  /** Why the TV service was not added, in the warning colour, and that nothing changed (Failure). */
  private failure(): string {
    var status = this.status();
    if (!status || status.kind !== 'failed') return '';
    return '<div class="mtv-ws-fail" style="width:' + formWidth(0.8) + 'px"><span class="mtv-ws-fail-icon">' + ICON_WARNING + '</span><div>' +
      '<div class="mtv-ws-fail-title">Not added</div><div class="mtv-ws-fail-text">' + esc(status.message + ' Nothing was changed.') + '</div></div></div>';
  }

  // ---- step 2 and step 3 ----

  /** The channels loading, which is all there is to see meanwhile: TV follows by itself. */
  private loading(): string {
    var status = this.status();
    var step = status && status.kind === 'checking' ? status.step : '';
    return this.title('Loading your channels', true) +
      this.subtitle('A large TV service can take a minute or two. TV starts by itself when they are ready.', true) +
      '<div class="mtv-progress"><span class="mtv-dots"><i></i><i></i><i></i></span><span>' + esc(step || 'Checking your TV service…') + '</span></div>';
  }

  /** All set: what the TV service brought, and TV in a few seconds; Watch live TV to go at once. */
  private allSet(): string {
    var self = this;
    var status = this.status();
    if (!status || status.kind !== 'added') return '';
    var auto = this.autoStart('added:' + status.playlistId, status.count > 0);
    var html = '<span class="mtv-ws-done">' + ICON_CHECK + '</span>' + this.title('All set!', true) + this.subtitle('Your TV service is ready.', true);
    html += '<div class="mtv-ws-counts"><div class="mtv-ws-count">' + ICON_LIVE_TV + '<div class="mtv-ws-count-value">' + esc(grouped(status.count)) + '</div>' +
      '<div class="mtv-ws-count-label">' + (status.count === 1 ? 'Live channel' : 'Live channels') + '</div></div>';
    var id = status.playlistId;
    var saved = playlistById(id);
    var login = !!this.hooks.openLibrary && !!saved && loginFromLink(saved.url) !== null;
    var has = function (kind: LibraryKind): boolean | null { return self.hooks.offers ? self.hooks.offers(id, kind) : null; };
    // Included once the provider has answered that it has them, greyed out once it has said it has none.
    var tile = function (kind: LibraryKind, icon: string, name: string): string {
      var there = has(kind);
      return '<div class="mtv-ws-count' + (there === false ? ' greyed' : '') + '">' + icon + '<div class="mtv-ws-count-value">' + name + '</div>' +
        '<div class="mtv-ws-count-label">' + (there === null ? '' : there ? 'Included' : 'Not included') + '</div></div>';
    };
    html += (login ? tile('movies', MOVIES_ICON, 'Films') + tile('series', SERIES_ICON, 'Series') : '') + '</div>';
    if (auto.active) {
      var seconds = Math.ceil(Math.max(0, auto.remainingMs) / 1000);
      var fraction = Math.max(0, Math.min(1, 1 - auto.remainingMs / AUTO_START_MS));
      html += '<div class="mtv-ws-soon"><div class="mtv-soon-text" id="mtv-soon-text">' + (seconds <= 0 ? 'Starting TV…' : 'TV starts in ' + seconds + ' s') + '</div>' +
        '<div class="mtv-soon-bar"><div class="mtv-soon-fill" id="mtv-soon-fill" style="width:' + Math.round(fraction * 1000) / 10 + '%"></div></div></div>';
    }
    var open = function (kind: LibraryKind, icon: string, name: string): string {
      if (has(kind) === false) return '<span class="mtv-btn greyed"><span class="mtv-btn-icon">' + icon + '</span>' + name + '</span>';
      return self.form.button(kind, name, function () {
        self.stopAuto();
        self.hooks.openLibrary!(kind);
      }, true, icon);
    };
    html += '<div class="mtv-ws-buttons">' + this.form.button('watch', auto.active ? 'Watch live TV now' : 'Watch live TV', function () { self.finish(); }, false, ICON_PLAY) +
      (login ? open('movies', MOVIES_ICON, 'Films') + open('series', SERIES_ICON, 'Series') : '') + '</div>';
    html += '<div class="mtv-ws-small">Favorites, categories and preferences are in Settings, whenever you want them.</div>';
    return html;
  }

  // ---- TV in a moment (rememberAutoStart) ----

  private autoWanted = false;

  private autoStart(key: string, eligible: boolean): { active: boolean; remainingMs: number } {
    if (key !== this.autoKey) {
      this.autoKey = key;
      this.autoWaited = 0;
      this.autoStayed = false;
    }
    var active = eligible && !this.autoStayed;
    this.autoWanted = active;
    return { active: active, remainingMs: AUTO_START_MS - this.autoWaited };
  }

  private syncAuto(): void {
    var self = this;
    var wanted = this.autoWanted && this.view === 'added';
    this.autoWanted = false;
    if (!wanted) {
      if (this.autoTimer !== null) clearInterval(this.autoTimer);
      this.autoTimer = null;
      return;
    }
    if (this.autoTimer !== null) return;
    this.autoTimer = setInterval(function () { self.tick(); }, AUTO_START_TICK_MS);
  }

  private tick(): void {
    this.autoWaited += AUTO_START_TICK_MS;
    if (this.autoWaited >= AUTO_START_MS) {
      this.finish();
      return;
    }
    // Only the count and its bar change: the rest of the screen is not drawn again for them.
    var remaining = AUTO_START_MS - this.autoWaited;
    var text = document.getElementById('mtv-soon-text');
    var fill = document.getElementById('mtv-soon-fill') as HTMLElement | null;
    if (text) text.textContent = 'TV starts in ' + Math.ceil(remaining / 1000) + ' s';
    if (fill) fill.style.width = Math.round((1 - remaining / AUTO_START_MS) * 1000) / 10 + '%';
  }

  private stopAuto(): void {
    if (this.autoTimer !== null) clearInterval(this.autoTimer);
    this.autoTimer = null;
    this.autoKey = null;
    this.autoWaited = 0;
    this.autoStayed = false;
  }
}
