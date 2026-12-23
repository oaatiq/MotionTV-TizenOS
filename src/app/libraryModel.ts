// Movies and Series: the provider's catalogue, a film's or a series' page, and what plays (Android's
// LibraryModel). It draws nothing: libraryScreen.ts shows [state] and calls what the remote asks for.
//
// - What was read before shows at once, from the TV's storage or the index, while the provider is asked
//   again; what changed is shown when it answers ("Updated").
// - A read nobody wants any more (another category, Back, Movies left) is called off, and whatever it
//   still says is not heard: each belongs to a [Job], stopped before the next one starts.
// - A read that fails for a reason that passes (no connection, the server busy) is tried again by
//   itself: after 2 and 5 s unseen, then every 30 s, and as soon as the network is back.
// - Nothing is read unless Movies or Series is open, but for the categories of an account just added,
//   and everything is let go when live TV comes back.

import {
  LibraryKind, LibraryCategory, LibraryItem, LibraryResult, LibraryProblem, MovieDetails, SeriesDetails, Episode, WatchEntry, SEARCH_LIMIT,
  movieUrl, episodeUrl, isHidden, episodeTitle, allEpisodes, nextEpisode, resumeAtMs, continueWatching
} from '../core/library';
import { searchKey, matches } from '../core/catalogueIndex';
import { XtreamLogin, serverLabel } from '../core/xtream';
import { LibraryApi, Call } from './libraryApi';
import { CatalogueStore, CatalogueIndex, Saved } from './catalogueStore';
import * as progress from './watchProgress';
import * as connection from './connection';
import * as records from './records';

/** Something read from the provider: on its way, there, or not to be had, with why. */
export type Load<T> =
  | { s: 'loading' }
  | { s: 'done'; value: T }
  /** [healing]: it passes by itself, and is being tried again without anyone pressing anything. */
  | { s: 'failed'; message: string; healing: boolean };

/** The category key of Continue watching, ahead of the provider's own. */
export var CONTINUE_KEY = '\u0000continue';

export type Details = MovieDetails | SeriesDetails;

/** The page of a film or a series, over the grid; [season] and [focusEpisodeId] for a series. */
export interface Detail {
  item: LibraryItem;
  details: Load<Details>;
  season: number | null;
  focusEpisodeId: string | null;
}

/** One film or episode to play: its address, and what the player and Continue watching say about it. */
export interface Playable {
  kind: 'movie' | 'episode';
  id: string;
  url: string;
  title: string;
  /** Under the title: "S1 E2 · The episode"; null for a film. */
  subtitle: string | null;
  posterUrl: string | null;
  extension: string | null;
  seriesId: string | null;
  season: number | null;
  episode: number | null;
  episodeTitle: string | null;
}

export interface PlayRequest { queue: Playable[]; startPositionMs: number; token: number; }

export interface LibraryState {
  kind: LibraryKind;
  playlistId: string | null;
  categories: Load<LibraryCategory[]>;
  categoryKey: string | null;
  items: Load<LibraryItem[]>;
  query: string;
  /** What a search found; null while nothing is searched for. */
  results: Load<LibraryItem[]> | null;
  /** No name has the words typed: these are close to them. */
  resultsAreClose: boolean;
  detail: Detail | null;
  playing: PlayRequest | null;
  /** The category shown was just replaced by what the provider says now: said for a few seconds. */
  updated: boolean;
  /** Films or series whose whole list is being read for search, with how many so far. */
  indexing: { [kind: string]: number };
}

export var CACHE_MS = 3 * 3600000;
var CACHE_ENTRIES = 40;
var CACHE_ITEMS = 10000;
var SEARCH_PAUSE_MS = 600;
var INDEXED_SEARCH_PAUSE_MS = 150;
/** A list kept on the TV younger than this is shown without asking the provider again. */
export var REVALIDATE_MS = 10 * 60000;
var UPDATED_HINT_MS = 5000;
export var INDEX_MAX_AGE_MS = 24 * 3600000;
var INDEX_RETRY_MS = 15 * 60000;
var DETAILS_FRESH_MS = 6 * 3600000;
var EMPTY_SERIES_SAVE_MS = 2000;
var MAX_QUEUE = 200;
var QUICK_RETRY_MS = [2000, 5000];
var HEAL_ROUND_MS = 30000;
var NETWORK_SETTLE_MS = 2000;

var LOADING: { s: 'loading' } = { s: 'loading' };
function done<T>(value: T): Load<T> { return { s: 'done', value: value }; }
function failure(message: string, healing: boolean): Load<any> { return { s: 'failed', message: message, healing: healing }; }

export function noun(kind: LibraryKind): string {
  return kind === 'movies' ? 'films' : 'series';
}

function heals(p: LibraryProblem): boolean {
  return p === 'unreachable' || p === 'busy';
}

function healingMessage(p: LibraryProblem, offline: boolean): string {
  if (offline) return 'No network connection. MotionTV carries on by itself once it is back.';
  return p === 'busy' ? 'The provider\'s server is not answering right now. MotionTV keeps trying by itself.'
    : 'The provider\'s server could not be reached. MotionTV keeps trying by itself.';
}

