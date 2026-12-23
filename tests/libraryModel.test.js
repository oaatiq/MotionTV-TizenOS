// Movies and Series' model (app/libraryModel): what is read, what is kept, what is tried again, and that
// nothing asked for before is ever shown in place of what is asked for now.
'use strict';
var test = require('node:test');
var assert = require('node:assert/strict');
var page = require('./fakePage');
page.fake(true);
var Model = require('../build/app/libraryModel').LibraryModel;
var modelModule = require('../build/app/libraryModel');
var Store = require('../build/app/catalogueStore').CatalogueStore;
var progress = require('../build/app/watchProgress');
var connection = require('../build/app/connection');
var xtream = require('../build/core/xtream');
page.fake(false);

var LOGIN = xtream.loginFromParts('http://panel.example', 'anna', 'secret');
var OTHER = xtream.loginFromParts('http://panel.example', 'bob', 'secret');

/** A store in memory, with the TV's interface. */
function memory() {
  var kept = {};
  return {
    kept: kept,
    get: function (k) { return Promise.resolve(kept[k] === undefined ? null : JSON.parse(JSON.stringify(kept[k]))); },
    put: function (k, v) { kept[k] = v; return Promise.resolve(true); },
    drop: function (k) { delete kept[k]; return Promise.resolve(); },
    remove: function (p, keep) {
      Object.keys(kept).forEach(function (k) { if (k.indexOf(p) === 0 && (!keep || k.indexOf(keep) !== 0)) delete kept[k]; });
      return Promise.resolve();
    }
  };
}

/** A provider that answers when the test says. */
function provider() {
  var asked = [];
  function call(what) {
    var c = { what: what, cancelled: false };
    c.promise = new Promise(function (resolve) { c.answer = resolve; });
    c.cancel = function () { c.cancelled = true; };
    asked.push(c);
    return c;
  }
  return {
    asked: asked,
    last: function (what) { return asked.filter(function (c) { return c.what === what; }).pop(); },
    count: function (what) { return asked.filter(function (c) { return c.what === what; }).length; },
    categories: function (l, kind) { return call(l.username + ' categories ' + kind); },
    items: function (l, kind, id) { return call('items ' + kind + ' ' + id); },
    scan: function (l, kind, take) { var c = call('scan ' + kind); c.take = take; return c; },
    movie: function (l, id) { return call('movie ' + id); },
    series: function (l, id) { return call('series ' + id); }
  };
}

function ok(value) { return { ok: true, value: value }; }
function bad(problem) { return { ok: false, problem: problem, reason: 'test' }; }
function film(id, name) { return { kind: 'movies', id: id, name: name || 'Film ' + id, posterUrl: null, categoryId: '1', rating: null, year: null, extension: 'mp4', addedSec: 0 }; }

/** Lets every promise that can go on do so. */
async function settle() { for (var i = 0; i < 40; i++) await Promise.resolve(); }
async function after(ms) { page.advance(ms); await settle(); }

async function open(options) {
  options = options || {};
  page.reset();
  delete page.storage['motiontv.watched'];
  progress.reloadForTests();
  if (options.watched) options.watched.forEach(progress.record);
  var api = provider();
  var store = options.store || memory();
  var model = new Model(api, new Store(store));
  model.open(LOGIN, 'p1', options.kind || 'movies', options.hidden || []);
  await settle();
  return { model: model, api: api, store: store };
}

var CATEGORIES = [{ id: '1', name: 'Action' }, { id: '2', name: '|FR| Drames' }];

function run(name, fn) {
  test(name, async function () {
    try { await fn(); } finally { connection.tell(true); page.fake(false); }
  });
}

