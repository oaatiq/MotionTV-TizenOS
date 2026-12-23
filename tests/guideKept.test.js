// What of a programme guide stays, and what never shows (guide.ts, guideCache.ts, core/xmltv): Android's
// rules since its commit bcb46b4 (GuideRepository.guideFor, "a guide read only part-way", MAX_PER_CHANNEL),
// and the guide saved on the TV.
'use strict';
var test = require('node:test');
var assert = require('node:assert/strict');
var page = require('./fakePage');
page.fake(true);
var guide = require('../build/app/guide');
var tvStore = require('../build/app/keyStore').tvStore;
var xmltv = require('../build/core/xmltv');
page.fake(false);

var HOUR = 3600000;
var realNow = Date.now;
var base = realNow();
var asked = [];
var kept = {};

tvStore.get = function (k) { return Promise.resolve(kept[k] === undefined ? null : JSON.parse(JSON.stringify(kept[k]))); };
tvStore.put = function (k, v) { kept[k] = JSON.parse(JSON.stringify(v)); return Promise.resolve(true); };
tvStore.remove = function (p, keep) {
  Object.keys(kept).forEach(function (k) { if (k.indexOf(p) === 0 && (!keep || k.indexOf(keep) !== 0)) delete kept[k]; });
  return Promise.resolve();
};

function time(ms) { return new Date(ms).toISOString().replace(/[-:T]/g, '').substring(0, 14) + ' +0000'; }

/** A guide of [ids], each with a show of four hours on now, called after its channel and [word]. */
function xml(ids, word, cut) {
  var from = Date.now() - HOUR / 2;
  var out = '<tv>' + ids.map(function (id) { return '<channel id="' + id + '"><display-name>' + id + '</display-name></channel>'; }).join('') +
    ids.map(function (id) { return '<programme start="' + time(from) + '" stop="' + time(from + 4 * HOUR) + '" channel="' + id + '"><title>' + word + ' ' + id + '</title></programme>'; }).join('\n') + '</tv>';
  return cut ? out.substring(0, cut) : out;
}

function entry(name) { return { name: name, url: 'http://x/' + name, tvgId: name, tvgName: null, guideShiftMin: null }; }

/** fetch() giving what [answer] says for an address: text, null for no connection, or 'silent'. */
function serve(answer) {
  global.window.fetch = function (url) {
    asked.push(url);
    var a = answer(url);
    if (a === null) return Promise.reject(new TypeError('Failed to fetch'));
    if (a === 'silent') return new Promise(function () {});
    return Promise.resolve({ ok: true, status: 200, headers: { get: function () { return null; } }, body: null, arrayBuffer: function () { return Promise.resolve(new Uint8Array(Buffer.from(a, 'utf8')).buffer); } });
  };
}

async function run(ms, step) {
  for (var t = 0; t < ms; t += step || 100) {
    page.advance(step || 100);
    for (var k = 0; k < 4; k++) await new Promise(function (r) { setImmediate(r); });
  }
}

function start(request) {
  page.reset();
  Date.now = function () { return base + page.clock.t; };
  guide.resetForTests();
  asked = [];
  var state = { playing: true, request: request };
  guide.keepGuideCurrent({ playing: function () { return state.playing; }, request: function () { return state.request; } });
  return state;
}

function end() {
  guide.resetForTests();
  page.fake(false);
  Date.now = realNow;
  delete global.window.fetch;
}

function onNow(playlistId, name) {
  var nn = guide.guideFor(playlistId).nowAndNext(entry(name), Date.now());
  return nn && nn.now ? nn.now.t : null;
}

