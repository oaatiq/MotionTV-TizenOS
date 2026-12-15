// The channel line-up as Android MotionTV builds it (data/repository/ChannelRepository.kt):
// each channel's identity (stableId), duplicates dropped, numbers kept across refreshes, and the
// categories and favorites the channel list shows (ui/AppViewModel.kt groupsOf, lineupOf).
//
// Pure functions, so they are tested against Android's cases without a TV.

import { M3uEntry } from './m3u';
import { sha1Hex } from './sha1';

export interface LineupChannel {
  /** "id:<tvg-id>", "id:<tvg-id>|<hash>" or "u:<hash>": the same across refreshes (REQ-PL-008). */
  stableId: string;
  number: number;
  entry: M3uEntry;
}

/** How many old channels of one name a channel at a new address is compared with, at most. */
var MAX_SAME_NAME_LOOKED_AT = 500;

/** A set of strings, for ES5 (no Set in Chromium 47's strict TypeScript target). */
interface StringSet { [key: string]: true }

function has(set: StringSet, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(set, key);
}

/** Adds [key]; false when it was there already (Kotlin's MutableSet.add). */
function add(set: StringSet, key: string): boolean {
  if (has(set, key)) return false;
  set[key] = true;
  return true;
}

/**
 * The identity of [e] in this playlist, or null when it repeats an entry already in [taken]
 * (REQ-PL-007). A tvg-id is an EPG key, not a channel key: the HD and SD versions of a channel often
 * share one. The first entry with a tvg-id gets "id:<tvg-id>"; a later one with another name or
 * address gets that id qualified by a hash of them. The same tvg-id, name and address again is a
 * duplicate.
 */
function stableId(e: M3uEntry, taken: StringSet): string | null {
  var nameAndUrl = sha1Hex((e.idName !== null ? e.idName : e.name) + '|' + e.url);
  if (e.tvgId === null || e.tvgId.replace(/\s+/g, '') === '') {
    var plain = 'u:' + nameAndUrl;
    return add(taken, plain) ? plain : null;
  }
  // Registered for the first entry too, so that an exact repeat of it is recognised.
  var variant = 'id:' + e.tvgId + '|' + nameAndUrl;
  if (!add(taken, variant)) return null;
  var primary = 'id:' + e.tvgId;
  return add(taken, primary) ? primary : variant;
}

/** Where [url] goes on after "scheme://server"; 0 for an address without a scheme. */
function afterServer(url: string): number {
  var scheme = url.indexOf('://');
  if (scheme <= 0) return 0;
  for (var k = scheme + 3; k < url.length; k++) {
    var ch = url.charAt(k);
    if (ch === '/' || ch === '?' || ch === '#' || ch === '|') return k;
  }
  return url.length;
}

/** Whether [a] and [b] are the same address but for the server ("http://host:port"). */
export function sameApartFromServer(a: string, b: string): boolean {
  return a.substring(afterServer(a)) === b.substring(afterServer(b));
}

/**
 * Gives each entry whose identity [old] does not have the identity of the old channel it is, at a
 * new address, and returns how many it gave. In the playlist's order, an entry takes the first old
 * channel left with the same name and the same address apart from the server; failing that, the
 * same name and group.
 */
function recognizeMoved(
  old: LineupChannel[], parsed: M3uEntry[], ids: (string | null)[], oldByStable: { [id: string]: LineupChannel }, taken: StringSet
): number {
  var left: LineupChannel[] = [];
  for (var o = 0; o < old.length; o++) if (!has(taken, old[o].stableId)) left.push(old[o]);
  if (!left.length) return 0;
  // The old channels left, by name: the first of each name, and from each the next one.
  var firstByName: { [name: string]: number } = {};
  var next: number[] = new Array(left.length);
  for (var j = left.length - 1; j >= 0; j--) {
    var n = left[j].entry.name;
    next[j] = Object.prototype.hasOwnProperty.call(firstByName, n) ? firstByName[n] : -1;
    firstByName[n] = j;
  }
  function take(e: M3uEntry, same: (c: LineupChannel) => boolean): LineupChannel | null {
    if (!Object.prototype.hasOwnProperty.call(firstByName, e.name)) return null;
    var before = -1;
    var at = firstByName[e.name];
    var looked = 0;
    while (at >= 0 && looked++ < MAX_SAME_NAME_LOOKED_AT) {
      if (same(left[at])) {
        if (before >= 0) next[before] = next[at];
        else if (next[at] >= 0) firstByName[e.name] = next[at];
        else delete firstByName[e.name];
        return left[at];
      }
      before = at;
      at = next[at];
    }
    return null;
  }
  var unknown: number[] = [];
  for (var i = 0; i < ids.length; i++) {
    var id = ids[i];
    if (id !== null && !Object.prototype.hasOwnProperty.call(oldByStable, id)) unknown.push(i);
  }
  var matched = 0;
  var passes = [true, false];
  for (var p = 0; p < passes.length; p++) {
    var byAddress = passes[p];
    var still: number[] = [];
    for (var k = 0; k < unknown.length; k++) {
      var index = unknown[k];
      var entry = parsed[index];
      var c = byAddress
        ? take(entry, function (ch) { return sameApartFromServer(ch.entry.url, entry.url); })
        : take(entry, function (ch) { return ch.entry.group === entry.group; });
      if (c === null) still.push(index);
      else { ids[index] = c.stableId; matched++; }
    }
    unknown = still;
  }
  return matched;
}

