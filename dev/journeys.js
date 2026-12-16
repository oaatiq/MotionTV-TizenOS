// Runs the parity journeys that phase B can run without a TV (docs/parity/04-JOURNEYS-AND-VALIDATION.md)
// on the viewer build, in a desktop Chromium at 1920 x 1080 with dev/mock-tizen.js standing in for
// the TV and its remote, and takes a screenshot of each screen on the way.
//
//   npm run journeys                 (builds the viewer build first)
//   node dev/journeys.js [output folder]
//
// What a pass here shows: the screens, words and key handling of the web layer, with a mock AVPlay
// that "plays" any address at once. What it does not: a TV's remote, its older Chromium, AVPlay, the
// video plane, or timing. The matrix keeps such rows NOT TESTED until the journey is run on a TV.

'use strict';

var http = require('http');
var zlib = require('zlib');
var fs = require('fs');
var os = require('os');
var path = require('path');
var chromium = require('playwright').chromium;

var ROOT = path.resolve(__dirname, '..');
var APP = path.join(ROOT, 'app');
var PORT = 18791;
var OUT = path.resolve(process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'motiontv-journeys-')));
var BASE = 'http://127.0.0.1:' + PORT;

// Twelve channels in three categories, numbered by their place (1 to 12), so that "1" "2" is a channel.
// Channel 3's name is longer than its row: it slides once the row is rested on (UX-33).
var LONG_NAME = 'News 24 Live: the election night results from every region of the country';
var GROUPS = [['News', ['Channel One', 'Channel Two', LONG_NAME]], ['Sport', ['Sport A', 'Sport B', 'Sport C', 'Sport D']],
  ['Films', ['Film One', 'Film Two', 'Film Three', 'Film Four', 'Film Five']]];
var PLAYLIST = '#EXTM3U\n';
var n = 0;
GROUPS.forEach(function (g) {
  g[1].forEach(function (name) {
    n++;
    PLAYLIST += '#EXTINF:-1 group-title="' + g[0] + '",' + name + '\n' + BASE + '/live/c' + n + '.m3u8\n';
  });
});

// An Xtream Codes panel with one account (anna / secret99) and four live channels in two categories.
var PANEL_USER = 'anna';
var PANEL_PASS = 'secret99';
var PANEL_CATEGORIES = [{ category_id: '1', category_name: 'Kids' }, { category_id: '2', category_name: 'Music' }];
var PANEL_STREAMS = [
  { name: 'Cartoons', stream_id: 101, category_id: '1' }, { name: 'Puppets', stream_id: 102, category_id: '1' },
  { name: 'Hits', stream_id: 201, category_id: '2' }, { name: 'Classics', stream_id: 202, category_id: '2' }
];

/** Classics is left out of the account's xmltv.php: its banner and More come from get_short_epg (D-02 b). */
var NOT_IN_GUIDE = 202;
/** The channels get_short_epg was asked for. */
var shortAsked = [];

/** The account's programme guide (xmltv.php), gzipped: the channels by name, around now. */
function panelGuide(res) {
  function at(ms) {
    var d = new Date(ms);
    function two(n) { return (n < 10 ? '0' : '') + n; }
    return d.getUTCFullYear() + two(d.getUTCMonth() + 1) + two(d.getUTCDate()) + two(d.getUTCHours()) + two(d.getUTCMinutes()) + '00 +0000';
  }
  var start = Date.now() - 20 * 60000;
  var xml = ['<?xml version="1.0" encoding="UTF-8"?>', '<tv>'];
  var inGuide = PANEL_STREAMS.filter(function (s) { return s.stream_id !== NOT_IN_GUIDE; });
  inGuide.forEach(function (s) { xml.push('<channel id="ch' + s.stream_id + '"><display-name>' + s.name + '</display-name></channel>'); });
  inGuide.forEach(function (s) {
    for (var h = 0; h < 3; h++) {
      xml.push('<programme start="' + at(start + h * 3600000) + '" stop="' + at(start + (h + 1) * 3600000) + '" channel="ch' + s.stream_id + '"><title>' + s.name + ' show ' + (h + 1) + '</title></programme>');
    }
  });
  xml.push('</tv>');
  res.writeHead(200, { 'Content-Type': 'application/gzip', 'Access-Control-Allow-Origin': '*' });
  res.end(zlib.gzipSync(Buffer.from(xml.join('\n'), 'utf8')));
}

function panel(req, res) {
  var q = {};
  (req.url.split('?')[1] || '').split('&').forEach(function (pair) {
    var kv = pair.split('=');
    if (kv[0]) q[decodeURIComponent(kv[0])] = decodeURIComponent(kv[1] || '');
  });
  var json = function (body) {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
    res.end(JSON.stringify(body));
  };
  if (q.username !== PANEL_USER || q.password !== PANEL_PASS) return json({ user_info: { auth: 0 } });
  if (q.action === 'get_live_categories') return json(PANEL_CATEGORIES);
  if (q.action === 'get_live_streams') return json(PANEL_STREAMS);
  if (q.action === 'get_short_epg') {
    // As panels answer: titles in base64, Unix timestamps; four programmes of an hour from 20 min ago.
    shortAsked.push(q.stream_id);
    var named = PANEL_STREAMS.filter(function (s) { return String(s.stream_id) === q.stream_id; })[0];
    var from = Math.floor(Date.now() / 1000) - 20 * 60;
    var listings = [];
    for (var p = 0; named && p < Number(q.limit || 4); p++) {
      listings.push({ title: Buffer.from(named.name + ' live ' + (p + 1), 'utf8').toString('base64'),
        start_timestamp: String(from + p * 3600), stop_timestamp: String(from + (p + 1) * 3600) });
    }
    return json({ epg_listings: listings });
  }
  return json({
    user_info: { auth: 1, status: 'Active', exp_date: String(Math.floor(Date.now() / 1000) + 90 * 86400), max_connections: '2', active_cons: '0', allowed_output_formats: ['m3u8', 'ts'] },
    server_info: { url: '127.0.0.1', port: String(PORT) }
  });
}

var TYPES = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.woff2': 'font/woff2' };
var configDelayMs = 0;
/** The playlist answered late, so that a load can be seen. */
var playlistDelayMs = 0;

