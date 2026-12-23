// Films and series of an Xtream Codes account, as Android MotionTV reads and orders them: port of
// XtreamLibrary.kt (what a panel's player_api.php answers), LanguageTags.kt, GridOrder.kt,
// EpisodeTitles.kt and WatchProgress.kt (WatchRules). Nothing here fetches, draws or keeps anything.
//
// Only accounts have films and series: an M3U link's films stay among its channels, as on Android.

import { HttpUrl, withPath } from './url';
import { XtreamLogin, apiUrl, encodedQuery, text, num, id, flag, items as listItems } from './xtream';
import { splitLanguageTag } from './names';
import { foldForSearch } from './channelSearch';
import { isLetter } from './chars';

export type LibraryKind = 'movies' | 'series';

/** One of the provider's categories of films or of series. */
export interface LibraryCategory { id: string; name: string; }

/** A film or a series, as the catalogue lists it (LibraryItem). */
export interface LibraryItem {
  kind: LibraryKind;
  /** The film's stream id, or the series' id. */
  id: string;
  name: string;
  posterUrl: string | null;
  categoryId: string | null;
  /** Out of 10; null when the panel gives none. */
  rating: number | null;
  year: number | null;
  /** A film's file type ("mp4", "mkv"); null for a series. */
  extension: string | null;
  /** When the provider added it, in seconds since 1970; 0 when it does not say. */
  addedSec: number;
}

export interface MovieDetails {
  name: string;
  plot: string | null;
  genre: string | null;
  cast: string | null;
  director: string | null;
  releaseDate: string | null;
  durationSec: number | null;
  rating: number | null;
  posterUrl: string | null;
  backdropUrl: string | null;
  extension: string | null;
}

export interface Episode {
  id: string;
  season: number;
  number: number;
  title: string;
  extension: string | null;
  durationSec: number | null;
}

export interface Season { number: number; name: string; episodes: Episode[]; }

export interface SeriesDetails {
  name: string;
  plot: string | null;
  genre: string | null;
  cast: string | null;
  director: string | null;
  releaseDate: string | null;
  rating: number | null;
  posterUrl: string | null;
  backdropUrl: string | null;
  seasons: Season[];
}

/** Why the catalogue could not be read, in terms the screen can explain (LibraryProblem). */
export type LibraryProblem = 'unreachable' | 'busy' | 'not-offered' | 'refused' | 'not-found' | 'too-large';

/** [reason] is for the records: never the address, which holds the password. */
export type LibraryResult<T> = { ok: true; value: T } | { ok: false; problem: LibraryProblem; reason: string };

export function failed<T>(problem: LibraryProblem, reason: string): LibraryResult<T> {
  return { ok: false, problem: problem, reason: reason };
}

/** The most a search shows (XtreamLibrary.SEARCH_LIMIT). */
export var SEARCH_LIMIT = 300;

// ---- addresses ----

export function categoriesUrl(login: XtreamLogin, kind: LibraryKind): string {
  return apiUrl(login, kind === 'movies' ? 'get_vod_categories' : 'get_series_categories');
}

/** The whole list, or what [categoryId] holds. */
export function listUrl(login: XtreamLogin, kind: LibraryKind, categoryId?: string): string {
  var url = apiUrl(login, kind === 'movies' ? 'get_vod_streams' : 'get_series');
  return categoryId === undefined ? url : url + '&' + encodedQuery([['category_id', categoryId]]);
}

export function detailsUrl(login: XtreamLogin, kind: LibraryKind, itemId: string): string {
  return kind === 'movies'
    ? apiUrl(login, 'get_vod_info') + '&' + encodedQuery([['vod_id', itemId]])
    : apiUrl(login, 'get_series_info') + '&' + encodedQuery([['series_id', itemId]]);
}

/** "mkv" of ".MKV"; "mp4" for one that is no file type (XtreamLogin.fileType). */
export function fileType(extension: string | null): string {
  var e = (extension || '').trim().replace(/^\./, '').toLowerCase();
  return /^[a-z0-9]{1,8}$/.test(e) ? e : 'mp4';
}

