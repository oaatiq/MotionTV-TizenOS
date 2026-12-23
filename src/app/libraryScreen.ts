// Movies and Series, one screen of MotionTV (Android's AppMode.LIBRARY, LibraryScreen.kt): it shows the
// grid, the list of languages, a film's or a series' page, or the film player, by what the model says,
// and gives each the remote. Live TV is stopped while it is open: an account may allow one connection.

import { Key } from '../platform/keys';
import { AvPlayer } from '../platform/avplay';
import { XtreamLogin } from '../core/xtream';
import { LibraryKind } from '../core/library';
import { labelledLanguage } from '../core/languages';
import { LibraryModel } from './libraryModel';
import { providerApi } from './libraryApi';
import { CatalogueStore } from './catalogueStore';
import { tvStore } from './keyStore';
import { hiddenLanguages, setHiddenLanguages } from './playlists';
import { settings } from './settings';
import * as connection from './connection';
import * as records from './records';
import { Screen, esc, refresh, currentScreen } from './screen';
import { Posters } from './posters';
import { View, Parts, byId, spot, showFocus, isArrow } from './viewParts';
import { BrowseView } from './browseView';
import { MovieView, SeriesView } from './detailView';
import { FilmPlayer } from './filmPlayer';
import { FilmView } from './filmView';

export interface LibraryHooks {
  /** Live TV again, on the channel that was on. */
  close: () => void;
  player: AvPlayer;
  screensaver: (on: boolean) => void;
}

/** The languages providers label their categories with, each shown or hidden (LanguagesPanel). */
class LanguagesView implements View {
  private parts = new Parts(null);
  private at = 0;
  private scroll = 0;

  constructor(private languages: { code: string; count: number }[], private changed: (hidden: string[]) => void) {}

  frame(): string {
    this.parts.reset();
    return '<div class="lib-page"><div class="lib-languages"><div class="lib-languages-title">Languages</div>' +
      '<div class="lib-muted">The films, series and categories of a language turned off are left out, in the lists and in search.</div>' +
      (this.languages.length ? '' : '<div class="lib-languages-none">This provider does not label its categories with languages.</div>') +
      '<div class="lib-languages-view" id="lib-languages-view"><div class="lib-languages-rows" id="lib-languages-rows"></div></div>' +
      '<div class="lib-keys">OK: show or hide  •  Back: done</div></div></div>';
  }

  enter(): void { /* the focus starts on the first */ }
  leave(): void { /* nothing goes on */ }

  update(): void {
    var hidden = hiddenLanguages();
    this.parts.put('lib-languages-rows', this.languages.map(function (l, i) {
      var on = hidden.indexOf(l.code) < 0;
      return '<div class="mtv-toggle"' + spot('language:' + i) + '><span class="mtv-toggle-label">' + esc(labelledLanguage(l.code)) +
        (l.count ? '  ·  ' + l.count + (l.count === 1 ? ' category' : ' categories') : '') + '</span><span class="mtv-toggle-state' + (on ? ' on' : '') + '">' + (on ? 'ON' : 'OFF') + '</span></div>';
    }).join(''));
    var row = showFocus('language:' + this.at);
    var view = byId('lib-languages-view');
    var box = byId('lib-languages-rows');
    if (!row || !view || !box) return;
    if (row.offsetTop < this.scroll) this.scroll = row.offsetTop;
    else if (row.offsetTop + row.offsetHeight > this.scroll + view.clientHeight) this.scroll = row.offsetTop + row.offsetHeight - view.clientHeight;
    box.style.transform = 'translateY(' + -this.scroll + 'px)';
  }

  key(k: Key, phase: 'down' | 'up', repeat: boolean): boolean {
    if (phase === 'down') {
      if (k === 'up') this.at = Math.max(0, this.at - 1);
      else if (k === 'down') this.at = Math.max(0, Math.min(this.languages.length - 1, this.at + 1));
      else if (k === 'ok' && !repeat && this.languages[this.at]) {
        var code = this.languages[this.at].code;
        var hidden = hiddenLanguages();
        this.changed(hidden.indexOf(code) >= 0 ? hidden.filter(function (h) { return h !== code; }) : hidden.concat([code]));
      }
      refresh();
    }
    return k === 'ok' || isArrow(k);
  }
}

export class LibraryScreen implements Screen {
  scaledText = true;
  model: LibraryModel;
  private posters = new Posters();
  private view: View | null = null;
  private viewKey = '';
  private drawnKey = '';
  private browse: BrowseView | null = null;
  private languages: LanguagesView | null = null;
  private film: FilmPlayer | null = null;
  private stopHearing: (() => void) | null = null;

  constructor(private hooks: LibraryHooks) {
    var self = this;
    this.model = new LibraryModel(providerApi, new CatalogueStore(tvStore));
    this.model.onChange = function () { self.changed(); };
  }

