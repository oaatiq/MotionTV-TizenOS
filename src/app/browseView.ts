// Movies and Series: the grid (Android's Browse, TvBrowse and TvPosterGrid in LibraryScreen.kt). The
// categories at the left with Continue watching first, the posters at the right, two rows of them, the
// tabs, the search and Languages above, and under the grid the whole title of the poster in focus.
//
//   categories   ▲ ▼ move, and the one rested on for 0.3 s shows; OK or ▶ goes to the first poster of the
//                top row
//   posters      ▲ ▼ ◀ ▶ move, CH+ CH− go a page; OK opens the page, or, in Continue watching, plays on
//                (held: the page)
//   Back         out of a search, then live TV
//
// The grid keeps its place while a page or a film is over it. What loads never moves the focus: it goes
// to a poster only when the viewer sends it there. Only the rows in sight, and one either side, are in
// the page, however many films a category has.

import { Key } from '../platform/keys';
import {
  LibraryKind, LibraryItem, WatchEntry, GridOrder, sortItems, nextOrder, orderLabel, pageJumpTarget, isHidden, tagText, languagesIn,
  yearAndRating, watchedFraction, episodeTitle, formatClock
} from '../core/library';
import { splitLanguageTag, withoutSharedStart, TaggedName } from '../core/names';
import { LibraryModel, CONTINUE_KEY, Load, noun } from './libraryModel';
import { hiddenLanguages, gridOrder, setGridOrder, textSizePercent } from './playlists';
import { spPx, robotoLine } from './textScale';
import { tagBadge } from './listView';
import * as progress from './watchProgress';
import { esc, refresh, keyUpsCome } from './screen';
import { Posters } from './posters';
import { View, Parts, byId, spot, showFocus, moveFrom, failedText, picture, button, progressBar, isArrow } from './viewParts';

var PREVIEW_DELAY_MS = 300;
var PREFETCH_DELAY_MS = 400;
var NEIGHBOUR_POSTERS_DELAY_MS = 700;
/** Cards made as the screen is drawn; a longer list is made in steps between which the remote answers. */
var MADE_AT_ONCE = 300;
var HOLD_MS = 500;
/** OK let go, as far as can be told, this long after its last press on a TV that sends no key-ups. */
var RELEASE_INFERRED_MS = 700;
var SEARCH_MAX = 60;

var ROWS = 2;
var ROW_GAP = 28;
var COLUMN_GAP = 28;
var GRID_PADDING = 16;
var TITLE_GAP = 8;
var CLOSE_ICON = '<svg viewBox="0 0 24 24"><path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/></svg>';

interface Card {
  key: string;
  item: LibraryItem;
  /** Continue watching's: OK plays on, holding it opens the page. */
  entry: WatchEntry | null;
  title: string;
  fullTitle: string;
  badge: string | null;
  caption: string | null;
}

interface Row { key: string; name: string; badge: string | null; count: number | null; }

interface Sizes { poster: number; width: number; title: number; row: number; columns: number; height: number; }

/** The cards of [items]: without the label the [heading] says, nor the start all their names share with it. */
function cardsOf(items: LibraryItem[], heading: TaggedName | null): Card[] {
  var names = items.map(function (i) { return splitLanguageTag(i.name); });
  var rests = names.map(function (n) { return n.rest; });
  var titles = heading ? withoutSharedStart(rests, heading.rest) : rests;
  return items.map(function (item, i): Card {
    var tag = names[i].tag;
    var said = tag !== null && heading !== null && heading.tag !== null && tag.toLowerCase() === heading.tag.toLowerCase();
    return {
      key: item.kind + '|' + item.id, item: item, entry: null, title: titles[i], fullTitle: rests[i], badge: tag !== null && !said ? tagText(tag) : null,
      caption: yearAndRating(item)
    };
  });
}