function streamUrl(login: XtreamLogin, kind: string, streamId: string, extension: string | null): string {
  var server: HttpUrl = login.server;
  return withPath(server, server.segments.concat([kind, login.username, login.password, streamId + '.' + fileType(extension)]));
}

/** A film's address: /movie/user/password/id.ext. */
export function movieUrl(login: XtreamLogin, streamId: string, extension: string | null): string {
  return streamUrl(login, 'movie', streamId, extension);
}

/** An episode's address: /series/user/password/id.ext. */
export function episodeUrl(login: XtreamLogin, episodeId: string, extension: string | null): string {
  return streamUrl(login, 'series', episodeId, extension);
}

// ---- reading a panel's answers (XtreamLibrary, XtreamJson) ----

function isArray(v: any): boolean {
  return Object.prototype.toString.call(v) === '[object Array]';
}

function isObject(v: any): boolean {
  return v !== null && typeof v === 'object' && !isArray(v);
}

/** A number with a fraction ("7.4", 7.4, "7,4"); null for anything else. */
export function decimal(v: any): number | null {
  var t = text(v);
  if (t === null) return null;
  t = t.replace(',', '.');
  if (!/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(t)) return null;
  var d = Number(t);
  return isFinite(d) ? d : null;
}

function positive(n: number | null): number | null {
  return n !== null && n > 0 ? n : null;
}

/** The first of [values] that has text in it. */
function firstText(values: any[]): string | null {
  for (var i = 0; i < values.length; i++) {
    var t = text(values[i]);
    if (t !== null) return t;
  }
  return null;
}

function oneLine(s: string): string {
  return s.replace(/[\u0000-\u001f]/g, ' ').trim();
}

/** Why an HTTP [code] keeps the catalogue from being read (XtreamLibrary.problemOf). */
export function problemOfStatus(code: number): LibraryProblem {
  if (code === 401 || code === 403) return 'refused';
  if (code === 408 || code === 429 || code === 458 || code >= 500) return 'busy';
  return 'not-offered';
}

/** The answer panels give every action for a user name and password they do not accept. */
export function refusesAccount(root: any): boolean {
  var user = isObject(root) ? root.user_info : null;
  if (!isObject(user)) return false;
  var auth = text(user.auth);
  return num(user.auth) === 0 || (auth !== null && auth.toLowerCase() === 'false');
}

export function readCategories(root: any): LibraryCategory[] {
  var out: LibraryCategory[] = [];
  var seen: { [id: string]: boolean } = {};
  var list = listItems(root);
  for (var i = 0; i < list.length; i++) {
    if (!isObject(list[i])) continue;
    var cid = id(list[i].category_id);
    var name = text(list[i].category_name);
    if (cid === null || name === null || seen['#' + cid]) continue;
    seen['#' + cid] = true;
    out.push({ id: cid, name: name });
  }
  return out;
}

var YEAR_IN_NAME = /[(\[]\s*((?:19|20)\d{2})\s*[)\]]\s*$/;

function validYear(n: number | null): number | null {
  return n !== null && n >= 1890 && n <= 2100 ? n : null;
}

function yearOf(date: string | null): number | null {
  var y = date === null ? '' : date.substring(0, 4);
  return /^\d{4}$/.test(y) ? validYear(Number(y)) : null;
}

/** One film or series of a list, or null for one that is adult or has no id (XtreamLibrary.itemOf). */
export function itemOf(obj: any, kind: LibraryKind): LibraryItem | null {
  if (!isObject(obj) || flag(obj.is_adult)) return null;
  var movie = kind === 'movies';
  var itemId = id(movie ? obj.stream_id : obj.series_id);
  var rawName = text(obj.name);
  var name = rawName === null ? '' : oneLine(rawName);
  if (itemId === null || !name) return null;
  var categoryId = id(obj.category_id);
  if (categoryId === null && isArray(obj.category_ids)) categoryId = id(obj.category_ids[0]);
  var five = positive(decimal(obj.rating_5based));
  var rating = positive(decimal(obj.rating));
  var year = validYear(num(obj.year));
  if (year === null) year = yearOf(firstText([obj.releaseDate, obj.release_date, obj.releasedate]));
  if (year === null) {
    var m = YEAR_IN_NAME.exec(name);
    if (m) year = Number(m[1]);
  }
  return {
    kind: kind,
    id: itemId,
    name: name,
    posterUrl: text(movie ? obj.stream_icon : obj.cover),
    categoryId: categoryId,
    rating: rating !== null ? rating : five !== null ? five * 2 : null,
    year: year,
    extension: movie ? text(obj.container_extension) : null,
    addedSec: num(movie ? obj.added : obj.last_modified) || 0
  };
}

