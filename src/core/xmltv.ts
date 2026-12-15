// The programme guide (XMLTV) as Android MotionTV reads and looks it up: XmltvParser and Guide
// (data/guide). Only what the banner shows is kept: the programmes of the playlist's channels from
// three hours ago to a day and a half ahead, titles only.
//
// Android reads the guide with the platform's relaxed pull parser. Here a reader takes the text as it
// arrives, a piece at a time ([XmltvReader.feed]), so that a guide of hundreds of megabytes is never in
// memory whole, and the TV can go on answering the remote between pieces. It reads what XMLTV uses
// (elements, attributes, text, entities, comments, CDATA) and skips the rest; a guide that breaks off
// keeps what was read before, as Android's does. Where it cannot be the same:
//
// - A document whose first element is not <tv>, or that has text before it (an error page, JSON), is
//   "broken off" with nothing read: Android's relaxed parser may read such a page as XML that holds
//   no guide; either way Settings says the link sent no programme guide.
// - Chromium 47 has no \p{L}, \p{N} or \p{Mn} in its regular expressions, so normalizeName tells
//   letters, numbers and marks apart with the tables below: exact for ASCII, and close for the
//   scripts channel names use (Latin, Greek, Cyrillic, Arabic, Hebrew, Thai, CJK); not for every
//   mark of every script.

export interface Programme {
  /** Start, end (ms since 1970) and title; short names, as Android's cache keeps them. */
  s: number;
  e: number;
  t: string;
}

/** What a channel shows now and next; either can be missing (a gap in the guide, or its end). */
export interface NowNext {
  now: Programme | null;
  next: Programme | null;
}

/** One channel of a guide that the playlist has: the keys it is found by, and its programmes. */
export interface GuideChannel {
  keys: string[];
  programmes: Programme[];
}

export interface XmltvResult {
  channels: GuideChannel[];
  /** The guide ended early in an error (or was not one): what was read before is kept. */
  brokenOff: boolean;
}

/** What the guide needs of a playlist channel (an M3U entry has all of it). */
export interface GuideEntry {
  name: string;
  tvgId: string | null;
  tvgName: string | null;
  guideShiftMin: number | null;
}

/** A set of keys: key → true. */
export type KeySet = { [key: string]: boolean };

/** Enough for a few thousand channels over a day and a half; a guide with more stops there. */
export var MAX_PROGRAMMES = 250000;

var HOUR_MS = 3600000;
var UNKNOWN_END = -Infinity;

// ---- letters, numbers and marks ----

/** Ranges (pairs lo, hi) of code points from U+0080 up that are neither a letter nor a number. */
var NOT_LETTER_OR_NUMBER = [
  0x80, 0xa9, 0xab, 0xb1, 0xb4, 0xb4, 0xb6, 0xb8, 0xbb, 0xbb, 0xbf, 0xbf, 0xd7, 0xd7, 0xf7, 0xf7,
  0x2c2, 0x2c5, 0x2d2, 0x2df, 0x2e5, 0x2eb, 0x2ed, 0x2ed, 0x2ef, 0x36f,
  0x375, 0x375, 0x37e, 0x37e, 0x384, 0x385, 0x387, 0x387, 0x3f6, 0x3f6, 0x482, 0x489,
  0x55a, 0x55f, 0x589, 0x58f, 0x591, 0x5c7, 0x5f3, 0x5f4, 0x600, 0x61f, 0x64b, 0x65f, 0x66a, 0x66d,
  0x670, 0x670, 0x6d4, 0x6d4, 0x6d6, 0x6e4, 0x6e7, 0x6ed, 0x6fd, 0x6fe, 0x700, 0x70f,
  0x900, 0x903, 0x93a, 0x93c, 0x93e, 0x94f, 0x951, 0x957, 0x962, 0x965,
  0xe31, 0xe31, 0xe34, 0xe3a, 0xe3f, 0xe3f, 0xe47, 0xe4f, 0xe5a, 0xe5b,
  0x1ab0, 0x1aff, 0x1dc0, 0x1dff, 0x2000, 0x206f, 0x20a0, 0x214f, 0x2190, 0x245f, 0x249c, 0x24e9,
  0x2500, 0x2775, 0x2794, 0x2bff, 0x2e00, 0x3004, 0x3008, 0x3020, 0x302a, 0x3030, 0x3036, 0x3037,
  0x303d, 0x303f, 0x3099, 0x309c, 0x30a0, 0x30a0, 0x30fb, 0x30fb, 0x3200, 0x33ff, 0xa490, 0xa4cf,
  0xa700, 0xa716, 0xa720, 0xa721, 0xa789, 0xa78a, 0xd800, 0xf8ff, 0xfd3e, 0xfd3f, 0xfdfc, 0xfdfd,
  0xfe00, 0xfe6f, 0xfeff, 0xff0f, 0xff1a, 0xff20, 0xff3b, 0xff40, 0xff5b, 0xff65, 0xffe0, 0xffff,
  0x1f000, 0x1f0ff, 0x1f10d, 0x1faff, 0xe0000, 0xe01ef, 0xf0000, 0x10ffff
];

