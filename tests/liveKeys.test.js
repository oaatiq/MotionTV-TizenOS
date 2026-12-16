// TV's remote, key by key, as Android MotionTV's (MainActivity.handleRemoteKey, AppViewModel,
// ChannelListOverlay): docs/parity/01 §1.2 and the matrix rows NAV-*, FOCUS-*. These say what the
// code does; on the TV the same journeys are still to be run (docs/parity/04).
'use strict';
var test = require('node:test');
var assert = require('node:assert/strict');
var page = require('./fakePage');

page.fake(true);
global.document.getElementById = function () { return null; };
var screen = require('../build/app/screen');
var live = require('../build/app/live');
page.fake(false);

function channel(n, name, group) {
  return { stableId: name + '#' + (group || 'News'), number: n, name: name, group: group || 'News', key: name + '#' + (group || 'News'), entry: { url: 'http://x/' + n, logo: null, name: name, tvgId: null, tvgName: null, guideShiftMin: null } };
}

function setup(options) {
  options = options || {};
  page.reset();
  var calls = { settings: 0, exits: 0, home: 0, plays: [] };
  var view = { channel: null, status: 'playing', busy: false, busyText: '', problem: null, retry: null, notice: '', message: '', errorCode: null };
  var root = { innerHTML: '', className: '', querySelectorAll: function () { return []; } };
  var deps = {
    playback: {
      view: function () { return view; },
      play: function (c) { calls.plays.push(c.name); view.channel = c; },
      stop: function () {}, entered: function () {}, soundCheck: function () { return ''; }, inAdvanceNow: function () { return 'none'; }
    },
    exit: function () { calls.exits++; }
  };
  var hooks = { openSettings: function () { calls.settings++; } };
  if (options.developer) hooks.backWithoutChannels = function () { calls.home++; };
  var watch = new live.WatchScreen(hooks);
  screen.start(root, deps, { render: function () { return ''; }, key: function () { return false; } });
  watch.channels = options.channels || [
    channel(1, 'One', 'News'), channel(2, 'Two', 'News'), channel(5, 'Five', 'Sport'), channel(7, 'Seven', 'Sport'), channel(12, 'Twelve', 'Films')
  ];
  watch.loaded = true;
  watch.currentIndex = 0;
  if (watch.channels.length) {
    screen.show(watch);
    page.advance(200);
  }
  return { watch: watch, calls: calls, root: root, view: view };
}

function press(watch, k, at) {
  var t = at === undefined ? page.clock.t : at;
  watch.key(k, 'down', false, t);
  watch.key(k, 'up', false, t + 50);
}

function on(s) {
  return s.watch.channels[s.watch.currentIndex].name;
}

test('CH+ and CH− in the channel list change the channel and close the list', function () {
  var s = setup();
  try {
    press(s.watch, 'ok');
    assert.equal(s.watch.overlay, 'list');
    press(s.watch, 'chup');
    page.advance(2000);
    assert.equal(s.watch.overlay, 'none');
    assert.equal(on(s), 'Two');
    assert.equal(s.calls.plays[s.calls.plays.length - 1], 'Two');
  } finally { page.fake(false); }
});

