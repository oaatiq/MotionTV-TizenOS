// Start-up: the remote's keys, the device inventory, the settings, then the home screen. Also the
// app's life on the TV: hidden (Home pressed, another app) stops the stream and frees the provider
// connection; shown again, the channel that was on plays again.

import { AvPlayer } from '../platform/avplay';
import { registerKeys, keyOf } from '../platform/keys';
import { collectInventory, isTizen, Inventory } from '../platform/device';
import { now } from '../platform/clock';
import { M3uEntry } from '../core/m3u';
import { TEST_START_LIMIT_MS } from '../core/recovery';
import * as records from './records';
import { importLocalConfig, settings } from './settings';
import { secondConnectionAllowed, explainRefusal } from './sources';
import { Playback } from './playback';
import { RunContext } from './nettests';
import * as ui from './ui';

var w = window;
var keys = registerKeys();
var player = new AvPlayer(w.webapis && w.webapis.avplay, w.webapis && w.webapis.avplaystore, function (message, data) {
  records.info(message, data);
});
var inventory: Inventory | null = null;
var readyMs: number | null = null;

function screensaver(on: boolean): void {
  var common = w.webapis && w.webapis.appcommon;
  if (!common || !common.setScreenSaver || !common.AppCommonScreenSaverState) return;
  try {
    common.setScreenSaver(on ? common.AppCommonScreenSaverState.SCREEN_SAVER_ON : common.AppCommonScreenSaverState.SCREEN_SAVER_OFF);
  } catch (e) {
    records.warn('Screen saver not changed', { error: String(e) });
  }
}

var playback = new Playback(player, ui.refresh, screensaver, function () {
  return settings().preloadNext && secondConnectionAllowed();
}, { explainRefusal: explainRefusal });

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

var testsShown: ui.TestsScreen | null = null;

var home: ui.HomeScreen;
var watch = new ui.WatchScreen(goHome, function () { openSetup(watch); });

function goHome(): void {
  ui.show(home);
}

function openSetup(from: ui.Screen): void {
  ui.show(new ui.SetupScreen(function () { ui.show(from); }, function () { watch.invalidate(); }));
}

home = new ui.HomeScreen({
  watch: function () { return watch; },
  tests: function (phase) { testsShown = new ui.TestsScreen(phase, goHome); return testsShown; },
  setup: function () { return new ui.SetupScreen(goHome, function () { watch.invalidate(); }); },
  results: function () { return new ui.ResultsScreen(goHome); },
  device: function () {
    return new ui.InfoScreen('Device inventory', function () {
      return ui.inventoryRows(inventory, function () {
        if (inventory) {
          records.addRaw({ kind: 'device', summary: inventory.summary, values: inventory.values });
          records.info('Inventory added to the records');
        }
      });
    }, goHome, 'What this TV tells an app about itself');
  },
  log: function () { return new ui.InfoScreen('Diagnostic log', ui.logRows, goHome, 'Newest first · credentials removed'); }
});

function stamp(): string {
  var d = new Date();
  function two(n: number): string { return n < 10 ? '0' + n : String(n); }
  return d.getFullYear() + two(d.getMonth() + 1) + two(d.getDate()) + '-' + two(d.getHours()) + two(d.getMinutes()) + two(d.getSeconds());
}

function playReference(url: string): Promise<any> {
  var shown = testsShown;
  if (shown) shown.setVideo('Phase 0 · AVPlay check: the reference stream should be playing');
  var entry: M3uEntry = {
    name: 'Reference stream', url: url, logo: null, group: 'AVPlay check', tvgId: null, tvgChno: null,
    userAgent: null, referer: null, idName: null, tvgName: null, guideShiftMin: null
  };
  playback.entered();
  playback.play({ number: 0, name: 'Reference stream', group: 'AVPlay check', entry: entry, key: 'reference' }, now(), 'reference', 'P0-03');
  // Waited out until AVPlay itself says whether it plays, so that a failure keeps AVPlay's own code.
  // Whether it was quick enough (20 s) is the check's to judge.
  return playback.outcome(TEST_START_LIMIT_MS + 1000).then(function (r) {
    return new Promise(function (resolve) {
      // Left on screen for a few seconds when it plays, for a person to see the picture and hear the sound.
      setTimeout(function () {
        playback.stop('AVPlay check done');
        if (shown) shown.setVideo('');
        resolve(r);
      }, r && r.succeeded ? 6000 : 0);
    });
  });
}

function context(): RunContext {
  return { runId: stamp(), playReference: playReference, launch: { readyMs: readyMs }, keys: keys };
}

// ---- keys ----

var held: { [code: number]: boolean } = {};

document.addEventListener('keydown', function (e: KeyboardEvent) {
  var t = now();
  var typing = ui.editing();
  var k = keyOf(e, !isTizen() && !typing);
  var repeat = !!e.repeat || !!held[e.keyCode];
  held[e.keyCode] = true;
  if (typing && k !== 'ok' && k !== 'done' && k !== 'cancel' && k !== 'back') return;
  if (ui.dispatch(k, 'down', repeat, t, e)) e.preventDefault();
}, true);

document.addEventListener('keyup', function (e: KeyboardEvent) {
  var t = now();
  held[e.keyCode] = false;
  var typing = ui.editing();
  var k = keyOf(e, !isTizen() && !typing);
  if (typing && k !== 'ok' && k !== 'done' && k !== 'cancel' && k !== 'back') return;
  if (ui.dispatch(k, 'up', false, t, e)) e.preventDefault();
}, true);

// ---- the app's life ----

document.addEventListener('visibilitychange', function () {
  if (document.hidden) {
    records.info('App hidden');
    if (ui.currentScreen() === watch) playback.stop('app hidden');
  } else {
    records.info('App visible again');
    if (ui.currentScreen() === watch) watch.resume();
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
      if (name === 'GATEWAY_DISCONNECTED') playback.networkChanged(false);
      else if (name === 'GATEWAY_CONNECTED') playback.networkChanged(true);
    });
  }
} catch (e) {
  records.warn('No network state listener', { error: String(e) });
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

// ---- start ----

records.info('Started', { build: w.MOTIONTV_BUILD || null, keys: keys });
importLocalConfig().then(function (note) {
  records.info(note);
  ui.refresh(); // the home screen names the provider and the lab just set
}, function (e) {
  records.error('config.local.json not applied', { error: String(e) });
});
collectInventory().then(function (inv) {
  inventory = inv;
  records.setDevice(inv.summary);
  records.addRaw({ kind: 'device', summary: inv.summary, values: inv.values });
  ui.refresh();
}, function (e) {
  records.error('Device inventory failed', { error: String(e) });
});
ui.start(document.getElementById('root')!, {
  playback: playback,
  inventory: function () { return inventory; },
  context: context,
  exit: exit
}, home);
readyMs = Math.round(now());
records.info('Ready ' + readyMs + ' ms after the page started loading');
