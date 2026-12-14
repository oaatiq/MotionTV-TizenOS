// The playback controller against a stand-in for AVPlay, on a clock the test moves by hand: that a
// channel is kept on screen as FluxTV keeps it, that the screen says only what it must, and that
// leaving Watch stops every timer and frees the player.
'use strict';
var test = require('node:test');
var assert = require('node:assert/strict');

var page = require('./fakePage');
var clock = page.clock;
var advance = page.advance;

page.fake(true);
var records = require('../build/app/records');
var Playback = require('../build/app/playback').Playback;
page.fake(false);

// ---- a stand-in for AVPlay ----

function FakePlayer() {
  this.tunes = [];
  this.stops = 0;
  this.preloads = [];
}
FakePlayer.prototype.preload = function (settings) { this.preloads.push(settings.url); return true; };
FakePlayer.prototype.canPreload = function () { return true; };
FakePlayer.prototype.tune = function (settings, sink) {
  var tune = { id: this.tunes.length + 1, url: settings.url, buffer: settings.buffer, sink: sink, at: clock.t };
  this.tunes.push(tune);
  return tune.id;
};
FakePlayer.prototype.stop = function () { this.stops++; };

var CHANNEL = {
  number: 7, name: 'Seven', group: 'News', key: 'seven',
  entry: {
    name: 'Seven', url: 'http://example.com/live/seven.m3u8', logo: null, group: 'News', tvgId: null, tvgChno: null,
    userAgent: null, referer: null, idName: null, tvgName: null, guideShiftMin: null
  }
};

function setup(allowPreload) {
  page.reset();
  var player = new FakePlayer();
  var changes = { n: 0 };
  var saver = [];
  var playback = new Playback(player, function () { changes.n++; }, function (on) { saver.push(on); },
    function () { return allowPreload !== false; });
  return { player: player, playback: playback, changes: changes, saver: saver };
}

/** AVPlay says [name] about its latest tune. */
function say(player, name, data) {
  var tune = player.tunes[player.tunes.length - 1];
  tune.sink({ tune: tune.id, at: clock.t, name: name, state: 'PLAYING', data: data === undefined ? null : data });
}

/** The latest tune plays, or plays on: its play time moves on every 500 ms for [ms]. */
function plays(player, ms) {
  var tune = player.tunes[player.tunes.length - 1];
  if (tune.playtime === undefined) {
    tune.playtime = 0;
    say(player, 'playtime', 0);
  }
  for (var t = 500; t <= ms; t += 500) {
    advance(500);
    tune.playtime += 500;
    say(player, 'playtime', tune.playtime);
  }
}

function tuneTimes(player) {
  return player.tunes.map(function (t) { return t.at; });
}

function done() {
  page.fake(false);
}

test('a channel that will not start is tried after 1, 2, 4, 8, 15 and 15 s, with the dots on, then its problem is shown', function () {
  var s = setup();
  try {
    s.playback.play(CHANNEL, 1000, 'switch', null);
    assert.equal(s.playback.view().busy, true);
    var start = clock.t;
    var gaps = [];
    for (var i = 0; i < 6; i++) {
      say(s.player, 'error', { stage: 'prepare', code: 'PLAYER_ERROR_CONNECTION_FAILED', detail: 'x' });
      var before = s.player.tunes.length;
      var waited = 0;
      while (s.player.tunes.length === before) { advance(100); waited += 100; }
      gaps.push(waited);
      assert.equal(s.playback.view().problem, null, 'no problem shown while tries are left');
    }
    assert.deepEqual(gaps, [1000, 2000, 4000, 8000, 15000, 15000]);
    say(s.player, 'error', { stage: 'prepare', code: 'PLAYER_ERROR_CONNECTION_FAILED', detail: 'x' });
    var view = s.playback.view();
    assert.equal(view.status, 'failed');
    assert.equal(view.busy, false);
    assert.equal(view.problem.title, 'The connection to this channel keeps failing.');
    assert.equal(view.problem.healing, true);
    assert.ok(clock.t - start >= 45000);
    // Then once every 30 s, under the problem shown.
    var tunes = s.player.tunes.length;
    advance(29900);
    assert.equal(s.player.tunes.length, tunes);
    advance(200);
    assert.equal(s.player.tunes.length, tunes + 1);
    assert.equal(s.playback.view().status, 'failed', 'a heal try keeps the problem on screen');
    plays(s.player, 1000);
    assert.equal(s.playback.view().status, 'playing');
    assert.equal(s.playback.view().problem, null);
  } finally { done(); }
});