export function describe(p: LibraryProblem, kind: LibraryKind): string {
  switch (p) {
    case 'unreachable': return 'The provider\'s server could not be reached. Check the connection, then try again.';
    case 'busy': return 'The provider\'s server is not answering right now. Try again in a moment.';
    case 'not-offered': return 'This provider does not offer ' + noun(kind) + ' to apps such as MotionTV.';
    case 'refused': return 'The provider did not accept the user name and password. Check them in Settings → Playlists.';
    case 'not-found': return 'The provider no longer has this.';
    case 'too-large': return 'Too large for the memory this TV has free right now. Try again in a moment.';
  }
}

/** Work that can be called off: its timers and reads end with it, and its answers are not heard. */
export class Job {
  over = false;
  private stops: (() => void)[] = [];

  stop(): void {
    if (this.over) return;
    this.over = true;
    for (var i = 0; i < this.stops.length; i++) this.stops[i]();
    this.stops = [];
  }

  onStop(fn: () => void): void {
    if (this.over) fn();
    else this.stops.push(fn);
  }

  later(fn: () => void, ms: number): void {
    var self = this;
    var timer = setTimeout(function () { if (!self.over) fn(); }, ms);
    this.onStop(function () { clearTimeout(timer); });
  }

  /** [then] hears [p], unless the job was called off meanwhile. */
  after<T>(p: Promise<T>, then: (v: T) => void): void {
    var self = this;
    p.then(function (v) { if (!self.over) then(v); }).then(null, function (e) {
      records.error('Movies and Series: unexpected error', { error: String(e && e.message ? e.message : e) });
    });
  }

  read<T>(c: Call<T>, then: (r: LibraryResult<T>) => void): void {
    this.onStop(function () { c.cancel(); });
    this.after(c.promise, then);
  }
}

interface CacheEntry { key: string; value: any; at: number; items: number; }

/** What was read a moment ago, the one used longest ago let go first (CatalogueCache). */
export class CatalogueCache {
  private entries: CacheEntry[] = [];

  constructor(private maxEntries: number, private maxItems: number, private maxAgeMs: number) {}

  get(key: string, nowMs: number): any {
    for (var i = 0; i < this.entries.length; i++) {
      var e = this.entries[i];
      if (e.key !== key) continue;
      this.entries.splice(i, 1);
      if (nowMs - e.at >= this.maxAgeMs) return null;
      this.entries.push(e);
      return e.value;
    }
    return null;
  }

  put(key: string, value: any, nowMs: number, items: number): void {
    this.entries = this.entries.filter(function (e) { return e.key !== key; });
    this.entries.push({ key: key, value: value, at: nowMs, items: Math.max(1, items) });
    // What was just put stays, however large: it is what is on screen.
    while (this.entries.length > 1 && (this.entries.length > this.maxEntries || this.held() > this.maxItems)) this.entries.shift();
  }

  held(): number {
    return this.entries.reduce(function (n, e) { return n + e.items; }, 0);
  }

  clear(): void {
    this.entries = [];
  }
}

interface DetailRead {
  key: string;
  call: Call<Details>;
  promise: Promise<LibraryResult<Saved<Details>>>;
}

function fresh(kind: LibraryKind, playlistId: string | null): LibraryState {
  return {
    kind: kind, playlistId: playlistId, categories: LOADING, categoryKey: null, items: LOADING, query: '', results: null, resultsAreClose: false,
    detail: null, playing: null, updated: false, indexing: {}
  };
}

export class LibraryModel {
  state: LibraryState = fresh('movies', null);
  /** Called after every change of [state]. */
  onChange: () => void = function () { /* set by the screen */ };
  /** Series the provider was seen to list no episodes for: marked on their posters. */
  emptySeries: { [id: string]: boolean } = {};
  /** What the provider of an account just added has besides its channels, as it answers (the quick setup). */
  offered: { playlistId: string; movies: boolean | null; series: boolean | null } | null = null;

  private login: XtreamLogin | null = null;
  private hidden: string[] = [];
  private cache = new CatalogueCache(CACHE_ENTRIES, CACHE_ITEMS, CACHE_MS);
  private categoriesJob = new Job();
  private itemsJob = new Job();
  private searchJob = new Job();
  private detailJob = new Job();
  private prefetchJob = new Job();
  private earlyJob = new Job();
  private prefetchKey: string | null = null;
  private updatedTimer: any = null;
  private emptyTimer: any = null;
  private detailReads: DetailRead[] = [];
  private indexes: { [kind: string]: CatalogueIndex | null } = {};
  private builds: { [kind: string]: { job: Job; promise: Promise<CatalogueIndex | null> } | null } = {};
  private indexFailedAt: { [kind: string]: number } = {};
  /** The last search of the provider that found everything there was, for narrowing it down. */
  private complete: { kind: LibraryKind; key: string; items: LibraryItem[] } | null = null;
  private resumeSeriesId: string | null = null;
  private lastPlayed: Playable | null = null;
  private tokens = 0;
  private pruned = false;
  private waitingForScreen: (() => void)[] = [];

  constructor(private api: LibraryApi, private store: CatalogueStore) {}

