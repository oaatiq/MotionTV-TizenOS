// Captures the Tizen app's screens for the Android parity screenshot comparison
// (docs/parity/04-JOURNEYS-AND-VALIDATION.md): the build in a desktop Chromium at 1920 x 1080,
// device scale 1, with dev/mock-tizen.js standing in for the TV and Android MotionTV's demo playlist
// (FluxTV play/demo-playlist.m3u: the same names and groups), and the channel list's boxes measured
// from the page.
//
//   npm run build:dev && node dev/parity-shots.js [output folder] [playlist.m3u]
//
// It starts from the developer build's home (Watch TV), as the phase A captures did. The viewer
// build's screens are captured by dev/journeys.js.
//
// What this shows: layout, sizes and words of the web layer. What it does not: the video plane (a
// desktop browser has none, so the picture is white), or how a TV's older Chromium draws the page.

'use strict';

var http = require('http');
var fs = require('fs');
var os = require('os');
var path = require('path');
var chromium = require('playwright').chromium;

var ROOT = path.resolve(__dirname, '..');
var APP = path.join(ROOT, 'app');
var PORT = 18790;
var OUT = path.resolve(process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'motiontv-parity-')));
var DEMO = '#EXTM3U\n' +
  '#EXTINF:-1 group-title="Live test streams",Live demo (HLS)\nhttps://demo.unified-streaming.com/k8s/live/trunk/live.isml/.m3u8\n' +
  '#EXTINF:-1 group-title="Live test streams",Live test pattern (DASH)\nhttps://livesim2.dashif.org/livesim2/testpic_2s/Manifest.mpd\n' +
  '#EXTINF:-1 group-title="Open movies",Big Buck Bunny\nhttps://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8\n' +
  '#EXTINF:-1 group-title="Open movies",Big Buck Bunny (DASH)\nhttps://dash.akamaized.net/akamai/bbb_30fps/bbb_30fps.mpd\n';
var PLAYLIST = process.argv[3] ? fs.readFileSync(process.argv[3], 'utf8') : DEMO;

var TYPES = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.woff2': 'font/woff2' };

function serve() {
  var server = http.createServer(function (req, res) {
    var rel = decodeURIComponent(req.url.split('?')[0]).replace(/^\/+/, '') || 'index.html';
    if (rel === 'parity-demo.m3u') {
      res.writeHead(200, { 'Content-Type': 'audio/x-mpegurl', 'Access-Control-Allow-Origin': '*' });
      res.end(PLAYLIST);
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

async function main() {
  var server = await serve();
  var browser = await chromium.launch();
  try {
    var page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
    await page.addInitScript({ path: path.join(__dirname, 'mock-tizen.js') });
    await page.addInitScript(function (url) {
      window.localStorage.setItem('motiontv.poc.settings', JSON.stringify({ source: 'm3u', m3uUrl: url }));
    }, 'http://127.0.0.1:' + PORT + '/parity-demo.m3u');
    var key = async function (k, wait) {
      await page.keyboard.press(k);
      await page.waitForTimeout(wait === undefined ? 300 : wait);
    };
    var shot = function (name) { return page.screenshot({ path: path.join(OUT, name) }); };
    var home = async function () {
      await page.goto('http://127.0.0.1:' + PORT + '/index.html');
      await page.waitForTimeout(1500);
      for (var i = 0; i < 8; i++) await key('ArrowUp', 80);
    };

    await home();
    await shot('tizen-00-launch.png');
    await key('Enter', 2500); // Watch TV
    await shot('tizen-01-watching-banner.png');
    await key('Enter', 800); // the channel list
    await shot('tizen-03-channel-list.png');
    var boxes = await page.evaluate(function () {
      return ['.mtv-list', '.mtv-title', '.mtv-count', '.mtv-clock', '.mtv-rail', '.mtv-cats', '.mtv-chans',
        '.mtv-tile', '.mtv-search', '.mtv-krow', '.mtv-crow', '.mtv-crow.focus', '.mtv-num', '.mtv-cname', '.mtv-hints', '.mtv-banner', '.mtv-clock-card'].map(function (sel) {
        var e = document.querySelector(sel);
        if (!e) return { sel: sel, missing: true };
        var r = e.getBoundingClientRect();
        var cs = window.getComputedStyle(e);
        return { sel: sel, x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height),
          fontSize: cs.fontSize, fontWeight: cs.fontWeight, background: cs.backgroundColor, border: cs.borderTopWidth + ' ' + cs.borderTopColor };
      });
    });
    fs.writeFileSync(path.join(OUT, 'tizen-list-boxes.json'), JSON.stringify(boxes, null, 1) + '\n');
    await key('ArrowLeft', 500);
    await shot('tizen-03b-categories.png');

    await home();
    for (var d = 0; d < 3; d++) await key('ArrowDown', 120);
    await key('Enter', 800); // Setup
    await shot('tizen-02-setup.png');
  } finally {
    await browser.close();
    server.close();
  }
  console.log('Captures and measurements: ' + OUT);
}

main().catch(function (e) { console.error(e); process.exit(1); });
