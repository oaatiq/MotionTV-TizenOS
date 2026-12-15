// The times shown follow the TV's own time zone (tizen.time), not the web engine's Date, which a TV
// can have on another zone: the clock was an hour off on a TV whose engine was on UTC+1.
'use strict';
var test = require('node:test');
var assert = require('node:assert/strict');

// The web engine on UTC+1 (POSIX names the sign the other way round).
process.env.TZ = 'Etc/GMT-1';
var timeFormat = require('../build/platform/timeFormat');
var words = require('../build/app/words');

/** A TV whose zone is London's: UTC+0 in winter, UTC+1 from the last Sunday of March 2026 (29th) to 25 October. */
function london(ms) {
  return ms >= Date.UTC(2026, 2, 29, 1) && ms < Date.UTC(2026, 9, 25, 1) ? 60 : 0;
}

function tzDate(instant, offsetOf) {
  var local = new Date(instant + offsetOf(instant) * 60000);
  var utc = new Date(instant);
  return {
    getFullYear: function () { return local.getUTCFullYear(); },
    getMonth: function () { return local.getUTCMonth(); },
    getDate: function () { return local.getUTCDate(); },
    getHours: function () { return local.getUTCHours(); },
    getMinutes: function () { return local.getUTCMinutes(); },
    getUTCFullYear: function () { return utc.getUTCFullYear(); },
    getUTCMonth: function () { return utc.getUTCMonth(); },
    getUTCDate: function () { return utc.getUTCDate(); },
    getUTCHours: function () { return utc.getUTCHours(); },
    getUTCMinutes: function () { return utc.getUTCMinutes(); },
    toLocalTimezone: function () { return tzDate(instant, offsetOf); }
  };
}

/** A TV in Casablanca whose zone data is older than September 2026: GMT+1, and GMT during Ramadan. */
function casablancaBefore2026(ms) {
  return ms >= Date.UTC(2026, 1, 15, 2) && ms < Date.UTC(2026, 2, 22, 2) ? 0 : 60;
}

function tv(options) {
  var offsetOf = options.offsetOf || london;
  var zone = options.zone || 'Europe/London';
  var tizen = {
    time: {
      getTimeFormat: function () { return 'H:m:s'; },
      getLocalTimezone: function () { return zone; },
      getCurrentDateTime: function () { return tzDate(Date.now(), offsetOf); }
    }
  };
  if (!options.noTZDate) {
    // A date made in UTC; toLocalTimezone puts that moment in the TV's zone.
    tizen.TZDate = function (y, mo, d, h, mi, s, ms, zone) {
      assert.equal(zone, 'UTC');
      var instant = Date.UTC(y, mo, d, h, mi, s, ms);
      var inUtc = tzDate(instant, function () { return 0; });
      inUtc.toLocalTimezone = function () { return tzDate(instant, offsetOf); };
      return inUtc;
    };
  }
  global.window = { tizen: tizen };
  timeFormat.forceOffsetForTests(null);
  timeFormat.forceClockForTests(null);
}

function noTv() {
  delete global.window;
  timeFormat.forceOffsetForTests(null);
  timeFormat.forceClockForTests(true);
}

test('the time shown is the TV\'s own, not the web engine\'s an hour ahead', function () {
  try {
    noTv();
    var winter = Date.UTC(2026, 11, 15, 18, 5);
    assert.equal(timeFormat.timeText(winter), '19:05', 'without tizen.time: the engine\'s UTC+1');
    tv({});
    assert.equal(timeFormat.tvOffsetMinutes(winter), 0);
    assert.equal(timeFormat.timeText(winter), '18:05');
  } finally { noTv(); }
});

test('a programme after the change to summer time gets that day\'s offset', function () {
  try {
    tv({});
    var before = Date.UTC(2026, 2, 28, 20, 0);
    var after = Date.UTC(2026, 2, 29, 20, 0);
    assert.equal(timeFormat.timeText(before), '20:00');
    assert.equal(timeFormat.timeText(after), '21:00');
  } finally { noTv(); }
});