  private set(change: { [K in keyof LibraryState]?: LibraryState[K] }): void {
    for (var k in change) if (Object.prototype.hasOwnProperty.call(change, k)) (this.state as any)[k] = (change as any)[k];
    this.onChange();
  }

  private key(k: string): string {
    return (this.login ? serverLabel(this.login) + '|' + this.login.username : '') + '|' + k;
  }

  // ---- opening, closing, Back ----

  open(login: XtreamLogin, playlistId: string, kind: LibraryKind, hidden: string[]): void {
    this.close();
    this.emptySeries = {};
    this.login = login;
    this.hidden = hidden;
    this.state = fresh(kind, playlistId);
    var self = this;
    this.store.list<string[]>(login, 'series', 'none').then(function (r) {
      if (self.login !== login || !r) return;
      for (var i = 0; i < r.value.length; i++) self.emptySeries[r.value[i]] = true;
      self.onChange();
    });
    this.loadCategories();
    this.ensureIndex(kind);
    if (!this.pruned) {
      this.pruned = true;
      this.store.prune();
    }
  }

  /** Leaving Movies or Series: nothing goes on loading, and what was read is let go (it is on the TV). */
  close(): void {
    [this.categoriesJob, this.itemsJob, this.searchJob, this.detailJob, this.prefetchJob, this.earlyJob].forEach(function (j) { j.stop(); });
    clearTimeout(this.updatedTimer);
    for (var i = 0; i < this.detailReads.length; i++) this.detailReads[i].call.cancel();
    this.detailReads = [];
    for (var k in this.builds) if (this.builds[k]) this.builds[k]!.job.stop();
    this.builds = {};
    this.indexes = {};
    this.indexFailedAt = {};
    this.cache.clear();
    this.complete = null;
    this.resumeSeriesId = this.prefetchKey = null;
    this.lastPlayed = null;
    this.waitingForScreen = [];
    this.login = null;
    this.state = fresh(this.state.kind, null);
  }

  isOpen(): boolean {
    return this.login !== null;
  }

  switchKind(kind: LibraryKind): void {
    if (this.state.kind === kind) return;
    this.detailJob.stop();
    this.searchJob.stop();
    this.itemsJob.stop();
    var indexing = this.state.indexing;
    this.state = fresh(kind, this.state.playlistId);
    this.state.indexing = indexing;
    this.loadCategories();
    this.ensureIndex(kind);
  }

  /** Back, one step; false when Movies or Series is to close. */
  back(): boolean {
    var st = this.state;
    if (st.playing) this.closePlayer();
    else if (st.detail) {
      this.detailJob.stop();
      this.resumeSeriesId = null;
      this.set({ detail: null });
    } else if (st.query || st.results) this.setQuery('');
    else return false;
    return true;
  }

  /** The app is on screen again: what waited for it goes on. */
  appVisible(): void {
    var waiting = this.waitingForScreen;
    this.waitingForScreen = [];
    for (var i = 0; i < waiting.length; i++) waiting[i]();
  }

  // ---- trying again by itself (healing) ----

  /**
   * [read], again for as long as it fails for a reason that passes; [failing] hears each failure the
   * screen is to show, [end] what was read, or a failure no retry helps. Ends with [job].
   */
  private healing<T>(job: Job, what: string, failing: (l: Load<any>) => void, read: () => Call<T>, end: (r: LibraryResult<T>) => void): void {
    var self = this;
    var failures = 0;
    function attempt(): void {
      var before = connection.returns();
      job.read(read(), function (r) {
        if (r.ok || !heals(r.problem)) {
          if (r.ok && failures) records.info('Read ' + what + ' after ' + failures + ' failed ' + (failures === 1 ? 'try' : 'tries'));
          end(r);
          return;
        }
        failures++;
        var offline = !connection.online();
        if (failures === 1) records.info('Could not read ' + what + ': ' + r.reason + '; trying again by itself');
        if (offline || failures > QUICK_RETRY_MS.length) failing(failure(healingMessage(r.problem, offline), true));
        var wait = new Job();
        job.onStop(function () { wait.stop(); });
        var stopHearing = connection.onChange(function (on) { if (on) again(NETWORK_SETTLE_MS); });
        wait.onStop(stopHearing);
        function again(ms: number): void {
          wait.stop();
          job.later(function () {
            if (typeof document !== 'undefined' && document.hidden) self.waitingForScreen.push(function () { if (!job.over) attempt(); });
            else attempt();
          }, ms);
        }
        if (connection.returns() !== before && !offline) again(NETWORK_SETTLE_MS);
        else wait.later(function () { again(0); }, failures <= QUICK_RETRY_MS.length ? QUICK_RETRY_MS[failures - 1] : HEAL_ROUND_MS);
      });
    }
    attempt();
  }

  // ---- the grid ----