/** Ranges of numbers from U+0080 up: digits of other scripts, superscripts, number forms. */
var NUMBERS = [
  0xb2, 0xb3, 0xb9, 0xb9, 0xbc, 0xbe, 0x660, 0x669, 0x6f0, 0x6f9, 0x7c0, 0x7c9, 0x966, 0x96f,
  0x9e6, 0x9ef, 0xa66, 0xa6f, 0xae6, 0xaef, 0xb66, 0xb6f, 0xbe6, 0xbf2, 0xc66, 0xc6f, 0xce6, 0xcef,
  0xd66, 0xd78, 0xe50, 0xe59, 0xed0, 0xed9, 0xf20, 0xf33, 0x1040, 0x1049, 0x17e0, 0x17e9, 0x1810, 0x1819,
  0x2070, 0x2070, 0x2074, 0x2079, 0x2080, 0x2089, 0x2150, 0x2189, 0x2460, 0x249b, 0x24ea, 0x24ff,
  0x2776, 0x2793, 0x3007, 0x3007, 0x3021, 0x3029, 0x3038, 0x303a, 0xff10, 0xff19, 0x1d7ce, 0x1d7ff
];

/** Ranges of non-spacing marks (\p{Mn}) that accents and vowel signs are written with. */
var MARKS = [
  0x300, 0x36f, 0x483, 0x487, 0x591, 0x5bd, 0x5bf, 0x5bf, 0x5c1, 0x5c2, 0x5c4, 0x5c5, 0x5c7, 0x5c7,
  0x610, 0x61a, 0x64b, 0x65f, 0x670, 0x670, 0x6d6, 0x6dc, 0x6df, 0x6e4, 0x6e7, 0x6e8, 0x6ea, 0x6ed,
  0x900, 0x902, 0x93a, 0x93a, 0x93c, 0x93c, 0x941, 0x948, 0x94d, 0x94d, 0x951, 0x957, 0x962, 0x963,
  0xe31, 0xe31, 0xe34, 0xe3a, 0xe47, 0xe4e, 0x1ab0, 0x1abd, 0x1dc0, 0x1dff, 0x20d0, 0x20dc, 0x20e1, 0x20e1,
  0x20e5, 0x20f0, 0x302a, 0x302d, 0x3099, 0x309a, 0xfe00, 0xfe0f, 0xfe20, 0xfe2f, 0xe0100, 0xe01ef
];

function inRanges(cp: number, ranges: number[]): boolean {
  var lo = 0;
  var hi = ranges.length / 2 - 1;
  while (lo <= hi) {
    var mid = (lo + hi) >> 1;
    if (cp < ranges[mid * 2]) hi = mid - 1;
    else if (cp > ranges[mid * 2 + 1]) lo = mid + 1;
    else return true;
  }
  return false;
}

function isLetterOrNumber(cp: number): boolean {
  if (cp < 0x80) return (cp >= 0x30 && cp <= 0x39) || (cp >= 0x41 && cp <= 0x5a) || (cp >= 0x61 && cp <= 0x7a);
  return !inRanges(cp, NOT_LETTER_OR_NUMBER);
}

function isLetter(cp: number): boolean {
  if (cp < 0x80) return (cp >= 0x41 && cp <= 0x5a) || (cp >= 0x61 && cp <= 0x7a);
  return isLetterOrNumber(cp) && !inRanges(cp, NUMBERS);
}

/** Java's \s: ASCII white space only. */
function isSpace(cp: number): boolean {
  return cp === 0x20 || (cp >= 0x09 && cp <= 0x0d);
}

function codePoints(s: string): number[] {
  var out: number[] = [];
  for (var i = 0; i < s.length; i++) {
    var c = s.charCodeAt(i);
    if (c >= 0xd800 && c < 0xdc00 && i + 1 < s.length) {
      var d = s.charCodeAt(i + 1);
      if (d >= 0xdc00 && d < 0xe000) {
        out.push(0x10000 + ((c - 0xd800) << 10) + (d - 0xdc00));
        i++;
        continue;
      }
    }
    out.push(c);
  }
  return out;
}

function fromCodePoint(cp: number): string {
  if (cp < 0x10000) return String.fromCharCode(cp);
  cp -= 0x10000;
  return String.fromCharCode(0xd800 + (cp >> 10), 0xdc00 + (cp & 0x3ff));
}

function textOf(cps: number[], from: number, to: number): string {
  var out = '';
  for (var i = from; i < to; i++) out += fromCodePoint(cps[i]);
  return out;
}

// ---- keys ----