run('opens on the first category; what it holds is kept, and shown at once the next time while the provider is asked again', async function () {
  var s = await open();
  assert.equal(s.model.state.categories.s, 'loading');
  s.api.last('anna categories movies').answer(ok(CATEGORIES));
  await settle();
  assert.equal(s.model.state.categoryKey, '1');
  s.api.last('items movies 1').answer(ok([film('a')]));
  await settle();
  assert.deepEqual(s.model.state.items.value.map(function (i) { return i.id; }), ['a']);
  s.model.close();
  assert.equal(JSON.stringify(s.store.kept).indexOf('anna'), -1, 'nothing kept names the account');

  // The copy is old: shown, and what changed is said.
  Object.keys(s.store.kept).forEach(function (k) { if (s.store.kept[k].at) s.store.kept[k].at -= 11 * 60000; });
  s = await open({ store: s.store });
  assert.equal(s.model.state.items.s, 'done', 'before the provider has answered');
  s.api.last('items movies 1').answer(ok([film('b'), film('a')]));
  await settle();
  assert.equal(s.model.state.items.value.length, 2);
  assert.equal(s.model.state.updated, true);
  await after(5000);
  assert.equal(s.model.state.updated, false);
});

run('another category called for: the first one\'s read stops, and its late answer is not shown', async function () {
  var s = await open();
  s.api.last('anna categories movies').answer(ok(CATEGORIES));
  await settle();
  var first = s.api.last('items movies 1');
  s.model.selectCategory('2');
  await settle();
  assert.equal(first.cancelled, true);
  first.answer(ok([film('late')]));
  s.api.last('items movies 2').answer(ok([film('two')]));
  await settle();
  assert.deepEqual(s.model.state.items.value.map(function (i) { return i.id; }), ['two']);
});

run('another account opened while the first one\'s catalogue is on its way: nothing of it comes in', async function () {
  var s = await open();
  var first = s.api.last('anna categories movies');
  var scan = s.api.last('scan movies');
  s.model.open(OTHER, 'p2', 'series', []);
  await settle();
  assert.equal(first.cancelled, true);
  assert.equal(scan.cancelled, true);
  first.answer(ok(CATEGORIES));
  await settle();
  assert.equal(s.model.state.categories.s, 'loading');
  assert.equal(s.model.state.playlistId, 'p2');
});

run('closed, nothing goes on: every read stops, no timer is left, and an answer changes nothing', async function () {
  var s = await open();
  s.api.last('anna categories movies').answer(bad('unreachable'));
  await settle();
  s.model.close();
  await after(2000); // the store's list of what it holds is written once
  var asked = s.api.asked.length;
  await after(600000);
  assert.equal(s.api.asked.length, asked, 'not asked again');
  assert.equal(page.pending(), 0);
  assert.ok(s.api.asked.every(function (c) { return c.cancelled || c.what.indexOf('categories') > 0; }));
});

run('a server busy is asked again by itself, unseen at first; what no retry helps is said', async function () {
  var s = await open();
  var what = 'anna categories movies';
  s.api.last(what).answer(bad('busy'));
  await settle();
  assert.equal(s.model.state.categories.s, 'loading', 'unseen');
  await after(2000);
  s.api.last(what).answer(bad('busy'));
  await settle();
  await after(5000);
  s.api.last(what).answer(bad('busy'));
  await settle();
  assert.equal(s.model.state.categories.healing, true);
  assert.match(s.model.state.categories.message, /MotionTV keeps trying by itself/);
  await after(30000);
  assert.equal(s.api.count(what), 4);
  s.api.last(what).answer(bad('not-offered'));
  await settle();
  assert.equal(s.model.state.categories.healing, false);
  assert.equal(s.model.state.categories.message, 'This provider does not offer films to apps such as MotionTV.');
  await after(60000);
  assert.equal(s.api.count(what), 4);
});

run('no network: said at once, and asked again as soon as it is back', async function () {
  var s = await open();
  connection.tell(false);
  s.api.last('anna categories movies').answer(bad('unreachable'));
  await settle();
  assert.match(s.model.state.categories.message, /No network connection/);
  connection.tell(true);
  await after(2000);
  assert.equal(s.api.count('anna categories movies'), 2);
});

run('a category the kept index does not know is read from the provider, never said to be empty', async function () {
  var s = await open();
  var scan = s.api.last('scan movies');
  scan.take(film('a'), 1, ['1']);
  scan.answer(ok(1));
  await settle();
  s.api.last('anna categories movies').answer(ok(CATEGORIES));
  await settle();
  assert.deepEqual(s.model.state.items.value.map(function (i) { return i.id; }), ['a'], 'the first is in it');
  assert.equal(await s.model.peekCategory('2'), null);
  s.model.selectCategory('2');
  await settle();
  assert.equal(s.model.state.items.s, 'loading');
  assert.equal(s.api.count('items movies 2'), 1, 'asked, however new the index');
  s.api.last('items movies 2').answer(ok([film('b')]));
  await settle();
  assert.deepEqual(s.model.state.items.value.map(function (i) { return i.id; }), ['b']);
  assert.equal(s.model.state.updated, false, 'nothing was there before it');
});

