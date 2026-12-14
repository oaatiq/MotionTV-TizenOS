// http(s) addresses, read and written the way FluxTV's OkHttp HttpUrl does it, so that an account's
// addresses come out byte for byte as on Android. Written by hand rather than with the URL class:
// Chromium 47 (2017 TVs) has one, but its edge cases differ from today's, and Node runs the tests.

export interface HttpUrl {
  scheme: string;
  /** Lower case; an IPv6 address keeps its brackets. */
  host: string;
  /** Empty for the scheme's default port. */
  port: string;
  /** Decoded path segments: "/a/b/" is ["a", "b", ""], "/" is [""]. */
  segments: string[];
  /** The query as written, without its "?"; null for none. */
  query: string | null;
}

var ADDRESS = /^([A-Za-z][A-Za-z0-9+.\-]*):\/\/([^\/?#]*)([^?#]*)(\?[^#]*)?(#.*)?$/;
var HOST = /^(\[[0-9A-Fa-f:.]+\]|[^\s\/?#@\[\]<>"{}|\\^`:]+)$/;

/** [text] as an http or https address; null for anything else. */
export function parseHttpUrl(text: string): HttpUrl | null {
  var m = ADDRESS.exec(text);
  if (!m) return null;
  var scheme = m[1].toLowerCase();
  if (scheme !== 'http' && scheme !== 'https') return null;
  var authority = m[2];
  var at = authority.lastIndexOf('@');
  if (at >= 0) authority = authority.substring(at + 1);
  var host = authority;
  var port = '';
  if (authority.charAt(0) === '[') {
    var close = authority.indexOf(']');
    if (close < 0) return null;
    host = authority.substring(0, close + 1);
    var rest = authority.substring(close + 1);
    if (rest) {
      if (rest.charAt(0) !== ':') return null;
      port = rest.substring(1);
    }
  } else {
    var colon = authority.lastIndexOf(':');
    if (colon >= 0) {
      host = authority.substring(0, colon);
      port = authority.substring(colon + 1);
    }
  }
  if (!host || !HOST.test(host)) return null;
  if (port && (!/^\d{1,5}$/.test(port) || Number(port) > 65535 || Number(port) < 1)) return null;
  if ((scheme === 'http' && port === '80') || (scheme === 'https' && port === '443')) port = '';
  var path = m[3] || '/';
  var raw = path.substring(1).split('/');
  var segments: string[] = [];
  for (var i = 0; i < raw.length; i++) segments.push(percentDecode(raw[i], false));
  return { scheme: scheme, host: host.toLowerCase(), port: port, segments: segments, query: m[4] ? m[4].substring(1) : null };
}

/** The first value of query parameter [name], decoded ("+" is a space); null when it is not there. */
export function queryParameter(url: HttpUrl, name: string): string | null {
  if (url.query === null) return null;
  var pairs = url.query.split('&');
  for (var i = 0; i < pairs.length; i++) {
    var eq = pairs[i].indexOf('=');
    var key = percentDecode(eq < 0 ? pairs[i] : pairs[i].substring(0, eq), true);
    if (key === name) return eq < 0 ? null : percentDecode(pairs[i].substring(eq + 1), true);
  }
  return null;
}

/** scheme://host[:port] */
export function origin(url: HttpUrl): string {
  return url.scheme + '://' + url.host + (url.port ? ':' + url.port : '');
}

/** The address with [segments] as its path and no query. */
export function withPath(url: HttpUrl, segments: string[]): string {
  var encoded: string[] = [];
  for (var i = 0; i < segments.length; i++) encoded.push(encodePathSegment(segments[i]));
  return origin(url) + '/' + encoded.join('/');
}

// OkHttp's encode sets: what addPathSegment and addQueryParameter percent-encode. Anything below
// a space, DEL, anything past ASCII and "%" itself are encoded too.
var PATH_SEGMENT_ENCODE = ' "<>^`{}|/\\?#';
var QUERY_COMPONENT_ENCODE = ' !"#$&\'(),/:;<=>?@[]\\^`{|}~+';

export function encodePathSegment(s: string): string {
  return encodeWith(s, PATH_SEGMENT_ENCODE);
}

export function encodeQueryComponent(s: string): string {
  return encodeWith(s, QUERY_COMPONENT_ENCODE);
}

function encodeWith(s: string, set: string): string {
  var out = '';
  for (var i = 0; i < s.length; i++) {
    var c = s.charAt(i);
    var code = s.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff && i + 1 < s.length) {
      out += utf8Escape(s.substring(i, i + 2));
      i++;
    } else if (code < 0x20 || code >= 0x7f || c === '%' || set.indexOf(c) >= 0) {
      out += utf8Escape(c);
    } else {
      out += c;
    }
  }
  return out;
}

function utf8Escape(c: string): string {
  if (c.length === 1 && c.charCodeAt(0) < 0x80) {
    var hex = c.charCodeAt(0).toString(16).toUpperCase();
    return '%' + (hex.length < 2 ? '0' + hex : hex);
  }
  try {
    return encodeURIComponent(c).toUpperCase();
  } catch (e) {
    return '%3F'; // a lone surrogate: OkHttp writes "?"
  }
}

/** "%XX" as UTF-8 bytes; with [plusIsSpace], "+" as a space. A broken escape stays as written. */
export function percentDecode(s: string, plusIsSpace: boolean): string {
  if (s.indexOf('%') < 0 && (!plusIsSpace || s.indexOf('+') < 0)) return s;
  var out = '';
  var bytes: number[] = [];
  for (var i = 0; i < s.length; i++) {
    var c = s.charAt(i);
    if (c === '%' && i + 2 < s.length && isHex(s.charAt(i + 1)) && isHex(s.charAt(i + 2))) {
      bytes.push(parseInt(s.substring(i + 1, i + 3), 16));
      i += 2;
      continue;
    }
    if (bytes.length) {
      out += utf8Decode(bytes);
      bytes = [];
    }
    out += plusIsSpace && c === '+' ? ' ' : c;
  }
  if (bytes.length) out += utf8Decode(bytes);
  return out;
}

function isHex(c: string): boolean {
  return /^[0-9A-Fa-f]$/.test(c);
}

/** UTF-8 bytes as text; a malformed byte becomes U+FFFD (Java can fold a broken sequence into one). */
export function utf8Decode(bytes: number[]): string {
  var out = '';
  var i = 0;
  while (i < bytes.length) {
    var b = bytes[i];
    var need = b < 0x80 ? 0 : b >= 0xc2 && b < 0xe0 ? 1 : b >= 0xe0 && b < 0xf0 ? 2 : b >= 0xf0 && b < 0xf5 ? 3 : -1;
    if (need < 0) {
      out += '�';
      i++;
      continue;
    }
    var cp = need === 0 ? b : need === 1 ? b & 0x1f : need === 2 ? b & 0x0f : b & 0x07;
    var ok = i + need < bytes.length;
    for (var k = 1; ok && k <= need; k++) {
      var next = bytes[i + k];
      if ((next & 0xc0) !== 0x80) ok = false;
      else cp = (cp << 6) | (next & 0x3f);
    }
    if (!ok || (need === 2 && cp < 0x800) || (need === 3 && (cp < 0x10000 || cp > 0x10ffff)) || (cp >= 0xd800 && cp <= 0xdfff)) {
      out += '�';
      i++;
      continue;
    }
    if (cp >= 0x10000) {
      cp -= 0x10000;
      out += String.fromCharCode(0xd800 + (cp >> 10), 0xdc00 + (cp & 0x3ff));
    } else {
      out += String.fromCharCode(cp);
    }
    i += need + 1;
  }
  return out;
}
