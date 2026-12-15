// The programme guide as Android MotionTV reads and looks it up (XmltvParser, Guide): IPTV-14.
'use strict';
var test = require('node:test');
var assert = require('node:assert/strict');
var x = require('../build/core/xmltv');

var NOW = Date.UTC(2027, 2, 12, 20, 0, 0);
var FROM = NOW - 3 * 3600000;
var TO = NOW + 36 * 3600000;

function t(h, m) {
  // An XMLTV time on 12 March 2027, UTC.
  return '20270312' + (h < 10 ? '0' : '') + h + (m < 10 ? '0' : '') + m + '00 +0000';
}

function entry(name, extra) {
  var e = { name: name, tvgId: null, tvgName: null, guideShiftMin: null };
  for (var k in extra || {}) e[k] = extra[k];
  return e;
}

var GUIDE = [
  '<?xml version="1.0" encoding="UTF-8"?>',
  '<!DOCTYPE tv SYSTEM "xmltv.dtd">',
  '<tv generator-info-name="test">',
  '  <!-- a comment with <programme> in it -->',
  '  <channel id="TF1.fr"><display-name lang="fr">TF1</display-name><display-name>TF1 HD</display-name></channel>',
  '  <channel id="M6.fr"><display-name>M6</display-name></channel>',
  '  <channel id="Other.uk"><display-name>Other</display-name></channel>',
  '  <programme start="' + t(19, 0) + '" stop="' + t(20, 30) + '" channel="TF1.fr"><title lang="en">The News</title><title lang="fr">Le Journal</title><desc>…</desc></programme>',
  '  <programme start="' + t(20, 30) + '" stop="' + t(22, 0) + '" channel="TF1.fr"><title>M&eacute;t&eacute;o &amp; &amp;eacute;t&amp;eacute;</title></programme>',
  '  <programme start="' + t(20, 30) + '" stop="' + t(21, 0) + '" channel="TF1.fr"><title>A repeat, dropped</title></programme>',
  '  <programme start="' + t(10, 0) + '" stop="' + t(11, 0) + '" channel="TF1.fr"><title>Long ago</title></programme>',
  '  <programme start="' + t(19, 0) + '" channel="M6.fr"><title><![CDATA[Kaamelott & co]]></title></programme>',
  '  <programme start="' + t(21, 15) + '" channel="M6.fr"><title>  Two\n  lines  </title></programme>',
  '  <programme start="' + t(19, 0) + '" stop="' + t(23, 0) + '" channel="Other.uk"><title>Not wanted</title></programme>',
  '  <programme start="' + t(19, 0) + '" stop="' + t(23, 0) + '" channel="Late.fr"><title>Programme before its channel</title></programme>',
  '</tv>'
].join('\n');

var PLAYLIST = [
  entry('FR: TF1 HD', { tvgId: 'TF1.fr' }),
  entry('M6 (backup)'),
  entry('Late', { tvgId: 'late.fr' })
];

test('channel names as both a playlist and a guide have them (normalizeName, nameKeys, idKeys)', function () {
  assert.equal(x.normalizeName('FR: TF1 HD'), 'tf1');
  assert.equal(x.normalizeName('TF1 (backup)'), 'tf1');
  assert.equal(x.normalizeName('tf1'), 'tf1');
  assert.equal(x.normalizeName('TF1 ᴴᴰ'), 'tf1', 'decorated letters count as the plain ones');
  assert.equal(x.normalizeName('AR | MBC 1 (backup)'), 'mbc1');
  assert.equal(x.normalizeName('Télé Monte-Carlo'), 'telemontecarlo');
  assert.equal(x.normalizeName('Canal+ Sport'), 'canal+sport');
  assert.equal(x.normalizeName('الجزيرة HD'), 'الجزيرة');
  assert.equal(x.normalizeName('الْجَزِيْرَة'), 'الجزيرة', 'Arabic vowel marks go');
  assert.equal(x.normalizeName('HD'), null);
  assert.equal(x.normalizeName('📺 ★'), null);
  assert.deepEqual(x.nameKeys('|FR| TF1'), ['n:frtf1', 'n:tf1']);
  assert.deepEqual(x.nameKeys('FR - TF1'), ['n:frtf1', 'n:tf1']);
  assert.deepEqual(x.nameKeys('RTL-TVI'), ['n:rtltvi', 'n:tvi']);
  assert.deepEqual(x.nameKeys('TF1'), ['n:tf1']);
  assert.deepEqual(x.nameKeys('ABCD-X'), ['n:abcdx'], 'four letters are not a tag');
  assert.deepEqual(x.nameKeys(''), []);
  assert.deepEqual(x.idKeys(' AlAoula.ma@SD '), ['i:alaoula.ma@sd', 'b:alaoula.ma']);
  assert.deepEqual(x.idKeys('2MMonde.ma'), ['i:2mmonde.ma', 'b:2mmonde.ma']);
  assert.deepEqual(x.idKeys('@SD'), ['i:@sd']);
  assert.deepEqual(x.idKeys('  '), []);
  assert.deepEqual(x.keysOf(entry('FR: TF1', { tvgId: 'TF1.fr', tvgName: 'TF1 France' })),
    ['i:tf1.fr', 'b:tf1.fr', 'n:tf1', 'n:tf1france']);
});

