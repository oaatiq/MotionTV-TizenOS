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
var GROUPS = [['News', ['Channel One', 'Channel Two', 'News 24']], ['Sport', ['Sport A', 'Sport B', 'Sport C', 'Sport D']],
  ['Films', ['Film One', 'Film Two', 'Film Three', 'Film Four', 'Film Five']]];
var PLAYLIST = '#EXTM3U\n';
var n = 0;
GROUPS.forEach(function (g) {
  g[1].forEach(function (name) {
    n++;
    PLAYLIST += '#EXTINF:-1 group-title="' + g[0] + '",' + name + '\n' + BASE + '/live/c' + n + '.m3u8\n';
  });
});

var TYPES = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json' };
var configDelayMs = 0;

function serve() {
  var server = http.createServer(function (req, res) {
    var rel = decodeURIComponent(req.url.split('?')[0]).replace(/^\/+/, '') || 'index.html';
    if (rel === 'journeys.m3u') {
      res.writeHead(200, { 'Content-Type': 'audio/x-mpegurl', 'Access-Control-Allow-Origin': '*' });
      res.end(PLAYLIST);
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
    var context = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
    var page = await context.newPage();
    page.on('pageerror', function (e) { problems.push('page error: ' + e.message); });
    page.on('console', function (m) {
      if (m.type() === 'error' && !/Failed to load resource|webapis\.js/.test(m.text())) problems.push('console error: ' + m.text());
    });
    await page.addInitScript({ path: path.join(__dirname, 'mock-tizen.js') });

    var shot = function (name) { return page.screenshot({ path: path.join(OUT, name) }); };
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

    // ---- J-01 (as far as phase B goes): first launch, no playlist ----
    console.log('J-01  First launch with no playlist');
    configDelayMs = 1500;
    await page.goto(BASE + '/index.html');
    await wait(600);
    check(await hasText(/MotionTV\s+Starting television…/), 'the start-up screen: "MotionTV", "Starting television…"');
    await shot('tizen-B01-starting.png');
    await waitForText(/Welcome to MotionTV/);
    configDelayMs = 0;
    check(true, 'then Settings on Playlists ("Welcome to MotionTV"); the quick setup is phase D');
    check(!(await hasText(/MotionTV Probe|Phase 0|Phase 1/)), 'none of the probe\'s screens in the viewer build');
    await shot('tizen-B02-settings-playlists-first.png');
    await remote(KEY.back);
    check(await hasText(/MotionTV Settings/), 'Back: the Settings menu');
    check(/mtv-menu-row focus[^]*?Playlists/.test(await html()), 'the focus on Playlists');
    await shot('tizen-B03-settings-menu.png');
    await remote(KEY.back, 400);
    check(await hasText(/No channels yet/) && await hasText(/Open Settings to add your playlist\./), 'Back again: TV, "No channels yet", "Open Settings"');
    await shot('tizen-B04-no-channels.png');
    await key('Enter', 400);
    check(await hasText(/Welcome to MotionTV/), 'OK with no channels opens Settings, on Playlists while there is none');

    // ---- J-16 (interim, phase B): a link typed in Settings › Playlists ----
    console.log('J-16  A playlist link typed in Settings › Playlists (interim form until phase D)');
    await key('ArrowDown');
    await key('Enter', 400); // the link's field: the TV keyboard's dialog
    check(await page.evaluate(function () { return document.activeElement && document.activeElement.id === 'edit'; }), 'OK on the link: the keyboard\'s field has the focus');
    await page.keyboard.type(BASE + '/journeys.m3u');
    await key('Enter', 400);
    check(await hasText(/127\.0\.0\.1:18791\/journeys\.m3u/), 'the link is kept and shown');
    await remote(KEY.back);
    check(await hasText(/“127\.0\.0\.1”/), 'the menu names the playlist in use');
    var before = await opened();
    await remote(KEY.back, 1500);
    check((await opened()) > before && /\/live\/c1\.m3u8$/.test(await lastOpened()), 'leaving Settings: TV loads the channels and plays the first');
    check(/class="banner"/.test(await html()), 'with its banner');
    await shot('tizen-B05-banner.png');

    // ---- J-07, J-08: select and play, open and close the list ----
    console.log('J-06 J-07 J-08  The channel list');
    await key('Enter', 400);
    check(/mtv-list/.test(await html()), 'OK on the picture opens the channel list');
    await shot('tizen-B06-channel-list.png');
    before = await opened();
    for (var i = 0; i < 2; i++) await key('ArrowDown', 120);
    check((await opened()) === before, 'moving the focus tunes nothing');
    await key('Enter', 600);
    check(/\/live\/c3\.m3u8$/.test(await lastOpened()) && !/mtv-list/.test(await html()), 'OK tunes the focused channel; the list closes');
    await key('Enter', 400);
    before = await opened();
    await key('Enter', 600);
    check((await opened()) === before && /class="banner"/.test(await html()), 'OK on the channel already on: the list closes, the banner shows, no retune');
    await remote(KEY.back, 400);
    check(/mtv-list/.test(await html()), 'Back on the picture opens the list');
    await remote(KEY.chdown, 1200);
    check(!/mtv-list/.test(await html()) && /\/live\/c2\.m3u8$/.test(await lastOpened()), 'CH− in the list changes the channel and closes the list');

    // ---- J-05: browse the categories ----
    console.log('J-05  Browse the categories');
    await key('Enter', 400);
    await key('ArrowLeft', 300);
    await key('ArrowDown', 60);
    var early = await html();
    await wait(300);
    check(/mtv-title">News</.test(early) && /mtv-title">Sport</.test(await html()), 'the focused category\'s channels show once the focus rests (140 ms)');
    await key('ArrowRight', 300);
    await key('ArrowDown', 200);
    await key('ArrowDown', 200);
    await key('ArrowLeft', 200);
    await key('ArrowDown', 400);
    await key('ArrowUp', 400);
    await key('ArrowRight', 300);
    check(/mtv-row focus"><span class="mtv-mark"><\/span><span class="mtv-num">6</.test(await html()), 'back in Sport, the focus is on the channel last focused there');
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
    check(/class="banner"/.test(await html()), 'Info shows the banner');
    await remote(KEY.guide, 300);
    check(!/class="banner"/.test(await html()), 'Guide hides it');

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
    await key('ArrowDown');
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
    await key('ArrowDown');
    await key('ArrowDown');
    await key('Enter', 600);
    check(!(await hasText(/MotionTV Settings/)), 'Back to TV');

    // ---- J-14, J-04: exit and relaunch ----
    console.log('J-14 J-04  Exit and relaunch');
    var watched = await lastOpened();
    await wait(3200); // the last channel is kept after 3 s
    await key('Enter', 300);
    await remote(KEY.back, 300);
    check(await page.evaluate(function () { return window.__mock.exited; }), 'Back in the list leaves the app');
    await page.goto(BASE + '/index.html');
    await wait(1500);
    check((await lastOpened()) === watched && /class="banner"/.test(await html()), 'opened again: TV on the same channel, with no key pressed');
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