/** Words that only say which version of a channel this is, and that guides leave out. */
var VERSION_WORDS: KeySet = {};
['hd', 'fhd', 'uhd', 'sd', '4k', '8k', 'hq', 'lq', 'hevc', 'h264', 'h265', '1080p', '1080i', '720p', '576p', '480p',
  '50fps', '60fps', 'backup', 'raw'].forEach(function (w) { VERSION_WORDS[w] = true; });

/** "FR: TF1 HD" or "AR | MBC 1 (backup)": anything in brackets. */
var BRACKETS = /[(\[{][^)\]}]*[)\]}]/g;

function nfkd(s: string): string {
  var normalize = (s as any).normalize;
  if (typeof normalize !== 'function') return s;
  try {
    return normalize.call(s, 'NFKD');
  } catch (e) {
    return s;
  }
}

/** "FR - TF1", "|FR| TF1", "FR• TF1": two or three letters set off by a sign, not only a space (TAG_PREFIX). */
function dropTagPrefix(cps: number[]): number[] {
  var n = cps.length;
  var i = 0;
  while (i < n && !isLetterOrNumber(cps[i])) i++;
  var k = i;
  while (k < n && isLetter(cps[k])) k++;
  if (k - i < 2 || k - i > 3) return cps;
  var j = k;
  while (j < n && isSpace(cps[j])) j++;
  var m = j;
  while (m < n && !isLetterOrNumber(cps[m]) && !isSpace(cps[m])) m++;
  if (m === j) return cps;
  while (m < n && isSpace(cps[m])) m++;
  return cps.slice(m);
}

/** "FR: TF1", "AR | MBC 1": the country before the name (COUNTRY_PREFIX). */
function dropCountryPrefix(cps: number[]): number[] {
  var n = cps.length;
  var k = 0;
  while (k < n && isLetter(cps[k])) k++;
  if (k < 2 || k > 3) return cps;
  var j = k;
  while (j < n && isSpace(cps[j])) j++;
  if (j >= n || (cps[j] !== 0x3a && cps[j] !== 0x7c)) return cps;
  j++;
  while (j < n && isSpace(cps[j])) j++;
  return cps.slice(j);
}

/**
 * A channel name as both the playlist and the guide can be expected to have it: lower case,
 * without accents, the country prefix, bracketed notes, version words, spaces or punctuation.
 * "FR: TF1 HD", "TF1 (backup)" and "tf1" are all "tf1"; decorated letters ("ᴴᴰ") count as the
 * plain ones. With [dropTag], any short tag set off in front goes too (see [nameKeys]).
 */
export function normalizeName(name: string, dropTag?: boolean): string | null {
  var all = codePoints(nfkd(name).toLowerCase());
  var cps: number[] = [];
  for (var i = 0; i < all.length; i++) if (!inRanges(all[i], MARKS)) cps.push(all[i]);
  if (dropTag) cps = dropTagPrefix(cps);
  cps = dropCountryPrefix(cps);
  var s = codePoints(textOf(cps, 0, cps.length).replace(BRACKETS, ' '));
  var words: string[] = [];
  var start = -1;
  for (i = 0; i <= s.length; i++) {
    var inWord = i < s.length && (isLetterOrNumber(s[i]) || s[i] === 0x2b);
    if (inWord && start < 0) start = i;
    if (!inWord && start >= 0) {
      var word = textOf(s, start, i);
      if (!VERSION_WORDS[word]) words.push(word);
      start = -1;
    }
  }
  var joined = words.join('');
  return joined ? joined : null;
}

/**
 * The keys of a tvg-id: the id itself, then the channel it names without its feed ("AlAoula.ma@SD").
 * The exact id comes first, so "2MMonde.ma" finds 2M Monde and never its feed an hour late.
 */
export function idKeys(tvgId: string): string[] {
  var id = tvgId.trim().toLowerCase();
  if (!id) return [];
  var at = id.indexOf('@');
  var channel = (at >= 0 ? id.substring(0, at) : id).trim();
  return channel ? ['i:' + id, 'b:' + channel] : ['i:' + id];
}

/**
 * The keys of a channel name: the whole name, then the name without a tag in front of it ("FR - TF1"),
 * when it has one; none for a name with nothing to match on.
 */
export function nameKeys(name: string): string[] {
  var whole = normalizeName(name);
  var untagged = normalizeName(name, true);
  if (whole === null) return untagged !== null ? ['n:' + untagged] : [];
  if (untagged === null || untagged === whole) return ['n:' + whole];
  return ['n:' + whole, 'n:' + untagged];
}

function distinct(list: string[]): string[] {
  var seen: KeySet = {};
  var out: string[] = [];
  for (var i = 0; i < list.length; i++) {
    if (seen[list[i]]) continue;
    seen[list[i]] = true;
    out.push(list[i]);
  }
  return out;
}

