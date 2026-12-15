// Gzip and raw DEFLATE (RFC 1952, RFC 1951), for programme guides sent as .xml.gz: Android unpacks
// them with GZIPInputStream; Chromium 47 on a 2017 TV has no DecompressionStream, so this does it.
// A plain port of the RFC's decoder: stored, fixed and dynamic Huffman blocks. [maxOutput] stops it
// early, so that a guide larger than the TV can hold is refused before it fills the memory.

// Not a subclass of Error: with ES5 output, instanceof does not see one.
export interface TooLarge extends Error {
  tooLarge: true;
}

function tooLarge(): TooLarge {
  var e = new Error('unpacked guide larger than allowed') as TooLarge;
  e.tooLarge = true;
  return e;
}

/** Whether [e] is the error inflateRaw and gunzip throw for output larger than allowed. */
export function isTooLarge(e: unknown): boolean {
  return !!e && (e as TooLarge).tooLarge === true;
}

interface Huffman {
  /** How many codes there are of each length (0..15). */
  counts: Uint16Array;
  /** The symbols, in code order. */
  symbols: Uint16Array;
}

var LENGTH_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
var LENGTH_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
var DIST_BASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
var DIST_EXTRA = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
var CODE_LENGTH_ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

function build(lengths: number[] | Uint8Array, offset: number, n: number): Huffman {
  var counts = new Uint16Array(16);
  var symbols = new Uint16Array(n);
  for (var i = 0; i < n; i++) counts[lengths[offset + i]]++;
  counts[0] = 0;
  var offs = new Uint16Array(16);
  for (var len = 1; len < 16; len++) offs[len] = offs[len - 1] + counts[len - 1];
  for (i = 0; i < n; i++) {
    var l = lengths[offset + i];
    if (l) symbols[offs[l]++] = i;
  }
  return { counts: counts, symbols: symbols };
}

var fixedLiteral: Huffman | null = null;
var fixedDistance: Huffman | null = null;

function fixedTables(): void {
  if (fixedLiteral) return;
  var lengths = new Uint8Array(288);
  for (var i = 0; i < 144; i++) lengths[i] = 8;
  for (; i < 256; i++) lengths[i] = 9;
  for (; i < 280; i++) lengths[i] = 7;
  for (; i < 288; i++) lengths[i] = 8;
  fixedLiteral = build(lengths, 0, 288);
  var d = new Uint8Array(30);
  for (i = 0; i < 30; i++) d[i] = 5;
  fixedDistance = build(d, 0, 30);
}

class Inflater {
  private pos: number;
  private bitBuf = 0;
  private bitCount = 0;
  private out: Uint8Array;
  private outLen = 0;

  constructor(private src: Uint8Array, start: number, private maxOutput: number) {
    this.pos = start;
    this.out = new Uint8Array(Math.min(maxOutput, Math.max(1024, src.length * 4)));
  }

  private bits(n: number): number {
    while (this.bitCount < n) {
      if (this.pos >= this.src.length) throw new Error('unexpected end of compressed data');
      this.bitBuf |= this.src[this.pos++] << this.bitCount;
      this.bitCount += 8;
    }
    var v = this.bitBuf & ((1 << n) - 1);
    this.bitBuf >>>= n;
    this.bitCount -= n;
    return v;
  }

  private ensure(more: number): void {
    var need = this.outLen + more;
    if (need > this.maxOutput) throw tooLarge();
    if (need <= this.out.length) return;
    var size = this.out.length;
    while (size < need) size *= 2;
    var grown = new Uint8Array(Math.min(size, this.maxOutput));
    grown.set(this.out.subarray(0, this.outLen));
    this.out = grown;
  }

  private decode(h: Huffman): number {
    var code = 0;
    var first = 0;
    var index = 0;
    for (var len = 1; len < 16; len++) {
      code |= this.bits(1);
      var count = h.counts[len];
      if (code - count < first) return h.symbols[index + (code - first)];
      index += count;
      first += count;
      first <<= 1;
      code <<= 1;
    }
    throw new Error('bad Huffman code');
  }

