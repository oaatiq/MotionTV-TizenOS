// The waiting dots over the picture (#busy), with the Watch screen and the playback controller run together
// on a stand-in for AVPlay. Both know the 1.5 s grace (BUSY_GRACE_MS), playback for a stall and the screen for
// a start: each was right by itself while a stall's dots waited for the one and then the other, 3.2 s in all.
// On fakePage's hand-moved clock: nothing here says when a TV shows them.
'use strict';
var test = require('node:test');
var assert = require('node:assert/strict');
var page = require('./fakePage');

/** The page's #busy, as the screen sets it: its class, and the words beside the dots. */
var words = { textContent: '' };
var busy = { className: '', querySelector: function (q) { return q === '.busy-text' ? words : { innerHTML: '' }; } };

page.fake(true);
global.document.getElementById = function (id) { return id === 'busy' ? busy : null; };
var screen = require('../build/app/screen');
var live = require('../build/app/live');
var Playback = require('../build/app/playback').Playback;
var recovery = require('../build/core/recovery');
page.fake(false);

function channel(n, name) {
  return {
    stableId: name + '#News', number: n, name: name, group: 'News', key: name + '#News',
    entry: { url: 'http://x/' + n, logo: null, name: name, group: 'News', tvgId: null, tvgChno: null, tvgName: null, userAgent: null, referer: null, idName: null, guideShiftMin: null }
  };
}

var SETTINGS = { render: function () { return ''; }, key: function () { return false; } };

/** The TV on channel One, which has played for 2 s. */
function setup() {
  page.reset();
  var s = { sink: null, playtime: 0 };
  var player = {
    tune: function (_settings, sink) { s.sink = sink; s.playtime = 0; return 1; },
    stop: function () {}, preloadState: function () { return 'none'; }, letGoReason: function () { return null; },
    streamInfo: function () { return []; }, trackInfo: function () { return []; }
  };
  /** AVPlay says [name] of the channel it was handed last. */
  s.say = function (name, data) { s.sink({ tune: 1, at: page.clock.t, name: name, state: 'PLAYING', data: data === undefined ? null : data }); };
  /** That channel plays, or plays on, for [ms]: its play time moves on every 500 ms. */
  s.plays = function (ms) {
    for (var t = 0; t < ms; t += 500) {
      s.say('playtime', s.playtime);
      s.playtime += 500;
      page.advance(500);
    }
  };
  var playback = new Playback(player, screen.refresh, function () {}, undefined, {
    ask: function (_url, done) { done(recovery.readAnswer(0, '', '')); }
  });
  s.watch = new live.WatchScreen({ openSettings: function () { screen.show(SETTINGS); } });
  screen.start({ innerHTML: '', className: '', querySelectorAll: function () { return []; } }, { playback: playback, exit: function () {} }, SETTINGS);
  s.watch.channels = [channel(1, 'One'), channel(2, 'Two'), channel(3, 'Three')];
  s.watch.loaded = true;
  s.watch.currentIndex = 0;
  screen.show(s.watch);
  page.advance(200);
  s.plays(2000);
  return s;
}

function press(s, k) {
  s.watch.key(k, 'down', false, page.clock.t);
  s.watch.key(k, 'up', false, page.clock.t + 50);
}

/** CH+: the next channel is chosen, and handed to AVPlay 100 ms later (no animation frame comes here). */
function next(s) {
  press(s, 'chup');
  page.advance(100);
}

function dots() {
  return /^on\b/.test(busy.className);
}

/** Lets [ms] pass; when, in ms from now, the dots came or went meanwhile. */
function changes(ms) {
  var at = [];
  for (var t = 10; t <= ms; t += 10) {
    var was = dots();
    page.advance(10);
    if (dots() !== was) at.push(t);
  }
  return at;
}

/**
 * The dots come once within the next 4 s, [ms] from now or a redraw later, and stay. The page is drawn once
 * on the way, as when the banner goes or the clock moves: that neither brings them sooner nor puts them off.
 */
function comeAfter(ms, what) {
  assert.equal(dots(), false, what + ': not on yet');
  setTimeout(screen.refresh, ms / 2);
  var at = changes(4000);
  assert.equal(at.length, 1, what + ': on once, and on they stay (' + at.join(', ') + ' ms)');
  assert.ok(at[0] >= ms && at[0] <= ms + 100, what + ': on after ' + at[0] + ' ms, not about ' + ms);
}

test('a channel that stalls as it plays: the dots 1.5 s after the stall began, once, and gone as it ends', function () {
  var s = setup();
  try {
    s.say('buffering-start');
    comeAfter(1500, 'a stall');
    s.say('buffering-complete');
    page.advance(100);
    assert.equal(dots(), false, 'gone with the stall');
    // A short one shows nothing, and the next is counted from its own beginning.
    s.plays(1000);
    s.say('buffering-start');
    assert.deepEqual(changes(1400), []);
    s.say('buffering-complete');
    s.plays(3000);
    assert.equal(dots(), false);
    s.say('buffering-start');
    comeAfter(1500, 'the next stall');
  } finally { page.fake(false); }
});

