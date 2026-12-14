// Reading a playlist in slices must give exactly what reading it at once gives, whatever the slice.
'use strict';
var test = require('node:test');
var assert = require('node:assert/strict');
var m3u = require('../build/core/m3u');

/** A playlist with every kind of line the parser knows, [count] channels long. */
function bigPlaylist(count, newline) {
  var lines = ['﻿#EXTM3U url-tvg="http://g.example/a.xml,http://g.example/b.xml" tvg-shift="+1"'];
  for (var i = 0; i < count; i++) {
    if (i % 7 === 0) lines.push('#EXTVLCOPT:http-user-agent=Agent/' + i);
    if (i % 11 === 0) lines.push('#EXTVLCOPT:http-referrer=http://r.example/' + i);
    if (i % 13 === 0) lines.push('#KODIPROP:inputstream=adaptive');
    lines.push('#EXTINF:-1 tvg-id="ch' + i + '" tvg-chno="' + i + '" tvg-logo="http://l.example/' + i + '.png" group-title="Group ' + (i % 23) + ', Sub",Channel ' + i + ', HD');
    if (i % 5 === 0) lines.push('#EXTGRP:Extra ' + (i % 3));
    if (i % 17 === 0) lines.push('');
    lines.push('http://s.example/live/u/p/' + i + (i % 2 ? '.ts' : '.m3u8') + (i % 19 === 0 ? '|User-Agent=VLC' : ''));
  }
  return lines.join(newline);
}

function sliced(text, keep, budget) {
  var t = 0;
  var slices = 0;
  // A clock that moves on 1 ms each time it is read, so that slices end often and at odd places.
  var clock = function () { return t++; };
  var schedule = function (next) { slices++; setImmediate(next); };
  return m3u.parseM3uSliced(text, keep, budget, clock, schedule).then(function (playlist) {
    return { playlist: playlist, slices: slices };
  });
}

test('a long playlist read in slices gives the same channels as read at once', function () {
  var text = bigPlaylist(5000, '\n');
  var whole = m3u.parseM3u(text);
  assert.equal(whole.entries.length, 5000);
  return sliced(text, undefined, 3).then(function (r) {
    assert.ok(r.slices > 5, 'it yielded ' + r.slices + ' times');
    assert.deepEqual(r.playlist, whole);
  });
});

test('slices may end between \\r and \\n, and the result does not change', function () {
  var text = bigPlaylist(1500, '\r\n');
  var whole = m3u.parseM3u(text);
  return sliced(text, undefined, 1).then(function (r) {
    assert.deepEqual(r.playlist, whole);
  });
});

test('the filter applies in slices as it does at once', function () {
  var text = bigPlaylist(3000, '\n');
  var keep = function (e) { return /\.ts$/.test(e.url); };
  var whole = m3u.parseM3u(text, keep);
  var expected = m3u.parseM3u(text).entries.filter(keep).length;
  return sliced(text, keep, 2).then(function (r) {
    assert.deepEqual(r.playlist, whole);
    assert.equal(r.playlist.entries.length, expected);
    assert.ok(expected > 1000 && expected < 3000);
  });
});

test('a short playlist is read in one slice, with no wait', function () {
  return sliced('#EXTM3U\n#EXTINF:-1,One\nhttp://a.example/1.ts\n', undefined, 50).then(function (r) {
    assert.equal(r.slices, 0);
    assert.equal(r.playlist.entries.length, 1);
  });
});

test('progress goes from 0 to 1', function () {
  var reader = new m3u.M3uReader(bigPlaylist(2000, '\n'));
  assert.equal(reader.progress(), 0);
  var t = 0;
  reader.read(2, function () { return t++; });
  var part = reader.progress();
  assert.ok(part > 0 && part < 1, 'part way: ' + part);
  reader.read();
  assert.equal(reader.progress(), 1);
});
