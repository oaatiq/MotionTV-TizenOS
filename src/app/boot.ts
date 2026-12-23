// What both builds start with: the remote's keys, the player, the settings from config.local.json and
// the device inventory; then the app's life on the TV: hidden (Home pressed, another app) stops the
// stream and frees the provider connection; shown again, the channel that was on plays again.

import { AvPlayer } from '../platform/avplay';
import { registerKeys, keyOf, KeyRegistration } from '../platform/keys';
import { collectInventory, isTizen, Inventory } from '../platform/device';
import { now } from '../platform/clock';
import * as records from './records';
import { importLocalConfig, settings } from './settings';
import { migrateSingleProvider } from './playlists';
import { secondConnectionAllowed, explainRefusal, countOwnConnections } from './sources';
import { Playback } from './playback';
import * as screen from './screen';
import { WatchScreen } from './live';
import { flavour } from './flavour';
import { timeZoneFacts } from '../platform/timeFormat';
import * as netTime from './netTime';
import * as quiet from './quiet';
import * as connection from './connection';

export interface App {
  playback: Playback;
  /** The TV's player, for films: live TV's playback is stopped while one plays. */
  player: AvPlayer;
  screensaver: (on: boolean) => void;
  keys: KeyRegistration;
  exit: () => void;
  inventory: () => Inventory | null;
  readyMs: () => number | null;
  /** Resolves once config.local.json has been read (or found absent), the settings then complete. */
  configured: Promise<void>;
  /** The TV screen, whose stream stops while the app is hidden and plays again when it is back. */
  watch: (w: WatchScreen) => void;
  /** Shows [first] and starts taking keys. */
  start: (first: screen.Screen) => void;
}

