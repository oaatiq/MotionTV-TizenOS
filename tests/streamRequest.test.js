// The rules FluxTV's StreamRequest.kt documents.
'use strict';
var test = require('node:test');
var assert = require('node:assert/strict');
var sr = require('../build/core/streamRequest');

function entry(url, ua, referer) {
  return { name: 'x', url: url, logo: null, group: null, tvgId: null, tvgChno: null, userAgent: ua || null,
    referer: referer || null, idName: null, tvgName: null, guideShiftMin: null };
}

test('the address is the part before a bar', function () {
  assert.equal(sr.streamAddress(' http://h/live.m3u8|User-Agent=VLC '), 'http://h/live.m3u8');
  assert.equal(sr.streamAddress('http://h/live.m3u8'), 'http://h/live.m3u8');
});

test('Kodi headers after the bar are read, percent-encoded, plus for a space', function () {
  var r = sr.streamRequestFor(entry('http://h/live.m3u8|User-Agent=VLC%2F3.0&Referer=http%3A%2F%2Fh%2F&X-Token=a+b'), 'MotionTV/1.0');
  assert.equal(r.address, 'http://h/live.m3u8');
  assert.equal(r.userAgent, 'VLC/3.0');
  assert.deepEqual(r.headers, { Referer: 'http://h/', 'X-Token': 'a b' });
});

test('bar options win over the playlist, the playlist over the default', function () {
  assert.equal(sr.streamRequestFor(entry('http://h/a', 'Playlist/1'), 'Default/1').userAgent, 'Playlist/1');
  assert.equal(sr.streamRequestFor(entry('http://h/a|user-agent=Bar/1', 'Playlist/1'), 'Default/1').userAgent, 'Bar/1');
  assert.equal(sr.streamRequestFor(entry('http://h/a'), 'Default/1').userAgent, 'Default/1');
  assert.deepEqual(sr.streamRequestFor(entry('http://h/a|Referrer=http://b/', null, 'http://a/'), 'D').headers, { Referer: 'http://b/' });
});

test('a header HTTP cannot carry is left out', function () {
  var r = sr.streamRequestFor(entry('http://h/a|Bad Name=1&Good=%0Aok&Empty=&=x'), 'D');
  assert.deepEqual(r.headers, { Good: 'ok' });
  assert.equal(sr.isHeaderName('X-Ok'), true);
  assert.equal(sr.isHeaderName('X:No'), false);
  assert.equal(sr.headerValue('été ok '), 't ok');
});

test('a broken escape stays as written', function () {
  assert.equal(sr.kodiDecode('100%'), '100%');
  assert.equal(sr.kodiDecode('%zz%41'), '%zzA');
});
