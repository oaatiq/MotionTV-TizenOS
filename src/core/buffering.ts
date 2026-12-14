// How much video AVPlay gathers before it plays a channel, and before it plays on after a stall.
//
// Measured on a 2021 TV (docs/CHANNEL-START.md): with a 1 s start buffer, the picture of six live
// channels moved after 2.2 s at the median, against 3.2 s with the TV's own default; on the slowest
// channel 2.6 s against 5.2 s. Android MotionTV starts at 1.5 s. After a stall more is gathered (3 s),
// so that a weak connection does not stall again at once.

/** Seconds gathered before a channel starts. */
export var START_BUFFER_S = 1;
/** Seconds gathered before playing on after a stall, at the least. */
export var RESUME_BUFFER_MIN_S = 3;

export interface BufferPlan {
  /** PLAYER_BUFFER_FOR_PLAY, seconds. */
  play: number;
  /** PLAYER_BUFFER_FOR_RESUME, seconds. */
  resume: number;
}

/**
 * The buffers for a start buffer of [startSeconds]: resuming never gathers less than starting, nor
 * less than RESUME_BUFFER_MIN_S. null, or no valid number, leaves both to the TV.
 */
export function bufferPlan(startSeconds: number | null): BufferPlan | null {
  if (typeof startSeconds !== 'number' || !(startSeconds > 0) || startSeconds !== Math.floor(startSeconds)) return null;
  return { play: startSeconds, resume: Math.max(startSeconds, RESUME_BUFFER_MIN_S) };
}

/**
 * The start buffer to use, given the settings stored by an earlier version. Earlier versions stored
 * `bufferSeconds`, with null for the TV's default, which was also the default: so null there is no
 * choice and gets START_BUFFER_S; a number there was chosen in Setup and is kept. A value under the
 * current name is used as it is, null included (the TV's default, chosen in Setup).
 */
export function storedStartBuffer(stored: any): number | null {
  if (stored && typeof stored === 'object') {
    if (Object.prototype.hasOwnProperty.call(stored, 'startBufferSeconds')) {
      var now = stored.startBufferSeconds;
      return now === null || bufferPlan(now) ? now : START_BUFFER_S;
    }
    if (bufferPlan(stored.bufferSeconds)) return stored.bufferSeconds;
  }
  return START_BUFFER_S;
}
