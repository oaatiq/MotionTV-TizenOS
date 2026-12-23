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
var recovery = require('../build/core/recovery');
page.fake(false);

// ---- a stand-in for AVPlay ----

function FakePlayer() {
  this.tunes = [];
  this.stops = 0;
  this.preloads = [];
  this.cancels = [];
}
FakePlayer.prototype.preload = function (settings) { this.preloads.push(settings.url); return true; };
FakePlayer.prototype.cancelPreload = function (reason) { this.cancels.push(reason); };
/** What AVPlay says is playing, and every track, when asked; set by the test. */
FakePlayer.prototype.streamInfo = function () { this.reads = (this.reads || 0) + 1; return this.streams || []; };
FakePlayer.prototype.trackInfo = function () { return this.tracks || []; };
FakePlayer.prototype.canPreload = function () { return true; };
/** What is loaded in advance for [url]: ready once the test sets [ready] to it. */
FakePlayer.prototype.preloadState = function (url) { return this.ready === url ? 'ready' : this.preloads.indexOf(url) >= 0 ? 'loading' : 'none'; };
/** Why the last preload was let go before a tune asked for it; set by the test. */
FakePlayer.prototype.letGoReason = function () { return this.letGo || null; };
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

/**
 * [allowPreload]: whether the next channel may be loaded in advance. [answer]: what the provider answers
 * a channel's address, as [status, reason, start] (none by default); [hint]: what the account's sign-in
 * says of a refusal.
 */
function setup(allowPreload, answer, hint) {
  page.reset();
  var player = new FakePlayer();
  var changes = { n: 0 };
  var saver = [];
  var asked = [];
  var accountAsked = { n: 0 };
  var playback = new Playback(player, function () { changes.n++; }, function (on) { saver.push(on); },
    function () { return allowPreload !== false; }, {
      ask: function (url, done) {
        asked.push({ url: url, stopsBefore: player.stops, at: clock.t });
        var a = answer || [0, '', ''];
        done(recovery.readAnswer(a[0], a[1], a[2]));
      },
      explainRefusal: function (done) { accountAsked.n++; done(hint === undefined ? null : hint); }
    });
  return { player: player, playback: playback, changes: changes, saver: saver, asked: asked, accountAsked: accountAsked };
}

