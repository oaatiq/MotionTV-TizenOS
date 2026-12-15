// The account's short guide (src/app/shortGuide.ts, D-02 b): for an Xtream channel the TV guide has
// nothing on now for, the panel's get_short_epg, asked once the banner or More rests on the channel.
'use strict';
var test = require('node:test');
var assert = require('node:assert/strict');
var page = require('./fakePage');
var xhr = require('./fakeXhr');

page.fake(true);
var settings = require('../build/app/settings');
var store = require('../build/app/playlists');
var records = require('../build/app/records');
var shortGuide = require('../build/app/shortGuide');
page.fake(false);

var PANEL = 'http://panel.example:8080';
var ACCOUNT = PANEL + '/get.php?username=anna&password=secret99&type=m3u_plus&output=ts';
var CARTOONS = { url: PANEL + '/live/anna/secret99/101.ts', name: 'Cartoons' };
var PUPPETS = { url: PANEL + '/live/anna/secret99/102.ts', name: 'Puppets' };
var NOW = Date.UTC(2026, 11, 15, 20, 10);
var H = 3600000;

function b64(s) { return Buffer.from(s, 'utf8').toString('base64'); }

/** The panel's answer for a channel: programmes of an hour each from [fromMs], titled [name] 1, 2, … */
function epg(name, fromMs, count) {
  var listings = [];
  for (var i = 0; i < count; i++) {
    listings.push({ title: b64(name + ' ' + (i + 1)), start_timestamp: String((fromMs + i * H) / 1000), stop_timestamp: String((fromMs + (i + 1) * H) / 1000) });
  }
  return JSON.stringify({ epg_listings: listings });
}

function saved(id, url) {
  return { id: id, name: id, url: url, type: 'url', favorites: [], lastChannelStableId: null, guideUrl: '', account: null, startChannelStableId: null };
}

function setup(answers) {
  page.reset();
  for (var k in page.storage) delete page.storage[k];
  settings.update({ source: 'm3u', m3uUrl: '', xtreamServer: '', xtreamUser: '', xtreamPassword: '', lastChannelKey: '' });
  store.reloadForTests();
  records.clearAll();
  shortGuide.resetForTests();
  store.addPlaylist(saved('acct', ACCOUNT), true);
  xhr.install(answers || function (url) {
    var id = /stream_id=(\d+)/.exec(url);
    if (!/action=get_short_epg/.test(url) || !id) return null;
    return { status: 200, body: epg(id[1] === '101' ? 'Cartoons show' : 'Puppets show', NOW - 10 * 60000, 4) };
  });
  var changes = { n: 0 };
  shortGuide.onChange(function () { changes.n++; });
  return changes;
}

async function settle() {
  for (var i = 0; i < 5; i++) {
    page.advance(20);
    await new Promise(function (resolve) { setImmediate(resolve); });
  }
}

test('asked once the channel is rested on: now and next, by the panel\'s timestamps', async function () {
  var changes = setup();
  assert.equal(shortGuide.applies(CARTOONS), true);
  shortGuide.want(CARTOONS, NOW);
  assert.equal(shortGuide.isAsking(CARTOONS), true);
  page.advance(499);
  assert.equal(xhr.asked().length, 0, 'not before half a second');
  page.advance(1);
  assert.equal(xhr.asked().length, 1);
  assert.match(xhr.asked()[0], /\/player_api\.php\?username=anna&password=secret99&action=get_short_epg&stream_id=101&limit=4$/);
  await settle();
  assert.equal(changes.n, 1, 'drawn again with the answer');
  assert.equal(shortGuide.isAsking(CARTOONS), false);
  var nn = shortGuide.nowAndNext(CARTOONS, NOW);
  assert.equal(nn.now.t, 'Cartoons show 1');
  assert.equal(nn.now.s, NOW - 10 * 60000);
  assert.equal(nn.next.t, 'Cartoons show 2');
  // An hour on, the next ones, from what was kept.
  nn = shortGuide.nowAndNext(CARTOONS, NOW + H);
  assert.equal(nn.now.t, 'Cartoons show 2');
  assert.equal(nn.next.t, 'Cartoons show 3');
  assert.equal(shortGuide.nowAndNext(PUPPETS, NOW), null, 'another channel is not known');
});

test('CH+ held or ▲ ▼ in More: only the channel stopped on is asked for, one at a time', async function () {
  setup();
  shortGuide.want(CARTOONS, NOW);
  page.advance(200);
  shortGuide.want(PUPPETS, NOW);
  page.advance(500);
  assert.equal(xhr.asked().length, 1);
  assert.match(xhr.asked()[0], /stream_id=102/);
  // While it is on its way, Cartoons is rested on: asked for once Puppets has come.
  shortGuide.want(CARTOONS, NOW);
  page.advance(5);
  assert.equal(xhr.asked().length, 1);
  await settle();
  assert.equal(xhr.asked().length, 2);
  assert.match(xhr.asked()[1], /stream_id=101/);
  await settle();
  assert.equal(shortGuide.nowAndNext(CARTOONS, NOW).now.t, 'Cartoons show 1');
  assert.equal(shortGuide.nowAndNext(PUPPETS, NOW).now.t, 'Puppets show 1');
});

test('kept while it lasts: asked again after 30 min, or once its programmes have run out', async function () {
  setup();
  shortGuide.want(CARTOONS, NOW);
  page.advance(500);
  await settle();
  shortGuide.want(CARTOONS, NOW);
  page.advance(1000);
  assert.equal(xhr.asked().length, 1, 'kept');
  // The four programmes end at NOW + 3 h 50 min.
  shortGuide.want(CARTOONS, NOW + 4 * H);
  page.advance(500);
  assert.equal(xhr.asked().length, 2, 'run out: asked again');
  await settle();
  page.advance(shortGuide.FRESH_MS);
  shortGuide.want(CARTOONS, NOW);
  page.advance(500);
  assert.equal(xhr.asked().length, 3, '30 min on: asked again');
});

test('an answer that cannot be read: nothing shown, not asked again for 5 min; the record has no address', async function () {
  setup(function () { return { status: 500, body: '' }; });
  shortGuide.want(CARTOONS, NOW);
  page.advance(500);
  await settle();
  assert.equal(shortGuide.nowAndNext(CARTOONS, NOW), null);
  shortGuide.want(CARTOONS, NOW);
  page.advance(1000);
  assert.equal(xhr.asked().length, 1);
  page.advance(shortGuide.RETRY_MS);
  shortGuide.want(CARTOONS, NOW);
  page.advance(500);
  assert.equal(xhr.asked().length, 2);
  var log = JSON.stringify(records.allLog());
  assert.match(log, /Account's short guide not read/);
  assert.doesNotMatch(log, /secret99|anna|panel\.example|player_api/);
});

test('only for an account\'s live channels; nothing once nothing wants it', async function () {
  setup();
  var film = { url: PANEL + '/movie/anna/secret99/900.mkv', name: 'A film' };
  assert.equal(shortGuide.applies(film), false);
  store.addPlaylist(saved('link', 'http://lists.example/family.m3u'), true);
  assert.equal(shortGuide.applies({ url: 'http://media.example/live/a/b/7.ts', name: 'Seven' }), false, 'a plain link names no account');
  shortGuide.want({ url: 'http://media.example/live/a/b/7.ts', name: 'Seven' }, NOW);
  store.setActivePlaylist('acct');
  shortGuide.want(CARTOONS, NOW);
  shortGuide.stopWanting();
  page.advance(2000);
  assert.equal(xhr.asked().length, 0);
});
