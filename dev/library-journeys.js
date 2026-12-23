// Movies, Series and the TV guide end to end on the viewer build, in a desktop Chromium with the mock TV
// (dev/mock-tizen.js) and a mock Xtream panel here: browse, details, play, seek, Back, Continue watching,
// the languages, search, what is missing, slow or broken, and live TV after all of it.
//
//   npm run journeys:library         (builds the viewer build first)
//   node dev/library-journeys.js [output folder] [part]
//
// Its parts need nothing of one another: they run side by side, two at a time, each with a panel and a
// browser of its own.
//
// As dev/journeys.js: it shows what the web layer does. It says nothing of AVPlay, a TV's own remote, its
// older Chromium or its speed.
'use strict';

var http = require('http');
var zlib = require('zlib');
var fs = require('fs');
var os = require('os');
var path = require('path');
var spawn = require('child_process').spawn;
var chromium = require('playwright').chromium;

var ROOT = path.resolve(__dirname, '..');
var APP = path.join(ROOT, 'app');
var PARTS = ['guide', 'film', 'continue', 'grid', 'search', 'series', 'provider', 'text'];
var PART = process.argv[3] || '';
var PORT = 18793 + PARTS.indexOf(PART);
var BASE = 'http://127.0.0.1:' + PORT;
var OUT = path.resolve(process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'motiontv-library-')));
var KEY = { back: 10009, chup: 427, chdown: 428, playpause: 10252, ff: 417, next: 10233 };

// ---- pictures: a plain PNG of one colour, so that a poster can be told from its place ----

var CRC = [];
for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; CRC[n] = c >>> 0; }
function chunk(type, data) {
  var body = Buffer.concat([Buffer.from(type), data]);
  var crc = 0xffffffff;
  for (var i = 0; i < body.length; i++) crc = CRC[(crc ^ body[i]) & 255] ^ (crc >>> 8);
  var out = Buffer.alloc(8);
  out.writeUInt32BE(data.length, 0);
  out.writeUInt32BE((crc ^ 0xffffffff) >>> 0, 4);
  return Buffer.concat([out.slice(0, 4), body, out.slice(4)]);
}
function png(w, h, seed) {
  var row = Buffer.alloc(1 + w * 3);
  var rows = [];
  for (var y = 0; y < h; y++) {
    for (var x = 0; x < w; x++) {
      row[1 + x * 3] = 40 + (seed * 53) % 140 + y * 60 / h;
      row[2 + x * 3] = 40 + (seed * 97) % 120;
      row[3 + x * 3] = 60 + (seed * 31) % 150;
    }
    rows.push(Buffer.from(row));
  }
  var head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(Buffer.concat(rows))), chunk('IEND', Buffer.alloc(0))]);
}

// ---- the panel ----

var FILMS = [];
function film(name, category, more) {
  var f = { num: FILMS.length + 1, name: name, stream_id: 1000 + FILMS.length, stream_icon: BASE + '/poster/' + FILMS.length + '.png', category_id: category, rating: String(5 + FILMS.length % 5), container_extension: 'mp4', added: String(1700000000 + FILMS.length) };
  for (var k in more || {}) f[k] = more[k];
  FILMS.push(f);
}
['The Harbour (2008)', 'Night Train', 'A very long title of a film that no poster could ever be wide enough for (2019)', 'Paper Moon', 'Low Tide', 'Red Kite', 'North', 'Glass',
  'The Orchard', 'Signal', 'Overture', 'Lantern'].forEach(function (name, i) { film(name, '1', i === 3 ? { stream_icon: '' } : i === 4 ? { stream_icon: BASE + '/poster/gone.png' } : {}); });
film('|FR| Le Port', '2');
for (var i = 0; i < 3000; i++) film('Big ' + i, '4');
film('Adult only', '1', { is_adult: '1' });
var CATEGORIES = [{ category_id: '1', category_name: 'Drama' }, { category_id: '2', category_name: '|FR| Films français' }, { category_id: '3', category_name: 'Empty shelf' },
  { category_id: '4', category_name: 'Three thousand' }];
