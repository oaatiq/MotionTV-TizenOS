// Gzip unpacking for programme guides sent as .xml.gz (Android: GZIPInputStream after the 1f 8b
// check in GuideRepository.unpacked): checked against Node's zlib on stored, fixed and dynamic blocks.
'use strict';
var test = require('node:test');
var assert = require('node:assert/strict');
var zlib = require('zlib');
var inflate = require('../build/core/inflate');

function bytes(buffer) {
  return new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.length);
}

function sameBytes(a, b, what) {
  assert.equal(a.length, b.length, what + ': length');
  for (var i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) assert.fail(what + ': byte ' + i + ' differs');
  }
}

function guideText(n) {
  var parts = ['<?xml version="1.0" encoding="UTF-8"?>\n<tv>\n'];
  for (var i = 0; i < n; i++) {
    parts.push('  <programme start="20271215' + (100000 + i % 90000) + ' +0100" stop="20271215' + (110000 + i % 90000) +
      ' +0100" channel="ch' + (i % 97) + '.example"><title lang="fr">Émission n°' + i + ' – « spécial » 📺</title></programme>\n');
  }
  parts.push('</tv>\n');
  return parts.join('');
}

test('gzip at every level, as zlib packs it, unpacks to the same bytes', function () {
  var text = Buffer.from(guideText(3000), 'utf8');
  [0, 1, 6, 9].forEach(function (level) {
    var packed = bytes(zlib.gzipSync(text, { level: level }));
    assert.ok(inflate.isGzip(packed));
    sameBytes(inflate.gunzip(packed, 50 * 1024 * 1024), bytes(text), 'level ' + level);
  });
});

test('fixed Huffman blocks (short input), raw deflate, and the Huffman-only and RLE strategies', function () {
  var short = Buffer.from('<tv><channel id="a"/></tv>', 'utf8');
  sameBytes(inflate.gunzip(bytes(zlib.gzipSync(short)), 1000), bytes(short), 'short');
  var text = Buffer.from(guideText(500), 'utf8');
  sameBytes(inflate.inflateRaw(bytes(zlib.deflateRawSync(text)), 10 * 1024 * 1024), bytes(text), 'raw');
  [zlib.constants.Z_HUFFMAN_ONLY, zlib.constants.Z_RLE, zlib.constants.Z_FIXED].forEach(function (strategy) {
    var packed = bytes(zlib.gzipSync(text, { strategy: strategy }));
    sameBytes(inflate.gunzip(packed, 10 * 1024 * 1024), bytes(text), 'strategy ' + strategy);
  });
});

test('random bytes (little to repeat) and long runs (distances far back) unpack the same', function () {
  var random = Buffer.alloc(200000);
  var seed = 12345;
  for (var i = 0; i < random.length; i++) {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    random[i] = seed >> 16;
  }
  sameBytes(inflate.gunzip(bytes(zlib.gzipSync(random)), 1024 * 1024), bytes(random), 'random');
  var runs = Buffer.alloc(300000, 'a');
  for (i = 0; i < runs.length; i += 40000) runs.write('<programme channel="x">', i);
  sameBytes(inflate.gunzip(bytes(zlib.gzipSync(runs)), 1024 * 1024), bytes(runs), 'runs');
});

test('two gzip members one after the other are read as one file, as GZIPInputStream does', function () {
  var a = Buffer.from('<tv><programme channel="a">', 'utf8');
  var b = Buffer.from('<title>One</title></programme></tv>', 'utf8');
  var both = Buffer.concat([zlib.gzipSync(a), zlib.gzipSync(b)]);
  assert.equal(inflate.utf8Text(inflate.gunzip(bytes(both), 1000)), '<tv><programme channel="a"><title>One</title></programme></tv>');
});

test('a guide that unpacks to more than allowed stops there, with the too-large error', function () {
  var text = Buffer.from(guideText(3000), 'utf8');
  var packed = bytes(zlib.gzipSync(text));
  var error = null;
  try {
    inflate.gunzip(packed, 100000);
  } catch (e) {
    error = e;
  }
  assert.ok(error && inflate.isTooLarge(error), 'too large');
  assert.equal(inflate.isTooLarge(new Error('other')), false);
});

test('damaged or cut-short data is an error, not a hang', function () {
  var packed = bytes(zlib.gzipSync(Buffer.from(guideText(200), 'utf8')));
  assert.throws(function () { inflate.gunzip(packed.subarray(0, packed.length >> 1), 10 * 1024 * 1024); });
  assert.throws(function () { inflate.gunzip(new Uint8Array([0x3c, 0x74, 0x76, 0x3e]), 1000); });
  assert.equal(inflate.isGzip(new Uint8Array([0x3c, 0x74, 0x76])), false);
});

test('UTF-8 text: two-, three- and four-byte characters, and a bad byte read as U+FFFD', function () {
  var text = 'Émission – « spécial » 📺 末';
  assert.equal(inflate.utf8Text(bytes(Buffer.from(text, 'utf8'))), text);
  assert.equal(inflate.utf8Text(new Uint8Array([0x41, 0xff, 0x42, 0xc3])), 'A�B�');
  var long = guideText(400);
  assert.equal(inflate.utf8Text(bytes(Buffer.from(long, 'utf8'))), long);
});

test('unpacked as it arrives, in pieces of any size, with the same bytes as at once', function () {
  var text = Buffer.from(guideText(4000), 'utf8');
  var packed = bytes(zlib.gzipSync(text));
  [1, 7, 1000, 4096, 65536].forEach(function (size) {
    var stream = new inflate.InflateStream(true, 50 * 1024 * 1024);
    var parts = [];
    for (var at = 0; at < packed.length; at += size) {
      stream.push(packed.subarray(at, at + size));
      for (var part = stream.pull(); part.length; part = stream.pull()) parts.push(Buffer.from(part));
    }
    stream.end();
    while (!stream.done()) parts.push(Buffer.from(stream.pull()));
    sameBytes(bytes(Buffer.concat(parts)), bytes(text), 'pieces of ' + size);
    assert.equal(stream.unpacked(), text.length);
  });
});

test('text from pieces: a character cut in two waits for its other half; windows-1252 when set', function () {
  var text = 'Émission – « spécial » 📺 末 ok';
  var data = bytes(Buffer.from(text, 'utf8'));
  for (var cut = 1; cut < data.length; cut++) {
    var t = new inflate.TextStream();
    assert.equal(t.text(data.subarray(0, cut), false) + t.text(data.subarray(cut), true), text, 'cut at ' + cut);
  }
  var latin = new inflate.TextStream();
  latin.latin1 = true;
  assert.equal(latin.text(new Uint8Array([0x4d, 0xe9, 0x74, 0xe9, 0x6f, 0x20, 0x80, 0x93]), true), 'Météo €“');
});