  run(): number {
    var last = 0;
    while (!last) {
      last = this.bits(1);
      var type = this.bits(2);
      if (type === 0) this.stored();
      else if (type === 1) {
        fixedTables();
        this.codes(fixedLiteral as Huffman, fixedDistance as Huffman);
      } else if (type === 2) this.dynamic();
      else throw new Error('bad block type');
    }
    // What follows the last block starts on a byte.
    this.bitBuf = 0;
    this.bitCount = 0;
    return this.pos;
  }

  result(): Uint8Array {
    return this.out.subarray(0, this.outLen);
  }

  private stored(): void {
    this.bitBuf = 0;
    this.bitCount = 0;
    if (this.pos + 4 > this.src.length) throw new Error('unexpected end of compressed data');
    var len = this.src[this.pos] | (this.src[this.pos + 1] << 8);
    var nlen = this.src[this.pos + 2] | (this.src[this.pos + 3] << 8);
    if (len !== (~nlen & 0xffff)) throw new Error('bad stored block');
    this.pos += 4;
    if (this.pos + len > this.src.length) throw new Error('unexpected end of compressed data');
    this.ensure(len);
    this.out.set(this.src.subarray(this.pos, this.pos + len), this.outLen);
    this.outLen += len;
    this.pos += len;
  }

  private dynamic(): void {
    var nlen = this.bits(5) + 257;
    var ndist = this.bits(5) + 1;
    var ncode = this.bits(4) + 4;
    if (nlen > 286 || ndist > 30) throw new Error('bad counts');
    var lengths = new Uint8Array(320);
    for (var i = 0; i < ncode; i++) lengths[CODE_LENGTH_ORDER[i]] = this.bits(3);
    for (; i < 19; i++) lengths[CODE_LENGTH_ORDER[i]] = 0;
    var lencode = build(lengths, 0, 19);
    var index = 0;
    while (index < nlen + ndist) {
      var symbol = this.decode(lencode);
      if (symbol < 16) {
        lengths[index++] = symbol;
      } else {
        var len = 0;
        var repeat: number;
        if (symbol === 16) {
          if (index === 0) throw new Error('repeat with no length');
          len = lengths[index - 1];
          repeat = 3 + this.bits(2);
        } else if (symbol === 17) {
          repeat = 3 + this.bits(3);
        } else {
          repeat = 11 + this.bits(7);
        }
        if (index + repeat > nlen + ndist) throw new Error('too many lengths');
        while (repeat--) lengths[index++] = len;
      }
    }
    if (lengths[256] === 0) throw new Error('no end-of-block code');
    this.codes(build(lengths, 0, nlen), build(lengths, nlen, ndist));
  }

  private codes(lit: Huffman, dist: Huffman): void {
    for (;;) {
      var symbol = this.decode(lit);
      if (symbol < 256) {
        this.ensure(1);
        this.out[this.outLen++] = symbol;
      } else if (symbol === 256) {
        return;
      } else {
        symbol -= 257;
        if (symbol >= 29) throw new Error('bad length symbol');
        var len = LENGTH_BASE[symbol] + this.bits(LENGTH_EXTRA[symbol]);
        var ds = this.decode(dist);
        if (ds >= 30) throw new Error('bad distance symbol');
        var d = DIST_BASE[ds] + this.bits(DIST_EXTRA[ds]);
        if (d > this.outLen) throw new Error('distance too far back');
        this.ensure(len);
        var from = this.outLen - d;
        for (var k = 0; k < len; k++) this.out[this.outLen++] = this.out[from + k];
      }
    }
  }
}

/** Whether [bytes] start as a gzip file does (1f 8b), as Android's unpacked() looks. */
export function isGzip(bytes: Uint8Array): boolean {
  return bytes.length > 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
}