  private loadCategories(): void {
    var self = this;
    var login = this.login;
    if (!login) return;
    var account = login;
    var kind = this.state.kind;
    this.categoriesJob.stop();
    this.itemsJob.stop();
    var job = this.categoriesJob = new Job();
    this.set({ categories: LOADING, items: LOADING });
    var memoryKey = this.key('cat|' + kind);
    var inMemory = this.cache.get(memoryKey, Date.now()) as LibraryCategory[] | null;
    if (inMemory) {
      this.showCategories(inMemory);
      return;
    }
    job.after(this.store.list<LibraryCategory[]>(account, kind, 'categories'), function (saved) {
      if (saved) {
        self.showCategories(saved.value);
        if (Date.now() - saved.at < REVALIDATE_MS) {
          self.cache.put(memoryKey, saved.value, Date.now(), 1);
          return;
        }
      }
      self.healing(job, 'the ' + noun(kind) + ' categories', function (f) {
        if (!saved) self.set({ categories: f, items: f });
      }, function () { return self.api.categories(account, kind); }, function (r) {
        if (!r.ok) {
          records.info('Could not read the ' + noun(kind) + ' categories: ' + r.reason);
          var f = failure(describe(r.problem, kind), false);
          if (!saved) self.set({ categories: f, items: f });
          return;
        }
        self.cache.put(memoryKey, r.value, Date.now(), 1);
        self.store.saveList(account, kind, 'categories', r.value);
        if (!saved) self.showCategories(r.value);
        else if (JSON.stringify(saved.value) !== JSON.stringify(r.value)) {
          self.set({ categories: done(r.value) });
          var shown = self.state.categoryKey;
          if (shown !== CONTINUE_KEY && !r.value.some(function (c) { return c.id === shown; })) self.selectCategory(self.firstShown(r.value));
        }
      });
    });
  }

  /** Shows [categories], on Continue watching when there is something in it, else on the first one. */
  private showCategories(categories: LibraryCategory[]): void {
    this.set({ categories: done(categories) });
    this.selectCategory(this.continueEntries().length ? CONTINUE_KEY : this.firstShown(categories));
  }

  /** The first category not in a hidden language; Continue watching when there is none. */
  private firstShown(categories: LibraryCategory[]): string {
    for (var i = 0; i < categories.length; i++) if (!isHidden(categories[i].name, this.hidden)) return categories[i].id;
    return CONTINUE_KEY;
  }

  continueEntries(): WatchEntry[] {
    return continueWatching(progress.watched(), this.state.playlistId || '', this.state.kind);
  }

  /** Shows what [key] holds: from memory, else as kept on the TV while the provider is asked. */
  selectCategory(key: string): void {
    var self = this;
    var login = this.login;
    if (!login) return;
    var account = login;
    var kind = this.state.kind;
    this.itemsJob.stop();
    clearTimeout(this.updatedTimer);
    if (key === CONTINUE_KEY) {
      this.set({ categoryKey: key, items: done<LibraryItem[]>([]), updated: false });
      return;
    }
    var memoryKey = this.key('items|' + kind + '|' + key);
    var inMemory = this.cache.get(memoryKey, Date.now()) as LibraryItem[] | null;
    this.set({ categoryKey: key, items: inMemory ? done(inMemory) : LOADING, updated: false });
    if (inMemory) return;
    var job = this.itemsJob = new Job();
    job.after(this.keptItems(account, kind, key), function (saved) {
      if (saved) {
        self.set({ items: done(saved.value) });
        if (Date.now() - saved.at < REVALIDATE_MS) {
          self.cache.put(memoryKey, saved.value, Date.now(), saved.value.length);
          return;
        }
      }
      self.healing(job, 'a ' + noun(kind) + ' category', function (f) { if (!saved) self.set({ items: f }); },
        function () { return self.api.items(account, kind, key); }, function (r) {
          if (!r.ok) {
            records.info('Could not read a ' + noun(kind) + ' category: ' + r.reason);
            if (!saved) self.set({ items: failure(describe(r.problem, kind), false) });
            return;
          }
          self.cache.put(memoryKey, r.value, Date.now(), r.value.length);
          self.store.saveList(account, kind, 'c.' + key, r.value);
          if (saved && JSON.stringify(saved.value) === JSON.stringify(r.value)) return;
          self.set({ items: done(r.value), updated: !!saved });
          if (saved) self.updatedTimer = setTimeout(function () { self.set({ updated: false }); }, UPDATED_HINT_MS);
        });
    });
  }

  /** What the TV has of a category: as last read, else as the index says; null for neither. */
  private keptItems(login: XtreamLogin, kind: LibraryKind, key: string): Promise<Saved<LibraryItem[]> | null> {
    var index = this.indexes[kind];
    return this.store.list<LibraryItem[]>(login, kind, 'c.' + key).then(function (saved): any {
      if (saved || !index) return saved;
      return index.category(key).then(function (items) { return items ? { value: items, at: index!.head.builtAtMs } : null; });
    });
  }

  /** What the TV knows a category holds, for its posters to be read ahead; the provider is not asked. */
  peekCategory(key: string): Promise<LibraryItem[] | null> {
    if (key === CONTINUE_KEY || !this.login) return Promise.resolve(null);
    var kind = this.state.kind;
    var inMemory = this.cache.get(this.key('items|' + kind + '|' + key), Date.now()) as LibraryItem[] | null;
    if (inMemory) return Promise.resolve(inMemory);
    return this.keptItems(this.login, kind, key).then(function (s) { return s ? s.value : null; });
  }

