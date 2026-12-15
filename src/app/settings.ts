// What the person sets: the provider (an M3U link or an Xtream account), the lab server's address,
// and the few playback choices the tests compare. Kept in the TV's localStorage. On a first start,
// an app/config.local.json packaged with the app fills them in, so that credentials need not be
// typed with a remote; that file is git-ignored and stays on the person's own computer and TV.

import { setSecrets } from '../core/redact';
import { START_BUFFER_S, storedStartBuffer } from '../core/buffering';
import { loginFromParts, loginFromLink, XtreamLogin } from '../core/xtream';

export interface Settings {
  source: 'm3u' | 'xtream';
  m3uUrl: string;
  xtreamServer: string;
  xtreamUser: string;
  xtreamPassword: string;
  /** "auto" picks as Android MotionTV does (streamExtension); the others force one format. */
  xtreamFormat: 'auto' | 'ts' | 'm3u8';
  /**
   * Seconds AVPlay gathers before a channel starts (resuming after a stall gathers at least 3: see
   * core/buffering). null: the TV's own buffering, kept in Setup for comparison.
   */
  startBufferSeconds: number | null;
  /**
   * While zapping with CH+ and CH−, load the next channel in advance on AVPlay's second player, where
   * the provider allows a second connection. Off: one connection at a time, always.
   */
  preloadNext: boolean;
  /**
   * With preloadNext: also after a channel chosen another way (the list, entering Watch, coming back to
   * the app), load its neighbour in the direction of the last zap (CH+ until there was one), so that the
   * first CH+ or CH− is quick too. Off by default: the owner's rule loads only while zapping.
   */
  preloadAfterPick: boolean;
  /**
   * Shows the time to the millisecond in a corner of Watch, for filming the screen: the frame where the
   * new channel's picture first shows gives the time it was seen (TEST-PROTOCOL.md, calibration).
   */
  calibrationClock: boolean;
  /** The lab server on the same network, e.g. http://192.168.1.20:8765; empty for none. */
  labUrl: string;
  /** A public HLS stream for the AVPlay check that needs no provider. */
  referenceUrl: string;
  /** Sent with streams through AVPlay's USER_AGENT property when a playlist names none. */
  userAgent: string;
  lastChannelKey: string;
}

var KEY = 'motiontv.poc.settings';

export var DEFAULTS: Settings = {
  source: 'm3u',
  m3uUrl: '',
  xtreamServer: '',
  xtreamUser: '',
  xtreamPassword: '',
  xtreamFormat: 'auto',
  startBufferSeconds: START_BUFFER_S,
  preloadNext: true,
  preloadAfterPick: false,
  calibrationClock: false,
  labUrl: '',
  // Apple's long-standing HLS example: H.264 and AAC in MPEG-TS segments.
  referenceUrl: 'https://devstreaming-cdn.apple.com/videos/streaming/examples/img_bipbop_adv_example_ts/master.m3u8',
  userAgent: 'MotionTV/1.0',
  lastChannelKey: ''
};

var current: Settings = read();

function copy(s: Settings): Settings {
  var out: any = {};
  for (var k in s) if (Object.prototype.hasOwnProperty.call(s, k)) out[k] = (s as any)[k];
  return out;
}

function read(): Settings {
  var s = copy(DEFAULTS);
  try {
    var stored = JSON.parse(window.localStorage.getItem(KEY) || '{}');
    for (var k in s) if (Object.prototype.hasOwnProperty.call(stored, k)) (s as any)[k] = stored[k];
    // Earlier versions stored the TV's default as their default: such a TV now gets the 1 s start.
    s.startBufferSeconds = storedStartBuffer(stored);
  } catch (e) { /* defaults */ }
  return s;
}

function store(): void {
  try { window.localStorage.setItem(KEY, JSON.stringify(current)); } catch (e) { /* kept for this run only */ }
  setSecrets([current.xtreamUser, current.xtreamPassword, current.m3uUrl]);
}

export function settings(): Settings {
  return current;
}

export function update(change: { [key: string]: any }): void {
  for (var k in change) if (Object.prototype.hasOwnProperty.call(change, k)) (current as any)[k] = change[k];
  store();
}

export function hasStored(): boolean {
  try { return window.localStorage.getItem(KEY) !== null; } catch (e) { return false; }
}

/**
 * Reads config.local.json from the package, if there is one, for what is still unset. Resolves with
 * what it did, for the log (never the values).
 */
export function importLocalConfig(): Promise<string> {
  return new Promise(function (resolve) {
    var xhr = new XMLHttpRequest();
    var done = false;
    function end(note: string): void {
      if (done) return;
      done = true;
      resolve(note);
    }
    try {
      xhr.open('GET', 'config.local.json', true);
      xhr.onreadystatechange = function () {
        if (xhr.readyState !== 4) return;
        if (!xhr.responseText) return end('no config.local.json');
        try {
          var c = JSON.parse(xhr.responseText);
          var taken: string[] = [];
          var take = function (key: string, value: any) {
            if (value === undefined || value === null || value === '') return;
            if ((current as any)[key] !== (DEFAULTS as any)[key]) return; // set on the TV already
            (current as any)[key] = value;
            taken.push(key);
          };
          take('labUrl', c.labUrl);
          take('m3uUrl', c.m3uUrl);
          take('referenceUrl', c.referenceUrl);
          if (c.xtream) {
            take('xtreamServer', c.xtream.server);
            take('xtreamUser', c.xtream.username);
            take('xtreamPassword', c.xtream.password);
          }
          take('source', c.source);
          store();
          end('config.local.json: ' + (taken.length ? 'set ' + taken.join(', ') : 'nothing new'));
        } catch (e) {
          end('config.local.json is not valid JSON');
        }
      };
      xhr.send(null);
    } catch (e) {
      end('config.local.json not readable');
    }
    setTimeout(function () { end('config.local.json: no answer'); }, 3000);
  });
}

/** The Xtream account set, or null. A get.php link given as the M3U link counts as an account too. */
export function xtreamLogin(): XtreamLogin | null {
  if (current.source === 'xtream') return loginFromParts(current.xtreamServer, current.xtreamUser, current.xtreamPassword);
  return null;
}

/** The account in the M3U link, when the link is a panel's get.php (as on Android, it is loaded as an account). */
export function accountInLink(): XtreamLogin | null {
  return current.m3uUrl ? loginFromLink(current.m3uUrl) : null;
}

/** The lab's second address (port + 1): another origin, for cross-origin redirects and the mock panel. */
export function labSecond(): string {
  var m = /^(https?:\/\/[^\/:]+):(\d+)\/?$/.exec(current.labUrl.trim());
  return m ? m[1] + ':' + (Number(m[2]) + 1) : '';
}

export function labBase(): string {
  return current.labUrl.trim().replace(/\/+$/, '');
}

setSecrets([current.xtreamUser, current.xtreamPassword, current.m3uUrl]);
