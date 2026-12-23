// AVPlay's two players against stand-ins, on a clock the test moves by hand: the next channel loaded in
// advance without disturbing the one on, the switch to it, and every way back to one player.
'use strict';
var test = require('node:test');
var assert = require('node:assert/strict');
var page = require('./fakePage');

var avplay = require('../build/platform/avplay');
var AvPlayer = avplay.AvPlayer;

/** A stand-in for one AVPlay instance: it records what it is told, and prepares when the test says. */
function FakeAV(name, log) {
  this.name = name;
  this.log = log;
  this.state = 'NONE';
  this.props = {};
  this.listener = null;
  this.pending = null;
  this.refuse = null;
  this.url = null;
  this.shapes = [];
}
FakeAV.prototype.getState = function () { return this.state; };
FakeAV.prototype.open = function (url) { this.log.push(this.name + ' open ' + url); this.url = url; this.state = 'IDLE'; this.props = {}; };
FakeAV.prototype.close = function () { this.log.push(this.name + ' close'); this.state = 'NONE'; this.pending = null; };
FakeAV.prototype.stop = function () { this.log.push(this.name + ' stop'); this.state = 'IDLE'; };
FakeAV.prototype.play = function () { this.log.push(this.name + ' play'); this.state = 'PLAYING'; };
FakeAV.prototype.setListener = function (l) { this.listener = l; };
FakeAV.prototype.setDisplayRect = function () {};
FakeAV.prototype.setDisplayMethod = function (m) {
  if (m === this.refuse) throw new Error(m + ' refused');
  this.shapes.push(m.replace('PLAYER_DISPLAY_MODE_', ''));
};
FakeAV.prototype.setStreamingProperty = function (k, v) {
  if (k === this.refuse) throw new Error(k + ' not supported');
  this.props[k] = v;
};
FakeAV.prototype.setBufferingParam = function () {};
FakeAV.prototype.prepareAsync = function (ok, err) { this.log.push(this.name + ' prepareAsync'); this.pending = { ok: ok, err: err }; };
FakeAV.prototype.getCurrentStreamInfo = function () { return []; };
/** The test's hand: AVPlay finishes preparing, or fails to. */
FakeAV.prototype.prepared = function () { var p = this.pending; this.pending = null; this.state = 'READY'; p.ok(); };
FakeAV.prototype.failPrepare = function (message) { var p = this.pending; this.pending = null; p.err({ name: 'InvalidAccessError', message: message }); };

function setup(options) {
  page.reset();
  options = options || {};
  var log = [];
  var a = new FakeAV('A', log);
  var b = new FakeAV('B', log);
  var single = new FakeAV('S', log);
  var given = [a, b];
  var store = options.noStore ? undefined : { getPlayer: function () { return options.sameObject ? a : given.shift(); } };
  var notes = [];
  var player = new AvPlayer(single, store, function (m) { notes.push(m); });
  var signals = [];
  function sink(s) { signals.push(s); }
  return { a: a, b: b, single: single, player: player, log: log, notes: notes, signals: signals, sink: sink };
}

function settings(url) {
  return { url: url, userAgent: 'MotionTV/1.0', buffer: { play: 1, resume: 3 } };
}

function names(signals, tune) {
  return signals.filter(function (s) { return s.tune === tune; }).map(function (s) { return s.name; });
}

function done() {
  page.fake(false);
}

test('the next channel loads on the second player, kept off the decoder, while the first plays on', function () {
  var s = setup();
  try {
    s.player.tune(settings('http://x/one.m3u8'), s.sink);
    s.a.prepared();
    assert.equal(s.a.state, 'PLAYING');
    s.log.length = 0;
    assert.equal(s.player.preload(settings('http://x/two.m3u8')), true);
    assert.deepEqual(s.log, ['B open http://x/two.m3u8', 'B prepareAsync']);
    assert.equal(s.b.props.PREBUFFER_MODE, '0');
    assert.equal(s.b.props.USER_AGENT, 'MotionTV/1.0');
    s.b.prepared();
    assert.equal(s.a.state, 'PLAYING', 'the channel on is not disturbed');
    assert.equal(s.b.state, 'READY', 'and the next one is not played');
  } finally { done(); }
});

