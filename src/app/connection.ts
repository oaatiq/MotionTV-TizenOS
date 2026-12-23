// Whether the TV reports a network, for what is not a live channel (films, series and their catalogue):
// Android's NetworkMonitor status and returns. boot.ts tells it, from the same events live TV hears.

var on = true;
var back = 0;
var listeners: ((online: boolean) => void)[] = [];

export function online(): boolean {
  return on;
}

/** Goes up each time the network comes back. */
export function returns(): number {
  return back;
}

/** Hears every change; returns what stops it. */
export function onChange(listener: (online: boolean) => void): () => void {
  listeners.push(listener);
  return function () { listeners = listeners.filter(function (l) { return l !== listener; }); };
}

export function tell(nowOnline: boolean): void {
  // A connection event while online is another network taking over: old connections are gone all the same.
  if (!nowOnline && !on) return;
  if (nowOnline) back++;
  on = nowOnline;
  var all = listeners.slice();
  for (var i = 0; i < all.length; i++) all[i](nowOnline);
}
