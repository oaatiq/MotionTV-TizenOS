// The way out of a channel that is not on: another version of the same channel, found as Android
// MotionTV finds it (ui/easymode/NotOnWayOut.kt, ChannelVersions).
'use strict';
var test = require('node:test');
var assert = require('node:assert/strict');
var v = require('../build/core/channelVersions');

function ch(number, name, group, url) {
  return { number: number, name: name, group: group || 'News', key: name + '#' + (group || 'News'), url: url || 'http://x/' + number };
}

test("a version is the same name once the label and the quality words are set apart", function () {
  assert.equal(v.versionKey('ARRABIAA FHD'), v.versionKey('Arrabiaa HD'));
  assert.equal(v.versionKey('TF1 ᶠᴴᴰ'), v.versionKey('TF1 HD'));
  assert.equal(v.versionKey('TF1ᴴᴰ'), v.versionKey('TF1'));
  assert.equal(v.versionKey('beIN SPORTS 1 HD (Backup)'), v.versionKey('beIN SPORTS 1'));
  assert.notEqual(v.versionKey('beIN SPORTS 1 HD'), v.versionKey('beIN SPORTS 2 HD'));
  assert.notEqual(v.versionKey('FR| TF1'), v.versionKey('BE| TF1'), 'not the same channel');
  assert.equal(v.versionKey('FR| TF1 HD'), v.versionKey('FR: TF1 FHD'));
  assert.equal(v.versionKey('HD'), null, 'a name that is only quality words');
});

test('a label is a code before a bar or a colon, never a name that has a bar in it', function () {
  assert.deepEqual(v.splitLabel('FR| TF1'), { label: 'FR', rest: 'TF1' });
  assert.deepEqual(v.splitLabel('ARAB| ROTANA'), { label: 'ARAB', rest: 'ROTANA' });
  assert.deepEqual(v.splitLabel('AR: BEIN SPORTS 1'), { label: 'AR', rest: 'BEIN SPORTS 1' });
  assert.deepEqual(v.splitLabel('|FR| Lupin'), { label: 'FR', rest: 'Lupin' });
  assert.deepEqual(v.splitLabel('SPORTS | EVENTS'), { label: null, rest: 'SPORTS | EVENTS' });
  assert.deepEqual(v.splitLabel('Love | Death'), { label: null, rest: 'Love | Death' });
});

test('the other version is the one in its own category first, then the nearest by number, never one skipped', function () {
  var fhd = ch(10, 'ARRABIAA FHD', 'Morocco');
  var list = [fhd, ch(3, 'ARRABIAA SD', 'Arabic'), ch(40, 'ARRABIAA HD', 'Morocco'), ch(12, 'ARRABIAA HD', 'Arabic'), ch(11, 'MEDI 1 TV', 'Morocco')];
  assert.equal(v.otherVersion(fhd, list, []).number, 40, 'its own category first');
  assert.equal(v.otherVersion(fhd, list, [list[2].key]).number, 12, 'then the nearest');
  assert.equal(v.otherVersion(fhd, [fhd, ch(9, 'ARRABIAA HD', 'Morocco', fhd.url)], []), null, 'the same address is the same stream');
  assert.equal(v.otherVersion(ch(11, 'MEDI 1 TV'), list, []), null);
});