export class BrowseView implements View {
  private focus = '';
  /** The viewer has moved the focus: where it starts is no longer the screen's to say. */
  private moved = false;
  private parts: Parts;
  private rows: Row[] = [];
  private catKey: string | null = null;
  private catScroll = 0;
  private cards: Card[] = [];
  private ready = false;
  private cardsFrom: any[] = [];
  private listKey = '';
  private cardsKey = '';
  private making: any = null;
  private at = 0;
  private top = 0;
  private rowElements: { [row: string]: { el: HTMLElement; html: string } } = {};
  private sizes: Sizes | null = null;
  /** The card opened, which has the focus again on the way back. */
  private opened: string | null = null;
  /** The card the focus was on last, or null when it was on the categories since. */
  private lastCard: string | null = null;
  private beforeSearch: { listKey: string; card: string | null; top: number } | null = null;
  private restoring: { listKey: string; card: string | null; top: number } | null = null;
  private typing = false;
  private awaiting = false;
  private failedShown = '';
  private previewTimer: any = null;
  private prefetchTimer: any = null;
  private neighbourTimer: any = null;
  private neighboursOf = '';
  private okDownAt = 0;
  private okTimer: any = null;
  private onScreen = false;

  constructor(private kind: LibraryKind, private model: LibraryModel, private posters: Posters, private hooks: { languages: () => void }) {
    this.parts = new Parts(posters);
    this.focus = 'tab:' + kind;
  }

  // ---- on and off screen ----

  frame(): string {
    this.parts.reset();
    this.rowElements = {};
    this.sizes = null;
    return '<div class="lib-page"><div class="lib-head"><div id="lib-tabs"></div><div class="lib-search" id="lib-search"></div><div id="lib-languages"></div></div>' +
      '<div class="lib-main"><div class="lib-cats" id="lib-cats" data-clip="1"><div class="lib-cat-rows" id="lib-cat-rows"></div></div><div class="lib-divider"></div>' +
      '<div class="lib-side"><div class="lib-heading" id="lib-heading"></div><div class="lib-grid" id="lib-grid" data-clip="1">' +
      '<div class="lib-rows" id="lib-rows"></div><div class="lib-message" id="lib-message"></div></div></div></div>' +
      '<div class="lib-line" id="lib-line"></div></div>';
  }

  enter(): void {
    this.onScreen = true;
    this.awaiting = false;
    if (this.opened !== null) {
      // Back from a page or a film: on the card that was opened.
      this.restoring = { listKey: this.listKey, card: this.opened, top: this.top };
      this.opened = null;
    }
  }

  leave(): void {
    this.onScreen = false;
    this.typing = false;
    clearTimeout(this.previewTimer);
    clearTimeout(this.prefetchTimer);
    clearTimeout(this.neighbourTimer);
    this.neighboursOf = '';
    this.forgetOk();
    this.posters.readAhead([]);
  }

  /** The Languages list was just closed: the focus goes back to its button. */
  backFromLanguages(): void {
    this.focus = 'languages';
    this.moved = true;
    this.restoring = null;
  }

  // ---- what there is to show ----

  private categoryRows(): Row[] {
    var st = this.model.state;
    var hidden = hiddenLanguages();
    var rows: Row[] = [];
    var watching = this.model.continueEntries().length;
    if (watching) rows.push({ key: CONTINUE_KEY, name: 'Continue watching', badge: null, count: watching });
    if (st.categories.s === 'done') {
      for (var i = 0; i < st.categories.value.length; i++) {
        var c = st.categories.value[i];
        if (isHidden(c.name, hidden)) continue;
        var n = splitLanguageTag(c.name);
        rows.push({ key: c.id, name: n.rest, badge: n.tag !== null ? tagText(n.tag) : null, count: null });
      }
    }
    return rows;
  }

  private heading(): TaggedName {
    var st = this.model.state;
    if (st.results) {
      var close = st.resultsAreClose && st.results.s === 'done';
      return { tag: null, rest: (close ? 'Close to “' : 'Results for “') + st.query.trim() + '”' };
    }
    if (st.categoryKey === CONTINUE_KEY) return { tag: null, rest: 'Continue watching' };
    if (st.categories.s === 'done') {
      for (var i = 0; i < st.categories.value.length; i++) if (st.categories.value[i].id === st.categoryKey) return splitLanguageTag(st.categories.value[i].name);
    }
    return { tag: null, rest: this.kind === 'movies' ? 'Films' : 'Series' };
  }

  /** What the cards are made from: null while there is nothing to make them from yet. */
  private source(): Load<LibraryItem[]> {
    var st = this.model.state;
    if (st.results) return st.results;
    if (st.categories.s === 'failed') return st.categories;
    return st.items;
  }

