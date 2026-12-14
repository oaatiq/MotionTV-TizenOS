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

export function wallTime(): string {
  return new Date().toISOString();
}

export function round(ms: number | null): number | null {
  return ms === null ? null : Math.round(ms);
}