export function boot(): App {
  var w = window;
  var keys = registerKeys();
  var player = new AvPlayer(w.webapis && w.webapis.avplay, w.webapis && w.webapis.avplaystore, function (message, data) {
    records.info(message, data);
  });
  var inventory: Inventory | null = null;
  var readyMs: number | null = null;
  var watch: WatchScreen | null = null;

  function screensaver(on: boolean): void {
    var common = w.webapis && w.webapis.appcommon;
    if (!common || !common.setScreenSaver || !common.AppCommonScreenSaverState) return;
    try {
      common.setScreenSaver(on ? common.AppCommonScreenSaverState.SCREEN_SAVER_ON : common.AppCommonScreenSaverState.SCREEN_SAVER_OFF);
    } catch (e) {
      records.warn('Screen saver not changed', { error: String(e) });
    }
  }

  var playback = new Playback(player, screen.refresh, screensaver, function () {
    return settings().preloadNext && secondConnectionAllowed();
  }, { explainRefusal: explainRefusal });
  // A sign-in made while a channel plays counts this TV's own connections: they are not other devices'.
  countOwnConnections(function () { return playback.ownConnections(); });
  // Background work waits while a channel starts (quiet.ts).
  quiet.holdWhile(function () { return playback.starting(); });

  function exit(): void {
    playback.stop('leaving');
    records.flush();
    try {
      var app = w.tizen && w.tizen.application && w.tizen.application.getCurrentApplication ? w.tizen.application.getCurrentApplication() : null;
      if (app) {
        app.exit();
        return;
      }
    } catch (e) {
      records.error('exit() failed', { error: String(e) });
    }
    document.body.innerHTML = '<div class="screen-message"><div class="big">Closed</div></div>';
  }

  // ---- keys ----

  var held: { [code: number]: boolean } = {};
  // A key-up missed while the app was hidden or lost the focus (a TV overlay, another app) would leave
  // its key held, and its next press would come as a repeat, which OK, Back and the digits ignore.
  function forgetHeld(): void { held = {}; }
  window.addEventListener('blur', forgetHeld);

  document.addEventListener('keydown', function (e: KeyboardEvent) {
    var t = now();
    var typing = screen.editing();
    var k = keyOf(e, !isTizen() && !typing);
    var repeat = !!e.repeat || !!held[e.keyCode];
    held[e.keyCode] = true;
    if (typing && k !== 'ok' && k !== 'done' && k !== 'cancel' && k !== 'back') return;
    if (screen.dispatch(k, 'down', repeat, t, e)) e.preventDefault();
  }, true);

  document.addEventListener('keyup', function (e: KeyboardEvent) {
    var t = now();
    held[e.keyCode] = false;
    var typing = screen.editing();
    var k = keyOf(e, !isTizen() && !typing);
    if (typing && k !== 'ok' && k !== 'done' && k !== 'cancel' && k !== 'back') return;
    if (screen.dispatch(k, 'up', false, t, e)) e.preventDefault();
  }, true);

  // ---- the app's life ----

  document.addEventListener('visibilitychange', function () {
    if (document.hidden) {
      forgetHeld();
      records.info('App hidden');
      if (watch && screen.currentScreen() === watch) {
        watch.suspend();
        playback.stop('app hidden');
      }
      var hiding = screen.currentScreen();
      if (hiding && hiding.appHidden) hiding.appHidden();
    } else {
      records.info('App visible again');
      if (watch && screen.currentScreen() === watch) watch.resume();
      var showing = screen.currentScreen();
      if (showing && showing.appVisible) showing.appVisible();
      netTime.appVisible();
    }
  });

  try {
    var network = w.webapis && w.webapis.network;
    if (network && network.addNetworkStateChangeListener) {
      var names: { [n: number]: string } = {};
      var states = network.NetworkState || {};
      for (var name in states) if (Object.prototype.hasOwnProperty.call(states, name)) names[states[name]] = name;
      network.addNetworkStateChangeListener(function (state: number) {
        var name = names[state] || 'state ' + state;
        records.info('Network: ' + name, { state: state, t: Math.round(now()) });
        // Only the gateway events say whether the internet is reachable: a cable pulled from a TV on
        // Wi-Fi changes nothing.
        if (name === 'GATEWAY_DISCONNECTED') {
          playback.networkChanged(false);
          connection.tell(false);
        } else if (name === 'GATEWAY_CONNECTED') {
          connection.tell(true);
          playback.networkChanged(true);
          if (watch) watch.networkBack();
          netTime.networkBack();
        }
      });
    }
  } catch (e) {
    records.warn('No network state listener', { error: String(e) });
  }
  // The listener hears of changes only: a TV that starts with no network is told so here, else its
  // channels would go through every try with "The connection to this channel keeps failing".
  try {
    var gateway = w.webapis && w.webapis.network;
    if (gateway && gateway.isConnectedToGateway && gateway.isConnectedToGateway() === false) {
      records.info('Network: no gateway at start', { t: Math.round(now()) });
      playback.networkChanged(false);
      connection.tell(false);
    }
  } catch (e) {
    records.warn('Network state at start not read', { error: String(e) });
  }

  window.onerror = function (message, source, line) {
    records.error('Script error: ' + message, { source: String(source), line: line });
    return false;
  };

  // A promise that fails with no one to hear it would otherwise vanish (Chromium 49 and later say so).
  window.addEventListener('unhandledrejection', function (e: any) {
    var reason = e && e.reason;
    records.error('Unhandled failure: ' + String(reason && reason.message ? reason.message : reason), {
      stack: reason && reason.stack ? String(reason.stack).slice(0, 600) : null
    });
  });

  // The TV's zone and the web engine's, which can differ: the times shown follow the TV's (timeFormat).
  records.info('Started', { build: w.MOTIONTV_BUILD || null, flavour: flavour(), keys: keys, time: timeZoneFacts() });
  // The exact time, checked on the internet; the TV's own until it answers (netTime).
  netTime.startChecking(function () { screen.refresh(); });
  var configured = importLocalConfig().then(function (note) {
    records.info(note);
  }, function (e) {
    records.error('config.local.json not applied', { error: String(e) });
  }).then(function () {
    // The single provider of earlier versions becomes the first saved playlist, once.
    records.info(migrateSingleProvider());
    screen.refresh();
  });
  collectInventory().then(function (inv) {
    inventory = inv;
    records.setDevice(inv.summary);
    records.addRaw({ kind: 'device', summary: inv.summary, values: inv.values });
    screen.refresh();
  }, function (e) {
    records.error('Device inventory failed', { error: String(e) });
  });

  return {
    playback: playback,
    player: player,
    screensaver: screensaver,
    keys: keys,
    exit: exit,
    inventory: function () { return inventory; },
    readyMs: function () { return readyMs; },
    configured: configured,
    watch: function (s: WatchScreen) { watch = s; },
    start: function (first: screen.Screen) {
      screen.start(document.getElementById('root')!, { playback: playback, exit: exit }, first);
      readyMs = Math.round(now());
      records.info('Ready ' + readyMs + ' ms after the page started loading');
    }
  };
}