  /** Makes the cards again when what they are made from changed. */
  private makeCards(): void {
    var self = this;
    var st = this.model.state;
    var source = this.source();
    var order: GridOrder = gridOrder();
    var hidden = hiddenLanguages();
    var searching = !!st.results;
    var continuing = !searching && st.categoryKey === CONTINUE_KEY;
    var listKey = [this.kind, searching, searching ? st.query.trim() : st.categoryKey, order].join('|');
    var from = [listKey, source.s, source.s === 'done' ? source.value : null, hidden, continuing ? progress.watched() : null, st.categories.s];
    var same = from.length === this.cardsFrom.length && from.every(function (v, i) { return v === self.cardsFrom[i]; });
    if (same) return;
    this.cardsFrom = from;
    clearTimeout(this.making);
    if (this.listKey !== listKey) {
      this.listKey = listKey;
      this.ready = false;
    }
    if (source.s !== 'done') {
      this.ready = false;
      return;
    }
    if (continuing) {
      this.setCards(this.model.continueEntries().map(function (e) { return self.watchedCard(e); }));
      return;
    }
    if (searching) {
      this.setCards(cardsOf(source.value, null));
      return;
    }
    var heading = this.heading();
    var items = source.value;
    if (items.length <= MADE_AT_ONCE) {
      this.setCards(cardsOf(sortItems(items.filter(function (i) { return !isHidden(i.name, hidden); }), order), heading));
      return;
    }
    // Meanwhile the same list keeps its cards as they were; another one says "Loading…".
    var step = function (fn: () => void): void { self.making = setTimeout(fn, 0); };
    step(function () {
      var shown = items.filter(function (i) { return !isHidden(i.name, hidden); });
      step(function () {
        var sorted = sortItems(shown, order);
        step(function () {
          self.setCards(cardsOf(sorted, heading));
          refresh();
        });
      });
    });
  }

  private watchedCard(e: WatchEntry): Card {
    var name = splitLanguageTag(e.title);
    var caption = 'Stopped at ' + formatClock(e.positionMs);
    if (e.kind === 'episode') {
      var title = e.episodeTitle !== null ? episodeTitle(e.episodeTitle, e.title, e.episode || 0) : null;
      caption = 'S' + (e.season === null ? 1 : e.season) + ' E' + (e.episode || 0) + (title ? ' · ' + title : '');
    }
    return {
      key: 'w|' + e.kind + '|' + (e.seriesId !== null ? e.seriesId : e.id), item: this.model.watchedItem(e), entry: e, title: name.rest, fullTitle: name.rest,
      badge: name.tag !== null ? tagText(name.tag) : null, caption: caption
    };
  }

  /** Puts [cards] in the grid: another list starts at its top; the same one keeps its place and its focus. */
  private setCards(cards: Card[]): void {
    var before = this.cards[this.at];
    var sameList = this.cardsKey === this.listKey;
    this.cards = cards;
    this.ready = true;
    this.cardsKey = this.listKey;
    if (sameList && before) this.at = this.placeOf(before.key, Math.min(this.at, Math.max(0, cards.length - 1)));
    else {
      this.at = 0;
      this.top = 0;
    }
  }

  private placeOf(key: string | null, otherwise: number): number {
    for (var i = 0; i < this.cards.length; i++) if (this.cards[i].key === key) return i;
    return otherwise;
  }

  // ---- drawing ----

