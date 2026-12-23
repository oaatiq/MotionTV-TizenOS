// MotionTV's quick setup, as Android MotionTV's WelcomeScreen (ui/welcome/WelcomeScreen.kt): its pages,
// Back on each, a sign-in or link that is not added, and what was typed kept for another try.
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
var welcomeModule = require('../build/app/welcome');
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
  shell.route();
  page.advance(100);
  return { shell: shell, calls: calls, root: root };
}

function press(k) {
  var s = screen.currentScreen();
  s.key(k, 'down', false, page.clock.t, {});
  s.key(k, 'up', false, page.clock.t + 50, {});
  page.advance(100);
}

/** Lets the load's promises run, then the screen draw. */
function settle() {
  return new Promise(function (resolve) { setImmediate(resolve); }).then(function () {
    page.advance(100);
    return new Promise(function (resolve) { setImmediate(resolve); });
  }).then(function () { page.advance(100); });
}

/** The text of the part with the focus (its icons left out). */
function focused(html) {
  var m = /class="[^"]*focus" id="mtv-focus"[^>]*>([\s\S]{0,160})/.exec(html.replace(/<svg[\s\S]*?<\/svg>/g, ''));
  return m ? m[1] : '';
}

test('a count is written as Android writes it in English', function () {
  assert.equal(welcomeModule.grouped(7), '7');
  assert.equal(welcomeModule.grouped(1234), '1,234');
  assert.equal(welcomeModule.grouped(1234567), '1,234,567');
});

test('CHOOSE: three cards on a line, the sign-in first; the demo needs no provider; Settings under them', function () {
  var s = setup();
  try {
    var html = s.root.innerHTML;
    assert.match(html, /Welcome|What did your provider send you\?/);
    assert.match(html, /You will type it with the remote\./);
    assert.match(html, /A user name and password[\s\S]*Brings live TV, films and series\.[\s\S]*server · user · pass/);
    assert.match(html, /A link[\s\S]*http:\/\/…\/list\.m3u/);
    assert.match(html, /No provider yet[\s\S]*Free test channels, to see how MotionTV works\./);
    assert.match(html, /A link<\/div><div class="mtv-ws-card-text">Brings live TV\.</, 'a link brings live TV alone');
    press('right');
    assert.match(focused(s.root.innerHTML), /A link/);
    press('right');
    assert.match(focused(s.root.innerHTML), /No provider yet/);
    press('right');
    assert.match(focused(s.root.innerHTML), /No provider yet/, 'the line ends there');
    press('down');
    assert.match(focused(s.root.innerHTML), /More options in Settings/);
    press('up');
    assert.match(focused(s.root.innerHTML), /A user name and password/);
  } finally { page.fake(false); }
});

test('Back: from SIGN_IN or LINK to CHOOSE; from CHOOSE, MotionTV is left', function () {
  var s = setup();
  try {
    press('ok');
    assert.match(s.root.innerHTML, /Your provider's sign-in/);
    assert.match(s.root.innerHTML, /Arrows: move&nbsp; ·&nbsp; OK: choose&nbsp; ·&nbsp; Back: go back/);
    press('back');
    assert.match(s.root.innerHTML, /What did your provider send you\?/);
    press('right');
    press('ok');
    assert.match(s.root.innerHTML, /Your playlist link/);
    press('back');
    assert.match(s.root.innerHTML, /What did your provider send you\?/);
    assert.equal(s.calls.exits, 0);
    press('back');
    assert.equal(s.calls.exits, 1);
  } finally { page.fake(false); }
});

test('SIGN_IN: the three fields and Show the password; a sign-in left empty is not added, and nothing changes', function () {
  var s = setup();
  try {
    press('ok');
    var html = s.root.innerHTML;
    assert.match(focused(html), /Server address|http:\/\/provider\.example:8080/, 'the server field has the focus');
    assert.match(html, /Server address[\s\S]*User name[\s\S]*Password[\s\S]*Show the password[\s\S]*Sign in/);
    for (var i = 0; i < 4; i++) press('down');
    assert.match(focused(s.root.innerHTML), /Sign in/);
    press('ok');
    html = s.root.innerHTML;
    assert.match(html, /Not added/);
    assert.match(html, /Nothing was changed\./);
    assert.match(focused(html), /Sign in/, 'the focus stays on Sign in');
    assert.equal(store.playlists().length, 0);
  } finally { page.fake(false); }
});

test('a link that will not load: Loading (step 2), then back on LINK with the link kept and the focus on Add the link', function () {
  var s = setup();
  try {
    press('right');
    press('ok');
    var welcome = s.shell.welcome;
    // As typed with the TV's keyboard and kept by Done.
    welcome['link'] = 'http://provider.example/list.m3u';
    press('down');
    press('ok');
    assert.match(s.root.innerHTML, /Loading your channels/);
    assert.match(s.root.innerHTML, /Step 2 of 3/);
    assert.match(s.root.innerHTML, /TV starts by itself once your channels have loaded/);
    press('back');
    assert.equal(screen.currentScreen(), welcome, 'Back waits for the channels');
    assert.equal(s.calls.exits, 0);
    return settle().then(function () {
      var html = s.root.innerHTML;
      assert.match(html, /Your playlist link/);
      assert.match(html, /Step 1 of 3/);
      assert.match(html, /Not added/);
      assert.match(html, /http:\/\/provider\.example\/list\.m3u/, 'the link is kept');
      assert.match(focused(html), /Add the link/, 'the focus is on Add the link, to try again');
      assert.equal(store.playlists().length, 0);
      press('back');
      assert.doesNotMatch(s.root.innerHTML, /Not added/, 'what a page said is not carried to the next');
    }).then(function () { page.fake(false); }, function (e) { page.fake(false); throw e; });
  } catch (e) { page.fake(false); throw e; }
});