  /** Reads again what failed: the page, the search, the categories, or the category shown. */
  retry(): void {
    var st = this.state;
    this.cache.clear();
    this.complete = null;
    if (st.detail) this.openItem(st.detail.item, st.detail.focusEpisodeId);
    else if (st.results && st.results.s === 'failed') this.submitQuery();
    else if (st.categories.s === 'failed') this.loadCategories();
    else if (st.categoryKey !== null) this.selectCategory(st.categoryKey);
  }

  // ---- search ----

  /** What is typed: searched for once typing pauses. */
  setQuery(query: string): void {
    var self = this;
    this.searchJob.stop();
    if (!query.trim()) {
      this.set({ query: query, results: null });
      return;
    }
    this.set({ query: query });
    var job = this.searchJob = new Job();
    job.later(function () { self.runSearch(job, query); }, this.indexes[this.state.kind] ? INDEXED_SEARCH_PAUSE_MS : SEARCH_PAUSE_MS);
  }

  /** Searches at once (the keyboard's Done). */
  submitQuery(): void {
    var query = this.state.query;
    if (!query.trim()) return;
    this.searchJob.stop();
    this.runSearch(this.searchJob = new Job(), query);
  }

  setHiddenLanguages(languages: string[]): void {
    this.hidden = languages;
    if (this.state.results) this.submitQuery();
    var categories = this.state.categories;
    if (categories.s !== 'done') return;
    var shown = this.state.categoryKey;
    // The category shown just went: the first one left takes its place.
    if (categories.value.some(function (c) { return c.id === shown && isHidden(c.name, languages); })) this.selectCategory(this.firstShown(categories.value));
    else this.onChange();
  }

  private visible(items: LibraryItem[]): LibraryItem[] {
    var hidden = this.hidden;
    return hidden.length ? items.filter(function (i) { return !isHidden(i.name, hidden); }) : items;
  }

  private runSearch(job: Job, query: string): void {
    var self = this;
    var login = this.login;
    if (!login) return;
    var account = login;
    var kind = this.state.kind;
    // With an index, what was found before stays until this is: a moment, which "Loading…" would flicker.
    if (!this.indexes[kind]) this.set({ results: LOADING });
    job.after(this.openIndex(account, kind), function (index) {
      if (!index) { self.searchProvider(job, account, kind, query); return; }
      // With languages left out, more are looked for, so that as many are left to show.
      var limit = self.hidden.length ? SEARCH_LIMIT * 3 : SEARCH_LIMIT;
      var unreadable = function (): void {
        if (self.indexes[kind] === index) self.indexes[kind] = null;
        self.searchProvider(job, account, kind, query);
      };
      job.after(index.search(query, limit), function (exact) {
        if (!exact) { unreadable(); return; }
        if (exact.length) {
          self.set({ results: done(self.visible(exact).slice(0, SEARCH_LIMIT)), resultsAreClose: false });
          return;
        }
        job.after(index.searchClose(query, limit, function () { return job.over; }), function (close) {
          if (!close) { unreadable(); return; }
          self.set({ results: done(self.visible(close).slice(0, SEARCH_LIMIT)), resultsAreClose: close.length > 0 });
        });
      });
    });
  }

  /** The index in memory, else the one being read, waited for, else the one on the TV; null for none. */
  private openIndex(login: XtreamLogin, kind: LibraryKind): Promise<CatalogueIndex | null> {
    var self = this;
    var open = this.indexes[kind];
    if (open) return Promise.resolve(open);
    var build = this.builds[kind];
    if (build) return build.promise;
    return this.store.index(login, kind).then(function (index) {
      if (index && self.login === login) self.indexes[kind] = index;
      return index;
    });
  }

  /** With no index, the provider's whole list is read for each search, keeping what matches. */
  private searchProvider(job: Job, login: XtreamLogin, kind: LibraryKind, query: string): void {
    var self = this;
    var key = searchKey(query);
    var before = this.complete;
    if (before && before.kind === kind && before.key && key.indexOf(before.key) >= 0) {
      // More of the same words: whatever it finds is among what they found.
      this.set({ results: done(this.visible(before.items.filter(function (i) { return matches(i, key); }))), resultsAreClose: false });
      return;
    }
    this.set({ results: LOADING });
    var found: LibraryItem[] = [];
    this.healing(job, 'a search of the ' + noun(kind), function (f) { self.set({ results: f }); }, function () {
      found = [];
      var seen: { [id: string]: boolean } = {};
      return self.api.scan(login, kind, function (item) {
        if (matches(item, key) && !seen['#' + item.id]) {
          seen['#' + item.id] = true;
          found.push(item);
        }
        return found.length < SEARCH_LIMIT;
      });
    }, function (r) {
      if (!r.ok) {
        records.info('Could not search the ' + noun(kind) + ': ' + r.reason);
        self.set({ results: failure(describe(r.problem, kind), false), resultsAreClose: false });
        return;
      }
      if (found.length < SEARCH_LIMIT) self.complete = { kind: kind, key: key, items: found };
      self.set({ results: done(self.visible(found)), resultsAreClose: false });
    });
  }

  // ---- the index ----

