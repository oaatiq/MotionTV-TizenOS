// The remote's keys. Arrows, OK and Back reach every Tizen app without asking; the others must be
// registered first (tvinputdevice), and the codes are read from the TV rather than assumed. Volume,
// Home and Exit are never registered: they stay the TV's own, as Android MotionTV never takes them
// either (MainActivity.handleRemoteKey). Every other key Android MotionTV answers is registered where
// the TV has it: the digits, PRE-CH (Android's LAST_CHANNEL), Guide, Menu (Android's MENU, which opens
// MotionTV's Settings), and the media keys: ⏭ ⏮, which Android treats as CH+ and CH− on TV (liveKey) and
// as the next and previous episode in a film, and play, pause, ⏩ and ⏪, for films alone. A remote
// without them (the Smart Remote has no digits) simply sends none; registerKeys says which the TV
// offered (docs/parity, LIM-05).

export type Key =
  | 'up' | 'down' | 'left' | 'right' | 'ok' | 'back'
  | 'chup' | 'chdown' | 'red' | 'green' | 'yellow' | 'blue' | 'info' | 'guide' | 'prech' | 'menu'
  | '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9'
  | 'play' | 'pause' | 'playpause' | 'ff' | 'rew' | 'next' | 'prev'
  | 'done' | 'cancel' | 'other';

var codes: { [code: number]: Key } = {
  37: 'left', 38: 'up', 39: 'right', 40: 'down', 13: 'ok',
  10009: 'back', 427: 'chup', 428: 'chdown',
  403: 'red', 404: 'green', 405: 'yellow', 406: 'blue', 457: 'info',
  // The TV's on-screen keyboard: Done and Cancel.
  65376: 'done', 65385: 'cancel'
};

// A desktop browser's keyboard, for trying the app without a TV: Esc or Backspace for Back, PgUp and
// PgDn for the channel keys, I for Info, G for Guide, P for PRE-CH, M for Menu, the digits as themselves.
var desktop: { [code: number]: Key } = {
  27: 'back', 8: 'back', 33: 'chup', 34: 'chdown', 73: 'info', 71: 'guide', 77: 'menu', 80: 'prech', 82: 'red', 89: 'yellow',
  48: '0', 49: '1', 50: '2', 51: '3', 52: '4', 53: '5', 54: '6', 55: '7', 56: '8', 57: '9'
};

var WANTED: { [name: string]: Key } = {
  ChannelUp: 'chup', ChannelDown: 'chdown', ColorF0Red: 'red', ColorF1Green: 'green',
  ColorF2Yellow: 'yellow', ColorF3Blue: 'blue', Info: 'info', Guide: 'guide', PreviousChannel: 'prech', Menu: 'menu',
  MediaTrackNext: 'next', MediaTrackPrevious: 'prev',
  MediaPlay: 'play', MediaPause: 'pause', MediaPlayPause: 'playpause', MediaFastForward: 'ff', MediaRewind: 'rew',
  '0': '0', '1': '1', '2': '2', '3': '3', '4': '4', '5': '5', '6': '6', '7': '7', '8': '8', '9': '9'
};

/** The digit a key is, or -1. */
export function digitOf(k: Key): number {
  var d = '0123456789'.indexOf(k);
  return k.length === 1 && d >= 0 ? d : -1;
}

/** What a key is everywhere but in a film: ⏭ and ⏮ are CH+ and CH−, and a film's other keys are none. */
export function liveKey(k: Key): Key {
  if (k === 'next') return 'chup';
  if (k === 'prev') return 'chdown';
  return k === 'play' || k === 'pause' || k === 'playpause' || k === 'ff' || k === 'rew' ? 'other' : k;
}

export interface KeyRegistration {
  registered: string[];
  missing: string[];
  error: string | null;
}

/** Registers the keys this app uses, those the TV has; says which. */
export function registerKeys(): KeyRegistration {
  var result: KeyRegistration = { registered: [], missing: [], error: null };
  var input = window.tizen && window.tizen.tvinputdevice;
  if (!input) {
    result.error = 'tizen.tvinputdevice unavailable';
    return result;
  }
  var supported: { [name: string]: number } = {};
  try {
    var list = input.getSupportedKeys ? input.getSupportedKeys() : [];
    for (var i = 0; i < list.length; i++) supported[list[i].name] = list[i].code;
  } catch (e) {
    result.error = 'getSupportedKeys: ' + String(e);
  }
  for (var name in WANTED) {
    if (!Object.prototype.hasOwnProperty.call(WANTED, name)) continue;
    if (supported[name] === undefined) {
      result.missing.push(name);
      continue;
    }
    try {
      if (input.registerKey) input.registerKey(name);
      codes[supported[name]] = WANTED[name];
      result.registered.push(name + '=' + supported[name]);
    } catch (e) {
      result.missing.push(name + ' (' + String(e) + ')');
    }
  }
  return result;
}

/** The key an event is, or 'other'. [desktopKeys]: also take a computer keyboard's stand-ins. */
export function keyOf(event: KeyboardEvent, desktopKeys: boolean): Key {
  var code = event.keyCode;
  if (codes[code]) return codes[code];
  if (desktopKeys && desktop[code]) return desktop[code];
  return 'other';
}
