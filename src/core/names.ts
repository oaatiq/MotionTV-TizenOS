// Channels' and categories' names as Android MotionTV shows them (ui/easymode/ShownNames.kt,
// SharedStart.kt, data/xtream/LanguageTags.kt): the label a provider puts before a name ("MA" of
// "|MA| 2M", "ARAB" of "ARAB| ROTANA") on a small badge, names written all in capitals in ordinary
// ones ("POP MASRAHIYAT" reads "Pop Masrahiyat"), and, under a category's own name, the start its
// channels' names all share with it left out ("|FR| DISNEYPLUS EVENTS 01" is "01").
//
// Where it cannot be the same:
// - Kotlin asks Java's character classes and Android's ICU patterns; Chromium 47 has neither \p{..}
//   nor Unicode script data, so letters, digits and marks come from the tables of chars.ts and the
//   Latin script from the table below (Java 21's): exact for ASCII and Latin, close for the rest.
// - Android names a country or a language by its code through Java's locale data (PlaceNames); the
//   TV's browser has no Intl.DisplayNames before Chromium 81, so the names come from a table made
//   from Java's locale data (placeNames.ts, tools/placenames). The device's own language, which
//   Android adds to its nine, is left out.

import { inRanges, MARKS, isLetter, isLetterOrNumber, codePoints, fromCodePoint } from './chars';
import { COUNTRIES, LANGUAGES, THREE } from './placeNames';

/** A name split at the label before it: [tag] as written ("AR-4K"), or null; [rest] the name after it. */
export interface TaggedName { tag: string | null; rest: string; }

/** A name as shown: the provider's label for a badge, or null, and the name after it. */
export interface ShownName { badge: string | null; text: string; }

// ---- characters, as Kotlin's Char tells them (UTF-16 units) ----

/** Code points of the Latin script (Character.UnicodeScript.LATIN) from U+0080 up, in the BMP. */
var LATIN = [
  0xaa, 0xaa, 0xba, 0xba, 0xc0, 0xd6, 0xd8, 0xf6, 0xf8, 0x2b8, 0x2e0, 0x2e4, 0x1d00, 0x1d25, 0x1d2c, 0x1d5c,
  0x1d62, 0x1d65, 0x1d6b, 0x1d77, 0x1d79, 0x1dbe, 0x1e00, 0x1eff, 0x2071, 0x2071, 0x207f, 0x207f, 0x2090, 0x209c,
  0x212a, 0x212b, 0x2132, 0x2132, 0x214e, 0x214e, 0x2160, 0x2188, 0x2c60, 0x2c7f, 0xa722, 0xa787, 0xa78b, 0xa7ca,
  0xa7d0, 0xa7d1, 0xa7d3, 0xa7d3, 0xa7d5, 0xa7d9, 0xa7f2, 0xa7ff, 0xab30, 0xab5a, 0xab5c, 0xab64, 0xab66, 0xab69,
  0xfb00, 0xfb06, 0xff21, 0xff3a, 0xff41, 0xff5a
];

/** Latin letters Java takes for small ones that have no capital to tell them by (ĸ, ª, IPA letters). */
var LATIN_LOWER_UNCASED = [
  0xaa, 0xaa, 0xba, 0xba, 0x138, 0x138, 0x18d, 0x18d, 0x19b, 0x19b, 0x1aa, 0x1ab, 0x1ba, 0x1ba, 0x1be, 0x1be,
  0x221, 0x221, 0x234, 0x239, 0x255, 0x255, 0x258, 0x258, 0x25a, 0x25a, 0x25d, 0x25f, 0x262, 0x262, 0x264, 0x264,
  0x267, 0x267, 0x26d, 0x26e, 0x270, 0x270, 0x273, 0x274, 0x276, 0x27c, 0x27e, 0x27f, 0x281, 0x281, 0x284, 0x286,
  0x28d, 0x291, 0x293, 0x293, 0x295, 0x29c, 0x29f, 0x2b8, 0x2e0, 0x2e4, 0x1d00, 0x1d25, 0x1d2c, 0x1d5c,
  0x1d62, 0x1d65, 0x1d6b, 0x1d77, 0x1d7a, 0x1d7c, 0x1d7e, 0x1d8d, 0x1d8f, 0x1dbe, 0x1e9c, 0x1e9d, 0x1e9f, 0x1e9f,
  0x2071, 0x2071, 0x207f, 0x207f, 0x2090, 0x209c, 0x2c71, 0x2c71, 0x2c74, 0x2c74, 0x2c77, 0x2c7d, 0xa730, 0xa731,
  0xa770, 0xa778, 0xa78e, 0xa78e, 0xa795, 0xa795, 0xa7af, 0xa7af, 0xa7d3, 0xa7d3, 0xa7d5, 0xa7d5, 0xa7f2, 0xa7f4,
  0xa7f8, 0xa7fa, 0xab30, 0xab52, 0xab54, 0xab5a, 0xab5c, 0xab64, 0xab66, 0xab69
];

