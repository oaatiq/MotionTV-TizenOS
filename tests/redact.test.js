'use strict';
var test = require('node:test');
var assert = require('node:assert/strict');
var r = require('../build/core/redact');

test('Xtream query credentials are blanked', function () {
  assert.equal(r.redact('http://p.example:8080/player_api.php?username=anna&password=s3cret&action=get_live_streams'),
    'http://p.example:8080/player_api.php?username=***&password=***&action=get_live_streams');
  assert.equal(r.redact('http://p/get.php?type=m3u_plus&u=a&p=b&token=xyz'), 'http://p/get.php?type=m3u_plus&u=***&p=***&token=***');
});

test('stream paths and user parts are blanked', function () {
  assert.equal(r.redact('http://p.example/live/anna/s3cret/101.ts'), 'http://p.example/live/***/***/101.ts');
  assert.equal(r.redact('http://p.example/iptv/timeshift/anna/s3cret/60/2026-01-01:10-00/5.ts'),
    'http://p.example/iptv/timeshift/***/***/60/2026-01-01:10-00/5.ts');
  assert.equal(r.redact('http://p.example:8080/anna/s3cret/101'), 'http://p.example:8080/***/***/101');
  assert.equal(r.redact('https://anna:s3cret@p.example/list.m3u'), 'https://***@p.example/list.m3u');
});

test('configured secrets are blanked anywhere, encoded or not; short ones only by structure', function () {
  r.setSecrets(['anna', 'p@ss word', 'ab']);
  assert.equal(r.redact('user anna, pw p@ss word or p%40ss%20word; ab stays'), 'user ***, pw *** or ***; ab stays');
  r.setSecrets([]);
});

test('authorization and cookie headers are blanked in a header dump', function () {
  assert.equal(r.redact('content-type: text/plain\r\nSet-Cookie: sid=1\r\nauthorization: Basic eDp5'),
    'content-type: text/plain\r\nSet-Cookie: ***\r\nauthorization: ***');
});

test('records are redacted however deep', function () {
  var out = r.redactDeep({ a: ['http://h/live/u1/p1/2.ts'], b: { c: 'x?password=1' }, n: 3, z: null });
  assert.deepEqual(out, { a: ['http://h/live/***/***/2.ts'], b: { c: 'x?password=***' }, n: 3, z: null });
});

test('host names and ordinary addresses are kept', function () {
  assert.equal(r.redact('http://iptv-org.github.io/iptv/countries/ma.m3u'), 'http://iptv-org.github.io/iptv/countries/ma.m3u');
  assert.equal(r.redact('timings 1234 ms at http://192.168.1.20:8765/m3u/none/playlist.m3u?rid=NET-05-1'),
    'timings 1234 ms at http://192.168.1.20:8765/m3u/none/playlist.m3u?rid=NET-05-1');
});

test("a provider's address keeps its origin and last segment only", function () {
  assert.equal(r.safeTarget('http://anna:pw@p.example:8080/token123abc/live/99.ts?sig=x'), 'http://p.example:8080/…/99.ts?…');
  assert.equal(r.safeTarget('https://p.example/list.m3u'), 'https://p.example/list.m3u');
  assert.equal(r.safeTarget('nonsense'), '[not an address]');
});
