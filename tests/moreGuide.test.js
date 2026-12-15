// What the channel list says of a channel's programmes: Android's MoreGuideTest, case for case
// (UX-27, UX-38, UX-39).
'use strict';
var test = require('node:test');
var assert = require('node:assert/strict');
var m = require('../build/core/moreGuide');
var x = require('../build/core/xmltv');

var minute = 60000;
var news = { s: 0, e: 30 * minute, t: 'News' };
var film = { s: 30 * minute, e: 120 * minute, t: 'Film' };
var late = { s: 150 * minute, e: 180 * minute, t: 'Late news' };

test('readiness: a guide for this playlist is ready, even while a new one loads or failed', function () {
  assert.equal(m.guideReadiness(1, 'p1', 'p1', false, null, true), 'READY');
  assert.equal(m.guideReadiness(1, 'p1', 'p1', true, null, true), 'READY');
  assert.equal(m.guideReadiness(1, 'p1', 'p1', false, 'timed out', true), 'READY');
  // Without one: loading until a try fails.
  assert.equal(m.guideReadiness(0, null, 'p1', false, null, true), 'LOADING');
  assert.equal(m.guideReadiness(0, null, 'p1', true, 'timed out', true), 'LOADING');
  assert.equal(m.guideReadiness(0, null, 'p1', false, 'timed out', true), 'FAILED');
  // Another playlist's guide is not this one's.
  assert.equal(m.guideReadiness(1, 'p2', 'p1', false, null, true), 'LOADING');
  // A playlist that names no guide has none.
  assert.equal(m.guideReadiness(0, null, 'p1', false, null, false), 'NONE_SET');
  assert.equal(m.guideReadiness(0, null, 'p1', false, 'old', false), 'NONE_SET');
});

test('More: the programme on now, or each reason for none told apart', function () {
  var more = m.moreGuideFor('READY', true, { now: news, next: film });
  assert.equal(more.showing, true);
  assert.equal(more.now, news);
  assert.equal(more.next, film);
  assert.equal(m.moreGuideFor('NONE_SET', false, null).gap, 'NO_GUIDE_SET');
  assert.equal(m.moreGuideFor('LOADING', false, null).gap, 'LOADING');
  assert.equal(m.moreGuideFor('FAILED', false, null).gap, 'COULD_NOT_LOAD');
  assert.equal(m.moreGuideFor('READY', false, null).gap, 'NO_MATCH');
  assert.equal(m.moreGuideFor('READY', true, null).gap, 'NOTHING_NOW');
  var withNext = m.moreGuideFor('READY', true, { now: null, next: late });
  assert.equal(withNext.gap, 'NOTHING_NOW');
  assert.equal(withNext.next, late);
  assert.equal(m.moreGuideFor('READY', true, null).next, null);
  ['NONE_SET', 'LOADING', 'FAILED'].forEach(function (r) {
    assert.equal(m.moreGuideFor(r, true, { now: null, next: late }).next, null);
  });
});

test('More: from the guide itself', function () {
  var g = x.guideOf([{ keys: ['n:m6'], programmes: [news, film, late] }], 1, [], 'p1', {});
  var m6 = { name: 'M6', tvgId: null, tvgName: null, guideShiftMin: null };
  function at(ms) {
    var nn = g.nowAndNext(m6, ms);
    return m.moreGuideFor('READY', nn !== null || g.programmesFor(m6) !== null, nn);
  }
  assert.equal(at(10 * minute).now.t, 'News');
  assert.equal(at(30 * minute).now.t, 'Film');
  var gap = at(130 * minute);
  assert.equal(gap.gap, 'NOTHING_NOW');
  assert.equal(gap.next.t, 'Late news');
  var over = at(200 * minute);
  assert.equal(over.gap, 'NOTHING_NOW');
  assert.equal(over.next, null);
  var other = { name: 'Unknown', tvgId: null, tvgName: null, guideShiftMin: null };
  assert.equal(m.moreGuideFor('READY', g.programmesFor(other) !== null, g.nowAndNext(other, 10 * minute)).gap, 'NO_MATCH');
});

test('the words for each reason', function () {
  assert.equal(m.gapMessage('NO_GUIDE_SET').heading, 'Programme information unavailable');
  assert.equal(m.gapMessage('NO_GUIDE_SET').line, 'This playlist has no TV guide.');
  assert.equal(m.gapMessage('NO_MATCH').line, 'No TV guide information is available for this channel.');
  assert.equal(m.gapMessage('COULD_NOT_LOAD').line, 'The TV guide could not be loaded. MotionTV will try again automatically.');
  assert.equal(m.gapMessage('LOADING').heading, 'Loading programme information');
  assert.equal(m.gapMessage('LOADING').line, 'You can watch TV while the guide loads.');
  assert.equal(m.gapMessage('NOTHING_NOW').line, 'No programme information is available for the current time.');
  var lines = {};
  ['NO_GUIDE_SET', 'NO_MATCH', 'COULD_NOT_LOAD', 'LOADING', 'NOTHING_NOW'].forEach(function (g) { lines[m.gapMessage(g).line] = true; });
  assert.equal(Object.keys(lines).length, 5);
});

test('the time left, and how much has gone', function () {
  assert.equal(m.timeLeftText(15 * minute, 0), '15 min left');
  assert.equal(m.timeLeftText(30000, 0), '1 min left');
  assert.equal(m.timeLeftText(15 * minute, 1), '15 min left');
  assert.equal(m.timeLeftText(59 * minute, 0), '59 min left');
  assert.equal(m.timeLeftText(60 * minute, 0), '1 h left');
  assert.equal(m.timeLeftText(100 * minute, 0), '1 h 40 min left');
  assert.equal(m.timeLeftText(120 * minute, 0), '2 h left');
  assert.equal(m.timeLeftText(10 * minute, 10 * minute), null);
  assert.equal(m.timeLeftText(10 * minute, 11 * minute), null);
  assert.equal(m.programmeProgress(news, -minute), 0);
  assert.ok(Math.abs(m.programmeProgress(news, 15 * minute) - 0.5) < 0.001);
  assert.equal(m.programmeProgress(news, 40 * minute), 1);
  assert.equal(m.programmeProgress({ s: 5, e: 5, t: 'Blip' }, 10), 1);
});
