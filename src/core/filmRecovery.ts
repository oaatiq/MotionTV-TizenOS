// When a film's or an episode's player starts again by itself after it failed (Android's VodRecovery and
// VodLoadErrorPolicy), apart from live TV's rules (recovery.ts): a film has a place to go back to, an
// end, and nothing "live" to catch up with.
//
// It starts again where it stopped, after pauses that grow, then in the background every 30 s behind
// the error screen, and at once when the network is back. A film the provider does not have or will not
// give, or one this TV cannot play, is not tried again. One that was playing, and stops for a reason
// AVPlay does not name, has the quick tries alone: it may pass, or be the film's own at that place.

import { Answer, GONE_STATUSES, REFUSED_STATUSES, SCREEN_LIMIT_WORDS } from './recovery';

/** The pauses before each quick try. */
export var TRY_DELAYS_MS = [2000, 4000, 8000, 15000, 15000, 15000];
/** Playing this long without failing gives back every try. */
export var STABLE_MS = 30000;
export var FILM_SETTLE_MS = 2000;
export var FILM_HEAL_ROUND_MS = 30000;
/** Between background tries for a provider that refuses the account for now. */
export var REFUSED_HEAL_ROUND_MS = 60000;
/** Stopped to load this long, the film says why; this long without filling up, it is reconnected. */
export var STALL_NOTICE_MS = 8000;
export var STALL_CHECK_MS = 10000;
export var STALL_RECONNECT_MS = 28000;
var END_TOLERANCE_MS = 10000;
var SAME_END_MS = 3000;

/** The answers of a provider busy with this account, for a moment: a screen it still counts, mostly. */
export var BUSY_STATUSES = [403, 429, 458, 509];
/** The pauses before each new request after a busy answer, before anything is said. */
export var BUSY_DELAYS_MS = [1500, 3000, 5000, 8000];

export var FILM_NO_NETWORK = 'No network connection. The film goes on once it is back.';
export var FILM_RECONNECTING = 'The connection to the provider was lost. Reconnecting…';
/** For what is not known to be the connection's fault. */
export var FILM_STARTING_AGAIN = 'The film stopped. Starting it again…';

export interface FilmFailure {
  /**
   * 'offline' waits for the network; 'busy' and 'lost' are tried again for as long as it takes; 'again'
   * has the quick tries, then is final; 'final' is not tried again.
   */
  kind: 'offline' | 'busy' | 'lost' | 'again' | 'final';
  /** What the error screen says, once it shows. */
  message: string;
}

/**
 * What a failure with AVPlay's [code] is, given the provider's [answer] to the film's address when it was
 * asked (null: it was not). AVPlay does not give the HTTP status that Android's rules go by.
 * [played]: this film has been playing.
 */
export function filmFailure(code: string, answer: Answer | null, online: boolean, played?: boolean): FilmFailure {
  var trying = ' MotionTV keeps trying by itself.';
  var unnamed: FilmFailure = { kind: played ? 'again' : 'final', message: 'This could not be played. Try again in a moment.' };
  if (answer && answer.kind === 'status') {
    var s = answer.status;
    if (BUSY_STATUSES.indexOf(s) >= 0) {
      return { kind: 'busy', message: 'The provider is not letting this play right now. Another screen may be using this subscription.' + trying };
    }
    if (GONE_STATUSES.indexOf(s) >= 0) return { kind: 'final', message: 'The provider does not have this right now.' };
    if (REFUSED_STATUSES.indexOf(s) >= 0) {
      return {
        kind: 'final',
        message: SCREEN_LIMIT_WORDS.test(answer.reason + '\n' + answer.start)
          ? 'The provider says the subscription\'s screen limit is reached. Try again once another screen has stopped.'
          : 'The provider refused to play it, without saying why: the subscription, this title or this network may be the cause. Try again in a moment.'
      };
    }
    var server = 'The provider\'s server could not send it (error ' + s + ').';
    return s === 408 || s >= 500 ? { kind: 'lost', message: server + trying } : { kind: 'final', message: server + ' Try again in a moment.' };
  }
  if (!online) return { kind: 'offline', message: FILM_NO_NETWORK };
  if (code === 'AVPLAY_UNAVAILABLE' || /NOT_SUPPORTED|DRM/.test(code)) return { kind: 'final', message: 'This device cannot play this format.' };
  if (answer && (answer.kind === 'page' || answer.kind === 'empty')) return unnamed;
  if (code === 'PLAYER_ERROR_CONNECTION_FAILED' || code === 'STALLED' || (answer && answer.kind === 'none')) {
    return { kind: 'lost', message: 'The connection to the provider was lost.' + trying };
  }
  return unnamed;
}

/**
 * Whether a film that came to its end at [positionMs] stopped before it: well short of its length, and
 * not where it ended early before ([previousEndMs]), which means that its length is wrong.
 */
export function endedEarly(positionMs: number, durationMs: number, previousEndMs: number | null): boolean {
  return durationMs > 0 && positionMs < durationMs - END_TOLERANCE_MS &&
    (previousEndMs === null || Math.abs(positionMs - previousEndMs) > SAME_END_MS);
}

/** Buffering's next look: how long it has gone without filling up. */
export function stuckAfter(stuckBeforeMs: number, filled: boolean, windowMs: number): number {
  return filled ? 0 : stuckBeforeMs + windowMs;
}
