// Keeping a channel on screen, as Android MotionTV (FluxTV) does: detect, recover, and inform only when
// recovery is used up. Pure: times and AVPlay's codes in, decisions out, so the rules are tested
// without a TV. The values are FluxTV's (playback/RecoveryPolicy.kt, FluxPlayerController.kt,
// ui/easymode/StreamNotices.kt) unless a comment says why AVPlay needs another.

// ---- timings ----

/** A channel that has not played this long after it was handed to the player is started again. */
export var START_TIMEOUT_MS = 15000;

/**
 * The start limit of a test tune (Phase 0's AVPlay check), which is never retried: past AVPlay's own
 * verdict on an unreachable stream (about 30 s, measured), so that its error code is what is recorded.
 */
export var TEST_START_LIMIT_MS = 35000;

/** Buffering after the channel played, for this long, gets it started again (FluxTV STALL_TIMEOUT_MS). */
export var STALL_TIMEOUT_MS = 8000;

/** Unless the buffer is filling: then another window, up to this long in all (FluxTV STALL_MAX_WAIT_MS). */
export var STALL_MAX_WAIT_MS = 30000;

/**
 * How much AVPlay's buffering percentage must rise within a window to count as filling. AVPlay reports
 * a percentage where FluxTV reads the buffered time (STALL_REFILL_MIN_MS, 0.5 s).
 */
export var STALL_REFILL_MIN_PERCENT = 10;

/**
 * Playing, not buffering, and yet the play time has not moved for this long: AVPlay has hung. FluxTV
 * watches decoded frames instead (PictureStandstill, 6 s); AVPlay reports only the play time.
 */
export var FROZEN_MS = 8000;

/** Uninterrupted playback after which the retry budget is whole again (FluxTV STABLE_PLAYBACK_MS). */
export var STABLE_PLAYBACK_MS = 20000;

/** A live stream that ended after playing this long is connected again at once (FluxTV LINE_UP_MIN_PLAY_MS). */
export var ENDED_AFTER_PLAY_MS = 10000;

/** Once the quick retries are used up, the channel is tried again this often while on screen (HEAL_ROUND_MS). */
export var HEAL_ROUND_MS = 30000;

/** The network must be gone this long before the screen says so (FluxTV NETWORK_LOSS_GRACE_MS). */
export var NETWORK_LOSS_GRACE_MS = 3000;

/**
 * A stall shorter than this shows nothing; longer, the waiting dots (FluxTV BUSY_GRACE_MS). A channel
 * change shows them at once on this TV: AVPlay clears the picture as it lets the last channel go (seen
 * on the test TV, docs/CHANNEL-START.md), where Android keeps the last picture on screen.
 */
export var BUSY_GRACE_MS = 1500;

/** A stall at least this long is one the viewer saw (FluxTV NOTICEABLE_STALL_MS)… */
export var NOTICEABLE_STALL_MS = 1000;
/** …and this many of them within the window are said on screen as a slow connection. */
export var SLOW_STALLS = 3;
export var SLOW_WINDOW_MS = 120000;

// ---- what went wrong ----

export type Problem = 'connection' | 'gone' | 'stream' | 'cannot-play' | 'player' | 'ended' | 'no-player';

/** What an AVPlay error code, or one of the app's own, says went wrong. */
export function problemOf(code: string): Problem {
  switch (code) {
    case 'PLAYER_ERROR_CONNECTION_FAILED':
    case 'START_TIMEOUT':
    case 'STALL_TIMEOUT':
    case 'FROZEN':
      return 'connection';
    case 'PLAYER_ERROR_NO_SUCH_FILE':
    case 'PLAYER_ERROR_INVALID_URI':
      return 'gone';
    case 'PLAYER_ERROR_NOT_SUPPORTED_FILE':
    case 'PLAYER_ERROR_NOT_SUPPORTED_FORMAT':
      return 'stream';
    case 'STREAM_COMPLETED':
      return 'ended';
    case 'AVPLAY_UNAVAILABLE':
      return 'no-player';
  }
  // DRM and anything AVPlay adds later: retried like the player's own failures.
  return /DRM/.test(code) ? 'cannot-play' : 'player';
}

