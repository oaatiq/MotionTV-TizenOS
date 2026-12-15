// The time of day as the TV's own settings write it, as Android's DateFormat.getTimeFormat does: 12 or
// 24 hours ("7:00 PM", "19:00"); and the date as Android MotionTV's clock card writes it, the day and
// the date in the TV's language ("Friday, November 27": the best pattern for "EEEEdMMMM").
//
// Where it cannot be the same: Android asks the device; a Samsung TV says it through tizen.time
// (getTimeFormat: "h:m:s ap" or "H:m:s"). Elsewhere (a desktop browser, the tests) the browser's own
// locale decides, through Intl, and without Intl the 24-hour clock is used.

var DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** Read again once a minute at most: the setting can change while the app runs, but rarely. */
var READ_EVERY_MS = 60000;
var known: boolean | null = null;
var knownAt = 0;
var forced: boolean | null = null;

function readSetting(): boolean {
  var w: any = typeof window !== 'undefined' ? window : {};
  try {
    if (w.tizen && w.tizen.time && typeof w.tizen.time.getTimeFormat === 'function') {
      var format = String(w.tizen.time.getTimeFormat());
      if (format.indexOf('H') >= 0) return true;
      if (format.indexOf('h') >= 0) return false;
    }
  } catch (e) { /* the browser's locale, then */ }
  try {
    if (typeof Intl !== 'undefined' && Intl.DateTimeFormat) {
      var options: any = new Intl.DateTimeFormat(undefined, { hour: 'numeric' }).resolvedOptions();
      if (typeof options.hour12 === 'boolean') return !options.hour12;
    }
  } catch (e) { /* 24 hours */ }
  return true;
}

/** Whether the TV tells the time on 24 hours. */
export function uses24Hours(): boolean {
  if (forced !== null) return forced;
  var t = Date.now();
  if (known === null || t - knownAt > READ_EVERY_MS) {
    known = readSetting();
    knownAt = t;
  }
  return known;
}

/** For the tests and the journeys: one clock or the other, whatever the browser says; null to ask again. */
export function forceClockForTests(h24: boolean | null): void {
  forced = h24;
  known = null;
}

/** "7:00 PM" or "19:00", as the TV's settings say. */
export function timeText(ms: number): string {
  var d = new Date(ms);
  var minutes = d.getMinutes() < 10 ? '0' + d.getMinutes() : String(d.getMinutes());
  if (uses24Hours()) return (d.getHours() < 10 ? '0' : '') + d.getHours() + ':' + minutes;
  var h = d.getHours() % 12;
  return (h === 0 ? 12 : h) + ':' + minutes + (d.getHours() < 12 ? ' AM' : ' PM');
}

/** "Friday, November 27", in the TV's language when the browser can write it. */
export function dayAndDateText(ms: number): string {
  var d = new Date(ms);
  try {
    if (typeof Intl !== 'undefined' && Intl.DateTimeFormat) {
      var lang = typeof navigator !== 'undefined' && navigator.language ? navigator.language : undefined;
      return new Intl.DateTimeFormat(lang, { weekday: 'long', month: 'long', day: 'numeric' }).format(d);
    }
  } catch (e) { /* in English, then */ }
  return DAYS[d.getDay()] + ', ' + MONTHS[d.getMonth()] + ' ' + d.getDate();
}
