// The film player (app/filmPlayer) on a stand-in AVPlay that keeps AVPlay's states: a place to start at,
// seeking, the next episode, a film cut off or refused, and that leaving it, at any moment, starts
// nothing and leaves nothing open.
'use strict';
var test = require('node:test');
var assert = require('node:assert/strict');
var page = require('./fakePage');
page.fake(true);
var FilmPlayer = require('../build/app/filmPlayer').FilmPlayer;
var AvPlayer = require('../build/platform/avplay').AvPlayer;
var connection = require('../build/app/connection');
var recovery = require('../build/core/recovery');
var filmRecovery = require('../build/core/filmRecovery');
var FilmView = require('../build/app/filmView').FilmView;
var screen = require('../build/app/screen');
page.fake(false);

function invalid(what) { throw Object.assign(new Error(what), { name: 'InvalidStateError' }); }

function fakeAvplay() {
  var av = { state: 'NONE', at: 0, length: 6000000, calls: [], opened: [], seeks: [], tracks: [], refuseSeek: false, holdPrepare: false };
  av.open = function (u) { if (av.state !== 'NONE') invalid('open'); av.state = 'IDLE'; av.at = 0; av.opened.push(u); };
  av.close = function () { av.state = 'NONE'; };
  av.stop = function () { if (av.state === 'NONE') invalid('stop'); av.state = 'IDLE'; };
  av.setListener = function (l) { av.l = l; };
  av.setDisplayRect = av.setStreamingProperty = function () {};
  av.setDisplayMethod = function (m) { av.method = m; };
  av.prepareAsync = function (ok, no) { av.prepared = function () { av.state = 'READY'; ok(); }; av.refused = no; if (!av.holdPrepare) setTimeout(av.prepared, 100); };
  av.play = function () { if (av.state !== 'READY' && av.state !== 'PAUSED') invalid('play'); av.state = 'PLAYING'; };
  av.pause = function () { if (av.state !== 'PLAYING') invalid('pause'); av.state = 'PAUSED'; };
  av.getState = function () { return av.state; };
  av.getDuration = function () { return av.length; };
  av.getCurrentTime = function () { return av.at; };
  av.seekTo = function (ms, ok, no) {
    if (av.state === 'NONE' || av.state === 'IDLE') invalid('seekTo');
    av.seeks.push(ms);
    setTimeout(function () { if (av.refuseSeek) no({ name: 'NotSupportedError' }); else { av.at = ms; ok(); } }, 50);
  };
  av.setSelectTrack = function (type, i) { av.tracks.push(type + i); };
  /** The film plays for [ms], as AVPlay tells of it. */
  av.run = function (ms) {
    for (var t = 0; t < ms; t += 250) {
      page.advance(250);
      if (av.state === 'PLAYING') { av.at += 250; av.l.oncurrentplaytime(av.at); }
    }
  };
  return av;
}

function item(id) { return { kind: 'episode', id: id, url: 'http://x/' + id, title: 'Show', subtitle: id, posterUrl: null, extension: null, seriesId: 's', season: 1, episode: 1, episodeTitle: null }; }

function start(options) {
  options = options || {};
  page.reset();
  var av = fakeAvplay();
  if (options.av) options.av(av);
  var s = { av: av, saved: [], finished: 0, saver: [], answer: recovery.readAnswer(0, '', '') };
  s.film = new FilmPlayer(new AvPlayer(av), {
    changed: function () {}, finished: function () { s.finished++; s.film.leave(); }, screensaver: function (on) { s.saver.push(on); },
    record: function (p, at, length) { s.saved.push([p.id, at, length]); }, ask: function (u, done) { setTimeout(function () { done(s.answer); }, 10); }
  }, 'UA', { queue: (options.queue || ['a']).map(item), startPositionMs: options.at || 0, token: 1 });
  s.lastSaved = function () { return s.saved[s.saved.length - 1]; };
  return s;
}

