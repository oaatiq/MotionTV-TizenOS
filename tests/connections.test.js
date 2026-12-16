// The connections an Xtream account allows, for loading the next channel in advance
// (sources.secondConnectionAllowed): the account's count of connections in use, taken by a sign-in
// while this TV plays, includes this TV's own, which are not counted against it.
'use strict';
var test = require('node:test');
var assert = require('node:assert/strict');
var page = require('./fakePage');
var xhr = require('./fakeXhr');

page.fake(true);
var store = require('../build/app/playlists');
var sources = require('../build/app/sources');
page.fake(false);

var LINK = 'http://panel.example:8080/get.php?username=anna&password=secret99&type=m3u_plus&output=ts';
var API = 'http://panel.example:8080/player_api.php?username=anna&password=secret99';

function panel(max, active) {
  var t = {};
  t[API] = { status: 200, body: JSON.stringify({ user_info: { auth: 1, status: 'Active', exp_date: null, max_connections: String(max), active_cons: String(active) }, server_info: {} }) };
  t[API + '&action=get_live_categories'] = { status: 200, body: JSON.stringify([{ category_id: '1', category_name: 'News' }]) };
  t[API + '&action=get_live_streams'] = { status: 200, body: JSON.stringify([{ name: 'News 24', stream_id: 11, category_id: '1' }, { name: 'Sport 1', stream_id: 12, category_id: '1' }]) };
  return t;
}

async function settle() {
  for (var i = 0; i < 40; i++) {
    page.advance(20);
    await new Promise(function (resolve) { setImmediate(resolve); });
  }
}

var PLAYLIST = { id: 'px', name: 'Panel', url: LINK, type: 'url', favorites: [], lastChannelStableId: null, guideUrl: '', account: null, startChannelStableId: null };

/** A sign-in of the account in use answering [max] screens, [active] in use, with this TV holding [own]. */
async function signIn(max, active, own) {
  page.reset();
  for (var k in page.storage) delete page.storage[k];
  store.reloadForTests();
  store.addPlaylist(JSON.parse(JSON.stringify(PLAYLIST)), true);
  xhr.install(panel(max, active));
  sources.countOwnConnections(typeof own === 'function' ? own : function () { return own; });
  var loading = sources.loadPlaylist(store.activePlaylist(), { old: [], loadedNow: true, onStep: function () {} });
  await settle();
  assert.equal((await loading).ok, true);
}

function done() {
  sources.countOwnConnections(function () { return 0; });
  xhr.remove();
  page.fake(false);
}

test('a sign-in while this TV plays a channel: its own connection is not another device\'s', async function () {
  try {
    await signIn(2, 1, 1);
    assert.equal(sources.secondConnectionAllowed(), true, 'two screens, the one in use this TV\'s');
    await signIn(2, 2, 2);
    assert.equal(sources.secondConnectionAllowed(), true, 'the channel on and the next one, both this TV\'s');
    await signIn(3, 2, 1);
    assert.equal(sources.secondConnectionAllowed(), true, 'three screens, one on another device');
  } finally { done(); }
});

test('connections in use on other devices still leave no room', async function () {
  try {
    await signIn(2, 1, 0);
    assert.equal(sources.secondConnectionAllowed(), false, 'nothing playing here: the one in use is another device\'s');
    await signIn(2, 2, 1);
    assert.equal(sources.secondConnectionAllowed(), false, 'one here, one elsewhere');
    await signIn(1, 0, 0);
    assert.equal(sources.secondConnectionAllowed(), false, 'one screen only');
  } finally { done(); }
});

test('a channel that stops during the sign-in counts as this TV\'s neither then nor after', async function () {
  try {
    var asks = 0;
    // Playing as the sign-in goes out; failed by the time it answers.
    await signIn(2, 1, function () { return asks++ === 0 ? 1 : 0; });
    assert.equal(sources.secondConnectionAllowed(), false);
  } finally { done(); }
});

test('a count kept by an earlier version, without this TV\'s own, reads as before', function () {
  page.reset();
  try {
    for (var k in page.storage) delete page.storage[k];
    store.reloadForTests();
    store.addPlaylist(JSON.parse(JSON.stringify(PLAYLIST)), true);
    page.storage['motiontv.poc.screens'] = JSON.stringify({ px: { max: 2, active: 1 } });
    assert.equal(sources.secondConnectionAllowed(), false);
    page.storage['motiontv.poc.screens'] = JSON.stringify({ px: { max: 2, active: 0 } });
    assert.equal(sources.secondConnectionAllowed(), true);
  } finally { done(); }
});