/** Every category an item is in: its own first, then the others the panel lists ("category_ids"). */
export function categoryIdsOf(obj: any, item: LibraryItem): string[] {
  var out: string[] = item.categoryId !== null ? [item.categoryId] : [];
  if (isArray(obj.category_ids)) {
    for (var i = 0; i < obj.category_ids.length; i++) {
      var c = id(obj.category_ids[i]);
      if (c !== null && out.indexOf(c) < 0) out.push(c);
    }
  }
  return out;
}

/** An item with its place in the panel's order. */
export interface Numbered { num: number; order: number; item: LibraryItem; }

/** [list] in the panel's order, each id once (a stable sort, written out for the older engines). */
export function inPanelOrder(list: Numbered[]): LibraryItem[] {
  list.sort(function (a, b) { return a.num !== b.num ? (a.num < b.num ? -1 : 1) : a.order - b.order; });
  var seen: { [id: string]: boolean } = {};
  var out: LibraryItem[] = [];
  for (var i = 0; i < list.length; i++) {
    var key = '#' + list[i].item.id;
    if (seen[key]) continue;
    seen[key] = true;
    out.push(list[i].item);
  }
  return out;
}

/** "duration_secs", else "duration" as "01:36:00" or a number of minutes. */
function durationOf(info: any): number | null {
  var secs = positive(num(info.duration_secs));
  if (secs !== null) return secs;
  var t = firstText([info.duration, info.episode_run_time]);
  if (t === null) return null;
  var parts = t.split(':');
  var total = 0;
  for (var i = 0; i < parts.length; i++) {
    var p = parts[i].trim();
    if (!/^\d+$/.test(p)) return null;
    total = total * 60 + Number(p);
  }
  if (parts.length === 1) total *= 60;
  return parts.length <= 3 && total > 0 ? total : null;
}

/** A picture given as one address or as a list of them. */
function firstPicture(v: any): string | null {
  return isArray(v) ? firstText(v) : text(v);
}

export function readMovie(root: any): MovieDetails | null {
  var info = isObject(root) && isObject(root.info) ? root.info : null;
  var data = isObject(root) && isObject(root.movie_data) ? root.movie_data : null;
  if (!info && !data) return null;
  var i = info || {};
  var d = data || {};
  return {
    name: firstText([i.name, d.name]) || '',
    plot: firstText([i.plot, i.description]),
    genre: text(i.genre),
    cast: firstText([i.cast, i.actors]),
    director: text(i.director),
    releaseDate: firstText([i.releasedate, i.release_date, i.releaseDate]),
    durationSec: durationOf(i),
    rating: positive(decimal(i.rating)),
    posterUrl: firstText([i.movie_image, i.cover_big]),
    backdropUrl: firstPicture(i.backdrop_path),
    extension: text(d.container_extension)
  };
}

function episodeOf(obj: any, seasonKey: number | null): Episode | null {
  var eid = id(obj.id);
  if (eid === null) eid = id(obj.stream_id);
  if (eid === null || flag(obj.is_adult)) return null;
  var info = isObject(obj.info) ? obj.info : {};
  var season = num(obj.season);
  var number = num(obj.episode_num) || 0;
  var title = text(obj.title);
  title = title !== null ? oneLine(title) : '';
  if (!title) {
    var other = text(info.name);
    title = other !== null ? oneLine(other) : 'Episode ' + number;
  }
  return {
    id: eid,
    season: season !== null ? season : seasonKey !== null ? seasonKey : 1,
    number: number,
    title: title,
    extension: text(obj.container_extension),
    durationSec: durationOf(info)
  };
}

