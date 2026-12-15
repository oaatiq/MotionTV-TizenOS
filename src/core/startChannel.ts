// The channels TV shows and the one it opens on, as Android MotionTV reckons them: the lineup
// (AppViewModel.lineupOf), a step through it (ChannelSteps.stepFrom), the channel it opens on and
// where choosing one stands (StartChannel.kt), and where a number typed leads (channelAtNumber).
// Pure, on anything with a stable id and a number.

export interface Numbered {
  stableId: string;
  number: number;
}

/**
 * The channels TV goes through (UiState.lineup): all of them, or in favorites-only mode those marked
 * ★, and all of them again while none is.
 */
export function lineupOf<T extends Numbered>(channels: T[], favorites: string[], favoritesOnly: boolean): T[] {
  if (!favoritesOnly) return channels;
  var out: T[] = [];
  for (var i = 0; i < channels.length; i++) if (favorites.indexOf(channels[i].stableId) >= 0) out.push(channels[i]);
  return out.length ? out : channels;
}

function indexOfId<T extends Numbered>(list: T[], id: string | null): number {
  if (id === null) return -1;
  for (var i = 0; i < list.length; i++) if (list[i].stableId === id) return i;
  return -1;
}

/**
 * The channel a step of [direction] leads to in [lineup] from the one on ([currentId]): round from the
 * last to the first; the first when the one on is not in it (none yet, or not a favorite while only
 * favorites are shown). Null for an empty lineup.
 */
export function stepInLineup<T extends Numbered>(lineup: T[], currentId: string | null, direction: number): T | null {
  if (!lineup.length) return null;
  var index = indexOfId(lineup, currentId);
  if (index < 0) return lineup[0];
  return lineup[(((index + direction) % lineup.length) + lineup.length) % lineup.length];
}

/**
 * The channel TV opens on (startChannelOf): the one chosen in Preferences, while [lineup] has it, else
 * the one last watched, else the first.
 */
export function startChannelOf<T extends Numbered>(lineup: T[], lastId: string | null, chosenId: string | null): T | null {
  if (!lineup.length) return null;
  if (chosenId !== null) {
    var chosen = indexOfId(lineup, chosenId);
    if (chosen >= 0) return lineup[chosen];
  }
  var last = indexOfId(lineup, lastId);
  return last >= 0 ? lineup[last] : lineup[0];
}

/** The channel A chosen channel starts with: the one on now, else the last one watched, else the first. */
export function firstChoiceOf<T extends Numbered>(lineup: T[], currentId: string | null, lastId: string | null): T | null {
  var on = indexOfId(lineup, currentId);
  if (on >= 0) return lineup[on];
  var last = indexOfId(lineup, lastId);
  if (last >= 0) return lineup[last];
  return lineup.length ? lineup[0] : null;
}

/** Where opening on a chosen channel stands (StartChannelState). */
export type StartChannelState = 'LAST_CHANNEL' | 'CHOSEN' | 'NONE_CHOSEN' | 'NOT_SHOWN' | 'GONE';

/**
 * Where opening on [chosenId] stands ([openOnChosen]: A chosen channel is what was picked), given the
 * playlist's [channels] and the [lineup] of those TV shows. While the channels are still loading,
 * nothing is said against the channel chosen.
 */
export function startChannelState<T extends Numbered>(openOnChosen: boolean, chosenId: string | null, channels: T[], lineup: T[]): StartChannelState {
  if (!openOnChosen) return 'LAST_CHANNEL';
  if (chosenId === null) return 'NONE_CHOSEN';
  if (!channels.length) return 'CHOSEN';
  if (indexOfId(lineup, chosenId) >= 0) return 'CHOSEN';
  if (indexOfId(channels, chosenId) >= 0) return 'NOT_SHOWN';
  return 'GONE';
}

/**
 * Where a channel number typed in a list of channels leads (channelAtNumber): the channel with that
 * number, else the first one after it, else the last. Null for no digits or an empty list.
 */
export function channelAtNumber<T extends Numbered>(lineup: T[], digits: string): T | null {
  if (!/^\d+$/.test(digits) || !lineup.length) return null;
  var n = parseInt(digits, 10);
  for (var i = 0; i < lineup.length; i++) if (lineup[i].number === n) return lineup[i];
  for (var j = 0; j < lineup.length; j++) if (lineup[j].number > n) return lineup[j];
  return lineup[lineup.length - 1];
}
