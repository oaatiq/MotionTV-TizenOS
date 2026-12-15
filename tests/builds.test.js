// The two builds from the same source (docs/parity, decision D-07): viewers get Android MotionTV's
// screens only; the developer build adds the probe's test and measurement screens in front of them.
'use strict';
var test = require('node:test');
var assert = require('node:assert/strict');
var fs = require('fs');
var path = require('path');
var execFileSync = require('child_process').execFileSync;

var root = path.join(__dirname, '..');

function bundle(developer) {
  var out = path.join(root, 'build', developer ? 'bundle-developer.js' : 'bundle-viewer.js');
  var args = [path.join(root, 'tools', 'bundle.js'), '--out', out];
  if (developer) args.push('--developer');
  execFileSync(process.execPath, args, { cwd: root, stdio: 'pipe' });
  var text = fs.readFileSync(out, 'utf8');
  var modules = [];
  var re = /^defs\["([^"]+)"\]/gm;
  var m;
  while ((m = re.exec(text))) modules.push(m[1]);
  return { text: text, modules: modules };
}

test('the viewer build has MotionTV\'s screens and none of the probe\'s', function () {
  var b = bundle(false);
  assert.match(b.text, /var MOTIONTV_FLAVOUR = "viewer";/);
  assert.match(b.text, /load\("app\/main"\);/);
  ['app/live', 'app/admin', 'app/starting', 'app/shell', 'app/screen', 'app/playback'].forEach(function (id) {
    assert.ok(b.modules.indexOf(id) >= 0, id + ' is in');
  });
  ['app/ui', 'app/nettests', 'app/devmain', 'core/classify'].forEach(function (id) {
    assert.equal(b.modules.indexOf(id), -1, id + ' is left out');
  });
  assert.doesNotMatch(b.text, /MotionTV Probe|Phase 1 tests/, 'no word of the probe\'s screens');
});

test('the developer build starts on the probe\'s home, with MotionTV\'s screens behind it', function () {
  var b = bundle(true);
  assert.match(b.text, /var MOTIONTV_FLAVOUR = "developer";/);
  assert.match(b.text, /load\("app\/devmain"\);/);
  ['app/ui', 'app/nettests', 'app/live', 'app/admin', 'app/shell'].forEach(function (id) {
    assert.ok(b.modules.indexOf(id) >= 0, id + ' is in');
  });
  assert.equal(b.modules.indexOf('app/main'), -1);
});