/** Decimal digits (Character.isDigit) from U+0080 up. */
var DIGITS = [
  0x660, 0x669, 0x6f0, 0x6f9, 0x7c0, 0x7c9, 0x966, 0x96f, 0x9e6, 0x9ef, 0xa66, 0xa6f, 0xae6, 0xaef, 0xb66, 0xb6f,
  0xbe6, 0xbef, 0xc66, 0xc6f, 0xce6, 0xcef, 0xd66, 0xd6f, 0xde6, 0xdef, 0xe50, 0xe59, 0xed0, 0xed9, 0xf20, 0xf29,
  0x1040, 0x1049, 0x1090, 0x1099, 0x17e0, 0x17e9, 0x1810, 0x1819, 0x1946, 0x194f, 0x19d0, 0x19d9, 0x1a80, 0x1a89,
  0x1a90, 0x1a99, 0x1b50, 0x1b59, 0x1bb0, 0x1bb9, 0x1c40, 0x1c49, 0x1c50, 0x1c59, 0xa620, 0xa629, 0xa8d0, 0xa8d9,
  0xa900, 0xa909, 0xa9d0, 0xa9d9, 0xa9f0, 0xa9f9, 0xaa50, 0xaa59, 0xabf0, 0xabf9, 0xff10, 0xff19
];

/** Spaces past ASCII that Kotlin's isWhitespace takes (Java's isWhitespace or isSpaceChar). */
var WIDE_SPACES = [0xa0, 0xa0, 0x1680, 0x1680, 0x2000, 0x200a, 0x2028, 0x2029, 0x202f, 0x202f, 0x205f, 0x205f, 0x3000, 0x3000];

function isSurrogate(c: number): boolean { return c >= 0xd800 && c <= 0xdfff; }

/** Kotlin's Char.isWhitespace. */
function isWhite(c: number): boolean {
  if (c < 0x80) return c === 0x20 || (c >= 0x09 && c <= 0x0d) || (c >= 0x1c && c <= 0x1f);
  return inRanges(c, WIDE_SPACES);
}

function isLetterChar(c: number): boolean { return !isSurrogate(c) && isLetter(c); }

function isDigitChar(c: number): boolean {
  if (c < 0x80) return c >= 0x30 && c <= 0x39;
  return inRanges(c, DIGITS);
}

/** Kotlin's Char.isLetterOrDigit. */
function isLetterOrDigitChar(c: number): boolean { return isLetterChar(c) || isDigitChar(c); }

function isLatin(c: number): boolean {
  if (c < 0x80) return (c >= 0x41 && c <= 0x5a) || (c >= 0x61 && c <= 0x7a);
  return inRanges(c, LATIN);
}

/** A small Latin letter, as Java's isLowerCase tells it. */
function isLatinLower(c: number): boolean {
  if (c < 0x80) return c >= 0x61 && c <= 0x7a;
  if (!inRanges(c, LATIN)) return false;
  var s = String.fromCharCode(c);
  return (s.toUpperCase() !== s && s.toLowerCase() === s) || inRanges(c, LATIN_LOWER_UNCASED);
}

/** Kotlin's lowercaseChar: one character for one ("İ" is "i", not "i" and a dot). */
function lowerChar(s: string): string {
  var l = s.toLowerCase();
  return l.length === 1 ? l : l.charAt(0);
}

