// The channel list saved on the TV (sources.ts over channelCache.ts): one slot, written once no channel
// is starting. The newest list loaded is the one left in it, whatever order the waits end in, and a
// background refresh of a playlist no longer in use writes nothing.
'use strict';
var test = require('node:test');
var assert = require('node:assert/strict');
var page = require('./fakePage');
var xhr = require('./fakeXhr');

page.fake(true);
var quiet = require('../build/app/quiet');
var sources = require('../build/app/sources');
page.fake(false);

var LINK_A = 'http://provider-a.example/family.m3u';
var LINK_B = 'http://provider-b.example/sports.m3u';
var M3U_A = '#EXTM3U\n#EXTINF:-1 group-title="News",News One\nhttp://media.a/1.ts\n';
var M3U_B = '#EXTM3U\n#EXTINF:-1 group-title="Sport",Bee One\nhttp://media.b/1.ts\n';

function playlist(id, url) {
  return { id: id, name: id, url: url, type: 'url', favorites: [], lastChannelStableId: null, guideUrl: '', account: null, startChannelStableId: null };
}

/** An IndexedDB with one store, answering on the page's clock; [writes] lists each list put, in order. */
function fakeDatabase() {
  var state = { value: undefined, writes: [] };
  window.indexedDB = {
    open: function () {
      var request = {};
      var db = {
        objectStoreNames: { contains: function () { return true; } },
        close: function () {},
        transaction: function () {
          var tx = {
            objectStore: function () {
              return {
                get: function () { var g = {}; setTimeout(function () { g.result = state.value; g.onsuccess(); }, 0); return g; },
                put: function (v) { state.value = v; state.writes.push(v.source); setTimeout(function () { tx.oncomplete(); }, 0); }
              };
            }
          };
          return tx;
        }
      };
      setTimeout(function () { request.result = db; request.onsuccess(); }, 0);
      return request;
    }
  };
  return state;
}

/** Moves the page's clock on [ms], 1 ms at a time, letting the promises each step settles run. */
async function step(ms) {
  for (var i = 0; i < ms; i++) {
    page.advance(1);
    await new Promise(function (resolve) { setImmediate(resolve); });
  }
}

function setup() {
  page.reset();
  quiet.resetForTests();
  var state = { starting: false, asked: [] };
  // Each look at whether a channel is starting is noted, to know when a waiting save looked last.
  quiet.holdWhile(function () { state.asked.push(page.clock.t); return state.starting; });
  var table = {};
  table[LINK_A] = { status: 200, body: M3U_A };
  table[LINK_B] = { status: 200, body: M3U_B };
  xhr.install(table);
  return { state: state, db: fakeDatabase() };
}

function done() {
  xhr.remove();
  delete window.indexedDB;
  quiet.resetForTests();
  page.fake(false);
}

function options(extra) {
  var o = { old: [], loadedNow: false, onStep: function () {} };
  for (var k in extra) o[k] = extra[k];
  return o;
}

test('a list kept while an older one waits for a channel is the one written, and the only one', async function () {
  var s = setup();
  try {
    // Family loads as a channel starts: its list waits.
    s.state.starting = true;
    var a = sources.loadPlaylist(playlist('pa', LINK_A), options({}));
    await step(50);
    assert.equal((await a).ok, true);
    assert.deepEqual(s.db.writes, [], 'Family waits');
    // The channel plays just after the waiting save last looked; Sports loads and is kept before the
    // save looks again, 100 ms after the last time.
    var lastLook = s.state.asked[s.state.asked.length - 1];
    await step(lastLook + 1 - page.clock.t);
    s.state.starting = false;
    var b = sources.loadPlaylist(playlist('pb', LINK_B), options({}));
    await step(40);
    assert.equal((await b).ok, true);
    await step(200);
    assert.equal(s.db.value.source, 'pb', 'the newer list stays');
    assert.deepEqual(s.db.writes, ['pb'], 'the older one, replaced while it waited, is never written');
  } finally { done(); }
});

test('lists are written one at a time, the newest last', async function () {
  var s = setup();
  try {
    sources.loadPlaylist(playlist('pa', LINK_A), options({}));
    await step(11);
    // Family is being written (IndexedDB is opening) as Sports loads.
    sources.loadPlaylist(playlist('pb', LINK_B), options({}));
    await step(200);
    assert.equal(s.db.value.source, 'pb');
    assert.deepEqual(s.db.writes, ['pa', 'pb']);
  } finally { done(); }
});

test('a refresh that ends after another playlist came into use writes nothing', async function () {
  var s = setup();
  try {
    sources.loadPlaylist(playlist('pb', LINK_B), options({}));
    await step(100);
    var stale = sources.loadPlaylist(playlist('pa', LINK_A), options({ saveIf: function () { return false; } }));
    await step(100);
    assert.equal((await stale).ok, true, 'its channels load all the same');
    assert.deepEqual(s.db.writes, ['pb'], 'the list in use stays saved');
  } finally { done(); }
});