test('a channel the provider does not have gets two tries, then says so', function () {
  var s = setup();
  try {
    s.playback.play(CHANNEL, 1000, 'switch', null);
    say(s.player, 'error', { stage: 'prepare', code: 'PLAYER_ERROR_NO_SUCH_FILE', detail: '404' });
    advance(1000);
    say(s.player, 'error', { stage: 'prepare', code: 'PLAYER_ERROR_NO_SUCH_FILE', detail: '404' });
    advance(2000);
    say(s.player, 'error', { stage: 'prepare', code: 'PLAYER_ERROR_NO_SUCH_FILE', detail: '404' });
    assert.equal(s.player.tunes.length, 3);
    assert.equal(s.playback.view().problem.title, 'The provider does not have this channel.');
  } finally { done(); }
});

test('a start with no picture and no error is started again after 15 s', function () {
  var s = setup();
  try {
    s.playback.play(CHANNEL, 1000, 'switch', null);
    advance(14000);
    assert.equal(s.player.tunes.length, 1);
    advance(1000);
    assert.equal(s.playback.view().busy, true);
    advance(1000);
    assert.equal(s.player.tunes.length, 2, 'the first try comes 1 s after the timeout');
  } finally { done(); }
});

test('a short stall shows nothing; past 1.5 s the dots; past 8 s with no refill the channel is started again', function () {
  var s = setup();
  try {
    s.playback.play(CHANNEL, 1000, 'switch', null);
    plays(s.player, 3000);
    assert.equal(s.playback.view().busy, false);
    say(s.player, 'buffering-start');
    advance(1000);
    assert.equal(s.playback.view().status, 'stalled');
    assert.equal(s.playback.view().busy, false);
    advance(600);
    assert.equal(s.playback.view().busy, true);
    assert.equal(s.playback.view().busyText, '', 'still playing: nothing to explain');
    advance(6300);
    assert.equal(s.playback.view().errorCode, null);
    advance(200);
    assert.equal(s.playback.view().errorCode, 'STALL_TIMEOUT', '8 s after the stall began');
    assert.equal(s.player.tunes.length, 1);
    advance(1000);
    assert.equal(s.player.tunes.length, 2);
    assert.equal(s.playback.view().busyText, 'Reconnecting…', 'the picture was lost');
  } finally { done(); }
});

test('a stall whose buffer keeps filling is waited out, up to 30 s', function () {
  var s = setup();
  try {
    s.playback.play(CHANNEL, 1000, 'switch', null);
    plays(s.player, 2000);
    say(s.player, 'buffering-start');
    for (var p = 0; p < 40 && s.playback.view().errorCode === null; p++) {
      advance(1000);
      say(s.player, 'buffering-progress', Math.min(99, (p + 1) * 3));
    }
    assert.equal(s.playback.view().errorCode, 'STALL_TIMEOUT');
    assert.equal(p, 30, 'gave up after ' + p + ' s');
  } finally { done(); }
});

test('a stall that ends counts towards "Slow connection", said after three in two minutes', function () {
  var s = setup();
  try {
    s.playback.play(CHANNEL, 1000, 'switch', null);
    plays(s.player, 2000);
    for (var i = 0; i < 3; i++) {
      assert.equal(s.playback.view().notice, '');
      say(s.player, 'buffering-start');
      advance(1200);
      say(s.player, 'buffering-complete');
      plays(s.player, 10000);
    }
    assert.equal(s.playback.view().notice, 'Slow connection');
    assert.equal(s.playback.view().status, 'playing');
  } finally { done(); }
});