/** Kotlin's uppercaseChar: "ß" stays "ß" rather than becoming "SS". */
function upperChar(s: string): string {
  var u = s.toUpperCase();
  return u.length === 1 ? u : s;
}

function anyOf(s: string, test: (c: number) => boolean): boolean {
  for (var i = 0; i < s.length; i++) if (test(s.charCodeAt(i))) return true;
  return false;
}

/** Kotlin's trim(): white space at both ends, as isWhitespace tells it. */
function trimmed(s: string): string {
  var a = 0;
  var b = s.length;
  while (a < b && isWhite(s.charCodeAt(a))) a++;
  while (b > a && isWhite(s.charCodeAt(b - 1))) b--;
  return s.substring(a, b);
}

// ---- the provider's label (LanguageTags, ProviderTag) ----

// Android's patterns run on ICU, whose \s is Unicode's white space: JavaScript's, and U+0085.
var BARS = /^[\s\u0085]*\|[\s\u0085]*([^|]{1,12}?)[\s\u0085]*\|[\s\u0085]*([\s\S]*)$/;
var BRACKETS = /^[\s\u0085]*\[[\s\u0085]*([^\]]{1,12}?)[\s\u0085]*\][\s\u0085]*([\s\S]*)$/;
var BAR = /^[\s\u0085]*([A-Z]{2,6}(?:-[A-Z0-9]{1,4})?)[\s\u0085]*\|[\s\u0085]*([\s\S]*)$/;
var COLON = /^[\s\u0085]*([A-Z]{2,3})[\s\u0085]*:[\s\u0085]*([\s\S]*)$/;
var REGIONS: { [code: string]: boolean } = {};
['ARAB', 'ARABIC', 'MULTI', 'LATAM', 'LATINO', 'EXYU', 'ASIA', 'AFRICA', 'INDIA', 'KURD'].forEach(function (r) { REGIONS[r] = true; });

/** The first character of [text] that is not a space, or '' (LanguageTags.firstNonSpace). */
function firstNonSpace(text: string): string {
  for (var i = 0; i < text.length; i++) {
    var c = text.charCodeAt(i);
    if (!isWhite(c) && c !== 0x85) return text.charAt(i);
  }
  return '';
}

/** A label between bars or brackets, as films' and series' names have it (LanguageTags.split). */
export function splitLanguageTag(name: string): TaggedName {
  var first = firstNonSpace(name);
  var m = first === '|' ? BARS.exec(name) : first === '[' ? BRACKETS.exec(name) : null;
  if (!m) return { tag: null, rest: trimmed(name) };
  var tag = trimmed(m[1]);
  var rest = trimmed(m[2]);
  if (!anyOf(tag, isLetterChar) || !anyOf(rest, isLetterOrDigitChar)) return { tag: null, rest: trimmed(name) };
  return { tag: tag, rest: rest };
}

/**
 * The label before a live channel's or a category's name (ProviderTag.split): one between bars or
 * brackets, or a code followed by a bar or a colon with no sign before it ("FR| TF1", "ARAB| ROTANA",
 * "AR: BEIN SPORTS 1"). "Love | Death" and "SPORTS | EVENTS" stay whole.
 */
export function splitProviderTag(name: string): TaggedName {
  var labelled = splitLanguageTag(name);
  if (labelled.tag !== null) return labelled;
  var first = firstNonSpace(name);
  if (!(first >= 'A' && first <= 'Z')) return labelled;
  var bar = name.indexOf('|') >= 0 ? BAR.exec(name) : null;
  if (bar) {
    var tag = bar[1];
    var dash = tag.indexOf('-');
    var code = dash >= 0 ? tag.substring(0, dash) : tag;
    if (code.length <= 3 || REGIONS[code]) return taggedName(name, tag, bar[2]);
  }
  var colon = name.indexOf(':') >= 0 ? COLON.exec(name) : null;
  if (!colon) return labelled;
  return taggedName(name, colon[1], colon[2]);
}

function taggedName(name: string, tag: string, rest: string): TaggedName {
  var r = trimmed(rest);
  return anyOf(r, isLetterOrDigitChar) ? { tag: tag, rest: r } : { tag: null, rest: trimmed(name) };
}