test('a change to the loaded channel stops the first player and plays the second at once', function () {
  var s = setup();
  try {
    s.player.tune(settings('http://x/one.m3u8'), s.sink);
    s.a.prepared();
    s.player.preload(settings('http://x/two.m3u8'));
    s.b.prepared();
    page.advance(5000);
    s.log.length = 0;
    var tune = s.player.tune(settings('http://x/two.m3u8'), s.sink);
    assert.deepEqual(s.log, ['A stop', 'B play'], 'no open, no prepare: only a stop and a play');
    assert.deepEqual(names(s.signals, tune), ['closed-previous', 'preload-used', 'prepared', 'play-called', 'stream-info', 'track-info']);
    var used = s.signals.filter(function (x) { return x.name === 'preload-used'; })[0].data;
    assert.deepEqual(used, { heldMs: 5000, prepared: true });
    // The new channel's callbacks reach the tune; the old player's are dropped.
    s.b.listener.oncurrentplaytime(400);
    s.a.listener.oncurrentplaytime(99999);
    var playtimes = s.signals.filter(function (x) { return x.name === 'playtime'; }).map(function (x) { return x.data; });
    assert.deepEqual(playtimes, [400]);
    // The old player is closed once the new one has had time to start.
    page.advance(2000);
    assert.equal(s.a.state, 'NONE');
  } finally { done(); }
});

test('a play time or an end said before this channel is played is the channel before\'s: it is dropped', function () {
  var s = setup();
  try {
    s.player.tune(settings('http://x/one.m3u8'), s.sink);
    s.a.prepared();
    s.a.listener.oncurrentplaytime(5000);
    var tune = s.player.tune(settings('http://x/two.m3u8'), s.sink);
    // The same player, the new channel's listener in its place: what was on its way for the first one.
    s.a.listener.oncurrentplaytime(5500);
    s.a.listener.onstreamcompleted();
    assert.deepEqual(names(s.signals, tune).filter(function (n) { return n === 'playtime' || n === 'stream-completed'; }), []);
    s.a.prepared();
    s.a.listener.oncurrentplaytime(0);
    s.a.listener.onstreamcompleted();
    assert.deepEqual(names(s.signals, tune).slice(-2), ['playtime', 'stream-completed'], 'once it plays, both are its own');
    // The same on the player a channel was loaded in advance on, taken before it is ready.
    s.player.preload(settings('http://x/three.m3u8'));
    tune = s.player.tune(settings('http://x/three.m3u8'), s.sink);
    s.b.listener.oncurrentplaytime(9000);
    assert.equal(names(s.signals, tune).indexOf('playtime'), -1);
    s.b.prepared();
    s.b.listener.oncurrentplaytime(0);
    assert.equal(names(s.signals, tune).pop(), 'playtime');
  } finally { done(); }
});

test('a film is shown whole; the first live channel after it has the whole screen again, and no other is told anything', function () {
  var s = setup();
  try {
    var film = { url: 'http://x/film.mp4', userAgent: null, buffer: null, film: { startAtMs: 0 } };
    s.player.tune(settings('http://x/one.m3u8'), s.sink);
    assert.deepEqual(s.a.shapes, [], 'live TV as it is');
    s.player.stop();
    s.player.tune(film, s.sink);
    s.player.tune(film, s.sink);
    assert.deepEqual(s.a.shapes, ['LETTER_BOX', 'LETTER_BOX']);
    s.player.stop();
    // Refused once: a warning, and the next channel asks again.
    s.a.refuse = 'PLAYER_DISPLAY_MODE_FULL_SCREEN';
    var tune = s.player.tune(settings('http://x/one.m3u8'), s.sink);
    assert.ok(names(s.signals, tune).indexOf('warning') >= 0);
    s.a.refuse = null;
    s.player.tune(settings('http://x/two.m3u8'), s.sink);
    s.a.prepared();
    s.player.tune(settings('http://x/three.m3u8'), s.sink);
    s.a.prepared();
    s.player.preload(settings('http://x/four.m3u8'));
    s.b.prepared();
    s.player.tune(settings('http://x/four.m3u8'), s.sink);
    assert.deepEqual(s.a.shapes, ['LETTER_BOX', 'LETTER_BOX', 'FULL_SCREEN'], 'once');
    assert.deepEqual(s.b.shapes, [], 'the other player never showed a film');
  } finally { done(); }
});

