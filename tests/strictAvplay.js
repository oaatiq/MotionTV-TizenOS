// A TV's two AVPlay players for the app's real AvPlayer and Playback, on fakePage's hand-moved clock. They
// hold to the states Samsung documents: a call made in a wrong state throws, as on the TV. They prepare,
// report the play time and say when a stream ends as a test's provider has it, not as a real TV would:
// what passes here says nothing of decoding or timing. Not a test itself (the suite runs tests/*.test.js).
'use strict';
var page = require('./fakePage');

page.fake(true);
var AvPlayer = require('../build/platform/avplay').AvPlayer;
var Playback = require('../build/app/playback').Playback;
var recovery = require('../build/core/recovery');
page.fake(false);

var PREPARE_MS = 1200;
var REPORT_EVERY_MS = 500;

function Player(provider) {
  this.provider = provider;
  this.state = 'NONE';
  this.url = null;
}
Player.prototype = {
  need: function (call, states) {
    if (states.indexOf(this.state) >= 0) return;
    var e = new Error(call + ' in ' + this.state);
    e.name = 'InvalidStateError';
    throw e;
  },
  getState: function () { return this.state; },
  open: function (url) {
    this.need('open', ['NONE', 'IDLE']);
    this.url = url;
    this.state = 'IDLE';
    this.ended = false;
    this.provider.opened(this);
  },
  close: function () {
    this.state = 'NONE';
    this.url = this.pending = null;
    this.provider.closed(this);
  },
  stop: function () {
    this.pending = null;
    if (this.state !== 'NONE') this.state = 'IDLE';
  },
  setListener: function (l) { this.listener = l; },
  setDisplayRect: function () { this.need('setDisplayRect', ['IDLE', 'READY', 'PLAYING', 'PAUSED']); },
  setStreamingProperty: function () { this.need('setStreamingProperty', ['IDLE']); },
  setBufferingParam: function () { this.need('setBufferingParam', ['IDLE']); },
  prepareAsync: function (ok, failed) {
    this.need('prepareAsync', ['IDLE', 'READY']);
    this.pending = { ok: ok, failed: failed, at: page.clock.t + PREPARE_MS };
  },
  play: function () {
    this.need('play', ['READY', 'PLAYING', 'PAUSED']);
    this.state = 'PLAYING';
    this.playtime = -REPORT_EVERY_MS;
  },
  getCurrentStreamInfo: function () { this.need('getCurrentStreamInfo', ['READY', 'PLAYING', 'PAUSED']); return []; },
  getTotalTrackInfo: function () { this.need('getTotalTrackInfo', ['READY', 'PLAYING', 'PAUSED']); return []; },
  /** What AVPlay does by itself, looked at every 100 ms. */
  tick: function () {
    var p = this.pending;
    if (p && page.clock.t >= p.at) {
      this.pending = null;
      this.state = 'READY';
      p.ok();
    }
    if (this.state === 'PLAYING' && !this.ended && page.clock.t % REPORT_EVERY_MS < 100) {
      this.playtime += REPORT_EVERY_MS;
      this.listener.oncurrentplaytime(this.playtime);
    }
  }
};

/** A TV on [provider], which hears of each stream asked for (opened) and let go (closed), by its player. */
function tv(provider) {
  page.reset();
  var players = [new Player(provider), new Player(provider)];
  var given = players.slice();
  var playback = new Playback(new AvPlayer(undefined, { getPlayer: function () { return given.shift(); } }), function () {}, function () {},
    function () { return true; }, { ask: function (_url, done) { done(recovery.readAnswer(0, '', '')); } });
  return {
    playback: playback,
    /** Lets [ms] pass; how often the channel on stopped playing meanwhile. */
    run: function (ms) {
      var outages = 0;
      var was = playback.view().status;
      for (var at = 0; at < ms; at += 100) {
        page.advance(100);
        players.forEach(function (p) { p.tick(); });
        var is = playback.view().status;
        if (was === 'playing' && is !== 'playing') outages++;
        was = is;
      }
      return outages;
    }
  };
}

module.exports = { tv: tv };