/**
 * A series' episodes, which panels give as an object of seasons, as a list of seasons, or as one flat
 * list; each id once, the first copy kept (XtreamLibrary.episodesOf).
 */
export function episodesOf(v: any): Episode[] {
  var out: Episode[] = [];
  var seen: { [id: string]: boolean } = {};
  function addFrom(list: any, seasonKey: number | null): void {
    var all = listItems(list);
    for (var i = 0; i < all.length; i++) {
      if (isArray(all[i])) addFrom(all[i], null);
      else if (isObject(all[i])) {
        var e = episodeOf(all[i], seasonKey);
        if (e && !seen['#' + e.id]) {
          seen['#' + e.id] = true;
          out.push(e);
        }
      }
    }
  }
  if (isArray(v)) addFrom(v, null);
  else if (isObject(v)) {
    for (var key in v) {
      if (Object.prototype.hasOwnProperty.call(v, key)) addFrom(v[key], /^[+-]?\d+$/.test(key.trim()) ? Number(key) : null);
    }
  }
  return out;
}

/** The seasons that have episodes, in order, each with its episodes in order (XtreamLibrary.seasonsOf). */
export function seasonsOf(v: any, episodes: Episode[]): Season[] {
  var names: { [n: string]: string } = {};
  var listed = listItems(v);
  for (var i = 0; i < listed.length; i++) {
    if (!isObject(listed[i])) continue;
    var n = num(listed[i].season_number);
    var name = text(listed[i].name);
    if (n !== null && name !== null) names[String(n)] = name;
  }
  var by: { [n: string]: { e: Episode; o: number }[] } = {};
  var numbers: number[] = [];
  for (var k = 0; k < episodes.length; k++) {
    var s = episodes[k].season;
    if (!by[String(s)]) {
      by[String(s)] = [];
      numbers.push(s);
    }
    by[String(s)].push({ e: episodes[k], o: k });
  }
  numbers.sort(function (a, b) { return a - b; });
  return numbers.map(function (season) {
    var list = by[String(season)].sort(function (a, b) { return a.e.number - b.e.number || a.o - b.o; });
    return { number: season, name: names[String(season)] || 'Season ' + season, episodes: list.map(function (x) { return x.e; }) };
  });
}

export function readSeries(root: any): SeriesDetails | null {
  if (!isObject(root)) return null;
  var info = isObject(root.info) ? root.info : null;
  var episodes = episodesOf(root.episodes);
  if (!info && !episodes.length) return null;
  var i = info || {};
  return {
    name: text(i.name) || '',
    plot: firstText([i.plot, i.description]),
    genre: text(i.genre),
    cast: firstText([i.cast, i.actors]),
    director: text(i.director),
    releaseDate: firstText([i.releaseDate, i.release_date, i.releasedate]),
    rating: positive(decimal(i.rating)),
    posterUrl: firstText([i.cover, i.cover_big]),
    backdropUrl: firstPicture(i.backdrop_path),
    seasons: seasonsOf(root.seasons, episodes)
  };
}

export function allEpisodes(details: SeriesDetails): Episode[] {
  var out: Episode[] = [];
  for (var i = 0; i < details.seasons.length; i++) out = out.concat(details.seasons[i].episodes);
  return out;
}

// ---- language labels (LanguageTags) ----

var TAG_PARTS = /[\s\-_\/.]+/;
/** Labels that say how a film is made, not its language: shown, but never a language to hide. */
var NOT_LANGUAGES = ['4K', '8K', 'UHD', 'FHD', 'HD', 'SD', 'HEVC', 'H265', '3D', 'HDR', 'VIP', 'NEW'];

/** The language a label stands for: "AR" of "AR-4K"; null for "4K" and the like. */
export function languageOfTag(tag: string): string | null {
  var parts = tag.split(TAG_PARTS);
  for (var i = 0; i < parts.length; i++) {
    if (!parts[i]) continue;
    var first = parts[i].toUpperCase();
    var letter = false;
    for (var k = 0; k < first.length && !letter; k++) letter = isLetter(first.charCodeAt(k));
    return letter && NOT_LANGUAGES.indexOf(first) < 0 ? first : null;
  }
  return null;
}