test('after a restart the saved guide shows once a channel plays, with nothing asked; another playlist gets none of it', async function () {
  try {
    kept = {};
    serve(function () { return xml(['one', 'two'], 'Show'); });
    var request = { sources: ['http://g/?password=secret'], playlistId: 'p1', channels: [entry('one'), entry('two')] };
    start(request);
    await run(30000);
    assert.equal(onNow('p1', 'one'), 'Show one');
    assert.ok(kept.guide);
    assert.equal(JSON.stringify(kept).indexOf('secret'), -1, 'the guide\'s link is not kept');
    assert.equal(onNow('p2', 'one'), null, 'not another playlist\'s, whatever its channels are called');

    start({ sources: request.sources, playlistId: 'p1', channels: [entry('one'), entry('two')] });
    await run(3000);
    assert.equal(onNow('p1', 'two'), 'Show two');
    await run(60000);
    assert.equal(asked.length, 0, 'fresh, and made for these channels');

    start({ sources: request.sources, playlistId: 'p2', channels: [entry('one')] });
    await run(3000);
    assert.equal(guide.currentGuide().channelCount, 0);
    start({ sources: ['http://other/'], playlistId: 'p1', channels: [entry('one')] });
    await run(3000);
    assert.equal(guide.currentGuide().channelCount, 0, 'another guide link: not that one\'s');
  } finally { end(); }
});

test('a guide read only part-way does not take the place of a fuller one', async function () {
  try {
    kept = {};
    var cut = 0;
    serve(function () { var whole = xml(['one', 'two', 'three'], cut ? 'New' : 'Old'); return cut ? whole.substring(0, whole.indexOf('</programme>') + 14) : whole; });
    start({ sources: ['http://g/'], playlistId: 'p1', channels: [entry('one'), entry('two'), entry('three')] });
    await run(30000);
    assert.equal(guide.currentGuide().channelCount, 3);
    cut = 1;
    // Half a day old at an hourly look.
    guide.currentGuide().updatedAtMs -= 12 * HOUR;
    await run(HOUR);
    assert.equal(asked.length, 2);
    assert.equal(guide.currentGuide().channelCount, 3);
    assert.equal(guide.guideProblem(), guide.PARTLY_READ);
  } finally { end(); }
});

test('one read only part-way takes the place of a fuller one that has less left to show', async function () {
  try {
    kept = {};
    var cut = 0;
    serve(function () { var whole = xml(['one', 'two', 'three'], cut ? 'New' : 'Old'); return cut ? whole.substring(0, whole.indexOf('</programme>') + 14) : whole; });
    start({ sources: ['http://g/'], playlistId: 'p1', channels: [entry('one'), entry('two'), entry('three')] });
    await run(30000);
    cut = 1;
    guide.currentGuide().updatedAtMs -= 12 * HOUR;
    await run(2 * HOUR, 1000);
    assert.equal(onNow('p1', 'three'), 'Old three', 'it has hours left');
    // Its shows end 3.5 h after it was read: at the look before that, the new one has more to come.
    await run(HOUR + 60000, 1000);
    assert.equal(onNow('p1', 'one'), 'New one', 'in time: nothing went blank meanwhile');
    assert.equal(guide.guideProblem(), null);
    var looks = asked.length;
    await run(HOUR, 1000);
    assert.equal(asked.length, looks, 'and it is not downloaded at every look any more');
  } finally { end(); }
});

test('a guide with more than is kept: a whole one stays before it, one cut down as it was does not, after a restart too', async function () {
  try {
    kept = {};
    /** [ids] with a show each, and a channel with more programmes than one may have. */
    var big = function (ids, word) {
      var from = Date.now() - HOUR / 2;
      var crowd = '';
      for (var i = 0; i <= xmltv.MAX_PER_CHANNEL; i++) crowd += '<programme start="' + time(from + i * 60000) + '" stop="' + time(from + (i + 1) * 60000) + '" channel="crowd"><title>x</title></programme>';
      return xml(ids, word).replace('</tv>', '') + crowd + '</tv>';
    };
    var request = { sources: ['http://g/'], playlistId: 'p1', channels: [entry('one'), entry('two'), entry('three'), entry('crowd')] };
    var answer = function () { return xml(['one', 'two', 'three', 'crowd'], 'Whole'); };
    serve(function () { return answer(); });
    start(request);
    await run(30000);
    answer = function () { return big(['one', 'two'], 'Second'); };
    guide.currentGuide().updatedAtMs -= 12 * HOUR;
    await run(HOUR, 1000);
    assert.equal(onNow('p1', 'one'), 'Whole one');
    assert.equal(guide.guideProblem(), guide.MORE_THAN_KEPT);

    kept = {};
    answer = function () { return big(['one', 'two', 'three'], 'First'); };
    start(request);
    await run(30000);
    assert.equal(onNow('p1', 'three'), 'First three');
    // Read back after a restart, half a day old: the next, a channel shorter, is as good and newer.
    kept.guide.at -= 12 * HOUR;
    answer = function () { return big(['one', 'two'], 'Second'); };
    start({ sources: request.sources, playlistId: 'p1', channels: request.channels });
    await run(3000);
    assert.equal(onNow('p1', 'one'), 'First one');
    await run(30000);
    assert.equal(onNow('p1', 'one'), 'Second one');
    assert.equal(guide.guideProblem(), null);
  } finally { end(); }
});

