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

// ---- what went wrong (FluxTV playback/ErrorMapper.kt) ----

/**
 * Why a channel does not play, as FluxTV's PlaybackProblem says it, so that the screen tells a TV with
 * no network from a provider that refuses the channel, one that does not have it, one that is not
 * sending it now, and a stream this TV cannot play. 'no-player' is this app's own: a device with no
 * AVPlay. FluxTV's decoder and sound problems have no AVPlay code that names them, so they are not here.
 */
export type Problem =
  | 'no-network' | 'connection' | 'refused' | 'gone' | 'unavailable' | 'cannot-play' | 'stream' | 'other' | 'no-player';

/**
 * [healing]: MotionTV goes on trying the channel by itself once the quick tries are used up.
 * [notOn]: the provider has said the channel is not there for now, so waiting does not bring it: the
 * screen says so without the moving dots, and OK offers a way to another channel.
 */
export interface ProblemText {
  title: string;
  hint: string;
  healing: boolean;
  notOn: boolean;
}

function problem(title: string, hint: string, healing: boolean, notOn: boolean): ProblemText {
  return { title: title, hint: hint, healing: healing, notOn: notOn };
}

/** What the screen says about each problem, in FluxTV's words (ErrorMapper.PlaybackProblem). */
export var PROBLEMS: { [p: string]: ProblemText } = {
  'no-network': problem('No network connection.',
    "Check this TV's internet connection. The channel comes back on its own when it returns.", true, false),
  connection: problem('The connection to this channel keeps failing.',
    "The provider's server is not answering, or the connection is too slow. MotionTV keeps trying.", true, false),
  refused: problem('The provider refused this channel.',
    'It did not say why: the subscription, this channel or this network may be the cause. MotionTV keeps trying.', true, false),
  gone: problem('The provider does not have this channel.',
    'It may have moved, or been removed from the playlist. MotionTV keeps checking.', true, true),
  unavailable: problem('This channel is not on right now.',
    'The provider is not sending it. MotionTV keeps checking, and shows it as soon as it is back.', true, true),
  'cannot-play': problem("This TV can't play this channel.", 'It is protected, or in a format this TV cannot decode.', false, false),
  stream: problem('This channel comes in, but does not play.',
    "The provider's stream may have a fault, or this TV cannot play it. MotionTV keeps trying.", true, false),
  other: problem('This channel stopped playing.', 'MotionTV keeps trying.', true, false),
  'no-player': problem('This device has no TV player.', 'MotionTV plays channels only on a Samsung TV.', false, false)
};

/** Whether MotionTV tries a channel again by itself after [p] (FluxTV PlaybackProblem.healing). */
export function heals(p: Problem): boolean {
  return PROBLEMS[p].healing;
}

/** What the screen says while the channel is tried again (FluxTV ErrorMapper's messages). */
export var CONNECTION_INTERRUPTED = 'Connection interrupted. Trying again…';
export var CHANNEL_UNAVAILABLE = 'The channel is not coming through. Trying again…';
export var CANNOT_PLAY = 'Unable to play this channel.';
export var NO_NETWORK = 'No network connection.';
/** While a channel is tried again for what is neither the connection's fault nor known to be the provider's. */
export var NOT_PLAYING = 'The channel is not playing. Trying again…';

/** Said of a refusal whose answer names the provider's screen (connection) limit. */
export var SCREEN_LIMIT_HINT = "The provider says the subscription's screen limit is reached. MotionTV keeps trying.";

/**
 * HTTP answers with which a provider refuses this TV rather than the channel being missing: wrong or
 * expired credentials (401, 402), a ban or too many TVs on one subscription (403, 429, and 458 and 509,
 * which some IPTV panels send for "maximum connections reached").
 */
export var REFUSED_STATUSES = [401, 402, 403, 429, 458, 509];

/** HTTP answers with which a provider says it does not have the channel (at this address). */
export var GONE_STATUSES = [404, 410];

/** The provider's answer itself names its screen limit: "Max connections reached", "Too many connections"… */
export var SCREEN_LIMIT_WORDS = new RegExp(
  'max(imum)?[ _-]*(connections?|streams?|screens?|devices?)|too many (connections|streams|screens|devices)|' +
  'connections? limit|(connection|stream|screen|device)s? (limit )?(reached|exceeded)', 'i');