test('a channel still preparing when chosen plays as soon as it is ready; the old one stops at once', function () {
  var s = setup();
  try {
    s.player.tune(settings('http://x/one.m3u8'), s.sink);
    s.a.prepared();
    s.player.preload(settings('http://x/two.m3u8'));
    s.log.length = 0;
    var tune = s.player.tune(settings('http://x/two.m3u8'), s.sink);
    assert.deepEqual(s.log, ['A stop']);
    s.b.prepared();
    assert.deepEqual(s.log, ['A stop', 'B play']);
    assert.equal(s.signals.filter(function (x) { return x.name === 'preload-used'; })[0].data.prepared, false);
    assert.ok(names(s.signals, tune).indexOf('play-called') > 0);
  } finally { done(); }
});

test('the players take turns: the next preload goes to the player now free', function () {
  var s = setup();
  try {
    s.player.tune(settings('http://x/one.m3u8'), s.sink);
    s.a.prepared();
    s.player.preload(settings('http://x/two.m3u8'));
    s.b.prepared();
    s.player.tune(settings('http://x/two.m3u8'), s.sink);
    s.log.length = 0;
    s.player.preload(settings('http://x/three.m3u8'));
    assert.deepEqual(s.log, ['A close', 'A open http://x/three.m3u8', 'A prepareAsync']);
    s.a.prepared();
    s.player.tune(settings('http://x/three.m3u8'), s.sink);
    assert.equal(s.a.state, 'PLAYING');
    assert.equal(s.b.state, 'IDLE');
  } finally { done(); }
});

test('another channel chosen lets the preload go and opens on the player in use', function () {
  var s = setup();
  try {
    s.player.tune(settings('http://x/one.m3u8'), s.sink);
    s.a.prepared();
    s.player.preload(settings('http://x/two.m3u8'));
    s.b.prepared();
    s.log.length = 0;
    var tune = s.player.tune(settings('http://x/nine.m3u8'), s.sink);
    assert.deepEqual(s.log, ['A stop', 'A close', 'A open http://x/nine.m3u8', 'A prepareAsync'], 'the chosen channel first');
    assert.equal(s.b.state, 'READY');
    page.advance(0);
    assert.deepEqual(s.log.slice(4), ['B stop', 'B close'], 'then the preload, on the next turn');
    assert.equal(s.b.state, 'NONE');
    s.a.prepared();
    assert.deepEqual(names(s.signals, tune).slice(-4), ['prepared', 'play-called', 'stream-info', 'track-info']);
  } finally { done(); }
});

test('a preload held 15 s is let go, freeing its connection', function () {
  var s = setup();
  try {
    s.player.tune(settings('http://x/one.m3u8'), s.sink);
    s.a.prepared();
    s.player.preload(settings('http://x/two.m3u8'));
    s.b.prepared();
    page.advance(avplay.PRELOAD_MAX_AGE_MS - 1);
    assert.equal(s.b.state, 'READY');
    page.advance(1);
    assert.equal(s.b.state, 'NONE');
    s.log.length = 0;
    s.player.tune(settings('http://x/two.m3u8'), s.sink);
    assert.deepEqual(s.log.slice(0, 3), ['A stop', 'A close', 'A open http://x/two.m3u8'], 'opened from nothing');
  } finally { done(); }
});

