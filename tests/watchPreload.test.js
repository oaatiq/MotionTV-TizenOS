// Which channel the Watch screen asks to be loaded in advance: while zapping, the next one the same way;
// after a channel picked another way, its neighbour in the last zap's direction, only when Setup asks.
'use strict';
var test = require('node:test');
var assert = require('node:assert/strict');
var page = require('./fakePage');

page.fake(true);
global.document.getElementById = function () { return null; };
var screen = require('../build/app/screen');
var live = require('../build/app/live');
var settings = require('../build/app/settings');
page.fake(false);

function channel(n, name) {
  return { stableId: name + '#News', number: n, name: name, group: 'News', key: name + '#News', entry: { url: 'http://x/' + n, logo: null, name: name, tvgId: null, tvgName: null, guideShiftMin: null } };
}

function setup(afterPick) {
  page.reset();
  settings.update({ preloadNext: true, preloadAfterPick: afterPick, calibrationClock: false });
  var plays = [];
  var view = { channel: null, status: 'playing', busy: false, busyText: '', problem: null, retry: null, notice: '', message: '', errorCode: null };
  var root = { innerHTML: '', className: '', querySelectorAll: function () { return []; } };
  var deps = {
    playback: {
      view: function () { return view; },
      play: function (channel, selectedAt, reason, testId, next) { plays.push({ name: channel.name, reason: reason, next: next ? next.name : null }); },
      stop: function () {}, entered: function () {}
    },
    inventory: function () { return null; },
    context: {},
    exit: function () {}
  };
  var watch = new live.WatchScreen({ openSettings: function () {} });
  screen.start(root, deps, { render: function () { return ''; }, key: function () { return false; } });
  watch.channels = [channel(1, 'One'), channel(2, 'Two'), channel(3, 'Three'), channel(4, 'Four')];
  watch.currentIndex = 1;
  watch.loaded = true;
  screen.show(watch);
  page.advance(200);
  return { watch: watch, plays: plays };
}

/** Opens the list, moves the focus [moves] rows down (up when negative), and tunes that channel. */
function pick(watch, moves) {
  var t = page.clock.t;
  watch.key('ok', 'down', false, t);
  watch.key('ok', 'up', false, t + 50);
  for (var i = 0; i < Math.abs(moves); i++) watch.key(moves > 0 ? 'down' : 'up', 'down', false, t + 100 + i);
  // OK on a channel acts on letting go, as Android's RemoteOk (held past 500 ms: a favorite).
  watch.key('ok', 'down', false, t + 200);
  watch.key('ok', 'up', false, t + 250);
  page.advance(200);
}

function zap(watch, key) {
  watch.key(key, 'down', false, page.clock.t);
  watch.key(key, 'up', false, page.clock.t + 50);
  page.advance(2000);
}

function done() {
  settings.update({ preloadAfterPick: false });
  page.fake(false);
}

test('while zapping, the next channel the same way is the one loaded in advance', function () {
  var s = setup(false);
  try {
    zap(s.watch, 'chup');
    zap(s.watch, 'chdown');
    var last = s.plays.slice(-2);
    assert.deepEqual(last, [{ name: 'Three', reason: 'switch', next: 'Four' }, { name: 'Two', reason: 'switch', next: 'One' }]);
  } finally { done(); }
});

test('a step of a quick run that is still waiting for its frame is never handed to AVPlay', function () {
  var s = setup(false);
  try {
    var before = s.plays.length;
    s.watch.key('chup', 'down', false, page.clock.t);
    s.watch.key('chup', 'down', false, page.clock.t + 50);
    page.advance(2000);
    assert.deepEqual(s.plays.slice(before), [{ name: 'Four', reason: 'switch-run', next: 'One' }], 'only the channel the run stopped on');
  } finally { done(); }
});

test('by default, a channel picked from the list, or the first after entering Watch, gets nothing loaded', function () {
  var s = setup(false);
  try {
    assert.deepEqual(s.plays[0], { name: 'Two', reason: 'start', next: null });
    pick(s.watch, 1);
    assert.deepEqual(s.plays.pop(), { name: 'Three', reason: 'list', next: null });
  } finally { done(); }
});

test('asked in Setup, a pick gets its neighbour loaded: CH+ first, then the way the viewer last zapped', function () {
  var s = setup(true);
  try {
    assert.deepEqual(s.plays[0], { name: 'Two', reason: 'start', next: 'Three' });
    pick(s.watch, 1);
    assert.deepEqual(s.plays.pop(), { name: 'Three', reason: 'list', next: 'Four' });
    zap(s.watch, 'chdown');
    pick(s.watch, 1);
    assert.deepEqual(s.plays.pop(), { name: 'Three', reason: 'list', next: 'Two' });
  } finally { done(); }
});