var realNow = Date.now;
function run(name, fn) {
  test(name, function () { try { fn(); } finally { connection.tell(true); page.fake(false); Date.now = realNow; } });
}

run('a film starts where it was stopped, shown whole, and says its length', function () {
  var s = start({ at: 90000 });
  page.advance(100);
  assert.deepEqual(s.av.seeks, [90000]);
  assert.equal(s.av.state, 'READY', 'not from its beginning first');
  s.av.run(1000);
  assert.equal(s.film.phase, 'playing');
  assert.equal(s.film.duration, 6000000);
  assert.ok(s.film.position >= 90000);
  assert.equal(s.av.method, 'PLAYER_DISPLAY_MODE_LETTER_BOX');
  assert.equal(s.saver[s.saver.length - 1], false);
});

run('Back while it opens: it never starts, and nothing of it is left', function () {
  var s = start({ av: function (av) { av.holdPrepare = true; } });
  var late = s.av.prepared;
  s.film.leave();
  assert.equal(s.av.state, 'NONE');
  late();
  s.av.state = 'NONE';
  page.advance(60000);
  assert.equal(s.av.opened.length, 1);
  assert.equal(page.pending(), 0);
  assert.equal(s.film.phase, 'opening');
});

run('from episode to episode quickly: only the last one plays', function () {
  var s = start({ queue: ['a', 'b', 'c'], av: function (av) { av.holdPrepare = true; } });
  var first = s.av.prepared;
  s.film.next();
  s.film.next();
  s.av.state = 'IDLE';
  first();
  assert.notEqual(s.av.state, 'PLAYING', 'the first one\'s prepareAsync is not heard');
  s.av.state = 'IDLE';
  s.av.prepared();
  s.av.run(500);
  assert.equal(s.av.opened[s.av.opened.length - 1], 'http://x/c');
  assert.equal(s.film.phase, 'playing');
});

run('saved every 10 s, on pause and on leaving', function () {
  var s = start();
  s.av.run(11000);
  assert.equal(s.saved.length, 1);
  s.film.pause();
  assert.equal(s.saved.length, 2);
  assert.equal(s.av.state, 'PAUSED');
  s.film.leave();
  assert.equal(s.saved.length, 3);
  assert.equal(page.pending(), 0);
});

run('played to its end: watched, and the next episode; after the last, out of the player', function () {
  var s = start({ queue: ['a', 'b'] });
  s.av.run(1000);
  s.av.at = 5999000;
  s.av.run(500);
  s.av.l.onstreamcompleted();
  page.advance(0);
  assert.deepEqual(s.lastSaved(), ['a', 6000000, 6000000]);
  assert.equal(s.av.opened[1], 'http://x/b');
  s.av.run(1000);
  s.av.at = 5999000;
  s.av.run(250);
  s.av.l.onstreamcompleted();
  page.advance(0);
  assert.equal(s.finished, 1);
  assert.equal(s.av.opened.length, 2);
});

run('cut off well before its end: not watched, and opened again where it stopped; ending there again is its end', function () {
  var s = start();
  s.av.run(1000);
  s.av.at = 1000000;
  s.av.run(250);
  s.av.l.onstreamcompleted();
  page.advance(0);
  assert.equal(s.film.phase, 'waiting');
  assert.ok(s.lastSaved()[1] < 1100000);
  page.advance(2000);
  assert.equal(s.av.opened.length, 2);
  s.av.run(500);
  assert.ok(s.av.seeks[0] >= 1000000);
  s.av.l.onstreamcompleted();
  page.advance(0);
  assert.equal(s.finished, 1);
});

run('several seeks in a row: the TV gets the first and the last; a film it cannot move in is said to be so', function () {
  var s = start();
  s.av.run(1000);
  s.film.seekBy(30000);
  s.film.seekBy(30000);
  s.film.seekBy(30000);
  page.advance(200);
  assert.equal(s.av.seeks.length, 2);
  assert.ok(Math.abs(s.av.seeks[1] - 91000) < 500, String(s.av.seeks));
  assert.equal(s.film.seekable(), true);
  s.av.refuseSeek = true;
  s.film.seekBy(-10000);
  page.advance(100);
  assert.equal(s.film.seekable(), false);
  assert.ok(Math.abs(s.film.position - s.av.at) < 500, 'where it is, not where it was to go');
  s.film.seekBy(30000);
  assert.equal(s.av.seeks.length, 3);
});