/** AVPlay could not open the latest tune; the provider's answer, if asked, comes on the next turn. */
function cannotOpen(player, code) {
  say(player, 'error', { stage: 'prepare', code: code || 'PLAYER_ERROR_CONNECTION_FAILED', detail: 'x' });
  advance(0);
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
    cannotOpen(s.player);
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
    cannotOpen(s.player, 'PLAYER_ERROR_NO_SUCH_FILE');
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

test('a long stall that refills is not taken for a hung player as it ends, wherever the second falls', function () {
  [7000, 8500, 12000, 20000].forEach(function (ms) {
    for (var into = 0; into < 1000; into += 100) {
      var s = setup();
      try {
        s.playback.play(CHANNEL, 1000, 'switch', null);
        plays(s.player, 5000);
        advance(into);
        say(s.player, 'buffering-start');
        for (var at = 500; at <= ms; at += 500) {
          advance(500);
          say(s.player, 'buffering-progress', Math.round(99 * at / ms));
        }
        say(s.player, 'buffering-complete');
        advance(900); // the play time takes a moment to move on
        plays(s.player, 5000);
        assert.equal(s.playback.view().status, 'playing', ms + ' ms, ' + into + ' ms into the second');
        assert.equal(s.player.tunes.length, 1, 'never started again');
      } finally { done(); }
    }
  });
});

test('a player that hangs as a stall ends is still found, 8 s later; so is one that buffers on and off and never moves', function () {
  var s = setup();
  try {
    s.playback.play(CHANNEL, 1000, 'switch', null);
    plays(s.player, 5000);
    say(s.player, 'buffering-start');
    advance(6000);
    say(s.player, 'buffering-complete');
    advance(7000);
    assert.equal(s.playback.view().errorCode, null);
    advance(1500);
    assert.equal(s.playback.view().errorCode, 'FROZEN');
  } finally { done(); }
  s = setup();
  try {
    s.playback.play(CHANNEL, 1000, 'switch', null);
    plays(s.player, 5000);
    for (var ms = 0; ms < 120000 && s.player.tunes.length === 1; ms += 5000) {
      say(s.player, 'buffering-start');
      advance(3000);
      say(s.player, 'buffering-complete');
      advance(2000);
    }
    assert.equal(s.player.tunes.length, 2, 'started again');
    assert.equal(records.allResults().filter(function (r) { return r.kind === 'playback-error'; }).pop().code, 'FROZEN');
    assert.ok(ms <= 50000, 'given up after ' + ms + ' ms');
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

function tuneRecords() {
  return records.allResults().filter(function (r) { return r.kind === 'tune'; });
}

test('a play time that never moves from the first report: the channel is started again once, then left as it is', function () {
  var s = setup();
  try {
    var still = Object.assign({}, CHANNEL, { key: 'still' });
    var before = tuneRecords().length;
    s.playback.play(still, 1000, 'switch', null);
    say(s.player, 'playtime', 0);
    advance(7000);
    say(s.player, 'playtime', 0);
    assert.equal(tuneRecords().length, before, 'not said to play: nothing shows that it does');
    advance(1500);
    assert.equal(s.playback.view().errorCode, 'FROZEN');
    var first = tuneRecords().pop();
    assert.deepEqual([first.outcome, first.result, first.playbackSucceeded], ['failed', 'FAIL', false]);
    advance(1000);
    assert.equal(s.player.tunes.length, 2, 'started again');

    // The same again: a stream that reports it so, perhaps, its picture fine. It is not restarted for ever.
    say(s.player, 'playtime', 0);
    advance(5 * 60000);
    assert.equal(s.player.tunes.length, 2);
    assert.equal(s.playback.view().status, 'playing');
    var second = tuneRecords().pop();
    assert.deepEqual([second.outcome, second.result, second.playbackSucceeded], ['played', 'INCONCLUSIVE', null], 'neither a success nor a failure');

    // Chosen again, it is left alone; once it has been seen to move, one that stays put is a fault again.
    s.playback.play(still, clock.t, 'list', null);
    say(s.player, 'playtime', 0);
    advance(20000);
    assert.equal(s.player.tunes.length, 3);
    plays(s.player, 2000);
    assert.equal(tuneRecords().pop().result, 'INCONCLUSIVE', 'as it was recorded');
    s.playback.play(still, clock.t, 'list', null);
    say(s.player, 'playtime', 0);
    advance(10000);
    assert.equal(s.player.tunes.length, 5, 'started again');
  } finally { done(); }
});

test('a play time that never moves as the next channel loads: tried again alone, and it takes two to stop loading in advance', function () {
  var s = setup();
  try {
    s.playback.play(Object.assign({}, CHANNEL, { key: 'still-1' }), 1000, 'switch', null, NEXT);
    say(s.player, 'playtime', 0);
    advance(10000);
    assert.equal(s.player.tunes.length, 2);
    plays(s.player, 3000);
    assert.equal(s.player.preloads.length, 1, 'the next channel is not loaded again with it');
    assert.equal(s.playback.preloadPaused(), null, 'the stream may be at fault as well as the second player');
    s.playback.play(Object.assign({}, CHANNEL, { key: 'still-2' }), clock.t, 'switch', null, NEXT);
    say(s.player, 'playtime', 0);
    advance(10000);
    assert.match(s.playback.preloadPaused(), /was lost 2 times/);
  } finally { done(); }
});

test('a test tune whose play time never moves has failed, each time', function () {
  var s = setup();
  try {
    for (var i = 0; i < 2; i++) {
      s.playback.play(CHANNEL, clock.t, 'reference', 'P0-03');
      say(s.player, 'playtime', 0);
      advance(9000);
      assert.equal(s.playback.view().errorCode, 'FROZEN');
      assert.equal(tuneRecords().pop().result, 'FAIL');
    }
  } finally { done(); }
});

test('a start still buffering at its first report goes on: the dots stay, the next channel waits, and 8 s with no refill start it again', function () {
  var s = setup();
  try {
    s.playback.play(CHANNEL, 1000, 'switch', null, NEXT);
    say(s.player, 'buffering-start');
    advance(2000);
    assert.equal(s.playback.view().busy, true);
    say(s.player, 'playtime', 0);
    assert.equal(s.playback.view().status, 'stalled');
    assert.equal(s.playback.view().busy, true, 'no picture yet: the dots do not go and come back');
    advance(5000);
    assert.deepEqual(s.player.preloads, [], 'the channel on needs the connection');
    advance(3500);
    assert.equal(s.playback.view().errorCode, 'STALL_TIMEOUT');
    advance(1000);
    assert.equal(s.player.tunes.length, 2);

    // This time the buffer fills: it plays, the next one is loaded, and no stall is counted.
    say(s.player, 'buffering-start');
    say(s.player, 'playtime', 0);
    advance(3000);
    say(s.player, 'buffering-complete');
    assert.equal(s.playback.view().status, 'playing');
    assert.equal(s.playback.view().busy, false);
    plays(s.player, 2000);
    assert.equal(s.player.preloads.length, 1);
    s.playback.play(NEXT, clock.t, 'list', null);
    var watched = records.allResults().filter(function (r) { return r.kind === 'watched'; }).pop();
    assert.deepEqual([watched.rebuffers, watched.rebufferMs, watched.stallsWhileLoadingNext], [0, 0, 0], 'a slow start is no stall');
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

test('while zapping, the next channel is loaded in advance at the first playback report, and only once', function () {
  var s = setup();
  try {
    s.playback.play(CHANNEL, 1000, 'switch', null, NEXT);
    say(s.player, 'buffering-start');
    advance(2000);
    say(s.player, 'buffering-complete');
    assert.deepEqual(s.player.preloads, [], 'not before the first report');
    say(s.player, 'playtime', 0);
    assert.deepEqual(s.player.preloads, [], "not from inside AVPlay's own callback");
    advance(0);
    assert.deepEqual(s.player.preloads, ['http://example.com/live/eight.m3u8'], 'on the next turn, before the play time moves');
    plays(s.player, 3000);
    assert.deepEqual(s.player.preloads, ['http://example.com/live/eight.m3u8']);
  } finally { done(); }
});

test('a play time that never moves gets the next channel loaded all the same', function () {
  var s = setup();
  try {
    s.playback.play(CHANNEL, 1000, 'switch', null, NEXT);
    say(s.player, 'playtime', 0);
    advance(2000);
    assert.deepEqual(s.player.preloads, ['http://example.com/live/eight.m3u8']);
  } finally { done(); }
});

test('a channel that fails at once after its first report gets nothing loaded', function () {
  var s = setup();
  try {
    s.playback.play(CHANNEL, 1000, 'switch', null, NEXT);
    say(s.player, 'playtime', 0);
    say(s.player, 'error', { stage: 'playback', code: 'PLAYER_ERROR_CONNECTION_FAILED', detail: 'x' });
    advance(0);
    assert.deepEqual(s.player.preloads, []);
  } finally { done(); }
});

test('a stall while the next channel loads lets it go; a second one stops loading in advance until Setup allows it again', function () {
  var s = setup();
  try {
    s.playback.play(CHANNEL, 1000, 'switch', null, NEXT);
    plays(s.player, 2000);
    assert.equal(s.player.preloads.length, 1);
    say(s.player, 'buffering-start');
    assert.equal(s.player.cancels.length, 1, 'the next channel is let go at once');
    assert.equal(s.playback.preloadPaused(), null, 'one stall does not stop it');
    say(s.player, 'buffering-complete');
    plays(s.player, 1000);

    s.playback.play(NEXT, clock.t, 'switch', null, CHANNEL);
    plays(s.player, 2000);
    assert.equal(s.player.preloads.length, 2);
    say(s.player, 'buffering-start');
    assert.equal(s.player.cancels.length, 2);
    assert.match(s.playback.preloadPaused(), /stalled 2 times/);
    say(s.player, 'buffering-complete');
    plays(s.player, 1000);

    s.playback.play(CHANNEL, clock.t, 'switch', null, NEXT);
    plays(s.player, 3000);
    assert.equal(s.player.preloads.length, 2, 'nothing more is loaded in advance');

    s.playback.preloadAgain();
    assert.equal(s.playback.preloadPaused(), null);
    s.playback.play(NEXT, clock.t, 'switch', null, CHANNEL);
    plays(s.player, 3000);
    assert.equal(s.player.preloads.length, 3, 'loaded again once Setup allows it');
  } finally { done(); }
});

test('once a stall has let the next channel go, a second stall of the same channel is not put down to it', function () {
  var s = setup();
  try {
    s.playback.play(CHANNEL, 1000, 'switch', null, NEXT);
    plays(s.player, 2000);
    say(s.player, 'buffering-start');
    say(s.player, 'buffering-complete');
    plays(s.player, 1000);
    say(s.player, 'buffering-start');
    assert.equal(s.player.cancels.length, 1);
    assert.equal(s.playback.preloadPaused(), null);
    say(s.player, 'buffering-complete');
    plays(s.player, 1000);
    s.playback.play(NEXT, clock.t, 'list', null, null);
    var watched = records.allResults().filter(function (r) { return r.kind === 'watched'; }).pop();
    assert.equal(watched.rebuffers, 2);
    assert.equal(watched.stallsWhileLoadingNext, 1);
  } finally { done(); }
});

test('a stall long after the next channel started loading is not put down to it', function () {
  var s = setup();
  try {
    s.playback.play(CHANNEL, 1000, 'switch', null, NEXT);
    plays(s.player, 12000);
    say(s.player, 'buffering-start');
    assert.deepEqual(s.player.cancels, []);
    say(s.player, 'buffering-complete');
    plays(s.player, 1000);
    s.playback.play(NEXT, clock.t, 'list', null, null);
    var watched = records.allResults().filter(function (r) { return r.kind === 'watched'; }).pop();
    assert.equal(watched.nextLoaded, true);
    assert.equal(watched.rebuffers, 1);
    assert.equal(watched.stallsWhileLoadingNext, 0);
  } finally { done(); }
});

test('a channel lost long after the next one loaded, or with no network, is not put down to it', function () {
  var s = setup();
  try {
    s.playback.play(CHANNEL, 1000, 'switch', null, NEXT);
    plays(s.player, 60000);
    say(s.player, 'stream-completed');
    advance(1000);
    plays(s.player, 3000);
    assert.equal(s.player.preloads.length, 2, 'loaded again, for the next zap to be quick');
  } finally { done(); }
  s = setup();
  try {
    for (var i = 0; i < 2; i++) {
      s.playback.play(CHANNEL, clock.t, 'switch', null, NEXT);
      plays(s.player, 3000);
      s.playback.networkChanged(false);
      say(s.player, 'error', { stage: 'playback', code: 'PLAYER_ERROR_CONNECTION_FAILED', detail: 'x' });
      advance(5000);
      s.playback.networkChanged(true);
      plays(s.player, 3000);
    }
    assert.equal(s.playback.preloadPaused(), null);
  } finally { done(); }
});

test('a picture that freezes as the next channel loads stops loading in advance at once', function () {
  var s = setup();
  try {
    s.playback.play(CHANNEL, 1000, 'switch', null, NEXT);
    plays(s.player, 1000);
    assert.equal(s.player.preloads.length, 1);
    advance(recovery.FROZEN_MS + 2000);
    assert.equal(s.player.cancels.length, 1);
    assert.match(s.playback.preloadPaused(), /froze/);
  } finally { done(); }
});

test('a tune record keeps the buffers used, when the next channel started loading, and the wall clock for calibration', function () {
  var s = setup();
  try {
    s.playback.entered();
    s.playback.play(CHANNEL, 1000, 'start', null, NEXT);
    advance(400);
    plays(s.player, 3000);
    var last = records.allResults().filter(function (r) { return r.kind === 'tune'; }).pop();
    assert.deepEqual(last.timing.buffer, { play: 1, resume: 3 });
    assert.equal(last.timing.nextLoadStartedMs, 400);
    assert.equal(last.timing.firstReportWallMs - last.timing.selectedWallMs, 400);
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

function tuneRecords() {
  return records.allResults().filter(function (r) { return r.kind === 'tune'; });
}

var THIRD = {
  number: 9, name: 'Nine', group: 'News', key: 'nine',
  entry: {
    name: 'Nine', url: 'http://example.com/live/nine.m3u8', logo: null, group: 'News', tvgId: null, tvgChno: null,
    userAgent: null, referer: null, idName: null, tvgName: null, guideShiftMin: null
  }
};

test('each change records whether the channel chosen was ready, still loading, missed or not loaded, and why', function () {
  var s = setup();
  try {
    var from = tuneRecords().length;
    s.playback.entered();
    s.playback.play(CHANNEL, 1000, 'start', null, null);
    plays(s.player, 1000);
    // The first CH+ after Watch opens: nothing was asked for in advance of the start.
    s.playback.play(NEXT, clock.t, 'switch', null, THIRD);
    plays(s.player, 1000);
    assert.deepEqual(s.player.preloads, ['http://example.com/live/nine.m3u8']);
    // CH+ again: AVPlay switches to the channel loaded, still preparing.
    s.playback.play(THIRD, clock.t, 'switch', null, CHANNEL);
    say(s.player, 'preload-used', { heldMs: 900, prepared: false });
    plays(s.player, 1000);
    // CH− instead of CH+: AVPlay had the other way loaded.
    s.playback.play(NEXT, clock.t, 'switch', null, CHANNEL);
    say(s.player, 'preload-missed', { why: 'another channel was loaded', heldMs: 700 });
    // Pressed again before it played: nothing could be loaded yet.
    s.playback.play(CHANNEL, clock.t, 'switch-run', null, THIRD);
    plays(s.player, 1000);
    // Ready this time.
    s.playback.play(THIRD, clock.t, 'switch', null, NEXT);
    say(s.player, 'preload-used', { heldMs: 4000, prepared: true });
    plays(s.player, 1000);
    // Let go before the press: held too long.
    s.player.letGo = 'held 15000 ms with no change of channel';
    s.playback.play(NEXT, clock.t, 'switch', null, null);
    plays(s.player, 1000);
    var got = tuneRecords().slice(from).map(function (r) { return [r.timing.reason, r.timing.inAdvance.state, r.timing.inAdvance.why]; });
    assert.deepEqual(got, [
      ['start', 'none', 'no channel before'],
      ['switch', 'none', 'nothing was to load after the channel before'],
      ['switch', 'loading', null],
      ['switch', 'missed', 'another channel was loaded'],
      ['switch-run', 'none', 'the channel before had not played yet'],
      ['switch', 'ready', null],
      ['switch', 'none', 'let go: held 15000 ms with no change of channel']
    ]);
    assert.equal(tuneRecords().slice(from)[5].timing.inAdvance.heldMs, 4000);
  } finally { done(); }
});

test('a channel not loaded in advance says why: not allowed, or the TV keeps to one player', function () {
  var s = setup(false);
  try {
    s.playback.play(CHANNEL, 1000, 'switch', null, NEXT);
    plays(s.player, 1000);
    s.playback.play(NEXT, clock.t, 'switch', null, null);
    plays(s.player, 1000);
    assert.equal(tuneRecords().pop().timing.inAdvance.why, 'not allowed: off in Setup, or the provider allows one connection');
  } finally { done(); }
  s = setup();
  try {
    s.player.preload = function () { return false; };
    s.player.canPreload = function () { return false; };
    s.playback.play(CHANNEL, 1000, 'switch', null, NEXT);
    plays(s.player, 1000);
    s.playback.play(NEXT, clock.t, 'switch', null, null);
    plays(s.player, 1000);
    assert.equal(tuneRecords().pop().timing.inAdvance.why, 'this TV keeps to one player');
  } finally { done(); }
});

function launches() {
  return records.allResults().filter(function (r) { return r.kind === 'launch'; });
}

test("a launch that plays at its second try is counted from its selection, with its tries and how its channels came", function () {
  var s = setup();
  try {
    var from = launches().length;
    var lineup = { saved: true, askedMs: 420, readyMs: 610 };
    s.playback.entered();
    s.playback.play(CHANNEL, 1000, 'start', null, null, { lineup: lineup });
    advance(500);
    cannotOpen(s.player);
    assert.equal(launches().length, from, 'not over at a failed try');
    advance(1000);
    assert.equal(s.player.tunes.length, 2, 'tried again');
    plays(s.player, 1000);
    var l = launches().slice(from);
    assert.equal(l.length, 1);
    assert.equal(l[0].played, true);
    assert.equal(l[0].tries, 2);
    assert.equal(l[0].fromPageStartMs, 1000);
    assert.deepEqual(l[0].lineup, lineup);
    assert.equal(l[0].toFirstReportMs, clock.t - 1000 - 1000, 'from the selection, through the try');
    // Back in Watch from Settings: a start-up time, but not the app's launch.
    s.playback.entered();
    s.playback.play(CHANNEL, clock.t, 'start', null, null, { lineup: lineup });
    plays(s.player, 1000);
    assert.equal(launches().length, from + 1);
  } finally { done(); }
});

test('a launch that never plays is said, with why: another channel chosen first, or Watch left', function () {
  var s = setup();
  try {
    var from = launches().length;
    s.playback.play(CHANNEL, 1000, 'start', null, null);
    advance(3000);
    s.playback.play(NEXT, clock.t, 'switch', null, null);
    plays(s.player, 1000);
    var l = launches().slice(from);
    assert.equal(l.length, 1);
    assert.equal(l[0].played, false);
    assert.equal(l[0].why, 'another channel chosen before a picture');
    assert.equal(l[0].toFirstReportMs, null);
    assert.equal(l[0].waitedMs, 3000);
  } finally { done(); }
  s = setup();
  try {
    from = launches().length;
    s.playback.play(CHANNEL, 1000, 'start', null, null);
    advance(2000);
    s.playback.stop('the app hidden');
    l = launches().slice(from);
    assert.equal(l[0].played, false);
    assert.equal(l[0].why, 'left before a picture: the app hidden');
  } finally { done(); }
});

test('a try of the same channel keeps the next one to load, so the zap after a recovery is not cold', function () {
  var s = setup();
  try {
    s.playback.play(CHANNEL, 1000, 'switch', null, NEXT);
    cannotOpen(s.player);
    advance(1000);
    assert.equal(s.player.tunes.length, 2);
    plays(s.player, 1000);
    assert.deepEqual(s.player.preloads, ['http://example.com/live/eight.m3u8'], 'loaded once the try plays');
  } finally { done(); }
  s = setup();
  try {
    // The channel stalls as the next loads: the next is let go, and a try of it loads nothing more.
    s.playback.play(CHANNEL, 1000, 'switch', null, NEXT);
    plays(s.player, 500);
    say(s.player, 'buffering-start');
    advance(9000);
    assert.equal(s.player.cancels.length, 1, 'let go when the channel stalled');
    var tunes = s.player.tunes.length;
    advance(20000);
    assert.ok(s.player.tunes.length > tunes, 'the stalled channel is started again');
    plays(s.player, 1000);
    assert.deepEqual(s.player.preloads, ['http://example.com/live/eight.m3u8'], 'nothing loaded again after the stall');
  } finally { done(); }
});

test('a list refreshed in the background: a try of the channel on goes to its new address, and so does the next', function () {
  var s = setup(true);
  try {
    s.playback.play(CHANNEL, 1000, 'switch', null, NEXT);
    cannotOpen(s.player);
    var fresh = {};
    [CHANNEL, NEXT].forEach(function (c) {
      var copy = JSON.parse(JSON.stringify(c));
      copy.entry.url = c.entry.url.replace('.m3u8', '-new.m3u8');
      fresh[c.key] = copy;
    });
    s.playback.channelsRefreshed(function (key) { return fresh[key] || null; });
    assert.equal(s.playback.view().channel, fresh.seven, 'the screen finds the channel on in the new list');
    advance(1000);
    assert.equal(s.player.tunes[s.player.tunes.length - 1].url, 'http://example.com/live/seven-new.m3u8');
    plays(s.player, 1000);
    assert.deepEqual(s.player.preloads, ['http://example.com/live/eight-new.m3u8']);
  } finally { done(); }
});

test('the connections this TV surely holds: the channel once it plays, the next once ready', function () {
  var s = setup(true);
  try {
    assert.equal(s.playback.ownConnections(), 0, 'nothing on');
    s.playback.play(CHANNEL, 1000, 'switch', null, NEXT);
    assert.equal(s.playback.ownConnections(), 0, 'handed to AVPlay, not yet playing');
    plays(s.player, 1000);
    assert.deepEqual(s.player.preloads, ['http://example.com/live/eight.m3u8']);
    assert.equal(s.playback.ownConnections(), 1, 'playing; the next one still loading');
    s.player.ready = 'http://example.com/live/eight.m3u8';
    assert.equal(s.playback.ownConnections(), 2, 'and the next one ready');
    s.playback.stop('left');
    assert.equal(s.playback.ownConnections(), 0, 'stopped');
  } finally { done(); }
  s = setup(true);
  try {
    s.playback.play(CHANNEL, 1000, 'switch', null, null);
    plays(s.player, 1000);
    cannotOpen(s.player);
    assert.equal(s.playback.ownConnections(), 0, 'failed');
  } finally { done(); }
});

test('the thread\'s lateness is counted up to the first report, not after it', function () {
  var s = setup();
  var realNow = global.performance.now;
  try {
    s.playback.play(CHANNEL, 1000, 'switch', null, null);
    advance(30);
    // The first report comes before the probe's next timer; then the work held back by the start
    // runs (quiet.ts) and makes every later timer 300 ms late: none of it is the start's.
    say(s.player, 'playtime', 0);
    s.player.tunes[s.player.tunes.length - 1].playtime = 0;
    global.performance.now = function () { return clock.t + 300; };
    advance(200);
    global.performance.now = realNow;
    plays(s.player, 1000);
    assert.equal(tuneRecords().pop().timing.mainThreadLateMs, 0);
  } finally {
    global.performance.now = realNow;
    done();
  }
  s = setup();
  try {
    s.playback.play(CHANNEL, 1000, 'switch', null, null);
    advance(40);
    // The thread is held from here: the probe's timer, due in 10 ms, has not run when the first report
    // comes, 80 ms on. It counts as 70 ms late, the time it waited up to that report, and no more.
    var tune = s.player.tunes[s.player.tunes.length - 1];
    tune.sink({ tune: tune.id, at: clock.t + 80, name: 'playtime', state: 'PLAYING', data: 0 });
    tune.playtime = 0;
    global.performance.now = function () { return clock.t + 300; };
    advance(200);
    global.performance.now = realNow;
    plays(s.player, 1000);
    assert.equal(tuneRecords().pop().timing.mainThreadLateMs, 70);
  } finally {
    global.performance.now = realNow;
    done();
  }
});

test('a channel counts as starting from its handover until it plays or fails; the thread\'s lateness meanwhile is recorded', function () {
  var s = setup();
  try {
    assert.equal(s.playback.starting(), false);
    s.playback.play(CHANNEL, 1000, 'switch', null, null);
    assert.equal(s.playback.starting(), true, 'handed to AVPlay, no report yet');
    advance(200);
    // A long piece of work on the page's thread: the probe's next timer runs 300 ms late. (The page's
    // clock here runs each timer at its time, so the lateness is put on the monotonic clock instead.)
    var realNow = global.performance.now;
    global.performance.now = function () { return clock.t + 300; };
    advance(50);
    plays(s.player, 1000);
    global.performance.now = realNow;
    assert.equal(s.playback.starting(), false, 'it plays');
    var last = tuneRecords().pop();
    assert.equal(last.timing.mainThreadLateMs, 300);
    s.playback.play(NEXT, clock.t, 'switch', null, null);
    cannotOpen(s.player);
    assert.equal(s.playback.starting(), false, 'it failed: a try waits, and nothing starts meanwhile');
    advance(1000);
    assert.equal(s.playback.starting(), true, 'the try');
    advance(10000);
    assert.equal(s.playback.starting(), false, 'not past 10 s');
  } finally { done(); }
});

// ---- why, as FluxTV says it ----

test('while a channel that will not connect is tried again, the screen says so with its reason, until it plays', function () {
  var s = setup();
  try {
    s.playback.play(CHANNEL, 1000, 'switch', null);
    assert.equal(s.playback.view().retry, null, 'nothing to say while it starts');
    cannotOpen(s.player);
    var view = s.playback.view();
    assert.equal(view.status, 'connecting');
    assert.equal(view.busy, true);
    assert.deepEqual(view.retry, { problem: 'connection', message: 'Connection interrupted. Trying again…' });
    advance(1000);
    assert.equal(s.player.tunes.length, 2);
    assert.deepEqual(s.playback.view().retry, { problem: 'connection', message: 'Connection interrupted. Trying again…' },
      'said through the try, as on Android');
    plays(s.player, 1000);
    assert.equal(s.playback.view().retry, null);
    assert.equal(s.playback.view().status, 'playing');
  } finally { done(); }
});

test('the provider is asked only once the failed player has let the channel go, and only after a failed start', function () {
  var s = setup();
  function answers() { return records.allResults().filter(function (r) { return r.kind === 'provider-answer'; }); }
  var earlier = answers().length;
  try {
    s.playback.play(CHANNEL, 1000, 'switch', null);
    say(s.player, 'error', { stage: 'prepare', code: 'PLAYER_ERROR_CONNECTION_FAILED', detail: 'x' });
    assert.equal(s.asked.length, 0, 'not from inside AVPlay\'s callback');
    advance(0);
    assert.equal(s.asked.length, 1);
    assert.equal(s.asked[0].url, CHANNEL.entry.url);
    assert.ok(s.asked[0].stopsBefore >= 1, 'the player stopped first: never two connections');
    advance(1000);
    plays(s.player, 25000);
    say(s.player, 'error', { stage: 'playback', code: 'PLAYER_ERROR_CONNECTION_FAILED', detail: 'x' });
    advance(0);
    assert.equal(s.asked.length, 1, 'a channel that played is not asked: its next try is');
    assert.deepEqual(s.playback.view().retry, { problem: 'connection', message: 'Connection interrupted. Trying again…' });
    var mine = answers().slice(earlier);
    assert.equal(mine.length, 1);
    assert.equal(mine[0].answer, 'none');
    assert.equal(mine[0].url, undefined, 'no address, which can hold the account');
  } finally { done(); }
});

test('a refusal (HTTP 403) keeps its six tries, then says the provider refused it, and asks the account why', function () {
  var s = setup(true, [403, 'Forbidden', 'Access denied'], 'The subscription is active. Another device, x may be the cause.');
  try {
    s.playback.play(CHANNEL, 1000, 'switch', null);
    for (var i = 0; i < 6; i++) {
      cannotOpen(s.player);
      assert.deepEqual(s.playback.view().retry, { problem: 'refused', message: 'The channel is not coming through. Trying again…' }, 'try ' + i);
      var before = s.player.tunes.length;
      while (s.player.tunes.length === before) advance(100);
    }
    cannotOpen(s.player);
    var view = s.playback.view();
    assert.equal(view.status, 'failed');
    assert.equal(view.problem.kind, 'refused');
    assert.equal(view.problem.title, 'The provider refused this channel.');
    assert.equal(view.problem.hint, 'The subscription is active. Another device, x may be the cause.');
    assert.equal(view.problem.healing, true);
    assert.equal(view.problem.notOn, false);
    assert.ok(s.accountAsked.n >= 1);
  } finally { done(); }
});

test("a refusal whose answer names the screen limit says so, over what the account says", function () {
  var s = setup(true, [458, 'Max Connections Reached', 'Maximum connections reached'], 'account words');
  try {
    s.playback.play(CHANNEL, 1000, 'switch', null);
    for (var i = 0; i < 7; i++) {
      cannotOpen(s.player);
      advance(16000);
    }
    var view = s.playback.view();
    assert.equal(view.problem.kind, 'refused');
    assert.equal(view.problem.hint, "The provider says the subscription's screen limit is reached. MotionTV keeps trying.");
  } finally { done(); }
});

test('a channel the provider does not have (HTTP 404) gets two quiet tries, then says so, with no dots', function () {
  var s = setup(true, [404, 'Not Found', 'Not Found']);
  try {
    s.playback.play(CHANNEL, 1000, 'switch', null);
    cannotOpen(s.player);
    assert.equal(s.playback.view().retry, null, "a provider's answer gets its quick tries with the dots alone");
    assert.equal(s.playback.view().busy, true);
    advance(1000);
    cannotOpen(s.player);
    advance(2000);
    cannotOpen(s.player);
    assert.equal(s.player.tunes.length, 3);
    var view = s.playback.view();
    assert.equal(view.status, 'failed');
    assert.equal(view.problem.title, 'The provider does not have this channel.');
    assert.equal(view.problem.notOn, true);
    // Still checked in the background, every 30 s.
    advance(30100);
    assert.equal(s.player.tunes.length, 4);
  } finally { done(); }
});

test('a provider that answers 503, or with nothing, has the channel said not on after two tries', function () {
  [[503, 'Service Unavailable', 'down'], [200, 'OK', '']].forEach(function (answer) {
    var s = setup(true, answer);
    try {
      s.playback.play(CHANNEL, 1000, 'switch', null);
      cannotOpen(s.player);
      advance(1000);
      cannotOpen(s.player);
      advance(2000);
      cannotOpen(s.player);
      var view = s.playback.view();
      assert.equal(view.problem.title, 'This channel is not on right now.', String(answer[0]));
      assert.equal(view.problem.hint, 'The provider is not sending it. MotionTV keeps checking, and shows it as soon as it is back.');
    } finally { done(); }
  });
});

test('a page where the stream should be is a channel not on, said while it is tried six times', function () {
  var s = setup(true, [200, 'OK', '<html><body>Channel offline</body></html>']);
  try {
    s.playback.play(CHANNEL, 1000, 'switch', null);
    for (var i = 0; i < 6; i++) {
      cannotOpen(s.player, 'PLAYER_ERROR_NOT_SUPPORTED_FILE');
      assert.deepEqual(s.playback.view().retry, { problem: 'unavailable', message: 'The channel is not coming through. Trying again…' });
      advance(16000);
    }
    cannotOpen(s.player, 'PLAYER_ERROR_NOT_SUPPORTED_FILE');
    assert.equal(s.playback.view().problem.kind, 'unavailable');
  } finally { done(); }
});

test('a stream that comes in and does not play gets two tries, said as such', function () {
  var s = setup(true, [200, 'OK', '#EXTM3U\n#EXT-X-VERSION:3']);
  try {
    s.playback.play(CHANNEL, 1000, 'switch', null);
    cannotOpen(s.player, 'PLAYER_ERROR_NOT_SUPPORTED_FORMAT');
    assert.deepEqual(s.playback.view().retry, { problem: 'stream', message: 'The channel is not playing. Trying again…' });
    advance(1000);
    cannotOpen(s.player, 'PLAYER_ERROR_NOT_SUPPORTED_FORMAT');
    advance(2000);
    cannotOpen(s.player, 'PLAYER_ERROR_NOT_SUPPORTED_FORMAT');
    assert.equal(s.playback.view().problem.title, 'This channel comes in, but does not play.');
  } finally { done(); }
});

test('a protected channel is not tried again or asked about: this TV cannot play it', function () {
  var s = setup();
  try {
    s.playback.play(CHANNEL, 1000, 'switch', null);
    cannotOpen(s.player, 'PLAYER_ERROR_DRM_FAILED');
    var view = s.playback.view();
    assert.equal(s.asked.length, 0);
    assert.equal(view.status, 'failed');
    assert.equal(view.problem.title, "This TV can't play this channel.");
    assert.equal(view.problem.healing, false);
    advance(60000);
    assert.equal(s.player.tunes.length, 1, 'no background tries');
  } finally { done(); }
});

test('a hung picture is restarted with the dots alone and "Reconnecting…"', function () {
  var s = setup();
  try {
    s.playback.play(CHANNEL, 1000, 'switch', null);
    plays(s.player, 3000);
    advance(8000);
    var view = s.playback.view();
    assert.equal(view.retry, null);
    assert.equal(view.busy, true);
    assert.equal(view.busyText, 'Reconnecting…');
  } finally { done(); }
});

test("a person's own change of channel starts afresh: no reason carried over", function () {
  var s = setup(true, [403, 'Forbidden', 'Max connections reached']);
  try {
    s.playback.play(CHANNEL, 1000, 'switch', null);
    cannotOpen(s.player);
    assert.equal(s.playback.view().retry.problem, 'refused');
    s.playback.play(CHANNEL, clock.t, 'switch', null);
    assert.equal(s.playback.view().retry, null);
    assert.equal(s.playback.view().problem, null);
  } finally { done(); }
});

test('a channel left failing is tried every 30 s, but a try that fails as the last one did is not written again', function () {
  var answer = [404, 'Not Found', 'Not Found'];
  var s = setup(true, answer);
  function count(kind) { return records.allResults().filter(function (r) { return r.kind === kind && r.channel === 'Seven'; }).length; }
  var tunesBefore = count('tune');
  var answersBefore = count('provider-answer');
  try {
    s.playback.play(CHANNEL, 1000, 'switch', null);
    cannotOpen(s.player);
    advance(1000);
    cannotOpen(s.player);
    advance(2000);
    cannotOpen(s.player);
    assert.equal(s.playback.view().status, 'failed');
    var tunes = count('tune');
    var answers = count('provider-answer');
    assert.equal(tunes - tunesBefore, 3);
    for (var round = 0; round < 5; round++) {
      advance(30100);
      cannotOpen(s.player);
    }
    assert.equal(s.player.tunes.length, 8, 'still tried every 30 s');
    assert.equal(count('tune'), tunes, 'a background try that fails as the last try did is not written again');
    assert.equal(count('provider-answer'), answers);
    assert.equal(s.playback.view().problem.kind, 'gone');
    // A change is written: the provider now answers 503.
    answer[0] = 503;
    advance(30100);
    cannotOpen(s.player);
    assert.equal(count('provider-answer'), answers + 1);
    assert.equal(s.playback.view().problem.kind, 'unavailable');
    assert.ok(records.allLog().some(function (l) { return /Still not playing Seven after 6 background tries/.test(l.message); }));
    advance(30100);
    plays(s.player, 1000);
    assert.equal(s.playback.view().status, 'playing');
    assert.ok(records.allLog().some(function (l) { return /plays again after 6 background tries/.test(l.message); }));
  } finally { done(); }
});

/** Fails the tune on until its six tries are used up, as a refusal has them. */
function useUpTries(player) {
  for (var i = 0; i < 6; i++) {
    cannotOpen(player);
    var before = player.tunes.length;
    while (player.tunes.length === before) advance(100);
  }
  cannotOpen(player);
}

test('a background try whose refusal changes its words, under the same HTTP 458, is written again', function () {
  var answer = [458, 'Unavailable', ''];
  var s = setup(true, answer);
  records.clearAll();
  function answers() { return records.allResults().filter(function (r) { return r.kind === 'provider-answer'; }); }
  function stillNot() { return records.allLog().filter(function (l) { return /^Still not playing Seven/.test(l.message); }).length; }
  function round() { advance(30100); cannotOpen(s.player); }
  try {
    s.playback.play(CHANNEL, 1000, 'switch', null);
    useUpTries(s.player);
    assert.equal(s.playback.view().status, 'failed');
    round();
    round();
    var n = answers().length;
    assert.equal(stillNot(), 0, 'the same refusal again is not written');
    assert.notEqual(s.playback.view().problem.hint, recovery.SCREEN_LIMIT_HINT);

    // The same status line, now with a page that names the screen limit.
    answer[2] = 'Maximum connections reached';
    round();
    assert.equal(answers().length, n + 1);
    assert.equal(stillNot(), 1);
    assert.equal(s.playback.view().problem.hint, recovery.SCREEN_LIMIT_HINT);

    // The same status, other words.
    answer[1] = 'Max Connections Reached';
    round();
    assert.equal(answers().length, n + 2);
    assert.equal(answers().pop().reason, 'Max Connections Reached');
    assert.equal(stillNot(), 2);

    round();
    assert.equal(answers().length, n + 2, 'and unchanged, it is not written again');
    assert.equal(stillNot(), 2);
  } finally { done(); }
});

test('after the network comes back, the background tries made before it are not counted on', function () {
  function lines(re) { return records.allLog().filter(function (l) { return re.test(l.message); }).length; }
  function failedOut(s) {
    cannotOpen(s.player);
    advance(1000);
    cannotOpen(s.player);
    advance(2000);
    cannotOpen(s.player);
    assert.equal(s.playback.view().status, 'failed');
  }
  // Brought back by the network, and failing again: its tries are used up afresh, and said so.
  var s = setup(true, [404, 'Not Found', 'Not Found']);
  records.clearAll();
  try {
    s.playback.play(CHANNEL, 1000, 'switch', null);
    failedOut(s);
    advance(30100);
    cannotOpen(s.player);
    advance(30100);
    cannotOpen(s.player);
    assert.equal(lines(/^Tries used up on Seven/), 1);
    s.playback.networkChanged(false);
    s.playback.networkChanged(true);
    failedOut(s);
    assert.equal(lines(/^Tries used up on Seven/), 2);
    assert.equal(lines(/^Still not playing Seven/), 0);
  } finally { done(); }

  // Brought back by the network, and playing: not one of the background tries.
  s = setup(true, [404, 'Not Found', 'Not Found']);
  records.clearAll();
  try {
    s.playback.play(CHANNEL, 1000, 'switch', null);
    failedOut(s);
    advance(30100);
    cannotOpen(s.player);
    s.playback.networkChanged(false);
    s.playback.networkChanged(true);
    plays(s.player, 1000);
    assert.equal(s.playback.view().status, 'playing');
    assert.equal(lines(/plays again after/), 0);
  } finally { done(); }
});

// ---- the audio, for "picture but no sound" ----

var VIDEO = { type: 'VIDEO', index: 0, info: { fourCC: 'H264' } };
var AAC = { type: 'AUDIO', index: 1, info: { fourCC: 'AAC', channels: '2', language: 'ara' } };
var AC3 = { type: 'AUDIO', index: 2, info: { fourCC: 'AC3', channels: '6', language: 'fre' } };

/** The latest tune starts as AVPlay would say it: the streams playing, then every track. */
function started(player, streams, tracks) {
  player.streams = streams;
  player.tracks = tracks;
  say(player, 'stream-info', streams);
  say(player, 'track-info', tracks);
}

function lastOf(kind) {
  return records.allResults().filter(function (r) { return r.kind === kind; }).pop();
}

test('a stream with two audio tracks is said so, and its tracks kept in the tune record', function () {
  var s = setup(false);
  records.clearAll();
  try {
    s.playback.play(CHANNEL, 1000, 'switch', null);
    started(s.player, [VIDEO, AAC], [VIDEO, AAC, AC3]);
    plays(s.player, 3000);
    var line = records.allLog().filter(function (l) { return /Seven has 2 audio tracks/.test(l.message); })[0];
    assert.deepEqual(line.data, { tracks: ['#1 AAC 2ch ara', '#2 AC3 6ch fre'], playing: '#1 AAC 2ch ara' });
    assert.equal(lastOf('tune').tracks.length, 3);
  } finally { done(); }
});

test('a channel whose sound goes is noted when the audio is read again, and its watched record says so', function () {
  var s = setup(false);
  records.clearAll();
  try {
    s.playback.play(CHANNEL, 1000, 'switch', null);
    started(s.player, [VIDEO, AAC], [VIDEO, AAC]);
    plays(s.player, 3000);
    s.player.streams = [VIDEO];
    plays(s.player, 3000);
    var line = records.allLog().filter(function (l) { return /^Audio changed on Seven after 5 s/.test(l.message); })[0];
    assert.ok(line, 'read again 5 s into play');
    assert.deepEqual(line.data, { afterMs: 5000, from: '#1 AAC 2ch ara', to: null, on: 'timer' });
    s.playback.play(NEXT, clock.t, 'switch', null);
    var watched = lastOf('watched');
    assert.equal(watched.audioAtStart, '#1 AAC 2ch ara');
    assert.equal(watched.audioAtEnd, null);
    assert.deepEqual(watched.audioTracks, ['#1 AAC 2ch ara']);
    assert.equal(watched.audioChanges.length, 1);
  } finally { done(); }
});

test("AVPlay's events are kept, and the audio is read again after each one; not during a stall", function () {
  var s = setup(false);
  records.clearAll();
  try {
    s.playback.play(CHANNEL, 1000, 'switch', null);
    started(s.player, [VIDEO, AAC], [VIDEO, AAC, AC3]);
    plays(s.player, 6000);
    s.player.streams = [VIDEO, AC3];
    say(s.player, 'event', { type: 'PLAYER_MSG_BITRATE_CHANGE', data: '1200000' });
    advance(0);
    var changes = function () { return records.allLog().filter(function (l) { return /^Audio changed on Seven/.test(l.message); }); };
    assert.equal(changes().length, 1);
    assert.deepEqual(changes()[0].data.to, '#2 AC3 6ch fre');
    assert.equal(changes()[0].data.on, 'event PLAYER_MSG_BITRATE_CHANGE');

    say(s.player, 'buffering-start');
    s.player.streams = [VIDEO];
    say(s.player, 'event', { type: 'PLAYER_MSG_RESOLUTION_CHANGED', data: '' });
    advance(0);
    assert.equal(changes().length, 1, 'what AVPlay says while buffering is not taken for a change');
    say(s.player, 'buffering-complete');
    s.player.streams = [VIDEO, AC3];

    s.playback.play(NEXT, clock.t, 'switch', null);
    var watched = lastOf('watched');
    assert.equal(watched.eventCount, 2);
    assert.deepEqual(watched.events.map(function (e) { return e.type; }), ['PLAYER_MSG_BITRATE_CHANGE', 'PLAYER_MSG_RESOLUTION_CHANGED']);
    assert.equal(watched.events[0].data, '1200000');
  } finally { done(); }
});

test('a sound check reads the audio now and keeps it, with what the channel saw of its audio', function () {
  var s = setup(false);
  records.clearAll();
  try {
    assert.equal(s.playback.soundCheck(), null, 'nothing on');
    s.playback.play(CHANNEL, 1000, 'switch', null);
    started(s.player, [VIDEO, AAC], [VIDEO, AAC, AC3]);
    plays(s.player, 2000);
    assert.equal(s.playback.soundCheck(), 'Sound check noted: #1 AAC 2ch ara · 2 audio tracks');
    var check = lastOf('sound-check');
    assert.equal(check.channel, 'Seven');
    assert.equal(check.audio, '#1 AAC 2ch ara');
    assert.deepEqual(check.audioTracks, ['#1 AAC 2ch ara', '#2 AC3 6ch fre']);
    assert.equal(check.watchedMs, 2000);
    s.player.streams = [VIDEO];
    assert.equal(s.playback.soundCheck(), 'Sound check noted: AVPlay reports no audio · 2 audio tracks');
    assert.equal(lastOf('sound-check').audioChanges[0].on, 'sound check');
  } finally { done(); }
});

test('a wait for the outcome that times out leaves nothing behind', async function () {
  var s = setup();
  try {
    s.playback.play(CHANNEL, 1000, 'reference', 'P0-03');
    var waiting = s.playback.outcome(5000);
    assert.equal(s.playback.waiters.length, 1);
    advance(5000);
    assert.equal(await waiting, null);
    assert.equal(s.playback.waiters.length, 0);
  } finally { done(); }
});

test('an empty list from AVPlay is no news: not "no audio", and the first list it gives is the baseline', function () {
  var s = setup(false);
  records.clearAll();
  function lines(re) { return records.allLog().filter(function (l) { return re.test(l.message); }).length; }
  try {
    s.playback.play(CHANNEL, 1000, 'switch', null);
    started(s.player, [], []);
    plays(s.player, 3000);
    assert.equal(lines(/no audio track/), 0, 'nothing listed is not a stream without audio');
    s.player.streams = [VIDEO, AAC];
    plays(s.player, 3000);
    assert.equal(lines(/^Audio changed/), 0, 'the first list is the baseline, not a change');
    s.player.streams = [];
    plays(s.player, 31000);
    assert.equal(lines(/^Audio changed/), 0, 'an empty list later is not the sound lost');
    assert.equal(s.playback.soundCheck(), 'Sound check noted: AVPlay gave no stream information');
    var check = lastOf('sound-check');
    assert.equal(check.streamsRead, false);
    assert.equal(check.lastKnownAudio, '#1 AAC 2ch ara');
    s.player.streams = [VIDEO];
    plays(s.player, 31000);
    assert.equal(lines(/^Audio changed on Seven/), 1, 'a list with no audio in it is');
    s.playback.play(NEXT, clock.t, 'switch', null);
    var watched = lastOf('watched');
    assert.equal(watched.audioAtStart, '#1 AAC 2ch ara');
    assert.equal(watched.audioFirstReadMs, 5000);
    assert.equal(watched.audioAtEnd, null);
  } finally { done(); }
});

test('an empty list from AVPlay is read again on the 30 s round, not every second', function () {
  var s = setup(false);
  try {
    s.playback.play(CHANNEL, 1000, 'switch', null);
    started(s.player, [], []);
    var before = s.player.reads || 0;
    plays(s.player, 6000);
    assert.equal(s.player.reads - before, 1, 'read once, 5 s in');
    plays(s.player, 28000);
    assert.equal(s.player.reads - before, 1, 'an empty answer is not asked again at once');
    s.player.streams = [VIDEO, AAC];
    plays(s.player, 2000);
    assert.equal(s.player.reads - before, 2, 'asked again 30 s later');
    s.playback.play(NEXT, clock.t, 'switch', null);
    var watched = lastOf('watched');
    assert.equal(watched.audioKnown, true);
    assert.equal(watched.audioAtStart, '#1 AAC 2ch ara', 'the first list it gives is still the baseline');
    assert.equal(watched.audioFirstReadMs, 35000);
  } finally { done(); }
});

test('a burst of AVPlay events reads the audio once, and once more a second later', function () {
  var s = setup(false);
  try {
    s.playback.play(CHANNEL, 1000, 'switch', null);
    started(s.player, [VIDEO, AAC], [VIDEO, AAC]);
    plays(s.player, 6000);
    var before = s.player.reads;
    for (var i = 0; i < 5; i++) {
      say(s.player, 'event', { type: 'PLAYER_MSG_BITRATE_CHANGE', data: String(i) });
      advance(100);
    }
    assert.equal(s.player.reads - before, 1, 'the first at once');
    advance(1000);
    assert.equal(s.player.reads - before, 2, 'then one for the rest of the burst');
    s.playback.stop('left Watch');
    records.flush();
    advance(0);
    assert.equal(page.pending(), 0, 'no read left waiting');
  } finally { done(); }
});
