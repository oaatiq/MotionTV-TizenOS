// The developer build (decision D-07, docs/parity): the probe's home first, with its tests and
// measurements of phases 0 and 1, Setup, the records and the device inventory, and from it Watch TV,
// which is MotionTV's TV, Settings and all, exactly as the viewer build has them. Back on TV with no
// channels comes back here. Built with: npm run build:dev (tools/bundle.js --developer).

import { now } from '../platform/clock';
import { M3uEntry } from '../core/m3u';
import { TEST_START_LIMIT_MS } from '../core/recovery';
import * as records from './records';
import { RunContext } from './nettests';
import { boot } from './boot';
import { makeShell } from './shell';
import { show, refresh, currentScreen } from './screen';
import * as ui from './ui';
import { useSetupProvider } from './playlists';

var app = boot();
var playback = app.playback;
var testsShown: ui.TestsScreen | null = null;
var home: ui.HomeScreen;
var shell = makeShell(app, { backWithoutChannels: goHome });
var watch = shell.watch;

function goHome(): void {
  show(home);
}

home = new ui.HomeScreen({
  watch: function () { return watch; },
  tests: function (phase) { testsShown = new ui.TestsScreen(phase, goHome); return testsShown; },
  setup: function () { return new ui.SetupScreen(goHome, function () { useSetupProvider(); watch.invalidate(); }); },
  results: function () { return new ui.ResultsScreen(goHome); },
  device: function () {
    return new ui.InfoScreen('Device inventory', function () {
      var inventory = app.inventory();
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
  playback.play({ stableId: 'reference', number: 0, name: 'Reference stream', group: 'AVPlay check', entry: entry, key: 'reference' }, now(), 'reference', 'P0-03');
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
  return { runId: stamp(), playReference: playReference, launch: { readyMs: app.readyMs() }, keys: app.keys };
}

ui.useProbe({ inventory: app.inventory, context: context });
// The probe's screens show the records as they come; TV and Settings have nothing to redraw for them.
records.onChange(function () {
  var s = currentScreen();
  if (s !== watch && s !== shell.admin && s !== shell.starting) refresh();
});
app.start(home);
