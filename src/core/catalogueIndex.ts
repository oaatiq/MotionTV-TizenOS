// Searching a provider's whole list of films, or of series, on the TV (CatalogueIndex.kt): the list is
// read once a day, and searched as the viewer types. Only the names are in memory, folded for search and
// joined into one text for each [CHUNK] of them (about 40 bytes a film); the films themselves are kept in
// the TV's storage, chunk by chunk, and only those a search or a category shows are read back.
//
// Android compares the names' UTF-8 bytes; here it is their characters. It is the same for Latin
// letters; in other scripts a mistyped letter counts one here, where Android counts its two bytes.

import { LibraryItem, LibraryKind } from './library';
import { foldForSearch } from './channelSearch';

/** How many films or series are kept together. */
export var CHUNK = 250;

/** What is kept of an index besides its chunks of items. */
export interface IndexHead {
  kind: LibraryKind;
  builtAtMs: number;
  size: number;
  /** For each chunk, its folded names, each after a line break, with one at the end. */
  names: string[];
  /** For each category, the items it holds, by place. */
  categories: { [id: string]: number[] };
}

/** An item as a chunk keeps it: with its place in the panel's order. */
export interface Kept { n: number; i: LibraryItem; }

/** What a search looks for in names: folded, without spaces around it (XtreamLibrary.searchKey). */
export function searchKey(query: string): string {
  return foldForSearch(query.trim()).replace(/\s+/g, ' ');
}

function foldedName(name: string): string {
  return foldForSearch(name).replace(/\s+/g, ' ');
}

/** Whether [item] is found by a search for [key] (a [searchKey]). */
export function matches(item: LibraryItem, key: string): boolean {
  return foldedName(item.name).indexOf(key) >= 0;
}

export class IndexWriter {
  private head: IndexHead;
  private chunk: Kept[] = [];
  private names = '\n';

  /** [put] keeps a full chunk. */
  constructor(kind: LibraryKind, builtAtMs: number, private put: (chunk: number, items: Kept[]) => void) {
    this.head = { kind: kind, builtAtMs: builtAtMs, size: 0, names: [], categories: {} };
  }

  size(): number {
    return this.head.size;
  }

  add(item: LibraryItem, num: number, categoryIds: string[]): void {
    var at = this.head.size++;
    this.chunk.push({ n: num, i: item });
    this.names += foldedName(item.name) + '\n';
    for (var k = 0; k < categoryIds.length; k++) {
      var key = '#' + categoryIds[k];
      if (!this.head.categories[key]) this.head.categories[key] = [];
      this.head.categories[key].push(at);
    }
    if (this.chunk.length === CHUNK) this.endChunk();
  }

  finish(): IndexHead {
    if (this.chunk.length) this.endChunk();
    return this.head;
  }

  private endChunk(): void {
    this.put(this.head.names.length, this.chunk);
    this.head.names.push(this.names);
    this.chunk = [];
    this.names = '\n';
  }
}

function isWordCode(c: number): boolean {
  return c >= 0x80 || (c >= 0x30 && c <= 0x39) || (c >= 0x61 && c <= 0x7a) || (c >= 0x41 && c <= 0x5a);
}

/** Where the title starts in a folded name: past the labels before it ("|fr| ", "[multi] ") and their signs. */
export function titleStart(name: string): number {
  var i = 0;
  for (;;) {
    while (i < name.length && ' -:'.indexOf(name.charAt(i)) >= 0) i++;
    if (i >= name.length) return 0;
    var open = name.charAt(i);
    if (open !== '|' && open !== '[') return i;
    var j = name.indexOf(open === '|' ? '|' : ']', i + 1);
    if (j < 0 || j === i + 1 || j - i > 16) return i;
    i = j + 1;
  }
}

/** How good a match is, 0 the best: the name itself, its start, a word's start, inside a word. */
function rankOf(name: string, key: string): number {
  var title = titleStart(name);
  if (name.substr(title, key.length) === key) return name.substring(title).replace(/ +$/, '') === key ? 0 : 1;
  for (var p = name.indexOf(key); p >= 0; p = name.indexOf(key, p + 1)) {
    if (p === 0 || !isWordCode(name.charCodeAt(p - 1))) return 2;
  }
  return 3;
}

export function wordsOf(text: string): string[] {
  var out: string[] = [];
  var start = -1;
  for (var i = 0; i <= text.length; i++) {
    var inWord = i < text.length && isWordCode(text.charCodeAt(i));
    if (inWord && start < 0) start = i;
    if (!inWord && start >= 0) {
      out.push(text.substring(start, i));
      start = -1;
    }
  }
  return out;
}

/** How many letters a typed word may have wrong: none in a short one or one with a digit, 1, then 2 from 8 letters. */
export function typosAllowed(word: string): number {
  if (/[0-9]/.test(word) || word.length < 4) return 0;
  return word.length < 8 ? 1 : 2;
}

/**
 * How many letters [word] has wrong for [other] (one changed, missing, one too many or two swapped):
 * [bound] + 1 when more than [bound]. [asStart]: for the closest start of [other] instead.
 */
