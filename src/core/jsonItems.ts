// The items of a JSON list one at a time, as its text arrives: a provider's whole list of films runs to
// tens of megabytes, which JSON.parse would take in one go, the text and every object in memory at once
// and the page's thread held for a second or more. Here each item is cut out of the text and parsed on
// its own, so that whoever reads can stop between two of them (Android's decodeToSequence, forEachEntry).
//
// A list may come as an array, or as an object of its items (a panel whose PHP turned it into one).

export interface JsonItem {
  /** Its key, in an object; null in an array. */
  key: string | null;
  value: any;
}

/** Characters of one item past this: not a list of films. */
var MAX_ITEM = 4 * 1024 * 1024;
/** What has been read is cut off the text kept once there is this much of it. */
var CUT_AT = 256 * 1024;

export class JsonItems {
  /** 'none' until the first character that is not a space. */
  kind: 'none' | 'array' | 'object' | 'bad' = 'none';
  /** The list has ended with its bracket. */
  closed = false;
  private buf = '';
  private at = 0;
  private scan = 0;
  private depth = 0;
  private quoted = false;
  private escaped = false;
  private key: string | null = null;

  push(text: string): void {
    if (this.at > CUT_AT) {
      this.buf = this.buf.substring(this.at);
      this.scan -= this.at;
      this.at = 0;
    }
    this.buf += text;
  }

  /** The next item, or null: none until more text comes, or at the end. */
  next(): JsonItem | null {
    while (!this.closed && this.kind !== 'bad') {
      if (this.scan === this.at && !this.toStart()) return null;
      if (this.closed || (this.kind as string) === 'bad') return null;
      var end = this.valueEnd();
      if (end < 0) {
        if (this.buf.length - this.at > MAX_ITEM) this.kind = 'bad';
        return null;
      }
      var value: any;
      try {
        value = JSON.parse(this.buf.substring(this.at, end));
      } catch (e) {
        this.kind = 'bad';
        return null;
      }
      this.at = this.scan = end;
      if (this.kind === 'object' && this.key === null) {
        // The value just read is a key: its item follows the colon.
        if (typeof value !== 'string') { this.kind = 'bad'; return null; }
        this.key = value;
        continue;
      }
      var item: JsonItem = { key: this.key, value: value };
      this.key = null;
      return item;
    }
    return null;
  }

  /** Past spaces, commas and colons to where a value starts; false when the text ends first. */
  private toStart(): boolean {
    var s = this.buf;
    var i = this.at;
    for (; i < s.length; i++) {
      var c = s.charCodeAt(i);
      if (c === 0x20 || c === 0x0a || c === 0x0d || c === 0x09 || c === 0xfeff) continue;
      if (this.kind === 'none') {
        this.kind = c === 0x5b ? 'array' : c === 0x7b ? 'object' : 'bad';
        if ((this.kind as string) === 'bad') return true;
        continue;
      }
      if (c === 0x2c || c === 0x3a) continue;
      if (c === 0x5d || c === 0x7d) {
        this.closed = true;
        this.at = this.scan = i + 1;
        return true;
      }
      break;
    }
    this.at = this.scan = i;
    this.depth = 0;
    this.quoted = this.escaped = false;
    return i < s.length;
  }

  /** Where the value from [at] ends (its first character past it), or -1 when it goes on. */
  private valueEnd(): number {
    var s = this.buf;
    var i = this.scan;
    for (; i < s.length; i++) {
      var c = s.charCodeAt(i);
      if (this.quoted) {
        if (this.escaped) this.escaped = false;
        else if (c === 0x5c) this.escaped = true;
        else if (c === 0x22) {
          this.quoted = false;
          if (this.depth === 0) return i + 1;
        }
      } else if (c === 0x22) {
        this.quoted = true;
      } else if (c === 0x7b || c === 0x5b) {
        this.depth++;
      } else if (c === 0x7d || c === 0x5d) {
        // The end of a number, true, false or null: the list's own bracket.
        if (this.depth === 0) return i;
        this.depth--;
        if (this.depth === 0) return i + 1;
      } else if (this.depth === 0 && (c === 0x2c || c === 0x3a)) {
        return i;
      }
    }
    this.scan = i;
    return -1;
  }
}