/**
 * The channels of [parsed], numbered against [old], the list loaded before: a channel it still has
 * keeps its identity and number, and a new one comes after the last number; a tvg-chno wins over
 * both. With [renumberIfMostlyNew] (a new link), another list is numbered afresh: one with fewer
 * than half of the old channels, and made of fewer than half old ones.
 */
export function merge(old: LineupChannel[], parsed: M3uEntry[], renumberIfMostlyNew: boolean): LineupChannel[] {
  var oldByStable: { [id: string]: LineupChannel } = {};
  for (var o = 0; o < old.length; o++) oldByStable[old[o].stableId] = old[o];
  var taken: StringSet = {};
  var ids: (string | null)[] = new Array(parsed.length);
  var kept = 0;
  var found = 0;
  for (var i = 0; i < parsed.length; i++) {
    var id = stableId(parsed[i], taken);
    ids[i] = id;
    if (id === null) continue; // REQ-PL-007: drop duplicates
    kept++;
    if (Object.prototype.hasOwnProperty.call(oldByStable, id)) found++;
  }
  if (found < old.length && found < kept) found += recognizeMoved(old, parsed, ids, oldByStable, taken);
  var renumber = renumberIfMostlyNew && 2 * found < old.length && 2 * found < kept;
  var maxNumber = 0;
  if (!renumber) for (o = 0; o < old.length; o++) if (old[o].number > maxNumber) maxNumber = old[o].number;
  var result: LineupChannel[] = [];
  for (i = 0; i < parsed.length; i++) {
    var sid = ids[i];
    if (sid === null) continue;
    var e = parsed[i];
    var before = !renumber && Object.prototype.hasOwnProperty.call(oldByStable, sid) ? oldByStable[sid].number : null;
    var number = e.tvgChno !== null ? e.tvgChno : before !== null ? before : ++maxNumber;
    if (number > maxNumber) maxNumber = number;
    result.push({ stableId: sid, number: number, entry: e });
  }
  return result;
}

/**
 * [channels] by number, the playlist's order kept between equal numbers (Kotlin's sortedBy is
 * stable; Array.prototype.sort is not on Chromium 47 for long arrays).
 */
export function sortedByNumber<T extends { number: number }>(channels: T[]): T[] {
  var indexed: { c: T; i: number }[] = [];
  for (var i = 0; i < channels.length; i++) indexed.push({ c: channels[i], i: i });
  indexed.sort(function (a, b) { return a.c.number - b.c.number || a.i - b.i; });
  var out: T[] = [];
  for (i = 0; i < indexed.length; i++) out.push(indexed[i].c);
  return out;
}

/**
 * The real categories (playlist groups) of [sorted], in the order they first appear, each with the
 * indexes of its channels. A channel with no group is in none: it shows in All channels only.
 */
export function groupsOf(sorted: { group: string | null }[]): { name: string; members: number[] }[] {
  var at: { [name: string]: number } = {};
  var groups: { name: string; members: number[] }[] = [];
  for (var i = 0; i < sorted.length; i++) {
    var g = sorted[i].group;
    if (g === null || g === undefined || g.replace(/\s+/g, '') === '') continue;
    if (!Object.prototype.hasOwnProperty.call(at, g)) {
      at[g] = groups.length;
      groups.push({ name: g, members: [] });
    }
    groups[at[g]].members.push(i);
  }
  return groups;
}

/**
 * The channels TV steps through: the favorites in favorites-only mode, unless the playlist has none
 * of them (a playlist just put in use would otherwise leave nothing on screen). Indexes into [sorted].
 */
export function lineupOf(sorted: { stableId: string }[], favorites: string[], favoritesOnly: boolean): number[] {
  var all: number[] = [];
  var chosen: number[] = [];
  var marked: StringSet = {};
  for (var f = 0; f < favorites.length; f++) marked[favorites[f]] = true;
  for (var i = 0; i < sorted.length; i++) {
    all.push(i);
    if (favoritesOnly && has(marked, sorted[i].stableId)) chosen.push(i);
  }
  return favoritesOnly && chosen.length ? chosen : all;
}
