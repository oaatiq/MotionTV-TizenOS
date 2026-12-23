// The programme guide saved on the TV, so that Now and Next are there soon after a restart instead of
// after a download (Android's guide_cache.json). One is kept: that of the playlist in use. It is written
// and read back a piece at a time, each piece waiting for a channel that is starting (quiet.ts): a large
// guide, 80 000 programmes, would otherwise hold the page's one thread for a good part of a second. Its
// links are not written: they can hold the provider's user name and password, so a hash stands for them.

import { GuideChannel, KeySet, Programme } from '../core/xmltv';
import { sha1Hex } from '../core/sha1';
import { tvStore } from './keyStore';
import { quiet } from './quiet';

/** Programmes in one piece. */
var PIECE = 4000;

export interface GuideToSave {
  channels: GuideChannel[];
  at: number;
  sources: string[];
  playlistId: string | null;
  wanted: KeySet;
  /** It was cut at what is kept (Guide.truncated). */
  truncated: boolean;
}

export interface SavedGuide {
  channels: GuideChannel[];
  at: number;
  /** It was cut down for the channels asked for now, and leaves none of them out. */
  covers: boolean;
  truncated: boolean;
}

function sourcesKey(sources: string[]): string {
  return sha1Hex(sources.join('\n'));
}

/** Two numbers that tell one set of keys from another, whatever their order. */
function keysMark(wanted: KeySet): string {
  var sum = 0;
  var count = 0;
  for (var k in wanted) {
    var h = 5381;
    for (var i = 0; i < k.length; i++) h = (h * 33 + k.charCodeAt(i)) % 4294967296;
    sum = (sum + h) % 9007199254740991;
    count++;
  }
  return count + ':' + sum;
}

/** Only the last one asked for is written to its end. */
var saving = 0;

export function save(g: GuideToSave): Promise<void> {
  var mine = ++saving;
  var prefix = 'guide.' + Date.now() + '.';
  var pieces: GuideChannel[][] = [[]];
  var count = 0;
  for (var i = 0; i < g.channels.length; i++) {
    if (count >= PIECE) {
      pieces.push([]);
      count = 0;
    }
    pieces[pieces.length - 1].push(g.channels[i]);
    count += g.channels[i].programmes.length;
  }
  var at = 0;
  function next(): Promise<boolean> {
    if (mine !== saving) return Promise.resolve(false);
    if (at >= pieces.length) return Promise.resolve(true);
    return quiet().then(function () { return tvStore.put(prefix + at, pieces[at]); }).then(function (ok): any {
      at++;
      return ok ? next() : false;
    });
  }
  return next().then(function (ok): any {
    // Not whole: the one saved before stays.
    if (!ok) return tvStore.remove(prefix);
    return tvStore.put('guide', {
      at: g.at, prefix: prefix, pieces: pieces.length, sources: sourcesKey(g.sources), playlistId: g.playlistId, keys: keysMark(g.wanted),
      truncated: g.truncated
    }).then(function (written) { return written ? tvStore.remove('guide.', prefix) : tvStore.remove(prefix); });
  });
}

/** The guide saved for [playlistId] and [sources], its programmes that ended before [fromMs] left out; null for none. */
export function read(playlistId: string | null, sources: string[], wanted: KeySet, fromMs: number): Promise<SavedGuide | null> {
  return tvStore.get('guide').then(function (head): any {
    if (!head || head.playlistId !== playlistId || head.sources !== sourcesKey(sources)) return null;
    var channels: GuideChannel[] = [];
    var at = 0;
    function next(): Promise<SavedGuide | null> {
      if (at >= head.pieces) return Promise.resolve(channels.length ? { channels: channels, at: head.at, covers: head.keys === keysMark(wanted), truncated: head.truncated === true } : null);
      return quiet().then(function () { return tvStore.get(head.prefix + at); }).then(function (piece): any {
        if (!piece) return null;
        at++;
        for (var i = 0; i < piece.length; i++) {
          var current = piece[i].programmes.filter(function (p: Programme) { return p.e > fromMs; });
          if (current.length) channels.push({ keys: piece[i].keys, programmes: current });
        }
        return next();
      });
    }
    return next();
  });
}