/**
 * What a provider answered one plain request for a channel's address (platform/streamAnswer.ts).
 * AVPlay itself says PLAYER_ERROR_CONNECTION_FAILED alike for a 403, a 404, a 503, a server that is
 * not there and a name that does not resolve (measured on the test TV), where Media3 gives FluxTV the
 * status; the answer is how this app tells them apart.
 *
 * 'none': no answer at all (no server, a name that does not resolve, nothing in time); 'status': an
 * HTTP status other than success; 'empty': success with nothing in it; 'page': success with a page or
 * text that is no stream; 'stream': what a stream or playlist starts with.
 */
export interface Answer {
  kind: 'none' | 'status' | 'empty' | 'page' | 'stream';
  status: number;
  /** The status line's words ("Forbidden", "Max Connections Reached"). */
  reason: string;
  /** The answer's first bytes, one character each (512 at most). */
  start: string;
}

/** How much of an answer is read: enough to tell a stream from a page, and to read a refusal's words. */
export var ANSWER_READ_CHARS = 512;

/** Reads what came back: its [status] (0 for no answer), the status line's [reason], its first bytes [start]. */
export function readAnswer(status: number, reason: string, start: string): Answer {
  var text = (start || '').substring(0, ANSWER_READ_CHARS);
  var a: Answer = { kind: 'none', status: status, reason: reason || '', start: text };
  if (!status) return a;
  if (status < 200 || status > 299) a.kind = 'status';
  else {
    var body = text.replace(/^(\uF7EF\uF7BB\uF7BF|\uFEFF|\u00EF\u00BB\u00BF)/, '').replace(/^\s+/, '');
    a.kind = body.length === 0 ? 'empty' : looksLikeStream(body) ? 'stream' : 'page';
  }
  return a;
}

/**
 * Whether [text] begins as a stream does: an HLS or DASH playlist, or binary data (a TS packet, an MP4
 * box), which has control bytes that a page or a message never has.
 */
