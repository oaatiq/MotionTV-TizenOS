// Finding a channel by name or number: Android's ChannelSearchIndexTest, case for case (UX-37).
'use strict';
var test = require('node:test');
var assert = require('node:assert/strict');
var s = require('../build/core/channelSearch');

var few = [[1, 'TF1 HD'], [2, 'Météo France'], [3, '|FR| CANAL+ SPORT'], [12, 'AR: MBC 1 ᴴᴰ'], [120, 'BBC One'], [121, 'ÉCOLE TV']];
var index = new s.ChannelSearchIndex(few.map(function (c) { return c[1]; }), few.map(function (c) { return c[0]; }));
function names(found) { return found.map(function (i) { return few[i][1]; }); }
function numbers(found) { return found.map(function (i) { return few[i][0]; }); }

test('a name is found whatever its case and accents', function () {
  assert.deepEqual(names(index.find('meteo')), ['Météo France']);
  assert.deepEqual(names(index.find('MÉTÉO')), ['Météo France']);
  assert.deepEqual(names(index.find('ecole')), ['ÉCOLE TV']);
  assert.deepEqual(names(index.find('canal+')), ['|FR| CANAL+ SPORT']);
});

test('a number is found by its start; a blank search finds nothing', function () {
  assert.deepEqual(numbers(index.find('1')), [1, 12, 120, 121]);
  assert.deepEqual(numbers(index.find(' 12 ')), [12, 120, 121]);
  assert.deepEqual(index.find(''), []);
  assert.deepEqual(index.find('   '), []);
});

test('folding: accents off, case folded', function () {
  assert.equal(s.foldForSearch('TF1 HD'), 'tf1 hd');
  assert.equal(s.foldForSearch('Météo'), 'meteo');
  assert.equal(s.foldForSearch('ÉCOLE'), 'ecole');
  assert.equal(s.foldForSearch('Çanakkale TV'), 'canakkale tv');
  assert.equal(s.foldForSearch('МАТЧ! ТВ'), 'матч! тв');
  assert.equal(s.foldForSearch('الجزيرة'), 'الجزيرة');
  assert.equal(s.foldForSearch('Straße'), 'straße');
});
