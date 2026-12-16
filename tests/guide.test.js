// Keeping the programme guide of the playlist in use, as Android MotionTV does (GuideRepository,
// AppViewModel.keepGuideCurrent): when it is fetched, what it keeps, and what Settings says when it
// cannot be. The guide is downloaded as a stream and read in slices (D-02): IPTV-14.
'use strict';
var test = require('node:test');
var assert = require('node:assert/strict');
var zlib = require('zlib');
var page = require('./fakePage');

page.fake(true);
var guide = require('../build/app/guide');
var records = require('../build/app/records');
var quiet = require('../build/app/quiet');
page.fake(false);

var HOUR = 3600000;
var LINK = 'http://panel.example/xmltv.php?username=anna&password=secret99';

function xmltvTime(ms) {
  var d = new Date(ms);
  function two(n) { return (n < 10 ? '0' : '') + n; }
  return d.getUTCFullYear() + two(d.getUTCMonth() + 1) + two(d.getUTCDate()) + two(d.getUTCHours()) + two(d.getUTCMinutes()) + '00 +0000';
}

function guideXml(channelId, titles) {
  var start = Date.now() - 30 * 60000;
  var parts = ['<?xml version="1.0" encoding="UTF-8"?>', '<tv>', '<channel id="' + channelId + '"><display-name>Kids</display-name></channel>'];
  // Channels the playlist does not have: most of a real guide.
  for (var c = 0; c < 300; c++) parts.push('<channel id="other' + c + '"><display-name>Other ' + c + '</display-name></channel>');
  for (c = 0; c < 300; c++) {
    for (var h = 0; h < 10; h++) parts.push('<programme start="' + xmltvTime(start + h * HOUR) + '" stop="' + xmltvTime(start + (h + 1) * HOUR) + '" channel="other' + c + '"><title>Other show</title><desc>A long description of the show.</desc></programme>');
  }
  titles.forEach(function (title, i) {
    parts.push('<programme start="' + xmltvTime(start + i * HOUR) + '" stop="' + xmltvTime(start + (i + 1) * HOUR) + '" channel="' + channelId + '"><title>' + title + '</title></programme>');
  });
  parts.push('</tv>');
  return Buffer.from(parts.join('\n'), 'utf8');
}

var asked = [];
var cancelled = 0;

/**
 * fetch(), answering from [table]: address → { status, body (Buffer), chunk, noStream, length,
 * silent (fetch never answers), stallAfter (bytes after which the stream sends nothing more) }.
 */
function installFetch(table) {
  asked = [];
  cancelled = 0;
  global.window.fetch = function (url) {
    asked.push(url);
    var a = typeof table === 'function' ? table(url) : table[url];
    if (!a) return Promise.reject(new TypeError('Failed to fetch'));
    if (a.silent) return new Promise(function () {});
    var data = a.body || Buffer.alloc(0);
    var at = 0;
    var size = a.chunk || 8192;
    return Promise.resolve({
      ok: a.status >= 200 && a.status < 300,
      status: a.status,
      headers: { get: function (name) { return name === 'content-length' ? String(a.length || data.length) : null; } },
      body: a.noStream ? null : {
        getReader: function () {
          return {
            read: function () {
              if (a.stallAfter !== undefined && at >= a.stallAfter) return new Promise(function () {});
              if (at >= data.length) return Promise.resolve({ done: true });
              var value = new Uint8Array(data.subarray(at, at + size));
              at += size;
              return Promise.resolve({ done: false, value: value });
            },
            cancel: function () { cancelled++; }
          };
        }
      },
      arrayBuffer: function () { return Promise.resolve(data.buffer.slice(data.byteOffset, data.byteOffset + data.length)); }
    });
  };
}

function entry(name, tvgId) {
  return { name: name, url: 'http://x/' + name, logo: null, group: null, tvgId: tvgId || null, tvgChno: null, userAgent: null, referer: null, idName: null, tvgName: null, guideShiftMin: null };
}

/** Moves the page's clock on by [ms], letting the promises of each step settle. */
async function run(ms) {
  var step = 50;
  for (var t = 0; t < ms; t += step) {
    page.advance(Math.min(step, ms - t));
    for (var k = 0; k < 4; k++) await new Promise(function (resolve) { setImmediate(resolve); });
  }
}

/** Starts keeping the guide current for a playlist of [channels] naming [sources]. */
var realDateNow = Date.now;
var dateBase = realDateNow();

function start(sources, channels) {
  page.reset();
  // The guide's age is measured on the TV's clock (Date.now): it moves with the page's clock here.
  Date.now = function () { return dateBase + page.clock.t; };
  guide.resetForTests();
  var state = { playing: false, request: { sources: sources, playlistId: 'p1', channels: channels } };
  guide.keepGuideCurrent({
    playing: function () { return state.playing; },
    request: function () { return state.request; }
  });
  return state;
}