function idKeysOf(c: GuideEntry): string[] {
  return c.tvgId ? idKeys(c.tvgId) : [];
}

/** The name keys of a playlist channel, most trusted first: whole names before untagged ones. */
function nameKeysOf(c: GuideEntry): string[] {
  var own = nameKeys(c.name);
  if (!c.tvgName) return own;
  var other = nameKeys(c.tvgName);
  return distinct(own.slice(0, 1).concat(other.slice(0, 1), own.slice(1), other.slice(1)));
}

/** The keys a playlist channel can be found under, for the guide to keep its programmes (Guide.keysOf). */
export function keysOf(c: GuideEntry): string[] {
  return idKeysOf(c).concat(nameKeysOf(c));
}

/** The keys of all of [channels], for [XmltvReader]. */
export function wantedKeys(channels: GuideEntry[]): KeySet {
  var wanted: KeySet = {};
  for (var i = 0; i < channels.length; i++) {
    var keys = keysOf(channels[i]);
    for (var k = 0; k < keys.length; k++) wanted[keys[k]] = true;
  }
  return wanted;
}

// ---- times and text ----

/** Days from 1970-01-01 to the given date of the proleptic Gregorian calendar. */
function daysFromCivil(year: number, month: number, day: number): number {
  var y = month <= 2 ? year - 1 : year;
  var era = ((y >= 0 ? y : y - 399) / 400) | 0;
  var yearOfEra = y - era * 400;
  var dayOfYear = (((153 * (month + (month > 2 ? -3 : 9)) + 2) / 5) | 0) + day - 1;
  var dayOfEra = yearOfEra * 365 + ((yearOfEra / 4) | 0) - ((yearOfEra / 100) | 0) + dayOfYear;
  return era * 146097 + dayOfEra - 719468;
}

function intOrNull(s: string): number | null {
  return /^[+-]?[0-9]+$/.test(s) ? parseInt(s, 10) : null;
}

/**
 * An XMLTV time, "20261027203000 +0100", in milliseconds since 1970. The seconds, and the offset
 * from UTC, can be missing: without an offset the time is taken as UTC, as the format says.
 */
export function parseTime(value: string | null): number | null {
  if (value === null || value === undefined) return null;
  var s = value.trim();
  if (s.length < 12) return null;
  function digits(from: number, count: number): number | null {
    var n = 0;
    for (var i = from; i < from + count; i++) {
      if (i >= s.length) return null;
      var c = s.charCodeAt(i);
      if (c < 0x30 || c > 0x39) return null;
      n = n * 10 + (c - 0x30);
    }
    return n;
  }
  var year = digits(0, 4);
  var month = digits(4, 2);
  var day = digits(6, 2);
  var hour = digits(8, 2);
  var minute = digits(10, 2);
  if (year === null || month === null || month < 1 || month > 12 || day === null || day < 1 || day > 31) return null;
  if (hour === null || hour > 23 || minute === null || minute > 59) return null;
  var second = digits(12, 2);
  if (second !== null && second > 60) second = null;
  var rest = s.substring(second !== null ? 14 : 12).trim();
  // Some guides add fractions of a second.
  if (rest.charAt(0) === '.') rest = rest.replace(/^[.0-9]+/, '').trim();
  var offsetMinutes: number;
  if (rest === '' || rest === 'Z' || rest === 'UTC' || rest === 'GMT') offsetMinutes = 0;
  else if ((rest.charAt(0) === '+' || rest.charAt(0) === '-') && rest.length >= 5) {
    var hh = intOrNull(rest.substring(1, 3));
    var mm = intOrNull(rest.substring(rest.length - 2));
    if (hh === null || mm === null) return null;
    offsetMinutes = (hh * 60 + mm) * (rest.charAt(0) === '-' ? -1 : 1);
  } else return null;
  var days = daysFromCivil(year, month, day);
  var seconds = ((days * 24 + hour) * 60 + minute) * 60 + (second || 0) - offsetMinutes * 60;
  return seconds * 1000;
}