  update(): void {
    var st = this.model.state;
    this.rows = this.categoryRows();
    this.makeCards();
    if (st.results && !this.beforeSearch) {
      // A search takes the grid's place, and gives it back when it ends.
      this.beforeSearch = this.searchedFrom;
    } else if (!st.results && this.beforeSearch) {
      this.restoring = this.beforeSearch;
      this.beforeSearch = null;
    }
    if (!st.results) {
      this.searchedFrom = { listKey: this.listKey, card: this.lastCard, top: this.top };
    }
    this.settleFocus();

    var tab = function (kind: LibraryKind, label: string): string {
      return '<span class="lib-chip' + (st.kind === kind ? ' on' : '') + '"' + spot('tab:' + kind) + '>' + label + '</span>';
    };
    this.parts.put('lib-tabs', tab('movies', 'Movies') + tab('series', 'Series'));
    this.updateSearch();
    var hidden = hiddenLanguages().length;
    this.parts.put('lib-languages', '<span class="lib-chip"' + spot('languages') + '>Languages' + (hidden ? ' · ' + hidden + ' hidden' : '') + '</span>');
    this.parts.put('lib-cat-rows', this.rows.map(function (r, i) {
      return '<div class="lib-cat"' + spot('cat:' + i) + '>' + (r.badge !== null ? tagBadge(r.badge, 'b26') : '') +
        '<span class="lib-cat-name" dir="auto">' + esc(r.name) + '</span>' + (r.count !== null ? '<span class="lib-cat-count">' + r.count + '</span>' : '') + '</div>';
    }).join(''));
    this.markShown();

    var source = this.source();
    var heading = this.heading();
    var orderShown = !st.results && st.categoryKey !== null && st.categoryKey !== CONTINUE_KEY;
    this.parts.put('lib-heading', (heading.tag !== null ? tagBadge(tagText(heading.tag), 'b32') : '') + '<span class="lib-title" dir="auto">' + esc(heading.rest) + '</span>' +
      (this.ready ? '<span class="lib-count">' + this.cards.length + '</span>' : '') + (st.updated && !st.results ? '<span class="lib-updated">Updated</span>' : '') +
      '<span class="lib-fill"></span>' + (orderShown ? '<span class="lib-order"' + spot('order') + '>Order: ' + esc(orderLabel(gridOrder())) + '</span>' : ''));
    var message = source.s === 'failed' ? failedText(source) + '<div class="lib-retry">' + button('retry', 'Try again') + '</div>'
      : !this.ready ? esc(this.loadingText()) : !this.cards.length ? esc(this.emptyText()) : '';
    this.parts.put('lib-message', message);
    this.updateGrid(message !== '');
    this.updateLine();
    var focused = showFocus(this.focusSpot());
    if (this.zone() === 'cat' && focused) this.scrollCategories(focused);
    this.neighboursSoon();
  }

  private searchedFrom: { listKey: string; card: string | null; top: number } = { listKey: '', card: null, top: 0 };

  private loadingText(): string {
    var st = this.model.state;
    var count = st.indexing[this.kind];
    if (!st.results || count === undefined) return 'Loading…';
    return 'Reading the whole list of ' + noun(this.kind) + ' for search, once' + (count > 0 ? ': ' + count + ' so far…' : '…');
  }

  private emptyText(): string {
    var st = this.model.state;
    if (st.results) return 'Nothing matches “' + st.query.trim() + '”.';
    return st.categoryKey === CONTINUE_KEY ? 'Nothing started yet.' : 'This category is empty.';
  }

  private markShown(): void {
    var box = byId('lib-cat-rows');
    var st = this.model.state;
    for (var i = 0; box && i < box.children.length; i++) {
      var on = !st.results && !!this.rows[i] && this.rows[i].key === st.categoryKey;
      if (on !== box.children[i].classList.contains('shown')) {
        if (on) box.children[i].classList.add('shown');
        else box.children[i].classList.remove('shown');
      }
    }
  }

  /** The search field: while the TV's keyboard is on it, it is left alone. */
  private updateSearch(): void {
    var self = this;
    var query = this.model.state.query;
    var html = this.typing
      ? '<div class="lib-field typing"><input id="lib-input" type="text" maxlength="' + SEARCH_MAX + '" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false"></div>'
      : '<div class="lib-field"' + spot('search') + '>' + (query ? '<span class="lib-query" dir="auto">' + esc(query) + '</span>' : '<span class="lib-hint">Search all ' + noun(this.kind) + '</span>') + '</div>' +
        (query ? '<span class="lib-clear"' + spot('clear') + '>' + CLOSE_ICON + '</span>' : '');
    if (!this.parts.put('lib-search', html) || !this.typing) return;
    var input = byId('lib-input') as HTMLInputElement | null;
    if (!input) return;
    input.value = query;
    var field = input;
    input.oninput = function () { self.model.setQuery(field.value.substring(0, SEARCH_MAX)); };
    input.focus();
    try { input.setSelectionRange(query.length, query.length); } catch (e) { /* not a text input */ }
  }

  /** The posters' sizes: two rows fill the grid's height exactly, whatever the text size. */
  private measure(): Sizes | null {
    var grid = byId('lib-grid');
    if (!grid || !grid.clientHeight) return null;
    if (this.sizes && this.sizes.height === grid.clientHeight) return this.sizes;
    var title = robotoLine(spPx(34, textSizePercent() / 100));
    var poster = Math.floor((grid.clientHeight - GRID_PADDING * 2 - ROW_GAP - (TITLE_GAP + title) * ROWS) / ROWS);
    poster = Math.max(240, Math.min(600, poster));
    var width = Math.floor(poster * 2 / 3);
    this.sizes = {
      poster: poster, width: width, title: title, row: poster + TITLE_GAP + title + ROW_GAP,
      columns: Math.max(1, Math.floor((grid.clientWidth - 24 + COLUMN_GAP) / (width + COLUMN_GAP))), height: grid.clientHeight
    };
    return this.sizes;
  }

