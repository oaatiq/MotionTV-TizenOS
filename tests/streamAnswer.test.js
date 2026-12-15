// The one plain request that reads what a provider answered for a channel AVPlay could not open: that it
// reads no more than it must, and always answers, once.
'use strict';
var test = require('node:test');
var assert = require('node:assert/strict');
var page = require('./fakePage');

page.fake(true);
var ask = require('../build/platform/streamAnswer');
page.fake(false);

/** A stand-in for XMLHttpRequest that a test drives: each step sets readyState, status and text. */
function FakeXhr() {
  FakeXhr.last = this;
  this.readyState = 0;
  this.status = 0;
  this.statusText = '';
  this.responseText = '';
  this.aborted = false;
  this.mime = null;
}
FakeXhr.prototype.open = function (method, url) { this.method = method; this.url = url; this.readyState = 1; };
FakeXhr.prototype.overrideMimeType = function (m) { this.mime = m; };
FakeXhr.prototype.send = function () { this.sent = true; };
FakeXhr.prototype.abort = function () { this.aborted = true; };
FakeXhr.prototype.step = function (state, status, reason, text) {
  this.readyState = state;
  if (status !== undefined) this.status = status;
  if (reason !== undefined) this.statusText = reason;
  if (text !== undefined) this.responseText = text;
  if (this.onreadystatechange) this.onreadystatechange();
};

function run(drive) {
  page.reset();
  global.XMLHttpRequest = FakeXhr;
  var got = [];
  try {
    ask.askStream('http://provider.example/live/1.ts', function (a) { got.push(a); });
    drive(FakeXhr.last);
  } finally {
    delete global.XMLHttpRequest;
    page.fake(false);
  }
  return got;
}

test("a refusal is read to its end, with its words", function () {
  var got = run(function (x) {
    assert.equal(x.method, 'GET');
    assert.equal(x.mime, 'text/plain; charset=x-user-defined', 'each byte as one character');
    x.step(2, 403, 'Forbidden');
    x.step(3, 403, 'Forbidden', 'Maximum');
    assert.equal(x.aborted, false, 'a short refusal is read to its end');
    x.step(4, 403, 'Forbidden', 'Maximum connections reached');
  });
  assert.equal(got.length, 1);
  assert.deepEqual([got[0].kind, got[0].status, got[0].reason, got[0].start], ['status', 403, 'Forbidden', 'Maximum connections reached']);
});

test('a live stream is let go at its first packet', function () {
  var x0;
  var got = run(function (x) {
    x0 = x;
    x.step(2, 200, 'OK');
    x.step(3, 200, 'OK', 'G@\u0000\u0010' + new Array(400).join('\u0000'));
  });
  assert.equal(x0.aborted, true);
  assert.equal(got[0].kind, 'stream');
});

test('no answer at all, or none in time, is none, said once', function () {
  var got = run(function (x) {
    x.step(4, 0, '');
    if (x.onerror) x.onerror();
  });
  assert.equal(got.length, 1);
  assert.equal(got[0].kind, 'none');
  got = run(function () { page.advance(ask.ASK_TIMEOUT_MS + 600); });
  assert.equal(got.length, 1);
  assert.equal(got[0].kind, 'none');
});

test('with no XMLHttpRequest at all the answer is none, at once', function () {
  var got = [];
  ask.askStream('http://x/1', function (a) { got.push(a); });
  assert.equal(got.length, 1);
  assert.equal(got[0].kind, 'none');
});