test('XMLTV times: offsets, no seconds, fractions, UTC by default; nonsense is no time', function () {
  assert.equal(x.parseTime('20261027203000 +0100'), Date.UTC(2026, 9, 27, 19, 30, 0));
  assert.equal(x.parseTime('20261027203000 -0230'), Date.UTC(2026, 9, 27, 23, 0, 0));
  assert.equal(x.parseTime('20261027203000'), Date.UTC(2026, 9, 27, 20, 30, 0));
  assert.equal(x.parseTime('202610272030 +0000'), Date.UTC(2026, 9, 27, 20, 30, 0));
  assert.equal(x.parseTime('20261027203015.250 +01:00'), Date.UTC(2026, 9, 27, 19, 30, 15));
  assert.equal(x.parseTime('20240229000000 Z'), Date.UTC(2024, 1, 29));
  assert.equal(x.parseTime('19691231235959 +0000'), Date.UTC(1969, 11, 31, 23, 59, 59));
  assert.equal(x.parseTime('20261327203000 +0100'), null);
  assert.equal(x.parseTime('2026102720'), null);
  assert.equal(x.parseTime('20261027203000 CET'), null);
  assert.equal(x.parseTime(null), null);
});

test('a guide read for the playlist: its channels only, the hours around now, titles in the TV\'s language', function () {
  var result = x.parseXmltv(GUIDE, x.wantedKeys(PLAYLIST), FROM, TO, 'fr');
  assert.equal(result.brokenOff, false);
  var byFirstKey = {};
  result.channels.forEach(function (c) { byFirstKey[c.keys[0]] = c; });
  assert.deepEqual(Object.keys(byFirstKey).sort(), ['i:late.fr', 'i:m6.fr', 'i:tf1.fr']);
  assert.deepEqual(byFirstKey['i:tf1.fr'].keys, ['i:tf1.fr', 'b:tf1.fr', 'n:tf1']);
  assert.deepEqual(byFirstKey['i:tf1.fr'].programmes.map(function (p) { return p.t; }), ['Le Journal', 'Météo & été']);
  // No end: to the next start, else two hours. CDATA keeps its "&"; white space folds.
  var m6 = byFirstKey['i:m6.fr'].programmes;
  assert.deepEqual(m6.map(function (p) { return p.t; }), ['Kaamelott & co', 'Two lines']);
  assert.equal(m6[0].e, Date.UTC(2027, 2, 12, 21, 15));
  assert.equal(m6[1].e, Date.UTC(2027, 2, 12, 23, 15));
  // Without the TV's language among them, the first title.
  var en = x.parseXmltv(GUIDE, x.wantedKeys(PLAYLIST), FROM, TO, 'de');
  assert.equal(en.channels.filter(function (c) { return c.keys[0] === 'i:tf1.fr'; })[0].programmes[0].t, 'The News');
});

test('read in pieces, cut anywhere, the guide is the same as read at once', function () {
  var wanted = x.wantedKeys(PLAYLIST);
  var whole = JSON.stringify(x.parseXmltv(GUIDE, wanted, FROM, TO, 'fr'));
  for (var cut = 1; cut < GUIDE.length; cut += 1) {
    var reader = new x.XmltvReader(wanted, FROM, TO, 'fr');
    reader.feed(GUIDE.substring(0, cut));
    reader.feed(GUIDE.substring(cut));
    assert.equal(JSON.stringify(reader.end()), whole, 'cut at ' + cut);
  }
  var small = new x.XmltvReader(wanted, FROM, TO, 'fr');
  for (var i = 0; i < GUIDE.length; i += 3) small.feed(GUIDE.substring(i, i + 3));
  assert.equal(JSON.stringify(small.end()), whole, 'three characters at a time');
});

