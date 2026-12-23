// A provider that allows one stream and ends the older one when a second opens, met through a playlist
// that says nothing of an account: the next channel loaded in advance costs the channel on its stream. It
// may, once; it must not again at each try, for as long as the viewer watches.
'use strict';
var test = require('node:test');
var assert = require('node:assert/strict');
var page = require('./fakePage');
var tv = require('./strictAvplay').tv;

var MINUTE = 60000;

function channel(n) {
  return {
    stableId: 'c' + n, key: 'c' + n, number: n, name: 'Channel ' + n, group: 'G',
    entry: { name: 'Channel ' + n, url: 'http://p.example/' + n, logo: null, group: 'G', tvgId: null, tvgChno: null, userAgent: null, referer: null, idName: null, tvgName: null, guideShiftMin: null }
  };
}
var ONE = channel(1), TWO = channel(2), THREE = channel(3), FOUR = channel(4), FIVE = channel(5);

/**
 * [streams]: how many it allows. The older one is ended; AVPlay plays out [bufferedMs] first, then says so
 * as [says]: 'ended', 'error', or 'stall' (it buffers, and gives up 6 s later).
 */
function provider(streams, bufferedMs, says) {
  var open = [];
  var asked = [];
  function cut(player) {
    var url = player.url;
    setTimeout(function () {
      if (player.url !== url) return; // let go meanwhile
      player.ended = true;
      if (says === 'ended') player.listener.onstreamcompleted();
      else if (says === 'error') player.listener.onerror('PLAYER_ERROR_CONNECTION_FAILED');
      else {
        player.listener.onbufferingstart();
        setTimeout(function () { if (player.url === url) player.listener.onerror('PLAYER_ERROR_CONNECTION_FAILED'); }, 6000);
      }
    }, bufferedMs);
  }
  return {
    opened: function (player) {
      asked.push(player.url);
      open.push(player);
      if (open.length > streams) cut(open.shift());
    },
    closed: function (player) { open = open.filter(function (p) { return p !== player; }); },
    times: function (c) { return asked.filter(function (url) { return url === c.entry.url; }).length; }
  };
}

test('the next channel costs the one on its stream once at most, whatever AVPlay had buffered and however it says so', function () {
  ['ended', 'error', 'stall'].forEach(function (says) {
    [1500, 12000, 19000, 30000].forEach(function (bufferedMs) {
      var what = says + ', ' + bufferedMs + ' ms buffered';
      var p = provider(1, bufferedMs, says);
      var s = tv(p);
      try {
        s.playback.play(ONE, page.clock.t, 'start', null, null);
        s.run(6000);
        // CH+, once; then the viewer watches.
        s.playback.play(TWO, page.clock.t, 'switch', null, THREE);
        var outages = s.run(5 * MINUTE);
        assert.ok(outages <= 1, what + ': stopped ' + outages + ' times');
        assert.equal(p.times(TWO), 2, what + ': opened, and once more after the cut');
        assert.equal(p.times(THREE), 1, what + ': not loaded again with the try');
        assert.equal(s.playback.view().status, 'playing', what);
      } finally { page.fake(false); }
    });
  });
});

test('after a second channel lost that way, nothing more is loaded in advance, and no channel is cut', function () {
  var p = provider(1, 1500, 'ended');
  var s = tv(p);
  try {
    s.playback.play(ONE, page.clock.t, 'start', null, null);
    s.run(6000);
    s.playback.play(TWO, page.clock.t, 'switch', null, THREE);
    s.run(MINUTE);
    assert.equal(s.playback.preloadPaused(), null, 'one loss does not stop it');
    s.playback.play(THREE, page.clock.t, 'switch', null, FOUR);
    assert.equal(s.run(MINUTE), 1);
    assert.match(s.playback.preloadPaused(), /stalled or was lost 2 times/);
    s.playback.play(FOUR, page.clock.t, 'switch', null, FIVE);
    assert.equal(s.run(5 * MINUTE), 0);
    assert.equal(p.times(FIVE), 0);
    assert.equal(p.times(FOUR), 2, 'loaded in advance once, then watched');
  } finally { page.fake(false); }
});

test('a provider that allows two streams: the next channel is ready, and nothing is cut or let go', function () {
  var p = provider(2, 1500, 'ended');
  var s = tv(p);
  try {
    s.playback.play(ONE, page.clock.t, 'start', null, null);
    s.run(6000);
    s.playback.play(TWO, page.clock.t, 'switch', null, THREE);
    s.run(6000);
    s.playback.play(THREE, page.clock.t, 'switch', null, FOUR);
    assert.equal(s.run(5 * MINUTE), 0);
    assert.equal(p.times(THREE), 1, 'the stream loaded in advance is the one watched');
    assert.equal(s.playback.preloadPaused(), null);
  } finally { page.fake(false); }
});
