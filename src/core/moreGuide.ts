// What the channel list says of a channel's programmes, as Android MotionTV's MoreGuide.kt: where the
// guide of the playlist in use stands, what More shows for a channel, the words for each reason it
// has no programme on now, the time left of a programme and how much of it has gone.

import { Programme, NowNext } from './xmltv';

/** Where the programme guide of the playlist in use stands (GuideReadiness). */
export type GuideReadiness = 'READY' | 'NONE_SET' | 'LOADING' | 'FAILED';

/** Why More has no programme on now for a channel (GuideGap). */
export type GuideGap = 'NO_GUIDE_SET' | 'NO_MATCH' | 'COULD_NOT_LOAD' | 'LOADING' | 'NOTHING_NOW';

/** What More shows: the programme on now and the next one, or why there is none (and what is next). */
export type MoreGuide =
  { showing: true; now: Programme; next: Programme | null } |
  { showing: false; gap: GuideGap; next: Programme | null };

/**
 * [updatedAtMs] and [guidePlaylistId]: the guide there is, and the playlist it was made for;
 * [playlistId]: the playlist in use. [hasSource]: the playlist names a guide (an account's is its
 * provider's), or one is set in Settings. A guide saved from before counts as there while a new one
 * is loading or failed to load; before the first one is asked for, it is said to be loading.
 */
export function guideReadiness(updatedAtMs: number, guidePlaylistId: string | null, playlistId: string | null,
  loading: boolean, problem: string | null, hasSource: boolean): GuideReadiness {
  if (updatedAtMs > 0 && guidePlaylistId === playlistId) return 'READY';
  if (!hasSource) return 'NONE_SET';
  if (loading) return 'LOADING';
  if (problem !== null) return 'FAILED';
  return 'LOADING';
}

/**
 * What More shows for a channel: [found], whether the guide has the channel at all (it may have it
 * and still have nothing now nor next, once its programmes have run out); [nowNext], what it has now
 * and next.
 */
export function moreGuideFor(readiness: GuideReadiness, found: boolean, nowNext: NowNext | null): MoreGuide {
  if (readiness === 'NONE_SET') return { showing: false, gap: 'NO_GUIDE_SET', next: null };
  if (readiness === 'LOADING') return { showing: false, gap: 'LOADING', next: null };
  if (readiness === 'FAILED') return { showing: false, gap: 'COULD_NOT_LOAD', next: null };
  var now = nowNext ? nowNext.now : null;
  if (now) return { showing: true, now: now, next: nowNext ? nowNext.next : null };
  if (!found) return { showing: false, gap: 'NO_MATCH', next: null };
  return { showing: false, gap: 'NOTHING_NOW', next: nowNext ? nowNext.next : null };
}

var UNAVAILABLE = 'Programme information unavailable';

/** The heading and the line under it for a [GuideGap] (gapMessage). */
export function gapMessage(gap: GuideGap): { heading: string; line: string } {
  switch (gap) {
    case 'NO_GUIDE_SET': return { heading: UNAVAILABLE, line: 'This playlist has no TV guide.' };
    case 'NO_MATCH': return { heading: UNAVAILABLE, line: 'No TV guide information is available for this channel.' };
    // True: a failed guide is tried again at the hourly look, and as soon as the network is back.
    case 'COULD_NOT_LOAD': return { heading: UNAVAILABLE, line: 'The TV guide could not be loaded. MotionTV will try again automatically.' };
    case 'LOADING': return { heading: 'Loading programme information', line: 'You can watch TV while the guide loads.' };
    default: return { heading: UNAVAILABLE, line: 'No programme information is available for the current time.' };
  }
}

var MINUTE_MS = 60000;

/**
 * "15 min left", "1 h 40 min left", "2 h left": what is left of a programme ending at [endMs]. The
 * minute under way counts, so the last one says "1 min left". Null once it is over.
 */
export function timeLeftText(endMs: number, nowMs: number): string | null {
  var left = endMs - nowMs;
  if (left <= 0) return null;
  var minutes = Math.floor((left + MINUTE_MS - 1) / MINUTE_MS);
  if (minutes < 60) return minutes + ' min left';
  var hours = Math.floor(minutes / 60);
  var rest = minutes % 60;
  return rest === 0 ? hours + ' h left' : hours + ' h ' + rest + ' min left';
}

/** How much of [p] has gone by at [nowMs], from 0 to 1. */
export function programmeProgress(p: Programme, nowMs: number): number {
  var length = Math.max(p.e - p.s, 1);
  return Math.min(1, Math.max(0, (nowMs - p.s) / length));
}