function serve() {
  var server = http.createServer(function (req, res) {
    var rel = decodeURIComponent(req.url.split('?')[0]).replace(/^\/+/, '') || 'index.html';
    if (rel === 'panel/player_api.php') return panel(req, res);
    if (rel === 'panel/xmltv.php') return panelGuide(res);
    if (rel === 'journeys.m3u') {
      setTimeout(function () {
        res.writeHead(200, { 'Content-Type': 'audio/x-mpegurl', 'Access-Control-Allow-Origin': '*' });
        res.end(PLAYLIST);
      }, playlistDelayMs);
      return;
    }
    // No config.local.json here: answered late on request, so that the start-up screen stays long
    // enough to be seen.
    if (rel === 'config.local.json') {
      setTimeout(function () { res.writeHead(404); res.end(); }, configDelayMs);
      return;
    }
    var file = path.resolve(APP, rel);
    if (file.indexOf(APP + path.sep) !== 0 || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
      res.writeHead(404);
      res.end();
      return;
    }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise(function (resolve) { server.listen(PORT, '127.0.0.1', function () { resolve(server); }); });
}

var failures = 0;
function check(ok, what) {
  console.log((ok ? '  ok    ' : '  FAIL  ') + what);
  if (!ok) failures++;
}

// The remote's codes, as dev/mock-tizen.js registers them.
var KEY = { back: 10009, chup: 427, chdown: 428, info: 457, guide: 458, prech: 10190, menu: 18 };

async function main() {
  var bundle = fs.readFileSync(path.join(APP, 'js', 'app.js'), 'utf8');
  if (!/MOTIONTV_FLAVOUR = "viewer"/.test(bundle)) throw new Error('app/js/app.js is not the viewer build: run npm run journeys');
  var server = await serve();
  var browser = await chromium.launch();
  var problems = [];
  try {
    // The browser on UTC, whatever this computer's zone: the time check below depends on it.
    var context = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1, timezoneId: 'UTC' });
    // The exact time (src/app/netTime.ts), never from the real services here. The mock TV's zone is
    // the browser's UTC, which names no place, so the time is asked by the TV's address; the answer
    // is an hour ahead of UTC (as Lagos), so the list's clock shows the service's time, not the browser's.
    var timeAsked = 0;
    await context.route(/^https:\/\/(worldtimeapi\.org|time\.now|www\.cloudflare\.com)\//, function (route) {
      if (!/^https:\/\/worldtimeapi\.org\/api\/ip$/.test(route.request().url())) return route.abort();
      timeAsked++;
      var t = Date.now();
      var utc = new Date(t).toISOString().replace('Z', '+00:00');
      var local = new Date(t + 3600000).toISOString().replace('Z', '+01:00');
      return route.fulfill({
        status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' },
        body: JSON.stringify({
          abbreviation: 'WAT', client_ip: '203.0.113.9', datetime: local, dst: false, dst_from: null, dst_offset: 0,
          dst_until: null, raw_offset: 3600, timezone: 'Africa/Lagos', unixtime: Math.floor(t / 1000), utc_datetime: utc, utc_offset: '+01:00'
        })
      });
    });
    var page = await context.newPage();
    page.on('pageerror', function (e) { problems.push('page error: ' + e.message); });
    page.on('console', function (m) {
      if (m.type() === 'error' && !/Failed to load resource|webapis\.js/.test(m.text())) problems.push('console error: ' + m.text());
    });
    await page.addInitScript({ path: path.join(__dirname, 'mock-tizen.js') });

    // With PARITY_DUMP=1, each shot also gets <name>.json: every line of text on screen, its box, size,
    // weight and colour, for tools/parity-measure.py to measure against the Android references (phase E).
    var shot = async function (name) {
      await page.screenshot({ path: path.join(OUT, name) });
      if (!process.env.PARITY_DUMP) return;
      var boxes = await page.evaluate(function () {
        var out = [];
        var walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, null, false);
        var node;
        while ((node = walk.nextNode())) {
          var s = node.nodeValue.replace(/[\s ]+/g, ' ').trim();
          var el = node.parentElement;
          if (!s || !el || el.closest('script,style')) continue;
          var cs = getComputedStyle(el);
          if (cs.visibility === 'hidden' || cs.display === 'none' || Number(cs.opacity) === 0) continue;
          var range = document.createRange();
          range.selectNodeContents(node);
          var b = range.getBoundingClientRect();
          if (b.width < 1 || b.height < 1) continue;
          var e = el.getBoundingClientRect();
          out.push({ text: s, l: b.left, t: b.top, r: b.right, b: b.bottom, el: [e.left, e.top, e.right, e.bottom],
            size: cs.fontSize, weight: cs.fontWeight, family: cs.fontFamily.split(',')[0], color: cs.color, cls: el.className });
        }
        return out;
      });
      fs.writeFileSync(path.join(OUT, name.replace(/\.png$/, '.json')), JSON.stringify(boxes, null, 1));
    };
    var wait = function (ms) { return page.waitForTimeout(ms); };
    var text = function () { return page.evaluate(function () { return document.body.innerText; }); };
    var html = function () { return page.evaluate(function () { return document.getElementById('root').innerHTML; }); };
    var opened = function () { return page.evaluate(function () { return window.__mock.opened.length; }); };
    var lastOpened = function () {
      return page.evaluate(function () { var o = window.__mock.opened; return o.length ? o[o.length - 1] : ''; });
    };
    var key = async function (k, ms) {
      await page.keyboard.press(k);
      await wait(ms === undefined ? 250 : ms);
    };
    // A key a desktop keyboard does not have: sent as the TV sends it (the mock makes the app a TV,
    // which ignores the keyboard's stand-ins).
    var remote = async function (code, ms) {
      await page.evaluate(function (c) {
        ['keydown', 'keyup'].forEach(function (type) {
          var e = new KeyboardEvent(type, { bubbles: true, cancelable: true });
          Object.defineProperty(e, 'keyCode', { get: function () { return c; } });
          document.dispatchEvent(e);
        });
      }, code);
      await wait(ms === undefined ? 250 : ms);
    };
    // OK held for [ms], the TV repeating it every 100 ms; [during] runs while it is still held.
    var holdOk = async function (ms, during) {
      var send = function (type, repeat) {
        return page.evaluate(function (a) {
          var e = new KeyboardEvent(a.type, { bubbles: true, cancelable: true, repeat: a.repeat });
          Object.defineProperty(e, 'keyCode', { get: function () { return 13; } });
          document.dispatchEvent(e);
        }, { type: type, repeat: repeat });
      };
      await send('keydown', false);
      var start = Date.now();
      var duringDone = !during;
      while (Date.now() - start < ms) {
        await wait(100);
        await send('keydown', true);
        if (!duringDone && Date.now() - start >= during.at) {
          duringDone = true;
          await during.run();
        }
      }
      await send('keyup', false);
      await wait(300);
    };
    var waitForText = function (pattern, ms) {
      return page.waitForFunction(function (p) { return new RegExp(p).test(document.body.innerText); }, pattern.source, { timeout: ms || 10000, polling: 100 });
    };
    var hasText = async function (pattern) { return pattern.test(await text()); };
    // Where the elements a selector finds are on screen: [left, top, right, bottom] each, rounded.
    var boxes = function (sel) {
      return page.evaluate(function (q) {
        return Array.prototype.map.call(document.querySelectorAll(q), function (e) {
          var b = e.getBoundingClientRect();
          return [Math.round(b.left), Math.round(b.top), Math.round(b.right), Math.round(b.bottom)];
        });
      }, sel);
    };

    // ---- J-01: first launch, no playlist: the quick setup ----
    console.log('J-01  First launch with no playlist: the quick setup');
    configDelayMs = 1500;
    await page.goto(BASE + '/index.html');
    await wait(600);
    check(await hasText(/MotionTV\s+Starting television…/), 'the start-up screen: "MotionTV", "Starting television…"');
    await shot('tizen-B01-starting.png');
    await waitForText(/What did your provider send you\?/);
    configDelayMs = 0;
    check(await hasText(/Step 1 of 3/) && await hasText(/You will type it with the remote\./), 'then the quick setup: "What did your provider send you?", Step 1 of 3');
    check(/mtv-ws-card focus[^]*?A user name and password/.test(await html()), 'the sign-in card has the focus');
    check(await hasText(/A link/) && await hasText(/No provider yet/) && await hasText(/More options in Settings/), 'A link, No provider yet, More options in Settings');
    check(!(await hasText(/Use my phone instead|Scan the code/)), 'no phone setup (D-01, LIM-01)');
    check(await hasText(/Back: leave MotionTV/), 'CHOOSE is the first page: Back leaves MotionTV');
    check(!(await hasText(/MotionTV Probe|Phase 0|Phase 1/)), 'none of the probe\'s screens in the viewer build');
    await shot('tizen-D12-quick-setup-choose.png');
    var stepAt = await boxes('.mtv-ws-step');
    check(stepAt.length === 1 && Math.abs(stepAt[0][2] - 1411) <= 2,
      '"Step 1 of 3" ends where Android\'s Header Row puts it, 1411 px (half of what is left after the name: ' + JSON.stringify(stepAt) + ')');
    await key('Enter', 400);
    check(await hasText(/Your provider's sign-in/) && await hasText(/Server address/) && await hasText(/Show the password/), 'A user name and password: the sign-in page');
    await shot('tizen-D13-quick-setup-sign-in.png');
    await remote(KEY.back);
    check(await hasText(/What did your provider send you\?/), 'Back: CHOOSE again');
    await key('ArrowDown');
    await key('Enter', 400);
    check(await hasText(/Welcome to MotionTV/) && await hasText(/Settings\s+›/), 'More options in Settings: Settings on Playlists ("Welcome to MotionTV")');
    await shot('tizen-B02-settings-playlists-first.png');
    await remote(KEY.back);
    check(await hasText(/MotionTV Settings/), 'Back: the Settings menu');
    check(/mtv-menu-row focus[^]*?Playlists/.test(await html()), 'the focus on Playlists');
    await shot('tizen-B03-settings-menu.png');
    var menuRows = await boxes('.mtv-menu-row');
    check(menuRows.length > 2 && menuRows[1][1] - menuRows[0][1] === 108 && menuRows[0][3] - menuRows[0][1] === 100,
      'the menu\'s rows as Android\'s: 100 px, 108 apart, the focus border drawn inside (' + JSON.stringify(menuRows.slice(0, 2)) + ')');
    await remote(KEY.back, 400);
    check(await hasText(/What did your provider send you\?/), 'Back again, with still no playlist: the quick setup (exitAdmin)');

    // ---- J-16: a playlist link, in the quick setup ----
    console.log('J-16  A playlist link typed in the quick setup');
    await key('ArrowRight');
    check(/mtv-ws-card focus[^]*?A link/.test(await html()), '▶: A link');
    await key('Enter', 400);
    check(await hasText(/Your playlist link/) && await hasText(/Back: go back/), 'A link: "Your playlist link"');
    await key('Enter', 400); // into the field: the TV's keyboard
    check(await page.evaluate(function () { return document.activeElement && document.activeElement.id === 'edit'; }), 'OK on the field: it takes the typing');
    await page.keyboard.type('127.0.0.1:18791/journeys.m3u');
    await key('Enter', 400);
    check(await hasText(/127\.0\.0\.1:18791\/journeys\.m3u/), 'the link is kept and shown');
    await key('ArrowDown');
    await key('Enter', 600);
    check(await hasText(/Not added\s+That is not a playlist link: a playlist link starts with http:\/\/ or https:\/\/\. Nothing was changed\./),
      'a link without http://: "Not added … Nothing was changed."');
    check(/mtv-btn focus[^]*?Add the link/.test(await html()), 'the focus stays on Add the link');
    await shot('tizen-D14-quick-setup-not-added.png');
    await key('ArrowUp');
    await key('Enter', 400);
    await page.keyboard.press('Home');
    await page.keyboard.type('http://');
    await key('Enter', 400);
    await key('ArrowDown');
    playlistDelayMs = 2500;
    await key('Enter', 600);
    check(await hasText(/Loading your channels/) && await hasText(/Step 2 of 3/) && await hasText(/TV starts by itself once your channels have loaded/),
      'Add the link: "Loading your channels", Step 2 of 3');
    await shot('tizen-D15-quick-setup-loading.png');
    await remote(KEY.back);
    check(await hasText(/Loading your channels/), 'Back waits for the channels');
    await waitForText(/All set!/);
    playlistDelayMs = 0;
    var added = await text();
    check(/Your TV service is ready\./.test(added) && /12\s+Live channels/.test(added) && /TV starts in \d s/.test(added) && /Step 3 of 3/.test(added),
      'All set!: "Your TV service is ready.", 12 Live channels, "TV starts in N s", Step 3 of 3');
    check(/mtv-btn focus[^]*?Watch live TV now/.test(await html()), 'Watch live TV now has the focus');
    check(/OK or Back: watch now/.test(added), '"OK or Back: watch now"');
    await shot('tizen-D16-quick-setup-all-set.png');
    var before = await opened();
    await wait(5600);
    check((await opened()) > before && /\/live\/c1\.m3u8$/.test(await lastOpened()), 'TV starts by itself after 5 s, on the first channel');
    check(/class="mtv-banner"/.test(await html()), 'with its banner');
    await shot('tizen-B05-banner.png');

    // ---- J-07, J-08: select and play, open and close the list ----
    console.log('J-06 J-07 J-08  The channel list');
    await key('Enter', 400);
    check(/mtv-list/.test(await html()), 'OK on the picture opens the channel list');
    await shot('tizen-B06-channel-list.png');
    before = await opened();
    for (var i = 0; i < 2; i++) await key('ArrowDown', 120);
    check((await opened()) === before, 'moving the focus tunes nothing');
    // UX-33: a name cut by its row keeps its "…" while the focus passes, then slides once rested on.
    var slideOf = function () {
      return page.evaluate(function () {
        var box = document.querySelector('.mtv-crow.focus .mtv-cname');
        if (!box) return null;
        var run = box.querySelector('.mtv-slide-run');
        var first = run ? run.querySelector('.mtv-slide-text') : null;
        return {
          sliding: box.classList.contains('mtv-slide'), cut: box.scrollWidth > box.clientWidth,
          ellipsis: getComputedStyle(box).textOverflow, at: first ? first.getBoundingClientRect().left - box.getBoundingClientRect().left : null,
          end: !!box.querySelector('.mtv-slide-fade.end'), others: document.querySelectorAll('.mtv-slide').length
        };
      });
    };
    var still = await slideOf();
    check(!!still && still.cut && !still.sliding && still.ellipsis === 'ellipsis', 'UX-33: the focused row\'s long name ends in "…" while the focus has just come');
    await wait(1300);
    var s1 = await slideOf();
    await wait(600);
    var s2 = await slideOf();
    check(!!s1 && s1.sliding && s1.end && s1.others === 1 && s2.at !== null && s1.at !== null && s2.at < s1.at - 20 && s2.at > s1.at - 80,
      'UX-33: rested on for a second, it slides leftwards at 40 dp a second, its end faded; one row only (' + (s1 && s1.at) + ' → ' + (s2 && s2.at) + ' px)');
    await shot('tizen-D19-name-slides.png');
    await key('Enter', 600);
    check(/\/live\/c3\.m3u8$/.test(await lastOpened()) && !/mtv-list/.test(await html()), 'OK tunes the focused channel; the list closes');
    await key('Enter', 400);
    before = await opened();
    await key('Enter', 600);
    check((await opened()) === before && /class="mtv-banner"/.test(await html()), 'OK on the channel already on: the list closes, the banner shows, no retune');
    await remote(KEY.back, 400);
    check(/mtv-list/.test(await html()), 'Back on the picture opens the list');
    await remote(KEY.chdown, 1200);
    check(!/mtv-list/.test(await html()) && /\/live\/c2\.m3u8$/.test(await lastOpened()), 'CH− in the list changes the channel and closes the list');

    // ---- J-05: browse the categories ----
    console.log('J-05  Browse the categories');
    await key('Enter', 400);
    await key('ArrowLeft', 300);
    check(/mtv-crow focus[^]*?mtv-kname" dir="auto">News</.test(await html()) || /mtv-krow[^"]*focus[^]*?News/.test(await html()), '◀: the categories, on News');
    await shot('tizen-E01-list-categories.png');
    await key('ArrowDown', 60);
    var early = await html();
    await wait(300);
    check(/mtv-title" dir="auto">News</.test(early) && /mtv-title" dir="auto">Sport</.test(await html()), 'the focused category\'s channels show once the focus rests (140 ms)');
    await key('ArrowRight', 300);
    await key('ArrowDown', 200);
    await key('ArrowDown', 200);
    await key('ArrowLeft', 200);
    await key('ArrowDown', 400);
    await key('ArrowUp', 400);
    await key('ArrowRight', 300);
    check(/mtv-crow two(?: bare)? focus"><span class="mtv-mark"><\/span><span class="mtv-num">6</.test(await html()), 'back in Sport, the focus is on the channel last focused there');
    await key('ArrowLeft', 200);
    await key('ArrowLeft', 300);
    check(/mtv-tile focus/.test(await html()), '◀ ◀: Settings on the rail');
    await shot('tizen-B07-list-rail.png');
    await key('ArrowRight', 200);
    await remote(KEY.chup, 1200);

    // ---- J-11: shortcuts ----
    console.log('J-11  Channel shortcuts');
    before = await opened();
    await remote(KEY.chup, 600);
    check((await opened()) === before + 1, 'CH+ tunes the next channel at once');
    await remote(49, 150);
    await remote(50, 300);
    check(await hasText(/Channel\s+12\s+Film Five\s+OK to watch/), 'digits "1" "2": the number entry, with the channel it is');
    await shot('tizen-B08-number-entry.png');
    await key('Enter', 600);
    check(/\/live\/c12\.m3u8$/.test(await lastOpened()), 'OK watches channel 12');
    await remote(57, 150);
    await remote(57, 2800);
    check(await hasText(/No channel 99/), 'a number with no channel: "No channel 99"');
    await shot('tizen-B09-no-channel.png');
    check(/\/live\/c12\.m3u8$/.test(await lastOpened()), 'and nothing changes');
    await remote(KEY.prech, 600);
    var prev = await lastOpened();
    await remote(KEY.prech, 600);
    check(!/c12\.m3u8$/.test(prev) && /c12\.m3u8$/.test(await lastOpened()), 'PRE-CH: the channel before, and back');
    await wait(4800);
    await remote(KEY.info, 300);
    check(/class="mtv-banner"/.test(await html()), 'Info shows the banner');
    await remote(KEY.guide, 300);
    check(!/class="mtv-banner"/.test(await html()), 'Guide hides it');

    // ---- OK held: Settings ----
    console.log('J-10  Settings from TV, and Back through it');
    await holdOk(2300, {
      at: 1200,
      run: async function () {
        var cls = await page.evaluate(function () { return document.getElementById('hold').className; });
        check(cls === 'on' && await hasText(/Keep holding OK for Settings/), 'OK held: the ring fills, "Keep holding OK for Settings"');
        await shot('tizen-B10-hold-ok.png');
      }
    });
    check(await hasText(/MotionTV Settings/), 'let go after 2 s: Settings');
    check(/Playlists[^]*Channels &amp; favorites[^]*Preferences[^]*Diagnostics[^]*Updates[^]*Back to TV[^]*Exit MotionTV/.test(await html()),
      'the menu: Playlists, Channels & favorites, Preferences, Diagnostics, Updates, then Back to TV and Exit MotionTV');
    for (var dn = 0; dn < 4; dn++) await key('ArrowDown');
    await key('ArrowRight', 300);
    check(await hasText(/This MotionTV/), '▶ opens Updates');
    await shot('tizen-B11-updates.png');
    await remote(KEY.back);
    check(/mtv-menu-row focus[^]*?Updates/.test(await html()), 'Back: the menu, on Updates');
    before = await opened();
    await remote(KEY.back, 600);
    check(!(await hasText(/MotionTV Settings/)) && (await opened()) === before + 1, 'Back: TV, the channel tuned again');
    await remote(KEY.menu, 300);
    check(await hasText(/MotionTV Settings/), 'Menu opens Settings');
    for (var db = 0; db < 5; db++) await key('ArrowDown');
    await key('Enter', 600);
    check(!(await hasText(/MotionTV Settings/)), 'Back to TV');

    // ---- J-12: favorites ----
    console.log('J-12  Add and remove favorites');
    await key('Enter', 400);
    var name = await page.evaluate(function () {
      var row = document.querySelector('.mtv-chans .mtv-crow.focus .mtv-cname');
      return row ? row.textContent : '';
    });
    var said = function (words) {
      return new RegExp('\u2068?' + name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\u2069? ' + words);
    };
    await holdOk(700);
    check(await hasText(said('added to Favorites')) && /mtv-crow two(?: bare)? focus[^]*?mtv-star">★</.test(await html()),
      'OK held on a channel: ★ and "“name” added to Favorites"');
    await shot('tizen-C03-favorite.png');
    check(/mtv-list/.test(await html()), 'the list stays open');
    await key('ArrowLeft', 300);
    for (var u = 0; u < 6; u++) await key('ArrowUp', 80);
    await wait(300);
    check(/mtv-search focus/.test(await html()), '▲ past the first category: the search field (Find a channel)');
    await key('ArrowDown', 300);
    check(await hasText(/Favorites\s+1/), 'Favorites counts it');
    await key('ArrowRight', 300);
    await holdOk(700);
    check(await hasText(said('removed from Favorites')) && await hasText(/No favorite channels yet\./),
      'held again in Favorites: removed, "No favorite channels yet."');
    await remote(KEY.back, 400);

    // ---- J-15: Channels & favorites, Preferences, the Settings PIN, Diagnostics ----
    console.log('J-15  Channels & favorites, Preferences, Settings PIN, Diagnostics');
    var clearField = function () { return page.evaluate(function () { var e = document.getElementById('edit'); if (e) e.value = ''; }); };
    await remote(KEY.menu, 400);
    await key('ArrowDown');
    check(await hasText(/Mark the channels watched most with ★\./) && await hasText(/TV shows\s+All channels/), 'the menu\'s panel on Channels & favorites');
    await key('Enter', 400);
    check(await hasText(/Show only favorite channels\s+OFF/) && await hasText(/OK: add or remove a favorite ★/), 'Channels & favorites: the switch and the channels');
    await key('ArrowDown');
    await key('Enter', 300);
    check(/mtv-crow focus"><span class="mtv-mark"><\/span><span class="mtv-num">1<[^]*?mtv-star">★</.test(await html()), 'OK on a channel: ★');
    await key('ArrowUp');
    await key('Enter', 300);
    check(await hasText(/Show only favorite channels\s+ON/), 'OK on the switch: favorites only');
    await shot('tizen-D06-channels-favorites.png');
    await remote(KEY.back, 300);
    check(/mtv-menu-row focus[^]*?Channels &amp; favorites[^]*?1 ★/.test(await html()), 'Back: the menu, on Channels & favorites, "1 ★"');
    await remote(KEY.back, 600);
    await remote(KEY.chup, 600);
    check(/\/live\/c1\.m3u8$/.test(await lastOpened()), 'favorites only: CH+ goes through the favorites alone (channel 1)');
    await remote(KEY.chup, 600);
    check(/\/live\/c1\.m3u8$/.test(await lastOpened()), 'and stays on it, the only one');
    await remote(KEY.menu, 400);
    await key('ArrowDown');
    await key('Enter', 400);
    await key('Enter', 300);
    check(await hasText(/Show only favorite channels\s+OFF/), 'favorites only off again');
    await remote(KEY.back, 300);
    await remote(KEY.back, 600);

    await remote(KEY.menu, 400);
    await key('ArrowDown');
    await key('ArrowDown');
    await key('Enter', 400);
    check(await hasText(/Preferences/) && /mtv-set-row focus[^]*?Text size on TV[^]*?Normal/.test(await html()), 'Preferences: on Text size on TV, Normal');
    check(!(await hasText(/Even volume|Match refresh rate|Maximum quality/)), 'no Even volume, Match refresh rate or Maximum quality (D-04, LIM-07)');
    await key('ArrowRight', 300);
    check(/mtv-set-row focus[^]*?Large/.test(await html()) && await hasText(/◀︎ ▶︎ or OK: change\s+•\s+Back: Settings/), '▶: Large, the panel\'s preview at that size');
    await shot('tizen-D07-preferences-text-size.png');
    var preview = await boxes('.mtv-set-preview');
    check(preview.length === 1 && preview[0][3] - preview[0][1] > 24 + 2 * 60,
      'the text size preview wraps as Android\'s BasicText, every line shown (' + JSON.stringify(preview) + ')');
    await remote(KEY.back, 300);
    await remote(KEY.back, 600);
    await key('Enter', 600);
    var big = await page.evaluate(function () {
      var row = document.querySelector('.mtv-crow.focus');
      return { cls: document.getElementById('root').className, h: row ? Math.round(row.getBoundingClientRect().height) : 0,
        font: row ? getComputedStyle(row.querySelector('.mtv-cname')).fontSize : '' };
    });
    // As on Android (Compose's font scale tables): 22 sp is 24.5 sp at 125 %, a two-line row 73.25 dp.
    check(/ts125/.test(big.cls) && big.font === '49px' && big.h === 147, 'Large: the list\'s text at 125 % as Android has it (44 → 49 px), a two-line row 147 px (' + JSON.stringify(big) + ')');
    check(/mtv-kname" dir="auto">Favorites<\/span><span class="mtv-kcount">1</.test(await html()) && /mtv-crow two(?: bare)? focus[^]*?Channel One[^]*?mtv-star">★</.test(await html()),
      'Favorites counts the favorite made in Settings (1), as its row\'s ★ shows (phase E)');
    await shot('tizen-D08-list-large-text.png');
    await key('Enter', 600);
    await remote(KEY.menu, 400);
    await key('ArrowDown');
    await key('ArrowDown');
    await key('Enter', 400);
    await key('ArrowRight', 300);
    check(/mtv-set-row focus[^]*?Extra large/.test(await html()), '▶ again: Extra large');
    await remote(KEY.back, 300);
    await remote(KEY.back, 600);
    await key('Enter', 600);
    var bigger = await page.evaluate(function () {
      var row = document.querySelector('.mtv-crow.focus');
      return { cls: document.getElementById('root').className, h: row ? Math.round(row.getBoundingClientRect().height) : 0,
        font: row ? getComputedStyle(row.querySelector('.mtv-cname')).fontSize : '' };
    });
    // Compose's 1.5 table: 22 sp is 27 sp; with no guide, no programme line, so a row is its least,
    // 76.5 dp (80 dp with a programme); no row made smaller to fit (spec §4.2).
    check(/ts150/.test(bigger.cls) && bigger.font === '54px' && bigger.h === 153,
      'Extra large: the list\'s text at 150 % as Android has it (44 → 54 px), a two-line row with no programme 153 px (' + JSON.stringify(bigger) + ')');
    await shot('tizen-E02-list-largest-text.png');
    await key('Enter', 600);
    await remote(KEY.menu, 400);
    await key('ArrowDown');
    await key('ArrowDown');
    await key('Enter', 400);
    await key('ArrowLeft', 300);
    check(/mtv-set-row focus[^]*?Large/.test(await html()), '◀: Large');
    await key('ArrowLeft', 300);
    check(/mtv-set-row focus[^]*?Normal/.test(await html()), '◀: Normal again');
    for (var dp = 0; dp < 3; dp++) await key('ArrowDown');
    check(/mtv-set-row focus[^]*?Start with the TV[^]*?On the TV/.test(await html()) &&
      await hasText(/Autorun Last App[^]*with MotionTV on screen[^]*not for apps installed from a computer[^]*first on the TV.s home screen/),
      'Start with the TV: the TV\'s own setting, and what the TV does with apps installed from a computer (LIM-16)');
    await shot('tizen-D09-start-with-tv.png');
    await key('ArrowDown');
    check(/mtv-set-row focus[^]*?Opens on[^]*?Last channel/.test(await html()) && await hasText(/◀︎ ▶︎: change\s+•\s+OK: choose\s+•\s+Back: Settings/),
      'Opens on: Last channel; "◀ ▶: change • OK: choose"');
    await key('ArrowRight', 300);
    check(await hasText(/Always 1\s+Channel One/), '▶: A chosen channel, the one on (1  Channel One)');
    await key('Enter', 400);
    check(await hasText(/Choose the channel MotionTV opens on/) && /mtv-crow focus[^]*?mtv-check/.test(await html()), 'OK: the channels to choose from, on the one chosen (✓)');
    await key('7', 300);
    check(/mtv-crow focus"><span class="mtv-mark"><\/span><span class="mtv-num">7</.test(await html()) && /mtv-set-typed">7</.test(await html()), '7: to channel 7');
    await shot('tizen-D09-start-channel.png');
    await key('Enter', 400);
    check(/mtv-set-row focus[^]*?Opens on[^]*?7&nbsp;&nbsp;Sport D|mtv-set-row focus[^]*?Opens on[^]*?7  Sport D/.test(await html()), 'OK: back in Preferences, on Opens on: 7  Sport D');
    await key('ArrowLeft', 300);
    check(/mtv-set-row focus[^]*?Opens on[^]*?Last channel/.test(await html()), '◀: Last channel again');
    for (var dq = 0; dq < 3; dq++) await key('ArrowDown');
    check(/mtv-set-row focus[^]*?Settings PIN[^]*?None/.test(await html()), 'Settings PIN: None');
    await key('ArrowRight', 300);
    await key('Enter', 300);
    await page.keyboard.type('1234');
    await key('Enter', 300);
    await key('ArrowDown');
    await key('Enter', 300);
    check(/mtv-set-row focus[^]*?Settings PIN[^]*?Set/.test(await html()), 'a PIN typed and saved: Set');
    await remote(KEY.back, 300);
    await remote(KEY.back, 600);
    await remote(KEY.menu, 400);
    check(await hasText(/Enter settings PIN/) && !(await hasText(/MotionTV Settings/)), 'Settings asks for the PIN');
    await key('Enter', 300);
    await page.keyboard.type('9999');
    await key('Enter', 300);
    check(await hasText(/Incorrect PIN/), 'a wrong PIN: "Incorrect PIN"');
    await shot('tizen-D10-pin.png');
    await key('Enter', 300);
    await clearField();
    await page.keyboard.type('1234');
    await key('Enter', 400);
    check(await hasText(/MotionTV Settings/), 'the PIN: Settings');
    await key('ArrowDown');
    await key('ArrowDown');
    await key('Enter', 400);
    for (var dr = 0; dr < 7; dr++) await key('ArrowDown');
    await key('ArrowRight', 300);
    await key('ArrowDown');
    await key('ArrowRight');
    await key('Enter', 300);
    check(/mtv-set-row focus[^]*?Settings PIN[^]*?None/.test(await html()), 'Clear PIN: None');
    await remote(KEY.back, 300);
    await key('ArrowDown');
    check(await hasText(/How the channel played/), 'the menu\'s panel on Diagnostics');
    await key('Enter', 400);
    check(await hasText(/Diagnostics/) && await hasText(/Check this channel/) && await hasText(/Video codec/) && await hasText(/History/), 'Diagnostics: Check this channel, the figures, the history');
    await shot('tizen-D11-diagnostics-open.png');
    check(/mtv-btn focus" id="mtv-focus">Check this channel/.test(await html()), 'Diagnostics opens on Check this channel, drawn focused');
    await key('Enter', 1200);
    check(await hasText(/Reachability\s+(Reachable|Not reachable)/), 'Check this channel: Reachable or Not reachable');
    await key('ArrowDown', 300);
    check(/mtv-diag-entry focus/.test(await html()), '▼: through the history');
    await shot('tizen-D11-diagnostics.png');
    await remote(KEY.back, 300);
    await key('ArrowUp');
    await key('ArrowUp');
    await key('Enter', 400);
    await key('ArrowDown');
    await key('Enter', 300);
    check(await hasText(/Show only favorite channels\s+OFF/) && !/mtv-crow focus[^]*?mtv-star/.test(await html()), 'channel 1 no longer a favorite');
    await remote(KEY.back, 300);
    await remote(KEY.back, 600);

    // ---- J-02, J-03 (Settings › Playlists › A login, until the quick setup of phase D) ----
    console.log('J-02 J-03  A provider login in Settings › Playlists › A login');
    await remote(KEY.menu, 300);
    await key('Enter', 400);
    await key('ArrowRight');
    await key('Enter', 400);
    check(await hasText(/Provider login/) && await hasText(/The server address, user name and password your provider gave you for apps\./),
      'A login: "Provider login", with what to type');
    await key('Enter', 300);
    await page.keyboard.type('127.0.0.1:18791/panel');
    await key('Enter', 300);
    await key('ArrowDown');
    await key('Enter', 300);
    await page.keyboard.type(PANEL_USER);
    await key('Enter', 300);
    for (var d = 0; d < 4; d++) await key('ArrowDown');
    await key('Enter', 600);
    check(await hasText(/Not added\s+Enter the user name and password your provider gave you\. Nothing was changed\./), 'no password: "Enter the user name and password your provider gave you."');
    for (var w = 0; w < 3; w++) await key('ArrowUp');
    await key('Enter', 300);
    await page.keyboard.type(PANEL_PASS);
    await key('Enter', 300);
    check(/mtv-field-value">••••••••</.test(await html()), 'the password shows as dots');
    await shot('tizen-C04-login.png');
    await key('ArrowDown');
    await key('ArrowDown');
    await key('ArrowDown');
    await key('Enter', 100);
    await waitForText(/Added “127\.0\.0\.1 \(2\)”/);
    added = await text();
    check(/Saved\. It is not in use yet\./.test(added) && /4 channels/.test(added) && /TV keeps showing “127\.0\.0\.1” until you choose Use this playlist\./.test(added),
      'a second playlist: Added, "Saved. It is not in use yet.", 4 channels, TV keeps showing the first');
    check(/mtv-btn focus[^]*?Use this playlist/.test(await html()), 'Use this playlist has the focus');
    await shot('tizen-C05-added-not-in-use.png');
    await key('Enter', 100);
    await waitForText(/Your channels are ready\./);
    check(/mtv-btn focus[^]*?Watch now/.test(await html()), 'Use this playlist: in use, "Your channels are ready.", Watch now');
    before = await opened();
    await wait(5600);
    check((await opened()) > before && /\/panel\/live\/anna\/secret99\/101\.(m3u8|ts)$/.test(await lastOpened()), 'TV starts on the account\'s first channel');

    // ---- Phase D: what is on in the list, More, the search field, the banner's Now and Next ----
    console.log('UX-20..39  What is on, More, Find a channel, the banner (phase D)');
    var rootHas = function (source, ms) {
      return page.waitForFunction(function (p) { return new RegExp(p).test(document.getElementById('root').innerHTML); },
        source, { timeout: ms || 15000, polling: 100 }).then(function () { return true; }, function () { return false; });
    };
    await key('Enter', 400);
    // The focused row's programme, cut by the ▶ (i) chip beside it, slides once rested on (UX-33).
    check(await rootHas('(mtv-prog-title" dir="auto"[^>]*|mtv-slide-text")>Cartoons show 1<') && await rootHas('mtv-prog-title" dir="auto">Puppets show 1<'),
      'the list: each channel on two lines, its name and what is on (the account\'s guide, read on the TV)');
    check(/mtv-crow two(?: bare)? focus[^]*?Cartoons[^]*?min left[^]*?mtv-more-chip/.test(await html()),
      'the focused row: the programme, "N min left", and the ▶ (i) chip');
    await shot('tizen-D01-list-programmes.png');
    var clockText = await page.evaluate(function () { var c = document.querySelector('.mtv-clock'); return c ? c.textContent : ''; });
    var shownMinutes = (function (m) {
      if (!m) return -1;
      var h = Number(m[1]) % (m[3] ? 12 : 24) + (m[3] === 'PM' ? 12 : 0);
      return h * 60 + Number(m[2]);
    })(/(\d+):(\d\d)\s*([AP]M)?/.exec(clockText));
    var aheadMinutes = function (ms) { var d = new Date(ms + 3600000); return d.getUTCHours() * 60 + d.getUTCMinutes(); };
    check(timeAsked > 0 && (shownMinutes === aheadMinutes(Date.now()) || shownMinutes === aheadMinutes(Date.now() - 60000)),
      'the list\'s clock: the time service\'s, an hour ahead of the browser\'s UTC (' + clockText + ')');
    await page.evaluate(function () { window.__mock.gateway(false); });
    check(await rootHas('mtv-conn-text">No network connection<', 6000) &&
      /mtv-head[^]*?mtv-conn[^]*?class="mtv-body" style="top:/.test(await html()),
      'the network lost for 3 s: "No network connection" under the list\'s title, the columns moved down');
    check(/mtv-crow two(?: bare)? focus[^]*?Cartoons/.test(await html()), 'the focus stays on its channel');
    await shot('tizen-D17-list-no-network.png');
    await page.evaluate(function () { window.__mock.gateway(true); });
    check(await page.waitForFunction(function () { return !/mtv-conn/.test(document.getElementById('root').innerHTML); },
      null, { timeout: 5000, polling: 100 }).then(function () { return true; }, function () { return false; }),
      'the network back: the badge goes');
    await key('ArrowRight', 400);
    var more = await text();
    check(/mtv-more"/.test(await html()) && /Now\s+Cartoons show 1/.test(more) && /min left/.test(more) && /Next\s+\d+:\d\d( [AP]M)?\s+Cartoons show 2/.test(more) && /OK\s+▶︎?\s*Watch/.test(more),
      '▶: More, at the right of the channels: Now, its bar and times, Next, "OK ▶ Watch"');
    check(await hasText(/OK: watch\s+•\s+Hold OK: favorite\s+•\s+▲ ▼: browse channels\s+•\s+◀ \/ Back: close/), 'More\'s hints');
    // Cut beside the ▶ (i) chip, the programme fits the row beside More: it stops and rests whole, as
    // Android's slide starts again when its place's width changes (phase E, measured against R-12).
    check(await rootHas('mtv-crow two(?: bare)? focus[^]*?mtv-prog-title" dir="auto" data-slide-at="programme">Cartoons show 1<', 4000) &&
      !/mtv-crow two(?: bare)? focus[^]*?mtv-slide-run/.test(await html()),
      'More open: the focused row\'s programme, which fits there, no longer slides');
    await shot('tizen-D02-more-now-next.png');
    await key('ArrowDown', 400);
    check(await hasText(/Now\s+Puppets show 1/), '▼ in More: the next channel\'s, without tuning it');
    await key('ArrowLeft', 400);
    check(!/mtv-more"/.test(await html()) && /mtv-crow two(?: bare)? focus[^]*?Puppets/.test(await html()), '◀: More closes, the focus stays on the channel');
    await key('ArrowLeft', 300);
    for (var up = 0; up < 6; up++) await key('ArrowUp', 80);
    await wait(300);
    check(/mtv-search focus/.test(await html()) && await hasText(/OK: type a name or number\s+•\s+▼: categories\s+•\s+Back: exit/),
      '▲ past the first category: Find a channel, with its hints');
    await key('Enter', 300);
    check(await page.evaluate(function () { return document.activeElement && document.activeElement.id === 'mtv-search-input'; }), 'OK: the keyboard, in the field');
    await page.keyboard.type('hit', { delay: 60 });
    await wait(400);
    check(await page.evaluate(function () { return document.activeElement && document.activeElement.id === 'mtv-search-input'; }) &&
      /mtv-title" dir="auto">Find “hit”</.test(await html()) && /mtv-cname" dir="auto"[^>]*>Hits</.test(await html()),
      'typing "hit": the found channels show as it is typed, the keyboard stays up');
    await shot('tizen-D03-search-typing.png');
    await key('Enter', 400);
    check(/mtv-crow two(?: bare)? focus[^]*?Hits/.test(await html()) && await hasText(/◀: search\s+•\s+Back: clear search/), 'Done: the focus on what was found');
    await remote(KEY.back, 400);
    check(/mtv-search focus/.test(await html()) && await hasText(/Find a channel/) && /mtv-title" dir="auto">All channels</.test(await html()),
      'Back: the search cleared, the focus on the field, All channels again');
    await key('ArrowDown', 300);
    check(/mtv-krow focus"><span class="mtv-kname" dir="auto">Favorites</.test(await html()), '▼ from the field: the first category in sight, Favorites');
    await key('ArrowDown', 400);
    await key('ArrowRight', 300);
    var cur = await page.evaluate(function () { var r = document.querySelector('.mtv-crow.focus .mtv-cname'); return r ? r.textContent : ''; });
    before = await opened();
    await key('Enter', 600);
    check(!/mtv-list/.test(await html()), 'OK on the channel on: the list closes (' + cur + ')');
    await page.waitForFunction(function () { return !document.querySelector('.mtv-banner'); }, null, { timeout: 9000 }).catch(function () {});
    await remote(KEY.info, 400);
    var banner = await text();
    check(/class="mtv-banner"/.test(await html()) && /Now\s+Cartoons show 1/.test(banner) && /Next\s+Cartoons show 2/.test(banner) && /mtv-bbar/.test(await html()),
      'Info: the banner with Now (and its bar) and Next; the clock card at the top right');
    check(/mtv-clock-card/.test(await html()), 'the clock card shows with the banner');
    await shot('tizen-D04-banner-now-next.png');

    // ---- D-02 b: the account's short guide, for a channel its TV guide lacks ----
    console.log('D-02 b  The account\'s short guide, for a channel its TV guide lacks');
    shortAsked.length = 0;
    for (var z = 0; z < 3; z++) await remote(KEY.chup, 300);
    check(await waitForText(/Now\s+Classics live 1/, 6000).then(function () { return true; }, function () { return false; }) && await hasText(/Next\s+Classics live 2/),
      'CH+ to Classics, which the account\'s xmltv.php lacks: the banner\'s Now and Next from its short guide (get_short_epg)');
    check(shortAsked.join(',') === String(NOT_IN_GUIDE), 'the panel asked for the channel stopped on only (' + shortAsked.join(',') + ')');
    await key('Enter', 400);
    await key('ArrowRight', 400);
    check(await hasText(/Now\s+Classics live 1/) && await hasText(/Next\s+\d+:\d\d( [AP]M)?\s+Classics live 2/) && shortAsked.length === 1,
      '▶: More on Classics, from the same answer, not asked again');
    await shot('tizen-D20-short-guide-more.png');
    await key('ArrowLeft', 300);
    await remote(KEY.back, 400);
    for (z = 0; z < 3; z++) await remote(KEY.chdown, 300);
    await wait(600);
    await remote(KEY.guide, 300);

    // ---- J-16, again: Saved playlists, Already saved, and switching back ----
    console.log('J-16  Saved playlists, Already saved, Use this playlist');
    await remote(KEY.menu, 300);
    check(await hasText(/Saved playlists\s+2/), 'the menu counts the saved playlists');
    await key('Enter', 400);
    var list = await text();
    check(/Saved playlists/.test(list) && /127\.0\.0\.1 \(2\)\s+IN USE\s+Xtream login · 4 channels · updated today/.test(list) && /Active until/.test(list),
      'Saved playlists: the login in use, outlined, with its channels and "Active until …"');
    check(/127\.0\.0\.1\s+M3U link\s+Not in use\s+Use this playlist/.test(list), 'the link, with "Not in use" and Use this playlist');

    // ---- IPTV-14: the account's programme guide, read on the TV ----
    console.log('IPTV-14  The account\'s programme guide (xmltv.php, gzipped)');
    await key('ArrowDown');
    await key('ArrowDown');
    await key('ArrowDown');
    await key('Enter', 400);
    check(await hasText(/In use: TV shows this playlist's 4 channels\./), 'the login\'s playlist page');
    await waitForText(/Programme guide: Now and Next for 3 channels, updated today \d\d:\d\d\./, 15000).then(function () {}, function () {});
    check(await hasText(/Programme guide: Now and Next for 3 channels, updated today \d\d:\d\d\./),
      'the guide of the account (xmltv.php) loaded on the TV: "Programme guide: Now and Next for 3 channels, updated today …" (Classics left out of it)');
    await shot('tizen-C08-guide-status.png');
    await remote(KEY.back, 400);
    await key('Enter', 400);
    await key('Enter', 300);
    await page.keyboard.type('http://127.0.0.1:18791/journeys.m3u');
    await key('Enter', 300);
    await key('ArrowDown');
    await key('ArrowDown');
    await key('Enter', 100);
    await waitForText(/Already saved/);
    check(await hasText(/This playlist is saved already, as “127\.0\.0\.1”\./), 'the same link again: "Already saved"');
    await remote(KEY.back, 300);
    await key('ArrowDown');
    check(/mtv-pl-row focus[^]*?127\.0\.0\.1</.test(await html()), '▼: the first saved playlist, the link');
    await key('ArrowDown');
    check(/mtv-pl-use focus/.test(await html()), '▼ again: its Use this playlist');
    await shot('tizen-C06-saved-playlists.png');
    await key('Enter', 100);
    await waitForText(/Now using “127\.0\.0\.1”/);
    check(/mtv-btn focus[^]*?Watch now/.test(await html()), '"Now using “127.0.0.1”", Watch now');
    await shot('tizen-C07-now-using.png');
    await key('Enter', 600);
    check(/\/live\/c\d+\.m3u8$/.test(await lastOpened()), 'Watch now: TV on the link\'s channels again');

    // ---- UX-47, NAV-30, IPTV-18: the Viewer's Playlists, once Settings allows it ----
    console.log('UX-47 NAV-30  Playlists in the channel list');
    await remote(KEY.menu, 300);
    await key('Enter', 400);
    var viewerToggle = /mtv-toggle focus[^>]*><span class="mtv-toggle-label">Let viewers switch playlists<\/span><span class="mtv-toggle-state">OFF/;
    for (var tries = 0; tries < 20 && !viewerToggle.test(await html()); tries++) await key('ArrowDown', 120);
    check(viewerToggle.test(await html()) && await hasText(/Off: playlists are chosen here only\. On: the channel list offers them too, by these names\./),
      'Settings › Playlists: "Let viewers switch playlists", off, with what it would do');
    await key('Enter', 300);
    check(await hasText(/The\s+channel\s+list\s+has\s+Playlists\s+at\s+its\s+left,\s+under\s+Settings:\s+it\s+shows\s+these\s+playlists\s+by\s+their\s+names,\s+to\s+choose\s+from\./),
      'on: the channel list offers the playlists');
    await remote(KEY.back, 300);
    await remote(KEY.back, 600);
    await key('Enter', 400);
    await key('ArrowLeft', 200);
    await key('ArrowLeft', 300);
    check(/mtv-tile-label focus">Settings<[^]*?mtv-tile-label">Playlists</.test(await html()) && await hasText(/OK: open\s+•\s+▲ ▼: move\s+•\s+▶: categories\s+•\s+Back: exit/),
      'the rail: Settings, then Playlists under it, with "▲ ▼: move"');
    await key('ArrowDown', 200);
    await key('Enter', 400);
    check(/mtv-chooser"/.test(await html()) && !/mtv-list"/.test(await html()) &&
      /mtv-choice focus active[^]*?127\.0\.0\.1<\/div><div class="mtv-choice-brings">Live TV<\/div><\/div><div class="mtv-choice-tag">Watching now</.test(await html()) &&
      await hasText(/Playlists\s+Choose what to watch\.[^]*OK: watch\s+•\s+Back: close/),
      'Playlists over the picture: the playlists by their names, the focus on the one watched, "Watching now"');
    await shot('tizen-D18-playlists.png');
    await key('ArrowDown', 200);
    await key('Enter', 100);
    check(await page.waitForFunction(function () { return /Now watching “127\.0\.0\.1 \(2\)”/.test(document.body.innerText); }, null, { timeout: 15000, polling: 100 })
      .then(function () { return true; }, function () { return false; }) && !/mtv-chooser"/.test(await html()),
      'OK on the login: loaded first, then TV on it, "Now watching “127.0.0.1 (2)”"');
    check(!/\/live\/c\d+\.m3u8$/.test(await lastOpened()), 'TV plays a channel of the login');
    await wait(2700);
    await key('Enter', 400);
    await key('ArrowLeft', 200);
    await key('ArrowLeft', 300);
    await key('ArrowDown', 200);
    await key('Enter', 400);
    await key('ArrowUp', 200);
    await key('Enter', 100);
    check(await page.waitForFunction(function () { return /Now watching “127\.0\.0\.1”/.test(document.body.innerText); }, null, { timeout: 15000, polling: 100 })
      .then(function () { return true; }, function () { return false; }) && /\/live\/c\d+\.m3u8$/.test(await lastOpened()),
      '▲ OK: back on the link\'s channels');

    // ---- J-14, J-04: exit and relaunch ----
    console.log('J-14 J-04  Exit and relaunch');
    var watched = await lastOpened();
    await wait(3200); // the last channel is kept after 3 s
    await key('Enter', 300);
    await remote(KEY.back, 300);
    check(await page.evaluate(function () { return window.__mock.exited; }), 'Back in the list leaves the app');
    await page.goto(BASE + '/index.html');
    await wait(1500);
    check((await lastOpened()) === watched && /class="mtv-banner"/.test(await html()), 'opened again: TV on the same channel, with no key pressed');

    console.log('UX-39  More with no TV guide');
    await wait(5000);
    await key('Enter', 400);
    await key('ArrowRight', 400);
    check(await hasText(/Programme information unavailable\s+This playlist has no TV guide\./) && await hasText(/OK\s+▶︎?\s*Watch/),
      'a playlist with no guide: More says so in its card, and Watch');
    await shot('tizen-D05-more-no-guide.png');
  } finally {
    await browser.close();
    server.close();
  }
  problems.forEach(function (p) { check(false, p); });
  console.log(failures ? '\n' + failures + ' check(s) failed.' : '\nAll journey checks passed.');
  console.log('Screenshots: ' + OUT);
  process.exit(failures ? 1 : 0);
}

main().catch(function (e) { console.error(e); process.exit(1); });