test('a channel number typed is watched 2.5 s after its last digit, or at once with OK', function () {
  var s = setup();
  try {
    press(s.watch, '1');
    assert.equal(s.watch.overlay, 'number');
    page.advance(1000);
    press(s.watch, '2');
    assert.match(s.watch.render(), /mtv-number-digits">12</);
    assert.match(s.watch.render(), /Twelve/);
    page.advance(2400);
    assert.equal(s.watch.overlay, 'number', 'still waiting: the time counts from the last digit');
    page.advance(200);
    assert.equal(s.watch.overlay, 'none');
    assert.equal(on(s), 'Twelve');
    press(s.watch, '5');
    press(s.watch, 'ok');
    assert.equal(on(s), 'Five');
    assert.equal(s.watch.overlay, 'none');
  } finally { page.fake(false); }
});

test('a number with no channel says "No channel N" for 2.5 s and changes nothing', function () {
  var s = setup();
  try {
    press(s.watch, '9');
    assert.match(s.watch.render(), /No channel 9/);
    assert.match(s.watch.render(), /mtv-number-hint hidden/, 'no "OK to watch" without a channel');
    press(s.watch, 'ok');
    assert.equal(on(s), 'One');
    assert.match(s.watch.render(), /mtv-transient-box">No channel 9</);
    page.advance(2600);
    assert.doesNotMatch(s.watch.render(), /mtv-transient/);
  } finally { page.fake(false); }
});

test('the number entry keeps 4 digits; Back closes it; the arrows do nothing there', function () {
  var s = setup();
  try {
    ['1', '2', '3', '4', '5'].forEach(function (d) { press(s.watch, d); });
    assert.equal(s.watch.numberEntry, '1234');
    press(s.watch, 'up');
    assert.equal(on(s), 'One');
    assert.equal(s.watch.overlay, 'number');
    press(s.watch, 'back');
    assert.equal(s.watch.overlay, 'none');
    assert.equal(s.calls.exits, 0);
    page.advance(3000);
    assert.equal(on(s), 'One', 'closed, nothing is tuned later');
  } finally { page.fake(false); }
});

test('a digit in the channel list puts the number entry in its place', function () {
  var s = setup();
  try {
    press(s.watch, 'ok');
    assert.equal(s.watch.overlay, 'list');
    press(s.watch, '7');
    assert.equal(s.watch.overlay, 'number');
    page.advance(2600);
    assert.equal(on(s), 'Seven');
  } finally { page.fake(false); }
});

test('PRE-CH goes back to the channel watched before, and again to the one left; with none, the banner', function () {
  var s = setup();
  try {
    s.watch.bannerUntil = 0;
    press(s.watch, 'prech');
    assert.equal(on(s), 'One');
    assert.match(s.watch.render(), /class="mtv-banner"/, 'nothing to go back to: the banner');
    press(s.watch, 'chup');
    page.advance(2000);
    assert.equal(on(s), 'Two');
    press(s.watch, 'prech');
    assert.equal(on(s), 'One');
    press(s.watch, 'prech');
    assert.equal(on(s), 'Two');
  } finally { page.fake(false); }
});

test('Info and Guide show or hide the banner on the picture, and do nothing over the list', function () {
  var s = setup();
  try {
    page.advance(5000);
    assert.doesNotMatch(s.watch.render(), /class="mtv-banner"/);
    press(s.watch, 'info');
    assert.match(s.watch.render(), /class="mtv-banner"/);
    press(s.watch, 'guide');
    assert.doesNotMatch(s.watch.render(), /class="mtv-banner"/);
    press(s.watch, 'ok');
    press(s.watch, 'info');
    assert.equal(s.watch.overlay, 'list');
    assert.doesNotMatch(s.watch.render(), /class="mtv-banner"/);
  } finally { page.fake(false); }
});

test('OK: a press opens the list, held 2 s opens Settings on letting go; Menu opens Settings', function () {
  var s = setup();
  try {
    var t = page.clock.t;
    s.watch.key('ok', 'down', false, t);
    for (var i = 1; i <= 20; i++) s.watch.key('ok', 'down', true, t + i * 100);
    assert.equal(s.calls.settings, 0, 'not while held: on letting go');
    s.watch.key('ok', 'up', false, t + 2050);
    assert.equal(s.calls.settings, 1);
    assert.equal(s.watch.overlay, 'none');
    press(s.watch, 'ok', t + 3000);
    assert.equal(s.watch.overlay, 'list');
    press(s.watch, 'back');
    s.calls.exits = 0;
    s.watch.overlay = 'none';
    press(s.watch, 'menu');
    assert.equal(s.calls.settings, 2);
  } finally { page.fake(false); }
});

test('with no channels, OK opens Settings, and Back does nothing (the developer build: the probe home)', function () {
  var s = setup({ channels: [] });
  try {
    press(s.watch, 'ok');
    assert.equal(s.calls.settings, 1);
    press(s.watch, 'back');
    assert.equal(s.calls.exits, 0);
    var d = setup({ channels: [], developer: true });
    press(d.watch, 'back');
    assert.equal(d.calls.home, 1);
  } finally { page.fake(false); }
});

test('no channels yet: what TV says while loading, after a failure, and with no playlist', function () {
  var s = setup({ channels: [] });
  try {
    s.watch.loading = true;
    assert.match(s.watch.render(), /Loading channels…/);
    assert.match(s.watch.render(), /The first time can take a few minutes/);
    assert.match(s.watch.render(), /Open Settings/);
    s.watch.loading = false;
    s.watch.failed = true;
    assert.match(s.watch.render(), /Can't load the channels/);
    assert.match(s.watch.render(), /MotionTV keeps trying/);
    s.watch.failed = false;
    assert.match(s.watch.render(), /No channels yet/);
    assert.match(s.watch.render(), /Open Settings to add your playlist\./);
  } finally { page.fake(false); }
});

test('the list shows each channel\'s own number, not its place', function () {
  var s = setup();
  try {
    press(s.watch, 'ok');
    press(s.watch, 'left');
    press(s.watch, 'down');
    page.advance(200);
    var html = s.watch.render();
    assert.match(html, /mtv-num">5</);
    assert.match(html, /mtv-num">7</);
  } finally { page.fake(false); }
});

test('moving through the categories shows the focused one\'s channels once the focus rests 140 ms', function () {
  var s = setup();
  try {
    press(s.watch, 'ok');
    press(s.watch, 'left');
    assert.equal(s.watch.column, 'categories');
    s.watch.key('down', 'down', false, page.clock.t);
    page.advance(100);
    // Favorites, All channels, then News (where the list opened), Sport, Films.
    assert.equal(s.watch.shownCat, 2, 'not yet');
    s.watch.key('down', 'down', false, page.clock.t);
    page.advance(100);
    assert.equal(s.watch.shownCat, 2, 'the wait starts again at each step');
    page.advance(60);
    assert.equal(s.watch.shownCat, 4);
    assert.match(s.watch.render(), /mtv-title" dir="auto">Films</);
  } finally { page.fake(false); }
});

test('◀ goes on from the categories to Settings only on a fresh press', function () {
  var s = setup();
  try {
    press(s.watch, 'ok');
    s.watch.key('left', 'down', false, page.clock.t);
    s.watch.key('left', 'down', true, page.clock.t + 500);
    s.watch.key('left', 'down', true, page.clock.t + 600);
    assert.equal(s.watch.column, 'categories', 'a held ◀ stops at the categories');
    s.watch.key('left', 'up', false, page.clock.t + 700);
    press(s.watch, 'left');
    assert.equal(s.watch.column, 'rail');
    press(s.watch, 'ok');
    assert.equal(s.calls.settings, 1);
  } finally { page.fake(false); }
});

test('back in a category, the focus is on the channel last focused there while the list is open', function () {
  var s = setup();
  try {
    press(s.watch, 'ok');
    press(s.watch, 'left');
    press(s.watch, 'down');
    page.advance(200);
    press(s.watch, 'right');
    press(s.watch, 'down');
    assert.equal(s.watch.channels[s.watch.categories[3].members[s.watch.focus]].name, 'Seven');
    press(s.watch, 'left');
    press(s.watch, 'up');
    page.advance(200);
    press(s.watch, 'down');
    page.advance(200);
    press(s.watch, 'right');
    assert.equal(s.watch.channels[s.watch.categories[3].members[s.watch.focus]].name, 'Seven');
    press(s.watch, 'back');
    s.watch.overlay = 'none';
    press(s.watch, 'ok');
    assert.equal(s.watch.channels[s.watch.categories[s.watch.shownCat].members[s.watch.focus]].name, 'One', 'a new list starts on the channel on');
  } finally { page.fake(false); }
});

test('held arrows: a repeat is dropped while the step before is not drawn yet; a fresh press never is', function () {
  page.reset();
  try {
    var seen = [];
    var root = { innerHTML: '', className: '', querySelectorAll: function () { return []; } };
    var s = { render: function () { return ''; }, key: function (k, phase, repeat) { seen.push(k + (repeat ? '*' : '')); screen.refresh(); return true; } };
    screen.start(root, { playback: { stop: function () {}, view: function () { return {}; } }, exit: function () {} }, s);
    screen.dispatch('down', 'down', false, 0, {});
    screen.dispatch('down', 'down', true, 10, {});
    assert.deepEqual(seen, ['down'], 'the repeat waits for the first step to be drawn');
    assert.equal(screen.arrowGateClosed(), true);
    screen.dispatch('down', 'down', false, 20, {});
    assert.deepEqual(seen, ['down', 'down'], 'a fresh press goes through');
    page.advance(60 + 100);
    assert.equal(screen.arrowGateClosed(), false);
    screen.dispatch('down', 'down', true, 300, {});
    assert.deepEqual(seen, ['down', 'down', 'down*']);
    screen.dispatch('chdown', 'down', true, 310, {});
    assert.equal(seen.length, 4, 'only the arrows are gated');
  } finally { page.fake(false); }
});

test('OK held in the list marks a favorite (★), said at the top; held again in Favorites, the focus moves on', function () {
  var store = require('../build/app/playlists');
  delete page.storage['motiontv.playlists'];
  store.reloadForTests();
  store.addPlaylist({
    id: 'p1', name: 'Mine', url: 'http://provider.example/list.m3u', type: 'url', favorites: [],
    lastChannelStableId: null, guideUrl: '', account: null, startChannelStableId: null
  }, true);
  var s = setup();
  try {
    s.watch.playlistId = 'p1';
    s.watch.categories = [];
    s.watch.buildCategories();
    press(s.watch, 'ok');
    assert.equal(s.watch.overlay, 'list');
    var t = page.clock.t;
    s.watch.key('ok', 'down', false, t);
    s.watch.key('ok', 'down', true, t + 300);
    s.watch.key('ok', 'up', false, t + 600);
    assert.deepEqual(store.playlistById('p1').favorites, ['One#News']);
    assert.equal(s.watch.overlay, 'list', 'a hold does not tune or close the list');
    var html = s.watch.render();
    assert.match(html, /⁨One⁩ added to Favorites/);
    assert.match(html, /One<\/span>[\s\S]*?mtv-star">★</);
    // A short press still tunes: the channel on, so the list closes.
    press(s.watch, 'ok');
    assert.equal(s.watch.overlay, 'none');
    // In Favorites, the one favorite taken out: none left, the focus goes to the categories.
    press(s.watch, 'ok');
    press(s.watch, 'left');
    s.watch.catFocus = 0;
    press(s.watch, 'right');
    assert.equal(s.watch.shownCat, 0);
    t = page.clock.t;
    s.watch.key('ok', 'down', false, t);
    s.watch.key('ok', 'up', false, t + 600);
    assert.deepEqual(store.playlistById('p1').favorites, []);
    assert.equal(s.watch.column, 'categories');
    assert.match(s.watch.render(), /⁨One⁩ removed from Favorites/);
    assert.match(s.watch.render(), /No favorite channels yet\./);
  } finally { page.fake(false); }
});

test('a release whose press was never seen does nothing', function () {
  var s = setup();
  try {
    press(s.watch, 'ok');
    var plays = s.calls.plays.length;
    s.watch.key('ok', 'up', false, page.clock.t + 900);
    assert.equal(s.watch.overlay, 'list');
    assert.equal(s.calls.plays.length, plays);
  } finally { page.fake(false); }
});

test('a lost or slow connection is said under the list title, and the columns make room for it', function () {
  var s = setup();
  try {
    var L = require('../build/app/textScale').listLayout();
    press(s.watch, 'ok');
    assert.doesNotMatch(s.watch.render(), /mtv-conn/);
    s.view.notice = 'No network connection';
    var html = s.watch.render();
    assert.match(html, /<div class="mtv-conn" style="top:\d+px"><span class="mtv-conn-icon"><svg[\s\S]*?<\/svg><\/span><span class="mtv-conn-text">No network connection<\/span><\/div>/);
    assert.ok(html.indexOf('mtv-conn') > html.indexOf('mtv-head') && html.indexOf('mtv-conn') < html.indexOf('mtv-body'));
    assert.match(html, new RegExp('class="mtv-body" style="top:' + (L.bodyTop + L.badge) + 'px;height:' + (L.bodyHeight - L.badge) + 'px"'));
    assert.match(html, new RegExp('id="mtv-chans" style="height:' + (L.bodyHeight - L.badge) + 'px"'));
    assert.match(html, new RegExp('id="mtv-kview" style="height:' + (L.categoriesHeight - L.badge) + 'px"'));
    s.view.notice = 'Slow connection';
    assert.match(s.watch.render(), /mtv-conn-text">Slow connection</);
    s.view.notice = '';
    html = s.watch.render();
    assert.doesNotMatch(html, /mtv-conn/);
    assert.match(html, /<div class="mtv-body">/);
  } finally { page.fake(false); }
});

test('the focused channel stays in sight when the connection badge takes its room', function () {
  var many = [];
  for (var n = 1; n <= 30; n++) many.push(channel(n, 'Channel ' + n, 'News'));
  var s = setup({ channels: many });
  try {
    var L = require('../build/app/textScale').listLayout();
    var w = s.watch;
    press(w, 'ok');
    // Down until the focused row would be hidden by the badge, still in sight without it.
    while (w.chanTop(w.focus) + w.chanHeight(w.focus) <= L.bodyHeight - L.badge) {
      press(w, 'down');
      page.advance(100);
    }
    assert.equal(w.chanScroll, 0);
    s.view.notice = 'Slow connection';
    w.render();
    assert.ok(w.chanScroll > 0);
    assert.ok(w.chanTop(w.focus) >= w.chanScroll);
    assert.ok(w.chanTop(w.focus) + w.chanHeight(w.focus) <= w.chanScroll + L.bodyHeight - L.badge);
  } finally { page.fake(false); }
});
