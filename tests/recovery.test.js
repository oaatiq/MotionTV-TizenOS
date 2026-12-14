// The rules for keeping a channel on screen, as Android MotionTV (FluxTV) keeps it: how many tries and
// how far apart, when a stall or a frozen play time counts as lost, and when the connection is "slow".
'use strict';
var test = require('node:test');
var assert = require('node:assert/strict');
var recovery = require('../build/core/recovery');

var ALMOST_ONE = 0.9999999;

function delays(problem, random) {
  var policy = new recovery.RecoveryPolicy();
  var out = [];
  while (policy.canRetry(problem)) out.push(policy.nextDelayMs(random));
  return out;
}

test('a failing channel is tried six times, after 1, 2, 4, 8, 15 and 15 s, as FluxTV does', function () {
  assert.deepEqual(delays('connection', ALMOST_ONE), [1000, 2000, 4000, 8000, 15000, 15000]);
  assert.deepEqual(delays('player', ALMOST_ONE), [1000, 2000, 4000, 8000, 15000, 15000]);
  assert.deepEqual(delays('ended', ALMOST_ONE), [1000, 2000, 4000, 8000, 15000, 15000]);
});

test('each wait is drawn between half and all of it, so that TVs dropped together come back apart', function () {
  assert.deepEqual(delays('connection', 0), [500, 1000, 2000, 4000, 7500, 7500]);
  var seen = {};
  for (var i = 0; i < 100; i++) {
    var policy = new recovery.RecoveryPolicy();
    policy.attempt = 3;
    seen[policy.nextDelayMs(i / 100)] = true;
  }
  assert.ok(Object.keys(seen).length > 90);
});

test('a random value out of range is taken as the shortest wait', function () {
  [-1, 1, NaN].forEach(function (r) {
    var policy = new recovery.RecoveryPolicy();
    assert.equal(policy.nextDelayMs(r), 500);
  });
});

test('a channel the provider does not have, or whose stream does not play, gets two tries only', function () {
  assert.equal(delays('gone', ALMOST_ONE).length, 2);
  assert.equal(delays('stream', ALMOST_ONE).length, 2);
});

test('a channel this TV cannot play, or a device with no player, is not tried again', function () {
  assert.deepEqual(delays('cannot-play', ALMOST_ONE), []);
  assert.deepEqual(delays('no-player', ALMOST_ONE), []);
  assert.equal(recovery.heals('cannot-play'), false);
  assert.equal(recovery.heals('connection'), true);
});

test('a try made at once counts, and a reset makes the tries whole again', function () {
  var policy = new recovery.RecoveryPolicy();
  for (var i = 0; i < recovery.MAX_ATTEMPTS; i++) policy.countImmediate();
  assert.equal(policy.canRetry('connection'), false);
  policy.reset();
  assert.equal(policy.canRetry('connection'), true);
  assert.equal(policy.nextDelayMs(ALMOST_ONE), 1000);
});

test("AVPlay's codes and the app's own are sorted into FluxTV's problems", function () {
  assert.equal(recovery.problemOf('PLAYER_ERROR_CONNECTION_FAILED'), 'connection');
  assert.equal(recovery.problemOf('START_TIMEOUT'), 'connection');
  assert.equal(recovery.problemOf('STALL_TIMEOUT'), 'connection');
  assert.equal(recovery.problemOf('FROZEN'), 'connection');
  assert.equal(recovery.problemOf('PLAYER_ERROR_NO_SUCH_FILE'), 'gone');
  assert.equal(recovery.problemOf('PLAYER_ERROR_INVALID_URI'), 'gone');
  assert.equal(recovery.problemOf('PLAYER_ERROR_NOT_SUPPORTED_FORMAT'), 'stream');
  assert.equal(recovery.problemOf('STREAM_COMPLETED'), 'ended');
  assert.equal(recovery.problemOf('PLAYER_ERROR_DRM_FAILED'), 'cannot-play');
  assert.equal(recovery.problemOf('AVPLAY_UNAVAILABLE'), 'no-player');
  assert.equal(recovery.problemOf('PLAYER_ERROR_GENEREIC'), 'player');
  assert.equal(recovery.problemOf('SOMETHING_NEW'), 'player');
});

test('every problem, and the lost network, has words for the screen', function () {
  ['connection', 'gone', 'stream', 'cannot-play', 'player', 'ended', 'no-player', 'no-network'].forEach(function (p) {
    assert.ok(recovery.PROBLEM_TEXT[p].title.length > 0, p);
    assert.ok(recovery.PROBLEM_TEXT[p].hint.length > 0, p);
  });
});

test('a play time that moves on is alive; one stuck for 8 s is a hung player', function () {
  assert.equal(recovery.watchVerdict(10000, null, 17999), 'ok');
  assert.equal(recovery.watchVerdict(10000, null, 18000), 'frozen');
});

function stall(since, windowStart, atStart, percent) {
  return { since: since, windowStart: windowStart, percentAtWindowStart: atStart, percent: percent };
}

test('a stall is given 8 s; while it buffers it is not judged by its play time', function () {
  assert.equal(recovery.watchVerdict(0, stall(10000, 10000, 0, 0), 17999), 'ok');
  assert.equal(recovery.watchVerdict(0, stall(10000, 10000, 0, 5), 18000), 'stall-timeout');
});

test('a stall whose buffer fills gets another 8 s, up to 30 s in all', function () {
  assert.equal(recovery.watchVerdict(0, stall(10000, 10000, 0, 40), 18000), 'stall-extend');
  assert.equal(recovery.watchVerdict(0, stall(10000, 26000, 40, 70), 34000), 'stall-extend');
  assert.equal(recovery.watchVerdict(0, stall(10000, 34000, 70, 90), 39999), 'ok');
  assert.equal(recovery.watchVerdict(0, stall(10000, 34000, 70, 90), 40000), 'stall-timeout');
});

test('three stalls a viewer saw within two minutes make a slow connection; short ones do not count', function () {
  var slow = new recovery.SlowConnection();
  slow.stalled(0, 999);
  slow.stalled(1000, 1500);
  slow.stalled(20000, 2000);
  assert.equal(slow.slow(30000), false);
  slow.stalled(60000, 1000);
  assert.equal(slow.slow(61000), true);
  assert.equal(slow.slow(121001), false, 'the first stall has left the window');
  slow.reset();
  assert.equal(slow.slow(61000), false);
});

test('a test tune waits past AVPlay, which names an unreachable stream after about 30 s', function () {
  assert.ok(recovery.TEST_START_LIMIT_MS > 30000);
  assert.ok(recovery.START_TIMEOUT_MS < recovery.TEST_START_LIMIT_MS);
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
