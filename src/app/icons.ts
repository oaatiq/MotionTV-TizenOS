// A picture for each reason a channel does not play, recognisable without reading, as Android MotionTV
// draws them (ui/easymode/Reconnecting.kt, ProblemIcon): Wi-Fi crossed out for no network, faint Wi-Fi
// for a connection that keeps failing, a padlock for a provider that refuses the channel, a magnifier
// for one that does not have it, an "i" for one not on now or a cause not named, a crossed-out TV for a
// channel this TV cannot play, a warning sign for a stream that comes in and does not play.
//
// The padlock, magnifier, "i" and warning sign are Material icons (Apache 2.0), as on Android; the Wi-Fi
// and the TV are drawn with Android's proportions, on a 100-unit square.

import { Problem } from '../core/recovery';

/** The dark the slash is cut out of the drawing with (Android's Backdrop, opaque). */
var CUT = '#0a0f18';

function material(path: string): string {
  return '<svg viewBox="0 0 24 24" fill="currentColor"><path d="' + path + '"/></svg>';
}

/** Movies (a clapperboard) and Series (video_library), as Android's ic_movies and ic_series. */
export var MOVIES_ICON = '<svg viewBox="0 0 24 24"><path d="M18 4l2 4h-3l-2-4h-2l2 4h-3l-2-4H8l2 4H7L5 4H4c-1.1 0-1.99.9-1.99 2L2 18c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V4h-4z"/></svg>';
export var SERIES_ICON = '<svg viewBox="0 0 24 24"><path d="M4 6H2v14c0 1.1.9 2 2 2h14v-2H4V6zM20 2H8c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2zM12 14.5v-9l6 4.5-6 4.5z"/></svg>';

var LOCK = material('M18 8h-1V6c0-2.76-2.24-5-5-5S7 3.24 7 6v2H6c-1.1 0-2 .9-2 2v10c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V10c0-1.1-.9-2-2-2zm-6 9c-1.1 0-2-.9-2-2s.9-2 2-2 2 .9 2 2-.9 2-2 2zm3.1-9H8.9V6c0-1.71 1.39-3.1 3.1-3.1 1.71 0 3.1 1.39 3.1 3.1v2z');
var SEARCH = material('M15.5 14h-.79l-.28-.27C15.41 12.59 16 11.11 16 9.5 16 5.91 13.09 3 9.5 3S3 5.91 3 9.5 5.91 16 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z');
var INFO = material('M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-6h2v6zm0-8h-2V7h2v2z');
var WARNING = material('M1 21h22L12 2 1 21zm12-3h-2v-2h2v2zm0-4h-2v-4h2v4z');

/** A stroke from top left to bottom right, with a gap cut around it so it reads over the drawing. */
function slash(stroke: number): string {
  return '<line x1="12" y1="12" x2="88" y2="88" stroke="' + CUT + '" stroke-width="' + (stroke * 2.6) + '" stroke-linecap="round"/>' +
    '<line x1="12" y1="12" x2="88" y2="88" stroke="currentColor" stroke-width="' + stroke + '" stroke-linecap="round"/>';
}

/** Wi-Fi: a dot and three arcs over it; [faint] dims the outer two, [crossed] strikes it out. */
function wifi(faint: boolean, crossed: boolean): string {
  var out = '<svg viewBox="0 0 100 100" fill="none" stroke="currentColor" stroke-width="9" stroke-linecap="round">';
  var radii = [20, 38, 56];
  for (var i = 0; i < radii.length; i++) {
    var r = radii[i];
    var d = r * Math.SQRT1_2;
    out += '<path d="M' + (50 - d).toFixed(2) + ' ' + (80 - d).toFixed(2) + ' A' + r + ' ' + r + ' 0 0 1 ' + (50 + d).toFixed(2) + ' ' + (80 - d).toFixed(2) + '"' +
      (faint && i > 0 ? ' opacity="0.3"' : '') + '/>';
  }
  out += '<circle cx="50" cy="80" r="8.1" fill="currentColor" stroke="none"/>';
  return out + (crossed ? slash(9) : '') + '</svg>';
}

/** A TV set: the screen and its foot; [crossed] strikes it out. */
function tv(crossed: boolean): string {
  return '<svg viewBox="0 0 100 100" fill="none" stroke="currentColor" stroke-width="8">' +
    '<rect x="10" y="18" width="80" height="54" rx="6"/>' +
    '<line x1="50" y1="72" x2="50" y2="84"/><line x1="32" y1="86" x2="68" y2="86" stroke-linecap="round"/>' +
    (crossed ? slash(8) : '') + '</svg>';
}

var ICONS: { [p: string]: string } = {
  'no-network': wifi(false, true),
  connection: wifi(true, false),
  refused: LOCK,
  gone: SEARCH,
  unavailable: INFO,
  'cannot-play': tv(true),
  stream: WARNING,
  other: INFO,
  'no-player': tv(true)
};

/** The picture for [p], as SVG markup coloured by the text colour around it. */
export function problemIcon(p: Problem): string {
  return ICONS[p] || INFO;
}
