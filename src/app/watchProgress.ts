// How far each film and episode was watched, for Resume and Continue watching (Android's
// WatchProgressStore): kept in the TV's localStorage, apart from the settings, as it changes every few
// seconds while something plays. At most 300, so about 100 KB.

import { WatchEntry, recorded, sameWatched } from '../core/library';

var KEY = 'motiontv.watched';
var entries: WatchEntry[] | null = null;

function text(v: any): string | null { return typeof v === 'string' ? v : null; }
function whole(v: any): number | null { return typeof v === 'number' && isFinite(v) ? v : null; }

function read(): WatchEntry[] {
  var out: WatchEntry[] = [];
  try {
    var stored = JSON.parse(window.localStorage.getItem(KEY) || '[]');
    for (var i = 0; i < stored.length; i++) {
      var e = stored[i];
      if (!e || typeof e.playlistId !== 'string' || typeof e.id !== 'string' || (e.kind !== 'movie' && e.kind !== 'episode')) continue;
      out.push({
        playlistId: e.playlistId, kind: e.kind, id: e.id, title: text(e.title) || '', posterUrl: text(e.posterUrl), extension: text(e.extension),
        seriesId: text(e.seriesId), season: whole(e.season), episode: whole(e.episode), episodeTitle: text(e.episodeTitle),
        positionMs: whole(e.positionMs) || 0, durationMs: whole(e.durationMs) || 0, updatedAtMs: whole(e.updatedAtMs) || 0
      });
    }
  } catch (e) { /* none yet, or unreadable: start without */ }
  return out;
}

/** Every entry; the same array until something changes. */
export function watched(): WatchEntry[] {
  if (!entries) entries = read();
  return entries;
}

function change(next: WatchEntry[]): void {
  entries = next;
  try { window.localStorage.setItem(KEY, JSON.stringify(next)); } catch (e) { /* kept for this run only */ }
}

export function entryOf(playlistId: string, kind: string, id: string): WatchEntry | null {
  var all = watched();
  for (var i = 0; i < all.length; i++) if (sameWatched(all[i], playlistId, kind, id)) return all[i];
  return null;
}

export function record(entry: WatchEntry): void {
  change(recorded(watched(), entry));
}

/** Takes a film or an episode off Continue watching. */
export function forget(entry: WatchEntry): void {
  change(watched().filter(function (e) { return !sameWatched(e, entry.playlistId, entry.kind, entry.id); }));
}

/** A deleted playlist's entries go with it. */
export function forgetPlaylist(playlistId: string): void {
  var rest = watched().filter(function (e) { return e.playlistId !== playlistId; });
  if (rest.length !== watched().length) change(rest);
}

/** For tests: read again from localStorage. */
export function reloadForTests(): void {
  entries = null;
}