/** Raw DEFLATE data, unpacked; [maxOutput] bytes at most, else a TooLarge error. */
export function inflateRaw(data: Uint8Array, maxOutput: number): Uint8Array {
  var inflater = new Inflater(data, 0, maxOutput);
  inflater.run();
  return inflater.result();
}

/**
 * A gzip file unpacked: each of its members, one after the other, as GZIPInputStream reads them.
 * [maxOutput] bytes at most, else a TooLarge error.
 */
export function gunzip(data: Uint8Array, maxOutput: number): Uint8Array {
  var parts: Uint8Array[] = [];
  var total = 0;
  var pos = 0;
  while (pos + 10 <= data.length && data[pos] === 0x1f && data[pos + 1] === 0x8b) {
    if (data[pos + 2] !== 8) throw new Error('not deflate');
    var flags = data[pos + 3];
    pos += 10;
    if (flags & 4) pos += 2 + (data[pos] | (data[pos + 1] << 8));
    if (flags & 8) { while (pos < data.length && data[pos] !== 0) pos++; pos++; }
    if (flags & 16) { while (pos < data.length && data[pos] !== 0) pos++; pos++; }
    if (flags & 2) pos += 2;
    var inflater = new Inflater(data, pos, maxOutput - total);
    pos = inflater.run() + 8; // the CRC and size that follow are not checked: XML that breaks shows itself
    var part = inflater.result();
    parts.push(part);
    total += part.length;
  }
  if (!parts.length) throw new Error('not gzip');
  if (parts.length === 1) return parts[0];
  var all = new Uint8Array(total);
  var at = 0;
  for (var i = 0; i < parts.length; i++) {
    all.set(parts[i], at);
    at += parts[i].length;
  }
  return all;
}

/** UTF-8 bytes as text, a bad sequence read as U+FFFD (as a decoder that does not stop). */
export function utf8Text(bytes: Uint8Array): string {
  var out: string[] = [];
  var chunk: number[] = [];
  var i = 0;
  var n = bytes.length;
  while (i < n) {
    var b = bytes[i++];
    var cp: number;
    if (b < 0x80) cp = b;
    else if (b >= 0xc2 && b < 0xe0 && i < n && (bytes[i] & 0xc0) === 0x80) cp = ((b & 0x1f) << 6) | (bytes[i++] & 0x3f);
    else if (b >= 0xe0 && b < 0xf0 && i + 1 < n && (bytes[i] & 0xc0) === 0x80 && (bytes[i + 1] & 0xc0) === 0x80) {
      cp = ((b & 0x0f) << 12) | ((bytes[i] & 0x3f) << 6) | (bytes[i + 1] & 0x3f);
      i += 2;
      if (cp < 0x800 || (cp >= 0xd800 && cp <= 0xdfff)) cp = 0xfffd;
    } else if (b >= 0xf0 && b < 0xf5 && i + 2 < n && (bytes[i] & 0xc0) === 0x80 && (bytes[i + 1] & 0xc0) === 0x80 && (bytes[i + 2] & 0xc0) === 0x80) {
      cp = ((b & 0x07) << 18) | ((bytes[i] & 0x3f) << 12) | ((bytes[i + 1] & 0x3f) << 6) | (bytes[i + 2] & 0x3f);
      i += 3;
      if (cp < 0x10000 || cp > 0x10ffff) cp = 0xfffd;
    } else cp = 0xfffd;
    if (cp >= 0x10000) {
      cp -= 0x10000;
      chunk.push(0xd800 + (cp >> 10), 0xdc00 + (cp & 0x3ff));
    } else chunk.push(cp);
    if (chunk.length >= 8192) {
      out.push(String.fromCharCode.apply(null, chunk));
      chunk = [];
    }
  }
  if (chunk.length) out.push(String.fromCharCode.apply(null, chunk));
  return out.join('');
}