run('a stream with no length is not moved in, and its end is its end', function () {
  var s = start({ av: function (av) { av.length = 0; } });
  s.av.run(1000);
  assert.equal(s.film.seekable(), false);
  s.film.seekBy(30000);
  assert.deepEqual(s.av.seeks, []);
  s.av.l.onstreamcompleted();
  page.advance(0);
  assert.equal(s.finished, 1);
});

run('30 s forward near the end is the end', function () {
  var s = start({ queue: ['a', 'b'] });
  s.av.run(1000);
  s.film.seekTo(5990000);
  page.advance(100);
  s.film.seekBy(30000);
  assert.equal(s.film.index, 1);
});

run('a provider that refuses for a moment is asked again unsaid; one with no such film is not', function () {
  var s = start({ av: function (av) { av.holdPrepare = true; } });
  s.answer = recovery.readAnswer(403, 'Forbidden', '');
  s.av.refused({ name: 'x', message: 'PLAYER_ERROR_CONNECTION_FAILED' });
  page.advance(20);
  assert.equal(s.av.state, 'NONE', 'its connection let go before the provider is asked');
  assert.equal(s.film.notice, null);
  page.advance(1500);
  assert.equal(s.av.opened.length, 2);
  s.answer = recovery.readAnswer(404, '', '');
  s.av.refused({ name: 'x', message: 'PLAYER_ERROR_CONNECTION_FAILED' });
  page.advance(120000);
  assert.equal(s.av.opened.length, 2);
  assert.equal(s.film.error, 'The provider does not have this right now.');
  assert.equal(s.film.healing, false);
});

run('a server that stays down: six quick tries, then behind the error screen, which goes once it plays', function () {
  var s = start({ av: function (av) { av.holdPrepare = true; } });
  for (var i = 0; i < 7; i++) {
    s.av.refused({ message: 'PLAYER_ERROR_CONNECTION_FAILED' });
    page.advance(16000);
  }
  assert.equal(s.av.opened.length, 7);
  assert.match(s.film.error, /keeps trying by itself/);
  page.advance(16000);
  assert.equal(s.av.opened.length, 8);
  assert.ok(s.film.error, 'its words stay while it is tried');
  s.av.prepared();
  s.av.run(500);
  assert.equal(s.film.error, null);
  assert.equal(s.film.phase, 'playing');
});

run('no network: said, and played on from its place as soon as it is back', function () {
  var s = start();
  s.av.run(5000);
  connection.tell(false);
  s.av.l.onerror('PLAYER_ERROR_CONNECTION_FAILED');
  page.advance(20);
  assert.match(s.film.notice, /No network connection/);
  connection.tell(true);
  page.advance(2000);
  assert.equal(s.av.opened.length, 2);
  page.advance(200);
  assert.ok(s.av.seeks[0] > 4000);
});

run('stopped to load: said after 8 s, reconnected after 28 s with nothing more coming', function () {
  var s = start();
  s.av.run(5000);
  s.av.l.onbufferingstart();
  page.advance(8000);
  assert.equal(s.film.notice, 'Waiting for the provider…');
  page.advance(20000);
  assert.equal(s.av.state, 'NONE');
  page.advance(2000);
  assert.equal(s.av.opened.length, 2);
});

