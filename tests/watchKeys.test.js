// The Watch screen's Back key, as Android MotionTV's (EasyModeScreen's BackHandler): on the picture it
// opens the channel list; in the list it leaves the app at once, with no question.
'use strict';
var test = require('node:test');
var assert = require('node:assert/strict');
var page = require('./fakePage');

page.fake(true);
global.document.getElementById = function () { return null; };
var screen = require('../build/app/screen');
var live = require('../build/app/live');
page.fake(false);

function channel(n, name) {
  return { stableId: name + '#News', number: n, name: name, group: 'News', key: name + '#News', entry: { url: 'http://x/' + n, logo: null, name: name, tvgId: null, tvgName: null, guideShiftMin: null } };
}

function setup() {
  page.reset();
  var exits = { n: 0 };
  var checks = { n: 0 };
  var view = { channel: null, status: 'playing', busy: false, busyText: '', problem: null, retry: null, notice: '', message: '', errorCode: null };
  var root = { innerHTML: '', className: '', querySelectorAll: function () { return []; } };
  var deps = {
    playback: {
      view: function () { return view; }, play: function () {}, stop: function () {}, entered: function () {},
      soundCheck: function () { checks.n++; return 'Sound check noted: #1 AAC 2ch ara'; }
    },
    inventory: function () { return null; },
    context: {},
    exit: function () { exits.n++; }
  };
  var home = 0;
  var watch = new live.WatchScreen({ openSettings: function () {}, backWithoutChannels: function () { home++; } });
  screen.start(root, deps, { render: function () { return ''; }, key: function () { return false; } });
  watch.channels = [channel(1, 'One'), channel(2, 'Two')];
  watch.currentIndex = 0;
  return { watch: watch, exits: exits, checks: checks, home: function () { return home; } };
}

test('Back on the picture opens the channel list; Back again leaves the app, with no question', function () {
  var s = setup();
  try {
    s.watch.key('back', 'down', false, 1000);
    assert.equal(s.watch.overlay, 'list');
    assert.equal(s.exits.n, 0);
    s.watch.key('back', 'up', false, 1100);
    assert.equal(s.exits.n, 0, 'the release of the first press does nothing');
    s.watch.key('back', 'down', false, 1500);
    assert.equal(s.exits.n, 1);
    assert.equal(s.home(), 0, 'not the probe menu, and no dialog');
  } finally { page.fake(false); }
});

test('Back held on the picture opens the list and stays there: only a new press leaves', function () {
  var s = setup();
  try {
    s.watch.key('back', 'down', false, 1000);
    s.watch.key('back', 'down', true, 1500);
    s.watch.key('back', 'down', true, 2000);
    assert.equal(s.watch.overlay, 'list');
    assert.equal(s.exits.n, 0);
  } finally { page.fake(false); }
});

test('Back leaves from any column of the list', function () {
  var s = setup();
  try {
    s.watch.key('back', 'down', false, 1000);
    s.watch.key('left', 'down', false, 1200);
    assert.equal(s.watch.column, 'categories');
    s.watch.key('back', 'down', false, 1400);
    assert.equal(s.exits.n, 1);
  } finally { page.fake(false); }
});

test('yellow on the picture makes a sound check, once per press, and the banner says what it found (developer build)', function () {
  var s = setup();
  global.MOTIONTV_FLAVOUR = 'developer';
  try {
    s.watch.key('yellow', 'down', false, 1000);
    s.watch.key('yellow', 'down', true, 1100);
    s.watch.key('yellow', 'up', false, 1200);
    assert.equal(s.checks.n, 1);
    assert.match(s.watch.render(), /Sound check noted: #1 AAC 2ch ara/);
  } finally { delete global.MOTIONTV_FLAVOUR; page.fake(false); }
});

test('in the viewer build, yellow does nothing and the banner shows no measurement', function () {
  var s = setup();
  try {
    s.watch.key('yellow', 'down', false, 1000);
    assert.equal(s.checks.n, 0);
    s.watch.bannerUntil = Infinity;
    assert.doesNotMatch(s.watch.render(), /class="status"/);
  } finally { page.fake(false); }
});
