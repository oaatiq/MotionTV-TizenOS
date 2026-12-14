// Cases from FluxTV's ChannelStepsTest.kt and StepRunTest.kt.
'use strict';
var test = require('node:test');
var assert = require('node:assert/strict');
var steps = require('../build/core/steps');

test('next and previous are the neighbours, and go round at either end', function () {
  assert.equal(steps.stepFrom(4, 1, 1), 2);
  assert.equal(steps.stepFrom(4, 1, -1), 0);
  assert.equal(steps.stepFrom(4, 3, 1), 0);
  assert.equal(steps.stepFrom(4, 0, -1), 3);
});

test('a channel not in the lineup steps to the first; none go nowhere', function () {
  assert.equal(steps.stepFrom(4, -1, 1), 0);
  assert.equal(steps.stepFrom(4, -1, -1), 0);
  assert.equal(steps.stepFrom(1, 0, 1), 0);
  assert.equal(steps.stepFrom(0, 0, 1), -1);
});

test('a lone step tunes at once; quick steps are a run', function () {
  var run = new steps.StepRun(400);
  assert.equal(run.step(10000, false), false);
  assert.equal(run.step(10300, false), true);
  assert.equal(run.step(10650, false), true);
  assert.equal(run.step(11100, false), false, 'a step after the pause is lone again');
  assert.equal(run.step(11200, true), true, 'a held key is always a run');
});

function heldSteps(holdMs, repeatMs) {
  var pace = new steps.HeldZapPace();
  pace.pressed(0);
  var found = [];
  for (var t = repeatMs; t <= holdMs; t += repeatMs) if (pace.repeat(t)) found.push(t);
  return found;
}

test('a key held under two seconds steps no further', function () {
  assert.deepEqual(heldSteps(1990, 33), []);
});

test('held on, it steps twice a second, then five, then ten', function () {
  var s = heldSteps(10000, 33);
  assert.equal(s.filter(function (t) { return t < 4000; }).length, 4);
  var mid = s.filter(function (t) { return t >= 4000 && t < 6000; }).length;
  assert.ok(mid >= 9 && mid <= 11, String(mid));
  var late = s.filter(function (t) { return t >= 6000 && t <= 10000; }).length;
  assert.ok(late >= 38 && late <= 42, String(late));
  assert.ok(s[0] >= 2000 && s[0] <= 2033);
});

test('the same hold steps as fast whatever the remote repeats', function () {
  var quick = heldSteps(10000, 25).length;
  var usual = heldSteps(10000, 50).length;
  assert.ok(Math.abs(quick - usual) <= 2);
  assert.ok(usual >= 52 && usual <= 56, String(usual));
});

test('a slow remote gets one step per repeat at most', function () {
  var s = heldSteps(10000, 108);
  for (var i = 1; i < s.length; i++) assert.ok(s[i] - s[i - 1] >= 108);
  assert.ok(s.filter(function (t) { return t >= 6000; }).length >= 36);
});

test('a late repeat does not bring a burst after it', function () {
  var pace = new steps.HeldZapPace();
  pace.pressed(0);
  var t = 0;
  while (t < 6500) { t += 33; pace.repeat(t); }
  t += 500;
  assert.equal(pace.repeat(t), true);
  assert.equal(pace.repeat(t + 33), false);
});

test('fast from four seconds', function () {
  var pace = new steps.HeldZapPace();
  pace.pressed(1000);
  assert.equal(pace.fast(4999), false);
  assert.equal(pace.fast(5000), true);
});
