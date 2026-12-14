// Port of FluxTV's M3uParser (app/src/main/java/com/fluxtv/app/data/m3u/M3uParser.kt): the same
// rules, so that a playlist gives the same channels, names and groups on the TV as on Android.
// It never throws on bad input: a malformed entry is skipped, so one bad line cannot make the whole
// playlist unusable.

export interface M3uEntry {
  name: string;
  url: string;
  logo: string | null;
  group: string | null;
  tvgId: string | null;
  tvgChno: number | null;
  userAgent: string | null;
  referer: string | null;
  /** The name the entry's identity is worked out from, when it differs from [name] (its last comma). */
  idName: string | null;
  /** The entry's tvg-name, when it differs from [name]. */
  tvgName: string | null;
  /** tvg-shift, in minutes; null for none. */
  guideShiftMin: number | null;
}

export interface M3uPlaylist {
  entries: M3uEntry[];
  /** The programme guides the #EXTM3U line names (url-tvg, x-tvg-url, tvg-url), in order. */
  guideUrls: string[];
}

var ATTR = /([A-Za-z0-9_-]+)="(.*?)"/g;
var GUIDE_ATTRIBUTES = ['url-tvg', 'x-tvg-url', 'tvg-url'];
var DECIMAL = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/;

function isBlank(s: string | null | undefined): boolean {
  return s === null || s === undefined || s.replace(/\s+/g, '') === '';
}

function ifBlankNull(s: string | undefined): string | null {
  return s === undefined || isBlank(s) ? null : s;
}

function startsWithIgnoreCase(line: string, prefix: string): boolean {
  return line.substring(0, prefix.length).toUpperCase() === prefix;
}

function attributes(line: string, from: number): string[][] {
  var found: string[][] = [];
  ATTR.lastIndex = from;
  var m: RegExpExecArray | null;
  while ((m = ATTR.exec(line)) !== null) found.push([m[1], m[2]]);
  return found;
}

/** A tvg-shift in hours ("+1", "-2", "1.5", "1,5") as minutes; null for none or nonsense. */
export function shiftMinutes(value: string | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  var text = value.trim();
  if (text.charAt(0) === '+') text = text.substring(1);
  text = text.replace(/,/g, '.');
  if (!DECIMAL.test(text)) return null;
  var hours = Number(text);
  if (isNaN(hours) || hours < -24 || hours > 24) return null;
  var minutes = Math.round(hours * 60);
  return minutes === 0 ? null : minutes;
}

function toIntOrNull(text: string): number | null {
  if (!/^[+-]?\d+$/.test(text)) return null;
  var n = Number(text);
  return n >= -2147483648 && n <= 2147483647 ? n : null;
}

/**
 * Where an #EXTINF line's title starts: the first comma outside a quoted attribute value. Values and
 * titles can both hold commas (group-title="News, World", "Sport 1, HD"). Should attributes follow
 * that comma, the last comma is taken, as FluxTV always did.
 */
function titleComma(line: string): number {
  var quoted = false;
  for (var i = 0; i < line.length; i++) {
    var c = line.charAt(i);
    if (c === '"') quoted = !quoted;
    else if (c === ',' && !quoted) return attributes(line, i + 1).length === 0 ? i : line.lastIndexOf(',');
  }
  return line.lastIndexOf(',');
}

function titleAt(line: string, comma: number): string | null {
  if (comma < 0) return null;
  var title = line.substring(comma + 1).trim();
  return isBlank(title) ? null : title;
}

/**
 * Reads a playlist line by line; lines end at \n, \r or \r\n. [keep] decides which entries are kept;
 * [onEntry] hears of every entry, kept or not. It can stop after a time budget and carry on later
 * (read), so that a playlist of tens of thousands of channels never holds the screen for long.
 */
export class M3uReader {
  private out: M3uEntry[] = [];
  private guideUrls: string[] = [];
  private name: string | null = null;
  private idName: string | null = null;
  private logo: string | null = null;
  private group: string | null = null;
  private tvgId: string | null = null;
  private tvgChno: number | null = null;
  private userAgent: string | null = null;
  private referer: string | null = null;
  private tvgName: string | null = null;
  private shift: number | null = null;
  private playlistShift: number | null = null;
  private first = true;
  private pos = 0;

  constructor(
    private text: string,
    private keep?: (entry: M3uEntry) => boolean,
    private onEntry?: (entry: M3uEntry) => void
  ) {}

  /** How far through the text, from 0 to 1. */
  progress(): number {
    return this.text.length ? Math.min(1, this.pos / this.text.length) : 1;
  }

  /**
   * Reads on until the text ends or, when [clock] is given, until [budgetMs] has passed on it (looked
   * at every 200 lines). True once the whole text is read.
   */
  read(budgetMs?: number, clock?: () => number): boolean {
    var text = this.text;
    var length = text.length;
    var until = clock && budgetMs !== undefined ? clock() + budgetMs : null;
    var lines = 0;
    while (this.pos < length) {
      if (until !== null && ++lines % 200 === 0 && clock!() >= until) return false;
      var pos = this.pos;
      var end = pos;
      while (end < length) {
        var ch = text.charCodeAt(end);
        if (ch === 10 || ch === 13) break;
        end++;
      }
      var line = text.substring(pos, end).trim();
      this.pos = end + (text.charCodeAt(end) === 13 && text.charCodeAt(end + 1) === 10 ? 2 : 1);
      if (this.first) {
        if (line.charAt(0) === '﻿') line = line.substring(1).trim();
        this.first = false;
      }
      if (line === '') continue;
      try {
        this.line(line);
      } catch (e) {
        this.reset();
      }
    }
    return true;
  }

