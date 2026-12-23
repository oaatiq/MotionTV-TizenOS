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
  assert.deepEqual(delays('other', ALMOST_ONE), [1000, 2000, 4000, 8000, 15000, 15000]);
  assert.deepEqual(delays('unavailable', ALMOST_ONE), [1000, 2000, 4000, 8000, 15000, 15000]);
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

function answeredDelays(problem) {
  var policy = new recovery.RecoveryPolicy();
  var n = 0;
  while (policy.canRetry(problem, true)) { policy.nextDelayMs(ALMOST_ONE); n++; }
  return n;
}

test('one the provider answered is not on gets two; a refusal keeps all six (FluxTV RecoveryPolicy)', function () {
  assert.equal(answeredDelays('unavailable'), 2);
  assert.equal(answeredDelays('gone'), 2);
  assert.equal(answeredDelays('refused'), 6, 'another TV may only be letting go of its connection');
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

function answer(status, reason, start) {
  return recovery.readAnswer(status, reason || '', start || '');
}

test("the provider's answer is read: none, a status, empty, a page, or a stream", function () {
  assert.equal(answer(0).kind, 'none');
  assert.equal(answer(403, 'Forbidden', 'Maximum connections reached').kind, 'status');
  assert.equal(answer(503, 'Service Unavailable').kind, 'status');
  assert.equal(answer(200, 'OK', '').kind, 'empty');
  assert.equal(answer(200, 'OK', '  \r\n').kind, 'empty');
  assert.equal(answer(200, 'OK', '<html><body>Channel offline</body></html>').kind, 'page');
  assert.equal(answer(200, 'OK', '{"error":"stream offline"}').kind, 'page');
  assert.equal(answer(200, 'OK', '#EXTM3U\n#EXT-X-VERSION:3').kind, 'stream');
  assert.equal(answer(200, 'OK', '\uF7EF\uF7BB\uF7BF#EXTM3U\n').kind, 'stream', 'a playlist with a byte-order mark');
  assert.equal(answer(200, 'OK', '<?xml version="1.0"?><MPD>').kind, 'stream');
  // A TS packet as XHR gives it with x-user-defined: control bytes, which no page has.
  assert.equal(answer(200, 'OK', 'G@\u0000\u0010\u0000\u0000\uF7B0\r').kind, 'stream');
  assert.equal(answer(200, 'OK', '\u0000\u0000\u0000\u0020ftypisom').kind, 'stream');
  assert.equal(answer(200, 'OK', new Array(2000).join('x')).start.length, recovery.ANSWER_READ_CHARS);
});

function mapped(code, status, reason, start, online) {
  var a = status === null ? null : answer(status, reason, start);
  return recovery.mapFailure(code, a, online !== false);
}

test("a refusal, a missing channel and a provider down are told apart by the provider's answer (FluxTV ErrorMapper)", function () {
  var CF = 'PLAYER_ERROR_CONNECTION_FAILED';
  [401, 402, 403, 429, 458, 509].forEach(function (status) {
    var f = mapped(CF, status, 'Forbidden', 'no');
    assert.deepEqual([f.problem, f.message, f.answered], ['refused', recovery.CHANNEL_UNAVAILABLE, true], String(status));
  });
  [404, 410].forEach(function (status) { assert.equal(mapped(CF, status).problem, 'gone', String(status)); });
  [500, 502, 503, 400].forEach(function (status) {
    var f = mapped(CF, status);
    assert.deepEqual([f.problem, f.answered], ['unavailable', true], String(status));
  });
  var empty = mapped(CF, 200, 'OK', '');
  assert.deepEqual([empty.problem, empty.answered], ['unavailable', true]);
  var page = mapped('PLAYER_ERROR_NOT_SUPPORTED_FILE', 200, 'OK', '<html>offline</html>');
  assert.deepEqual([page.problem, page.answered], ['unavailable', false]);
});

test('a refusal is said to be the screen limit only when the answer names it', function () {
  var CF = 'PLAYER_ERROR_CONNECTION_FAILED';
  assert.equal(mapped(CF, 458, 'Max Connections Reached', '').limit, true);
  assert.equal(mapped(CF, 403, 'Forbidden', 'Maximum connections reached').limit, true);
  assert.equal(mapped(CF, 403, 'Forbidden', 'Too many connections').limit, true);
  assert.equal(mapped(CF, 403, 'Forbidden', 'stream limit exceeded').limit, true);
  assert.equal(mapped(CF, 403, 'Forbidden', 'Access denied').limit, false);
  assert.equal(mapped(CF, 404, 'Max connections reached', '').limit, false, 'only a refusal');
  assert.equal(recovery.hintFor('refused', true, 'account says'), recovery.SCREEN_LIMIT_HINT);
  assert.equal(recovery.hintFor('refused', false, 'account says'), 'account says');
  assert.equal(recovery.hintFor('refused', false, null), recovery.PROBLEMS.refused.hint);
  assert.equal(recovery.hintFor('gone', true, 'account says'), recovery.PROBLEMS.gone.hint);
});

test("with no answer, or a stream, AVPlay's code says what it is", function () {
  function p(code, status) {
    var f = mapped(code, status === undefined ? null : status, 'OK', status === 200 ? '#EXTM3U' : '');
    return [f.problem, f.message];
  }
  assert.deepEqual(p('PLAYER_ERROR_CONNECTION_FAILED', 0), ['connection', recovery.CONNECTION_INTERRUPTED]);
  assert.deepEqual(p('PLAYER_ERROR_CONNECTION_FAILED', 200), ['connection', recovery.CONNECTION_INTERRUPTED]);
  assert.deepEqual(p('START_TIMEOUT', 0), ['connection', recovery.CONNECTION_INTERRUPTED]);
  assert.deepEqual(p('STALL_TIMEOUT'), ['connection', recovery.CONNECTION_INTERRUPTED]);
  assert.deepEqual(p('STREAM_COMPLETED'), ['connection', recovery.CONNECTION_INTERRUPTED]);
  assert.deepEqual(p('FROZEN'), ['other', null], 'a hung picture is restarted with the dots alone');
  assert.deepEqual(p('PLAYER_ERROR_NO_SUCH_FILE', 0), ['gone', recovery.CHANNEL_UNAVAILABLE]);
  assert.deepEqual(p('PLAYER_ERROR_INVALID_URI'), ['gone', recovery.CHANNEL_UNAVAILABLE]);
  assert.deepEqual(p('PLAYER_ERROR_NOT_SUPPORTED_FORMAT', 200), ['stream', recovery.NOT_PLAYING]);
  assert.deepEqual(p('PLAYER_ERROR_DRM_FAILED'), ['cannot-play', recovery.CANNOT_PLAY]);
  assert.deepEqual(p('AVPLAY_UNAVAILABLE'), ['no-player', recovery.CANNOT_PLAY]);
  assert.deepEqual(p('PLAYER_ERROR_GENEREIC', 0), ['other', recovery.NOT_PLAYING]);
  assert.deepEqual(p('SOMETHING_NEW'), ['other', recovery.NOT_PLAYING]);
});

test('no network is said only of what got no answer', function () {
  assert.equal(mapped('PLAYER_ERROR_CONNECTION_FAILED', null, '', '', false).problem, 'no-network');
  assert.equal(mapped('STALL_TIMEOUT', null, '', '', false).message, recovery.NO_NETWORK);
  assert.equal(mapped('PLAYER_ERROR_CONNECTION_FAILED', 403, '', '', false).problem, 'refused', 'an answer proves the network works');
  assert.equal(mapped('PLAYER_ERROR_NOT_SUPPORTED_FORMAT', null, '', '', false).problem, 'stream');
});

test("the provider is asked after AVPlay's failures to open a channel, not after what a retry asks anyway", function () {
  ['PLAYER_ERROR_CONNECTION_FAILED', 'START_TIMEOUT', 'PLAYER_ERROR_NO_SUCH_FILE', 'PLAYER_ERROR_NOT_SUPPORTED_FILE',
    'PLAYER_ERROR_NOT_SUPPORTED_FORMAT', 'PREPARE_FAILED', 'PLAYER_ERROR_GENEREIC'].forEach(function (c) {
    assert.equal(recovery.asksProvider(c), true, c);
  });
  ['AVPLAY_UNAVAILABLE', 'PLAYER_ERROR_INVALID_URI', 'PLAYER_ERROR_DRM_FAILED', 'STALL_TIMEOUT', 'FROZEN', 'STREAM_COMPLETED'].forEach(function (c) {
    assert.equal(recovery.asksProvider(c), false, c);
  });
});

test("every problem has FluxTV's words for the screen, and says whether it heals and whether it is not on", function () {
  var expected = {
    'no-network': [true, false], connection: [true, false], refused: [true, false], gone: [true, true], unavailable: [true, true],
    'cannot-play': [false, false], stream: [true, false], other: [true, false], 'no-player': [false, false]
  };
  Object.keys(expected).forEach(function (p) {
    var t = recovery.PROBLEMS[p];
    assert.ok(t.title.length > 0 && t.hint.length > 0, p);
    assert.deepEqual([t.healing, t.notOn], expected[p], p);
  });
  assert.equal(recovery.PROBLEMS.refused.title, 'The provider refused this channel.');
  assert.equal(recovery.PROBLEMS.unavailable.title, 'This channel is not on right now.');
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

test('back from a stall, the play time has its 8 s from there; one that never moves is given up all the same', function () {
  // Last moved at 10 s, a stall from then to 22 s: hung only 8 s after it, not as it ends.
  assert.equal(recovery.watchVerdict(10000, null, 22500), 'frozen', 'what a stall of 12 s was taken for');
  assert.equal(recovery.watchVerdict(10000, null, 22500, 22000), 'ok');
  assert.equal(recovery.watchVerdict(10000, null, 29999, 22000), 'ok');
  assert.equal(recovery.watchVerdict(10000, null, 30000, 22000), 'frozen');
  assert.equal(recovery.watchVerdict(25000, null, 33000, 22000), 'frozen', 'moved on since: counted from there');
  assert.equal(recovery.watchVerdict(10000, null, 41500, 41000), 'ok', 'the longest stall waited out, and the reports around it');
  assert.equal(recovery.watchVerdict(10000, null, 48500, 48000), 'frozen', 'in and out of buffering, and never moving');
  assert.equal(recovery.watchVerdict(10000, null, 12000, null), 'ok');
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