test('with no TZDate, the TV\'s offset now is used', function () {
  try {
    tv({ noTZDate: true, offsetOf: function () { return 330; } });
    assert.equal(timeFormat.timeText(Date.UTC(2026, 11, 15, 18, 5)), '23:35');
  } finally { noTv(); }
});

test('the day and date are the TV\'s: past its midnight, the next day', function () {
  try {
    timeFormat.forceOffsetForTests(-300);
    // 02:30 UTC on Wednesday 16 December is 21:30 on Tuesday the 15th five hours behind.
    var ms = Date.UTC(2026, 11, 16, 2, 30);
    assert.match(timeFormat.dayAndDateText(ms), /Tuesday.*15|15.*Tuesday/);
    assert.equal(words.shortTime(ms), '21:30');
    assert.equal(words.mediumDate(ms), '15 Dec 2026');
    assert.equal(words.daysBetween(ms, Date.UTC(2026, 11, 16, 4, 59)), 0, 'still the 15th on the TV');
    assert.equal(words.daysBetween(ms, Date.UTC(2026, 11, 16, 5, 0)), 1, 'midnight on the TV');
  } finally { noTv(); }
});

test('the records get the TV\'s zone and the engine\'s, which can differ', function () {
  try {
    tv({});
    var facts = timeFormat.timeZoneFacts();
    assert.equal(facts.tv, 'Europe/London');
    assert.equal(facts.browserOffsetMin, 60);
    assert.equal(facts.tvOffsetMin, london(Date.now()));
  } finally { noTv(); }
});

test('Casablanca: GMT from 20 September 2026, even on a TV whose zone data still says GMT+1', function () {
  try {
    tv({ zone: 'Africa/Casablanca', offsetOf: casablancaBefore2026 });
    assert.equal(timeFormat.timeText(Date.UTC(2026, 8, 20, 0, 59)), '01:59', 'GMT+1 until 02:00 on the 20th');
    assert.equal(timeFormat.timeText(Date.UTC(2026, 8, 20, 1, 0)), '01:00', 'then back to 01:00 GMT');
    assert.equal(timeFormat.timeText(Date.UTC(2026, 11, 15, 18, 5)), '18:05', 'December: GMT, not GMT+1');
    assert.equal(timeFormat.timeText(Date.UTC(2027, 1, 20, 18, 5)), '18:05', 'no Ramadan change any more');
    assert.equal(timeFormat.timeText(Date.UTC(2026, 5, 1, 18, 5)), '19:05', 'before: the TV\'s GMT+1');
    assert.equal(words.mediumDate(Date.UTC(2026, 11, 31, 23, 30)), '31 Dec 2026', 'not yet the new year');
    tv({ zone: 'Africa/El_Aaiun', offsetOf: casablancaBefore2026 });
    assert.equal(timeFormat.timeText(Date.UTC(2026, 11, 15, 18, 5)), '18:05');
  } finally { noTv(); }
});

test('the newer rule is for the zones it names only, and the records say when it applies', function () {
  try {
    assert.equal(timeFormat.newerRuleOffset('Africa/Casablanca', Date.UTC(2026, 11, 15)), 0);
    assert.equal(timeFormat.newerRuleOffset('Africa/Casablanca', Date.UTC(2026, 5, 1)), null);
    assert.equal(timeFormat.newerRuleOffset('Europe/Madrid', Date.UTC(2026, 11, 15)), null);
    assert.equal(timeFormat.newerRuleOffset(null, Date.UTC(2026, 11, 15)), null);
    tv({ zone: 'Africa/Casablanca', offsetOf: function () { return 60; } });
    var facts = timeFormat.timeZoneFacts();
    assert.equal(facts.tv, 'Africa/Casablanca');
    assert.equal(facts.tvSaysMin, 60, 'what the TV\'s own data says');
    assert.equal(facts.tvOffsetMin, 0, 'what is shown');
    assert.equal(facts.newerRule, true);
  } finally { noTv(); }
});
