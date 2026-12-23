// Background work gives way while a channel starts. AVPlay calls back on the page's one thread: a long
// piece of work there as prepareAsync finishes holds back play(), and with it the picture. So the work
// that can wait (writing the records, which takes about 130 ms of the test TV's thread when the store
// is full; reading a guide or a playlist, in slices; writing the channel list; reading an Xtream
// account's channel list) waits while a channel is about to be handed to AVPlay or is starting, for a
// bounded time, and goes ahead once it plays, fails or is given up (docs/CHANNEL-START.md, step 5).

import { now } from '../platform/clock';

/** How often a waiting piece of work looks again. */
export var QUIET_POLL_MS = 100;
/** The longest a piece of work waits, whatever is starting. */
export var QUIET_MAX_WAIT_MS = 5000;

var checks: (() => boolean)[] = [];

/** [check] says whether a channel is starting now (playback), or about to be handed to AVPlay (Watch). */
export function holdWhile(check: () => boolean): void {
  checks.push(check);
}

/** Whether a channel is starting, or about to be handed to AVPlay: background work waits. */
export function starting(): boolean {
  for (var i = 0; i < checks.length; i++) {
    try {
      if (checks[i]()) return true;
    } catch (e) {
      // A check that breaks holds nothing back.
    }
  }
  return false;
}

/**
 * Runs [fn] at once when no channel is starting; else once none is, or after [maxWaitMs] whatever.
 * Returns what cancels the wait: [fn] then never runs (nothing, once it has run).
 */
export function whenQuiet(fn: () => void, maxWaitMs?: number): () => void {
  var until = now() + (maxWaitMs === undefined ? QUIET_MAX_WAIT_MS : maxWaitMs);
  var timer: any = null;
  var over = false;
  function attempt(): void {
    timer = null;
    if (over) return;
    if (starting() && now() < until) {
      timer = setTimeout(attempt, QUIET_POLL_MS);
      return;
    }
    over = true;
    fn();
  }
  attempt();
  return function (): void {
    over = true;
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };
}

/** The same, as a promise. */
export function quiet(maxWaitMs?: number): Promise<void> {
  return new Promise<void>(function (resolve) { whenQuiet(resolve, maxWaitMs); });
}

/** Long work gives way to the screen and the remote this often. */
var SLICE_MS = 15;

/**
 * Runs [step] until it returns false, giving way to the screen every SLICE_MS, and to a channel that is
 * starting: its slices wait until it plays.
 */
export function sliced(step: () => boolean): Promise<void> {
  return new Promise<void>(function (resolve, reject) {
    function run(): void {
      var start = now();
      try {
        while (step()) {
          if (now() - start >= SLICE_MS) {
            setTimeout(function () { whenQuiet(run); }, 0);
            return;
          }
        }
      } catch (e) {
        reject(e);
        return;
      }
      resolve();
    }
    whenQuiet(run);
  });
}

/** Forgets every check: tests only. */
export function resetForTests(): void {
  checks = [];
}
