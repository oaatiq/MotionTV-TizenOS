// Films and series as Android MotionTV reads, orders and searches them (core/library, core/jsonItems,
// core/catalogueIndex, core/geoFocus, core/filmRecovery): ported from FluxTV's XtreamLibraryTest,
// EpisodeTitlesTest, GridOrderTest, WatchRulesTest, CatalogueIndexTest and VodRecoveryTest.
'use strict';
var test = require('node:test');
var assert = require('node:assert/strict');
var lib = require('../build/core/library');
var JsonItems = require('../build/core/jsonItems').JsonItems;
var idx = require('../build/core/catalogueIndex');
var geo = require('../build/core/geoFocus').geoFocus;
var rec = require('../build/core/filmRecovery');
var recovery = require('../build/core/recovery');
var xtream = require('../build/core/xtream');
var languages = require('../build/core/languages');

var login = xtream.loginFromParts('http://panel.example:8080/sub', 'an na', 'p/w');

test('the addresses are the panel\'s, the user name and password encoded, a strange file type mp4', function () {
  assert.equal(lib.movieUrl(login, '7', '.MKV'), 'http://panel.example:8080/sub/movie/an%20na/p%2Fw/7.mkv');
  assert.equal(lib.episodeUrl(login, '9', 'a/../b'), 'http://panel.example:8080/sub/series/an%20na/p%2Fw/9.mp4');
  assert.match(lib.listUrl(login, 'movies', '12'), /player_api\.php\?username=an(\+|%20)na&password=p%2Fw&action=get_vod_streams&category_id=12$/);
  assert.match(lib.listUrl(login, 'series'), /action=get_series$/);
  assert.match(lib.detailsUrl(login, 'series', '5'), /action=get_series_info&series_id=5$/);
});

test('a film of a list: ids, ratings and years however the panel writes them; adult and nameless ones left out', function () {
  var film = lib.itemOf({ stream_id: '12.0', name: ' Heat (1995) ', stream_icon: '', rating: '7,9', category_id: 3, container_extension: 'mkv', added: '1700000000' }, 'movies');
  assert.deepEqual(film, { kind: 'movies', id: '12', name: 'Heat (1995)', posterUrl: null, categoryId: '3', rating: 7.9, year: 1995, extension: 'mkv', addedSec: 1700000000 });
  assert.equal(lib.itemOf({ stream_id: 1, name: 'x', is_adult: '1' }, 'movies'), null);
  assert.equal(lib.itemOf({ stream_id: 1, name: '  ' }, 'movies'), null);
  assert.equal(lib.itemOf({ series_id: 4, name: 'S', rating: '0', rating_5based: 4, releaseDate: '2011-04-17' }, 'series').rating, 8);
  assert.equal(lib.itemOf({ series_id: 4, name: 'S', releaseDate: '2011-04-17' }, 'series').year, 2011);
});

test('a series\' episodes come as an object of seasons, a list of seasons or one list; each once, in order', function () {
  var e = function (id, season, n) { return { id: id, season: season, episode_num: n, title: 'T' + id, container_extension: 'mp4', info: { duration: '00:42:00' } }; };
  var shapes = [{ 2: [e(3, 2, 1)], 1: [e(2, 1, 2), e(1, 1, 1), e(1, 1, 1)] }, [[e(2, 1, 2), e(1, 1, 1)], [e(3, 2, 1)]], [e(2, 1, 2), e(3, 2, 1), e(1, 1, 1)]];
  shapes.forEach(function (episodes) {
    var d = lib.readSeries({ info: { name: 'S', cover: 'c' }, episodes: episodes, seasons: [{ season_number: 1, name: 'First' }, { season_number: 9, name: 'Empty' }] });
    assert.deepEqual(d.seasons.map(function (s) { return [s.number, s.name, s.episodes.map(function (x) { return x.id; }).join()]; }), [[1, 'First', '1,2'], [2, 'Season 2', '3']]);
    assert.equal(d.seasons[0].episodes[0].durationSec, 2520);
  });
  assert.equal(lib.readSeries({ episodes: [] }), null, 'no such series');
  assert.equal(lib.readMovie({ info: [], movie_data: [] }), null, 'no such film');
  assert.equal(lib.readMovie({ info: { backdrop_path: ['', 'b.jpg'], duration: '95' } }).durationSec, 5700);
  assert.equal(lib.readMovie({ info: { backdrop_path: ['', 'b.jpg'] } }).backdropUrl, 'b.jpg');
});

