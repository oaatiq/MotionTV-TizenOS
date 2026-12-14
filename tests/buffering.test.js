// How much video AVPlay gathers before a channel starts and after a stall, and how a TV that has
// settings from an earlier version comes to the new start buffer.
'use strict';
var test = require('node:test');
var assert = require('node:assert/strict');
var buffering = require('../build/core/buffering');

test('a channel starts after 1 s and plays on after a stall after 3 s', function () {
  assert.equal(buffering.START_BUFFER_S, 1);
  assert.deepEqual(buffering.bufferPlan(buffering.START_BUFFER_S), { play: 1, resume: 3 });
});

test('resuming never gathers less than starting', function () {
  assert.deepEqual(buffering.bufferPlan(2), { play: 2, resume: 3 });
  assert.deepEqual(buffering.bufferPlan(5), { play: 5, resume: 5 });
});

test("the TV's own buffering, or a value AVPlay cannot take, sets nothing", function () {
  assert.equal(buffering.bufferPlan(null), null);
  assert.equal(buffering.bufferPlan(0), null);
  assert.equal(buffering.bufferPlan(-1), null);
  assert.equal(buffering.bufferPlan(1.5), null);
  assert.equal(buffering.bufferPlan(NaN), null);
  assert.equal(buffering.bufferPlan('1'), null);
});

test('a first start gets the 1 s start buffer', function () {
  assert.equal(buffering.storedStartBuffer({}), 1);
  assert.equal(buffering.storedStartBuffer(null), 1);
});

test("an earlier version's default (the TV's own) becomes 1 s; a value chosen in Setup is kept", function () {
  assert.equal(buffering.storedStartBuffer({ bufferSeconds: null, m3uUrl: 'x' }), 1);
  assert.equal(buffering.storedStartBuffer({ bufferSeconds: 2 }), 2);
  assert.equal(buffering.storedStartBuffer({ bufferSeconds: 5 }), 5);
});

test("under the current name, the TV's default chosen in Setup stays chosen", function () {
  assert.equal(buffering.storedStartBuffer({ startBufferSeconds: null }), null);
  assert.equal(buffering.storedStartBuffer({ startBufferSeconds: 2, bufferSeconds: 5 }), 2);
  assert.equal(buffering.storedStartBuffer({ startBufferSeconds: 'x' }), 1);
});