/** The language of [name]'s label, if it has one. */
export function languageOfName(name: string): string | null {
  var tag = splitLanguageTag(name).tag;
  return tag === null ? null : languageOfTag(tag);
}

/** Whether [name] is in one of the [hidden] languages. */
export function isHidden(name: string, hidden: string[]): boolean {
  if (!hidden.length) return false;
  var language = languageOfName(name);
  return language !== null && hidden.indexOf(language) >= 0;
}

/** How a label reads on a badge: "AR-4K" as "AR 4K". */
export function tagText(tag: string): string {
  return tag.split(TAG_PARTS).filter(function (p) { return p !== ''; }).join(' ').toUpperCase();
}

/** The languages [names] are labelled in, the most used first, with how many each labels. */
export function languagesIn(names: string[]): { code: string; count: number }[] {
  var counts: { [code: string]: number } = {};
  var out: { code: string; count: number }[] = [];
  for (var i = 0; i < names.length; i++) {
    var l = languageOfName(names[i]);
    if (l === null) continue;
    if (!Object.prototype.hasOwnProperty.call(counts, l)) {
      counts[l] = 0;
      out.push({ code: l, count: 0 });
    }
    counts[l]++;
  }
  for (var k = 0; k < out.length; k++) out[k].count = counts[out[k].code];
  return out.sort(function (a, b) { return b.count - a.count || (a.code < b.code ? -1 : 1); });
}

// ---- the posters' order (GridOrder) ----

export type GridOrder = 'PROVIDER' | 'NEWEST' | 'NAME' | 'YEAR' | 'RATING';
export var GRID_ORDERS: GridOrder[] = ['PROVIDER', 'NEWEST', 'NAME', 'YEAR', 'RATING'];
var ORDER_LABELS: { [o: string]: string } = {
  PROVIDER: 'Provider\'s order', NEWEST: 'Newest first', NAME: 'A–Z', YEAR: 'By year', RATING: 'Top rated'
};

export function orderLabel(o: GridOrder): string {
  return ORDER_LABELS[o];
}

export function nextOrder(o: GridOrder): GridOrder {
  return GRID_ORDERS[(GRID_ORDERS.indexOf(o) + 1) % GRID_ORDERS.length];
}

/** [list] in this order; those it cannot tell apart stay in the provider's order, nothing known last. */
export function sortItems(list: LibraryItem[], order: GridOrder): LibraryItem[] {
  if (order === 'PROVIDER') return list;
  if (order === 'NAME') {
    // Without its language label, so that "|FR| Lupin" goes under L.
    var named = list.map(function (item, i) { return { item: item, k: foldForSearch(splitLanguageTag(item.name).rest), i: i }; });
    named.sort(function (a, b) { return a.k < b.k ? -1 : a.k > b.k ? 1 : a.i - b.i; });
    return named.map(function (x) { return x.item; });
  }
  var keyed = list.map(function (item, i) {
    var v = order === 'NEWEST' ? (item.addedSec > 0 ? item.addedSec : null) : order === 'YEAR' ? item.year : item.rating;
    return { item: item, k: v === null ? -Infinity : v, i: i };
  });
  keyed.sort(function (a, b) { return a.k === b.k ? a.i - b.i : a.k > b.k ? -1 : 1; });
  return keyed.map(function (x) { return x.item; });
}

/** Where a page jump (CH+ / CH−) puts the focus in a grid of [count] cards (pageJumpTarget). */
export function pageJumpTarget(index: number, count: number, columns: number, rows: number, down: boolean): number {
  if (count <= 0) return 0;
  var step = Math.max(1, columns) * Math.max(1, rows);
  var from = Math.max(0, Math.min(count - 1, index));
  if (down) return Math.min(from + step, count - 1);
  return from - step >= 0 ? from - step : from % Math.max(1, columns);
}

// ---- episode titles (EpisodeTitles) ----