  private updateGrid(empty: boolean): void {
    var box = byId('lib-rows');
    var s = this.measure();
    if (!box || !s) return;
    var wanted: { [row: string]: string } = {};
    if (!empty) {
      this.top = Math.max(0, Math.min(this.top, Math.ceil(this.cards.length / s.columns) - ROWS));
      if (this.zone() === 'card') this.intoSight();
      var progressOf = this.progressOf();
      for (var r = Math.max(0, this.top - 1); r <= this.top + ROWS && r * s.columns < this.cards.length; r++) wanted[String(r)] = this.rowHtml(r, s, progressOf);
      box.style.transform = 'translateY(' + -this.top * s.row + 'px)';
    }
    for (var k in this.rowElements) {
      if (wanted[k] === this.rowElements[k].html) continue;
      this.posters.drop(this.rowElements[k].el);
      box.removeChild(this.rowElements[k].el);
      delete this.rowElements[k];
    }
    // The rows in sight first, then the ones either side: their posters load in that order.
    var self = this;
    Object.keys(wanted).sort(function (a, b) { return self.aside(Number(a)) - self.aside(Number(b)); }).forEach(function (row) {
      if (self.rowElements[row]) return;
      var el = document.createElement('div');
      el.className = 'lib-row';
      el.style.top = GRID_PADDING + Number(row) * s!.row + 'px';
      el.innerHTML = wanted[row];
      (box as HTMLElement).appendChild(el);
      self.rowElements[row] = { el: el, html: wanted[row] };
      self.posters.take(el);
    });
  }

  private aside(row: number): number {
    return row >= this.top && row < this.top + ROWS ? row - this.top : row < this.top ? ROWS + 1 : ROWS;
  }

  /** How much of each film was watched, by its id. */
  private progressOf(): { [id: string]: number | null } {
    var out: { [id: string]: number | null } = {};
    var all = progress.watched();
    var playlistId = this.model.state.playlistId;
    for (var i = 0; i < all.length; i++) if (all[i].playlistId === playlistId && all[i].kind === 'movie') out['#' + all[i].id] = watchedFraction(all[i]);
    return out;
  }

  private rowHtml(row: number, s: Sizes, progressOf: { [id: string]: number | null }): string {
    var html = '';
    for (var i = row * s.columns; i < Math.min(this.cards.length, (row + 1) * s.columns); i++) {
      var c = this.cards[i];
      var none = c.item.kind === 'series' && !!this.model.emptySeries[c.item.id];
      var fraction = c.entry ? watchedFraction(c.entry) : c.item.kind === 'movies' ? progressOf['#' + c.item.id] : null;
      html += '<div class="lib-card" style="width:' + s.width + 'px"' + spot('card:' + i) + '><div class="lib-poster' + (none ? ' none' : '') + '" style="height:' + s.poster + 'px">' +
        (c.item.posterUrl ? picture(c.item.posterUrl) : '<span class="lib-no-poster" dir="auto">' + esc(c.title) + '</span>') +
        (c.badge !== null ? '<span class="lib-badge">' + esc(c.badge) + '</span>' : '') + (none ? '<span class="lib-none">No episodes</span>' : '') +
        progressBar(fraction === undefined ? null : fraction) + '</div><div class="lib-card-title" dir="auto" style="height:' + s.title + 'px;line-height:' + s.title + 'px">' + esc(c.title) + '</div></div>';
    }
    return html;
  }

  /** Under the grid: the whole title of the card in focus, its year and rating; else what the keys do. */
  private updateLine(): void {
    var c = this.zone() === 'card' ? this.cards[this.at] : null;
    if (!c) {
      this.parts.put('lib-line', '<span class="lib-keys">OK: open  •  ◀ ▶ ▲ ▼: move  •  Back: live TV</span>');
      return;
    }
    this.parts.put('lib-line', (c.badge !== null ? tagBadge(c.badge, 'b30') : '') + '<span class="lib-line-title" dir="auto">' + esc(c.fullTitle) + '</span>' +
      (c.caption !== null ? '<span class="lib-line-more">' + esc(c.caption) + '</span>' : '') + '<span class="lib-fill"></span><span class="lib-line-more">' +
      (c.entry ? 'OK: play on  •  Hold OK: ' + (c.entry.kind === 'episode' ? 'series page' : 'film page') : 'CH+ CH−: page') + '</span>');
  }