run('a provider too busy for a category leaves what the TV has of it, and is asked again', async function () {
  var s = await open();
  s.api.last('anna categories movies').answer(ok(CATEGORIES));
  await settle();
  s.api.last('items movies 1').answer(ok([film('a')]));
  await settle();
  s.model.close();
  Object.keys(s.store.kept).forEach(function (k) { if (s.store.kept[k].at) s.store.kept[k].at -= 11 * 60000; });
  s = await open({ store: s.store });
  s.api.last('items movies 1').answer(bad('busy'));
  await settle();
  assert.deepEqual(s.model.state.items.value.map(function (i) { return i.id; }), ['a']);
  await after(2000);
  assert.equal(s.api.count('items movies 1'), 2);
  s.api.last('items movies 1').answer(ok([film('a'), film('b')]));
  await settle();
  assert.equal(s.model.state.items.value.length, 2);
});

run('a search waits for the whole list, read once, then looks there; a hidden language is left out', async function () {
  var s = await open({ hidden: ['FR'] });
  s.model.setQuery('lup');
  await after(600);
  assert.equal(s.model.state.results.s, 'loading');
  var scan = s.api.last('scan movies');
  scan.take(film('1', 'Lupin'), 2, ['1']);
  scan.take(film('2', '|FR| Lupin'), 1, ['2']);
  scan.answer(ok(2));
  await settle();
  assert.deepEqual(s.model.state.results.value.map(function (i) { return i.id; }), ['1']);
  s.model.setQuery('lupni');
  await after(150);
  await after(0);
  assert.equal(s.model.state.resultsAreClose, true, 'a letter wrong');
  assert.equal(s.api.count('scan movies'), 1);
  assert.equal(s.model.back(), true);
  assert.equal(s.model.state.results, null, 'Back leaves the search first');
  assert.equal(s.model.back(), false);
});

run('letters typed quickly: only the last words are searched for', async function () {
  var s = await open();
  s.api.last('scan movies').answer(bad('not-offered'));
  await settle();
  s.model.setQuery('a');
  await after(300);
  s.model.setQuery('ab');
  await after(600);
  assert.equal(s.api.count('scan movies'), 2, 'with no index the provider is searched, once');
  var scan = s.api.last('scan movies');
  s.model.setQuery('abc');
  assert.equal(scan.cancelled, true);
});

function series(episodes) { return { name: 'Show', plot: null, genre: null, posterUrl: null, backdropUrl: null, releaseDate: null, rating: null, seasons: [{ number: 1, name: 'Season 1', episodes: episodes }] }; }
function episode(id, n) { return { id: id, season: 1, number: n, title: 'Show S01E0' + n, extension: 'mkv', durationSec: null }; }
var SHOW = { kind: 'series', id: '7', name: 'Show', posterUrl: null, categoryId: null, rating: null, year: null, extension: null, addedSec: 0 };

run('a page left before it is read is not opened by its answer; the page read ahead is waited for, not read twice', async function () {
  var s = await open();
  s.model.openItem(film('1'), null);
  await settle();
  assert.equal(s.model.back(), true);
  s.api.last('movie 1').answer(ok({ name: 'One' }));
  await settle();
  assert.equal(s.model.state.detail, null);
  s.model.prefetch(film('2'));
  await settle();
  s.model.openItem(film('2'), null);
  await settle();
  assert.equal(s.api.count('movie 2'), 1);
  s.api.last('movie 2').answer(ok({ name: 'Two' }));
  await settle();
  assert.equal(s.model.state.detail.details.value.name, 'Two');
});

