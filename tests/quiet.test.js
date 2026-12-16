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
