// Background work gives way while a channel starts (src/app/quiet.ts): the work that can wait runs once
// no channel is starting, or after a bounded wait; the timed save of the records waits with it, and the
// saves on hiding and closing do not.
'use strict';
var test = require('node:test');
var assert = require('node:assert/strict');
var page = require('./fakePage');

page.fake(true);
var quiet = require('../build/app/quiet');
var records = require('../build/app/records');
page.fake(false);

var RESULTS_KEY = 'motiontv.poc.results';

function stored() {
  var text = global.window.localStorage.getItem(RESULTS_KEY);
  return text ? JSON.parse(text).length : 0;
}

function setup() {
  page.reset();
  quiet.resetForTests();
  var state = { starting: false };
  quiet.holdWhile(function () { return state.starting; });
  return state;
}

function done() {
  quiet.resetForTests();
  page.fake(false);
}

test('work runs at once when no channel is starting', function () {
  setup();
  try {
    var ran = 0;
    quiet.whenQuiet(function () { ran++; });
    assert.equal(ran, 1);
  } finally { done(); }
});

test('work waits while a channel starts, and runs once it plays', function () {
  var state = setup();
  try {
    var ran = 0;
    state.starting = true;
    quiet.whenQuiet(function () { ran++; });
    page.advance(2000);
    assert.equal(ran, 0);
    state.starting = false;
    page.advance(quiet.QUIET_POLL_MS);
    assert.equal(ran, 1);
  } finally { done(); }
});

test('work waits a bounded time, whatever is starting; a check that breaks holds nothing back', function () {
  var state = setup();
  try {
    var ran = 0;
    state.starting = true;
    quiet.whenQuiet(function () { ran++; }, 3000);
    page.advance(2900);
    assert.equal(ran, 0);
    page.advance(200);
    assert.equal(ran, 1, 'gone ahead after 3 s');
    quiet.holdWhile(function () { throw new Error('broken'); });
    state.starting = false;
    assert.equal(quiet.starting(), false);
  } finally { done(); }
});

test('the timed save of the records waits for a channel that is starting; a flush does not', function () {
  var state = setup();
  try {
    var before = stored();
    records.addRaw({ kind: 'watched', channel: 'One' });
    state.starting = true;
    page.advance(5000);
    assert.equal(stored(), before, 'not written while the channel starts');
    state.starting = false;
    page.advance(quiet.QUIET_POLL_MS);
    assert.equal(stored(), before + 1, 'written once it plays');
    records.addRaw({ kind: 'watched', channel: 'Two' });
    state.starting = true;
    records.flush();
    assert.equal(stored(), before + 2, 'leaving the app writes at once');
  } finally { done(); }
});

test('a wait can be cancelled: the work never runs, and no timer is left', function () {
  var state = setup();
  try {
    var ran = 0;
    state.starting = true;
    var cancel = quiet.whenQuiet(function () { ran++; });
    page.advance(300);
    cancel();
    assert.equal(page.pending(), 0, 'its poll is gone');
    state.starting = false;
    page.advance(10000);
    assert.equal(ran, 0);
    var cancelDone = quiet.whenQuiet(function () { ran++; });
    assert.equal(ran, 1, 'run at once');
    cancelDone();
    assert.equal(ran, 1, 'cancelling work that has run changes nothing');
  } finally { done(); }
});

test('records made while a save waits for a channel do not each start a wait of their own', function () {
  var state = setup();
  var realDateNow = Date.now;
  // The records time their saves by Date.now: on the page's clock here.
  Date.now = function () { return 1700000000000 + page.clock.t; };
  try {
    records.flush();
    var before = stored();
    state.starting = true;
    // Zapping on and on: a record every second, past the 30 s at which a save is made whatever.
    for (var s = 0; s < 36; s++) {
      records.addRaw({ kind: 'watched', channel: 'Zap ' + s });
      page.advance(1000);
    }
    assert.equal(stored(), before, 'nothing written while channels start');
    assert.ok(page.pending() <= 1, 'one save waiting, not one per record: ' + page.pending() + ' timers');
    records.flush();
    assert.equal(stored(), before + 36, 'leaving the app writes them all at once');
    assert.equal(page.pending(), 0, 'and the waiting save is called off');
    page.advance(20000);
    assert.equal(stored(), before + 36);
  } finally {
    Date.now = realDateNow;
    done();
  }
});

test('a save that waited too long goes ahead, with the records made while it waited', function () {
  var state = setup();
  var realDateNow = Date.now;
  // The records time their saves by Date.now: on the page's clock here.
  Date.now = function () { return 1700000000000 + page.clock.t; };
  try {
    records.flush();
    var before = stored();
    state.starting = true;
    for (var s = 0; s < 45; s++) {
      records.addRaw({ kind: 'watched', channel: 'Zap ' + s });
      page.advance(1000);
    }
    // The first record at 0 s: the save is due at 30 s, waits 10 s at most, and writes at 40 s.
    assert.equal(stored(), before + 40, 'written at 40 s, with every record made until then');
    assert.ok(page.pending() <= 1);
    state.starting = false;
    page.advance(5000);
    assert.equal(stored(), before + 45, 'the rest, once quiet');
  } finally {
    Date.now = realDateNow;
    done();
  }
});