run('a series plays its episodes in turn; back from one watched to its end, its page is on the next', async function () {
  var s = await open({ kind: 'series' });
  s.model.openItem(SHOW, null);
  await settle();
  var details = series([episode('e1', 1), episode('e2', 2), episode('e3', 3)]);
  s.api.last('series 7').answer(ok(details));
  await settle();
  assert.equal(s.model.state.detail.focusEpisodeId, 'e1');
  s.model.playEpisode(SHOW, details, details.seasons[0].episodes[0]);
  var request = s.model.state.playing;
  assert.deepEqual(request.queue.map(function (p) { return p.id; }), ['e1', 'e2', 'e3']);
  assert.equal(request.queue[0].url, 'http://panel.example/series/anna/secret/e1.mkv');
  assert.equal(request.queue[0].subtitle, 'S1 E1');
  s.model.recordProgress(request.queue[0], 1000000, 1000000);
  s.model.back();
  assert.equal(s.model.state.playing, null);
  assert.equal(s.model.state.detail.focusEpisodeId, 'e2');
});

run('Continue watching: first on opening, OK plays on; a series with no page kept plays once it is read', async function () {
  var stopped = { playlistId: 'p1', kind: 'episode', id: 'e2', title: 'Show', posterUrl: null, extension: 'mkv', seriesId: '7', season: 1, episode: 2, episodeTitle: 'x', positionMs: 90000, durationMs: 1000000, updatedAtMs: 5 };
  var s = await open({ kind: 'series', watched: [stopped] });
  s.api.last('anna categories series').answer(ok(CATEGORIES));
  await settle();
  assert.equal(s.model.state.categoryKey, modelModule.CONTINUE_KEY);
  s.model.resumeWatched(stopped);
  await settle();
  assert.equal(s.model.state.playing, null);
  s.api.last('series 7').answer(ok(series([episode('e1', 1), episode('e2', 2)])));
  await settle();
  assert.equal(s.model.state.playing.queue[0].id, 'e2');
  assert.equal(s.model.state.playing.startPositionMs, 90000);
});

run('Continue watching left before the series is read: it does not start on its own', async function () {
  var stopped = { playlistId: 'p1', kind: 'episode', id: 'e2', title: 'Show', posterUrl: null, extension: 'mkv', seriesId: '7', season: 1, episode: 2, episodeTitle: 'x', positionMs: 90000, durationMs: 1000000, updatedAtMs: 5 };
  var s = await open({ kind: 'series', watched: [stopped] });
  s.model.resumeWatched(stopped);
  await settle();
  s.model.back();
  s.api.last('series 7').answer(ok(series([episode('e2', 2)])));
  await settle();
  assert.equal(s.model.state.playing, null);
});

run('an index that breaks off leaves the one before, and nothing of its own', async function () {
  var s = await open();
  var scan = s.api.last('scan movies');
  for (var i = 0; i < 300; i++) scan.take(film(String(i)), i, ['1']);
  scan.answer(ok(300));
  await settle();
  var chunks = Object.keys(s.store.kept).filter(function (k) { return k.indexOf('.chunk.') > 0; });
  assert.equal(chunks.length, 2);
  s.model.close();
  Object.keys(s.store.kept).forEach(function (k) { if (k.indexOf('.index.') > 0) s.store.kept[k].value.builtAtMs = Date.now() - 25 * 3600000; });
  s = await open({ store: s.store });
  scan = s.api.last('scan movies');
  assert.ok(scan, 'a day old: read again');
  for (i = 0; i < 260; i++) scan.take(film(String(i)), i, ['1']);
  scan.answer(bad('unreachable'));
  await settle();
  assert.deepEqual(Object.keys(s.store.kept).filter(function (k) { return k.indexOf('.chunk.') > 0; }), chunks);
});

run('a playlist deleted takes its films watched with it, and the others stay', async function () {
  var e = function (p, id) { return { playlistId: p, kind: 'movie', id: id, title: id, posterUrl: null, extension: null, seriesId: null, season: null, episode: null, episodeTitle: null, positionMs: 60000, durationMs: 1000000, updatedAtMs: 1 }; };
  var s = await open({ watched: [e('p1', 'a'), e('p2', 'b')] });
  s.model.forgetPlaylist('p1', null);
  progress.reloadForTests();
  assert.deepEqual(progress.watched().map(function (x) { return x.id; }), ['b']);
});