  /** The first posters of the categories below and above are read ahead, once those shown have had the line. */
  private neighboursSoon(): void {
    var self = this;
    var st = this.model.state;
    var key = this.ready && !st.results && st.categoryKey !== null ? st.categoryKey + '|' + gridOrder() : '';
    if (key === this.neighboursOf) return;
    this.neighboursOf = key;
    clearTimeout(this.neighbourTimer);
    this.posters.readAhead([]);
    var s = this.sizes;
    if (!key || !s) return;
    var count = s.columns * ROWS;
    this.neighbourTimer = setTimeout(function () {
      var at = self.rowOf(st.categoryKey);
      var near = [self.rows[at + 1], self.rows[at - 1]].filter(function (r) { return at >= 0 && !!r; });
      Promise.all(near.map(function (r) { return self.model.peekCategory(r.key); })).then(function (lists) {
        if (self.neighboursOf !== key || !self.onScreen) return;
        var urls: string[] = [];
        lists.forEach(function (list) {
          var shown = (list || []).filter(function (i) { return !isHidden(i.name, hiddenLanguages()); });
          sortItems(shown, gridOrder()).slice(0, count).forEach(function (i) { if (i.posterUrl) urls.push(i.posterUrl); });
        });
        self.posters.readAhead(urls);
      });
    }, NEIGHBOUR_POSTERS_DELAY_MS);
  }

  // ---- the focus ----

  private zone(): string {
    return this.focus.split(':')[0];
  }

  private rowOf(key: string | null): number {
    for (var i = 0; i < this.rows.length; i++) if (this.rows[i].key === key) return i;
    return -1;
  }

  /** The name of the part in focus: a category by its place, a card by its own. */
  private focusSpot(): string {
    if (this.zone() === 'cat') return 'cat:' + this.rowOf(this.catKey);
    return this.zone() === 'card' ? 'card:' + this.at : this.focus;
  }

  /** The focus where it is due before the viewer moves it, and out of what has gone. */
  private settleFocus(): void {
    var st = this.model.state;
    var source = this.source();
    if (this.awaiting && st.results && source.s !== 'loading') {
      // After the keyboard's Done: the first of what was found; nothing found, the field, to type again.
      if (this.ready && this.cards.length) this.focusCard(0);
      if (this.ready || source.s === 'failed') this.awaiting = false;
    }
    if (this.restoring && !st.results && this.ready) {
      var r = this.restoring;
      this.restoring = null;
      var at = r.card !== null ? this.placeOf(r.card, -1) : -1;
      if (r.listKey === this.listKey) this.top = r.top;
      if (at >= 0) this.focusCard(at);
      else this.toShownCategory();
    }
    if (!this.moved && this.rows.length && this.zone() === 'tab') this.toShownCategory();
    var failedNow = source.s === 'failed' ? source.message : '';
    if (failedNow !== this.failedShown) {
      this.failedShown = failedNow;
      if (failedNow && !this.typing && (this.zone() === 'cat' || this.zone() === 'card' || !this.moved)) this.focus = 'retry';
    }
    var gone = (this.zone() === 'card' && (!this.ready || !this.cards.length)) || (this.zone() === 'cat' && this.rowOf(this.catKey) < 0) ||
      (this.focus === 'retry' && !failedNow) || (this.focus === 'clear' && !st.query) || (this.focus === 'order' && (!!st.results || st.categoryKey === CONTINUE_KEY));
    // A card's list being read again keeps the focus for it: nothing else is to take it meanwhile.
    if (gone && !(this.zone() === 'card' && this.restoring)) {
      if (this.focus === 'clear') this.focus = 'search';
      else this.toShownCategory();
    }
  }

  private toShownCategory(): void {
    var shown = this.model.state.categoryKey;
    if (this.rowOf(shown) >= 0) this.catKey = shown;
    else if (this.rows.length) this.catKey = this.rows[0].key;
    this.focus = this.rows.length ? 'cat' : 'tab:' + this.kind;
  }

  private intoSight(): void {
    var row = Math.floor(this.at / (this.sizes ? this.sizes.columns : 1));
    if (row < this.top) this.top = row;
    else if (row > this.top + ROWS - 1) this.top = row - ROWS + 1;
  }

