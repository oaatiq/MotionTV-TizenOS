// Where an arrow takes the focus between controls that are not in one list, as Compose finds it on
// Android (TwoDimensionalFocusSearch, after Android's FocusFinder): among the controls that way, one in
// the beam of the focused control before any other, then the nearest, the distance along the arrow
// counting 13 times the distance across it. Written out so that Movies and Series go where Android's do.

export interface Box { left: number; top: number; right: number; bottom: number; }
export type Arrow = 'up' | 'down' | 'left' | 'right';

/** [b] seen so that every arrow is ▼. */
function turned(b: Box, d: Arrow): Box {
  if (d === 'down') return b;
  if (d === 'up') return { left: b.left, right: b.right, top: -b.bottom, bottom: -b.top };
  if (d === 'right') return { left: b.top, right: b.bottom, top: b.left, bottom: b.right };
  return { left: b.top, right: b.bottom, top: -b.right, bottom: -b.left };
}

function isCandidate(from: Box, to: Box): boolean {
  return (from.top < to.top || from.bottom <= to.top) && from.bottom < to.bottom;
}

function inBeam(from: Box, to: Box): boolean {
  return to.right > from.left && to.left < from.right;
}

function along(from: Box, to: Box): number {
  return Math.max(0, to.top - from.bottom);
}

/** Whether [a] wins over [b] for being in the beam of [from]. */
function beamBeats(from: Box, a: Box, b: Box, sideways: boolean): boolean {
  if (inBeam(from, b) || !inBeam(from, a)) return false;
  if (from.bottom > b.top) return true;
  return sideways || along(from, a) < Math.max(1, b.bottom - from.bottom);
}

function weighted(from: Box, to: Box): number {
  var major = along(from, to);
  var minor = (from.left + from.right) / 2 - (to.left + to.right) / 2;
  return 13 * major * major + minor * minor;
}

/** The place in [candidates] of the control [d] goes to from [from], or -1 for none that way. */
export function geoFocus(from: Box, candidates: Box[], d: Arrow): number {
  var f = turned(from, d);
  var sideways = d === 'left' || d === 'right';
  var best = -1;
  var bestBox: Box | null = null;
  for (var i = 0; i < candidates.length; i++) {
    var c = turned(candidates[i], d);
    if (!isCandidate(f, c)) continue;
    if (!bestBox || beamBeats(f, c, bestBox, sideways) || (!beamBeats(f, bestBox, c, sideways) && weighted(f, c) < weighted(f, bestBox))) {
      best = i;
      bestBox = c;
    }
  }
  return best;
}
