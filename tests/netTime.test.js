// The exact time, checked on the internet (src/app/netTime.ts): the moment and the zone's offset from a
// time service, kept on the monotonic clock, overruling the TV's clock and zone data where they are off.
'use strict';
var test = require('node:test');
var assert = require('node:assert/strict');

process.env.TZ = 'UTC';
require('./fakePage');
var netTime = require('../build/app/netTime');
var timeFormat = require('../build/platform/timeFormat');
var records = require('../build/app/records');

var REAL = Date.UTC(2026, 11, 15, 18, 5, 0, 123);
var ADDRESS = '203.0.113.9';

/** A TV in [zone] whose own zone data says [offsetMin]. */
function fakeTv(zone, offsetMin) {
  global.window.tizen = {
      time: {
        getTimeFormat: function () { return 'H:m:s'; },
        getLocalTimezone: function () { return zone; },
        getCurrentDateTime: function () {
          var local = new Date(Date.now() + offsetMin * 60000);
          var utc = new Date(Date.now());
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
            getUTCMinutes: function () { return utc.getUTCMinutes(); }
          };
        }
      }
  };
}

function worldTime(zone, offset, extra) {
  var sign = offset < 0 ? '-' : '+';
  var a = Math.abs(offset);
  var text = sign + (a / 60 < 10 ? '0' : '') + Math.floor(a / 60) + ':' + (a % 60 < 10 ? '0' : '') + (a % 60);
  var local = new Date(REAL + offset * 60000).toISOString().replace('Z', '456') + text;
  var body = {
    abbreviation: '-03', client_ip: ADDRESS, datetime: local, day_of_week: 2, day_of_year: 349, dst: false,
    dst_from: null, dst_offset: 0, dst_until: null, raw_offset: offset * 60, timezone: zone,
    unixtime: Math.floor(REAL / 1000), utc_datetime: new Date(REAL).toISOString().replace('Z', '456+00:00'),
    utc_offset: text, week_number: 51
  };
  for (var k in extra || {}) body[k] = extra[k];
  return JSON.stringify(body);
}

function ok(body) {
  return { method: 'xhr', available: true, status: 200, body: body, error: null, timedOut: false };
}
var FAILED = { method: 'xhr', available: true, status: 0, body: null, error: 'NetworkError', timedOut: false };

/** Clocks the test moves: the TV's clock [wallMs], the monotonic one [monoMs]; answers by URL. */
function setup(o) {
  netTime.resetForTests();
  timeFormat.forceOffsetForTests(null);
  records.clearAll();
  var state = { wall: o.wall, mono: 1000, asked: [], timers: [] };
  netTime.setForTests({
    wall: function () { return state.wall; },
    mono: function () { return state.mono; },
    send: function (url) {
      state.asked.push(url);
      state.mono += 40;
      state.wall += 40;
      var answer = o.answer(url);
      return Promise.resolve(answer || FAILED);
    },
    later: function (fn, ms) { state.timers.push({ fn: fn, ms: ms }); return state.timers.length; }
  });
  return state;
}

function done() {
  netTime.resetForTests();
  timeFormat.forceOffsetForTests(null);
  delete global.window.tizen;
}

test('a World Time API answer is read, and anything else is not', function () {
  var a = netTime.readWorldTime(worldTime('Africa/Casablanca', 0));
  assert.equal(a.utcMs, REAL);
  assert.equal(a.offsetMin, 0);
  assert.equal(a.zone, 'Africa/Casablanca');
  var summer = netTime.readWorldTime(worldTime('Europe/London', 60, {
    dst: true, raw_offset: 0, dst_offset: 3600, dst_from: '2026-03-29T01:00:00+00:00', dst_until: '2026-10-25T01:00:00+00:00'
  }));
  assert.equal(summer.offsetMin, 60);
  assert.equal(summer.fromMs, Date.UTC(2026, 2, 29, 1));
  assert.equal(summer.untilMs, Date.UTC(2026, 9, 25, 1));
  var bySeconds = netTime.readWorldTime(JSON.stringify({ unixtime: 1797357900, raw_offset: 19800, dst: false }));
  assert.equal(bySeconds.utcMs, 1797357900000);
  assert.equal(bySeconds.offsetMin, 330);
  assert.equal(netTime.readWorldTime('<html>Bad gateway</html>'), null);
  assert.equal(netTime.readWorldTime('{}'), null);
  assert.equal(netTime.readWorldTime('{"unixtime": 5}'), null, 'a moment in 1970 is no answer');
  assert.equal(netTime.readWorldTime(worldTime('X/Y', 0, { utc_offset: '+01:07', raw_offset: 'x' })).offsetMin, null);
});