test('two accounts with the same films under the same numbers: one provider\'s, or one account at another address', function () {
  var of = function (server, user, pass) { return xtream.loginFromParts(server, user, pass); };
  var a = of('http://one.example:8080', 'anna', 'secret1');
  assert.equal(xtream.sameCatalogue(a, of('https://ONE.example', 'bob', 'other22')), true, 'another account there');
  assert.equal(xtream.sameCatalogue(a, of('http://moved.example', 'anna', 'secret1')), true, 'the provider moved');
  assert.equal(xtream.sameCatalogue(a, of('http://two.example', 'anna', 'other22')), false, 'the same user name elsewhere is another account');
});

test('what a panel\'s refusal or failure is', function () {
  assert.equal(lib.refusesAccount({ user_info: { auth: 0 } }), true);
  assert.equal(lib.refusesAccount([{ name: 'x' }]), false);
  assert.deepEqual([403, 429, 503, 404].map(lib.problemOfStatus), ['refused', 'busy', 'busy', 'not-offered']);
});

test('a list is taken apart as it arrives, wherever its text is cut', function () {
  var list = [{ name: 'a "quoted" ] } \\', n: [1, { x: 2 }] }, { name: 'é' }, 5, null];
  var object = { 0: list[0], 1: list[1] };
  [JSON.stringify(list), ' \ufeff' + JSON.stringify(list, null, 2), JSON.stringify(object)].forEach(function (text) {
    for (var size = 1; size < 9; size++) {
      var json = new JsonItems();
      var got = [];
      for (var i = 0; i < text.length; i += size) {
        json.push(text.substring(i, i + size));
        for (var next = json.next(); next; next = json.next()) got.push(next.value);
      }
      assert.deepEqual(got, text.trim().charAt(0) === '{' ? [list[0], list[1]] : list);
      assert.equal(json.closed, true);
    }
  });
  var page = new JsonItems();
  page.push('<html>');
  assert.equal(page.next(), null);
  assert.equal(page.kind, 'bad');
  var cut = new JsonItems();
  cut.push('[{"a":1},{"a"');
  assert.deepEqual(cut.next().value, { a: 1 });
  assert.equal(cut.next(), null);
  assert.equal(cut.closed, false, 'a list that breaks off is told from one that ended');
});

test('language labels: what they stand for, on a badge, and hidden', function () {
  assert.equal(lib.languageOfName('|AR-4K| القدر'), 'AR');
  assert.equal(lib.languageOfName('|4K| Dune'), null, 'how it is made, not its language');
  assert.equal(lib.isHidden('[FR] Lupin', ['FR']), true);
  assert.equal(lib.isHidden('Lupin', ['FR']), false);
  assert.equal(lib.tagText('AR-4K'), 'AR 4K');
  assert.deepEqual(lib.languagesIn(['|FR| a', '|EN| b', '|FR| c', 'd']), [{ code: 'FR', count: 2 }, { code: 'EN', count: 1 }]);
  assert.equal(languages.labelledLanguage('FR'), 'French (FR)');
  assert.equal(languages.labelledLanguage('UK'), 'UK', 'a country is not named as a language');
  assert.equal(languages.trackLanguage('fre'), 'French');
  assert.equal(languages.trackLanguage('und'), null);
});

test('the posters\' orders: nothing known goes last, ties keep the provider\'s order; a page of the grid', function () {
  var item = function (id, name, year, rating, added) { return { kind: 'movies', id: id, name: name, year: year, rating: rating, addedSec: added }; };
  var list = [item('1', '|FR| Zed', 2001, null, 0), item('2', 'Élan', null, 5, 9), item('3', 'Eden', 2020, 5, 3)];
  var ids = function (o) { return lib.sortItems(list, o).map(function (i) { return i.id; }).join(''); };
  assert.deepEqual(['PROVIDER', 'NEWEST', 'NAME', 'YEAR', 'RATING'].map(ids), ['123', '231', '321', '312', '231']);
  assert.equal(lib.nextOrder('RATING'), 'PROVIDER');
  assert.deepEqual([lib.pageJumpTarget(3, 23, 5, 2, true), lib.pageJumpTarget(18, 23, 5, 2, true), lib.pageJumpTarget(7, 23, 5, 2, false)], [13, 22, 2]);
});