run('a film that hangs while AVPlay goes on telling of the same place is opened again there; so is one that loads', function () {
  Date.now = function () { return page.clock.t; };
  [false, true].forEach(function (loading) {
    var s = start();
    s.av.run(5000);
    if (loading) s.av.l.onbufferingstart();
    var at = s.av.at;
    for (var ms = 500; ms <= 40000 && s.av.opened.length === 1; ms += 500) {
      page.advance(500);
      if (s.av.state === 'PLAYING') s.av.l.oncurrentplaytime(at);
      if (ms === 6000) assert.equal(s.film.busy(), true, 'the dots meanwhile');
    }
    assert.equal(s.av.opened.length, 2, loading ? 'loading' : 'playing');
    s.av.run(1000);
    assert.deepEqual(s.av.seeks, [at]);
    assert.equal(s.film.phase, 'playing');
    s.film.leave();
  });
});

run('a film that loads plays again as soon as its place moves, even should AVPlay not say that it is done loading', function () {
  var s = start();
  s.av.run(5000);
  s.av.l.onbufferingstart();
  page.advance(3000);
  s.av.l.oncurrentplaytime(s.av.at);
  assert.equal(s.film.phase, 'loading', 'the same place');
  s.av.run(500);
  assert.equal(s.film.phase, 'playing');
  s.av.run(60000);
  assert.equal(s.av.opened.length, 1);
});

run('an error AVPlay does not name: a film that was playing is started again where it stopped, six times; then it is said', function () {
  var s = start({ av: function (av) { av.holdPrepare = true; } });
  s.answer = recovery.readAnswer(200, '', '\u0000\u0000\u0000 ftypisom');
  s.av.prepared();
  s.av.run(60000);
  s.av.l.onerror('PLAYER_ERROR_GENEREIC');
  page.advance(20);
  assert.equal(s.film.notice, filmRecovery.FILM_STARTING_AGAIN);
  page.advance(2000);
  assert.equal(s.av.opened.length, 2);
  s.av.prepared();
  s.av.run(31000);
  assert.ok(s.av.seeks[0] >= 59000, 'where it stopped');
  assert.equal(s.film.phase, 'playing');
  // Now it fails each time, without playing at all.
  s.av.l.onerror('PLAYER_ERROR_GENEREIC');
  for (var i = 0; i < 6; i++) {
    page.advance(16000);
    assert.equal(s.av.opened.length, 3 + i);
    s.av.refused({ message: 'PLAYER_ERROR_GENEREIC' });
  }
  page.advance(600000);
  assert.equal(s.av.opened.length, 8);
  assert.equal(s.film.error, 'This could not be played. Try again in a moment.');
  assert.equal(s.film.healing, false);
});

run('an error AVPlay does not name, for one that never played: not tried again, nor for the next episode', function () {
  var s = start({ queue: ['a', 'b'], av: function (av) { av.holdPrepare = true; } });
  s.answer = recovery.readAnswer(200, '', '\u0000\u0000\u0000 ftypisom');
  s.av.prepared();
  s.av.run(5000);
  s.film.next();
  // Its first report only: that is not playing yet.
  s.av.prepared();
  s.av.l.oncurrentplaytime(0);
  s.av.l.onerror('PLAYER_ERROR_GENEREIC');
  page.advance(600000);
  assert.equal(s.av.opened.length, 2);
  assert.equal(s.film.error, 'This could not be played. Try again in a moment.');
});

run('moved in while paused, and the TV never answers: watched once it plays, and opened again where it was to go', function () {
  var s = start();
  s.av.run(5000);
  s.film.pause();
  var seekTo = s.av.seekTo;
  s.av.seekTo = function () {};
  s.film.seekBy(30000);
  s.av.seekTo = seekTo;
  page.advance(5000);
  s.film.play();
  s.av.run(27000);
  assert.equal(s.film.busy() || s.film.notice !== null, true, 'said meanwhile');
  assert.equal(s.av.opened.length, 1);
  s.av.run(5000);
  assert.equal(s.av.opened.length, 2);
  assert.ok(Math.abs(s.av.seeks[0] - 35000) < 500, String(s.av.seeks));
  s.av.run(3000);
  assert.equal(s.film.phase, 'playing');
  assert.equal(s.film.busy(), false);
  assert.ok(Math.abs(s.film.position - s.av.at) < 500, 'where it is');
});

