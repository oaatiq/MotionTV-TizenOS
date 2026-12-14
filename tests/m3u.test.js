// Cases from FluxTV's M3uParserTest.kt, plus the rules M3uParser.kt documents.
'use strict';
var test = require('node:test');
var assert = require('node:assert/strict');
var m3u = require('../build/core/m3u');

var GET_PHP = [
  '#EXTM3U',
  '#EXTINF:-1 tvg-id="news.fr" group-title="FR | News",France Info',
  'http://p.example/live/u/p/1.ts',
  '#EXTINF:-1 tvg-id="news.fr" group-title="FR | News",France Info HD',
  'http://p.example/live/u/p/2.ts',
  '#EXTINF:-1 group-title="Films | Action",Heat (1995)',
  'http://p.example/movie/u/p/10.mp4',
  '#EXTINF:-1 group-title="Séries | Drame",The Wire S01 E01',
  'http://p.example/series/u/p/20.mkv',
  '#EXTINF:-1 group-title="FR | News",LCI',
  'http://p.example/live/u/p/3.ts'
].join('\n');

function isChannel(e) { return e.url.indexOf('/live/') >= 0; }
function names(list) { return list.map(function (e) { return e.name; }); }

test('entries not kept are left out but still handed over', function () {
  var seen = [];
  var parsed = m3u.parseM3u(GET_PHP, isChannel, function (e) { seen.push(e.name); });
  assert.deepEqual(names(parsed.entries), ['France Info', 'France Info HD', 'LCI']);
  assert.deepEqual(seen, ['France Info', 'France Info HD', 'Heat (1995)', 'The Wire S01 E01', 'LCI']);
});

test('everything is kept unless told otherwise', function () {
  var parsed = m3u.parseM3u(GET_PHP);
  assert.equal(parsed.entries.length, 5);
  assert.equal(parsed.entries[2].group, 'Films | Action');
});

test('a title keeps its own commas; attributes may hold commas too', function () {
  var parsed = m3u.parseM3u('#EXTM3U\n#EXTINF:-1 group-title="News, World" tvg-name="S1",Sport 1, HD\nhttp://h/1.ts');
  var e = parsed.entries[0];
  assert.equal(e.name, 'Sport 1, HD');
  assert.equal(e.idName, 'HD');
  assert.equal(e.group, 'News, World');
  assert.equal(e.tvgName, 'S1');
});

test('the title falls back to tvg-name, then to the address', function () {
  var parsed = m3u.parseM3u('#EXTINF:-1 tvg-name="Named",\nhttp://h/1.ts\n#EXTINF:-1,\nhttp://h/2.ts\nhttp://h/3.ts');
  assert.deepEqual(names(parsed.entries), ['Named', 'http://h/2.ts', 'http://h/3.ts']);
});

test('lines may end in CR, LF or CRLF, and a byte order mark is skipped', function () {
  var parsed = m3u.parseM3u('﻿#EXTM3U\r#EXTINF:-1,A\r\nhttp://h/a.ts\n#EXTINF:-1,B\rhttp://h/b.ts');
  assert.deepEqual(names(parsed.entries), ['A', 'B']);
});

test('guides from url-tvg, x-tvg-url and tvg-url, split on commas, once each', function () {
  var parsed = m3u.parseM3u('#EXTM3U url-tvg="http://g/1.xml, http://g/2.xml" x-tvg-url="http://g/1.xml"\n');
  assert.deepEqual(parsed.guideUrls, ['http://g/1.xml', 'http://g/2.xml']);
});

test('EXTGRP, EXTVLCOPT user agent and referrer are read', function () {
  var parsed = m3u.parseM3u([
    '#EXTINF:-1,One', '#EXTGRP:Sport', '#EXTVLCOPT:http-user-agent=VLC/3.0', '#EXTVLCOPT:http-referrer=http://ref/', 'http://h/1.ts',
    '#EXTINF:-1,Two', 'http://h/2.ts'
  ].join('\n'));
  assert.equal(parsed.entries[0].group, 'Sport');
  assert.equal(parsed.entries[0].userAgent, 'VLC/3.0');
  assert.equal(parsed.entries[0].referer, 'http://ref/');
  assert.equal(parsed.entries[1].userAgent, null, 'options belong to one entry');
});

test('tvg-shift in hours becomes minutes; the playlist one applies to entries without their own', function () {
  assert.equal(m3u.shiftMinutes('+1'), 60);
  assert.equal(m3u.shiftMinutes('-2'), -120);
  assert.equal(m3u.shiftMinutes('1,5'), 90);
  assert.equal(m3u.shiftMinutes('0'), null);
  assert.equal(m3u.shiftMinutes('99'), null);
  assert.equal(m3u.shiftMinutes('x'), null);
  var parsed = m3u.parseM3u('#EXTM3U tvg-shift="1"\n#EXTINF:-1,A\nhttp://h/a\n#EXTINF:-1 tvg-shift="-1",B\nhttp://h/b');
  assert.equal(parsed.entries[0].guideShiftMin, 60);
  assert.equal(parsed.entries[1].guideShiftMin, -60);
});

test('tvg-chno is a whole number or nothing; blank attributes are none', function () {
  var parsed = m3u.parseM3u('#EXTINF:-1 tvg-chno=" 12 " tvg-id=" " tvg-logo="",A\nhttp://h/a\n#EXTINF:-1 tvg-chno="1a",B\nhttp://h/b');
  assert.equal(parsed.entries[0].tvgChno, 12);
  assert.equal(parsed.entries[0].tvgId, null);
  assert.equal(parsed.entries[0].logo, null);
  assert.equal(parsed.entries[1].tvgChno, null);
});