test('a guide that breaks off keeps what was read; what is not a guide is broken off with nothing', function () {
  var wanted = x.wantedKeys(PLAYLIST);
  var cutShort = x.parseXmltv(GUIDE.substring(0, GUIDE.indexOf('A repeat')), wanted, FROM, TO, 'fr');
  assert.equal(cutShort.brokenOff, true);
  assert.equal(cutShort.channels.length, 1);
  assert.equal(cutShort.channels[0].programmes.length, 2);
  [
    '<!DOCTYPE html><html><body><h1>404 Not Found</h1></body></html>',
    '{"user_info":{"auth":0}}',
    '',
    'Access denied <tv></tv>'
  ].forEach(function (page) {
    var r = x.parseXmltv(page, wanted, FROM, TO, 'fr');
    assert.equal(r.brokenOff, true, page);
    assert.equal(r.channels.length, 0, page);
  });
  // An element inside a title stops the reading there, as Android's nextText() does.
  var nested = x.parseXmltv('<tv><programme start="' + t(19, 0) + '" channel="TF1.fr"><title>A <b>bold</b> one</title></programme></tv>', wanted, FROM, TO, 'fr');
  assert.equal(nested.brokenOff, true);
  // A byte order mark and white space before the first element are fine.
  assert.equal(x.parseXmltv('﻿\n <tv></tv>', wanted, FROM, TO, 'fr').brokenOff, false);
});

test('the guide finds a channel by its tvg-id, then its names; Now and Next with tvg-shift', function () {
  var wanted = x.wantedKeys(PLAYLIST);
  var result = x.parseXmltv(GUIDE, wanted, FROM, TO, 'fr');
  var guide = x.guideOf(result.channels, NOW, ['http://guide'], 'p1', wanted);
  assert.equal(guide.channelCount, 3);
  var tf1 = guide.nowAndNext(PLAYLIST[0], NOW);
  assert.equal(tf1.now.t, 'Le Journal');
  assert.equal(tf1.next.t, 'Météo & été');
  // By name when the tvg-id is not the guide's.
  assert.equal(guide.nowAndNext(entry('TF1', { tvgId: 'tf1.example' }), NOW).now.t, 'Le Journal');
  assert.equal(guide.nowAndNext(entry('Something', { tvgName: 'M6' }), NOW).now.t, 'Kaamelott & co');
  assert.equal(guide.nowAndNext(entry('Unknown'), NOW), null);
  // An hour behind: the programme of an hour ago, shown at its moved time.
  var shifted = guide.nowAndNext(entry('M6', { guideShiftMin: 60 }), NOW);
  assert.equal(shifted.now.t, 'Kaamelott & co');
  assert.equal(shifted.now.s, Date.UTC(2027, 2, 12, 20, 0));
  // Past the guide's last programme: neither.
  assert.equal(guide.nowAndNext(PLAYLIST[0], NOW + 30 * 3600000), null);
  // Covers: the playlist's channels yes; a channel gained since, no.
  assert.equal(guide.covers(PLAYLIST), true);
  assert.equal(guide.covers(PLAYLIST.concat([entry('New channel')])), false);
  assert.equal(x.EMPTY_GUIDE.nowAndNext(PLAYLIST[0], NOW), null);
});

test('a large guide: thousands of channels read in pieces, only the wanted ones kept', function () {
  var parts = ['<tv>'];
  for (var c = 0; c < 2000; c++) parts.push('<channel id="c' + c + '.tv"><display-name>Channel ' + c + '</display-name></channel>');
  for (c = 0; c < 2000; c++) {
    for (var h = 0; h < 24; h++) {
      parts.push('<programme start="' + t(h, 0) + '" stop="' + t(h, 59) + '" channel="c' + c + '.tv"><title>Show ' + h + '</title><desc>' + new Array(20).join('words ') + '</desc></programme>');
    }
  }
  parts.push('</tv>');
  var text = parts.join('\n');
  var wanted = x.wantedKeys([entry('Channel 7'), entry('X', { tvgId: 'c1999.tv' })]);
  var reader = new x.XmltvReader(wanted, FROM, TO, 'fr');
  for (var i = 0; i < text.length; i += 65536) reader.feed(text.substring(i, i + 65536));
  var r = reader.end();
  assert.equal(r.brokenOff, false);
  assert.equal(r.channels.length, 2);
  // 17:00 to 23:59: the programmes ending after now − 3 h.
  r.channels.forEach(function (ch) { assert.equal(ch.programmes.length, 7); });
});