run('moved in while paused, answered: it plays on from there, with nothing opened again', function () {
  var s = start();
  s.av.run(5000);
  s.film.pause();
  s.film.seekBy(30000);
  s.film.play();
  s.av.run(60000);
  assert.equal(s.av.opened.length, 1);
  assert.equal(s.film.phase, 'playing');
  assert.equal(s.film.notice, null);
});

run('its end: nothing is opened or closed from inside AVPlay\'s own callback; left at that moment, the next one does not start', function () {
  var s = start({ queue: ['a', 'b'] });
  s.av.run(1000);
  s.av.at = 5999000;
  s.av.run(250);
  s.av.l.onstreamcompleted();
  assert.equal(s.av.state, 'PLAYING');
  assert.equal(s.av.opened.length, 1);
  page.advance(0);
  assert.equal(s.av.opened[1], 'http://x/b');

  s = start({ queue: ['a', 'b'] });
  s.av.run(1000);
  s.av.at = 5999000;
  s.av.run(250);
  s.av.l.onstreamcompleted();
  s.film.leave();
  page.advance(60000);
  assert.equal(s.av.opened.length, 1);
  assert.equal(s.av.state, 'NONE');
});

run('⏩ or ⏪ held is one press: a film never runs to its end under the finger', function () {
  var s = start({ queue: ['a', 'b'], av: function (av) { av.length = 1200000; } });
  screen.start({ innerHTML: '', className: '', querySelectorAll: function () { return []; } }, {}, { render: function () { return ''; }, key: function () { return true; } });
  s.av.run(60000);
  var view = new FilmView(s.film, { back: function () {}, liveTv: function () {} });
  var hold = function (k) {
    for (var i = 0; i < 60; i++) {
      assert.equal(view.key(k, 'down', i > 0), true);
      page.advance(60);
    }
    view.key(k, 'up', false);
  };
  hold('ff');
  assert.equal(s.film.current().id, 'a');
  assert.ok(Math.abs(s.film.position - 90000) < 1000, String(s.film.position));
  hold('rew');
  assert.ok(Math.abs(s.film.position - 80000) < 1000, String(s.film.position));
  // Pressed again and again, each press counts.
  for (var i = 0; i < 3; i++) view.key('ff', 'down', false);
  page.advance(200);
  assert.ok(Math.abs(s.film.position - 170000) < 1000, String(s.film.position));
  view.leave();
});

run('paused a minute, or MotionTV off the screen: its connection is let go; Play opens it at the same place', function () {
  var s = start();
  s.av.run(5000);
  s.film.pause();
  page.advance(60000);
  assert.equal(s.av.state, 'NONE');
  assert.equal(s.film.showsPlay(), true);
  s.film.play();
  page.advance(200);
  assert.equal(s.av.state, 'PLAYING');
  assert.ok(s.av.seeks[0] >= 4750);
  s.av.run(1000);
  s.film.hidden();
  assert.equal(s.av.state, 'NONE');
  s.film.visible();
  page.advance(120000);
  assert.equal(s.av.opened.length, 2, 'coming back opens nothing by itself');
});

run('paused while it opens: it opens paused', function () {
  var s = start();
  s.film.pause();
  page.advance(200);
  assert.equal(s.av.state, 'PAUSED');
  assert.equal(s.film.phase, 'paused');
});

run('subtitles show only once chosen, without their marks', function () {
  var s = start();
  s.av.run(500);
  s.av.l.onsubtitlechange(1000, 'no');
  assert.equal(s.film.subtitle, '');
  s.film.chooseText(3);
  assert.deepEqual(s.av.tracks, ['TEXT3']);
  s.av.l.onsubtitlechange(1000, '{\\an8}<i>Hello</i><br>you');
  assert.equal(s.film.subtitle, 'Hello\nyou');
  page.advance(1000);
  assert.equal(s.film.subtitle, '');
});