test('a play time that stops moving for 8 s without buffering is a hung player', function () {
  var s = setup();
  try {
    s.playback.play(CHANNEL, 1000, 'switch', null);
    plays(s.player, 2000);
    advance(7000);
    assert.equal(s.playback.view().errorCode, null);
    advance(1500);
    assert.equal(s.playback.view().errorCode, 'FROZEN');
  } finally { done(); }
});

test('a live stream that ends after 10 s of play is connected again at once; earlier, after the usual wait', function () {
  var s = setup();
  try {
    s.playback.play(CHANNEL, 1000, 'switch', null);
    plays(s.player, 11000);
    say(s.player, 'stream-completed');
    advance(0);
    assert.equal(s.player.tunes.length, 2);
    plays(s.player, 2000);
    say(s.player, 'stream-completed');
    advance(0);
    assert.equal(s.player.tunes.length, 2);
    advance(2000);
    assert.equal(s.player.tunes.length, 3);
  } finally { done(); }
});

test('20 s of steady play makes the tries whole again', function () {
  var s = setup();
  try {
    s.playback.play(CHANNEL, 1000, 'switch', null);
    for (var i = 0; i < 5; i++) {
      say(s.player, 'error', { stage: 'prepare', code: 'PLAYER_ERROR_CONNECTION_FAILED', detail: 'x' });
      advance(16000);
    }
    plays(s.player, 21000);
    say(s.player, 'error', { stage: 'playback', code: 'PLAYER_ERROR_CONNECTION_FAILED', detail: 'x' });
    var before = s.player.tunes.length;
    advance(1000);
    assert.equal(s.player.tunes.length, before + 1, 'the next try waits 1 s again');
  } finally { done(); }
});

test('a channel lost with no network waits for it, says so, and plays as soon as it is back', function () {
  var s = setup();
  try {
    s.playback.play(CHANNEL, 1000, 'switch', null);
    plays(s.player, 3000);
    s.playback.networkChanged(false);
    advance(2000);
    assert.equal(s.playback.view().notice, '', 'a short loss is no news');
    advance(1100);
    assert.equal(s.playback.view().notice, 'No network connection');
    say(s.player, 'error', { stage: 'playback', code: 'PLAYER_ERROR_CONNECTION_FAILED', detail: 'x' });
    advance(60000);
    assert.equal(s.player.tunes.length, 1, 'no tries spent while offline');
    assert.equal(s.playback.view().problem.title, 'No network connection.');
    assert.equal(s.playback.view().notice, '', 'said once, in the middle, not in the corner too');
    assert.ok(s.player.stops >= 1, 'the failed player is let go');
    s.playback.networkChanged(true);
    assert.equal(s.player.tunes.length, 2);
    assert.equal(s.playback.view().problem, null);
  } finally { done(); }
});

test('leaving Watch stops every timer and frees the player', function () {
  var s = setup();
  try {
    s.playback.play(CHANNEL, 1000, 'switch', null);
    say(s.player, 'error', { stage: 'prepare', code: 'PLAYER_ERROR_CONNECTION_FAILED', detail: 'x' });
    var stops = s.player.stops;
    s.playback.stop('left Watch');
    assert.ok(s.player.stops > stops);
    records.flush(); // the records' own save is not the player's
    advance(0);
    assert.equal(page.pending(), 0, 'no timer left: ' + page.pending());
    advance(120000);
    assert.equal(s.player.tunes.length, 1);
    assert.equal(s.playback.view().status, 'idle');
    assert.equal(s.saver[s.saver.length - 1], true, 'the screen saver may come back');
  } finally { done(); }
});

test("a test tune is never tried again, and waits for AVPlay's own verdict", function () {
  var s = setup();
  try {
    s.playback.play(CHANNEL, 1000, 'reference', 'P0-03');
    advance(30000);
    say(s.player, 'error', { stage: 'prepare', code: 'PLAYER_ERROR_CONNECTION_FAILED', detail: 'x' });
    advance(60000);
    assert.equal(s.player.tunes.length, 1);
    assert.equal(s.playback.view().status, 'failed');
    var last = records.allResults().filter(function (r) { return r.kind === 'tune'; }).pop();
    assert.equal(last.errorCode, 'PLAYER_ERROR_CONNECTION_FAILED');
  } finally { done(); }
});