test('an episode\'s title without what its row says already', function () {
  assert.equal(lib.episodeTitle('|EN| The Crown - S01E02 - Hyde Park Corner', 'The Crown', 2), 'Hyde Park Corner');
  assert.equal(lib.episodeTitle('Dark (2017) S01E01', 'Dark', 1), null);
  assert.equal(lib.episodeTitle('Episode 4', 'Dark', 4), null);
  assert.equal(lib.episodeTitle('EN-Veliaht-Crown-Prince-2025-TR', 'Crown Prince', 1), null, 'a file\'s name');
  assert.equal(lib.episodeTitle('Pilot', 'Dark', 1), 'Pilot');
});

function entry(id, position, duration, at, more) {
  var e = { playlistId: 'p', kind: 'movie', id: id, title: id, seriesId: null, season: null, episode: null, episodeTitle: null, positionMs: position, durationMs: duration, updatedAtMs: at };
  for (var k in more || {}) e[k] = more[k];
  return e;
}

test('Resume, watched, and what Continue watching lists', function () {
  var hour = 3600000;
  assert.equal(lib.resumeAtMs(entry('a', 20000, hour, 1)), 0, 'barely begun');
  assert.equal(lib.resumeAtMs(entry('a', 600000, 0, 1)), 600000, 'its length not known yet');
  assert.equal(lib.resumeAtMs(entry('a', hour * 0.96, hour, 1)), 0, 'into the credits: watched');
  var all = [entry('a', 600000, hour, 1), entry('b', 600000, hour, 5), entry('c', hour, hour, 9), entry('d', 600000, hour, 7, { playlistId: 'q' }),
    entry('e1', hour, hour, 3, { kind: 'episode', seriesId: 's' }), entry('e2', 600000, hour, 4, { kind: 'episode', seriesId: 's' })];
  assert.deepEqual(lib.continueWatching(all, 'p', 'movies').map(function (e) { return e.id; }), ['b', 'a']);
  assert.deepEqual(lib.continueWatching(all, 'p', 'series').map(function (e) { return e.id; }), ['e2'], 'one for a series, the last watched');
  var many = [];
  for (var i = 0; i < 305; i++) many = lib.recorded(many, entry('m' + i, 1, 1, i));
  assert.equal(many.length, 300);
  assert.ok(!many.some(function (e) { return e.id === 'm0'; }), 'the oldest go');
});

test('the next episode: the one stopped in, the one after a finished one, else the first', function () {
  var eps = ['1', '2', '3'].map(function (id) { return { id: id }; });
  var w = function (id, position) { return entry(id, position, 1000000, 5, { kind: 'episode', seriesId: 's' }); };
  assert.equal(lib.nextEpisode(eps, [], 'p', 's', null).id, '1');
  assert.equal(lib.nextEpisode(eps, [w('2', 500000)], 'p', 's', null).id, '2');
  assert.equal(lib.nextEpisode(eps, [w('2', 1000000)], 'p', 's', null).id, '3');
  assert.equal(lib.nextEpisode(eps, [w('3', 1000000)], 'p', 's', null).id, '3', 'the last one stays');
});

function indexOf(names) {
  var chunks = [];
  var writer = new idx.IndexWriter('movies', 1, function (n, items) { chunks[n] = items; });
  names.forEach(function (name, i) { writer.add({ kind: 'movies', id: String(i), name: name }, i, [String(i % 2)]); });
  return { head: writer.finish(), chunk: function (n) { return Promise.resolve(chunks[n] || null); } };
}

test('the index finds names as Android\'s: the name, its start, a word\'s start, inside; across chunks', async function () {
  var names = [];
  for (var i = 0; i < 600; i++) names.push('Filler ' + i);
  names[3] = 'Upcrown';
  names[260] = 'The Crown';
  names[400] = '|FR| Crown';
  names[599] = 'Crowned Head';
  var x = indexOf(names);
  assert.equal(x.head.names.length, 3);
  assert.deepEqual(idx.searchIndex(x.head, ' CROWN ', 300), [400, 599, 260, 3]);
  assert.deepEqual(idx.searchIndex(x.head, 'filler 59', 2), [59, 590, 591], 'the name itself first; as many of each rank as asked for');
  var kept = await idx.itemsAt([599, 3], x.chunk);
  assert.deepEqual(kept.map(function (k) { return k.i.name; }), ['Crowned Head', 'Upcrown']);
  assert.equal(await idx.itemsAt([1], function () { return Promise.resolve(null); }), null, 'a chunk gone from the storage');
  assert.equal(x.head.categories['#1'].length, 300);
});

