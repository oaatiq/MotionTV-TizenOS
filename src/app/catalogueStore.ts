// What Movies and Series read from a provider, kept on the TV from one session to the next (Android's
// CatalogueStore): each account's categories and what each held, films' and series' pages, the series
// found to have no episodes, and the index search looks in. Shown at once the next time, while the
// provider is asked again. Kept apart for each account, under a hash that does not tell its user name.

import { LibraryKind, LibraryItem, LibraryResult, failed } from '../core/library';
import { IndexHead, IndexWriter, Kept, itemsAt, distinctItems, searchIndex, CloseSearch } from '../core/catalogueIndex';
import { XtreamLogin, serverLabel } from '../core/xtream';
import { sha1Hex } from '../core/sha1';
import { KeyStore } from './keyStore';
import { LibraryApi, Call } from './libraryApi';
import { sliced } from './quiet';

/** Something kept on the TV, with when it was read from the provider (ms since 1970). */
export interface Saved<T> { value: T; at: number; }

var MAX_PAGES = 600;
var MAX_LISTS = 400;
var MAX_AGE_MS = 30 * 24 * 3600000;
var REGISTRY_SAVE_MS = 2000;
var PROGRESS_EVERY = 250;
/** Chunks of an index kept in memory: a search's results are often close together. */
var CHUNKS_KEPT = 8;

/** The account something belongs to, without its user name in the clear. */
export function accountKey(login: XtreamLogin): string {
  return sha1Hex(serverLabel(login) + '|' + login.username).substring(0, 16);
}

/** An account's index, open: its names in memory, its films or series read as they are wanted. */
export class CatalogueIndex {
  private chunks: { n: number; p: Promise<Kept[] | null> }[] = [];

  constructor(public head: IndexHead, private read: (chunk: number) => Promise<Kept[] | null>) {}

  private chunk(n: number): Promise<Kept[] | null> {
    for (var i = 0; i < this.chunks.length; i++) if (this.chunks[i].n === n) return this.chunks[i].p;
    var p = this.read(n);
    this.chunks.push({ n: n, p: p });
    if (this.chunks.length > CHUNKS_KEPT) this.chunks.shift();
    return p;
  }

  private items(places: number[], limit: number): Promise<LibraryItem[] | null> {
    var self = this;
    return itemsAt(places, function (n) { return self.chunk(n); }).then(function (kept) { return kept ? distinctItems(kept, limit) : null; });
  }

  /** The best matches first; null when the index can no longer be read. */
  search(query: string, limit: number): Promise<LibraryItem[] | null> {
    return this.items(searchIndex(this.head, query, limit), limit);
  }

  /** Names close to [query], for a word typed with a letter wrong; none once [stop] says so. */
  searchClose(query: string, limit: number, stop: () => boolean): Promise<LibraryItem[] | null> {
    var self = this;
    var close = new CloseSearch(this.head, query, limit);
    return sliced(function () { return !stop() && close.step(); }).then(function (): any {
      return stop() ? [] : self.items(close.found(), limit);
    });
  }

  /** What the provider's list gave [categoryId], in its order; null when it named no such category: that is not an empty one. */
  category(categoryId: string): Promise<LibraryItem[] | null> {
    var self = this;
    var places = this.head.categories['#' + categoryId];
    if (!places) return Promise.resolve(null);
    return itemsAt(places, function (n) { return self.chunk(n); }).then(function (kept) {
      if (!kept) return null;
      var ordered = kept.map(function (k, i) { return { k: k, i: i }; });
      ordered.sort(function (a, b) { return a.k.n - b.k.n || a.i - b.i; });
      return distinctItems(ordered.map(function (o) { return o.k; }));
    });
  }
}

export class CatalogueStore {
  /** When each list and page was last used, to let go of the oldest. */
  private used: { [key: string]: number } = {};
  private loading: Promise<void> | null = null;
  private saveTimer: any = null;

  constructor(private store: KeyStore) {}

  private registry(): Promise<void> {
    var self = this;
    if (!this.loading) {
      this.loading = this.store.get('registry').then(function (r) {
        for (var k in r || {}) if (!self.used[k]) self.used[k] = r[k];
      });
    }
    return this.loading;
  }

  private touch(key: string): void {
    this.used[key] = Date.now();
    if (this.saveTimer !== null) return;
    var self = this;
    this.saveTimer = setTimeout(function () {
      self.registry().then(function () {
        self.saveTimer = null;
        self.store.put('registry', self.used);
      });
    }, REGISTRY_SAVE_MS);
  }

  private read<T>(key: string): Promise<Saved<T> | null> {
    var self = this;
    return this.store.get(key).then(function (r) {
      if (!r || typeof r.at !== 'number' || r.value === undefined) return null;
      self.touch(key);
      return r as Saved<T>;
    });
  }

  private write(key: string, value: any): Promise<boolean> {
    this.touch(key);
    return this.store.put(key, { value: value, at: Date.now() });
  }

  list<T>(login: XtreamLogin, kind: LibraryKind, name: string): Promise<Saved<T> | null> {
    return this.read<T>(accountKey(login) + '.list.' + kind + '.' + name);
  }