  /** Opens the index kept on the TV, and reads a new one when there is none or it is a day old. */
  private ensureIndex(kind: LibraryKind): void {
    var self = this;
    var login = this.login;
    if (!login || this.builds[kind]) return;
    var account = login;
    this.openIndex(account, kind).then(function (index) {
      if (self.login !== account || self.builds[kind]) return;
      var failedAt = self.indexFailedAt[kind];
      if (index && Date.now() - index.head.builtAtMs <= INDEX_MAX_AGE_MS) return;
      if (failedAt && Date.now() - failedAt <= INDEX_RETRY_MS) return;
      self.buildIndex(account, kind, index ? index.head.size : 0);
    });
  }

  private buildIndex(login: XtreamLogin, kind: LibraryKind, previousSize: number): void {
    var self = this;
    var started = Date.now();
    var job = new Job();
    this.state.indexing[kind] = 0;
    var call = this.store.buildIndex(this.api, login, kind, previousSize, function (n) {
      self.state.indexing[kind] = n;
      if (self.state.results) self.onChange();
    });
    job.onStop(function () { call.cancel(); });
    var promise = new Promise<CatalogueIndex | null>(function (resolve) {
      job.after(call.promise, function (r) {
        self.builds[kind] = null;
        delete self.state.indexing[kind];
        if (r.ok) {
          self.indexes[kind] = r.value;
          records.info('Read the ' + r.value.head.size + ' ' + noun(kind) + ' for search in ' + Math.round((Date.now() - started) / 100) / 10 + ' s');
        } else {
          self.indexFailedAt[kind] = Date.now();
          records.info('Could not read the whole list of ' + noun(kind) + ' for search: ' + r.reason);
        }
        resolve(r.ok ? r.value : null);
      });
    });
    this.builds[kind] = { job: job, promise: promise };
  }

  /**
   * The categories of films and of series of an account just added, while the viewer watches TV: so that
   * Movies and Series open on them at once, and for the quick setup's All set ([offered]).
   */
  prefetchAll(login: XtreamLogin, playlistId: string): void {
    var self = this;
    if (this.login) return;
    this.earlyJob.stop();
    var job = this.earlyJob = new Job();
    var offered: { playlistId: string; movies: boolean | null; series: boolean | null } = { playlistId: playlistId, movies: null, series: null };
    this.offered = offered;
    (['movies', 'series'] as LibraryKind[]).forEach(function (kind) {
      job.read(self.api.categories(login, kind), function (r) {
        if (r.ok) {
          offered[kind] = r.value.length > 0;
          self.store.saveList(login, kind, 'categories', r.value);
        } else {
          if (r.problem === 'not-offered') offered[kind] = false;
          records.info('Could not read the ' + noun(kind) + ' categories early: ' + r.reason);
        }
        self.onChange();
      });
    });
  }

  // ---- a film's or a series' page ----

  private detailKey(item: LibraryItem): string {
    return item.kind + '|' + item.id;
  }

  openItem(item: LibraryItem, focusEpisodeId: string | null): void {
    var self = this;
    var login = this.login;
    if (!login) return;
    var account = login;
    this.detailJob.stop();
    this.resumeSeriesId = null;
    var job = this.detailJob = new Job();
    var inMemory = this.cache.get(this.key(this.detailKey(item)), Date.now()) as Saved<Details> | null;
    this.set({ detail: this.page(item, inMemory ? done(inMemory.value) : LOADING, focusEpisodeId) });
    job.after(this.savedDetails(account, item), function (saved) {
      if (saved) {
        if (!inMemory) self.showDetails(item, done(saved.value), focusEpisodeId, false);
        if (Date.now() - saved.at < DETAILS_FRESH_MS) return;
        // Shown already: what the provider says now replaces it if it differs (a new episode).
        job.read(self.readDetails(account, item), function (r) {
          if (r.ok && JSON.stringify(r.value.value) !== JSON.stringify(saved.value)) self.showDetails(item, done(r.value.value), focusEpisodeId, true);
        });
        return;
      }
      self.healing(job, item.kind === 'movies' ? 'a film\'s details' : 'a series\' episodes', function (f) {
        if (self.state.detail) {
          self.state.detail.details = f;
          self.onChange();
        }
      }, function () { return self.readDetails(account, item); }, function (r) {
        if (r.ok) {
          self.showDetails(item, done(r.value.value), focusEpisodeId, false);
          return;
        }
        records.info('Could not read a ' + (item.kind === 'movies' ? 'film' : 'series') + '\'s details: ' + r.reason);
        var words = r.problem === 'not-found' ? 'The provider no longer has this ' + (item.kind === 'movies' ? 'film' : 'series') + '.' : describe(r.problem, item.kind);
        self.showDetails(item, failure(words, false), focusEpisodeId, false);
      });
    });
  }

  /** The page of [item]; a series on the episode to watch next. */
  private page(item: LibraryItem, details: Load<Details>, focusEpisodeId: string | null): Detail {
    if (item.kind === 'movies' || details.s !== 'done') return { item: item, details: details, season: null, focusEpisodeId: focusEpisodeId };
    var value = details.value as SeriesDetails;
    var next = this.next(item.id, value, focusEpisodeId);
    return { item: item, details: details, season: next ? next.season : value.seasons.length ? value.seasons[0].number : null, focusEpisodeId: next ? next.id : null };
  }

