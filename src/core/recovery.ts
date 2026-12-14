// When to give up on a start, when a stream that was playing counts as lost, and when to try it again.
// Pure: times in, decisions out, so that the rules can be tested without a TV.
//
// Measured on a Tizen 6.0 TV (docs/PRODUCTION-READINESS.md, 2.1): AVPlay reports a stream it cannot
// reach after about 30 s (three tries, 10 s apart). A start limit shorter than that throws away the
// player's own error code, which is the only thing that says what went wrong.

/** After this long without a picture the viewer is told the app is still trying. */
export var SLOW_START_MS = 8000;

/** The last resort for a start: past AVPlay's own 30 s, so that its error is heard first. */
export var START_LIMIT_MS = 35000;

/** Playing, yet the play time has not moved for this long: the picture is frozen. */
export var STALL_MS = 8000;

/** Buffering for this long after the picture had come: the stream has stopped arriving. */
export var REBUFFER_LIMIT_MS = 15000;

/** A reconnected stream that has played this long is healthy again: the next loss starts over. */
export var STABLE_AFTER_MS = 30000;

/**
 * The waits before each automatic reconnect. Each is drawn between half and all of its value, so that
 * a provider outage that drops many TVs at once does not bring them all back at the same instant.
 */
export var RECONNECT_BASE_MS = [1000, 2000, 4000, 8000];

/**
 * How long to wait before reconnect number [attempt] (from 1), given [random] in [0, 1); null once
 * the tries are used up.
 */
export function reconnectDelayMs(attempt: number, random: number): number | null {
  if (attempt < 1 || attempt > RECONNECT_BASE_MS.length || attempt !== Math.floor(attempt)) return null;
  var r = random >= 0 && random < 1 ? random : 0;
  var base = RECONNECT_BASE_MS[attempt - 1];
  return Math.round(base / 2 + (r * base) / 2);
}

export type Verdict = 'ok' | 'stalled' | 'buffering-too-long';

/**
 * Whether a stream whose picture had come is still alive at [nowMs]: [lastProgressAt] is when the play
 * time last moved on, [bufferingSince] when the buffering in progress began (null when none is).
 */
export function watchdogVerdict(lastProgressAt: number, bufferingSince: number | null, nowMs: number): Verdict {
  if (bufferingSince !== null) return nowMs - bufferingSince >= REBUFFER_LIMIT_MS ? 'buffering-too-long' : 'ok';
  return nowMs - lastProgressAt >= STALL_MS ? 'stalled' : 'ok';
}

/**
 * A short, stable fingerprint of [text] (FNV-1a, 32 bits, as 8 hex digits). Not cryptographic: it only
 * tells one provider setting from another, so that a saved channel list is never shown for another.
 */
export function fingerprint(text: string): string {
  var h = 0x811c9dc5;
  for (var i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    // h * 16777619, kept to 32 bits without losing precision in a double.
    h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0;
  }
  var hex = h.toString(16);
  return '00000000'.substring(hex.length) + hex;
}
