// The remote's keys. Arrows, OK and Back reach every Tizen app without asking; the channel keys,
// the colour keys and Info must be registered first (tvinputdevice), and the codes are read from the
// TV rather than assumed. Volume, Home and Exit are never registered: they stay the TV's own, as the
// Android app never takes them either.

export type Key =
  | 'up' | 'down' | 'left' | 'right' | 'ok' | 'back'
  | 'chup' | 'chdown' | 'red' | 'green' | 'yellow' | 'blue' | 'info'
  | 'done' | 'cancel' | 'other';

var codes: { [code: number]: Key } = {
  37: 'left', 38: 'up', 39: 'right', 40: 'down', 13: 'ok',
  10009: 'back', 427: 'chup', 428: 'chdown',
  403: 'red', 404: 'green', 405: 'yellow', 406: 'blue', 457: 'info',
  // The TV's on-screen keyboard: Done and Cancel.
  65376: 'done', 65385: 'cancel'
};

// A desktop browser's keyboard, for trying the app without a TV.
var desktop: { [code: number]: Key } = { 27: 'back', 8: 'back', 33: 'chup', 34: 'chdown', 73: 'info', 82: 'red', 71: 'green', 89: 'yellow' };

var WANTED: { [name: string]: Key } = {
  ChannelUp: 'chup', ChannelDown: 'chdown', ColorF0Red: 'red', ColorF1Green: 'green',
  ColorF2Yellow: 'yellow', ColorF3Blue: 'blue', Info: 'info'
};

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
