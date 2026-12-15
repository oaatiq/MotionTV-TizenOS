// The channel line-up as Android MotionTV builds it (ChannelRepository.merge, stableId,
// recognizeMoved; AppViewModel groupsOf, lineupOf): docs/parity/02 IPTV-09..11, UX-23, UX-25.
'use strict';
var test = require('node:test');
var assert = require('node:assert/strict');
var lineup = require('../build/core/lineup');
var sha1 = require('../build/core/sha1');

function entry(name, url, extra) {
  var e = { name: name, url: url, logo: null, group: null, tvgId: null, tvgChno: null, userAgent: null, referer: null, idName: null, tvgName: null, guideShiftMin: null };
  for (var k in extra || {}) e[k] = extra[k];
  return e;
}

function numbers(channels) {
  return channels.map(function (c) { return c.entry.name + '=' + c.number; });
}

test('SHA-1 of UTF-8 text, as Kotlin hashes a channel\'s name and address', function () {
  assert.equal(sha1.sha1Hex(''), 'da39a3ee5e6b4b0d3255bfef95601890afd80709');
  assert.equal(sha1.sha1Hex('abc'), 'a9993e364706816aba3e25717850c26c9cd0d89d');
  assert.equal(sha1.sha1Hex('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq'), '84983e441c3bd26ebaae4aa1f95129e5e54670f1');
  // Two bytes for é, four for an emoji (a surrogate pair): the hash of the bytes, not of UTF-16.
  assert.equal(sha1.sha1Hex('é'), 'bf15be717ac1b080b4f1c456692825891ff5073d');
  assert.equal(sha1.sha1Hex('📺'), '3c3f1480345e85285514e28a77507c52ce286e8a');
  // Past one 64-byte block, and at its edge.
  var crypto = require('crypto');
  [55, 56, 63, 64, 65, 200].forEach(function (n) {
    var text = new Array(n + 1).join('x');
    assert.equal(sha1.sha1Hex(text), crypto.createHash('sha1').update(text, 'utf8').digest('hex'), n + ' bytes');
  });
});

test('identities: tvg-id first, a variant of it qualified, a plain entry by its name and address', function () {
  var out = lineup.merge([], [
    entry('News HD', 'http://a/1', { tvgId: 'news.uk' }),
    entry('News SD', 'http://a/2', { tvgId: 'news.uk' }),
    entry('Film', 'http://a/3')
  ], false);
  assert.equal(out[0].stableId, 'id:news.uk');
  assert.equal(out[1].stableId, 'id:news.uk|' + sha1.sha1Hex('News SD|http://a/2'));
  assert.equal(out[2].stableId, 'u:' + sha1.sha1Hex('Film|http://a/3'));
});

test('a repeated entry is dropped; the same name at another address is another channel', function () {
  var out = lineup.merge([], [
    entry('One', 'http://a/1', { tvgId: 'one' }),
    entry('One', 'http://a/1', { tvgId: 'one' }),
    entry('Two', 'http://a/2'),
    entry('Two', 'http://a/2'),
    entry('Two', 'http://b/2')
  ], false);
  assert.deepEqual(numbers(out), ['One=1', 'Two=2', 'Two=3']);
});

test('numbers are kept across a refresh; a new channel comes after the last number; a gone one leaves its gap', function () {
  var first = lineup.merge([], [entry('A', 'http://a/1'), entry('B', 'http://a/2'), entry('C', 'http://a/3')], false);
  var again = lineup.merge(first, [entry('C', 'http://a/3'), entry('New', 'http://a/9'), entry('A', 'http://a/1')], false);
  assert.deepEqual(numbers(again), ['C=3', 'New=4', 'A=1']);
  assert.deepEqual(numbers(lineup.sortedByNumber(again)), ['A=1', 'C=3', 'New=4']);
});

test('a tvg-chno wins over the number kept and the next one', function () {
  var first = lineup.merge([], [entry('A', 'http://a/1'), entry('B', 'http://a/2')], false);
  var again = lineup.merge(first, [entry('A', 'http://a/1', { tvgChno: 101 }), entry('B', 'http://a/2'), entry('D', 'http://a/4')], false);
  assert.deepEqual(numbers(again), ['A=101', 'B=2', 'D=102']);
});

test('a provider that moves to another server keeps its channels\' identities and numbers', function () {
  var first = lineup.merge([], [entry('A', 'http://old:80/live/u/p/1.ts', { group: 'News' }), entry('B', 'http://old:80/live/u/p/2.ts', { group: 'News' })], false);
  var moved = lineup.merge(first, [entry('B', 'http://new:8080/live/u/p/2.ts', { group: 'News' }), entry('A', 'http://new:8080/live/u/p/1.ts', { group: 'News' })], true);
  assert.deepEqual(numbers(moved), ['B=2', 'A=1']);
  assert.equal(moved[1].stableId, first[0].stableId);
  // Same name and group, at another address altogether: the second pass still finds it.
  var renamed = lineup.merge(first, [entry('A', 'http://x/other', { group: 'News' })], false);
  assert.equal(renamed[0].stableId, first[0].stableId);
  assert.equal(renamed[0].number, 1);
});

test('a new link to another list altogether is numbered afresh; a refresh never is', function () {
  var first = lineup.merge([], [entry('A', 'http://a/1'), entry('B', 'http://a/2'), entry('C', 'http://a/3'), entry('D', 'http://a/4')], false);
  var other = [entry('W', 'http://z/1'), entry('X', 'http://z/2'), entry('Y', 'http://z/3')];
  assert.deepEqual(numbers(lineup.merge(first, other, true)), ['W=1', 'X=2', 'Y=3']);
  assert.deepEqual(numbers(lineup.merge(first, other, false)), ['W=5', 'X=6', 'Y=7']);
});

test('categories: groups in the order they first appear, blank ones in none', function () {
  var sorted = [{ group: 'News' }, { group: null }, { group: 'Sport' }, { group: 'News' }, { group: '  ' }];
  assert.deepEqual(lineup.groupsOf(sorted), [{ name: 'News', members: [0, 3] }, { name: 'Sport', members: [2] }]);
});

test('favorites only: the favorites, else the whole playlist when none of them is in it', function () {
  var sorted = [{ stableId: 'a' }, { stableId: 'b' }, { stableId: 'c' }];
  assert.deepEqual(lineup.lineupOf(sorted, ['c', 'a'], true), [0, 2]);
  assert.deepEqual(lineup.lineupOf(sorted, ['c', 'a'], false), [0, 1, 2]);
  assert.deepEqual(lineup.lineupOf(sorted, ['gone'], true), [0, 1, 2]);
});