export function boundedDistance(word: string, other: string, bound: number, asStart: boolean): number {
  var n = word.length;
  var m = other.length;
  if (asStart) m = Math.min(m, n + bound);
  else if (Math.abs(m - n) > bound) return bound + 1;
  if (bound === 0) return (asStart ? other.substring(0, n) : other) === word ? 0 : 1;
  var before: number[] = [];
  var previous: number[] = [];
  var row: number[] = [];
  for (var j = 0; j <= m; j++) previous[j] = j;
  for (var i = 1; i <= n; i++) {
    row[0] = i;
    var least = i;
    var a = word.charCodeAt(i - 1);
    for (j = 1; j <= m; j++) {
      var b = other.charCodeAt(j - 1);
      var v = Math.min(previous[j - 1] + (a === b ? 0 : 1), previous[j] + 1, row[j - 1] + 1);
      if (i > 1 && j > 1 && a === other.charCodeAt(j - 2) && word.charCodeAt(i - 2) === b) v = Math.min(v, before[j - 2] + 1);
      row[j] = v;
      if (v < least) least = v;
    }
    if (least > bound) return bound + 1;
    var spare = before;
    before = previous;
    previous = row;
    row = spare;
  }
  var found = previous[m];
  if (asStart) for (j = 0; j < m; j++) if (previous[j] < found) found = previous[j];
  return Math.min(found, bound + 1);
}

/** The first [limit] of each rank, best rank first: twice the limit, as an item can be listed twice. */
function chosen(ranked: number[][], limit: number): number[] {
  var out: number[] = [];
  for (var r = 0; r < ranked.length && out.length < limit * 2; r++) out = out.concat(ranked[r]);
  return out.slice(0, limit * 2);
}

/** A search for names close to what was typed, a chunk at a time ([step]) as it takes a moment. */
export class CloseSearch {
  private ranked: number[][] = [];
  private order: string[];
  private last: string;
  private at = 0;
  /** Nothing typed is long enough to be mistyped. */
  hopeless: boolean;

  constructor(private head: IndexHead, query: string, private limit: number) {
    var typed = wordsOf(searchKey(query));
    this.last = typed.length ? typed[typed.length - 1] : '';
    // The longest first: the fewest names have a word close to it.
    this.order = typed.slice().sort(function (a, b) { return b.length - a.length; });
    this.hopeless = !typed.some(function (w) { return typosAllowed(w) > 0; });
  }

  /** Looks through the next chunk; false once there is none. */
  step(): boolean {
    if (this.hopeless || this.at >= this.head.names.length) return false;
    var names = this.head.names[this.at].split('\n');
    for (var i = 1; i < names.length - 1; i++) {
      var words = wordsOf(names[i]);
      var total = 0;
      for (var k = 0; k < this.order.length && total >= 0; k++) {
        var word = this.order[k];
        var allowed = typosAllowed(word);
        var best = allowed + 1;
        for (var w = 0; w < words.length && best > 0; w++) best = Math.min(best, boundedDistance(word, words[w], allowed, word === this.last));
        total = best > allowed ? -1 : total + best;
      }
      if (total < 0) continue;
      while (this.ranked.length <= total) this.ranked.push([]);
      if (this.ranked[total].length < this.limit) this.ranked[total].push(this.at * CHUNK + i - 1);
    }
    this.at++;
    return this.at < this.head.names.length;
  }

  found(): number[] {
    return chosen(this.ranked, this.limit);
  }
}

/** The places of the names that hold [query], the best first, in the provider's order within each rank. */
export function searchIndex(head: IndexHead, query: string, limit: number): number[] {
  var key = searchKey(query);
  if (!key || limit <= 0) return [];
  var ranked: number[][] = [[], [], [], []];
  for (var c = 0; c < head.names.length; c++) {
    var s = head.names[c];
    var line = 0;
    var counted = 0;
    var at = s.indexOf(key);
    while (at >= 0) {
      var start = s.lastIndexOf('\n', at);
      for (var p = s.indexOf('\n', counted); p >= 0 && p < start; p = s.indexOf('\n', p + 1)) line++;
      counted = start;
      var end = s.indexOf('\n', at);
      var rank = rankOf(s.substring(start + 1, end), key);
      if (ranked[rank].length < limit) ranked[rank].push(c * CHUNK + line);
      at = s.indexOf(key, end);
    }
  }
  return chosen(ranked, limit);
}

/** The items at [places], read with [chunk], in the order given; null when one cannot be read. */
export function itemsAt(places: number[], chunk: (n: number) => Promise<Kept[] | null>): Promise<Kept[] | null> {
  var wanted: { [n: string]: Kept[] | null } = {};
  var numbers: number[] = [];
  for (var i = 0; i < places.length; i++) {
    var n = Math.floor(places[i] / CHUNK);
    if (!Object.prototype.hasOwnProperty.call(wanted, String(n))) {
      wanted[String(n)] = null;
      numbers.push(n);
    }
  }
  return Promise.all(numbers.map(function (c) { return chunk(c); })).then(function (read) {
    for (var r = 0; r < read.length; r++) {
      if (!read[r]) return null;
      wanted[String(numbers[r])] = read[r];
    }
    var out: Kept[] = [];
    for (var k = 0; k < places.length; k++) {
      var kept = (wanted[String(Math.floor(places[k] / CHUNK))] as Kept[])[places[k] % CHUNK];
      if (!kept) return null;
      out.push(kept);
    }
    return out;
  });
}

/** [kept]'s items, each id once, at most [limit]. */
export function distinctItems(kept: Kept[], limit?: number): LibraryItem[] {
  var seen: { [id: string]: boolean } = {};
  var out: LibraryItem[] = [];
  for (var i = 0; i < kept.length && out.length < (limit === undefined ? Infinity : limit); i++) {
    var key = '#' + kept[i].i.id;
    if (seen[key]) continue;
    seen[key] = true;
    out.push(kept[i].i);
  }
  return out;
}