  private focusCard(at: number): void {
    var self = this;
    this.focus = 'card';
    this.at = at;
    this.lastCard = this.cards[at] ? this.cards[at].key : null;
    clearTimeout(this.previewTimer);
    clearTimeout(this.prefetchTimer);
    this.prefetchTimer = setTimeout(function () {
      var c = self.cards[self.at];
      if (c && self.zone() === 'card' && self.onScreen) self.model.prefetch(c.item);
    }, PREFETCH_DELAY_MS);
  }

  /** The category rested on is shown, not while a search is: passing over them must not replace it. */
  private focusCategory(row: number): void {
    var self = this;
    var key = this.rows[row].key;
    this.focus = 'cat';
    this.catKey = key;
    this.lastCard = null;
    clearTimeout(this.prefetchTimer);
    clearTimeout(this.previewTimer);
    this.previewTimer = setTimeout(function () {
      var st = self.model.state;
      if (self.zone() === 'cat' && self.catKey === key && !st.results && st.categoryKey !== key) self.model.selectCategory(key);
    }, PREVIEW_DELAY_MS);
  }

  private scrollCategories(row: HTMLElement): void {
    var view = byId('lib-cats');
    var box = byId('lib-cat-rows');
    if (!view || !box) return;
    if (row.offsetTop < this.catScroll) this.catScroll = row.offsetTop;
    else if (row.offsetTop + row.offsetHeight > this.catScroll + view.clientHeight) this.catScroll = row.offsetTop + row.offsetHeight - view.clientHeight;
    this.catScroll = Math.max(0, Math.min(this.catScroll, box.offsetHeight - view.clientHeight));
    box.style.transform = 'translateY(' + -this.catScroll + 'px)';
  }

  private goTo(id: string | null): void {
    if (id === null) return;
    clearTimeout(this.previewTimer);
    clearTimeout(this.prefetchTimer);
    var n = Number(id.split(':')[1]);
    if (id.indexOf('cat:') === 0) this.focusCategory(n);
    else if (id.indexOf('card:') === 0) this.focusCard(n);
    else this.focus = id;
  }

  // ---- the remote ----

  key(k: Key, phase: 'down' | 'up', repeat: boolean, t: number): boolean {
    if (this.typing) return this.typingKey(k, phase, repeat);
    if (k === 'ok' && this.zone() === 'card' && this.cards[this.at] && this.cards[this.at].entry) return this.holdKey(phase, repeat, t);
    if (phase !== 'down') return k === 'ok' || k === 'back' || isArrow(k);
    if (isArrow(k)) {
      this.moved = true;
      this.awaiting = false;
      this.restoring = null;
      this.forgetOk();
      this.arrow(k as 'up' | 'down' | 'left' | 'right');
      refresh();
      return true;
    }
    if (k === 'chup' || k === 'chdown') {
      if (this.zone() === 'card' && this.sizes) {
        var target = pageJumpTarget(this.at, this.cards.length, this.sizes.columns, ROWS, k === 'chdown');
        if (target !== this.at) {
          this.top = Math.floor(target / this.sizes.columns);
          this.focusCard(target);
          refresh();
        }
      }
      return true;
    }
    if (k === 'ok') {
      if (!repeat) this.ok();
      return true;
    }
    return false;
  }

  private arrow(d: 'up' | 'down' | 'left' | 'right'): void {
    var zone = this.zone();
    if (zone === 'cat') {
      var row = this.rowOf(this.catKey);
      if (d === 'up' && row > 0) { this.focusCategory(row - 1); return; }
      if (d === 'down') { if (row + 1 < this.rows.length) this.focusCategory(row + 1); return; }
      // ▶ lands on the first card of the top row, not on the one level with the category.
      if (d === 'right' && this.ready && this.cards.length) { this.toFirstCard(); return; }
    } else if (zone === 'card' && this.sizes) {
      var columns = this.sizes.columns;
      var column = this.at % columns;
      if (d === 'left' && column > 0) { this.focusCard(this.at - 1); return; }
      if (d === 'right') { if (column < columns - 1 && this.at + 1 < this.cards.length) this.focusCard(this.at + 1); return; }
      if (d === 'up' && this.at >= columns) { this.focusCard(this.at - columns); return; }
      if (d === 'down') {
        var last = this.cards.length - 1;
        if (Math.floor(last / columns) > Math.floor(this.at / columns)) this.focusCard(Math.min(this.at + columns, last));
        return;
      }
    }
    this.goTo(moveFrom(this.focusSpot(), d, function (id) { return id.split(':')[0] !== zone || zone === 'tab'; }));
  }

