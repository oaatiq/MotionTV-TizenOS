// A page for the app's modules under Node: storage, events, and a clock with timers that a test moves
// by hand. Not a test itself (the suite runs tests/*.test.js).
'use strict';

var clock = { t: 1000 };
var timers = [];
var nextTimer = 1;

function fakeSetTimeout(fn, ms) {
  var id = nextTimer++;
  timers.push({ id: id, at: clock.t + Math.max(0, ms || 0), fn: fn, every: 0 });
  return id;
}
function fakeSetInterval(fn, ms) {
  var id = nextTimer++;
  timers.push({ id: id, at: clock.t + ms, fn: fn, every: ms });
  return id;
}
function fakeClear(id) {
  timers = timers.filter(function (x) { return x.id !== id; });
}

/** Moves the clock on by [ms], running every timer that falls due, in order. */
function advance(ms) {
  var end = clock.t + ms;
  for (;;) {
    var due = null;
    for (var i = 0; i < timers.length; i++) {
      if (timers[i].at <= end && (!due || timers[i].at < due.at || (timers[i].at === due.at && timers[i].id < due.id))) due = timers[i];
    }
    if (!due) break;
    clock.t = due.at;
    if (due.every) due.at += due.every;
    else fakeClear(due.id);
    due.fn();
  }
  clock.t = end;
}

var storage = {};
global.window = {
  localStorage: {
    getItem: function (k) { return Object.prototype.hasOwnProperty.call(storage, k) ? storage[k] : null; },
    setItem: function (k, v) { storage[k] = String(v); },
    removeItem: function (k) { delete storage[k]; }
  },
  addEventListener: function () {}
};
global.document = { addEventListener: function () {}, hidden: false };
Object.defineProperty(global, 'performance', { value: { now: function () { return clock.t; } }, configurable: true, writable: true });

var realTimers = { setTimeout: setTimeout, setInterval: setInterval, clearTimeout: clearTimeout, clearInterval: clearInterval };
var realRandom = Math.random;

/** Puts the hand-moved timers in place of the real ones (and every random wait at its full length), or back. */
function fake(on) {
  global.setTimeout = on ? fakeSetTimeout : realTimers.setTimeout;
  global.setInterval = on ? fakeSetInterval : realTimers.setInterval;
  global.clearTimeout = on ? fakeClear : realTimers.clearTimeout;
  global.clearInterval = on ? fakeClear : realTimers.clearInterval;
  Math.random = on ? function () { return 0.9999999; } : realRandom;
}

/** A fresh start: no timers, the clock at 1 s, the hand-moved timers in place. */
function reset() {
  fake(true);
  timers = [];
  clock.t = 1000;
}

module.exports = {
  clock: clock,
  advance: advance,
  fake: fake,
  reset: reset,
  storage: storage,
  pending: function () { return timers.length; }
};