  saveList(login: XtreamLogin, kind: LibraryKind, name: string, value: any): Promise<boolean> {
    return this.write(accountKey(login) + '.list.' + kind + '.' + name, value);
  }

  page<T>(login: XtreamLogin, kind: LibraryKind, id: string): Promise<Saved<T> | null> {
    return this.read<T>(accountKey(login) + '.page.' + kind + '.' + id);
  }

  savePage(login: XtreamLogin, kind: LibraryKind, id: string, value: any): Promise<boolean> {
    return this.write(accountKey(login) + '.page.' + kind + '.' + id, value);
  }

  // ---- the index ----

  private open(login: XtreamLogin, head: IndexHead): CatalogueIndex {
    var self = this;
    var prefix = accountKey(login) + '.chunk.' + head.kind + '.' + head.builtAtMs + '.';
    return new CatalogueIndex(head, function (n) { return self.store.get(prefix + n); });
  }

  index(login: XtreamLogin, kind: LibraryKind): Promise<CatalogueIndex | null> {
    var self = this;
    return this.read<IndexHead>(accountKey(login) + '.index.' + kind).then(function (r) { return r ? self.open(login, r.value) : null; });
  }

  /**
   * Reads the whole list of films or series into a new index, which takes the place of the one before
   * once it is whole. An answer with nothing in it does not replace an index that has something.
   */
  buildIndex(api: LibraryApi, login: XtreamLogin, kind: LibraryKind, previousSize: number, progress: (n: number) => void): Call<CatalogueIndex> {
    var self = this;
    var account = accountKey(login);
    var builtAt = Date.now();
    var mine = account + '.chunk.' + kind + '.' + builtAt + '.';
    var writes: Promise<boolean>[] = [];
    var full = false;
    var over = false;
    var writer = new IndexWriter(kind, builtAt, function (n, items) {
      writes.push(self.store.put(mine + n, items).then(function (ok) {
        if (!ok) full = true;
        return ok;
      }));
    });
    var scan = api.scan(login, kind, function (item, n, categoryIds) {
      writer.add(item, n, categoryIds);
      if (writer.size() % PROGRESS_EVERY === 0) progress(writer.size());
      return !full;
    });
    function drop(r: LibraryResult<any>): LibraryResult<CatalogueIndex> {
      self.store.remove(mine);
      return r as LibraryResult<CatalogueIndex>;
    }
    var promise = scan.promise.then(function (r): any {
      if (!r.ok) return drop(r);
      if (!writer.size() && previousSize > 0) return drop(failed('busy', 'the provider listed nothing this time'));
      var head = writer.finish();
      return Promise.all(writes).then(function (): any {
        if (full || over) return drop(failed('unreachable', 'the TV\'s storage did not take the index'));
        return self.write(account + '.index.' + kind, head).then(function (ok): any {
          if (!ok) return drop(failed('unreachable', 'the TV\'s storage did not take the index'));
          self.store.remove(account + '.chunk.' + kind + '.', mine);
          return { ok: true, value: self.open(login, head) };
        });
      });
    });
    return {
      promise: promise,
      cancel: function () {
        over = true;
        scan.cancel();
        // Once the chunks on their way are in, so that none is left behind.
        Promise.all(writes).then(function () { self.store.remove(mine); });
      }
    };
  }

  // ---- keeping it small ----

  /** Lets go of what was not used for a month, then of the oldest pages and lists past what is kept. */
  prune(): Promise<void> {
    var self = this;
    return this.registry().then(function () {
      var now = Date.now();
      var gone: string[] = [];
      var groups: { [g: string]: string[] } = { page: [], list: [] };
      for (var k in self.used) {
        if (now - self.used[k] > MAX_AGE_MS) gone.push(k);
        else if (k.indexOf('.page.') > 0) groups.page.push(k);
        else if (k.indexOf('.list.') > 0) groups.list.push(k);
      }
      function oldest(keys: string[], max: number): void {
        if (keys.length > max) gone = gone.concat(keys.sort(function (a, b) { return self.used[a] - self.used[b]; }).slice(0, keys.length - max));
      }
      oldest(groups.page, MAX_PAGES);
      oldest(groups.list, MAX_LISTS);
      for (var i = 0; i < gone.length; i++) {
        delete self.used[gone[i]];
        self.store.drop(gone[i]);
        // An index's chunks go with it.
        if (gone[i].indexOf('.index.') > 0) self.store.remove(gone[i].replace('.index.', '.chunk.') + '.');
      }
      if (gone.length) return self.store.put('registry', self.used).then(function () { return undefined; });
      return undefined;
    });
  }

  /** Lets go of everything kept for an account (its playlist deleted). */
  forget(login: XtreamLogin): void {
    var self = this;
    var prefix = accountKey(login) + '.';
    this.registry().then(function () {
      for (var k in self.used) if (k.indexOf(prefix) === 0) delete self.used[k];
      self.store.put('registry', self.used);
      self.store.remove(prefix);
    });
  }
}
