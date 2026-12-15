// Every duration this app reports is taken with the monotonic clock (performance.now), which a change
// of the TV's wall clock (network time arriving after start-up, say) cannot move. Wall time is kept
// only to say when something happened.

var hasPerformance = typeof performance !== 'undefined' && typeof performance.now === 'function';

/** Milliseconds on the monotonic clock, from the page's start. */
export function now(): number {
  return hasPerformance ? performance.now() : Date.now();
}

export function monotonicAvailable(): boolean {
  return hasPerformance;
}

/** Milliseconds from the page's navigation start to [t] on the monotonic clock, when known. */
export function sinceNavigationStart(t: number): number | null {
  return hasPerformance ? Math.round(t) : null;
}

/** The wall clock, in ms since 1970, when the monotonic clock read [t]. */
export function wallMsAt(t: number): number {
  return Date.now() - (now() - t);
}

/** "13:04:05.123": the UTC time of day at [ms] since 1970, as the calibration clock shows it. */
export function utcClockText(ms: number): string {
  var d = new Date(ms);
  var milli = d.getUTCMilliseconds();
  return two(d.getUTCHours()) + ':' + two(d.getUTCMinutes()) + ':' + two(d.getUTCSeconds()) + '.' + (milli < 10 ? '00' : milli < 100 ? '0' : '') + milli;
}

function two(n: number): string {
  return n < 10 ? '0' + n : String(n);
}

export function wallTime(): string {
  return new Date().toISOString();
}

export function round(ms: number | null): number | null {
  return ms === null ? null : Math.round(ms);
}