  private next(seriesId: string, details: SeriesDetails, focusEpisodeId: string | null): Episode | null {
    return nextEpisode(allEpisodes(details), progress.watched(), this.state.playlistId || '', seriesId, focusEpisodeId);
  }

  /** [refreshed]: the page showed an older copy, and keeps the season and episode chosen on it. */
  private showDetails(item: LibraryItem, details: Load<Details>, focusEpisodeId: string | null, refreshed: boolean): void {
    var shown = this.state.detail;
    if (!shown || shown.item.id !== item.id || shown.item.kind !== item.kind) return;
    var series = item.kind === 'series' && details.s === 'done' ? details.value as SeriesDetails : null;
    var season = shown.season;
    if (refreshed && series && series.seasons.some(function (s) { return s.number === season; })) {
      shown.details = details;
      this.onChange();
    } else {
      this.set({ detail: this.page(item, details, focusEpisodeId) });
    }
    // Opened from Continue watching with OK: plays on, now that its episodes are known.
    if (series && this.resumeSeriesId === item.id && !this.state.playing) {
      this.resumeSeriesId = null;
      var next = this.next(item.id, series, focusEpisodeId);
      if (next) this.playEpisode(item, series, next);
    }
  }

  /** Reads [item]'s page before it is opened, the remote having rested on its poster; one at a time. */
  prefetch(item: LibraryItem): void {
    var self = this;
    var login = this.login;
    if (!login) return;
    var account = login;
    var key = this.detailKey(item);
    if (key === this.prefetchKey) return;
    var previous = this.prefetchKey;
    this.prefetchJob.stop();
    var shown = this.state.detail;
    if (previous !== null && (!shown || this.detailKey(shown.item) !== previous)) {
      this.detailReads = this.detailReads.filter(function (r) {
        if (r.key !== previous) return true;
        r.call.cancel();
        return false;
      });
    }
    this.prefetchKey = key;
    var job = this.prefetchJob = new Job();
    job.after(this.savedDetails(account, item), function (saved) {
      if (saved && Date.now() - saved.at < DETAILS_FRESH_MS) return;
      self.startDetailRead(account, item);
    });
  }

  /** What was read of [item]'s page before: in memory, else on the TV. */
  private savedDetails(login: XtreamLogin, item: LibraryItem): Promise<Saved<Details> | null> {
    var self = this;
    var key = this.key(this.detailKey(item));
    var inMemory = this.cache.get(key, Date.now()) as Saved<Details> | null;
    if (inMemory) return Promise.resolve(inMemory);
    return this.store.page<Details>(login, item.kind, item.id).then(function (saved) {
      if (saved && self.login === login) self.keepDetails(login, item, saved);
      return saved;
    });
  }

  private keepDetails(login: XtreamLogin, item: LibraryItem, saved: Saved<Details>): void {
    var series = item.kind === 'series' ? saved.value as SeriesDetails : null;
    this.cache.put(this.key(this.detailKey(item)), saved, Date.now(), series ? allEpisodes(series).length : 1);
    if (series) this.noteEpisodes(login, item.id, series.seasons.length === 0);
  }

  /** The read under way for [item], else a new one; giving up on it leaves a shared read to go on. */
  private readDetails(login: XtreamLogin, item: LibraryItem): Call<Saved<Details>> {
    return { promise: this.startDetailRead(login, item).promise, cancel: function () { /* Job stops hearing it */ } };
  }

  private startDetailRead(login: XtreamLogin, item: LibraryItem): DetailRead {
    var self = this;
    var key = this.detailKey(item);
    for (var i = 0; i < this.detailReads.length; i++) if (this.detailReads[i].key === key) return this.detailReads[i];
    var call: Call<Details> = item.kind === 'movies' ? this.api.movie(login, item.id) : this.api.series(login, item.id);
    var read: DetailRead = {
      key: key,
      call: call,
      promise: call.promise.then(function (r): LibraryResult<Saved<Details>> {
        self.detailReads = self.detailReads.filter(function (d) { return d !== read; });
        if (!r.ok) {
          if (self.prefetchKey === key) self.prefetchKey = null;
          return r;
        }
        var saved: Saved<Details> = { value: r.value, at: Date.now() };
        if (self.login === login) self.keepDetails(login, item, saved);
        self.store.savePage(login, item.kind, item.id, r.value);
        return { ok: true, value: saved };
      })
    };
    this.detailReads.push(read);
    return read;
  }

  /** Whether the provider lists no episodes for a series, kept for its poster's mark. */
  private noteEpisodes(login: XtreamLogin, seriesId: string, none: boolean): void {
    if (!!this.emptySeries[seriesId] === none) return;
    if (none) this.emptySeries[seriesId] = true;
    else delete this.emptySeries[seriesId];
    this.onChange();
    var self = this;
    var ids = Object.keys(this.emptySeries);
    clearTimeout(this.emptyTimer);
    this.emptyTimer = setTimeout(function () { self.store.saveList(login, 'series', 'none', ids); }, EMPTY_SERIES_SAVE_MS);
  }