for (i = 5; i < 25; i++) CATEGORIES.push({ category_id: String(i), category_name: 'Shelf ' + i + (i % 4 ? '' : ' with a name long enough to go on to a second line') });
var SERIES = [{ num: 1, name: 'The Pier', series_id: 71, cover: BASE + '/poster/71.png', category_id: '9', rating: '8.1', releaseDate: '2015-02-01' },
  { num: 2, name: 'Nothing Yet', series_id: 72, cover: BASE + '/poster/72.png', category_id: '9' }];
function episodes(season, count) {
  var out = [];
  for (var e = 1; e <= count; e++) out.push({ id: String(season * 100 + e), episode_num: e, season: season, title: 'The Pier - S0' + season + 'E0' + e + (e % 2 ? ' - Chapter ' + e : ''), container_extension: 'mkv', info: { duration_secs: 2400 } });
  return out;
}

var LIVE = [{ num: 1, name: 'News One', stream_id: 1, category_id: '1', epg_channel_id: 'news.one' }, { num: 2, name: 'News Two', stream_id: 2, category_id: '1' }];
/** What the panel does on request: 'ok', 'down' (503 for films), 'slow'. */
var mode = 'ok';
var guideMode = 'ok';
var asked = {};

function guide() {
  function at(ms) { return new Date(ms).toISOString().replace(/[-:T]/g, '').substring(0, 14) + ' +0000'; }
  var from = Date.now() - 1800000;
  var out = ['<tv><channel id="news.one"><display-name>Some other name</display-name></channel><channel id="x"><display-name>News One Extra</display-name></channel>'];
  for (var h = 0; h < 4; h++) {
    out.push('<programme start="' + at(from + h * 3600000) + '" stop="' + at(from + (h + 1) * 3600000) + '" channel="news.one"><title>Bulletin ' + (h + 1) + '</title></programme>');
    out.push('<programme start="' + at(from + h * 3600000) + '" stop="' + at(from + (h + 1) * 3600000) + '" channel="x"><title>Wrong channel</title></programme>');
  }
  return out.join('') + '</tv>';
}