  private toFirstCard(): void {
    this.focusCard(this.sizes ? Math.min(this.top * this.sizes.columns, this.cards.length - 1) : 0);
  }

  private ok(): void {
    var st = this.model.state;
    this.moved = true;
    if (this.focus === 'tab:movies' || this.focus === 'tab:series') {
      this.model.switchKind(this.focus === 'tab:movies' ? 'movies' : 'series');
    } else if (this.focus === 'search') {
      this.typing = true;
      this.awaiting = false;
    } else if (this.focus === 'clear') {
      this.model.setQuery('');
      return;
    } else if (this.focus === 'languages') {
      this.hooks.languages();
    } else if (this.focus === 'order') {
      setGridOrder(nextOrder(gridOrder()));
    } else if (this.focus === 'retry') {
      this.model.retry();
    } else if (this.zone() === 'cat') {
      var key = this.catKey as string;
      if (st.results || key !== st.categoryKey) {
        // The category in place of the search, at its own top.
        if (st.query) this.model.setQuery('');
        this.beforeSearch = this.restoring = null;
        this.model.selectCategory(key);
        this.makeCards();
      }
      if (this.ready && this.cards.length) this.toFirstCard();
    } else if (this.zone() === 'card') {
      this.open(false);
    }
    refresh();
  }

  private open(held: boolean): void {
    var c = this.cards[this.at];
    if (!c) return;
    this.opened = c.key;
    clearTimeout(this.prefetchTimer);
    if (!c.entry) this.model.openItem(c.item, null);
    else if (held) this.model.openWatched(c.entry);
    else this.model.resumeWatched(c.entry);
  }

  /** OK on a Continue watching card: let go at once, it plays on; held half a second, its page. */
  private holdKey(phase: 'down' | 'up', repeat: boolean, t: number): boolean {
    var self = this;
    if (phase === 'down') {
      if (!repeat) this.okDownAt = t;
      clearTimeout(this.okTimer);
      // A TV that sends no key-up: let go once its presses stop.
      if (this.okDownAt && !keyUpsCome()) this.okTimer = setTimeout(function () { self.letGoOk(t); }, RELEASE_INFERRED_MS);
      return true;
    }
    this.letGoOk(t);
    return true;
  }

  private letGoOk(t: number): void {
    var since = this.okDownAt;
    this.forgetOk();
    // A release whose press this card never saw (the OK that opened the list) does nothing.
    if (since) this.open(t - since >= HOLD_MS);
  }

  private forgetOk(): void {
    this.okDownAt = 0;
    clearTimeout(this.okTimer);
  }

  private typingKey(k: Key, phase: 'down' | 'up', repeat: boolean): boolean {
    if (phase !== 'down' || repeat) return k === 'ok' || k === 'done' || k === 'back' || k === 'cancel';
    if (k === 'ok' || k === 'done') {
      this.stopTyping();
      if (this.model.state.query.trim()) {
        this.awaiting = true;
        this.model.submitQuery();
      }
      return true;
    }
    if (k === 'back' || k === 'cancel') {
      this.stopTyping();
      return true;
    }
    if (k === 'up' || k === 'down') {
      this.stopTyping();
      // The field is put back before the arrow leaves it.
      this.update();
      this.arrow(k);
      refresh();
      return true;
    }
    return false; // the field takes it
  }

  private stopTyping(): void {
    var input = byId('lib-input') as HTMLInputElement | null;
    this.typing = false;
    this.focus = 'search';
    if (input) {
      input.oninput = null;
      var value = input.value.substring(0, SEARCH_MAX);
      if (value !== this.model.state.query) this.model.setQuery(value);
      input.blur();
    }
    refresh();
  }

  /** The languages the categories are labelled in, the most used first, then those hidden already. */
  languages(): { code: string; count: number }[] {
    var st = this.model.state;
    var found = languagesIn(st.categories.s === 'done' ? st.categories.value.map(function (c) { return c.name; }) : []);
    hiddenLanguages().slice().sort().forEach(function (code) {
      if (!found.some(function (f) { return f.code === code; })) found.push({ code: code, count: 0 });
    });
    return found;
  }
}