test('Cloudflare\'s trace gives the moment alone', function () {
  var t = netTime.readTrace('fl=29f1\nh=www.cloudflare.com\nip=' + ADDRESS + '\nts=1797357900.123\nvisit_scheme=https\n');
  assert.equal(t.utcMs, 1797357900123);
  assert.equal(t.offsetMin, null);
  assert.equal(netTime.readTrace('ts=12\n'), null);
  assert.equal(netTime.readTrace('nothing'), null);
});

test('only a zone that names a place is asked by name', function () {
  assert.equal(netTime.namesPlace('Africa/Casablanca'), true);
  assert.equal(netTime.namesPlace('America/Argentina/Buenos_Aires'), true);
  assert.equal(netTime.namesPlace('Etc/GMT-1'), false);
  assert.equal(netTime.namesPlace('GMT'), false);
  assert.equal(netTime.namesPlace('UTC'), false);
  assert.equal(netTime.namesPlace(null), false);
});

test('the zone\'s offset by its current rules overrules the TV\'s older data', async function () {
  try {
    // Brazil ended summer time in 2019; a TV whose data is older says -02:00 in December.
    fakeTv('America/Sao_Paulo', -120);
    var s = setup({ wall: REAL, answer: function (url) { return /worldtimeapi\.org\/api\/timezone\/America\/Sao_Paulo$/.test(url) ? ok(worldTime('America/Sao_Paulo', -180)) : null; } });
    assert.equal(timeFormat.timeText(netTime.exactNow()), '16:05', 'unchecked: the TV\'s');
    assert.equal(await netTime.checkNow(), true);
    assert.equal(s.asked.length, 1);
    assert.equal(timeFormat.timeText(netTime.exactNow()), '15:05');
    assert.equal(timeFormat.checkedZone().offsetMin, -180);
    var log = JSON.stringify(records.allLog());
    assert.match(log, /Time checked/);
    assert.match(log, /"overruled":true/);
    assert.equal(log.indexOf(ADDRESS), -1, 'the TV\'s address is not kept');
  } finally { done(); }
});

test('where the TV\'s data agrees, it is kept: it knows the zone\'s coming changes', async function () {
  try {
    fakeTv('Africa/Casablanca', 60);
    // The TV's data says GMT+1, MotionTV's newer rule GMT (timeFormat), the service GMT: they agree.
    setup({ wall: REAL, answer: function () { return ok(worldTime('Africa/Casablanca', 0)); } });
    assert.equal(await netTime.checkNow(), true);
    assert.equal(timeFormat.checkedZone(), null);
    assert.equal(timeFormat.timeText(netTime.exactNow()), '18:05');
  } finally { done(); }
});

test('a TV clock set an hour off by hand: the moment shown is the exact one', async function () {
  try {
    fakeTv('Europe/London', 0);
    var s = setup({ wall: REAL - 3600000, answer: function () { return ok(worldTime('Europe/London', 0)); } });
    assert.equal(timeFormat.timeText(netTime.exactNow()), '17:05');
    await netTime.checkNow();
    assert.ok(Math.abs(netTime.exactNow() - (REAL + 60)) < 100, 'the moment, carried on by the monotonic clock');
    assert.equal(timeFormat.timeText(netTime.exactNow()), '18:05');
    assert.ok(Math.abs(netTime.clockOffByMs() - 3600000) < 100);
    s.mono += 600000;
    s.wall += 600000;
    assert.equal(timeFormat.timeText(netTime.exactNow()), '18:15', 'ten minutes on');
    assert.match(JSON.stringify(records.allLog()), /"tvClockOffByS":3600/);
  } finally { done(); }
});