  result(): M3uPlaylist {
    return { entries: this.out, guideUrls: this.guideUrls };
  }

  private reset(): void {
    this.name = null; this.idName = null; this.logo = null; this.group = null; this.tvgId = null;
    this.tvgChno = null; this.userAgent = null; this.referer = null; this.tvgName = null; this.shift = null;
  }

  private line(line: string): void {
    if (startsWithIgnoreCase(line, '#EXTM3U')) {
      var playlistAttrs = attributes(line, 0);
      for (var a = 0; a < playlistAttrs.length; a++) {
        var key = playlistAttrs[a][0].toLowerCase();
        if (key === 'tvg-shift') this.playlistShift = shiftMinutes(playlistAttrs[a][1]);
        if (GUIDE_ATTRIBUTES.indexOf(key) < 0) continue;
        var urls = playlistAttrs[a][1].split(',');
        for (var u = 0; u < urls.length; u++) {
          var clean = urls[u].trim();
          if (clean !== '' && this.guideUrls.indexOf(clean) < 0) this.guideUrls.push(clean);
        }
      }
    } else if (startsWithIgnoreCase(line, '#EXTINF')) {
      var attrs: { [key: string]: string } = {};
      var found = attributes(line, 0);
      for (var f = 0; f < found.length; f++) attrs[found[f][0].toLowerCase()] = found[f][1];
      this.tvgId = ifBlankNull(attrs['tvg-id']);
      this.logo = ifBlankNull(attrs['tvg-logo']);
      this.group = ifBlankNull(attrs['group-title']);
      this.tvgChno = attrs['tvg-chno'] === undefined ? null : toIntOrNull(attrs['tvg-chno'].trim());
      this.tvgName = attrs['tvg-name'] === undefined || isBlank(attrs['tvg-name']) ? null : attrs['tvg-name'].trim();
      this.shift = shiftMinutes(attrs['tvg-shift']);
      this.name = titleAt(line, titleComma(line));
      if (this.name === null) this.name = this.tvgName;
      this.idName = titleAt(line, line.lastIndexOf(','));
      if (this.idName === null) this.idName = this.tvgName;
    } else if (startsWithIgnoreCase(line, '#EXTGRP')) {
      var colon = line.indexOf(':');
      var grp = colon < 0 ? '' : line.substring(colon + 1).trim();
      if (grp !== '') this.group = grp;
    } else if (startsWithIgnoreCase(line, '#EXTVLCOPT')) {
      var colonAt = line.indexOf(':');
      var option = colonAt < 0 ? '' : line.substring(colonAt + 1);
      var eq = option.indexOf('=');
      var optName = (eq < 0 ? option : option.substring(0, eq)).trim().toLowerCase();
      var optValue = eq < 0 ? '' : option.substring(eq + 1).trim();
      if (optName === 'http-user-agent') this.userAgent = ifBlankNull(optValue);
      else if (optName === 'http-referrer' || optName === 'http-referer') this.referer = ifBlankNull(optValue);
    } else if (line.charAt(0) === '#') {
      // #KODIPROP and other directives are ignored.
    } else {
      var url = line;
      var name = this.name;
      var idName = this.idName;
      var entryName = name !== null && !isBlank(name) ? name : url;
      var entryIdName = idName !== null && !isBlank(idName) ? idName : url;
      var entry: M3uEntry = {
        name: entryName,
        url: url,
        logo: this.logo,
        group: this.group,
        tvgId: this.tvgId,
        tvgChno: this.tvgChno,
        userAgent: this.userAgent,
        referer: this.referer,
        idName: entryIdName !== entryName ? entryIdName : null,
        tvgName: this.tvgName !== null && this.tvgName !== entryName ? this.tvgName : null,
        guideShiftMin: this.shift !== null ? this.shift : this.playlistShift
      };
      if (!this.keep || this.keep(entry)) this.out.push(entry);
      this.reset();
      if (this.onEntry) this.onEntry(entry);
    }
  }
}

/** The whole of [text] at once (see M3uReader). */
export function parseM3u(
  text: string,
  keep?: (entry: M3uEntry) => boolean,
  onEntry?: (entry: M3uEntry) => void
): M3uPlaylist {
  var reader = new M3uReader(text, keep, onEntry);
  reader.read();
  return reader.result();
}

/**
 * [text] read in slices of about [sliceMs] on [clock], each started by [schedule] (a zero timeout on
 * the TV), so that key presses and drawing get their turn between slices. [onProgress] hears how far
 * it has got, from 0 to 1.
 */
export function parseM3uSliced(
  text: string,
  keep: ((entry: M3uEntry) => boolean) | undefined,
  sliceMs: number,
  clock: () => number,
  schedule: (next: () => void) => void,
  onProgress?: (fraction: number) => void
): Promise<M3uPlaylist> {
  var reader = new M3uReader(text, keep);
  return new Promise(function (resolve, reject) {
    function slice(): void {
      try {
        if (reader.read(sliceMs, clock)) {
          resolve(reader.result());
          return;
        }
        if (onProgress) onProgress(reader.progress());
        schedule(slice);
      } catch (e) {
        reject(e);
      }
    }
    slice();
  });
}
