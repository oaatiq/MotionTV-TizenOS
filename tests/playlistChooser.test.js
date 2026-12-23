// The channel list's Playlists, as Android MotionTV's (ChannelListOverlay's rail, PlaylistChooser.kt,
// AppViewModel.openPlaylists and watchPlaylist; Settings › Playlists' "Let viewers switch playlists"):
// docs/parity/02 UX-47, IPTV-18, NAV-30.
'use strict';
var test = require('node:test');
var assert = require('node:assert/strict');
var page = require('./fakePage');
var xhr = require('./fakeXhr');

page.fake(true);
global.document.getElementById = function () { return null; };
var screen = require('../build/app/screen');
var shellModule = require('../build/app/shell');
var settings = require('../build/app/settings');
var store = require('../build/app/playlists');
var flows = require('../build/app/playlistFlows');
page.fake(false);

var LINK_A = 'http://provider-a.example/family.m3u';
var LINK_B = 'http://provider-b.example/sports.m3u';
var M3U_A = '#EXTM3U\n#EXTINF:-1 group-title="News",News One\nhttp://media.a/1.ts\n#EXTINF:-1 group-title="News",News Two\nhttp://media.a/2.ts\n';
var M3U_B = '#EXTM3U\n#EXTINF:-1 group-title="Sport",Bee One\nhttp://media.b/1.ts\n#EXTINF:-1 group-title="Sport",Bee Two\nhttp://media.b/2.ts\n';

function saved(id, name, url) {
  return { id: id, name: name, url: url, type: 'url', favorites: [], lastChannelStableId: null, guideUrl: '', account: null, startChannelStableId: null };
}

/** Lets the downloads, the reading of the playlist and what follows run on the page's clock. */
async function settle(rounds) {
  for (var i = 0; i < (rounds || 30); i++) {
    page.advance(20);
    await new Promise(function (resolve) { setImmediate(resolve); });
  }
  page.advance(100);
}

async function setup(o) {
  o = o || {};
  page.reset();
  for (var k in page.storage) delete page.storage[k];
  settings.update({ source: 'm3u', m3uUrl: '', xtreamServer: '', xtreamUser: '', xtreamPassword: '', lastChannelKey: '' });
  store.reloadForTests();
  flows.resetForTests();
  var table = {};
  table[LINK_A] = { status: 200, body: M3U_A };
  table[LINK_B] = o.bFails ? { status: 500, body: '' } : { status: 200, body: M3U_B };
  xhr.install(table);
  store.addPlaylist(saved('pa', 'Family', LINK_A), true);
  if (!o.one) store.addPlaylist(saved('pb', 'Sports', LINK_B), false);
  store.setViewerSwitching(!!o.switching);
  global.document.getElementById = function () { return null; };
  var app = { exit: function () {}, watch: function () {} };
  var view = { channel: null, status: 'playing', busy: false, busyText: '', problem: null, retry: null, notice: '', message: '', errorCode: null };
  var playback = { view: function () { return view; }, play: function (c) { view.channel = c; }, stop: function () {}, entered: function () {}, networkChanged: function () {}, inAdvanceNow: function () { return 'none'; } };
  var shell = shellModule.makeShell(app, {});
  var root = { innerHTML: '', className: '', querySelectorAll: function () { return []; } };
  screen.start(root, { playback: playback, exit: app.exit }, shell.starting);
  shell.route();
  await settle();
  assert.equal(screen.currentScreen(), shell.watch, 'TV, on Family');
  return { shell: shell, watch: shell.watch, html: function () { return shell.watch.render(); } };
}

function done() {
  xhr.remove();
  global.document.getElementById = function () { return null; };
  page.fake(false);
}

function down(k) { screen.currentScreen().key(k, 'down', false, page.clock.t, {}); }
function up(k) { screen.currentScreen().key(k, 'up', false, page.clock.t + 50, {}); }
function press(k) {
  down(k);
  up(k);
  page.advance(100);
}

function names(s) {
  return s.watch.channels.map(function (c) { return c.name; }).join(', ');
}

/** The channel list, the focus on the rail (◀ from the channels, ◀ again from the categories). */
function toRail() {
  press('ok');
  press('left');
  press('left');
}

