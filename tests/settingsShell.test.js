// Which screen MotionTV opens on, and Settings' menu, as Android MotionTV's (AppViewModel.start,
// requestAdmin, exitAdmin; AdminScreen, TvSettingsLayout): docs/parity/01 §1.1 and §1.9.
'use strict';
var test = require('node:test');
var assert = require('node:assert/strict');
var page = require('./fakePage');

page.fake(true);
global.document.getElementById = function () { return null; };
var screen = require('../build/app/screen');
var shellModule = require('../build/app/shell');
var settings = require('../build/app/settings');
var store = require('../build/app/playlists');
var flows = require('../build/app/playlistFlows');
page.fake(false);

function setup() {
  page.reset();
  settings.update({ source: 'm3u', m3uUrl: '', xtreamServer: '', xtreamUser: '', xtreamPassword: '', lastChannelKey: '' });
  delete page.storage['motiontv.playlists'];
  store.reloadForTests();
  store.migrateSingleProvider();
  flows.resetForTests();
  var calls = { exits: 0 };
  var view = { channel: null, status: 'idle', busy: false, busyText: '', problem: null, retry: null, notice: '', message: '', errorCode: null };
  var playback = { view: function () { return view; }, play: function () {}, stop: function () {}, entered: function () {} };
  var app = { exit: function () { calls.exits++; }, watch: function () {} };
  var shell = shellModule.makeShell(app, {});
  var root = { innerHTML: '', className: '', querySelectorAll: function () { return []; } };
  screen.start(root, { playback: playback, exit: app.exit }, shell.starting);
  return { shell: shell, calls: calls, root: root };
}

function press(k) {
  var s = screen.currentScreen();
  s.key(k, 'down', false, page.clock.t, {});
  s.key(k, 'up', false, page.clock.t + 50, {});
  page.advance(100);
}