test('a TV that sets its clock after the check, or wakes from standby, keeps the exact time', async function () {
  try {
    fakeTv('Europe/London', 0);
    // Some TVs start at 1970 for half a minute.
    var s = setup({ wall: 30000, answer: function () { return ok(worldTime('Europe/London', 0)); } });
    netTime.startChecking(function () {});
    await netTime.checkNow();
    assert.ok(Math.abs(netTime.exactNow() - (REAL + 40)) < 100);
    // The TV's clock arrives: the clocks disagree, the TV's (now set) is shown and checked again.
    s.wall = REAL + 5000;
    s.mono += 5000;
    var before = s.timers.length;
    assert.ok(Math.abs(netTime.exactNow() - (REAL + 5000)) < 100);
    assert.equal(s.timers.length, before + 1);
    assert.equal(s.timers[s.timers.length - 1].ms, 0, 'checked again at once');
    // The service's answer says the TV is now 5 s ahead (the answer is the same moment as before).
    await netTime.checkNow();
    assert.ok(Math.abs(netTime.clockOffByMs() + 5020) < 5);
    // Standby: the monotonic clock stood still for two hours, the TV's did not. The TV's clock is
    // shown, as far off as last checked, until the check asked for again answers.
    s.wall += 2 * 3600000;
    before = s.timers.length;
    assert.ok(Math.abs(netTime.exactNow() - (s.wall - 5020)) < 5);
    assert.equal(s.timers.length, before + 1, 'checked again');
    // Back to the app after standby: checked again too, though the monotonic clock stood still.
    before = s.timers.length;
    netTime.appVisible();
    assert.equal(s.timers.length, before + 1);
  } finally { done(); }
});

test('when the first service fails, the next is asked; a zone that is no place is asked by address', async function () {
  try {
    fakeTv('Etc/GMT-1', 60);
    var s = setup({ wall: REAL, answer: function (url) { return /time\.now\/developer\/api\/ip$/.test(url) ? ok(worldTime('Europe/Paris', 60)) : null; } });
    assert.equal(await netTime.checkNow(), true);
    assert.deepEqual(s.asked, ['https://worldtimeapi.org/api/ip', 'https://time.now/developer/api/ip']);
  } finally { done(); }
});

test('with no time service, Cloudflare gives the moment and the TV\'s zone the offset', async function () {
  try {
    fakeTv('Europe/London', 0);
    var s = setup({ wall: REAL - 120000, answer: function (url) { return /cloudflare/.test(url) ? ok('h=www.cloudflare.com\nts=' + (REAL / 1000) + '\n') : null; } });
    assert.equal(await netTime.checkNow(), true);
    assert.equal(s.asked.length, 3);
    assert.equal(timeFormat.checkedZone(), null);
    assert.equal(timeFormat.timeText(netTime.exactNow()), '18:05');
  } finally { done(); }
});

test('offline: the TV\'s own time, and checks again after 1, 5, 15 and then every 30 minutes', async function () {
  try {
    fakeTv('Europe/London', 0);
    var s = setup({ wall: REAL, answer: function () { return null; } });
    netTime.startChecking(function () {});
    var waits = [];
    for (var i = 0; i < 5; i++) {
      var t = s.timers[s.timers.length - 1];
      waits.push(t.ms);
      t.fn();
      await new Promise(function (r) { setImmediate(r); });
      await new Promise(function (r) { setImmediate(r); });
    }
    assert.deepEqual(waits, [0, 60000, 300000, 900000, 1800000]);
    assert.equal(netTime.exactNow(), s.wall);
    assert.match(JSON.stringify(records.allLog()), /Time not checked/);
  } finally { done(); }
});

test('after a check, the next is six hours on; a slow answer is not taken', async function () {
  try {
    fakeTv('Europe/London', 0);
    var slow = true;
    var s = setup({ wall: REAL, answer: function () { if (slow) s.mono += 20000; return ok(worldTime('Europe/London', 0)); } });
    assert.equal(await netTime.checkNow(), false, 'an answer 20 s late says too little');
    slow = false;
    netTime.startChecking(function () {});
    s.timers[s.timers.length - 1].fn();
    await new Promise(function (r) { setImmediate(r); });
    await new Promise(function (r) { setImmediate(r); });
    assert.equal(s.timers[s.timers.length - 1].ms, 6 * 3600000);
  } finally { done(); }
});