test('a preload that fails is closed, and its channel opens from nothing when chosen', function () {
  var s = setup();
  try {
    s.player.tune(settings('http://x/one.m3u8'), s.sink);
    s.a.prepared();
    s.player.preload(settings('http://x/two.m3u8'));
    s.b.failPrepare('PLAYER_ERROR_CONNECTION_FAILED');
    page.advance(0);
    assert.equal(s.b.state, 'NONE');
    assert.equal(s.a.state, 'PLAYING');
    s.log.length = 0;
    s.player.tune(settings('http://x/two.m3u8'), s.sink);
    assert.equal(s.log[s.log.length - 2], 'A open http://x/two.m3u8');
  } finally { done(); }
});

test('a preload not used is reported with why; one let go before the press says why too', function () {
  var s = setup();
  try {
    s.player.tune(settings('http://x/one.m3u8'), s.sink);
    s.a.prepared();
    s.player.preload(settings('http://x/two.m3u8'));
    s.b.prepared();
    page.advance(2000);
    var tune = s.player.tune(settings('http://x/nine.m3u8'), s.sink);
    var missed = s.signals.filter(function (x) { return x.tune === tune && x.name === 'preload-missed'; });
    assert.deepEqual(missed.map(function (x) { return x.data; }), [{ why: 'another channel was loaded', heldMs: 2000 }]);
    assert.equal(s.player.letGoReason(), null, 'a preload missed at the press is not one let go before it');
    s.a.prepared();
    s.player.preload(settings('http://x/ten.m3u8'));
    s.b.failPrepare('PLAYER_ERROR_CONNECTION_FAILED');
    page.advance(0);
    tune = s.player.tune(settings('http://x/ten.m3u8'), s.sink);
    missed = s.signals.filter(function (x) { return x.tune === tune && x.name === 'preload-missed'; });
    assert.equal(missed[0].data.why, 'it had failed');
    s.a.prepared();
    s.player.preload(settings('http://x/eleven.m3u8'));
    s.b.prepared();
    page.advance(avplay.PRELOAD_MAX_AGE_MS);
    assert.equal(s.player.letGoReason(), 'held ' + avplay.PRELOAD_MAX_AGE_MS + ' ms with no change of channel');
    tune = s.player.tune(settings('http://x/eleven.m3u8'), s.sink);
    assert.deepEqual(names(s.signals, tune).filter(function (n) { return /^preload/.test(n); }), [], 'nothing to report: it was let go before');
    assert.equal(s.player.letGoReason(), null, 'cleared at the tune');
  } finally { done(); }
});

test('what is loaded in advance for a channel, now: ready, loading, missed or none', function () {
  var s = setup();
  try {
    s.player.tune(settings('http://x/one.m3u8'), s.sink);
    s.a.prepared();
    assert.equal(s.player.preloadState('http://x/two.m3u8'), 'none');
    s.player.preload(settings('http://x/two.m3u8'));
    assert.equal(s.player.preloadState('http://x/two.m3u8'), 'loading');
    assert.equal(s.player.preloadState('http://x/nine.m3u8'), 'missed', 'another channel is loaded');
    s.b.prepared();
    assert.equal(s.player.preloadState('http://x/two.m3u8'), 'ready');
    page.advance(avplay.PRELOAD_MAX_AGE_MS);
    assert.equal(s.player.preloadState('http://x/two.m3u8'), 'none', 'let go after 15 s');
  } finally { done(); }
});

test('a TV that refuses PREBUFFER_MODE keeps to one player for good', function () {
  var s = setup();
  try {
    s.b.refuse = 'PREBUFFER_MODE';
    s.player.tune(settings('http://x/one.m3u8'), s.sink);
    s.a.prepared();
    assert.equal(s.player.preload(settings('http://x/two.m3u8')), false);
    assert.equal(s.b.state, 'NONE');
    assert.equal(s.player.canPreload(), false);
    s.log.length = 0;
    assert.equal(s.player.preload(settings('http://x/three.m3u8')), false);
    assert.deepEqual(s.log, [], 'not tried again');
  } finally { done(); }
});