var ENTITY = /&(#[0-9]{1,7}|#[xX][0-9a-fA-F]{1,6}|[a-zA-Z][a-zA-Z0-9]{1,7});/g;
var WHITESPACE = /\s+/g;

/** The HTML names a guide may use for a letter or sign, where XML only knows five. */
var NAMED: { [name: string]: string } = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', laquo: '«', raquo: '»',
  hellip: '…', ndash: '–', mdash: '—', euro: '€', deg: '°', middot: '·',
  bull: '•', copy: '©', reg: '®', iexcl: '¡', iquest: '¿', szlig: 'ß',
  yuml: 'ÿ', Yuml: 'Ÿ'
};
(function () {
  // Accented letters, in both cases: "eacute" is é, "Eacute" É.
  var letters: { [name: string]: string } = {
    agrave: 'à', aacute: 'á', acirc: 'â', atilde: 'ã', auml: 'ä', aring: 'å', aelig: 'æ', ccedil: 'ç',
    egrave: 'è', eacute: 'é', ecirc: 'ê', euml: 'ë', igrave: 'ì', iacute: 'í', icirc: 'î', iuml: 'ï',
    ntilde: 'ñ', ograve: 'ò', oacute: 'ó', ocirc: 'ô', otilde: 'õ', ouml: 'ö', oslash: 'ø', oelig: 'œ',
    ugrave: 'ù', uacute: 'ú', ucirc: 'û', uuml: 'ü', yacute: 'ý', eth: 'ð', thorn: 'þ'
  };
  for (var name in letters) {
    NAMED[name] = letters[name];
    NAMED[name.charAt(0).toUpperCase() + name.substring(1)] = letters[name].toUpperCase();
  }
})();

function decodeEntity(body: string): string | null {
  if (body.charAt(0) !== '#') return Object.prototype.hasOwnProperty.call(NAMED, body) ? NAMED[body] : null;
  var hex = body.length > 1 && (body.charAt(1) === 'x' || body.charAt(1) === 'X');
  var code = hex ? parseInt(body.substring(2), 16) : parseInt(body.substring(1), 10);
  // No control characters, nor halves of a pair, nor what is past the last code point.
  if (isNaN(code) || code < 0x20 || (code >= 0xd800 && code <= 0xdfff) || code > 0x10ffff) return null;
  return fromCodePoint(code);
}

/** One pass over [s]'s entities, as the parser makes; one it does not know stays as it is. */
function decoded(s: string): string {
  if (s.indexOf('&') < 0) return s;
  return s.replace(ENTITY, function (whole: string, body: string) {
    var d = decodeEntity(body);
    return d === null ? whole : d;
  });
}

/**
 * A title as the banner can show it: on one line, without runs of spaces, and with the letters a
 * guide wrote as HTML entities twice over ("&amp;eacute;") as the letters themselves.
 */
export function cleanTitle(raw: string): string | null {
  var s = raw;
  for (var pass = 0; pass < 2 && s.indexOf('&') >= 0; pass++) s = decoded(s);
  s = s.replace(WHITESPACE, ' ').trim();
  return s ? s : null;
}

/**
 * [s] in a string of its own. A piece of a long text is kept by V8 as a view of the whole text: a
 * title kept from each piece of the guide would keep every piece in memory.
 */
function own(s: string): string {
  return (s + ' ').slice(0, -1);
}

/** The encoding an XML declaration at the start of [head] names, lower case; null for none. */
export function declaredEncoding(head: string): string | null {
  var m = /^\s*<\?xml[^>]*encoding\s*=\s*["']([^"']+)["']/.exec(head);
  return m ? m[1].toLowerCase() : null;
}

// ---- the reader ----

var NONE = 0;
var CHANNEL = 1;
var PROGRAMME = 2;
var SKIP = 3;

/** Markup left open at the end of a piece waits for the next; past this much, the guide is not XML. */
var MAX_PENDING = 1024 * 1024;

var ATTRIBUTE = /([^\s=]+)\s*=\s*("([^"]*)"|'([^']*)')/g;

function attributes(text: string): { [name: string]: string } {
  var out: { [name: string]: string } = {};
  ATTRIBUTE.lastIndex = 0;
  var m: RegExpExecArray | null;
  while ((m = ATTRIBUTE.exec(text)) !== null) {
    var v = m[3] !== undefined ? m[3] : m[4];
    out[m[1]] = own(decoded(v));
  }
  return out;
}

/** Where the tag starting after [from] ends ('>' outside quotes), or -1 when it does not in [s]. */
function tagEnd(s: string, from: number): number {
  var quote = 0;
  for (var i = from; i < s.length; i++) {
    var c = s.charCodeAt(i);
    if (quote) {
      if (c === quote) quote = 0;
    } else if (c === 0x22 || c === 0x27) {
      quote = c;
    } else if (c === 0x3e) {
      return i;
    }
  }
  return -1;
}

interface Pending {
  s: number;
  e: number;
  t: string;
  /** The order read, so that of two programmes starting together the first stays (a stable sort). */
  o: number;
}

/**
 * Reads an XMLTV guide as it arrives (XmltvParser.parse): [feed] each piece of text, then [end].
 * [wanted]: the keys of the playlist's channels ([wantedKeys]); [language]: the TV's ("fr"), for a
 * programme with titles in several languages.
 */