test('the guide is first fetched 20 s after a channel plays, read as it streams in, gzipped', async function () {
  var channels = [entry('Kids', 'kids.example')];
  installFetch({ 'http://panel.example/xmltv.php?username=anna&password=secret99': { status: 200, body: zlib.gzipSync(guideXml('kids.example', ['Cartoons', 'Songs'])), chunk: 3000 } });
  var state = start([LINK], channels);
  try {
    await run(30000);
    assert.equal(asked.length, 0, 'nothing before the first channel plays');
    state.playing = true;
    await run(19000);
    assert.equal(asked.length, 0, 'not in the first 20 s');
    await run(6000);
    assert.equal(asked.length, 1);
    await run(5000);
    assert.equal(guide.isLoading(), false);
    assert.equal(guide.guideProblem(), null);
    var g = guide.currentGuide();
    assert.equal(g.channelCount, 1);
    assert.equal(g.playlistId, 'p1');
    var nn = g.nowAndNext(channels[0], Date.now());
    assert.equal(nn.now.t, 'Cartoons');
    assert.equal(nn.next.t, 'Songs');
    // The records say how it went, never the link: it holds the user name and password.
    var log = JSON.stringify(records.allLog());
    assert.match(log, /Programme guide loaded: 1 channel/);
    assert.doesNotMatch(log, /secret99|panel\.example/);
    // Within the hour nothing is fetched again; nor at the hourly look while it is current.
    await run(HOUR + 5000);
    assert.equal(asked.length, 1, 'current and covering the playlist: not fetched again');
  } finally {
    guide.resetForTests();
    page.fake(false);
    Date.now = realDateNow;
  }
});

test('a plain guide is read too; a guide link set for the playlist replaces the one it names', async function () {
  var channels = [entry('Kids')];
  installFetch({
    'http://named.example/guide.xml': { status: 200, body: guideXml('k', ['From the playlist']) },
    'http://set.example/epg.xml': { status: 200, body: guideXml('kids.tv', ['From the link set']), chunk: 100000 }
  });
  var state = start(['http://named.example/guide.xml'], channels);
  try {
    state.playing = true;
    await run(25000);
    assert.equal(guide.currentGuide().nowAndNext(channels[0], Date.now()).now.t, 'From the playlist', 'found by its name: Kids');
    // Settings sets a link: once it has stayed for 2 s, it is fetched.
    state.request = { sources: ['http://set.example/epg.xml'], playlistId: 'p1', channels: channels };
    await run(4000);
    assert.deepEqual(asked, ['http://named.example/guide.xml', 'http://set.example/epg.xml']);
    assert.equal(guide.currentGuide().nowAndNext(channels[0], Date.now()).now.t, 'From the link set');
    // The playlist names none and none is set: the guide goes.
    state.request = { sources: [], playlistId: 'p1', channels: channels };
    await run(4000);
    assert.equal(guide.currentGuide().updatedAtMs, 0);
  } finally {
    guide.resetForTests();
    page.fake(false);
    Date.now = realDateNow;
  }
});

test('Settings says why a guide did not load, in Android\'s words; the first guide that works wins', async function () {
  var channels = [entry('Kids', 'kids.example')];
  var cases = [
    [{ status: 404 }, 'The provider has no programme guide at this link.'],
    [{ status: 401 }, 'The provider refused the programme guide link. Check the user name and password in it.'],
    [{ status: 503 }, 'The provider\'s server did not send the programme guide (error 503). MotionTV tries again later.'],
    [{ status: 200, body: Buffer.from('<!DOCTYPE html><html><body>Login required</body></html>') }, 'The programme guide link opened, but what it sent is not a programme guide.'],
    [null, 'The TV could not open the programme guide. Check its link and the internet connection.'],
    [{ status: 200, body: Buffer.from('<tv>'), noStream: true, length: 80 * 1024 * 1024 }, 'The programme guide is too large for this TV\'s memory.']
  ];
  for (var i = 0; i < cases.length; i++) {
    installFetch({ 'http://g.example/epg.xml': cases[i][0] });
    var state = start(['http://g.example/epg.xml'], channels);
    try {
      state.playing = true;
      await run(25000);
      assert.equal(guide.guideProblem(), cases[i][1]);
      assert.equal(guide.currentGuide().updatedAtMs, 0);
    } finally {
      guide.resetForTests();
      page.fake(false);
    }
  }
  // Three guides named: the first fails, the second has the channel.
  installFetch({
    'http://a.example/1.xml': { status: 404 },
    'http://a.example/2.xml.gz': { status: 200, body: zlib.gzipSync(guideXml('kids.example', ['Second guide'])) }
  });
  var three = start(['http://a.example/1.xml', 'http://a.example/2.xml.gz', 'http://a.example/3.xml', 'http://a.example/4.xml'], channels);
  try {
    three.playing = true;
    await run(30000);
    assert.equal(guide.guideProblem(), null);
    assert.equal(guide.currentGuide().nowAndNext(channels[0], Date.now()).now.t, 'Second guide');
    assert.deepEqual(asked, ['http://a.example/1.xml', 'http://a.example/2.xml.gz', 'http://a.example/3.xml'], 'three at most');
  } finally {
    guide.resetForTests();
    page.fake(false);
    Date.now = realDateNow;
  }
});

