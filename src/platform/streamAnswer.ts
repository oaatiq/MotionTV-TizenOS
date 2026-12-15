// One plain request for a channel's address, made after AVPlay failed to open it and let it go, to
// read what the provider answered: AVPlay reports a 403, a 404, a 503, a server that is not there and a
// name that does not resolve all as PLAYER_ERROR_CONNECTION_FAILED (measured on the test TV), where
// Android MotionTV gets the HTTP status from Media3 (core/recovery.ts, mapFailure).
//
// The request reads no more than it must: the status, and the answer's first bytes (a refusal's words,
// or enough to tell a stream from a page), then it is aborted, so a live stream is let go within
// milliseconds. It is made only once the player has closed its own connection, so that a subscription
// allowing one screen never sees two (docs/TEST-PROTOCOL.md §7a).
//
// Read on the test TV (Tizen 6.0): the status and words of an answer with no CORS headers, after a
// redirect too; nothing at all from a server that holds a success answer without a byte of it.

import { Answer, ANSWER_READ_CHARS, readAnswer } from '../core/recovery';

/** How long the answer is waited for: past that, it counts as none. */
export var ASK_TIMEOUT_MS = 4000;

/** A stream's first packet (188 bytes): enough to tell what it is. */
var ENOUGH_CHARS = 188;

/** Asks [url] and gives [done] what came back, once. Never throws. */
export function askStream(url: string, done: (answer: Answer) => void, timeoutMs?: number): void {
  var limit = timeoutMs || ASK_TIMEOUT_MS;
  var finished = false;
  var xhr: XMLHttpRequest | null = null;
  var guard: any = null;
  function finish(): void {
    if (finished) return;
    finished = true;
    clearTimeout(guard);
    var status = 0;
    var reason = '';
    var start = '';
    if (xhr) {
      try { status = xhr.readyState >= 2 ? xhr.status : 0; } catch (e) { status = 0; }
      try { reason = xhr.statusText || ''; } catch (e) { reason = ''; }
      try { start = (xhr.responseText || '').substring(0, ANSWER_READ_CHARS); } catch (e) { start = ''; }
      xhr.onreadystatechange = null;
      try { xhr.abort(); } catch (e) { /* nothing more to do */ }
    }
    done(readAnswer(status, reason, start));
  }
  if (typeof XMLHttpRequest === 'undefined') {
    finish();
    return;
  }
  try {
    xhr = new XMLHttpRequest();
    var x = xhr;
    x.onreadystatechange = function () {
      if (x.readyState === 4) { finish(); return; }
      if (x.readyState !== 3) return;
      var length = 0;
      try { length = (x.responseText || '').length; } catch (e) { length = 0; }
      var ok = x.status >= 200 && x.status <= 299;
      // A success is told by its first packet; a refusal is read to its end (it is short) or its first words.
      if (length >= (ok ? ENOUGH_CHARS : ANSWER_READ_CHARS)) finish();
    };
    x.onerror = finish;
    x.ontimeout = finish;
    x.open('GET', url, true);
    // Each byte as one character, so that a stream's bytes can be told from text.
    try { x.overrideMimeType('text/plain; charset=x-user-defined'); } catch (e) { /* read as it comes */ }
    try { x.timeout = limit; } catch (e) { /* the guard below ends it */ }
    guard = setTimeout(finish, limit + 500);
    x.send(null);
  } catch (e) {
    finish();
  }
}