function panel(q, res) {
  asked[q.action || 'sign-in'] = (asked[q.action || 'sign-in'] || 0) + 1;
  var send = function (body, status) {
    res.writeHead(status || 200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
    res.end(JSON.stringify(body));
  };
  if (q.username !== 'anna' || q.password !== 'secret99') return send({ user_info: { auth: 0 } });
  if (/vod|series/.test(q.action || '')) {
    if (mode === 'down') return send({}, 503);
    if (mode === 'slow') return void setTimeout(function () { mode2(); }, 4000);
  }
  return mode2();
  function mode2() {
    switch (q.action) {
      case 'get_live_categories': return send([{ category_id: '1', category_name: 'News' }]);
      case 'get_live_streams': return send(LIVE);
      case 'get_short_epg': return send({ epg_listings: [] });
      case 'get_vod_categories': return send(CATEGORIES);
      case 'get_series_categories': return send([{ category_id: '9', category_name: 'Shows' }]);
      case 'get_vod_streams': return send(FILMS.filter(function (f) { return !q.category_id || f.category_id === q.category_id; }));
      case 'get_series': return send(SERIES);
      case 'get_vod_info': {
        var f = FILMS.filter(function (x) { return String(x.stream_id) === q.vod_id; })[0];
        return send({ info: { name: f.name, plot: 'A ferry is late, and so is everyone on it. ' + new Array(6).join('What follows takes one night. '), genre: 'Drama', director: 'I. Nobody', cast: 'A. One, B. Two', duration_secs: 5400, releasedate: '2008-05-01', backdrop_path: [] }, movie_data: { container_extension: 'mp4' } });
      }
      case 'get_series_info':
        return send(q.series_id === '71' ? { info: { name: 'The Pier', plot: 'Two seasons by the sea.', genre: 'Drama' }, episodes: { 1: episodes(1, 12), 2: episodes(2, 3) } } : { info: { name: 'Nothing Yet' }, episodes: [] });
    }
    return send({ user_info: { auth: 1, status: 'Active', max_connections: '1', active_cons: '0', allowed_output_formats: ['ts'] }, server_info: {} });
  }
}

var TYPES = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.png': 'image/png', '.woff2': 'font/woff2' };
function serve() {
  var server = http.createServer(function (req, res) {
    var rel = decodeURIComponent(req.url.split('?')[0]).replace(/^\/+/, '') || 'index.html';
    if (rel === 'panel/player_api.php') {
      var q = {};
      (req.url.split('?')[1] || '').split('&').forEach(function (pair) { var kv = pair.split('='); q[decodeURIComponent(kv[0])] = decodeURIComponent(kv[1] || ''); });
      return panel(q, res);
    }
    if (rel === 'panel/xmltv.php') {
      res.writeHead(200, { 'Access-Control-Allow-Origin': '*' });
      return res.end(guideMode === 'ok' ? guide() : '<html>Sorry</html>');
    }
    var poster = /^poster\/(\d+)\.png$/.exec(rel);
    if (poster) {
      res.writeHead(200, { 'Content-Type': 'image/png' });
      return res.end(png(60, 90, Number(poster[1]) + 1));
    }
    var file = path.resolve(APP, rel);
    if (file.indexOf(APP + path.sep) !== 0 || rel === 'config.local.json' || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
      res.writeHead(404);
      return res.end();
    }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    return fs.createReadStream(file).pipe(res);
  });
  return new Promise(function (resolve) { server.listen(PORT, '127.0.0.1', function () { resolve(server); }); });
}

var failures = 0;
function check(ok, what) {
  console.log((ok ? '  ok    ' : '  FAIL  ') + what);
  if (!ok) failures++;
}

async function main() {
  if (!/MOTIONTV_FLAVOUR = "viewer"/.test(fs.readFileSync(path.join(APP, 'js', 'app.js'), 'utf8'))) throw new Error('not the viewer build: run npm run journeys:library');
  fs.mkdirSync(OUT, { recursive: true });
  var server = await serve();
  var browser = await chromium.launch();
  var problems = [];
  try {
    var context = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1, timezoneId: 'UTC' });
    await context.route(/^https:\/\//, function (route) { return route.abort(); });
    var page = await context.newPage();
    page.on('pageerror', function (e) { problems.push('page error: ' + e.message); });
    page.on('console', function (m) { if (/Script error|Unhandled|unexpected error/.test(m.text())) problems.push(m.text()); });
    await page.addInitScript({ path: path.join(__dirname, 'mock-tizen.js') });
    var wait = function (ms) { return page.waitForTimeout(ms); };
    var send = function (code, type, repeat) {
      return page.evaluate(function (a) {
        var e = new KeyboardEvent(a.type, { bubbles: true, cancelable: true, repeat: a.repeat });
        Object.defineProperty(e, 'keyCode', { get: function () { return a.code; } });
        (document.activeElement && document.activeElement.tagName === 'INPUT' ? document.activeElement : document).dispatchEvent(e);
      }, { code: code, type: type, repeat: !!repeat });
    };
    var CODE = { up: 38, down: 40, left: 37, right: 39, ok: 13 };
    var key = async function (name, ms) {
      var code = CODE[name] || KEY[name];
      await send(code, 'keydown');
      await send(code, 'keyup');
      await wait(ms === undefined ? 130 : ms);
    };
    var hold = async function (name, times, ms) {
      for (var i = 0; i < times; i++) { await send(CODE[name], 'keydown', i > 0); await wait(ms || 50); }
      await send(CODE[name], 'keyup');
      await wait(200);
    };
    /** The part in focus: its text, on one line. */
    var focus = function () {
      return page.evaluate(function () {
        var f = document.querySelectorAll('#root .focus');
        return f.length === 1 ? f[0].innerText.replace(/\s+/g, ' ').trim() : f.length + ' in focus';
      });
    };
    var text = function () { return page.evaluate(function () { return document.getElementById('root').innerText; }); };
    var has = async function (re) { return re.test(await text()); };
    var until = function (re, ms) {
      return page.waitForFunction(function (p) { return new RegExp(p).test(document.getElementById('root').innerText); }, re.source, { timeout: ms || 8000, polling: 50 })
        .then(function () { return true; }, function () { return false; });
    };
    var opened = function () { return page.evaluate(function () { return window.__mock.opened.slice(); }); };
    var state = function () { return page.evaluate(function () { return window.webapis.avplay.getState(); }); };
    var time = function () { return page.evaluate(function () { return window.webapis.avplay.getCurrentTime(); }); };
    var shot = function (name) { return page.screenshot({ path: path.join(OUT, name) }); };

    /** Presses [name] until what is in focus matches [re], a few dozen times at most. */
    var move = async function (name, re) {
      for (var m = 0; m < 40 && !re.test(await focus()); m++) await key(name, 90);
      if (!re.test(await focus())) check(false, name + ' never reached ' + re + ': on “' + await focus() + '”');
    };
    var WATCHED = { playlistId: 'p1', kind: 'movie', id: '1006', title: 'North', posterUrl: BASE + '/poster/6.png', extension: 'mp4', positionMs: 65000, durationMs: 600000, updatedAtMs: 1 };
    var toLibrary = async function (downs) {
      await key('ok', 250);
      await key('left', 120);
      await key('left', 120);
      for (var d = 0; d < downs; d++) await key('down', 120);
      await key('ok', 500);
    };
    var openTv = async function () {
      await page.goto(BASE + '/index.html');
      check(await until(/News One/), 'TV starts on the first channel');
    };

    await context.addInitScript(function (base) {
      if (localStorage.getItem('motiontv.playlists')) return;
      localStorage.setItem('motiontv.playlists', JSON.stringify({
        playlists: [{ id: 'p1', name: 'Panel', url: base + '/panel/get.php?username=anna&password=secret99&type=m3u_plus&output=ts', type: 'url', favorites: [], lastChannelStableId: null, guideUrl: '', account: null, startChannelStableId: null }],
        activePlaylistId: 'p1'
      }));
    }, BASE);

    if (PART === 'guide') {
    console.log('EPG-1  A restart with an account: live TV first, then its guide');
    await openTv();
    check(!asked.get_vod_categories && !asked.get_series && !asked.get_vod_streams, 'nothing of films or series is asked for to start TV');
    await wait(20000);
    await key('ok', 300);
    check(await until(/Bulletin 1/) && !(await has(/Wrong channel/)), 'the list says what is on, matched by tvg-id');
    await key('right', 300);
    check(await has(/Bulletin 1/) && await has(/Next\s+[\d:]+( [AP]M)?\s+Bulletin 2/), 'More: Now, and Next with its time');
    await shot('EPG-more.png');
    await key('left', 200);
    await key('back', 300);
    await page.goto(BASE + '/index.html');
    guideMode = 'broken';
    await until(/News One/);
    await wait(3500);
    await key('ok', 300);
    check(await has(/Bulletin 1/), 'after a restart the guide saved on the TV shows without a download');

    }
    if (PART === 'film') {
    console.log('VOD-1  Movies from the rail');
    await openTv();
    await key('ok', 300);
    await key('left', 150);
    await key('left', 150);
    check(await has(/Settings\s+Movies\s+Series/), 'the rail: Settings, Movies, Series');
    await key('down', 150);
    await shot('VOD-rail.png');
    var before = (await opened()).length;
    await key('ok', 100);
    check(await state() === 'NONE', 'live TV has let go of its connection');
    check(await until(/The Harbour/), 'the first category\'s films');
    check(await focus() === 'Drama', 'the focus on the first category, not taken by the posters');
    check(await has(/Drama\s*12/) && !(await has(/Adult only/)), 'twelve films, the adult one left out');
    await wait(500);
    await shot('VOD-browse.png');
    var geometry = await page.evaluate(function () {
      var g = document.getElementById('lib-grid').getBoundingClientRect();
      return Array.prototype.map.call(document.querySelectorAll('.lib-card'), function (c) { var b = c.getBoundingClientRect(); return b.top >= g.top && b.bottom <= g.bottom; }).filter(Boolean).length;
    });
    check(geometry === 10, 'two whole rows of five posters (' + geometry + ')');

    console.log('VOD-2  The grid with the remote');
    await key('right');
    check(/^The Harbour/.test(await focus()), '▶: the first poster');
    await key('right');
    await key('right');
    check(await has(/A very long title of a film that no poster could ever be wide enough for \(2019\)/) && await has(/2019 {2}· {2}★ 7\.0/), 'under the grid: the whole title, its year and rating');
    await key('right');
    check(/Paper Moon/.test(await focus()), 'a film with no artwork says its name in its place');
    await shot('VOD-missing-art.png');
    await key('down');
    check(/^The Orchard/.test(await focus()), '▼: the poster under it');
    await key('down');
    check(/^Lantern/.test(await focus()), '▼ to a shorter last row: its last poster');
    await key('up');
    await key('left');
    await key('left');
    await key('left');
    await key('left', 100);
    check(!/Lantern|Glass|Red Kite/.test(await focus()), '◀ out of the grid: a category (' + await focus() + ')');
    await wait(500);

    console.log('VOD-3  A film: its page, playing, seeking, Back');
    await move('up', /^Drama$/);
    await wait(500);
    await key('right');
    await key('right');
    await key('down');
    check(/^North/.test(await focus()), 'on a film of the second row');
    await key('ok', 500);
    check(await focus() === 'Play' && await until(/1 h 30 min/) && await has(/Director: I\. Nobody/), 'its page, on Play, with its facts');
    await shot('VOD-film.png');
    await key('ok', 100);
    await key('back', 400);
    check(await focus() === 'Play' && await state() === 'NONE', 'Back while it opens: its page, nothing left open');
    await wait(600);
    check(await state() === 'NONE', 'and it does not start later');
    await key('ok', 900);
    check(/\/movie\/anna\/secret99\/1006\.mp4$/.test((await opened()).pop()) && await state() === 'PLAYING', 'Play: the film plays');
    check(await focus() === 'Pause' && await has(/10:00/), 'the controls: on Pause, its length');
    await shot('VOD-player.png');
    await key('up');
    await key('right', 100);
    await key('right', 100);
    await key('right', 100);
    var seeks = await page.evaluate(function () { return window.__mock.avplayCalls.filter(function (c) { return c.name === 'seekTo'; }).length; });
    await wait(1200);
    var after = await page.evaluate(function () { return window.__mock.avplayCalls.filter(function (c) { return c.name === 'seekTo'; }).length; });
    check(seeks === 0 && after === 1 && await time() > 30000, '▶ ▶ ▶ on the time bar: one seek, 30 s on');
    await wait(5200);
    check(!(await has(/Forward 30 s/)), 'the controls go after 5 s');
    await key('left', 200);
    check(await focus() === 'Pause' && await state() === 'PLAYING', 'an arrow brings them back, and does nothing else');
    await key('ff', 300);
    check(await time() > 60000, '⏩: 30 s on');
    await key('playpause', 200);
    check(await state() === 'PAUSED' && await focus() === 'Play', 'the remote\'s pause key');
    await key('right', 100);
    await key('right', 100);
    check(await focus() === 'Sound & subtitles', 'sound and subtitles');
    await key('ok', 300);
    check(await focus() === '✓ English' && await has(/Sound\s+✓\s+English\s+French\s+Subtitles\s+✓\s+Off\s+Arabic/), 'the ones the film has, by their languages');
    await shot('VOD-tracks.png');
    await key('down');
    await key('ok', 300);
    check(await focus() === 'Sound & subtitles' && await page.evaluate(function () { return window.__mock.avplayCalls.some(function (c) { return c.name === 'setSelectTrack' && c.args.join() === 'AUDIO,2'; }); }), 'French chosen, back on its button');
    await key('back', 400);
    check(/^Resume from 1:\d\d$/.test(await focus()) && await state() === 'NONE', 'Back: its page, "' + await focus() + '"');
    await key('back', 300);
    check(/^North/.test(await focus()), 'Back: the same poster');
    await key('back', 600);
    check(await state() === 'PLAYING' && /\/live\//.test((await opened()).pop()), 'Back: live TV, on its channel');
    check((await opened()).length > before, 'opened once more');

    }
    if (PART === 'continue') {
    console.log('VOD-4  Continue watching');
    await context.addInitScript(function (w) { if (!localStorage.getItem('motiontv.watched')) localStorage.setItem('motiontv.watched', JSON.stringify([w])); }, WATCHED);
    await openTv();
    await toLibrary(1);
    check(await focus() === 'Continue watching 1' && await has(/North/), 'first in the list, with the film');
    await key('right', 200);
    check(await has(/Stopped at 1:\d\d/) && await has(/Hold OK: film page/), 'where it stopped, and what the keys do');
    await key('ok', 900);
    check(await state() === 'PLAYING' && await time() > 60000, 'OK: plays on from there');
    await key('back', 400);
    check(/^North/.test(await focus()), 'Back: on its card');
    await hold('ok', 12, 60);
    check(/^Resume from/.test(await focus()), 'OK held: its page');
    await shot('VOD-film-watched.png');
    await key('down');
    check(await focus() === 'Remove from Continue watching', 'Remove from Continue watching');
    await key('ok', 300);
    check(await focus() === 'Play', 'taken off: Play');
    await key('back', 400);
    check(await focus() === 'Drama' && await has(/Nothing started yet|The Harbour/), 'Back: a category, with Continue watching gone (' + await focus() + ')');

    }
    if (PART === 'grid') {
    console.log('VOD-5  An empty category, a large one, and moving fast');
    await openTv();
    await toLibrary(1);
    await until(/The Harbour/);
    await key('down', 100);
    await key('down', 900);
    check(await focus() === 'Empty shelf' && await has(/This category is empty\./), 'an empty category says so');
    await key('right', 150);
    check(await focus() !== '0 in focus', 'the focus is never lost (' + await focus() + ')');
    if (/^Order/.test(await focus())) await key('left');
    await move('down', /^Empty shelf$/);
    await key('down', 100);
    check(await until(/Three thousand\s*3000/), 'three thousand films');
    await key('right');
    await hold('down', 60, 40);
    var row = await focus();
    var cards = await page.evaluate(function () { return document.querySelectorAll('.lib-card').length; });
    check(/^Big \d+/.test(row) && cards <= 20, 'a held ▼: on “' + row + '”, with ' + cards + ' posters in the page');
    await key('chdown');
    check(Number(/\d+/.exec(await focus())[0]) === Number(/\d+/.exec(row)[0]) + 10, 'CH−: a page down');
    await wait(400);
    var kept = await focus();
    await key('ok', 500);
    await key('back', 400);
    check(await focus() === kept, 'back from a page deep in the list: the same poster');
    for (var u = 0; u < 5; u++) await key('left', 90);
    await hold('down', 45, 60);
    check(/^Shelf 24/.test(await focus()), 'the categories scroll to their last (' + await focus() + ')');
    await shot('VOD-categories-end.png');

    }
    if (PART === 'search') {
    console.log('VOD-6  Search, the order, languages');
    await openTv();
    await toLibrary(1);
    await until(/The Harbour/);
    await key('up');
    check(/^(Movies|Series)$/.test(await focus()), '▲ from the first category: a tab (' + await focus() + ')');
    await move('right', /Search all/);
    await key('ok', 300);
    await page.keyboard.type('signl');
    check(await until(/Close to “signl”/), 'a word with a letter missing: names close to it');
    await key('ok', 500);
    check(/^Signal/.test(await focus()), 'Done: the first found');
    await shot('VOD-search.png');
    await key('back', 600);
    check(!(await has(/Close to/)) && await focus() !== '0 in focus', 'Back: the category again (' + await focus() + ')');
    await hold('up', 40, 30);
    await move('right', /^Languages/);
    await key('ok', 400);
    check(await focus() === 'French (FR) · 1 category ON', 'Languages: ' + await focus());
    await key('ok', 200);
    await shot('VOD-languages.png');
    await key('back', 400);
    check(await focus() === 'Languages · 1 hidden' && !(await has(/Films français/)), 'French left out, back on its button');

    await move('left', /^Series$/);
    await key('ok', 500);
    check(await focus() === 'Shows', 'the Series tab: on its first category');
    }
    if (PART === 'series') {
    console.log('VOD-7  Series');
    await openTv();
    await toLibrary(2);
    check(await focus() === 'Shows' && await until(/The Pier/), 'Series: on its first category');
    await key('right');
    await key('ok', 600);
    check(/^E1 Chapter 1/.test(await focus()) && await has(/2 seasons/), 'a series\' page, on its first episode');
    await shot('VOD-series.png');
    await key('up', 150);
    check(/^Season/.test(await focus()), '▲: the seasons (' + await focus() + ')');
    await move('right', /^Season 2$/);
    await key('ok', 300);
    check(/^E1/.test(await focus()), 'season 2, on its first episode');
    await key('down');
    await key('ok', 900);
    check(/\/series\/anna\/secret99\/202\.mkv$/.test((await opened()).pop()), 'its second episode plays');
    await page.evaluate(function () { window.webapis.avplay.seekTo(588000); });
    await wait(5600);
    check(await has(/Up next\s+S2 E3 · Chapter 3\s+Starts in \d+ seconds?\s+Back: stop here/), 'in its last seconds: the next one');
    await shot('VOD-up-next.png');
    await wait(8000);
    check(/\/203\.mkv$/.test((await opened()).pop()) && await state() === 'PLAYING', 'which starts by itself');
    await key('back', 500);
    check(await has(/Watched/) && /^E3/.test(await focus()), 'Back: the page on the episode that was on, the one before "Watched"');
    await key('back', 300);
    await key('down', 100);
    await key('right', 100);
    await key('ok', 500);
    await until(/lists no episodes/);
    check(await has(/The provider lists no episodes for this series\./), 'a series with no episodes says so');
    await key('back', 300);
    check(await has(/No episodes/), 'and its poster is marked');

    }
    if (PART === 'provider') {
    console.log('VOD-8  The provider down or slow: live TV as ever');
    await openTv();
    mode = 'down';
    await toLibrary(1);
    check(await has(/Loading…/) && await until(/not answering right now\. MotionTV keeps trying by itself/, 12000), 'a server that fails: said, and tried again by itself');
    check(await focus() === 'Try again', 'on Try again');
    await shot('VOD-provider-down.png');
    mode = 'ok';
    await key('ok', 800);
    check(await has(/The Harbour/) && await focus() === 'Drama', 'Try again: the films, on their category');
    await key('back', 500);
    await page.evaluate(function () { indexedDB.deleteDatabase('motiontv-library'); });
    await wait(300);
    mode = 'slow';
    await toLibrary(2);
    await key('back', 400);
    check(await state() === 'PLAYING' && /\/live\//.test((await opened()).pop()), 'Back while Series loads: live TV at once');
    await key('chup', 900);
    check(await has(/News Two/) && /\/2\.ts$/.test((await opened()).pop()), 'and channels change');
    await wait(4000);
    check(await state() === 'PLAYING' && await has(/News|^$/), 'the late answer changes nothing');
    mode = 'ok';

    }
    if (PART === 'text') {
    console.log('VOD-9  Text size 150 %');
    await openTv();
    await page.evaluate(function () {
      var s = JSON.parse(localStorage.getItem('motiontv.playlists'));
      s.textSizePercent = 150;
      localStorage.setItem('motiontv.playlists', JSON.stringify(s));
    });
    await page.goto(BASE + '/index.html');
    await until(/News/);
    await toLibrary(1);
    await wait(700);
    await key('right');
    await shot('VOD-browse-150.png');
    await key('ok', 600);
    await shot('VOD-film-150.png');
    await key('ok', 900);
    await shot('VOD-player-150.png');
    check(await state() === 'PLAYING', 'plays');
    }
  } finally {
    await browser.close();
    server.close();
  }
  problems.forEach(function (p) { check(false, p); });
  process.exit(failures ? 1 : 0);
}

/** Every part in a process of its own, two at a time; what each says, whole, as it ends. */
function all() {
  var left = PARTS.slice();
  var failed = [];
  function next() {
    var part = left.shift();
    if (!part) return Promise.resolve();
    return new Promise(function (resolve) {
      var said = '';
      var child = spawn(process.execPath, [__filename, OUT, part]);
      var timer = setTimeout(function () { said += '  FAIL  ' + part + ': not done after 90 s\n'; child.kill(); }, 90000);
      child.stdout.on('data', function (d) { said += d; });
      child.stderr.on('data', function (d) { said += d; });
      child.on('close', function (code) {
        clearTimeout(timer);
        if (code !== 0) failed.push(part);
        console.log(said);
        resolve();
      });
    }).then(next);
  }
  return Promise.all([next(), next()]).then(function () {
    console.log(failed.length ? 'Failed: ' + failed.join(', ') : 'All library checks passed.');
    console.log('Screenshots: ' + OUT);
    process.exit(failed.length ? 1 : 0);
  });
}

(PART ? main() : all()).catch(function (e) { console.error(e); process.exit(1); });
