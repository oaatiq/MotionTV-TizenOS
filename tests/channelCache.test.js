// The saved channel list (IndexedDB) against a stand-in database: every connection it opens is closed
// once its read or write is over, so that none build up over many loads.
'use strict';
var test = require('node:test');
var assert = require('node:assert/strict');
var page = require('./fakePage');
var cache = require('../build/app/channelCache');

function fakeDatabase(openAfterMs) {
  var state = { opened: 0, closed: 0, value: undefined };
  window.indexedDB = {
    open: function () {
      var request = {};
      state.opened++;
      var db = {
        objectStoreNames: { contains: function () { return true; } },
        close: function () { state.closed++; },
        transaction: function () {
          var tx = {
            objectStore: function () {
              return {
                get: function () { var g = {}; setTimeout(function () { g.result = state.value; g.onsuccess(); }, 0); return g; },
                put: function (v) { state.value = v; setTimeout(function () { tx.oncomplete(); }, 0); }
              };
            }
          };
          return tx;
        }
      };
      setTimeout(function () { request.result = db; request.onsuccess(); }, openAfterMs || 0);
      return request;
    }
  };
  return state;
}

/** Runs the hand-moved timers and the promises they settle, a few rounds. */
async function settle() {
  for (var i = 0; i < 6; i++) {
    page.advance(0);
    await new Promise(function (r) { setImmediate(r); });
  }
}

test('each read and each write closes the connection it opened', async function () {
  page.reset();
  var db = fakeDatabase();
  try {
    var list = { source: 'm3u:x', savedAt: 1, message: 'ok', entries: [] };
    var saving = cache.save(list);
    await settle();
    assert.equal(await saving, true);
    var reading = cache.readSaved('m3u:x');
    await settle();
    assert.deepEqual(await reading, list);
    var other = cache.readSaved('m3u:other');
    await settle();
    assert.equal(await other, null, "another provider's list is not given");
    assert.equal(db.opened, 3);
    assert.equal(db.closed, 3);
    assert.equal(page.pending(), 0, 'no give-up timer left waiting once the work is done');
  } finally {
    delete window.indexedDB;
    page.fake(false);
  }
});

test('a database that opens after the cache gave up on it is closed, not left open', async function () {
  page.reset();
  var db = fakeDatabase(5000);
  try {
    var reading = cache.readSaved('m3u:x');
    page.advance(3000);
    await settle();
    assert.equal(await reading, null, 'given up after 3 s');
    page.advance(2000);
    await settle();
    assert.equal(db.opened, 1);
    assert.equal(db.closed, 1);
  } finally {
    delete window.indexedDB;
    page.fake(false);
  }
});
