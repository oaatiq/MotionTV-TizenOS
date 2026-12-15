// Android MotionTV's StartChannelTest, ChannelStepsTest (stepFrom) and LineupTest, on the port in
// src/core/startChannel.ts.
'use strict';
var test = require('node:test');
var assert = require('node:assert/strict');
var sc = require('../build/core/startChannel');

function channel(n) { return { stableId: 'id' + n, number: n, name: 'Channel ' + n }; }
function ids(list) { return list.map(function (c) { return c.stableId; }); }
function id(c) { return c ? c.stableId : null; }

// Numbers with a gap, as a refresh leaves them when the provider drops a channel.
var channels = [channel(1), channel(2), channel(5), channel(7)];

test('TV opens on the channel chosen, else the last one watched, else the first', function () {
  assert.equal(id(sc.startChannelOf(channels, 'id5', null)), 'id5');
  assert.equal(id(sc.startChannelOf(channels, 'id5', 'id2')), 'id2');
  assert.equal(id(sc.startChannelOf(channels, 'id5', 'gone')), 'id5');
  assert.equal(id(sc.startChannelOf(channels, null, null)), 'id1');
  assert.equal(id(sc.startChannelOf(channels, 'gone', 'gone too')), 'id1');
  assert.equal(sc.startChannelOf([], 'id5', 'id2'), null);
});

test('Settings says where the chosen channel stands', function () {
  var favorites = channels.filter(function (c) { return c.number <= 2; });
  assert.equal(sc.startChannelState(false, 'id2', channels, channels), 'LAST_CHANNEL');
  assert.equal(sc.startChannelState(true, null, channels, channels), 'NONE_CHOSEN');
  assert.equal(sc.startChannelState(true, 'id2', channels, favorites), 'CHOSEN');
  assert.equal(sc.startChannelState(true, 'id5', channels, favorites), 'NOT_SHOWN');
  assert.equal(sc.startChannelState(true, 'gone', channels, channels), 'GONE');
  // While the channels load, nothing is said against the one chosen.
  assert.equal(sc.startChannelState(true, 'id2', [], []), 'CHOSEN');
});

test('A chosen channel starts with the one on, else the last one watched, else the first', function () {
  assert.equal(id(sc.firstChoiceOf(channels, 'id7', 'id5')), 'id7');
  assert.equal(id(sc.firstChoiceOf(channels, 'gone', 'id5')), 'id5');
  assert.equal(id(sc.firstChoiceOf(channels, null, null)), 'id1');
  assert.equal(sc.firstChoiceOf([], 'id7', 'id5'), null);
});

test('a number typed in the list goes to that channel, else the next one there is, else the last', function () {
  assert.equal(id(sc.channelAtNumber(channels, '5')), 'id5');
  assert.equal(id(sc.channelAtNumber(channels, '3')), 'id5');
  assert.equal(id(sc.channelAtNumber(channels, '0')), 'id1');
  assert.equal(id(sc.channelAtNumber(channels, '70')), 'id7');
  assert.equal(sc.channelAtNumber(channels, ''), null);
  assert.equal(sc.channelAtNumber([], '5'), null);
});

test('CH+ and CH− go to the neighbours in the lineup, round from the ends, from its first when the one on is not in it', function () {
  assert.equal(id(sc.stepInLineup(channels, 'id2', 1)), 'id5');
  assert.equal(id(sc.stepInLineup(channels, 'id2', -1)), 'id1');
  assert.equal(id(sc.stepInLineup(channels, 'id7', 1)), 'id1');
  assert.equal(id(sc.stepInLineup(channels, 'id1', -1)), 'id7');
  assert.equal(id(sc.stepInLineup(channels, null, 1)), 'id1');
  assert.equal(id(sc.stepInLineup(channels, 'gone', -1)), 'id1');
  assert.equal(id(sc.stepInLineup([channel(2)], 'id2', 1)), 'id2');
  assert.equal(sc.stepInLineup([], 'id2', 1), null);
});

test('favorites only: the lineup is the favorites, in the playlist\'s order, and all channels while none is marked', function () {
  var playlist = [];
  for (var n = 1; n <= 2000; n++) playlist.push(channel(n));
  assert.deepEqual(ids(sc.lineupOf(playlist, ['id700', 'id3'], true)), ['id3', 'id700']);
  assert.equal(sc.lineupOf(playlist, ['id3'], false), playlist);
  assert.equal(sc.lineupOf(playlist, [], true), playlist);
  assert.equal(sc.lineupOf(playlist, ['gone'], true), playlist);
});
