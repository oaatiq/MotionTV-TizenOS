// Saved playlists as Android MotionTV keeps them (SettingsRepository, SinglePlaylistMigration,
// AppViewModel.defaultName / sameLink / linkProblem): docs/parity/02 SET-01..03, SET-17, IPTV-01.
'use strict';
var test = require('node:test');
var assert = require('node:assert/strict');
var page = require('./fakePage');
var settings = require('../build/app/settings');
var store = require('../build/app/playlists');
var redact = require('../build/core/redact');

var KEY = 'motiontv.playlists';

function fresh(stored) {
  delete page.storage[KEY];
  if (stored !== undefined) page.storage[KEY] = typeof stored === 'string' ? stored : JSON.stringify(stored);
  settings.update({ source: 'm3u', m3uUrl: '', xtreamServer: '', xtreamUser: '', xtreamPassword: '', lastChannelKey: '' });
  store.reloadForTests();
}

function saved(id, url, name) {
  return { id: id, name: name || id, url: url, type: 'url', favorites: [], lastChannelStableId: null, guideUrl: '', account: null, startChannelStableId: null };
}

test('no store yet and no provider: nothing is set, Settings opens on Playlists', function () {
  fresh();
  assert.equal(store.migrateSingleProvider(), 'playlists: none yet');
  assert.equal(store.isConfigured(), false);
  assert.equal(store.activePlaylist(), null);
  assert.equal(store.refreshIntervalHours(), 12);
  assert.equal(store.migrateSingleProvider(), 'playlists: saved', 'once only');
});

test('the provider of earlier versions becomes the first saved playlist, in use, with its last channel', function () {
  fresh();
  settings.update({ source: 'xtream', xtreamServer: 'provider.example:8080', xtreamUser: 'anna', xtreamPassword: 'secret99', lastChannelKey: 'News#UK' });
  store.migrateSingleProvider();
  var p = store.activePlaylist();
  assert.ok(p);
  assert.equal(p.name, 'provider.example');
  assert.match(p.url, /^http:\/\/provider\.example:8080\/get\.php\?username=anna&password=secret99/);
  assert.equal(store.isAccountLink(p.url, p.type), true);
  assert.equal(store.takeLegacyLastChannel(), 'News#UK');
  assert.equal(store.takeLegacyLastChannel(), null, 'taken once');
  // The account's password never reaches a record.
  assert.equal(redact.redact('signing in with secret99 as anna'), 'signing in with *** as ***');
});

test('an unreadable store reads as none', function () {
  fresh('{not json');
  assert.equal(store.playlists().length, 0);
  assert.equal(store.isConfigured(), false);
});

test('the first playlist is in use; another is only saved; the one in use is never deleted', function () {
  fresh({ playlists: [] });
  store.addPlaylist(saved('a', 'http://one.example/list.m3u'), true);
  store.addPlaylist(saved('b', 'http://two.example/list.m3u'), false);
  assert.equal(store.activePlaylist().id, 'a');
  assert.equal(store.deletePlaylist('a'), false);
  store.setActivePlaylist('b');
  assert.equal(store.deletePlaylist('a'), true);
  assert.deepEqual(store.playlists().map(function (p) { return p.id; }), ['b']);
  // Kept as written, and read back the same.
  store.reloadForTests();
  assert.equal(store.activePlaylist().id, 'b');
});

test('favorites and the last channel are each playlist\'s own', function () {
  fresh({ playlists: [] });
  store.addPlaylist(saved('a', 'http://one.example/list.m3u'), true);
  store.addPlaylist(saved('b', 'http://two.example/list.m3u'), false);
  store.toggleFavorite('a', 'id:news');
  store.toggleFavorite('a', 'u:film');
  store.toggleFavorite('a', 'id:news');
  store.setLastChannel('b', 'u:film');
  assert.deepEqual(store.playlistById('a').favorites, ['u:film']);
  assert.deepEqual(store.playlistById('b').favorites, []);
  assert.equal(store.playlistById('b').lastChannelStableId, 'u:film');
  assert.equal(store.playlistById('a').lastChannelStableId, null);
});

test('a link must start with http:// or https://', function () {
  assert.equal(store.linkProblem('http://a.example/x.m3u'), null);
  assert.equal(store.linkProblem('HTTPS://a.example/x.m3u'), null);
  assert.equal(store.linkProblem('a.example/x.m3u'), 'That is not a playlist link: a playlist link starts with http:// or https://.');
  assert.equal(store.linkProblem('ftp://a.example/x.m3u'), 'That is not a playlist link: a playlist link starts with http:// or https://.');
});

test('the same account however its link is written is saved already; another user is not', function () {
  var p = saved('a', 'http://provider.example:8080/get.php?username=anna&password=one&type=m3u_plus&output=ts');
  assert.equal(store.sameLink(p, p.url, 'url'), true);
  assert.equal(store.sameLink(p, 'http://provider.example:8080/player_api.php?password=two&username=anna', 'url'), true);
  assert.equal(store.sameLink(p, 'http://provider.example:8080/get.php?username=bob&password=one', 'url'), false);
  assert.equal(store.sameLink(p, 'http://provider.example:9090/get.php?username=anna&password=one', 'url'), false);
  assert.equal(store.sameLink(saved('m', 'http://a.example/list.m3u'), 'http://a.example/list.m3u?x=1', 'url'), false);
});

test('a playlist added without a name is named after its provider, told apart from the others', function () {
  var list = [saved('a', 'http://x', 'provider.example'), saved('b', 'http://y', 'provider.example (2)')];
  assert.equal(store.defaultName('http://www.other.example/list.m3u', list), 'other.example');
  assert.equal(store.defaultName('http://provider.example/list.m3u', list), 'provider.example (3)');
  assert.equal(store.defaultName('http://provider.example/list.m3u', [list[0]]), 'provider.example (2)');
});
