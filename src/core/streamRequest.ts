// Port of FluxTV's StreamRequest.kt and the header helpers of HttpClient.kt: the address a channel is
// opened at, and the headers its playlist asks to send with it. Playlists made for Kodi add headers
// after a "|" (http://host/live.m3u8|User-Agent=VLC%2F3.0&Referer=http%3A%2F%2Fhost%2F).
//
// What the TV can actually send is a separate question (AVPlay has a USER_AGENT streaming property
// and no documented Referer one); this module only says what the playlist asks for, as on Android.

import { M3uEntry } from './m3u';
import { utf8Decode } from './url';

export var DEFAULT_USER_AGENT = 'MotionTV/1.0';

export interface StreamRequest {
  address: string;
  userAgent: string;
  /** In the order they were first named; "Referer" under that spelling. */
  headers: { [name: string]: string };
}

/** The address proper: the part before a "|". */
export function streamAddress(url: string): string {
  var bar = url.indexOf('|');
  return (bar < 0 ? url : url.substring(0, bar)).trim();
}

/** A value HTTP can carry: printable ASCII and tabs only, trimmed. */
export function headerValue(value: string): string {
  var out = '';
  for (var i = 0; i < value.length; i++) {
    var c = value.charAt(i);
    var code = value.charCodeAt(i);
    if (c === '\t' || (code >= 0x20 && code <= 0x7e)) out += c;
  }
  return out.trim();
}

/** Whether [name] can be an HTTP header name. */
export function isHeaderName(name: string): boolean {
  if (name === '') return false;
  for (var i = 0; i < name.length; i++) {
    var code = name.charCodeAt(i);
    if (code < 0x21 || code > 0x7e || '"(),/:;<=>?@[\\]{}'.indexOf(name.charAt(i)) >= 0) return false;
  }
  return true;
}

/** Kodi's decoding: "%XX" is a byte (UTF-8), "+" a space, a broken escape stays as written. */
export function kodiDecode(s: string): string {
  if (s.indexOf('%') < 0 && s.indexOf('+') < 0) return s;
  var out = '';
  var bytes: number[] = [];
  var i = 0;
  while (i < s.length) {
    var hi = s.charAt(i) === '%' && i + 2 < s.length ? hexDigit(s.charAt(i + 1)) : -1;
    var lo = hi >= 0 ? hexDigit(s.charAt(i + 2)) : -1;
    if (lo >= 0) {
      bytes.push(hi * 16 + lo);
      i += 3;
    } else {
      if (bytes.length) {
        out += utf8Decode(bytes);
        bytes = [];
      }
      out += s.charAt(i) === '+' ? ' ' : s.charAt(i);
      i++;
    }
  }
  if (bytes.length) out += utf8Decode(bytes);
  return out;
}

function hexDigit(c: string): number {
  var v = '0123456789abcdef'.indexOf(c.toLowerCase());
  return c.length === 1 ? v : -1;
}

/**
 * The request for [entry]: User-Agent and Referer from the "|" options first, then from the
 * playlist's #EXTVLCOPT lines, and the User-Agent last from [defaultUserAgent]. A header HTTP cannot
 * carry is left out rather than failing the channel.
 */
export function streamRequestFor(entry: M3uEntry, defaultUserAgent: string): StreamRequest {
  var fromPlaylist = entry.userAgent !== null ? headerValue(entry.userAgent) : '';
  var userAgent = fromPlaylist !== '' ? fromPlaylist : defaultUserAgent;
  var headers: { [name: string]: string } = {};
  var referer = entry.referer !== null ? headerValue(entry.referer) : '';
  if (referer !== '') headers['Referer'] = referer;
  var bar = entry.url.indexOf('|');
  var options = bar < 0 ? '' : entry.url.substring(bar + 1);
  var pairs = options.split('&');
  for (var i = 0; i < pairs.length; i++) {
    var eq = pairs[i].indexOf('=');
    var name = kodiDecode(eq < 0 ? pairs[i] : pairs[i].substring(0, eq)).trim();
    var value = headerValue(kodiDecode(eq < 0 ? '' : pairs[i].substring(eq + 1)));
    if (!isHeaderName(name) || value === '') continue;
    var lower = name.toLowerCase();
    if (lower === 'user-agent') userAgent = value;
    else if (lower === 'referer' || lower === 'referrer') headers['Referer'] = value;
    else headers[name] = value;
  }
  return { address: streamAddress(entry.url), userAgent: userAgent, headers: headers };
}