test('the playlist changed while its guide is on its way: that one is dropped, and the new one\'s is read', async function () {
  try {
    kept = {};
    serve(function (url) { return url === 'http://slow/' ? 'silent' : xml(['one'], 'Second'); });
    var state = start({ sources: ['http://slow/'], playlistId: 'p1', channels: [entry('one')] });
    await run(30000);
    assert.equal(guide.isLoading(), true);
    state.request = { sources: ['http://fast/'], playlistId: 'p2', channels: [entry('one')] };
    await run(8000);
    assert.equal(guide.isLoading(), false);
    assert.equal(guide.guideProblem(), null);
    assert.equal(onNow('p2', 'one'), 'Second one');
  } finally { end(); }
});

test('one channel cannot take the room of the ones after it, and a guide cut down says so', function () {
  var t0 = Date.UTC(2026, 0, 1);
  var text = '<tv>';
  for (var i = 0; i < 6; i++) text += '<programme start="' + time(t0 + i * HOUR) + '" stop="' + time(t0 + (i + 1) * HOUR) + '" channel="a"><title>A' + i + '</title></programme>';
  text += '<programme start="' + time(t0) + '" stop="' + time(t0 + HOUR) + '" channel="b"><title>B</title></programme></tv>';
  var read = function (perChannel) {
    var r = new xmltv.XmltvReader({ 'i:a': true, 'i:b': true }, t0, t0 + 24 * HOUR, 'en', 100, perChannel);
    r.feed(text);
    return r.end();
  };
  var cut = read(3);
  assert.deepEqual(cut.channels.map(function (c) { return c.programmes.length; }), [3, 1]);
  assert.equal(cut.truncated, true);
  assert.equal(cut.brokenOff, false);
  assert.equal(read(6).truncated, false);
});

test('a programme over midnight and over a clock change is on when its own offsets say', function () {
  // Paris, the night the clocks went forward: 23:30 +0100 to 04:00 +0200 is three and a half hours.
  var text = '<tv><programme start="20260328233000 +0100" stop="20260329040000 +0200" channel="a"><title>Night</title></programme>' +
    '<programme start="20260329040000 +0200" stop="20260329060000 +0200" channel="a"><title>Morning</title></programme></tv>';
  var wanted = { 'i:a': true };
  var r = xmltv.parseXmltv(text, wanted, Date.UTC(2026, 2, 28), Date.UTC(2026, 2, 30), 'en');
  var g = xmltv.guideOf(r.channels, 1, [], 'p', wanted);
  var at = function (ms) { var nn = g.nowAndNext(entry('a'), ms); return nn && nn.now && nn.now.t; };
  assert.equal(at(Date.UTC(2026, 2, 28, 22, 29)), null);
  assert.equal(at(Date.UTC(2026, 2, 28, 22, 30)), 'Night');
  assert.equal(at(Date.UTC(2026, 2, 29, 1, 59)), 'Night');
  assert.equal(at(Date.UTC(2026, 2, 29, 2, 0)), 'Morning');
});
