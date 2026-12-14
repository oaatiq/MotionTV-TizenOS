// The rules for keeping a stream on screen: when to give up a start, when a playing stream counts as
// lost, and how long to wait before each reconnect.
'use strict';
var test = require('node:test');
var assert = require('node:assert/strict');
var recovery = require('../build/core/recovery');

test('the start limit outlasts AVPlay, which names an unreachable stream after about 30 s', function () {
  assert.ok(recovery.START_LIMIT_MS > 30000);
  assert.ok(recovery.SLOW_START_MS < recovery.START_LIMIT_MS);
});

test('reconnects wait 1, 2, 4 and 8 s, each between half and all of it', function () {
  assert.equal(recovery.reconnectDelayMs(1, 0), 500);
  assert.equal(recovery.reconnectDelayMs(1, 0.5), 750);
  assert.equal(recovery.reconnectDelayMs(2, 0), 1000);
  assert.equal(recovery.reconnectDelayMs(3, 0.999999), 4000);
  assert.equal(recovery.reconnectDelayMs(4, 0), 4000);
  assert.equal(recovery.reconnectDelayMs(4, 0.999999), 8000);
});

test('after four tries there is no fifth', function () {
  assert.equal(recovery.reconnectDelayMs(5, 0.3), null);
  assert.equal(recovery.reconnectDelayMs(0, 0.3), null);
  assert.equal(recovery.reconnectDelayMs(1.5, 0.3), null);
});

test('a random value out of range is taken as the shortest wait', function () {
  assert.equal(recovery.reconnectDelayMs(2, -1), 1000);
  assert.equal(recovery.reconnectDelayMs(2, 1), 1000);
  assert.equal(recovery.reconnectDelayMs(2, NaN), 1000);
});

test('many TVs dropped at once come back spread over the wait, not together', function () {
  var seen = {};
  for (var i = 0; i < 100; i++) seen[recovery.reconnectDelayMs(4, i / 100)] = true;
  assert.ok(Object.keys(seen).length > 90);
});

test('a play time that moves on is alive; one stuck for 8 s is a frozen picture', function () {
  assert.equal(recovery.watchdogVerdict(10000, null, 17999), 'ok');
  assert.equal(recovery.watchdogVerdict(10000, null, 18000), 'stalled');
});

test('buffering is given 15 s before the stream counts as lost', function () {
  // While buffering, a play time that does not move is expected.
  assert.equal(recovery.watchdogVerdict(0, 10000, 24999), 'ok');
  assert.equal(recovery.watchdogVerdict(0, 10000, 25000), 'buffering-too-long');
});

test('fingerprints are FNV-1a, 32 bits, eight hex digits', function () {
  assert.equal(recovery.fingerprint(''), '811c9dc5');
  assert.equal(recovery.fingerprint('a'), 'e40c292c');
  assert.equal(recovery.fingerprint('foobar'), 'bf9cf968');
});

test('two provider settings that differ get different fingerprints', function () {
  var a = recovery.fingerprint('m3u\nhttps://example.com/a.m3u');
  var b = recovery.fingerprint('m3u\nhttps://example.com/b.m3u');
  assert.notEqual(a, b);
  assert.equal(a, recovery.fingerprint('m3u\nhttps://example.com/a.m3u'));
});