var LEADING_TAG = /^\s*(?:\|[^|]{1,12}\||\[[^\]]{1,12}\])\s*/;
var SEASON_EPISODE = /(?:\bS(?:eason)?\s*\d{1,2}\s*[-._:]?\s*E(?:p(?:isode)?)?\.?\s*\d{1,4}\b|\b\d{1,2}x\d{1,4}\b)/gi;
var LEADING_YEAR = /^\s*\(\d{4}\)/;
var TITLE_SEPARATORS = ' \t-–—:|._,·/';

function withoutTags(name: string): string {
  var s = name;
  for (;;) {
    var next = s.replace(LEADING_TAG, '');
    if (next === s) return s.trim();
    s = next;
  }
}

function trimSeparators(s: string): string {
  var a = 0;
  var b = s.length;
  while (a < b && TITLE_SEPARATORS.indexOf(s.charAt(a)) >= 0) a++;
  while (b > a && TITLE_SEPARATORS.indexOf(s.charAt(b - 1)) >= 0) b--;
  return s.substring(a, b);
}

function titleWords(s: string): string[] {
  // Letters and digits of any script: whatever is neither ASCII punctuation nor a space.
  return s.toLowerCase().split(/[\u0000-\u002f\u003a-\u0040\u005b-\u0060\u007b-\u00bf\u2000-\u206f\s]+/).filter(function (w) { return w !== ''; });
}

/** A file's name rather than a title: one word joined by - _ or . with the series' name in it. */
function isFileName(name: string, series: string): boolean {
  if (/\s/.test(name) || !/[-_.]/.test(name)) return false;
  var words = titleWords(name);
  var wanted = titleWords(series);
  if (!wanted.length || wanted.length > words.length) return false;
  for (var i = 0; i + wanted.length <= words.length; i++) {
    if (words.slice(i, i + wanted.length).join('\n') === wanted.join('\n')) return true;
  }
  return false;
}

/**
 * What an episode's name adds to its series' name and numbers ("|EN| The Crown - S01E02 - Hyde Park
 * Corner" is "Hyde Park Corner"); null when it adds nothing, and the row says "Episode N".
 */
export function episodeTitle(title: string, seriesName: string, number: number): string | null {
  var rest = withoutTags(title);
  var series = withoutTags(seriesName).replace(/\s+/g, ' ').trim();
  var names = [series, series.replace(/\s*\(\d{4}\)\s*$/, '')];
  for (var i = 0; i < names.length; i++) {
    if (names[i] && rest.substring(0, names[i].length).toLowerCase() === names[i].toLowerCase()) {
      rest = rest.substring(names[i].length).replace(LEADING_YEAR, '');
      break;
    }
  }
  rest = rest.replace(SEASON_EPISODE, ' ');
  if (number > 0) rest = rest.replace(new RegExp('\\b(?:Episode|Ep\\.?|E)\\s*0*' + number + '\\b', 'gi'), ' ');
  rest = trimSeparators(rest.replace(/\s+/g, ' '));
  if (!rest || rest.toLowerCase() === series.toLowerCase() || isFileName(rest, series)) return null;
  return rest;
}

// ---- how far things were watched (WatchProgress, WatchRules) ----

export interface WatchEntry {
  playlistId: string;
  kind: 'movie' | 'episode';
  id: string;
  /** The film's name, or the series' name. */
  title: string;
  posterUrl: string | null;
  extension: string | null;
  seriesId: string | null;
  season: number | null;
  episode: number | null;
  episodeTitle: string | null;
  positionMs: number;
  /** 0 while the length is not known. */
  durationMs: number;
  updatedAtMs: number;
}

export var MIN_RESUME_MS = 30000;
export var MAX_WATCH_ENTRIES = 300;
var CONTINUE_LIMIT = 40;

/** Watched to the end, or into the credits: the last 5 %, at least the last 30 s. */
export function isFinished(positionMs: number, durationMs: number): boolean {
  return durationMs > 0 && positionMs >= durationMs - Math.max(30000, Math.floor(durationMs / 20));
}

export function finished(e: WatchEntry | null): boolean {
  return !!e && isFinished(e.positionMs, e.durationMs);
}

/** Where to start [e] again, or 0 for the beginning. */
export function resumeAtMs(e: WatchEntry | null): number {
  return !e || e.positionMs < MIN_RESUME_MS || finished(e) ? 0 : e.positionMs;
}