// ---- capitals (tidyCapitals) ----

/** Words kept in capitals however they look: brands, codes and initials with a vowel in them. */
var KEEP: { [word: string]: boolean } = {};
['HBO', 'OCS', 'AMC', 'ITV', 'ESPN', 'AXN', 'OSN', 'RAI', 'ART', 'TVE', 'TVA', 'RTP', 'RTS', 'ABC',
  'DAZN', 'UFC', 'WWE', 'NBA', 'LBCI', 'OTV', 'DMC', 'NTV', 'ATV', 'USA', 'UK', 'US', 'UAE', 'KSA',
  'EU', 'AD', 'VIP', 'UHD', 'HEVC', 'HDR', 'SAT', 'II', 'III', 'IV', 'VOD', 'PPV', 'TOD'].forEach(function (w) { KEEP[w] = true; });

/** Brands written in their own capitals. */
var OWN_CAPITALS: { [word: string]: string } = { BEIN: 'beIN', IPTV: 'IPTV' };

var VOWELS = 'AEIOUYÀÁÂÄÃÅÈÉÊËÌÍÎÏÒÓÔÖÕÙÚÛÜÝ';

function isWordPart(c: number): boolean { return isLetterOrDigitChar(c) || c === 0x27 || c === 0x2019 || c === 0x2d; }

/**
 * [text] in ordinary capitals when the provider wrote it all in capitals, as Android's tidyCapitals:
 * a name with a small Latin letter, or with no Latin word of four letters or more, stays as it is;
 * in one it changes, initials and codes stay (a word with a digit, without a vowel, or in [KEEP]).
 */
export function tidyCapitals(text: string): string {
  if (!anyOf(text, function (c) { return isLatin(c) && isLetterChar(c); })) return text;
  if (anyOf(text, isLatinLower)) return text;
  var run = 0;
  var hasLongWord = false;
  for (var i = 0; i < text.length && !hasLongWord; i++) {
    var c = text.charCodeAt(i);
    if (isLetterChar(c) && isLatin(c)) { if (++run >= 4) hasLongWord = true; } else run = 0;
  }
  if (!hasLongWord) return text;
  var out = '';
  var at = 0;
  while (at < text.length) {
    if (!isWordPart(text.charCodeAt(at))) {
      out += text.charAt(at++);
      continue;
    }
    var end = at;
    while (end < text.length && isWordPart(text.charCodeAt(end))) end++;
    out += tidyWord(text.substring(at, end));
    at = end;
  }
  return out;
}

function tidyWord(word: string): string {
  if (Object.prototype.hasOwnProperty.call(OWN_CAPITALS, word)) return OWN_CAPITALS[word];
  if (anyOf(word, isDigitChar) || KEEP[word]) return word;
  if (anyOf(word, function (c) { return !isLatin(c) && isLetterChar(c); })) return word;
  var vowel = false;
  for (var i = 0; i < word.length && !vowel; i++) if (VOWELS.indexOf(upperChar(word.charAt(i))) >= 0) vowel = true;
  if (!vowel) return word;
  // "L'EQUIPE" and "AL-AOULA": each part after a sign begins with a capital.
  var out = '';
  var start = true;
  for (var k = 0; k < word.length; k++) {
    var ch = word.charAt(k);
    if (isLetterChar(word.charCodeAt(k))) {
      out += start ? ch : lowerChar(ch);
      start = false;
    } else {
      out += ch;
      start = ch === '-' || ch === '\'' || ch === '’';
    }
  }
  return out;
}

// ---- words (foldedWords) ----

function nfd(s: string): string {
  var normalize = (s as any).normalize;
  return typeof normalize === 'function' ? normalize.call(s, 'NFD') : s;
}

function isAsciiWordChar(c: number): boolean {
  return (c >= 0x61 && c <= 0x7a) || (c >= 0x41 && c <= 0x5a) || (c >= 0x30 && c <= 0x39);
}