/** What the screen says about each problem, in FluxTV's words (ErrorMapper.PlaybackProblem). */
export var PROBLEM_TEXT: { [p: string]: { title: string; hint: string } } = {
  connection: { title: 'The connection to this channel keeps failing.', hint: "The provider's server is not answering, or the connection is too slow. MotionTV keeps trying." },
  gone: { title: 'The provider does not have this channel.', hint: 'It may have moved, or been removed from the playlist. MotionTV keeps checking.' },
  stream: { title: 'This channel comes in, but does not play.', hint: "The provider's stream may have a fault, or this TV cannot play it. MotionTV keeps trying." },
  'cannot-play': { title: "This TV can't play this channel.", hint: 'It is protected, or in a format this TV cannot decode.' },
  player: { title: 'This channel stopped playing.', hint: 'MotionTV keeps trying.' },
  ended: { title: 'This channel stopped playing.', hint: 'MotionTV keeps trying.' },
  'no-player': { title: 'This device has no TV player.', hint: 'MotionTV plays channels only on a Samsung TV.' },
  'no-network': { title: 'No network connection.', hint: "Check this TV's internet connection. The channel comes back on its own when it returns." }
};

/** Whether MotionTV tries a channel again by itself after [problem] (FluxTV PlaybackProblem.healing). */
export function heals(problem: Problem): boolean {
  return problem !== 'cannot-play' && problem !== 'no-player';
}

// ---- the retries ----

/**
 * Bounded exponential backoff (FluxTV RecoveryPolicy): six tries, after 1, 2, 4, 8, 15 and 15 s; two
 * for a channel the provider does not have, or whose stream comes but does not play, since the same
 * answer comes a few seconds later. The controller resets it once a channel has played steadily.
 *
 * One addition for a fleet: each wait is drawn between half and all of its value, so that a provider
 * outage that drops many TVs at once does not bring them all back at the same instant.
 */
export var MAX_ATTEMPTS = 6;
export var MAX_ATTEMPTS_SHORT = 2;
export var BASE_DELAY_MS = 1000;
export var MAX_DELAY_MS = 15000;

export class RecoveryPolicy {
  attempt = 0;

  reset(): void {
    this.attempt = 0;
  }

  /** Whether a quick retry is left for a channel that failed with [problem]. */
  canRetry(problem: Problem): boolean {
    if (!heals(problem)) return false;
    var short = problem === 'gone' || problem === 'stream';
    return this.attempt < (short ? MAX_ATTEMPTS_SHORT : MAX_ATTEMPTS);
  }

  /** Counts a try made at once, with no pause (a live stream that ended after playing steadily). */
  countImmediate(): void {
    this.attempt++;
  }

  /** The wait before the next try, given [random] in [0, 1); advances the count. */
  nextDelayMs(random: number): number {
    var base = Math.min(BASE_DELAY_MS * Math.pow(2, Math.min(this.attempt, 4)), MAX_DELAY_MS);
    this.attempt++;
    var r = random >= 0 && random < 1 ? random : 0;
    return Math.round(base / 2 + (r * base) / 2);
  }
}

// ---- watching a channel that plays ----

export type Watch = 'ok' | 'frozen' | 'stall-timeout' | 'stall-extend';

/**
 * Whether a channel that has played is still alive at [nowMs].
 * [lastProgressAt]: when its play time last moved on. [stall]: the buffering in progress, or null:
 * since when, when its current window began, and AVPlay's percentage then and now.
 * 'stall-extend': the buffer is filling, so the caller opens a new window from now.
 */
export function watchVerdict(
  lastProgressAt: number,
  stall: { since: number; windowStart: number; percentAtWindowStart: number; percent: number } | null,
  nowMs: number
): Watch {
  if (stall) {
    if (nowMs - stall.since >= STALL_MAX_WAIT_MS) return 'stall-timeout';
    if (nowMs - stall.windowStart < STALL_TIMEOUT_MS) return 'ok';
    var filling = stall.percent - stall.percentAtWindowStart >= STALL_REFILL_MIN_PERCENT;
    return filling ? 'stall-extend' : 'stall-timeout';
  }
  return nowMs - lastProgressAt >= FROZEN_MS ? 'frozen' : 'ok';
}

/** Counts the stalls a viewer saw, to say "Slow connection" while they keep coming (FluxTV SLOW_STALLS). */
export class SlowConnection {
  private stalls: number[] = [];

  /** A stall that began at [startedAt] and lasted [ms]. */
  stalled(startedAt: number, ms: number): void {
    if (ms >= NOTICEABLE_STALL_MS) this.stalls.push(startedAt);
  }

  slow(nowMs: number): boolean {
    var recent: number[] = [];
    for (var i = 0; i < this.stalls.length; i++) if (nowMs - this.stalls[i] <= SLOW_WINDOW_MS) recent.push(this.stalls[i]);
    this.stalls = recent;
    return recent.length >= SLOW_STALLS;
  }

  reset(): void {
    this.stalls = [];
  }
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
