// Finding a channel by its name or its number, as Android MotionTV's channel list does
// (ui/easymode/ChannelSearch.kt): the name holds what is typed, case and accents ignored ("meteo"
// finds "Météo France"), or the number starts with it. The names are folded the first time someone
// searches ([prepare], when the search field takes the focus), then kept until the playlist changes.
//
// Where it cannot be the same: Android searches on a background thread and shows the last answer
// until the next one comes; a TV's browser has one thread, so each search is made at once, between
// two keys (a playlist of 25 000 channels is gone through in a few milliseconds once folded).

import { inRanges, MARKS, codePoints, fromCodePoint } from './chars';

/** For search: "Météo" and "meteo" alike (foldForSearch). */
export function foldForSearch(text: string): string {
  var plain = true;
  for (var i = 0; i < text.length && plain; i++) if (text.charCodeAt(i) >= 0x80) plain = false;
  if (plain) return text.toLowerCase();
  var normalize = (text as any).normalize;
  var cps = codePoints(typeof normalize === 'function' ? normalize.call(text, 'NFD') : text);
  var out = '';
  for (var k = 0; k < cps.length; k++) if (!inRanges(cps[k], MARKS)) out += fromCodePoint(cps[k]);
  return out.toLowerCase();
}

/** The channels of the playlist in use, ready to be searched (ChannelSearchIndex). */
export class ChannelSearchIndex {
  private folded: string[] | null = null;
  private numbers: string[] | null = null;

  constructor(private names: string[], private channelNumbers: number[]) {}

  /** Folds the names now, ahead of the first search. */
  prepare(): void {
    if (this.folded) return;
    this.folded = this.names.map(foldForSearch);
    this.numbers = this.channelNumbers.map(function (n) { return String(n); });
  }

  /** The places of the channels whose name holds [query] or whose number starts with it, in order; none for a blank one. */
  find(query: string): number[] {
    var trimmed = query.replace(/^\s+|\s+$/g, '');
    if (!trimmed) return [];
    this.prepare();
    var folded = foldForSearch(trimmed);
    var names = this.folded as string[];
    var numbers = this.numbers as string[];
    var found: number[] = [];
    for (var i = 0; i < names.length; i++) {
      if (names[i].indexOf(folded) >= 0 || numbers[i].lastIndexOf(trimmed, 0) === 0) found.push(i);
    }
    return found;
  }
}
