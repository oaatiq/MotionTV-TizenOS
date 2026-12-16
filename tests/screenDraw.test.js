// The screen's draws (src/app/screen.ts): refresh() draws once soon for many changes in a row, and a
// draw made at once meanwhile (a channel change, as the channel is handed to AVPlay) calls that one
// off, so the page is not built a second time while the channel starts.
'use strict';
var test = require('node:test');
var assert = require('node:assert/strict');
var page = require('./fakePage');

page.fake(true);
global.document.getElementById = function () { return null; };
var screen = require('../build/app/screen');
page.fake(false);

function setup() {
  page.reset();
  var counted = { draws: 0 };
  var root = { innerHTML: '', className: '', querySelectorAll: function () { return []; } };
  screen.start(root, { playback: {}, exit: function () {} }, {
    render: function () { counted.draws++; return '<p>' + counted.draws + '</p>'; },
    key: function () { return false; }
  });
  counted.draws = 0;
  return counted;
}

test('many refreshes in a row draw once', function () {
  var counted = setup();
  try {
    screen.refresh();
    screen.refresh();
    page.advance(30);
    screen.refresh();
    page.advance(100);
    assert.equal(counted.draws, 1);
  } finally { page.fake(false); }
});

test('a draw made at once calls off the one a refresh asked for', function () {
  var counted = setup();
  try {
    screen.refresh();
    page.advance(20);
    screen.drawNow();
    assert.equal(counted.draws, 1);
    page.advance(200);
    assert.equal(counted.draws, 1, 'not drawn again 60 ms after the refresh');
    assert.equal(page.pending(), 0);
    screen.refresh();
    page.advance(100);
    assert.equal(counted.draws, 2, 'a later refresh draws as before');
  } finally { page.fake(false); }
});