test('the start-up screen says "Starting television…" under the name', function () {
  var s = setup();
  try {
    assert.equal(screen.currentScreen(), s.shell.starting);
    assert.match(s.root.innerHTML, /mtv-starting-name">MotionTV</);
    assert.match(s.root.innerHTML, /Starting television…/);
  } finally { page.fake(false); }
});

test('with no playlist and no PIN, MotionTV opens its quick setup (welcomeFits)', function () {
  var s = setup();
  try {
    s.shell.route();
    page.advance(100);
    assert.equal(screen.currentScreen(), s.shell.welcome);
    var html = s.root.innerHTML;
    assert.match(html, /What did your provider send you\?/);
    assert.match(html, /Step 1 of 3/);
    assert.match(html, /mtv-ws-card focus[^>]*>[\s\S]*?A user name and password/, 'the sign-in card has the focus');
    assert.match(html, /Back: leave MotionTV/, 'CHOOSE is the first page on Samsung (no START, LIM-01)');
    assert.doesNotMatch(html, /Use my phone instead|Scan the code/, 'no phone setup on Samsung (D-01)');
  } finally { page.fake(false); }
});

test('with no playlist but a Settings PIN, MotionTV opens Settings on Playlists behind its PIN', function () {
  var s = setup();
  try {
    store.setAdminPin('1234');
    s.shell.route();
    page.advance(100);
    assert.equal(screen.currentScreen(), s.shell.admin);
    assert.match(s.root.innerHTML, /Enter settings PIN/);
  } finally { store.setAdminPin(''); page.fake(false); }
});

test('More options in Settings opens Settings on Playlists; Back goes to the menu, on Playlists', function () {
  var s = setup();
  try {
    s.shell.route();
    press('down');
    assert.match(s.root.innerHTML, /mtv-btn focus[^>]*>[\s\S]*?More options in Settings/);
    press('ok');
    assert.equal(screen.currentScreen(), s.shell.admin);
    assert.match(s.root.innerHTML, /Welcome to MotionTV/);
    assert.match(s.root.innerHTML, /mtv-crumb">Settings&nbsp;&nbsp;›</);
    assert.match(s.root.innerHTML, /Back: Settings/);
    press('back');
    var html = s.root.innerHTML;
    assert.match(html, /MotionTV Settings/);
    assert.match(html, /mtv-menu-row focus"><span class="mtv-menu-icon">[\s\S]*?Playlists/);
    assert.match(html, /None yet/);
    assert.match(html, /Samsung Apps/);
    assert.match(html, /OK or ▶︎: open&nbsp;&nbsp; •&nbsp;&nbsp; Back: return to TV/);
    assert.match(html, /Playlists[\s\S]*Channels &amp; favorites[\s\S]*Preferences[\s\S]*Diagnostics[\s\S]*Updates[\s\S]*Back to TV[\s\S]*Exit MotionTV/,
      'the menu in Android order (TvSettingsMenu)');
  } finally { page.fake(false); }
});

/** From the quick setup to Settings' menu, by More options in Settings. */
function toMenu() {
  press('down');
  press('ok');
  press('back');
}

test('▶ opens a part of Settings; Back returns to the menu with the focus on that part', function () {
  var s = setup();
  try {
    s.shell.route();
    toMenu();
    press('down');
    press('right');
    assert.match(s.root.innerHTML, /mtv-section-title">Channels &amp; favorites</);
    press('back');
    assert.match(s.root.innerHTML, /mtv-menu-row focus"><span class="mtv-menu-icon">[\s\S]*?Channels &amp; favorites/);
    press('down');
    press('down');
    press('down');
    press('right');
    assert.match(s.root.innerHTML, /This MotionTV/);
    assert.match(s.root.innerHTML, /Samsung Apps keeps MotionTV up to date/);
    press('back');
    assert.match(s.root.innerHTML, /mtv-menu-row focus"><span class="mtv-menu-icon">[\s\S]*?Updates/);
    press('down');
    assert.match(s.root.innerHTML, /OK: back to TV/);
    press('down');
    assert.match(s.root.innerHTML, /it comes back on the last channel\./);
    assert.doesNotMatch(s.root.innerHTML, /opens by itself when the TV turns on/, 'no start with the TV on Samsung (D-04)');
    press('ok');
    assert.equal(s.calls.exits, 1);
  } finally { page.fake(false); }
});

test('with still no playlist, Back from the menu and Back to TV return to the quick setup (exitAdmin)', function () {
  var s = setup();
  try {
    s.shell.route();
    toMenu();
    press('back');
    assert.equal(screen.currentScreen(), s.shell.welcome);
    assert.match(s.root.innerHTML, /What did your provider send you\?/);
    toMenu();
    for (var i = 0; i < 5; i++) press('down');
    press('ok');
    assert.equal(screen.currentScreen(), s.shell.welcome);
  } finally { page.fake(false); }
});

test('a saved playlist that will not load: TV says it keeps trying, and Settings › Playlists says why', function () {
  var s = setup();
  try {
    // Saved earlier, and in use. In Node there is nothing to download it with: each load fails.
    store.addPlaylist({
      id: 'p1', name: 'provider.example', url: 'http://provider.example/list.m3u', type: 'url', favorites: [],
      lastChannelStableId: null, guideUrl: '', account: null, startChannelStableId: null
    }, true);
    s.shell.route();
    var watch = s.shell.watch;
    function settle() {
      return new Promise(function (resolve) { setImmediate(resolve); }).then(function () {
        page.advance(100);
        return new Promise(function (resolve) { setImmediate(resolve); });
      }).then(function () { page.advance(100); });
    }
    return settle().then(function () {
      assert.equal(screen.currentScreen(), watch, 'the start-up screen gives way to TV once the load has failed');
      assert.match(s.root.innerHTML, /Can't load the channels/);
      assert.match(s.root.innerHTML, /MotionTV keeps trying/);
      assert.equal(watch.retryWait, 30000, 'tried again in 15 s, then 30 s');
      page.advance(15000);
      return settle();
    }).then(function () {
      assert.equal(watch.retryWait, 60000, 'the second try failed too: the wait doubles');
      press('ok');
      assert.equal(screen.currentScreen(), s.shell.admin);
      assert.match(s.root.innerHTML, /mtv-menu-row focus/, 'a playlist is set: Settings opens on its menu');
      assert.match(s.root.innerHTML, /mtv-menu-value">provider\.example</);
      press('ok');
      assert.match(s.root.innerHTML, /mtv-pl-message">[^<]*XMLHttpRequest/, 'Playlists says why');
      assert.match(s.root.innerHTML, /provider\.example[\s\S]*IN USE/);
    }).then(function () { page.fake(false); }, function (e) { page.fake(false); throw e; });
  } catch (e) { page.fake(false); throw e; }
});