function looksLikeStream(text: string): boolean {
  if (/^#EXTM3U/.test(text) || /^<\?xml/i.test(text) || /^<MPD/i.test(text)) return true;
  for (var i = 0; i < Math.min(text.length, 188); i++) {
    var b = text.charCodeAt(i) & 0xff;
    if (b < 0x09 || (b > 0x0d && b < 0x20) || b === 0x7f) return true;
  }
  return false;
}

/** Why a channel failed, as the screen says it, and what it says meanwhile (FluxTV MappedError). */
export interface Failure {
  problem: Problem;
  /** Said while the channel is tried again; null: the dots alone. */
  message: string | null;
  /** The provider answered with an HTTP status or an empty answer, which a few seconds seldom change. */
  answered: boolean;
  /** A refusal whose answer names the provider's screen limit. */
  limit: boolean;
}

function failure(p: Problem, message: string | null, answered: boolean): Failure {
  return { problem: p, message: message, answered: answered, limit: false };
}

/** AVPlay's codes, and the app's own, for what never got an answer from the server. */
function connectionCode(code: string): boolean {
  return code === 'PLAYER_ERROR_CONNECTION_FAILED' || code === 'START_TIMEOUT' || code === 'STALL_TIMEOUT' ||
    code === 'STREAM_COMPLETED' || code === 'FROZEN';
}

/**
 * Whether the provider's answer is worth asking after [code], on a channel that did not start: AVPlay
 * could not open it, or no picture came. Not for an address AVPlay calls malformed, a protected
 * stream, a device with no player, or what happens to a channel that played (its next try asks).
 */
export function asksProvider(code: string): boolean {
  if (/DRM/.test(code)) return false;
  return code !== 'AVPLAY_UNAVAILABLE' && code !== 'PLAYER_ERROR_INVALID_URI' && code !== 'STALL_TIMEOUT' &&
    code !== 'FROZEN' && code !== 'STREAM_COMPLETED';
}

/**
 * What a failure with AVPlay's [code] (or the app's own) is, given the provider's [answer] to the
 * channel's address when it was asked, and whether the TV is [online] (FluxTV ErrorMapper.map).
 */
export function mapFailure(code: string, answer: Answer | null, online: boolean): Failure {
  // Only what got no answer can be the missing network's doing: an answer proves the network works.
  var noAnswer = !answer || answer.kind === 'none';
  if (!online && noAnswer && connectionCode(code)) return failure('no-network', NO_NETWORK, false);
  if (answer && answer.kind === 'status') {
    var status = answer.status;
    var p: Problem = REFUSED_STATUSES.indexOf(status) >= 0 ? 'refused' : GONE_STATUSES.indexOf(status) >= 0 ? 'gone' : 'unavailable';
    var f = failure(p, CHANNEL_UNAVAILABLE, true);
    f.limit = p === 'refused' && SCREEN_LIMIT_WORDS.test(answer.reason + '\n' + answer.start);
    return f;
  }
  // An answer with nothing in it: an IPTV panel saying that a channel whose source is down is not on.
  if (answer && answer.kind === 'empty') return failure('unavailable', CHANNEL_UNAVAILABLE, true);
  // A page where the stream should be (FluxTV: a wrong content type, a playlist that does not read).
  if (answer && answer.kind === 'page') return failure('unavailable', CHANNEL_UNAVAILABLE, false);
  if (/DRM/.test(code)) return failure('cannot-play', CANNOT_PLAY, false);
  switch (code) {
    case 'PLAYER_ERROR_CONNECTION_FAILED':
    case 'START_TIMEOUT':
    case 'STALL_TIMEOUT':
    case 'STREAM_COMPLETED':
      return failure('connection', CONNECTION_INTERRUPTED, false);
    case 'FROZEN':
      // A hung picture is restarted with nothing to say, as FluxTV restarts a frozen one: the dots alone.
      return failure('other', null, false);
    case 'PLAYER_ERROR_NO_SUCH_FILE':
    case 'PLAYER_ERROR_INVALID_URI':
      return failure('gone', CHANNEL_UNAVAILABLE, false);
    case 'PLAYER_ERROR_NOT_SUPPORTED_FILE':
    case 'PLAYER_ERROR_NOT_SUPPORTED_FORMAT':
      return failure('stream', NOT_PLAYING, false);
    case 'AVPLAY_UNAVAILABLE':
      return failure('no-player', CANNOT_PLAY, false);
  }
  // What AVPlay does not name: nothing says the provider is not sending the channel, so it is not said.
  return failure('other', NOT_PLAYING, false);
}

/** The hint under [p]: for a refusal, the provider's screen limit when its answer named it, or what the account says. */
export function hintFor(p: Problem, limit: boolean, accountHint: string | null): string {
  if (p !== 'refused') return PROBLEMS[p].hint;
  if (limit) return SCREEN_LIMIT_HINT;
  return accountHint || PROBLEMS[p].hint;
}

// ---- the retries ----

/**
 * Bounded exponential backoff (FluxTV RecoveryPolicy): six tries, after 1, 2, 4, 8, 15 and 15 s; two
 * for a channel the provider does not have, one it answered is not on now, or whose stream comes but
 * does not play, since the same answer comes a few seconds later. A refusal keeps all six: another TV
 * on the same subscription may only be letting go of its connection. The controller resets it once a
 * channel has played steadily.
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

  /** Whether a quick retry is left for a channel that failed with [p]; [answered]: the provider said so. */
  canRetry(p: Problem, answered?: boolean): boolean {
    if (!heals(p)) return false;
    var short = p === 'gone' || p === 'stream' || (!!answered && p === 'unavailable');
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
 * [resumedAt]: when the last stall ended, if there was one. The play time stood still for as long as that
 * buffered, so it is given its FROZEN_MS from there: counted from its last move, a channel back from a
 * stall of some 8 s was taken for a hung one, and started again as its picture returned. Not without end:
 * a stream that goes in and out of buffering and never moves is given up a stall and a hang after its last move.
 * 'stall-extend': the buffer is filling, so the caller opens a new window from now.
 */
export function watchVerdict(
  lastProgressAt: number,
  stall: { since: number; windowStart: number; percentAtWindowStart: number; percent: number } | null,
  nowMs: number,
  resumedAt?: number | null
): Watch {
  if (stall) {
    if (nowMs - stall.since >= STALL_MAX_WAIT_MS) return 'stall-timeout';
    if (nowMs - stall.windowStart < STALL_TIMEOUT_MS) return 'ok';
    var filling = stall.percent - stall.percentAtWindowStart >= STALL_REFILL_MIN_PERCENT;
    return filling ? 'stall-extend' : 'stall-timeout';
  }
  var from = lastProgressAt;
  if (typeof resumedAt === 'number' && resumedAt > from && resumedAt - from < STALL_MAX_WAIT_MS + FROZEN_MS) from = resumedAt;
  return nowMs - from >= FROZEN_MS ? 'frozen' : 'ok';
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