test('only the viewer’s own changes count as switch times', function () {
  var s = setup();
  try {
    s.playback.entered();
    s.playback.play(CHANNEL, 1000, 'start', null);
    plays(s.player, 3000);
    s.playback.play(CHANNEL, clock.t, 'switch', null);
    advance(800);
    plays(s.player, 3000);
    say(s.player, 'error', { stage: 'playback', code: 'PLAYER_ERROR_CONNECTION_FAILED', detail: 'x' });
    advance(1000);
    plays(s.player, 3000);
    var tunes = records.allResults().filter(function (r) { return r.kind === 'tune'; }).slice(-3);
    assert.deepEqual(tunes.map(function (r) { return r.timing.reason; }), ['start', 'switch', 'auto-retry']);
    assert.ok(tunes[0].startupMs !== null);
    assert.equal(tunes[1].channelSwitchMs, 800);
    assert.equal(tunes[2].channelSwitchMs, null);
    assert.equal(tunes[2].startupMs, null);
  } finally { done(); }
});

var NEXT = {
  number: 8, name: 'Eight', group: 'News', key: 'eight',
  entry: {
    name: 'Eight', url: 'http://example.com/live/eight.m3u8', logo: null, group: 'News', tvgId: null, tvgChno: null,
    userAgent: null, referer: null, idName: null, tvgName: null, guideShiftMin: null
  }
};

test('while zapping, the next channel is loaded in advance once the one on plays, and only once', function () {
  var s = setup();
  try {
    s.playback.play(CHANNEL, 1000, 'switch', null, NEXT);
    say(s.player, 'playtime', 0);
    assert.deepEqual(s.player.preloads, [], 'not before the picture moves');
    plays(s.player, 3000);
    assert.deepEqual(s.player.preloads, ['http://example.com/live/eight.m3u8']);
  } finally { done(); }
});

test('a play time that never moves still gets the next channel loaded, a second after the first report', function () {
  var s = setup();
  try {
    s.playback.play(CHANNEL, 1000, 'switch', null, NEXT);
    say(s.player, 'playtime', 0);
    advance(2000);
    assert.deepEqual(s.player.preloads, ['http://example.com/live/eight.m3u8']);
  } finally { done(); }
});

test('nothing is loaded in advance when not zapping, when switched off, or when the channel fails', function () {
  var s = setup();
  try {
    s.playback.play(CHANNEL, 1000, 'list', null, null);
    plays(s.player, 3000);
    assert.deepEqual(s.player.preloads, []);
  } finally { done(); }
  s = setup(false);
  try {
    s.playback.play(CHANNEL, 1000, 'switch', null, NEXT);
    plays(s.player, 3000);
    assert.deepEqual(s.player.preloads, []);
  } finally { done(); }
  s = setup();
  try {
    s.playback.play(CHANNEL, 1000, 'switch', null, NEXT);
    say(s.player, 'error', { stage: 'prepare', code: 'PLAYER_ERROR_CONNECTION_FAILED', detail: 'x' });
    advance(5000);
    assert.deepEqual(s.player.preloads, [], 'a try is not a zap');
  } finally { done(); }
});

test('a change to a channel loaded in advance is recorded as such', function () {
  var s = setup();
  try {
    s.playback.entered();
    s.playback.play(CHANNEL, 1000, 'start', null, null);
    plays(s.player, 3000);
    s.playback.play(NEXT, clock.t, 'switch', null, null);
    say(s.player, 'preload-used', { heldMs: 5200, prepared: true });
    advance(500);
    plays(s.player, 3000);
    var last = records.allResults().filter(function (r) { return r.kind === 'tune'; }).pop();
    assert.deepEqual(last.timing.preload, { heldMs: 5200, prepared: true });
    assert.equal(last.channelSwitchMs, 500);
  } finally { done(); }
});