test('a word typed with a letter wrong still finds its film; a number wrong does not', function () {
  var x = indexOf(['The Crown', 'Crowd', 'Gladiator', 'Rocky 2', 'Météo']);
  var close = function (q) {
    var s = new idx.CloseSearch(x.head, q, 10);
    while (s.step()) { /* chunk after chunk */ }
    return s.found();
  };
  assert.deepEqual(close('the crownd'), [0]);
  assert.deepEqual(close('gladaitor'), [2], 'two swapped');
  assert.deepEqual(close('gladit'), [2], 'still being typed');
  assert.deepEqual(close('rocky 3'), []);
  assert.deepEqual(close('metxo'), [4]);
});

test('an arrow goes where Compose\'s goes: in the beam first, then the nearest', function () {
  var b = function (l, t, r, bt) { return { left: l, top: t, right: r, bottom: bt }; };
  // From a poster to the categories, the one level with its middle.
  assert.equal(geo(b(700, 300, 880, 620), [b(96, 170, 636, 265), b(96, 265, 636, 360), b(96, 360, 636, 500), b(96, 500, 636, 595)], 'left'), 2);
  // From the first category up: both tabs are over it, and the second one's middle is nearer.
  assert.equal(geo(b(96, 174, 636, 269), [b(96, 54, 290, 149), b(310, 54, 500, 149)], 'up'), 1);
  // One in the beam wins over a nearer one beside it.
  assert.equal(geo(b(0, 0, 100, 100), [b(110, 110, 200, 200), b(300, 0, 400, 100)], 'right'), 1);
  assert.equal(geo(b(0, 0, 100, 100), [b(0, 200, 100, 300)], 'up'), -1);
});

test('a film that fails: tried again for what passes by itself, said for good for what does not', function () {
  var status = function (s, words) { return recovery.readAnswer(s, words || '', ''); };
  var kind = function (code, answer, online, played) { return rec.filmFailure(code, answer, online !== false, played).kind; };
  var lost = 'PLAYER_ERROR_CONNECTION_FAILED';
  assert.equal(kind(lost, status(0), false), 'offline');
  assert.equal(kind(lost, status(0)), 'lost');
  assert.equal(kind(lost, status(503)), 'lost');
  assert.equal(kind(lost, status(403)), 'busy');
  assert.equal(kind(lost, status(509)), 'busy');
  assert.equal(kind(lost, status(404)), 'final');
  assert.equal(kind(lost, status(401)), 'final');
  assert.equal(kind('PLAYER_ERROR_NOT_SUPPORTED_FORMAT', recovery.readAnswer(200, '', '\u0000\u0000ftyp')), 'final');
  assert.match(rec.filmFailure(lost, status(402, 'Max connections reached'), true).message, /screen limit is reached/);
  // What is not named: tried again only for one that was playing. What is, whether it played or not.
  var film = recovery.readAnswer(200, '', '\u0000\u0000ftyp');
  assert.deepEqual([kind('PLAYER_ERROR_GENEREIC', film), kind('PLAYER_ERROR_GENEREIC', film, true, true)], ['final', 'again']);
  assert.deepEqual([kind(lost, recovery.readAnswer(200, '', '')), kind(lost, recovery.readAnswer(200, '', ''), true, true)], ['final', 'again'], 'an answer with nothing in it');
  assert.equal(kind('PLAYER_ERROR_NOT_SUPPORTED_FORMAT', film, true, true), 'final');
  assert.equal(kind(lost, status(404), true, true), 'final');
  assert.equal(kind(lost, film, true, true), 'lost');
});

test('an end well before the film\'s length is one cut off, unless it ends there again', function () {
  assert.equal(rec.endedEarly(1000000, 6000000, null), true);
  assert.equal(rec.endedEarly(1001000, 6000000, 1000000), false, 'its length is wrong');
  assert.equal(rec.endedEarly(5995000, 6000000, null), false);
  assert.equal(rec.endedEarly(1000, 0, null), false, 'its length is not known');
});