/** The words of [text], in lower case and without accents, so that "Séries" is "series". */
export function foldedWords(text: string): string[] {
  var words: string[] = [];
  if (anyOf(text, function (c) { return c >= 0x80; })) {
    var cps = codePoints(nfd(text));
    var kept = '';
    for (var i = 0; i < cps.length; i++) if (!inRanges(cps[i], MARKS)) kept += fromCodePoint(cps[i]);
    var lower = codePoints(kept.toLowerCase());
    var word = '';
    for (var j = 0; j <= lower.length; j++) {
      if (j < lower.length && isLetterOrNumber(lower[j])) word += fromCodePoint(lower[j]);
      else if (word) { words.push(word); word = ''; }
    }
    return words;
  }
  var start = -1;
  for (var k = 0; k <= text.length; k++) {
    var inWord = k < text.length && isAsciiWordChar(text.charCodeAt(k));
    if (inWord && start < 0) start = k;
    if (!inWord && start >= 0) {
      words.push(text.substring(start, k).toLowerCase());
      start = -1;
    }
  }
  return words;
}

/** One word as [foldedWords] gives it (SharedStart.foldWord). */
function foldWord(word: string): string {
  if (!anyOf(word, function (c) { return c >= 0x80; })) return word.toLowerCase();
  var cps = codePoints(nfd(word));
  var kept = '';
  for (var i = 0; i < cps.length; i++) if (!inRanges(cps[i], MARKS)) kept += fromCodePoint(cps[i]);
  return kept.toLowerCase();
}

// ---- codes of countries and languages (codeSaid, PlaceNames) ----

/** The longest code of a language or a country ("FR", "ESP") that stands for a longer word of the heading. */
var MAX_CODE = 3;

var placeNamesKnown: { [code: string]: string[][] } = {};

/** The names a [table] has for [code] ("code:name|name;"), each as its words. */
function tableNames(table: string, code: string, into: string[][]): void {
  var at = table.lastIndexOf(code + ':', 0) === 0 ? 0 : table.indexOf(';' + code + ':');
  if (at < 0) return;
  if (at > 0) at++;
  var from = at + code.length + 1;
  var end = table.indexOf(';', from);
  var names = table.substring(from, end < 0 ? table.length : end).split('|');
  for (var i = 0; i < names.length; i++) if (names[i]) into.push(names[i].split(' '));
}

/** The names of the countries and languages [code] (folded, 2 or 3 letters) stands for. */
function placeNamesOf(code: string): string[][] {
  if (Object.prototype.hasOwnProperty.call(placeNamesKnown, code)) return placeNamesKnown[code];
  var names: string[][] = [];
  if (/^[a-z]{2,3}$/.test(code)) {
    if (code.length === 2) {
      tableNames(COUNTRIES, code, names);
      tableNames(LANGUAGES, code, names);
    } else {
      for (var i = 0; i + 5 <= THREE.length; i += 5) {
        if (THREE.substring(i, i + 3) === code) { tableNames(COUNTRIES, THREE.substring(i + 3, i + 5), names); break; }
      }
    }
  }
  // An unknown code is named by itself, which says nothing new.
  names = names.filter(function (n) { return !(n.length === 1 && n[0] === code); });
  placeNamesKnown[code] = names;
  return names;
}

/**
 * Whether [word] (folded) is said by [headingWords]: it is one of them, or a code of two or three
 * letters one of them begins with ("AR" of "ARAB"), or the code of a country or a language one of
 * whose names is among them ("MA" under "MOROCCO", "MAROC" or "المغرب").
 */
export function codeSaid(word: string, headingWords: string[]): boolean {
  for (var i = 0; i < headingWords.length; i++) {
    var h = headingWords[i];
    if (h === word || (word.length >= 2 && word.length <= MAX_CODE && h.lastIndexOf(word, 0) === 0)) return true;
  }
  if (word.length < 2 || word.length > 3) return false;
  var names = placeNamesOf(word);
  for (var n = 0; n < names.length; n++) {
    var all = names[n].length > 0;
    for (var w = 0; w < names[n].length && all; w++) if (headingWords.indexOf(names[n][w]) < 0) all = false;
    if (all) return true;
  }
  return false;
}

// ---- the start a category's names share (withoutSharedStart) ----

var SEPARATORS = '|:-–—·•/';