test('with no player store, or one that gives the same player twice, one player does everything', function () {
  [{ noStore: true }, { sameObject: true }].forEach(function (options) {
    var s = setup(options);
    try {
      s.player.tune(settings('http://x/one.m3u8'), s.sink);
      assert.equal(s.single.url, 'http://x/one.m3u8', 'webapis.avplay, as before');
      assert.equal(s.player.canPreload(), false);
      assert.equal(s.player.preload(settings('http://x/two.m3u8')), false);
    } finally { done(); }
  });
});

test('no preload with memory short', function () {
  var s = setup();
  global.window.tizen = { systeminfo: { getAvailableMemory: function () { return 100 * 1024 * 1024; } } };
  try {
    s.player.tune(settings('http://x/one.m3u8'), s.sink);
    s.a.prepared();
    assert.equal(s.player.preload(settings('http://x/two.m3u8')), false);
    assert.equal(s.b.state, 'NONE');
  } finally {
    delete global.window.tizen;
    done();
  }
});

test('stopping playback lets the preload go and closes both players', function () {
  var s = setup();
  try {
    s.player.tune(settings('http://x/one.m3u8'), s.sink);
    s.a.prepared();
    s.player.preload(settings('http://x/two.m3u8'));
    s.b.prepared();
    s.player.stop();
    assert.equal(s.a.state, 'NONE');
    assert.equal(s.b.state, 'NONE');
    page.advance(60000);
    assert.equal(s.a.state, 'NONE');
  } finally { done(); }
});

test('stopping just after a switch to the loaded channel closes the player it left, at once', function () {
  var s = setup();
  try {
    s.player.tune(settings('http://x/one.m3u8'), s.sink);
    s.a.prepared();
    s.player.preload(settings('http://x/two.m3u8'));
    s.b.prepared();
    s.player.tune(settings('http://x/two.m3u8'), s.sink);
    assert.equal(s.a.state, 'IDLE', 'stopped, to be closed 2 s later');
    page.advance(500);
    // The app is hidden, or Settings opened, before then.
    s.player.stop();
    assert.equal(s.a.state, 'NONE', 'the player left by the switch is closed');
    assert.equal(s.b.state, 'NONE', 'and the one playing');
    s.log.length = 0;
    page.advance(5000);
    assert.deepEqual(s.log, [], 'nothing closed twice');
  } finally { done(); }
});

test('every audio track is listed at play(), each said in one line', function () {
  var s = setup();
  try {
    s.a.getCurrentStreamInfo = function () {
      return [{ index: 0, type: 'VIDEO', extra_info: '{"fourCC":"H264"}' }, { index: 1, type: 'AUDIO', extra_info: '{"fourCC":"aac","channels":"2","sample_rate":"48000","language":"ara"}' }];
    };
    s.a.getTotalTrackInfo = function () {
      return [{ index: 0, type: 'VIDEO', extra_info: '{"fourCC":"H264"}' }, { index: 1, type: 'AUDIO', extra_info: '{"fourCC":"aac","channels":"2","sample_rate":"48000","language":"ara"}' },
        { index: 2, type: 'AUDIO', extra_info: '{"fourCC":"ac3","channels":"6","language":"fre"}' }];
    };
    var tune = s.player.tune(settings('http://x/one.m3u8'), s.sink);
    s.a.prepared();
    var tracks = s.signals.filter(function (x) { return x.tune === tune && x.name === 'track-info'; })[0].data;
    assert.deepEqual(avplay.audioTracks(tracks), ['#1 AAC 2ch 48000 Hz ara', '#2 AC3 6ch fre']);
    assert.equal(avplay.audioNow(s.player.streamInfo()), '#1 AAC 2ch 48000 Hz ara');
    assert.equal(avplay.audioNow([{ type: 'VIDEO', index: 0, info: {} }]), null, 'no audio');
    assert.deepEqual(avplay.audioTracks([{ type: 'AUDIO', index: null, info: { other: 'x' } }]), ['{"other":"x"}'], 'unknown fields kept as written');
  } finally { done(); }
});
