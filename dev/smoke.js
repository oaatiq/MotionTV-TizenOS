// Smoke test in a desktop browser: the app with dev/mock-tizen.js standing in for the TV, and the
// probe lab on this computer. It drives the app with the keyboard as a remote would and checks
// that nothing throws, that the instruments tell failures apart, and that MotionTV's rules hold.
//
//   npm run smoke            (needs Playwright with Chromium, and python3 for the lab)
//
// What this proves: the app runs, records and exports; the classification of a CORS refusal is right
// in a browser that enforces CORS; focus in the channel list does not tune. What it does not prove:
// anything about a TV. A desktop browser is not a packaged Tizen app (the test plan says so too), and
// the mock AVPlay plays nothing.

'use strict';

var http = require('http');
var fs = require('fs');
var path = require('path');
var childProcess = require('child_process');
var os = require('os');

var ROOT = path.resolve(__dirname, '..');
var APP = path.join(ROOT, 'app');
var LAB_PORT = 18765;
var APP_PORT = 18770;
var RESULTS = fs.mkdtempSync(path.join(os.tmpdir(), 'motiontv-smoke-'));

function serveApp() {
  var types = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json' };
  var server = http.createServer(function (req, res) {
    var rel = decodeURIComponent(req.url.split('?')[0]).replace(/^\/+/, '') || 'index.html';
    var file = path.resolve(APP, rel);
    if (file.indexOf(APP + path.sep) !== 0 || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
      res.writeHead(404);
      res.end('not found');
      return;
    }
    res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise(function (resolve) { server.listen(APP_PORT, '127.0.0.1', function () { resolve(server); }); });
}

/**
 * Whether something holds [port]: it answers, or takes the connection and says nothing within a second
 * (a hung process, which would keep the lab from starting as surely).
 */
function answers(port) {
  return new Promise(function (resolve) {
    var req = http.get('http://127.0.0.1:' + port + '/hello', function (res) { res.resume(); resolve(true); });
    req.setTimeout(1000, function () { req.destroy(); resolve(true); });
    req.on('error', function () { resolve(false); });
  });
}

// The lab started here is stopped however this script ends: one left running would answer the next
// run's requests with its own results folder.
var labProcess = null;
process.on('exit', function () {
  if (labProcess && labProcess.exitCode === null) labProcess.kill();
});

async function startLab() {
  // A lab already answering, left from an earlier run, would pass for this one.
  if (await answers(LAB_PORT) || await answers(LAB_PORT + 1)) {
    throw new Error('something already answers on port ' + LAB_PORT + ' or ' + (LAB_PORT + 1) + ' (a lab left from an earlier run?): stop it first');
  }
  var lab = childProcess.spawn('python3', [path.join(ROOT, 'tools/probe-lab/lab.py'), '--port', String(LAB_PORT), '--bind', '127.0.0.1', '--results', RESULTS], { stdio: ['ignore', 'pipe', 'pipe'] });
  labProcess = lab;
  var output = '';
  lab.stdout.on('data', function (d) { output += d; });
  lab.stderr.on('data', function (d) { output += d; });
  return new Promise(function (resolve, reject) {
    var tries = 0;
    (function poll() {
      if (lab.exitCode !== null) return reject(new Error('the lab stopped (is port ' + LAB_PORT + ' in use?):\n' + output));
      var req = http.get('http://127.0.0.1:' + LAB_PORT + '/hello', function (res) { res.resume(); resolve({ process: lab, output: function () { return output; } }); });
      // A request the lab takes and never answers counts as a try, so that the wait stays bounded.
      req.setTimeout(1000, function () { req.destroy(new Error('no answer within 1 s')); });
      req.on('error', function () { if (++tries > 50) reject(new Error('the lab did not start:\n' + output)); else setTimeout(poll, 100); });
    })();
  });
}

var failures = [];
function check(ok, what) {
  console.log((ok ? '  ok    ' : '  FAIL  ') + what);
  if (!ok) failures.push(what);
}

async function main() {
  var playwright = require('playwright');
  var appServer = await serveApp();
  var lab = await startLab();
  var browser = await playwright.chromium.launch({
    // Hermetic: no host name resolves but this computer's, so public hosts (iptv-org, badssl.com)
    // fail at once, as with no internet; their real results come from the TV. Request interception
    // (page.route) is not used: it changes how Chromium handles CORS preflights.
    args: ['--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1']
  });
  var page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  var problems = [];
  page.on('pageerror', function (e) { problems.push('page error: ' + e.message); });
  page.on('console', function (m) {
    if (m.type() !== 'error') return;
    var text = m.text();
    // The TV's own script (webapis.js), the optional local config and the refusals the tests provoke.
    // "Refused to set unsafe header" is a result: whether the TV lets a packaged app set User-Agent
    // and Referer is one of the things NET-05 records.
    if (/Failed to load resource|CORS policy|ERR_NAME_NOT_RESOLVED|ERR_CONNECTION|ERR_TIMED_OUT|ERR_CERT|ERR_FAILED|Refused to set unsafe header/.test(text)) return;
    problems.push('console error: ' + text);
  });

  await page.addInitScript({ path: path.join(__dirname, 'mock-tizen.js') });
  await page.addInitScript(function (lab) {
    if (!window.localStorage.getItem('motiontv.poc.settings')) {
      window.localStorage.setItem('motiontv.poc.settings', JSON.stringify({ labUrl: lab, source: 'm3u', m3uUrl: lab + '/m3u/open/playlist.m3u' }));
    }
  }, 'http://127.0.0.1:' + LAB_PORT);

  async function key(k, wait) {
    await page.keyboard.press(k);
    await page.waitForTimeout(wait === undefined ? 150 : wait);
  }
  // The remote's own keys (Back is 10009, CH+ 427, CH- 428): a desktop keyboard has none, and with the
  // mock in place the app takes itself for a TV and ignores the keyboard's stand-ins (Esc, PgUp).
  async function remote(code, wait) {
    await page.evaluate(function (c) {
      ['keydown', 'keyup'].forEach(function (type) {
        var e = new KeyboardEvent(type, { bubbles: true, cancelable: true });
        Object.defineProperty(e, 'keyCode', { get: function () { return c; } });
        document.dispatchEvent(e);
      });
    }, code);
    await page.waitForTimeout(wait === undefined ? 150 : wait);
  }
  var BACK = 10009;
  async function text() { return page.evaluate(function () { return document.body.innerText; }); }
  // The app writes its records to localStorage once changes pause for 4 s, and at once when the page is
  // left (src/app/records.ts). A run's last cases are still in memory when "Done" shows, so the page is
  // told it is being left, as a reload or a closing app tells it, before what it kept is read.
  async function results() {
    return page.evaluate(function () {
      window.dispatchEvent(new Event('pagehide'));
      return JSON.parse(window.localStorage.getItem('motiontv.poc.results') || '[]');
    });
  }
  async function waitForText(pattern, ms) {
    await page.waitForFunction(function (p) { return new RegExp(p).test(document.body.innerText); }, pattern.source, { timeout: ms, polling: 250 });
  }
  async function opened() { return page.evaluate(function () { return window.__mock.opened.slice(); }); }
  async function exited() { return page.evaluate(function () { return window.__mock.exited; }); }
  // Lab channel 3, which the mock AVPlay fails: whether [url] is it.
  function gone(url) { return /\/3\.m3u8/.test(url); }
  function shortly(urls) {
    return urls.map(function (u) { return gone(u) ? '3' : /\/1\.m3u8/.test(u) ? '1' : /devstreaming-cdn/.test(u) ? 'reference' : u; }).join(', ') || 'none';
  }
  // Every tune makes one record, with why it was made: a person's choice ("list", "retry", "switch",
  // "switch-run") or the app's own ("auto-retry"). As "<channel> <reason>", from record [from] on.
  async function tunes() { return (await results()).filter(function (r) { return r.kind === 'tune'; }); }
  async function tunesSince(from) {
    return (await tunes()).slice(from).map(function (t) {
      var channel = /^Lab channel 3/.test(t.channel) ? '3' : /^Lab channel 1/.test(t.channel) ? '1' : /^Reference/.test(t.channel) ? 'reference' : t.channel;
      return channel + ' ' + (t.timing ? t.timing.reason : '?');
    });
  }
  // Whether [made] holds [mine] once each, and otherwise only the app's own tries of Lab channel 3.
  function onlyThese(made, mine) {
    return mine.every(function (m) { return made.filter(function (x) { return x === m; }).length === 1; }) &&
      made.every(function (x) { return mine.indexOf(x) >= 0 || x === '3 auto-retry'; });
  }

  console.log('Start');
  await page.goto('http://127.0.0.1:' + APP_PORT + '/index.html');
  await waitForText(/Watch TV/, 10000);
  check(true, 'home screen shown');

  console.log('Phase 0');
  await key('ArrowDown');
  await key('Enter');
  await waitForText(/Run all/, 5000);
  await key('Enter');
  await waitForText(/Done: \d+ run/, 60000);
  await page.waitForTimeout(500);
  await remote(BACK);

  console.log('Phase 1 (about a minute: one case waits for its time limit)');
  await key('ArrowDown');
  await key('Enter');
  await waitForText(/Run all/, 5000);
  await key('Enter');
  await waitForText(/Done: \d+ run/, 400000);
  await remote(BACK);

  var all = await results();
  var latest = {};
  all.forEach(function (r) { if (r.kind === 'test') latest[r.testId + ' ' + r.caseId] = r; });
  function result(id) { return latest[id] || {}; }

  console.log('\nResults in this desktop browser (CORS enforced; mock AVPlay; NOT a TV):');
  Object.keys(latest).forEach(function (id) {
    var r = latest[id];
    console.log('  ' + (id + '                                             ').substring(0, 46) + (r.result + '              ').substring(0, 15) + (r.outcome + '                        ').substring(0, 24) + 'reached ' + r.reachedServer);
  });
  console.log('');

  check(result('P0-01 launch').result === 'PASS', 'P0-01 launch time measured');
  check(result('P0-03 avplay-reference').result === 'PASS', 'P0-03 reference tune recorded through the (mock) AVPlay');
  check(result('P0-04 monotonic-clock').result === 'PASS', 'P0-04 monotonic clock');
  check(result('P0-06 remote-keys').result === 'PASS', 'P0-06 channel keys registered (mock)');
  check(result('NET-00 lab-reachable').result === 'PASS', 'NET-00 lab reachable');
  check(result('NET-05 permissive-cors/xhr').result === 'PASS', 'permissive CORS, XHR: read');
  check(result('NET-05 permissive-cors/fetch').result === 'PASS', 'permissive CORS, fetch: read');
  // The instruments: a browser that enforces CORS must show "reached, then blocked", not "network error".
  check(result('NET-05 no-cors/xhr').outcome === 'blocked-after-response', 'no CORS, XHR: classified as reached-then-blocked (' + result('NET-05 no-cors/xhr').outcome + ')');
  check(result('NET-05 no-cors/fetch').outcome === 'blocked-after-response', 'no CORS, fetch: classified as reached-then-blocked (' + result('NET-05 no-cors/fetch').outcome + ')');
  check(result('NET-05 no-cors/fetch-opaque').result === 'PASS', 'no CORS, fetch no-cors: reachable (opaque answer)');
  check(result('NET-05 token-header/xhr').outcome === 'blocked-at-preflight', 'custom header, XHR: classified as stopped at the preflight (' + result('NET-05 token-header/xhr').outcome + ')');
  check(result('NET-05 no-cors/download-api').result === 'NOT_AVAILABLE', 'Download API: recorded as not available (not mocked)');
  check(result('NET-08 no-answer').result === 'PASS', 'NET-08 a server that never answers: bounded, screen responsive');
  check(result('NET-08 connect-timeout').result === 'PASS' || result('NET-08 connect-timeout').result === 'INCONCLUSIVE', 'NET-08 connect timeout: bounded (' + result('NET-08 connect-timeout').result + ')');
  var credentialsLeak = JSON.stringify(all).indexOf('probe:probe') >= 0;
  check(!credentialsLeak, 'no lab credentials written in the records');

  console.log('Watch: MotionTV rules');
  await key('ArrowUp');
  await key('ArrowUp');
  await key('Enter');
  await waitForText(/Reference HLS/, 10000);
  await page.waitForTimeout(1500);
  var first = await opened();
  check(first.length >= 1 && /devstreaming-cdn/.test(first[first.length - 1]), 'Watch tunes the first channel on entering');

  await key('ArrowUp', 1500);
  var afterUp = await opened();
  check(afterUp.length === first.length + 1 && /\/live\/probe\/probe\/1\.m3u8/.test(afterUp[afterUp.length - 1]), '▲ zaps to the next channel at once (a lone step)');

  await key('Enter', 400);
  check(/\d+ channels?\b/.test(await text()), 'OK on the picture opens the channel list');
  var beforeFocus = (await opened()).length;
  await key('ArrowDown', 1200);
  check((await opened()).length === beforeFocus, 'moving focus in the list tunes nothing');
  // The focused channel is Lab channel 3, which the mock fails, and MotionTV tries a failed channel
  // again by itself (src/core/recovery.ts): every open from here on is that channel, and only one of
  // them is OK's.
  var tunesBeforeOk = (await tunes()).length;
  await key('Enter', 1500);
  var okOpens = (await opened()).slice(beforeFocus);
  var okTunes = await tunesSince(tunesBeforeOk);
  check(okOpens.length >= 1 && okOpens.every(gone) && onlyThese(okTunes, ['3 list']),
    'OK in the list tunes the focused channel (opened: ' + shortly(okOpens) + '; tunes: ' + okTunes.join(', ') + ')');
  // This browser cannot read the lab's 404, sent without CORS headers as most IPTV servers send it, so
  // the failure has no answer and is a connection's (docs/PRODUCTION-READINESS.md). The TV reads the
  // 404 and says instead that the provider does not have the channel.
  check(/Connection interrupted\. Trying again/.test(await text()), 'a failed channel is tried again, and the screen says why');

  // Six tries in all, after 1, 2, 4, 8, 15 and 15 s, each drawn between half and all of it.
  console.log('  (waiting up to a minute for the failed channel\'s tries to be used up)');
  var usedUp = await waitForText(/Reconnecting…/, 60000).then(function () { return true; }, function () { return false; });
  check(usedUp && /The connection to this channel keeps failing/.test(await text()), 'once its tries are used up, the reconnecting screen says why');
  var beforeRetry = (await opened()).length;
  var tunesBeforeRetry = (await tunes()).length;
  await key('Enter', 1200);
  var retryOpens = (await opened()).slice(beforeRetry);
  var retryTunes = await tunesSince(tunesBeforeRetry);
  check(retryOpens.length >= 1 && retryOpens.every(gone) && onlyThese(retryTunes, ['3 retry']),
    'OK on a failed channel tries it again (opened: ' + shortly(retryOpens) + '; tunes: ' + retryTunes.join(', ') + ')');

  // Quick steps: three ▼ within 400 ms show channels and tune only the first step and the one stopped
  // on. From Lab channel 3: Lab channel 1 at once, the reference only shown, Lab channel 3 again. Any
  // other open of Lab channel 3 is its own retry. The presses come 100 ms apart, a remote's pace: a
  // second press within the first step's frame cancels that step too (tests/watchPreload.test.js).
  var beforeRun = (await opened()).length;
  var tunesBeforeRun = (await tunes()).length;
  await key('ArrowDown', 100);
  await key('ArrowDown', 100);
  await page.keyboard.press('ArrowDown');
  await page.waitForTimeout(1200);
  var runOpens = (await opened()).slice(beforeRun);
  var runTunes = await tunesSince(tunesBeforeRun);
  var others = runOpens.filter(function (u) { return !gone(u); });
  check(others.length === 1 && /\/1\.m3u8/.test(others[0]) && runOpens.length > runOpens.indexOf(others[0]) + 1 && gone(runOpens[runOpens.length - 1]) &&
    onlyThese(runTunes, ['1 switch', '3 switch-run']),
    'a quick run of steps tunes the first step and the stop channel only (opened: ' + shortly(runOpens) + '; tunes: ' + runTunes.join(', ') + ')');

  await remote(BACK, 300);
  check(/\d+ channels?\b/.test(await text()) && !(await exited()), 'Back on the picture opens the list');
  // As Android MotionTV: Back in the list leaves the app at once (README, "Remote keys"). The mock's
  // exit() only notes it; the page stays as it was.
  await remote(BACK, 500);
  check(await exited(), 'Back in the list leaves the app');

  var allTunes = await tunes();
  check(allTunes.length >= 3, 'tune records written (' + allTunes.length + ')');
  check(allTunes.some(function (t) { return t.playbackSucceeded && t.channelSwitchMs !== null; }), 'a switch time recorded');
  check(allTunes.some(function (t) { return !t.playbackSucceeded && t.errorCode; }), 'a failed tune recorded with its error code');

  console.log('Export');
  // The app has left: start it again, as the TV would, for the home screen.
  await page.reload();
  await waitForText(/Watch TV/, 10000);
  await key('ArrowDown');
  await key('ArrowDown');
  await key('ArrowDown');
  await key('ArrowDown');
  await key('Enter');
  await waitForText(/Export every record/, 5000);
  await key('Enter', 1500);
  check(/Exported \d+ records/.test(await text()), 'export to the lab reported');
  var files = fs.readdirSync(RESULTS);
  check(files.length === 1, 'the lab saved the export (' + files.join(', ') + ')');
  if (files.length) {
    var lines = fs.readFileSync(path.join(RESULTS, files[0]), 'utf8').trim().split('\n');
    var parsed = lines.every(function (l) { try { JSON.parse(l); return true; } catch (e) { return false; } });
    check(parsed && lines.length > 40, 'the export is JSON lines (' + lines.length + ')');
  }

  check(problems.length === 0, 'no script errors' + (problems.length ? ':\n    ' + problems.join('\n    ') : ''));

  await page.screenshot({ path: path.join(RESULTS, 'last-screen.png') });
  await browser.close();
  appServer.close();
  lab.process.kill();
  console.log('\n' + (failures.length ? failures.length + ' check(s) failed.' : 'All checks passed.') + ' Lab output and screenshot: ' + RESULTS);
  process.exit(failures.length ? 1 : 0);
}

main().catch(function (e) {
  console.error(e);
  process.exit(1);
});