test('a guide that stops loading keeps the one there is; it is tried again at the hourly look', async function () {
  var channels = [entry('Kids', 'kids.example')];
  var answer = { status: 200, body: guideXml('kids.example', ['Kept']) };
  installFetch(function () { return answer; });
  var state = start(['http://g.example/epg.xml'], channels);
  try {
    state.playing = true;
    await run(25000);
    assert.equal(guide.currentGuide().channelCount, 1);
    // The playlist gains a channel the guide was not cut down for, and the guide link now fails.
    answer = { status: 500 };
    state.request = { sources: ['http://g.example/epg.xml'], playlistId: 'p1', channels: channels.concat([entry('New')]) };
    await run(4000);
    assert.equal(asked.length, 1, 'fetched within the hour: left as it is');
    await run(HOUR + 5000);
    assert.equal(asked.length, 2, 'the hourly look: a channel is missing, so it is fetched');
    assert.match(guide.guideProblem(), /error 500/);
    assert.equal(guide.currentGuide().nowAndNext(channels[0], dateBase + 1000).now.t, 'Kept', 'the guide there was stays');
    var backAt = Date.now();
    answer = { status: 200, body: guideXml('kids.example', ['Back']) };
    await run(HOUR + 10000);
    assert.equal(guide.guideProblem(), null);
    assert.equal(guide.currentGuide().nowAndNext(channels[0], backAt).now.t, 'Back');
  } finally {
    guide.resetForTests();
    page.fake(false);
    Date.now = realDateNow;
  }
});

test('the download stops once the guide breaks off: the rest is not needed', async function () {
  var channels = [entry('Kids', 'kids.example')];
  var broken = Buffer.concat([Buffer.from('<tv><channel id="kids.example"><display-name>Kids</display-name></channel><programme start="' + xmltvTime(Date.now()) + '" channel="kids.example"><title>A <b>bad</b> title</title></programme>'), Buffer.alloc(200000, ' ')]);
  installFetch({ 'http://g.example/epg.xml': { status: 200, body: broken, chunk: 1000 } });
  var state = start(['http://g.example/epg.xml'], channels);
  try {
    state.playing = true;
    await run(25000);
    assert.equal(cancelled, 1);
    assert.equal(guide.guideProblem(), 'The programme guide link opened, but what it sent is not a programme guide.');
  } finally {
    guide.resetForTests();
    page.fake(false);
    Date.now = realDateNow;
  }
});

// A server that takes the connection and then sends nothing must not leave the guide loading for good:
// the download is given up on at Android's call timeout, and tried again at the hourly look.
var GUIDE_TIMEOUT_MS = 10 * 60000;

test('a guide link that never answers is given up on after 10 minutes, and tried again at the hourly look', async function () {
  var channels = [entry('Kids', 'kids.example')];
  var answer = { silent: true };
  installFetch(function () { return answer; });
  var state = start(['http://g.example/epg.xml'], channels);
  try {
    state.playing = true;
    await run(25000);
    assert.equal(asked.length, 1);
    assert.equal(guide.isLoading(), true);
    await run(GUIDE_TIMEOUT_MS - 10000);
    assert.equal(guide.isLoading(), true, 'still within the 10 minutes');
    await run(10000);
    assert.equal(guide.isLoading(), false);
    assert.equal(guide.guideProblem(), guide.COULD_NOT_OPEN);
    assert.match(JSON.stringify(records.allLog()), /Could not load the programme guide: timeout after 600000 ms/);
    answer = { status: 200, body: guideXml('kids.example', ['Back']) };
    var backAt = Date.now();
    await run(HOUR + 10000);
    assert.equal(asked.length, 2, 'tried again: not left busy');
    assert.equal(guide.guideProblem(), null);
    assert.equal(guide.currentGuide().nowAndNext(channels[0], backAt).now.t, 'Back');
  } finally {
    guide.resetForTests();
    page.fake(false);
    Date.now = realDateNow;
  }
});

