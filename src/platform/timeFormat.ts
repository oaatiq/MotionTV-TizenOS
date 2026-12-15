// The time of day as the TV's own settings write it, as Android's DateFormat.getTimeFormat does: 12 or
// 24 hours ("7:00 PM", "19:00"); and the date as Android MotionTV's clock card writes it, the day and
// the date in the TV's language ("Friday, November 27": the best pattern for "EEEEdMMMM").
//
// Where it cannot be the same: Android asks the device; a Samsung TV says it through tizen.time
// (getTimeFormat: "h:m:s ap" or "H:m:s"). Elsewhere (a desktop browser, the tests) the browser's own
// locale decides, through Intl, and without Intl the 24-hour clock is used.
//
// The time zone is the TV's own, as Android shows the device's: read through tizen.time, never from
// the web engine's Date alone. A TV's engine can be on another zone than the TV's clock settings (it
// reads the zone as it starts, and the TV can set its clock later, or by an offset of its own), and
// the times shown were then off by that much. Elsewhere, the browser's zone. Where a country changed
// its rules after many TVs' zone data was made (Morocco back on GMT since 20 September 2026), the newer
// rule wins over the TV's (NEWER_RULES). Above both, the zone's offset as a time service on the
// internet gives it (src/app/netTime.ts, setCheckedZone), so the time shown is the exact one.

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

// ---- the TV's own time zone ----

/** Offsets are read again after this long: the TV's zone can be changed while the app runs. */
var OFFSET_READ_EVERY_MS = 60000;
/** One reading per quarter of an hour of the day asked: zones change their offset on such a boundary. */
var OFFSET_SPAN_MS = 15 * 60000;
var offsets: { [span: string]: number } = {};
var offsetsRead = 0;
var forcedOffset: number | null = null;
var zoneRead: string | null | undefined;

/** The zone's offset as a time service gave it (src/app/netTime.ts), for the moments it holds for. */
export interface CheckedZone { offsetMin: number; fromMs: number; untilMs: number; zone: string | null; service: string }
var checked: CheckedZone | null = null;

/** The time service's answer, which wins over the TV's own zone data while it holds; null to drop it. */
export function setCheckedZone(zone: CheckedZone | null): void {
  checked = zone;
  offsets = {};
}

export function checkedZone(): CheckedZone | null {
  return checked;
}

/**
 * Zone rules newer than the ones many TVs carry, applied over what the TV says, so its clock is the
 * country's exact time even when the TV's own zone data is older than the change.
 */
var NEWER_RULES: Array<{ zones: string[]; from: number; offset: number }> = [
  // Morocco went back to GMT for good at 02:00 on 20 September 2026 (decree of 25 June 2026), ending
  // GMT+1 and the change for Ramadan; a TV whose zone data is older keeps GMT+1, an hour ahead.
  { zones: ['Africa/Casablanca', 'Africa/El_Aaiun'], from: Date.UTC(2026, 8, 20, 1, 0), offset: 0 }
];

/** The TV's zone as tizen.time names it, else the web engine's; null when neither says. */
export function tvZoneName(): string | null {
  var w: any = typeof window !== 'undefined' ? window : {};
  try {
    if (w.tizen && w.tizen.time && typeof w.tizen.time.getLocalTimezone === 'function') {
      var tv = w.tizen.time.getLocalTimezone();
      if (tv) return String(tv);
    }
  } catch (e) { /* the web engine's, then */ }
  try {
    var engine = new Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (engine) return String(engine);
  } catch (e) { /* none */ }
  return null;
}

/** The offset a newer rule gives [zone] at [ms]; null when none applies. */
export function newerRuleOffset(zone: string | null, ms: number): number | null {
  if (!zone) return null;
  for (var i = 0; i < NEWER_RULES.length; i++) {
    var rule = NEWER_RULES[i];
    if (ms >= rule.from && rule.zones.indexOf(zone) >= 0) return rule.offset;
  }
  return null;
}

/** The difference between a TZDate's own fields and its UTC ones, in minutes; null when it is not one. */
function fieldsOffset(d: any): number | null {
  var local = Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes());
  var utc = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes());
  var minutes = Math.round((local - utc) / 60000);
  return isFinite(minutes) && Math.abs(minutes) <= 14 * 60 ? minutes : null;
}

/**
 * The TV's offset at [ms] from tizen.time: that moment made in UTC, then put in the TV's zone, which
 * keeps a change to or from summer time right; else the TV's offset now. Null without tizen.time.
 */