test('a channel that is starting: the dots only 1.5 s after it was chosen; a quick start shows the banner alone', function () {
  var s = setup();
  try {
    next(s);
    comeAfter(1400, 'a slow start');
    s.plays(500);
    assert.equal(dots(), false, 'gone with the first report');
    s.plays(1000);
    next(s);
    assert.deepEqual(changes(900), []);
    s.say('playtime', 0);
    assert.deepEqual(changes(3000), [], 'playing after 1 s: no dots');
  } finally { page.fake(false); }
});

test('a start still buffering at its first report: its dots with no gap, and still not before 1.5 s', function () {
  var s = setup();
  try {
    next(s);
    s.say('buffering-start');
    page.advance(2500);
    assert.equal(dots(), true);
    s.say('playtime', 0);
    assert.deepEqual(changes(3000), [], 'they do not go and come back');
    s.say('buffering-complete');
    page.advance(100);
    assert.equal(dots(), false);
    s.plays(1000);
    // Reported playing 0.6 s after it was chosen: a stall by then, but not one that has lasted 1.5 s.
    next(s);
    s.say('buffering-start');
    page.advance(500);
    s.say('playtime', 0);
    comeAfter(900, 'a start reported early');
  } finally { page.fake(false); }
});

test('a channel tried again: the reason, its icon and the dots at once; a stall that is not over goes on to them with no gap', function () {
  var s = setup();
  try {
    s.say('error', { stage: 'playback', code: 'PLAYER_ERROR_CONNECTION_FAILED', detail: 'x' });
    page.advance(100);
    assert.equal(busy.className, 'on with-text with-icon');
    assert.equal(words.textContent, recovery.CONNECTION_INTERRUPTED);
    page.advance(1000);
    s.plays(2000);
    assert.equal(dots(), false);
    s.say('buffering-start');
    page.advance(1600);
    assert.equal(busy.className, 'on');
    // Looked at once a second: given up 8 to 9 s after it began.
    assert.deepEqual(changes(7600), []);
    assert.equal(busy.className, 'on with-text with-icon', 'given up, and tried again');
  } finally { page.fake(false); }
});

test('a background try still buffering at its first report: the dots as the reconnecting screen goes', function () {
  var s = setup();
  try {
    // A stream that does not play gets two quick tries, then the reconnecting screen and a try every 30 s.
    for (var i = 0; i < 3; i++) {
      s.say('error', { stage: 'prepare', code: 'PLAYER_ERROR_NOT_SUPPORTED_FORMAT', detail: 'x' });
      page.advance(2100);
    }
    assert.match(s.watch.render(), /class="rc-screen"/);
    assert.equal(dots(), false, 'it has dots of its own');
    page.advance(30000);
    s.say('buffering-start');
    s.say('playtime', 0);
    page.advance(100);
    assert.doesNotMatch(s.watch.render(), /class="rc-screen"/);
    assert.equal(dots(), true);
  } finally { page.fake(false); }
});

test('no dots over the channel list, the number entry or the ring of OK held; back on the picture, they are there', function () {
  var s = setup();
  try {
    press(s, 'ok');
    assert.equal(s.watch.overlay, 'list');
    s.say('buffering-start');
    assert.deepEqual(changes(2000), [], 'the list');
    press(s, 'ok'); // on the channel on: the list closes
    page.advance(100);
    assert.equal(s.watch.overlay, 'none');
    assert.equal(dots(), true, 'waited for all along');
    press(s, '3');
    page.advance(100);
    assert.equal(dots(), false, 'the number entry');
    press(s, 'back');
    page.advance(100);
    assert.equal(dots(), true);
    // Nothing is drawn as the ring comes, 0.4 s into the press.
    s.watch.key('ok', 'down', false, page.clock.t);
    page.advance(420);
    assert.equal(dots(), false, 'the ring');
    s.watch.key('ok', 'up', false, page.clock.t);
    page.advance(100);
    assert.equal(s.watch.overlay, 'list');
    assert.equal(dots(), false);
  } finally { page.fake(false); }
});

test('a channel chosen again after its dots were on, back from Settings or by its number: 1.5 s from then', function () {
  var s = setup();
  try {
    s.say('buffering-start');
    page.advance(2000);
    assert.equal(dots(), true);
    press(s, 'menu');
    assert.equal(dots(), false);
    page.advance(3000);
    screen.show(s.watch);
    comeAfter(1500, 'back from Settings');
    press(s, '1');
    page.advance(500);
    press(s, 'ok');
    comeAfter(1500, 'its number typed');
  } finally { page.fake(false); }
});