test('a guide that stops coming part-way is given up on after 10 minutes, its stream cancelled', async function () {
  var channels = [entry('Kids', 'kids.example')];
  installFetch({ 'http://g.example/epg.xml': { status: 200, body: guideXml('kids.example', ['Cartoons']), chunk: 1000, stallAfter: 3000 } });
  var state = start(['http://g.example/epg.xml'], channels);
  try {
    state.playing = true;
    await run(25000);
    assert.equal(guide.isLoading(), true);
    assert.equal(cancelled, 0);
    await run(GUIDE_TIMEOUT_MS);
    assert.equal(guide.isLoading(), false);
    assert.equal(cancelled, 1, 'the stream is cancelled at the deadline');
    assert.equal(guide.guideProblem(), guide.COULD_NOT_OPEN);
  } finally {
    guide.resetForTests();
    page.fake(false);
    Date.now = realDateNow;
  }
});

test('where the TV has no fetch and its XHR has no timeout, the download is still given up on', async function () {
  var channels = [entry('Kids', 'kids.example')];
  var aborted = 0;
  var sent = 0;
  // An engine that ignores xhr.timeout, and a server that never answers.
  function SilentXhr() {}
  SilentXhr.prototype.open = function () {};
  SilentXhr.prototype.send = function () { sent++; };
  SilentXhr.prototype.abort = function () { aborted++; };
  var savedFetch = global.window.fetch;
  delete global.window.fetch;
  global.XMLHttpRequest = SilentXhr;
  var state = start(['http://g.example/epg.xml'], channels);
  try {
    state.playing = true;
    await run(25000);
    assert.equal(sent, 1);
    assert.equal(guide.isLoading(), true);
    await run(GUIDE_TIMEOUT_MS);
    assert.equal(guide.isLoading(), false);
    assert.equal(aborted, 1, 'the request is aborted at the deadline');
    assert.equal(guide.guideProblem(), guide.COULD_NOT_OPEN);
  } finally {
    guide.resetForTests();
    page.fake(false);
    Date.now = realDateNow;
    delete global.XMLHttpRequest;
    global.window.fetch = savedFetch;
  }
});

test('the guide is read once a channel that is starting plays: its slices wait meanwhile', async function () {
  var channels = [entry('Kids', 'kids.example')];
  installFetch({ 'http://g.example/epg.xml': { status: 200, body: guideXml('kids.example', ['Cartoons']), chunk: 20000 } });
  var state = start(['http://g.example/epg.xml'], channels);
  var channel = { starting: false };
  quiet.holdWhile(function () { return channel.starting; });
  try {
    state.playing = true;
    await run(22000);
    channel.starting = true;
    await run(3000);
    assert.equal(asked.length, 1, 'downloaded');
    assert.equal(guide.isLoading(), true, 'not read while the channel starts');
    channel.starting = false;
    await run(2000);
    assert.equal(guide.isLoading(), false);
    assert.equal(guide.currentGuide().nowAndNext(channels[0], Date.now()).now.t, 'Cartoons');
  } finally {
    quiet.resetForTests();
    guide.resetForTests();
    page.fake(false);
    Date.now = realDateNow;
  }
});

test('a guide given up on at its deadline is not read on: the slices waiting stop', async function () {
  var channels = [entry('Kids', 'kids.example')];
  // One whole answer (no stream), read 64 KB a slice: the page's clock moves 16 ms each time it is read.
  var body = Buffer.concat([guideXml('kids.example', ['Cartoons']), guideXml('kids.example', ['Cartoons']), guideXml('kids.example', ['Cartoons'])]);
  installFetch({ 'http://g.example/epg.xml': { status: 200, body: body, noStream: true } });
  var state = start(['http://g.example/epg.xml'], channels);
  var channel = { starting: false, looks: 0 };
  quiet.holdWhile(function () { channel.looks++; return channel.starting; });
  var realWait = quiet.QUIET_MAX_WAIT_MS;
  var realNow = global.performance.now;
  try {
    state.playing = true;
    await run(22000);
    // A channel starts as the guide comes, and keeps starting past the download's 10 minutes.
    channel.starting = true;
    quiet.QUIET_MAX_WAIT_MS = 20 * 60000;
    await run(3000);
    assert.equal(asked.length, 1, 'downloaded');
    await run(10 * 60000);
    assert.equal(guide.isLoading(), false, 'given up on at 10 minutes');
    var drift = 0;
    global.performance.now = function () { drift += 16; return page.clock.t + drift; };
    channel.starting = false;
    channel.looks = 0;
    await run(3000);
    global.performance.now = realNow;
    assert.ok(channel.looks <= 2, 'the slices waiting end at once: ' + channel.looks + ' looks');
  } finally {
    global.performance.now = realNow;
    quiet.QUIET_MAX_WAIT_MS = realWait;
    quiet.resetForTests();
    guide.resetForTests();
    page.fake(false);
    Date.now = realDateNow;
  }
});