  /** What a Continue watching card stands for: the film, or the series. */
  watchedItem(entry: WatchEntry): LibraryItem {
    var film = entry.kind === 'movie';
    return {
      kind: film ? 'movies' : 'series', id: film ? entry.id : entry.seriesId || '', name: entry.title, posterUrl: entry.posterUrl, categoryId: null,
      rating: null, year: null, extension: film ? entry.extension : null, addedSec: 0
    };
  }

  /** Holding OK on a Continue watching card: the film's page, or the series on its next episode. */
  openWatched(entry: WatchEntry): void {
    this.openItem(this.watchedItem(entry), entry.kind === 'episode' ? entry.id : null);
  }

  /**
   * OK on a Continue watching card: plays on at once. A series whose page is not on the TV opens on its
   * page, and plays as soon as it is read.
   */
  resumeWatched(entry: WatchEntry): void {
    var self = this;
    var login = this.login;
    if (!login) return;
    var item = this.watchedItem(entry);
    if (entry.kind === 'movie') {
      this.playMovie(item, null, false);
      return;
    }
    this.detailJob.stop();
    var job = this.detailJob = new Job();
    job.after(this.savedDetails(login, item), function (saved) {
      var details = saved ? saved.value as SeriesDetails : null;
      var next = details ? self.next(item.id, details, entry.id) : null;
      if (details && next) self.playEpisode(item, details, next);
      else {
        self.openItem(item, entry.id);
        self.resumeSeriesId = item.id;
      }
    });
  }

  selectSeason(number: number): void {
    if (!this.state.detail) return;
    this.state.detail.season = number;
    this.onChange();
  }

  // ---- playing ----

  watchedEntry(kind: string, id: string): WatchEntry | null {
    return progress.entryOf(this.state.playlistId || '', kind, id);
  }

  playMovie(item: LibraryItem, details: MovieDetails | null, fromStart: boolean): void {
    if (!this.login) return;
    var extension = (details && details.extension) || item.extension;
    this.play([{
      kind: 'movie', id: item.id, url: movieUrl(this.login, item.id, extension), title: (details && details.name) || item.name, subtitle: null,
      posterUrl: item.posterUrl || (details && details.posterUrl), extension: extension, seriesId: null, season: null, episode: null, episodeTitle: null
    }], fromStart);
  }

  /** Plays [episode], then the ones after it, into the next seasons. */
  playEpisode(series: LibraryItem, details: SeriesDetails, episode: Episode): void {
    var login = this.login;
    if (!login) return;
    var account = login;
    var name = details.name || series.name;
    var all = allEpisodes(details);
    var start = 0;
    for (var i = 0; i < all.length; i++) if (all[i].id === episode.id) { start = i; break; }
    this.play(all.slice(start, start + MAX_QUEUE).map(function (e): Playable {
      var title = episodeTitle(e.title, name, e.number);
      return {
        kind: 'episode', id: e.id, url: episodeUrl(account, e.id, e.extension), title: name,
        subtitle: 'S' + e.season + ' E' + e.number + (title ? ' · ' + title : ''), posterUrl: series.posterUrl || details.posterUrl, extension: e.extension,
        seriesId: series.id, season: e.season, episode: e.number, episodeTitle: e.title
      };
    }), false);
  }

  private play(queue: Playable[], fromStart: boolean): void {
    if (!queue.length) return;
    this.set({
      playing: { queue: queue, startPositionMs: fromStart ? 0 : resumeAtMs(this.watchedEntry(queue[0].kind, queue[0].id)), token: ++this.tokens }
    });
  }

  /** Back from the player: a series' page has the focus on the episode just watched, or the next one. */
  closePlayer(): void {
    var detail = this.state.detail;
    var played = this.lastPlayed;
    if (detail && detail.item.kind === 'series' && detail.details.s === 'done' && played && played.seriesId === detail.item.id) {
      var next = this.next(detail.item.id, detail.details.value as SeriesDetails, played.id);
      if (next) {
        detail.season = next.season;
        detail.focusEpisodeId = next.id;
      }
    }
    this.set({ playing: null });
  }

  /** The player says how far [p] has got; [durationMs] 0 while it is not known. */
  recordProgress(p: Playable, positionMs: number, durationMs: number): void {
    var playlistId = this.state.playlistId;
    if (playlistId === null || positionMs <= 0) return;
    this.lastPlayed = p;
    var before = this.watchedEntry(p.kind, p.id);
    progress.record({
      playlistId: playlistId, kind: p.kind, id: p.id, title: p.title, posterUrl: p.posterUrl, extension: p.extension, seriesId: p.seriesId,
      season: p.season, episode: p.episode, episodeTitle: p.episodeTitle, positionMs: Math.round(positionMs),
      // A length known from before is kept while this opening has not said it yet.
      durationMs: durationMs > 0 ? Math.round(durationMs) : before ? before.durationMs : 0,
      updatedAtMs: Date.now()
    });
  }

  /** Takes a film off Continue watching. */
  forget(entry: WatchEntry): void {
    progress.forget(entry);
    this.onChange();
  }

  /** A playlist was deleted: how far its films were watched goes, and its account's catalogue. */
  forgetPlaylist(playlistId: string, login: XtreamLogin | null): void {
    progress.forgetPlaylist(playlistId);
    if (login) this.store.forget(login);
  }
}
