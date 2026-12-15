// Gzip and raw DEFLATE (RFC 1952, RFC 1951), for programme guides sent as .xml.gz: Android unpacks
// them with GZIPInputStream; Chromium 47 on a 2017 TV has no DecompressionStream, so this does it.
//
// It unpacks as the guide arrives, a piece at a time: what goes in is dropped once read, and what
// comes out is handed over in chunks, keeping only the last 32 KB that DEFLATE can refer back to. A
// guide of hundreds of megabytes is never in memory whole, packed or unpacked. [maxOutput] stops it
// at a size, so that a guide larger than the TV can read in time is refused.
//
// The decoder is a plain port of the RFC's: stored, fixed and dynamic Huffman blocks.

// Not a subclass of Error: with ES5 output, instanceof does not see one.
export interface TooLarge extends Error {
  tooLarge: true;
}

function tooLarge(): TooLarge {
  var e = new Error('unpacked guide larger than allowed') as TooLarge;
  e.tooLarge = true;
  return e;
}

/** Whether [e] is the error the unpacking throws for output larger than allowed. */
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

function build(lengths: Uint8Array, offset: number, n: number): Huffman {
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

/** How far back DEFLATE can refer. */
var WINDOW = 32768;
/** The most one chunk handed over holds. */
var CHUNK = 65536;
/**
 * Input kept unread until the guide has ended: more than any one block header or symbol takes, so
 * that the decoder never runs out part-way through one while more is on its way.
 */
var MARGIN = 1024;

var GZIP_HEADER = 0;
var BLOCK = 1;
var STORED = 2;
var CODES = 3;
var TRAILER = 4;
var DONE = 5;

/**
 * Unpacks gzip ([gzip] true: each member in turn, as GZIPInputStream reads them) or raw DEFLATE.
 * [push] what arrives, [end] when nothing more will; [pull] hands over what is unpacked so far.
 */
export class InflateStream {
  private input = new Uint8Array(0);
  private pos = 0;
  private ended = false;
  private bitBuf = 0;
  private bitCount = 0;
  private out = new Uint8Array(WINDOW + CHUNK);
  private outLen = 0;
  private total = 0;
  private state: number;
  private storedLeft = 0;
  private lit: Huffman | null = null;
  private dist: Huffman | null = null;
  private last = false;
  private members = 0;

  constructor(private gzip: boolean, private maxOutput: number) {
    this.state = gzip ? GZIP_HEADER : BLOCK;
  }

  push(bytes: Uint8Array): void {
    if (!bytes.length) return;
    var left = this.input.length - this.pos;
    var joined = new Uint8Array(left + bytes.length);
    joined.set(this.input.subarray(this.pos), 0);
    joined.set(bytes, left);
    this.input = joined;
    this.pos = 0;
  }

  end(): void {
    this.ended = true;
  }

  /** Whether everything has been unpacked (the last member's end read). */
  done(): boolean {
    return this.state === DONE;
  }

  /** Bytes handed over so far. */
  unpacked(): number {
    return this.total;
  }

  /**
   * What has been unpacked since the last call, CHUNK bytes at most; an empty array when more input
   * is needed first, or once done. Throws on data that is not DEFLATE, or that ends early.
   */
  pull(): Uint8Array {
    if (this.outLen > WINDOW) {
      this.out.set(this.out.subarray(this.outLen - WINDOW, this.outLen), 0);
      this.outLen = WINDOW;
    }
    var from = this.outLen;
    var limit = this.out.length - 258;
    while (this.state !== DONE && this.outLen < limit) {
      if (!this.ended && this.state !== STORED && this.input.length - this.pos < MARGIN) break;
      if (this.state === GZIP_HEADER) {
        if (!this.header()) break;
      } else if (this.state === BLOCK) {
        this.block();
      } else if (this.state === STORED) {
        if (!this.stored(limit)) break;
      } else if (this.state === CODES) {
        this.codes(limit);
      } else if (this.state === TRAILER) {
        if (!this.trailer()) break;
      }
    }
    this.total += this.outLen - from;
    if (this.total > this.maxOutput) throw tooLarge();
    return this.out.slice(from, this.outLen);
  }

  private bits(n: number): number {
    while (this.bitCount < n) {
      if (this.pos >= this.input.length) throw new Error('unexpected end of compressed data');
      this.bitBuf |= this.input[this.pos++] << this.bitCount;
      this.bitCount += 8;
    }
    var v = this.bitBuf & ((1 << n) - 1);
    this.bitBuf >>>= n;
    this.bitCount -= n;
    return v;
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

  /** A gzip member's header; false when more input is needed to read it. */
  private header(): boolean {
    var d = this.input;
    var p = this.pos;
    if (d.length - p < 10) {
      if (!this.ended) return false;
      if (!this.members) throw new Error('not gzip');
      this.state = DONE;
      return true;
    }
    if (d[p] !== 0x1f || d[p + 1] !== 0x8b) {
      // What follows the last member is not another one: GZIPInputStream stops there too.
      if (!this.members) throw new Error('not gzip');
      this.state = DONE;
      return true;
    }
    if (d[p + 2] !== 8) throw new Error('not deflate');
    var flags = d[p + 3];
    p += 10;
    if (flags & 4) {
      if (p + 2 > d.length) return this.needMore();
      p += 2 + (d[p] | (d[p + 1] << 8));
    }
    if (flags & 8) {
      while (p < d.length && d[p] !== 0) p++;
      p++;
    }
    if (flags & 16) {
      while (p < d.length && d[p] !== 0) p++;
      p++;
    }
    if (flags & 2) p += 2;
    if (p > d.length) return this.needMore();
    this.pos = p;
    this.members++;
    this.bitBuf = 0;
    this.bitCount = 0;
    this.last = false;
    this.state = BLOCK;
    return true;
  }

  private needMore(): boolean {
    if (this.ended) throw new Error('unexpected end of compressed data');
    return false;
  }

  private block(): void {
    if (this.last) {
      // What follows the last block starts on a byte.
      this.bitBuf = 0;
      this.bitCount = 0;
      this.state = this.gzip ? TRAILER : DONE;
      return;
    }
    this.last = this.bits(1) === 1;
    var type = this.bits(2);
    if (type === 0) {
      this.bitBuf = 0;
      this.bitCount = 0;
      if (this.pos + 4 > this.input.length) throw new Error('unexpected end of compressed data');
      var d = this.input;
      var len = d[this.pos] | (d[this.pos + 1] << 8);
      var nlen = d[this.pos + 2] | (d[this.pos + 3] << 8);
      if (len !== (~nlen & 0xffff)) throw new Error('bad stored block');
      this.pos += 4;
      this.storedLeft = len;
      this.state = STORED;
    } else if (type === 1) {
      fixedTables();
      this.lit = fixedLiteral;
      this.dist = fixedDistance;
      this.state = CODES;
    } else if (type === 2) {
      this.dynamic();
      this.state = CODES;
    } else {
      throw new Error('bad block type');
    }
  }

  /** Copies what there is of a stored block; false when more input is needed. */
  private stored(limit: number): boolean {
    if (!this.storedLeft) {
      this.state = BLOCK;
      return true;
    }
    var available = this.input.length - this.pos;
    if (!available) return this.needMore();
    var n = Math.min(this.storedLeft, available, limit - this.outLen);
    this.out.set(this.input.subarray(this.pos, this.pos + n), this.outLen);
    this.outLen += n;
    this.pos += n;
    this.storedLeft -= n;
    if (!this.storedLeft) this.state = BLOCK;
    return true;
  }

  private dynamic(): void {
    var nlen = this.bits(5) + 257;
    var ndist = this.bits(5) + 1;
    var ncode = this.bits(4) + 4;
    if (nlen > 286 || ndist > 30) throw new Error('bad counts');
    var lengths = new Uint8Array(320);
    for (var i = 0; i < ncode; i++) lengths[CODE_LENGTH_ORDER[i]] = this.bits(3);
    var lencode = build(lengths, 0, 19);
    lengths = new Uint8Array(320);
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
    this.lit = build(lengths, 0, nlen);
    this.dist = build(lengths, nlen, ndist);
  }

  /** Decodes symbols until the block ends, the chunk is full, or input runs short. */
  private codes(limit: number): void {
    var lit = this.lit as Huffman;
    var dist = this.dist as Huffman;
    var out = this.out;
    while (this.outLen < limit) {
      if (!this.ended && this.input.length - this.pos < MARGIN) return;
      var symbol = this.decode(lit);
      if (symbol < 256) {
        out[this.outLen++] = symbol;
      } else if (symbol === 256) {
        this.state = BLOCK;
        return;
      } else {
        symbol -= 257;
        if (symbol >= 29) throw new Error('bad length symbol');
        var len = LENGTH_BASE[symbol] + this.bits(LENGTH_EXTRA[symbol]);
        var ds = this.decode(dist);
        if (ds >= 30) throw new Error('bad distance symbol');
        var d = DIST_BASE[ds] + this.bits(DIST_EXTRA[ds]);
        if (d > this.outLen) throw new Error('distance too far back');
        var at = this.outLen - d;
        for (var k = 0; k < len; k++) out[this.outLen++] = out[at + k];
      }
    }
  }

  /** A gzip member's CRC and size, which are not checked: XML that breaks shows itself. */
  private trailer(): boolean {
    if (this.input.length - this.pos < 8) {
      if (this.ended) throw new Error('unexpected end of compressed data');
      return false;
    }
    this.pos += 8;
    this.state = GZIP_HEADER;
    return true;
  }
}

/** Whether [bytes] start as a gzip file does (1f 8b), as Android's unpacked() looks. */
export function isGzip(bytes: Uint8Array): boolean {
  return bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
}

function whole(stream: InflateStream, data: Uint8Array): Uint8Array {
  stream.push(data);
  stream.end();
  var parts: Uint8Array[] = [];
  var total = 0;
  while (!stream.done()) {
    var part = stream.pull();
    if (!part.length && !stream.done()) throw new Error('unexpected end of compressed data');
    parts.push(part);
    total += part.length;
  }
  var all = new Uint8Array(total);
  var at = 0;
  for (var i = 0; i < parts.length; i++) {
    all.set(parts[i], at);
    at += parts[i].length;
  }
  return all;
}

/** A whole gzip file unpacked at once (tests, small files); [maxOutput] bytes at most. */
export function gunzip(data: Uint8Array, maxOutput: number): Uint8Array {
  return whole(new InflateStream(true, maxOutput), data);
}

/** Raw DEFLATE data unpacked at once; [maxOutput] bytes at most. */
export function inflateRaw(data: Uint8Array, maxOutput: number): Uint8Array {
  return whole(new InflateStream(false, maxOutput), data);
}

/**
 * Text from bytes that arrive in pieces: UTF-8 (a character cut in two between pieces waits for its
 * other half; a bad sequence reads as U+FFFD), or windows-1252 (ISO-8859-1's superset) once
 * [latin1] is set, for a guide whose XML declaration names one of those.
 */
export class TextStream {
  private carry: number[] = [];
  latin1 = false;

  /** The text of [bytes]; [last] when no more will follow. */
  text(bytes: Uint8Array, last: boolean): string {
    if (this.latin1) return latin1Text(bytes);
    var data = bytes;
    if (this.carry.length) {
      data = new Uint8Array(this.carry.length + bytes.length);
      data.set(this.carry, 0);
      data.set(bytes, this.carry.length);
      this.carry = [];
    }
    var end = data.length;
    if (!last) {
      // A sequence cut off at the end waits for the next piece.
      var back = 0;
      var i = end - 1;
      while (i >= 0 && back < 3 && (data[i] & 0xc0) === 0x80) {
        i--;
        back++;
      }
      if (i >= 0) {
        var b = data[i];
        var need = b >= 0xf0 && b < 0xf5 ? 4 : b >= 0xe0 && b < 0xf0 ? 3 : b >= 0xc2 && b < 0xe0 ? 2 : 1;
        if (need > 1 && end - i < need) {
          for (var k = i; k < end; k++) this.carry.push(data[k]);
          end = i;
        }
      }
    }
    return utf8Text(end === data.length ? data : data.subarray(0, end));
  }
}

/** windows-1252's characters for 80..9f; ISO-8859-1 has control codes there, which guides do not use. */
var CP1252 = [0x20ac, 0xfffd, 0x201a, 0x0192, 0x201e, 0x2026, 0x2020, 0x2021, 0x02c6, 0x2030, 0x0160, 0x2039, 0x0152, 0xfffd, 0x017d, 0xfffd,
  0xfffd, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2013, 0x2014, 0x02dc, 0x2122, 0x0161, 0x203a, 0x0153, 0xfffd, 0x017e, 0x0178];

function latin1Text(bytes: Uint8Array): string {
  var out: string[] = [];
  var chunk: number[] = [];
  for (var i = 0; i < bytes.length; i++) {
    var b = bytes[i];
    chunk.push(b >= 0x80 && b < 0xa0 ? CP1252[b - 0x80] : b);
    if (chunk.length >= 8192) {
      out.push(String.fromCharCode.apply(null, chunk));
      chunk = [];
    }
  }
  if (chunk.length) out.push(String.fromCharCode.apply(null, chunk));
  return out.join('');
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
