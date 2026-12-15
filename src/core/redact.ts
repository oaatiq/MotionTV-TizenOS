// Keeps IPTV credentials out of everything this app writes: the diagnostic log, the results it
// exports, and the screen (so that a photo of the TV can be shared). Applied when a record is made,
// so nothing unredacted is ever stored.
//
// An Xtream account's user name and password travel in three places: the query of player_api.php
// and get.php (?username=..&password=..), the path of every stream (/live/user/password/id.ts), and
// sometimes the address's user part (http://user:password@host/). Other providers use tokens in the
// query. Host names are kept: they say which provider a result is about, and are not a secret.

var SECRET_PARAMS = [
  'username', 'user', 'uname', 'login', 'u',
  'password', 'pass', 'passwd', 'pwd', 'p',
  'token', 'access_token', 'auth', 'key', 'apikey', 'api_key',
  'signature', 'sig', 'hash', 'session', 'sessionid', 'sid'
];

var STREAM_KINDS = 'live|movie|series|timeshift|hls|play';

var secrets: string[] = [];

/**
 * Values to blank wherever they appear: the configured user name, password and M3U link (whose path
 * can itself be a token). Only those of four characters or more, so that a short password does not
 * blank every number in a timing.
 */
export function setSecrets(values: string[]): void {
  setSecretGroup('settings', values);
}

/** The values each part of the app has given, by part: Setup's provider, the saved playlists. */
var groups: { [name: string]: string[] } = {};

/** Replaces the values [name] gave with [values]; every group's values are blanked. */
export function setSecretGroup(name: string, values: string[]): void {
  groups[name] = values.slice();
  secrets = [];
  for (var g in groups) {
    if (!Object.prototype.hasOwnProperty.call(groups, g)) continue;
    for (var i = 0; i < groups[g].length; i++) {
      var v = groups[g][i];
      if (v && v.length >= 4 && secrets.indexOf(v) < 0) secrets.push(v);
    }
  }
  // Longest first, so that a password containing the user name is blanked whole.
  secrets.sort(function (a, b) { return b.length - a.length; });
}

/**
 * A provider's address as records keep it: the origin and the last path segment only. Providers
 * put tokens in paths and queries under any name, so a provider's address is never kept whole.
 */
export function safeTarget(url: string): string {
  var m = /^([A-Za-z][A-Za-z0-9+.\-]*:\/\/)(?:[^\/?#@]*@)?([^\/?#]*)([^?#]*)(\?[^#]*)?/.exec(url);
  if (!m) return '[not an address]';
  var path = m[3] || '';
  var last = path.substring(path.lastIndexOf('/') + 1);
  var hidden = path.split('/').length > 2;
  return m[1] + m[2] + (hidden ? '/…/' : '/') + last + (m[4] ? '?…' : '');
}

/** [text] with every credential it may carry replaced by "***". */
export function redact(text: string): string {
  if (!text) return text;
  var out = text;
  for (var i = 0; i < secrets.length; i++) {
    out = out.split(secrets[i]).join('***');
    var encoded = encodeURIComponent(secrets[i]);
    if (encoded !== secrets[i]) out = out.split(encoded).join('***');
  }
  // http://user:password@host
  out = out.replace(/(\b[A-Za-z][A-Za-z0-9+.\-]*:\/\/)[^\/?#@\s]+@/g, '$1***@');
  // ?username=..&password=..&token=..
  out = out.replace(/([?&;])([A-Za-z_][A-Za-z0-9_.\-]*)=([^&#\s"'|]*)/g, function (all: string, sep: string, name: string, value: string) {
    return SECRET_PARAMS.indexOf(name.toLowerCase()) >= 0 && value ? sep + name + '=***' : all;
  });
  // /live/user/password/123.ts and the other kinds of stream
  out = out.replace(new RegExp('/(' + STREAM_KINDS + ')/[^/?#\\s"\']+/[^/?#\\s"\']+/', 'gi'), '/$1/***/***/');
  // http://host:port/user/password/123 (the short live address some panels also answer)
  out = out.replace(/(:\/\/[^\/\s"']+)\/[^\/?#\s"']+\/[^\/?#\s"']+\/(\d+(?:\.[A-Za-z0-9]{1,5})?)(?=$|[?#\s"'|])/g, '$1/***/***/$2');
  // Authorization and cookie headers in a header dump
  out = out.replace(/^((?:proxy-)?authorization|cookie|set-cookie):[^\r\n]*/gim, '$1: ***');
  return out;
}

/** A copy of [value] with every string in it redacted, however deep. */
export function redactDeep<T>(value: T): T {
  return walk(value) as T;
}

function walk(value: any): any {
  if (typeof value === 'string') return redact(value);
  if (value === null || typeof value !== 'object') return value;
  if (Object.prototype.toString.call(value) === '[object Array]') {
    var list: any[] = [];
    for (var i = 0; i < value.length; i++) list.push(walk(value[i]));
    return list;
  }
  var copy: any = {};
  for (var key in value) {
    if (Object.prototype.hasOwnProperty.call(value, key)) copy[key] = walk(value[key]);
  }
  return copy;
}