  /** See-through to the video while a film plays. */
  get transparent(): boolean { return this.film !== null; }
  get mediaKeys(): boolean { return this.film !== null; }

  /** Called before the screen is shown: Movies or Series of [login], the account in use. */
  opening(login: XtreamLogin, playlistId: string, kind: LibraryKind): void {
    this.browse = this.languages = null;
    this.model.open(login, playlistId, kind, hiddenLanguages());
  }

  enter(): void {
    var self = this;
    this.stopHearing = connection.onChange(function (on) {
      if (!on) return;
      self.posters.retry();
      refresh();
    });
    this.sync();
  }

  /** Live TV, or another screen: whatever Movies or Series was reading or playing ends here. */
  leave(): void {
    if (this.stopHearing) this.stopHearing();
    this.stopHearing = null;
    this.leaveFilm();
    if (this.view) this.view.leave();
    this.view = null;
    this.viewKey = this.drawnKey = '';
    this.browse = this.languages = null;
    this.posters.clear();
    this.model.close();
  }

  /** What an account just added has was read, while another screen is on (prefetchAll). */
  onEarlyRead: () => void = function () { /* set by the shell */ };

  private changed(): void {
    if ((currentScreen() as Screen) !== this) {
      if (!this.model.isOpen()) this.onEarlyRead();
      return;
    }
    this.sync();
    refresh();
  }

  private leaveFilm(): void {
    if (this.film) this.film.leave();
    this.film = null;
  }

  /** The view for what the model shows; a film's player starts and ends with its request. */
  private sync(): void {
    var self = this;
    var st = this.model.state;
    if (!this.model.isOpen()) return;
    var key = st.playing ? 'film:' + st.playing.token : st.detail ? 'page:' + st.detail.item.kind + ':' + st.detail.item.id
      : this.languages ? 'languages' : 'browse:' + st.kind;
    if (key === this.viewKey) return;
    if (this.view) this.view.leave();
    this.leaveFilm();
    this.viewKey = key;
    if (st.playing) {
      this.posters.clear();
      var film = new FilmPlayer(this.hooks.player, {
        changed: refresh,
        record: function (p, at, length) { self.model.recordProgress(p, at, length); },
        finished: function () { self.model.closePlayer(); },
        screensaver: this.hooks.screensaver
      }, settings().userAgent, st.playing);
      this.film = film;
      this.view = new FilmView(film, {
        // Its place is saved first: the series' page goes to the next episode by it.
        back: function () {
          self.leaveFilm();
          self.model.back();
        }, liveTv: this.hooks.close
      });
    } else if (st.detail) {
      // The page kept its place while its film played.
      if (this.page && this.page.key === key) this.view = this.page.view;
      else {
        this.view = st.detail.item.kind === 'movies' ? new MovieView(this.model, this.posters) : new SeriesView(this.model, this.posters);
        this.page = { key: key, view: this.view };
      }
    } else if (this.languages) {
      this.view = this.languages;
    } else {
      this.page = null;
      if (!this.browse || this.browseKind !== st.kind) {
        this.browse = new BrowseView(st.kind, this.model, this.posters, { languages: function () { self.openLanguages(); } });
        this.browseKind = st.kind;
      }
      this.view = this.browse;
    }
    this.view.enter();
  }

  private page: { key: string; view: View } | null = null;
  private browseKind: LibraryKind | null = null;

  private openLanguages(): void {
    var self = this;
    if (!this.browse) return;
    this.languages = new LanguagesView(this.browse.languages(), function (hidden) {
      setHiddenLanguages(hidden);
      self.model.setHiddenLanguages(hidden);
    });
    this.sync();
    refresh();
  }

  render(): string {
    this.drawnKey = this.viewKey;
    return this.view ? this.view.frame() : '';
  }

  /** A view on screen puts what changed in place itself; another one is drawn anew. */
  drawInPlace(): boolean {
    return this.view !== null && this.drawnKey === this.viewKey;
  }

  after(): void {
    if (this.view) this.view.update();
  }

  key(k: Key, phase: 'down' | 'up', repeat: boolean, t: number): boolean {
    if (!this.view) return false;
    // A view takes Back only for what is its own: the search field's keyboard, the film's panel.
    if (this.view.key(k, phase, repeat, t)) return true;
    if (k !== 'back' || phase !== 'down' || repeat) return k === 'back';
    if (this.languages && !this.film && !this.model.state.detail) {
      this.languages = null;
      if (this.browse) this.browse.backFromLanguages();
      this.sync();
      refresh();
    } else if (!this.model.back()) {
      records.info('Movies and Series closed');
      this.hooks.close();
    }
    return true;
  }

  appHidden(): void {
    if (this.film) this.film.hidden();
  }

  appVisible(): void {
    if (this.film) this.film.visible();
    this.model.appVisible();
    refresh();
  }
}