test('the rail has Playlists under Settings only when Settings allows it, with two or more saved', async function () {
  try {
    var s = await setup({ switching: false });
    toRail();
    assert.equal((s.html().match(/mtv-rail-button/g) || []).length, 1);
    assert.match(s.html(), /OK: open Settings  •  ▶: categories  •  Back: exit/);
    done();

    s = await setup({ switching: true, one: true });
    toRail();
    assert.equal((s.html().match(/mtv-rail-button/g) || []).length, 1, 'one playlist: nothing to choose');
    done();

    s = await setup({ switching: true });
    toRail();
    var rail = /<div class="mtv-rail"[^>]*>([^]*?)<div class="mtv-cats">/.exec(s.html())[1];
    assert.match(rail, /mtv-tile focus[^]*?>Settings<[^]*?mtv-tile"[^]*?>Playlists</, 'Settings focused, Playlists under it');
    assert.match(s.html(), /OK: open  •  ▲ ▼: move  •  ▶: categories  •  Back: exit/);
    press('down');
    assert.match(s.html(), /mtv-tile focus"><svg[^]*?<\/svg><\/div><div class="mtv-tile-label focus">Playlists</);
    press('down');
    assert.match(s.html(), /mtv-tile-label focus">Playlists</, '▼ stops at the last button');
    press('up');
    assert.match(s.html(), /mtv-tile-label focus">Settings</);
    assert.equal(s.watch.column, 'rail', '▲ ▼ never wander into the categories');
  } finally { done(); }
});

test('Playlists opens over the picture, the focus on the one on TV; OK on it or Back closes it', async function () {
  try {
    var s = await setup({ switching: true });
    toRail();
    press('down');
    press('ok');
    assert.equal(s.watch.overlay, 'playlists');
    var html = s.html();
    assert.doesNotMatch(html, /mtv-list"/, 'the list has closed');
    assert.match(html, /mtv-chooser-title">Playlists<[^]*?mtv-chooser-sub">Choose what to watch\.</);
    assert.match(html, /mtv-choice focus active" id="mtv-choice-focus"><div class="mtv-choice-text"><div class="mtv-choice-name" dir="auto">Family<\/div><div class="mtv-choice-brings">Live TV<\/div><\/div><div class="mtv-choice-tag">Watching now</);
    assert.match(html, /mtv-choice"><div class="mtv-choice-text"><div class="mtv-choice-name" dir="auto">Sports</);
    assert.match(html, /mtv-chooser-hint">OK: watch  •  Back: close</);
    var asked = xhr.asked().length;
    press('ok');
    assert.equal(s.watch.overlay, 'none', 'the one on TV: Playlists closes');
    assert.equal(xhr.asked().length, asked, 'nothing loaded');
    toRail();
    press('down');
    press('ok');
    press('down');
    press('down');
    assert.match(s.html(), /mtv-choice focus" id="mtv-choice-focus"><div class="mtv-choice-text"><div class="mtv-choice-name" dir="auto">Sports/, '▼ stops at the last');
    press('back');
    assert.equal(s.watch.overlay, 'none', 'Back: the picture');
    assert.equal(store.activePlaylist().id, 'pa');
  } finally { done(); }
});

test('another playlist is loaded first, said Loading… on its row; once loaded, TV is on it and says so', async function () {
  try {
    var s = await setup({ switching: true });
    assert.equal(names(s), 'News One, News Two');
    toRail();
    press('down');
    press('ok');
    press('down');
    down('ok');
    up('ok');
    assert.match(s.html(), /dir="auto">Sports<\/div><div class="mtv-choice-brings">Live TV<\/div><\/div><div class="mtv-choice-tag">Loading…</);
    assert.equal(store.activePlaylist().id, 'pa', 'not yet: still Family');
    down('ok');
    up('ok');
    assert.equal(xhr.asked().filter(function (u) { return u === LINK_B; }).length, 1, 'OK twice does not switch twice');
    await settle();
    assert.equal(store.activePlaylist().id, 'pb');
    assert.equal(s.watch.overlay, 'none');
    assert.equal(names(s), 'Bee One, Bee Two');
    assert.match(s.html(), /mtv-transient-box">Now watching “Sports”</);
    page.advance(2600);
    assert.doesNotMatch(s.html(), /mtv-transient/);
  } finally { done(); }
});

test('one that cannot be loaded is said in the panel, or over the picture once closed; TV stays as it was', async function () {
  try {
    var s = await setup({ switching: true, bFails: true });
    toRail();
    press('down');
    press('ok');
    press('down');
    press('ok');
    await settle();
    assert.equal(s.watch.overlay, 'playlists');
    assert.match(s.html(), /mtv-chooser-failed">“Sports” could not be loaded just now\. Still watching “Family”\.</);
    assert.equal(store.activePlaylist().id, 'pa');
    assert.equal(names(s), 'News One, News Two');
    press('back');
    toRail();
    press('down');
    press('ok');
    assert.doesNotMatch(s.html(), /mtv-chooser-failed/, 'opened again: said no more');
    // Closed before the answer: the failure is said for a moment over the picture.
    press('down');
    down('ok');
    up('ok');
    down('back');
    up('back');
    await settle(10);
    assert.equal(s.watch.overlay, 'none');
    assert.match(s.html(), /mtv-transient-box">“Sports” could not be loaded just now\. Still watching “Family”\.</);
  } finally { done(); }
});

test('with Playlists open, CH± and the digits keep their meaning', async function () {
  try {
    var s = await setup({ switching: true });
    toRail();
    press('down');
    press('ok');
    press('chup');
    page.advance(2000);
    assert.equal(s.watch.overlay, 'none');
    assert.equal(s.watch.channels[s.watch.currentIndex].name, 'News Two');
    toRail();
    press('down');
    press('ok');
    press('1');
    assert.equal(s.watch.overlay, 'number');
  } finally { done(); }
});

test('Settings › Playlists: "Let viewers switch playlists" with two or more, and what it does in words', async function () {
  try {
    var s = await setup({ switching: false });
    press('menu');
    page.advance(200);
    press('ok');
    page.advance(200);
    var html = function () { return screen.currentScreen().render(); };
    assert.match(html(), /Saved playlists/);
    assert.match(html(), /Let viewers switch playlists<\/span><span class="mtv-toggle-state">OFF</);
    assert.match(html(), /Off: playlists are chosen here only\. On: the channel list offers them too, by these names\./);
    assert.match(html(), /Let viewers switch playlists[^]*Use this playlist puts it on TV\./, 'before the line on Use this playlist');
    for (var i = 0; i < 30 && !/mtv-toggle focus[^>]*><span class="mtv-toggle-label">Let viewers/.test(html()); i++) press('down');
    press('ok');
    assert.equal(store.viewerSwitching(), true);
    assert.match(html(), /Let viewers switch playlists<\/span><span class="mtv-toggle-state on">ON</);
    assert.match(html(), /The channel list has Playlists at its left, under Settings: it shows these playlists by their names, to choose from\./);
    done();

    s = await setup({ switching: false, one: true });
    press('menu');
    page.advance(200);
    press('ok');
    page.advance(200);
    assert.doesNotMatch(screen.currentScreen().render(), /Let viewers switch playlists/, 'one playlist: nothing to switch');
  } finally { done(); }
});