export class XmltvReader {
  private pending = '';
  private stopped = false;
  private broken = false;
  private sawRoot = false;
  private depth = 0;
  private mode = NONE;
  private modeDepth = 0;
  private collecting = false;
  private parts: string[] = [];
  private lang: string | null = null;
  private channelId: string | null = null;
  private names: string[] = [];
  private programmeId = '';
  private start: number | null = null;
  private stop: number | null = null;
  private first: string | null = null;
  private inLanguage: string | null = null;
  /** By the guide's own channel id ('#' + id): the keys of each channel the playlist has. */
  private kept: { [id: string]: string[] } = {};
  private programmes: { [id: string]: Pending[] } = {};
  private titles: { [title: string]: string } = {};
  private total = 0;
  private language: string;

  constructor(private wanted: KeySet, private fromMs: number, private toMs: number, language: string) {
    this.language = (language || '').toLowerCase();
  }

  /** Programmes kept so far. */
  count(): number {
    return this.total;
  }

  /** Reads [text], the next piece of the guide; false once the reader has stopped (broken off). */
  feed(text: string): boolean {
    if (this.stopped) return false;
    var s = this.pending ? this.pending + text : text;
    this.pending = '';
    var n = s.length;
    var i = 0;
    while (i < n && !this.stopped) {
      if (this.mode === SKIP) {
        // Programmes of channels the playlist does not have are most of a guide: jump to their end.
        var close = s.indexOf('</programme', i);
        if (close < 0) {
          this.pending = s.substring(Math.max(i, n - 11));
          return true;
        }
        var closeEnd = s.indexOf('>', close);
        if (closeEnd < 0) {
          this.pending = s.substring(close);
          return true;
        }
        this.mode = NONE;
        this.depth = this.modeDepth - 1;
        i = closeEnd + 1;
        continue;
      }
      var lt = s.indexOf('<', i);
      var textEnd = lt < 0 ? n : lt;
      if (textEnd > i) this.text(s, i, textEnd);
      if (lt < 0) return true;
      if (n - lt < 9 && s.indexOf('>', lt) < 0) {
        this.pending = s.substring(lt);
        return this.checkPending();
      }
      var next = this.markup(s, lt);
      if (next < 0) {
        this.pending = s.substring(lt);
        return this.checkPending();
      }
      i = next;
    }
    return !this.stopped;
  }

  /** The guide has ended: what was read. */
  end(): XmltvResult {
    if (!this.stopped && (this.pending.replace(/\s+/g, '') || this.depth > 0 || !this.sawRoot)) this.broken = true;
    this.stopped = true;
    var channels: GuideChannel[] = [];
    for (var id in this.programmes) {
      var keys = this.kept[id];
      if (!keys) continue;
      var tidied = tidy(this.programmes[id], this.fromMs);
      if (tidied.length) channels.push({ keys: keys, programmes: tidied });
    }
    this.programmes = {};
    this.titles = {};
    return { channels: channels, brokenOff: this.broken };
  }

  private breakOff(): void {
    this.broken = true;
    this.stopped = true;
  }

  private checkPending(): boolean {
    if (this.pending.length > MAX_PENDING) this.breakOff();
    return !this.stopped;
  }

  private text(s: string, from: number, to: number): void {
    if (this.collecting) {
      this.parts.push(s.substring(from, to));
    } else if (!this.sawRoot) {
      // Only white space (and a byte order mark) may come before the first element.
      for (var k = from; k < to; k++) {
        var c = s.charCodeAt(k);
        if (!(c === 0x20 || c === 0x09 || c === 0x0a || c === 0x0d || c === 0xfeff)) {
          this.breakOff();
          return;
        }
      }
    }
  }

  /** Reads the markup at [lt]; where reading goes on, or -1 when it does not end in [s]. */
  private markup(s: string, lt: number): number {
    var c1 = s.charAt(lt + 1);
    var end: number;
    if (c1 === '!') {
      if (s.substr(lt, 4) === '<!--') {
        end = s.indexOf('-->', lt + 4);
        return end < 0 ? -1 : end + 3;
      }
      if (s.substr(lt, 9) === '<![CDATA[') {
        end = s.indexOf(']]>', lt + 9);
        if (end < 0) return -1;
        // As text whose entities the parser has already read.
        if (this.collecting) this.parts.push(s.substring(lt + 9, end).replace(/&/g, '&amp;'));
        return end + 3;
      }
      // A DOCTYPE, with an internal subset in brackets perhaps.
      var gt = s.indexOf('>', lt);
      var bracket = s.indexOf('[', lt);
      if (bracket >= 0 && (gt < 0 || bracket < gt)) {
        end = s.indexOf(']', bracket);
        if (end < 0) return -1;
        gt = s.indexOf('>', end);
      }
      return gt < 0 ? -1 : gt + 1;
    }
    if (c1 === '?') {
      end = s.indexOf('?>', lt + 2);
      return end < 0 ? -1 : end + 2;
    }
    end = tagEnd(s, lt + 1);
    if (end < 0) return -1;
    if (c1 === '/') {
      this.endTag();
    } else {
      var body = s.substring(lt + 1, end);
      var selfClosing = body.charAt(body.length - 1) === '/';
      if (selfClosing) body = body.substring(0, body.length - 1);
      var space = body.search(/[\s]/);
      var name = space < 0 ? body : body.substring(0, space);
      this.startTag(name, space < 0 ? '' : body.substring(space), selfClosing);
      if (selfClosing && !this.stopped) this.endTag();
    }
    return end + 1;
  }

