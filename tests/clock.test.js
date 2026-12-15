// The calibration clock's text: the UTC time of day to the millisecond, as summary.py reads it back.
'use strict';
var test = require('node:test');
var assert = require('node:assert/strict');
var clock = require('../build/platform/clock');

test('the calibration clock shows the UTC time of day with its milliseconds, zero-padded', function () {
  assert.equal(clock.utcClockText(Date.UTC(2026, 11, 15, 18, 2, 11, 482)), '18:02:11.482');
  assert.equal(clock.utcClockText(Date.UTC(2026, 11, 15, 3, 4, 5, 7)), '03:04:05.007');
  assert.equal(clock.utcClockText(Date.UTC(2026, 11, 15, 23, 59, 59, 60)), '23:59:59.060');
});
