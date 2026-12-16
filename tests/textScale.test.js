// Text size on TV at 125 and 150 %, as FluxTV's ScaledText gives it on Android: Compose's font scale
// tables (FontScaleConverterFactory, 1.7.3), and the list's heights the phase E references measured.
var test = require('node:test');
var assert = require('node:assert');
var ts = require('../build/app/textScale');

test('sp at 100 % is the sp itself; below 1.03 the scale is linear', function () {
  assert.strictEqual(ts.spToDp(22, 1), 22);
  assert.strictEqual(ts.spToDp(20, 1.02), 20.4);
});

test('150 % reads its own table: 20 → 26, 22 → 27, 18 → 24, 30 sp and up unchanged', function () {
  assert.strictEqual(ts.spToDp(20, 1.5), 26);
  assert.strictEqual(ts.spToDp(22, 1.5), 27);
  assert.strictEqual(ts.spToDp(18, 1.5), 24);
  assert.strictEqual(ts.spToDp(30, 1.5), 30);
  assert.strictEqual(ts.spToDp(34, 1.5), 34);
  assert.strictEqual(ts.spToDp(8, 1.5), 12);
});

test('125 % lies between the 115 % and 130 % tables, two thirds of the way', function () {
  function near(a, b) { assert.ok(Math.abs(a - b) < 1e-9, a + ' ≈ ' + b); }
  near(ts.spToDp(20, 1.25), 23);
  near(ts.spToDp(22, 1.25), 24.5);
  near(ts.spToDp(18, 1.25), 21);
  near(ts.spToDp(27, 1.25), 28);
  near(ts.spToDp(23, 1.25), 25.25);
  near(ts.spToDp(34, 1.25), 34);
  assert.strictEqual(ts.spPx(44, 1.25), 49);
  assert.strictEqual(ts.spPx(40, 1.25), 46);
});

test('a scale past the last table grows linearly', function () {
  assert.strictEqual(ts.spToDp(20, 2.5), 50);
});

test('a line of Roboto, and of a symbol from Noto Sans Symbols, as Android and Chromium round them', function () {
  assert.strictEqual(ts.robotoLine(44), 52);
  assert.strictEqual(ts.robotoLine(36), 42);
  assert.strictEqual(ts.robotoLine(49), 57);
  assert.strictEqual(ts.robotoLine(54), 63);
  assert.strictEqual(ts.symbolLine(40), 55);
  assert.strictEqual(ts.symbolLine(46), 62);
  assert.strictEqual(ts.symbolLine(52), 71);
});

test('the list at 100, 125 and 150 %: the heights the Android references have', function () {
  var a = ts.layoutFor(100), b = ts.layoutFor(125), c = ts.layoutFor(150);
  // Header: the 34 sp clock does not grow, so the columns start at 166 px at every size.
  assert.deepStrictEqual([a.header, b.header, c.header], [80, 80, 80]);
  assert.deepStrictEqual([a.bodyTop, b.bodyTop, c.bodyTop], [166, 166, 166]);
  // Category rows: 95, 102, 109; channel rows on two lines: 142, 147, 160.
  assert.deepStrictEqual([a.categoryRow, b.categoryRow, c.categoryRow], [95, 102, 109]);
  assert.deepStrictEqual([a.twoLines, b.twoLines, c.twoLines], [142, 147, 160]);
  // With no programme line (no guide read): the least height, which the lines exceed only from 150 %.
  assert.deepStrictEqual([a.twoLinesBare, b.twoLinesBare, c.twoLinesBare], [142, 147, 153]);
  // The hint line: 55, 62, 71 px under 8 dp, a line of 1 dp and 8 dp; the columns end above them.
  assert.deepStrictEqual([a.bodyHeight, b.bodyHeight, c.bodyHeight], [771, 764, 755]);
  assert.deepStrictEqual([a.plainRow, a.logoRow], [100, 136]);
});
