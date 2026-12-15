// The results summary (tools/probe-lab/summary.py) on a few made-up records: P50 and P95 by kind of
// change and by start buffer, and a filmed calibration matched to its tunes. Skipped without python3.
'use strict';
var test = require('node:test');
var assert = require('node:assert/strict');
var fs = require('fs');
var os = require('os');
var path = require('path');
var childProcess = require('child_process');

var SUMMARY = path.join(__dirname, '..', 'tools', 'probe-lab', 'summary.py');
var python = childProcess.spawnSync('python3', ['--version']);
var skip = python.error ? 'python3 is not installed' : false;

// 18:02:10.000 UTC on 2026-12-15, in ms since 1970.
var BASE = Date.UTC(2026, 11, 15, 18, 2, 10, 0);

function tune(n, reason, switchMs, preload, buffer) {
  var selected = BASE + n * 10000;
  return {
    kind: 'tune', tvModel: 'UA55AU7000', buildAccess: 'public', channel: 'C' + n, playbackSucceeded: true,
    startupMs: reason === 'start' ? switchMs : null, channelSwitchMs: reason === 'start' ? null : switchMs,
    firstReportFromTuneMs: switchMs - 20,
    timing: {
      reason: reason, selectedWallMs: selected, firstReportWallMs: selected + switchMs, buffer: buffer,
      closePreviousMs: 300, preparedMs: switchMs - 100, firstPlaytimeMs: switchMs - 20, playtimeAdvancedMs: switchMs + 480,
      preload: preload ? { heldMs: 5000, prepared: true } : null
    }
  };
}

function run(lines, csv) {
  var dir = fs.mkdtempSync(path.join(os.tmpdir(), 'motiontv-summary-'));
  var results = path.join(dir, 'a.jsonl');
  fs.writeFileSync(results, lines.map(function (r) { return JSON.stringify(r); }).join('\n') + '\n');
  var args = [SUMMARY];
  if (csv) {
    fs.writeFileSync(path.join(dir, 'film.csv'), csv);
    args.push('--calibration', path.join(dir, 'film.csv'));
  }
  args.push(results);
  var out = childProcess.spawnSync('python3', ['-I'].concat(args), { encoding: 'utf8' });
  assert.equal(out.status, 0, out.stderr);
  return out.stdout;
}

var ONE = { play: 1, resume: 3 };
var TWO = { play: 2, resume: 3 };

test('tune times by kind of change, with P50 and P95 for each step', { skip: skip }, function () {
  var out = run([
    tune(0, 'start', 3100, false, ONE),
    tune(1, 'switch', 500, true, ONE), tune(2, 'switch', 600, true, ONE), tune(3, 'switch', 550, true, ONE),
    tune(4, 'switch', 3000, false, ONE), tune(5, 'list', 2900, false, ONE)
  ]);
  assert.match(out, /\| CH\+\/CH−, loaded in advance \| 3 \| 550 \/ 600 \| 300 \/ 300 \| 450 \/ 500 \| 530 \/ 580 \| 1030 \/ 1080 \|/);
  assert.match(out, /\| CH\+\/CH−, from nothing \| 1 \| 3000 \/ 3000 \|/);
  assert.match(out, /\| Picked from the list \| 1 \| 2900 \/ 2900 \|/);
  assert.match(out, /\| Startup \(first channel in Watch\) \| 1 \| 3100 \/ 3100 \|/);
});

test('starts and stalls by start buffer, with the stalls that began while the next channel loaded', { skip: skip }, function () {
  var out = run([
    tune(0, 'switch', 2000, false, ONE), tune(1, 'switch', 3000, false, TWO), tune(2, 'switch', 500, true, ONE),
    { kind: 'watched', tvModel: 'UA55AU7000', startBufferS: 1, watchedMs: 1800000, rebuffers: 3, rebufferMs: 18000, stallsWhileLoadingNext: 1 },
    { kind: 'watched', tvModel: 'UA55AU7000', startBufferS: 2, watchedMs: 3600000, rebuffers: 1, rebufferMs: 3600, stallsWhileLoadingNext: 0 }
  ]);
  assert.match(out, /\| 1 s \| 1 \| 2000 \/ 2000 \| 30\.0 min \| 3 \| 6\.0 \| 1\.00 % \| 1 \|/, 'the start loaded in advance is not a start from nothing');
  assert.match(out, /\| 2 s \| 1 \| 3000 \/ 3000 \| 60\.0 min \| 1 \| 1\.0 \| 0\.10 % \| 0 \|/);
});

test('a filmed calibration is matched to its tunes by the banner, and gives the visible picture', { skip: skip }, function () {
  var out = run([tune(1, 'switch', 500, true, ONE), tune(2, 'switch', 3000, false, ONE)],
    'banner,picture\n' +
    '18:02:20.016,18:02:21.020\n' + // tune 1: selected 18:02:20.000, first report 20.500
    '18:02:30.020,18:02:33.600\n' + // tune 2: selected 18:02:30.000, first report 33.000
    '18:05:00.000,18:05:01.000\n'); // no tune
  assert.match(out, /2 change\(s\) matched, 1 not/);
  assert.match(out, /\| CH\+\/CH−, loaded in advance \| 1 \| 1020 \/ 1020 \| 520 \/ 520 \|/);
  assert.match(out, /\| CH\+\/CH−, from nothing \| 1 \| 3600 \/ 3600 \| 600 \/ 600 \|/);
});

test('sound checks and the audio of each watched channel', { skip: skip }, function () {
  var out = run([
    tune(1, 'switch', 2000, false, ONE),
    { kind: 'sound-check', tvModel: 'UA55AU7000', at: '2026-12-15T18:10:00.000Z', channel: 'Chada TV', watchedMs: 65000,
      audio: null, audioAtStart: '#1 AAC 2ch ara', audioTracks: ['#1 AAC 2ch ara', '#2 AAC 2ch'], eventCount: 3,
      audioChanges: [{ afterMs: 35000, from: '#1 AAC 2ch ara', to: null, on: 'timer' }] },
    { kind: 'watched', tvModel: 'UA55AU7000', channel: 'Chada TV', audioTracks: ['#1 AAC 2ch ara', '#2 AAC 2ch'], audioAtEnd: null,
      audioChanges: [{ afterMs: 35000, from: '#1 AAC 2ch ara', to: null, on: 'timer' }] },
    { kind: 'watched', tvModel: 'UA55AU7000', channel: 'Chada TV', audioTracks: ['#1 AAC 2ch ara'], audioAtEnd: '#1 AAC 2ch ara', audioChanges: [] },
    { kind: 'watched', tvModel: 'UA55AU7000', channel: 'Chada TV', audioTracks: [], audioKnown: false, audioAtEnd: null, audioChanges: [] }
  ]);
  assert.match(out, /\| 2026-12-15T18:10:00\.000Z \| Chada TV \| 65 s \| none \| #1 AAC 2ch ara \| #1 AAC 2ch ara; #2 AAC 2ch \| 35 s: #1 AAC 2ch ara → none \| 3 \|/);
  assert.match(out, /\| Chada TV \| 3 \| 1 \| 1 \| 1 \|/, 'audio AVPlay never described is not counted as none');
});