function tizenOffset(ms: number): number | null {
  var w: any = typeof window !== 'undefined' ? window : {};
  var tizen = w.tizen;
  if (!tizen || !tizen.time) return null;
  try {
    if (typeof tizen.TZDate === 'function') {
      var u = new Date(Math.floor(ms / 60000) * 60000);
      var inUtc = new tizen.TZDate(u.getUTCFullYear(), u.getUTCMonth(), u.getUTCDate(), u.getUTCHours(), u.getUTCMinutes(), 0, 0, 'UTC');
      var there = inUtc.toLocalTimezone();
      // The same moment, or the TV read the fields some other way: then its offset now.
      var same = Date.UTC(there.getUTCFullYear(), there.getUTCMonth(), there.getUTCDate(), there.getUTCHours(), there.getUTCMinutes()) === u.getTime();
      var at = same ? fieldsOffset(there) : null;
      if (at !== null) return at;
    }
  } catch (e) { /* the TV's offset now, then */ }
  try {
    if (typeof tizen.time.getCurrentDateTime === 'function') return fieldsOffset(tizen.time.getCurrentDateTime());
  } catch (e) { /* the browser's */ }
  return null;
}

/**
 * The offset from UTC at [ms], in minutes: the time service's (checked on the internet) while its
 * answer holds; else the TV's zone as its clock settings give it, with a rule newer than the TV's own
 * data where one applies (NEWER_RULES).
 */
export function tvOffsetMinutes(ms: number): number {
  if (forcedOffset !== null) return forcedOffset;
  var t = Date.now();
  if (t - offsetsRead > OFFSET_READ_EVERY_MS || t < offsetsRead) {
    offsets = {};
    offsetsRead = t;
    zoneRead = undefined;
  }
  var span = String(Math.floor(ms / OFFSET_SPAN_MS));
  var known = offsets[span];
  if (known === undefined) {
    if (zoneRead === undefined) zoneRead = tvZoneName();
    var net = checked !== null && ms >= checked.fromMs && ms < checked.untilMs ? checked.offsetMin : null;
    var newer = net !== null ? net : newerRuleOffset(zoneRead, ms);
    var tv = newer !== null ? newer : tizenOffset(ms);
    known = tv !== null ? tv : -new Date(ms).getTimezoneOffset();
    offsets[span] = known;
  }
  return known;
}

/** [ms] on the TV's clock: a Date whose UTC fields (getUTCHours and the rest) are the TV's own time. */
export function tvTime(ms: number): Date {
  return new Date(ms + tvOffsetMinutes(ms) * 60000);
}

/**
 * What the TV and its web engine say of the time zone, for the records: they can differ, and the TV's
 * own data can be older than its zone's rules (newerRule: the offset shown is a newer rule's).
 */
export function timeZoneFacts(): { tv: string | null; tvOffsetMin: number; browserOffsetMin: number; tvSaysMin: number | null; newerRule: boolean } {
  var t = Date.now();
  var name = tvZoneName();
  var says = tizenOffset(t);
  return {
    tv: name,
    tvOffsetMin: tvOffsetMinutes(t),
    browserOffsetMin: -new Date(t).getTimezoneOffset(),
    tvSaysMin: says,
    newerRule: forcedOffset === null && newerRuleOffset(name, t) !== null
  };
}

/** For the tests: the TV's offset in minutes, whatever it says; null to ask it again. */
export function forceOffsetForTests(minutes: number | null): void {
  forcedOffset = minutes;
  offsets = {};
  offsetsRead = 0;
  zoneRead = undefined;
  checked = null;
}

/** "7:00 PM" or "19:00", on the TV's clock, as its settings say. */
export function timeText(ms: number): string {
  var d = tvTime(ms);
  var hours = d.getUTCHours();
  var minutes = d.getUTCMinutes() < 10 ? '0' + d.getUTCMinutes() : String(d.getUTCMinutes());
  if (uses24Hours()) return (hours < 10 ? '0' : '') + hours + ':' + minutes;
  var h = hours % 12;
  return (h === 0 ? 12 : h) + ':' + minutes + (hours < 12 ? ' AM' : ' PM');
}

/** "Friday, November 27", on the TV's clock, in the TV's language when the browser can write it. */
export function dayAndDateText(ms: number): string {
  var d = tvTime(ms);
  try {
    if (typeof Intl !== 'undefined' && Intl.DateTimeFormat) {
      var lang = typeof navigator !== 'undefined' && navigator.language ? navigator.language : undefined;
      return new Intl.DateTimeFormat(lang, { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' }).format(d);
    }
  } catch (e) { /* in English, then */ }
  return DAYS[d.getUTCDay()] + ', ' + MONTHS[d.getUTCMonth()] + ' ' + d.getUTCDate();
}