/** How much was watched, 0 to 1, for the bar; null for none. */
export function watchedFraction(e: WatchEntry | null): number | null {
  if (!e || e.durationMs <= 0 || e.positionMs < MIN_RESUME_MS) return null;
  return finished(e) ? 1 : Math.max(0, Math.min(1, e.positionMs / e.durationMs));
}

function byRecent(list: WatchEntry[]): WatchEntry[] {
  return list.map(function (e, i) { return { e: e, i: i }; })
    .sort(function (a, b) { return b.e.updatedAtMs - a.e.updatedAtMs || a.i - b.i; }).map(function (x) { return x.e; });
}

/** Continue watching: films started and not finished; the series of the episode watched last, once each. */
export function continueWatching(all: WatchEntry[], playlistId: string, kind: LibraryKind): WatchEntry[] {
  var seen: { [id: string]: boolean } = {};
  return byRecent(all.filter(function (e) { return e.playlistId === playlistId; })).filter(function (e) {
    if (kind === 'movies') return e.kind === 'movie' && resumeAtMs(e) > 0;
    if (e.kind !== 'episode' || e.seriesId === null || e.positionMs < MIN_RESUME_MS || seen['#' + e.seriesId]) return false;
    seen['#' + e.seriesId] = true;
    return true;
  }).slice(0, CONTINUE_LIMIT);
}

export function sameWatched(a: WatchEntry, playlistId: string, kind: string, itemId: string): boolean {
  return a.playlistId === playlistId && a.kind === kind && a.id === itemId;
}

/** [entries] with [entry] in place of what it had for the same film or episode, the oldest let go. */
export function recorded(entries: WatchEntry[], entry: WatchEntry): WatchEntry[] {
  var all = entries.filter(function (e) { return !sameWatched(e, entry.playlistId, entry.kind, entry.id); }).concat([entry]);
  return all.length <= MAX_WATCH_ENTRIES ? all : byRecent(all).slice(0, MAX_WATCH_ENTRIES);
}

/**
 * The episode to offer first (LibraryModel.nextEpisode): the one watched last if it is not finished,
 * the one after it if it is, else the first.
 */
export function nextEpisode(all: Episode[], watched: WatchEntry[], playlistId: string, seriesId: string, focusId: string | null): Episode | null {
  if (!all.length) return null;
  var mine = byRecent(watched.filter(function (e) { return e.playlistId === playlistId && e.kind === 'episode' && e.seriesId === seriesId; }));
  var anchorId = mine.length ? mine[0].id : focusId;
  for (var i = 0; anchorId !== null && i < all.length; i++) {
    if (all[i].id !== anchorId) continue;
    var anchor = watched.filter(function (e) { return sameWatched(e, playlistId, 'episode', all[i].id); })[0] || null;
    return finished(anchor) && i + 1 < all.length ? all[i + 1] : all[i];
  }
  return all[0];
}

// ---- words ----

/** 5400 s as "1 h 30 min"; under an hour, "42 min". */
export function formatLength(seconds: number): string {
  var minutes = Math.floor((seconds + 30) / 60);
  return minutes >= 60 ? Math.floor(minutes / 60) + ' h ' + minutes % 60 + ' min' : minutes + ' min';
}

/** A place in a film: "1:02:05", or "12:34" under an hour. */
export function formatClock(ms: number): string {
  var total = Math.floor(Math.max(0, ms) / 1000);
  function two(n: number): string { return (n < 10 ? '0' : '') + n; }
  var h = Math.floor(total / 3600);
  var m = Math.floor(total / 60) % 60;
  return h > 0 ? h + ':' + two(m) + ':' + two(total % 60) : m + ':' + two(total % 60);
}

/** "2008  ·  ★ 7.4". */
export function yearAndRating(item: { year: number | null; rating: number | null }): string | null {
  var parts: string[] = [];
  if (item.year !== null) parts.push(String(item.year));
  if (item.rating !== null) parts.push('★ ' + item.rating.toFixed(1));
  return parts.length ? parts.join('  ·  ') : null;
}