function isSeparator(c: number): boolean { return isWhite(c) || SEPARATORS.indexOf(String.fromCharCode(c)) >= 0; }

/** A letter, a digit or a mark on one: what foldedWords keeps together as a word. */
function isWordChar(c: number): boolean {
  if (c < 0x80) return isAsciiWordChar(c);
  if (isSurrogate(c)) return false;
  return isLetterOrNumber(c) || inRanges(c, MARKS);
}

interface Cut { end: number; words: string; }

/** The places [name] can be cut after words [headingWords] all say, shortest first. */
function saidStarts(name: string, headingWords: string[]): Cut[] {
  var cuts: Cut[] = [];
  var said = '';
  var i = 0;
  var n = name.length;
  while (i < n) {
    while (i < n && !isWordChar(name.charCodeAt(i))) i++;
    if (i >= n) break;
    var start = i;
    while (i < n && isWordChar(name.charCodeAt(i))) i++;
    var word = foldWord(name.substring(start, i));
    if (!codeSaid(word, headingWords)) break;
    said += (said ? ' ' : '') + word;
    var j = i;
    while (j < n && !isSeparator(name.charCodeAt(j)) && !isWordChar(name.charCodeAt(j))) j++;
    if (j < n && isSeparator(name.charCodeAt(j))) cuts.push({ end: j, words: said });
  }
  return cuts;
}

/**
 * The names a category's channel list shows: without the start more than half of them share, when
 * the category's own name, at the top of the list, already says it (SharedStart.withoutSharedStart).
 * Only whole words go, with the sign after them; a name that would be left without a letter or a
 * digit, or that starts otherwise, stays whole. Nothing goes for fewer than two names or without a
 * heading. Returns [names] itself when nothing goes.
 */
export function withoutSharedStart(names: string[], heading: string | null): string[] {
  if (!heading || !trimmed(heading) || names.length < 2) return names;
  var headingWords = foldedWords(heading);
  if (!headingWords.length) return names;
  var cuts = names.map(function (name) { return saidStarts(name, headingWords); });
  var counts: { [words: string]: number } = {};
  for (var a = 0; a < cuts.length; a++) {
    for (var b = 0; b < cuts[a].length; b++) {
      var w = cuts[a][b].words;
      counts[w] = (Object.prototype.hasOwnProperty.call(counts, w) ? counts[w] : 0) + 1;
    }
  }
  var half = Math.floor(names.length / 2);
  var shared: { [words: string]: boolean } = {};
  var any = false;
  for (var k in counts) if (Object.prototype.hasOwnProperty.call(counts, k) && counts[k] > half) { shared[k] = true; any = true; }
  if (!any) return names;
  var changed = false;
  var result = names.map(function (name, i) {
    var list = cuts[i];
    for (var c = list.length - 1; c >= 0; c--) {
      if (!shared[list[c].words]) continue;
      var r = name.substring(list[c].end);
      var s = 0;
      while (s < r.length && isSeparator(r.charCodeAt(s))) s++;
      r = r.substring(s);
      if (anyOf(r, isLetterOrDigitChar)) { changed = true; return r; }
    }
    return name;
  });
  return changed ? result : names;
}

// ---- one row at a time (NameShower) ----

/**
 * How the names under one [heading] (a category's name; null for Favorites, All channels and a
 * search) are shown: the label on a badge, gone when the heading already says it ("MA" under
 * "ARAB| MOROCCO"; "AR-4K" under a heading that says "AR" keeps "4K"); capitals tidied when [tidy].
 */
export class NameShower {
  private headingWords: string[];

  constructor(heading: string | null, private tidy: boolean) {
    this.headingWords = heading ? foldedWords(heading) : [];
  }

  show(name: string): ShownName {
    var tagged = splitProviderTag(name);
    var badge: string | null = null;
    if (tagged.tag !== null) {
      var parts = foldedWords(tagged.tag);
      var unsaid = parts.length && this.headingWords.length && codeSaid(parts[0], this.headingWords) ? parts.slice(1) : parts;
      badge = unsaid.length ? unsaid.join(' ').toUpperCase() : null;
    }
    return { badge: badge, text: this.tidy ? tidyCapitals(tagged.rest) : tagged.rest };
  }
}
