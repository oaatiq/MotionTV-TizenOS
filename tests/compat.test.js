// The oldest TVs this proof of concept aims at run Tizen 3.0 (2017), whose web engine is Chromium 47.
// TypeScript's ES5 target and ES5 library already refuse most newer JavaScript at compile time
// (String#includes, Object.values, padStart…). The DOM library does not: it declares what today's
// browsers have. This test catches the newer DOM calls and CSS that would fail or be ignored there.

'use strict';

var test = require('node:test');
var assert = require('node:assert');
var fs = require('fs');
var path = require('path');

function files(dir, ext) {
  var out = [];
  fs.readdirSync(dir).forEach(function (name) {
    var p = path.join(dir, name);
    if (fs.statSync(p).isDirectory()) out = out.concat(files(p, ext));
    else if (name.slice(-ext.length) === ext) out.push(p);
  });
  return out;
}

function stripComments(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

var SCRIPT_RULES = [
  [/\bURLSearchParams\b/, 'URLSearchParams (Chromium 49)'],
  [/\bnew URL\(/, 'the URL constructor (Chromium 32, but incomplete before 51); src/core/url.ts parses instead'],
  [/querySelectorAll\([^)]*\)\.forEach/, 'NodeList#forEach (Chromium 51)'],
  // (.before, .after and .append are left out: the names are common on the app's own objects.)
  [/\.(prepend|replaceWith)\(/, 'ChildNode/ParentNode convenience methods (Chromium 54)'],
  [/\bAbortController\b/, 'AbortController (Chromium 66)'],
  [/\basync\s+function\b|\bawait\s/, 'async/await (Chromium 55): TypeScript ES5 would need generators'],
  [/\bIntersectionObserver\b|\bResizeObserver\b/, 'observers (Chromium 51 / 64)']
];

var CSS_RULES = [
  [/var\(--/, 'CSS custom properties (Chromium 49)'],
  [/display:\s*grid/, 'CSS grid (Chromium 57)'],
  [/(^|[;{\s])gap:/, 'flex/grid gap (Chromium 84)'],
  [/position:\s*sticky/, 'position: sticky (Chromium 56)'],
  [/:focus-visible|:focus-within|:is\(|:where\(/, 'newer selectors'],
  [/aspect-ratio/, 'aspect-ratio (Chromium 88)'],
  [/inset:/, 'inset shorthand (Chromium 87)']
];

test('TypeScript sources use no DOM or JavaScript newer than Chromium 47', function () {
  var root = path.join(__dirname, '..', 'src');
  var found = [];
  files(root, '.ts').forEach(function (file) {
    if (/\.d\.ts$/.test(file)) return;
    var lines = stripComments(fs.readFileSync(file, 'utf8')).split('\n');
    lines.forEach(function (line, i) {
      SCRIPT_RULES.forEach(function (rule) {
        if (rule[0].test(line)) found.push(path.relative(root, file) + ':' + (i + 1) + ' ' + rule[1]);
      });
    });
  });
  assert.deepStrictEqual(found, []);
});

test('CSS uses nothing newer than Chromium 47', function () {
  var root = path.join(__dirname, '..', 'app', 'css');
  var found = [];
  files(root, '.css').forEach(function (file) {
    var lines = stripComments(fs.readFileSync(file, 'utf8')).split('\n');
    lines.forEach(function (line, i) {
      CSS_RULES.forEach(function (rule) {
        if (rule[0].test(line)) found.push(path.basename(file) + ':' + (i + 1) + ' ' + rule[1]);
      });
    });
  });
  assert.deepStrictEqual(found, []);
});

test('the bundle is ES5: no arrow functions, classes or let/const', function () {
  var bundle = path.join(__dirname, '..', 'app', 'js', 'app.js');
  var text = stripComments(fs.readFileSync(bundle, 'utf8'));
  // Strings could hold these characters, so they are blanked first. Template strings are not checked
  // here (a backtick in a regular expression looks the same); TypeScript's ES5 target emits none.
  var withoutStrings = text.replace(/'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"/g, "''");
  assert.ok(!/=>/.test(withoutStrings), 'arrow function');
  assert.ok(!/\bclass\s+[A-Za-z_$]/.test(withoutStrings), 'class');
  assert.ok(!/(^|[;{}\s(])(let|const)\s/.test(withoutStrings), 'let/const');
});