  private startTag(name: string, attrs: string, selfClosing: boolean): void {
    if (!this.sawRoot) {
      this.sawRoot = true;
      if (name !== 'tv') {
        this.breakOff();
        return;
      }
    }
    // A title or channel name with an element inside it: Android's nextText() stops there.
    if (this.collecting) {
      this.breakOff();
      return;
    }
    this.depth++;
    if (this.mode === NONE) {
      if (name === 'channel') {
        this.mode = CHANNEL;
        this.modeDepth = this.depth;
        var id = attributes(attrs)['id'];
        this.channelId = id !== undefined ? id : null;
        this.names = [];
      } else if (name === 'programme') {
        var a = attributes(attrs);
        var channel = a['channel'];
        // A guide that lists its programmes before (or without) its channels can still be matched on the id.
        if (channel !== undefined && !this.kept['#' + channel]) {
          var keys = idKeys(channel);
          if (this.anyWanted(keys)) this.kept['#' + channel] = keys;
        }
        if (channel === undefined || !this.kept['#' + channel] || this.total >= MAX_PROGRAMMES) {
          if (!selfClosing) {
            this.mode = SKIP;
            this.modeDepth = this.depth;
          }
          return;
        }
        this.mode = PROGRAMME;
        this.modeDepth = this.depth;
        this.programmeId = '#' + channel;
        this.start = parseTime(a['start'] !== undefined ? a['start'] : null);
        this.stop = parseTime(a['stop'] !== undefined ? a['stop'] : null);
        this.first = null;
        this.inLanguage = null;
      }
    } else if (this.depth === this.modeDepth + 1) {
      if (this.mode === CHANNEL && name === 'display-name') {
        this.collecting = true;
        this.parts = [];
      } else if (this.mode === PROGRAMME && name === 'title') {
        this.collecting = true;
        this.parts = [];
        var lang = attributes(attrs)['lang'];
        this.lang = lang !== undefined ? lang : null;
      }
    }
  }

  private endTag(): void {
    if (this.collecting) {
      this.collecting = false;
      var raw = decoded(this.parts.join(''));
      this.parts = [];
      if (this.mode === CHANNEL) {
        var name = raw.trim();
        if (name) this.names.push(own(name));
      } else {
        var title = cleanTitle(raw);
        if (title !== null) {
          if (this.first === null) this.first = title;
          if (this.inLanguage === null && this.lang !== null && this.lang.toLowerCase().indexOf(this.language) === 0) this.inLanguage = title;
        }
      }
    }
    if (this.mode !== NONE && this.depth === this.modeDepth) {
      if (this.mode === CHANNEL) this.endChannel();
      else if (this.mode === PROGRAMME) this.endProgramme();
      this.mode = NONE;
    }
    if (this.depth > 0) this.depth--;
  }

  private anyWanted(keys: string[]): boolean {
    for (var i = 0; i < keys.length; i++) if (this.wanted[keys[i]]) return true;
    return false;
  }

  private endChannel(): void {
    var id = this.channelId;
    if (id === null || !id.trim()) return;
    var keys = idKeys(id);
    for (var i = 0; i < this.names.length; i++) keys = keys.concat(nameKeys(this.names[i]));
    keys = distinct(keys);
    if (this.anyWanted(keys)) this.kept['#' + id] = keys;
  }

  private endProgramme(): void {
    var title = this.inLanguage !== null ? this.inLanguage : this.first;
    var start = this.start;
    var stop = this.stop;
    if (start === null || title === null || start >= this.toMs || (stop !== null && stop <= this.fromMs)) return;
    var shared = this.titles[title];
    if (shared === undefined) {
      shared = own(title);
      this.titles[shared] = shared;
    }
    var list = this.programmes[this.programmeId];
    if (!list) list = this.programmes[this.programmeId] = [];
    list.push({ s: start, e: stop !== null ? stop : UNKNOWN_END, t: shared, o: this.total });
    this.total++;
  }
}

/** A programme with no end runs to the next one's start, or two hours; repeats are dropped. */
function tidy(list: Pending[], fromMs: number): Programme[] {
  list.sort(function (a, b) { return a.s - b.s || a.o - b.o; });
  var out: Programme[] = [];
  for (var i = 0; i < list.length; i++) {
    var p = list[i];
    if (out.length && out[out.length - 1].s === p.s) continue;
    var end = p.e;
    if (end === UNKNOWN_END) {
      var following = i + 1 < list.length ? list[i + 1].s : null;
      end = following !== null && following > p.s ? following : p.s + 2 * HOUR_MS;
    }
    if (end > fromMs) out.push({ s: p.s, e: end, t: p.t });
  }
  return out;
}

/** The whole of [text] read at once (tests, small guides). */
export function parseXmltv(text: string, wanted: KeySet, fromMs: number, toMs: number, language: string): XmltvResult {
  var reader = new XmltvReader(wanted, fromMs, toMs, language);
  reader.feed(text);
  return reader.end();
}

// ---- the guide ----

/** The most channels [Guide] remembers the programmes of. */
var MAX_REMEMBERED = 50000;

function entryKey(c: GuideEntry): string {
  return (c.tvgId || '') + '\u0001' + c.name + '\u0001' + (c.tvgName || '');
}

/**
 * The programme guide of the playlist in use, cut down to its channels and to the hours around now
 * (Guide.kt). Each channel's programmes are filed under every key it can be found by; a playlist
 * entry is looked up by its own tvg-id first, then by its name and tvg-name. [sources] and
 * [playlistId] say what it was made for, so that a changed link or another playlist loads it again.
 */
export class Guide {
  private found: { [key: string]: Programme[] | null } = {};
  private foundCount = 0;
  private covered: GuideEntry[] | null = null;

  constructor(
    private byKey: { [key: string]: Programme[] },
    public updatedAtMs: number,
    public sources: string[],
    public playlistId: string | null,
    /** How many of the guide's channels are this playlist's. */
    public channelCount: number,
    private wanted: KeySet
  ) {}

  /**
   * Whether the guide was cut down for every channel of [channels]: one the playlist has gained since
   * was left out of it. Worked out once for the same list.
   */
  covers(channels: GuideEntry[]): boolean {
    if (channels === this.covered) return true;
    for (var i = 0; i < channels.length; i++) {
      var keys = keysOf(channels[i]);
      for (var k = 0; k < keys.length; k++) if (!this.wanted[keys[k]]) return false;
    }
    this.covered = channels;
    return true;
  }

  /** The guide was just cut down for [channels], so it covers them. */
  madeFor(channels: GuideEntry[]): void {
    this.covered = channels;
  }

  programmesFor(c: GuideEntry): Programme[] | null {
    var key = entryKey(c);
    if (Object.prototype.hasOwnProperty.call(this.found, key)) return this.found[key];
    var list = this.lookUp(c);
    // Bounded, for a playlist larger than anyone scrolls through: it starts again.
    if (this.foundCount >= MAX_REMEMBERED) {
      this.found = {};
      this.foundCount = 0;
    }
    this.found[key] = list;
    this.foundCount++;
    return list;
  }

  private lookUp(c: GuideEntry): Programme[] | null {
    var keys = keysOf(c);
    for (var i = 0; i < keys.length; i++) {
      if (Object.prototype.hasOwnProperty.call(this.byKey, keys[i])) return this.byKey[keys[i]];
    }
    return null;
  }

  /**
   * The programme on [c] at [nowMs] and the one after it, or null when the guide has neither. A
   * channel whose playlist moves the guide's times (tvg-shift) gets them moved.
   */
  nowAndNext(c: GuideEntry, nowMs: number): NowNext | null {
    var list = this.programmesFor(c);
    if (!list) return null;
    var shift = (c.guideShiftMin || 0) * 60000;
    var at = nowMs - shift;
    // The last programme that has started by now.
    var lo = 0;
    var hi = list.length - 1;
    var started = -1;
    while (lo <= hi) {
      var mid = (lo + hi) >>> 1;
      if (list[mid].s <= at) {
        started = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    var now = started >= 0 && list[started].e > at ? list[started] : null;
    var next = started + 1 < list.length ? list[started + 1] : null;
    if (!now && !next) return null;
    return { now: shifted(now, shift), next: shifted(next, shift) };
  }
}

function shifted(p: Programme | null, byMs: number): Programme | null {
  if (!p || !byMs) return p;
  return { s: p.s + byMs, e: p.e + byMs, t: p.t };
}

export var EMPTY_GUIDE = new Guide({}, 0, [], null, 0, {});

/** The guide of [channels] (the first channel to have a key keeps it), as GuideRepository.guideOf. */
export function guideOf(channels: GuideChannel[], updatedAtMs: number, sources: string[], playlistId: string | null, wanted: KeySet): Guide {
  var byKey: { [key: string]: Programme[] } = {};
  for (var i = 0; i < channels.length; i++) {
    var keys = channels[i].keys;
    for (var k = 0; k < keys.length; k++) {
      if (!Object.prototype.hasOwnProperty.call(byKey, keys[k])) byKey[keys[k]] = channels[i].programmes;
    }
  }
  return new Guide(byKey, updatedAtMs, sources, playlistId, channels.length, wanted);
}
