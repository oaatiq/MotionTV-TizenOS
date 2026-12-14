// The test plan's Phase 0 checks and Phase 1 connectivity tests (NET-01 to NET-09, with the CORS
// experiment under NET-05), runnable one by one or all together from the TV. Each case makes one
// structured record per run. Cases that need something not set up (the lab, a provider) record
// NOT_RUN and say what is missing, rather than being skipped silently.
//
// "lab" is tools/probe-lab/lab.py on a computer on the TV's network: a server whose answers are known
// (with CORS headers, without, demanding a header…) and which says afterwards, by request id,
// whether a request reached it and with which headers. Real providers are tested too: the lab
// only explains them.

import { request, Method, HttpResult } from '../platform/http';
import { now, wallTime, monotonicAvailable } from '../platform/clock';
import { failureStage, reached, ServerFacts, allowOrigin, showsNonSafelistedHeader } from '../core/classify';
import { parseM3u } from '../core/m3u';
import { safeTarget } from '../core/redact';
import {
  XtreamLogin, loginFromParts, apiUrl, readSignIn, readLiveChannels, streamExtension, describeProblem,
  describeAccount, serverLabel
} from '../core/xtream';
import { settings, xtreamLogin, accountInLink, labBase, labSecond } from './settings';
import * as records from './records';

export interface CaseDef {
  testId: string;
  caseId: string;
  title: string;
  phase: 0 | 1;
  run: (ctx: RunContext) => Promise<Outcome>;
}

export interface Outcome {
  result: records.Result;
  outcome: string;
  detail: string;
  method: string | null;
  target: string | null;
  httpStatus: number | null;
  reachedServer: string;
  durationMs: number | null;
  data: any;
}

export interface RunContext {
  runId: string;
  /** Plays the reference stream for the AVPlay check; resolves with what happened. */
  playReference: (url: string) => Promise<{ succeeded: boolean; codec: string | null; firstReportMs: number | null; detail: string } | null>;
  launch: { readyMs: number | null };
  keys: { registered: string[]; missing: string[]; error: string | null };
}

var PUBLIC_HTTPS_M3U = 'https://iptv-org.github.io/iptv/countries/ma.m3u';
var LAB_USER = 'probe';
var LAB_PASSWORD = 'probe';
var TIMEOUT_MS = 15000;

// ---- the heartbeat: how long the page stopped responding during a request (NET-08) ----

var lastBeat = now();
var maxGap = 0;
setInterval(function () {
  var t = now();
  var gap = t - lastBeat - 100;
  if (gap > maxGap) maxGap = gap;
  lastBeat = t;
}, 100);

function resetStall(): void {
  maxGap = 0;
  lastBeat = now();
}

// ---- one request, explained ----

interface Attempt {
  res: HttpResult;
  stage: string;
  reach: string;
  server: ServerFacts | null;
  seenRequests: any[];
  uiMaxStallMs: number;
  rid: string | null;
}

var ridCount = 0;

function withQuery(url: string, extra: string): string {
  var hash = url.indexOf('#');
  var base = hash < 0 ? url : url.substring(0, hash);
  return base + (base.indexOf('?') < 0 ? '?' : '&') + extra;
}

/** Asks the lab which requests with [rid] reached it. */
function seen(rid: string): Promise<{ facts: ServerFacts; requests: any[] }> {
  var lab = labBase();
  if (!lab) return Promise.resolve({ facts: { known: false, sawRequest: false, sawPreflight: false }, requests: [] });
  return request('xhr', { url: lab + '/seen?rid=' + encodeURIComponent(rid), timeoutMs: 5000 }).then(function (r) {
    var parsed: any = null;
    try { parsed = r.status === 200 && r.body ? JSON.parse(r.body) : null; } catch (e) { parsed = null; }
    if (!parsed || !parsed.requests) return { facts: { known: false, sawRequest: false, sawPreflight: false }, requests: [] };
    var sawRequest = false;
    var sawPreflight = false;
    for (var i = 0; i < parsed.requests.length; i++) {
      if (parsed.requests[i].method === 'OPTIONS') sawPreflight = true;
      else sawRequest = true;
    }
    return { facts: { known: true, sawRequest: sawRequest, sawPreflight: sawPreflight }, requests: parsed.requests };
  });
}

function attempt(method: Method, url: string, lab: boolean, options?: {
  headers?: { [name: string]: string }; user?: string; password?: string; timeoutMs?: number;
}): Promise<Attempt> {
  var rid = lab ? 'r' + Date.now().toString(36) + '-' + ridCount++ : null;
  var target = rid ? withQuery(url, 'rid=' + rid) : url;
  resetStall();
  return request(method, {
    url: target,
    headers: options && options.headers,
    user: options && options.user,
    password: options && options.password,
    timeoutMs: options && options.timeoutMs ? options.timeoutMs : TIMEOUT_MS
  }).then(function (res) {
    var stall = Math.max(0, Math.round(maxGap));
    var lookup = rid ? seen(rid) : Promise.resolve(null);
    return lookup.then(function (s) {
      var server = s ? s.facts : null;
      return {
        res: res,
        stage: failureStage({ available: res.available, status: res.status, opaque: res.opaque, timedOut: res.timedOut }, server),
        reach: reached(server),
        server: server,
        seenRequests: s ? s.requests : [],
        uiMaxStallMs: stall,
        rid: rid
      };
    });
  });
}

function shown(url: string, lab: boolean): string {
  return lab ? url : safeTarget(url);
}

function facts(a: Attempt, lab: boolean): any {
  return {
    rid: a.rid,
    stage: a.stage,
    error: a.res.error,
    timedOut: a.res.timedOut,
    responseUrl: a.res.responseUrl ? shown(a.res.responseUrl, lab) : null,
    headersMs: a.res.headersMs !== null ? Math.round(a.res.headersMs) : null,
    length: a.res.length,
    allowOrigin: allowOrigin(a.res.responseHeaders),
    nonSafelistedHeaderVisible: showsNonSafelistedHeader(a.res.responseHeaders),
    serverSaw: a.seenRequests,
    uiMaxStallMs: a.uiMaxStallMs,
    timeline: a.res.timeline.slice(0, 16)
  };
}

function outcomeOf(a: Attempt, lab: boolean, url: string, result: records.Result, outcome: string, detail: string, extra?: any): Outcome {
  var data = facts(a, lab);
  if (extra) for (var k in extra) if (Object.prototype.hasOwnProperty.call(extra, k)) data[k] = extra[k];
  return {
    result: result,
    outcome: outcome,
    detail: detail,
    method: a.res.method,
    target: shown(url, lab),
    httpStatus: a.res.status || null,
    reachedServer: a.reach,
    durationMs: a.res.durationMs,
    data: data
  };
}

function notRun(why: string): Outcome {
  return { result: 'NOT_RUN', outcome: 'not-run', detail: why, method: null, target: null, httpStatus: null, reachedServer: 'unknown', durationMs: null, data: null };
}

function explain(stage: string): string {
  switch (stage) {
    case 'ok': return 'the answer was read';
    case 'opaque-answer': return 'an answer came (unreadable by design in no-cors mode)';
    case 'timeout': return 'no answer in time';
    case 'blocked-after-response': return 'the server got the request and answered, but the app was not let read it (CORS)';
    case 'blocked-at-preflight': return 'only a CORS preflight (OPTIONS) reached the server';
    case 'not-reached': return 'the request never reached the server (access policy, DNS, connection or TLS)';
    case 'failed-reach-unknown': return 'no answer, and nothing to say whether the request left the TV';
    case 'not-available': return 'this way of fetching does not exist on this TV';
  }
  return stage.indexOf('http-') === 0 ? 'the server answered ' + stage.substring(5) : stage;
}

// ---- case builders ----

interface ReadCase {
  testId: string;
  caseId: string;
  title: string;
  method: Method;
  url: () => string | null;
  missing: string;
  lab: boolean;
  headers?: { [name: string]: string };
  user?: string;
  password?: string;
  /** What a pass needs: the answer read as a playlist ("m3u"), read at all ("readable"), or any answer at all ("reachable"). */
  expect: 'm3u' | 'readable' | 'reachable';
  /** Headers the lab must have seen arrive for a pass. */
  serverMustSee?: string[];
  /** A pass is this HTTP status, read as such (a clear refusal rather than an unexplained failure). */
  expectStatus?: number;
}

function readCase(c: ReadCase): CaseDef {
  return {
    testId: c.testId, caseId: c.caseId, title: c.title, phase: 1,
    run: function () {
      var url = c.url();
      if (!url) return Promise.resolve(notRun(c.missing));
      return attempt(c.method, url, c.lab, { headers: c.headers, user: c.user, password: c.password }).then(function (a) {
        if (!a.res.available) return outcomeOf(a, c.lab, url!, 'NOT_AVAILABLE', 'not-available', explain('not-available'));
        var extra: any = {};
        var arrived = headersArrived(a.seenRequests);
        if (c.lab) extra.headersArrived = arrived;
        if (c.expectStatus) {
          var clear = a.stage === 'http-' + c.expectStatus;
          return outcomeOf(a, c.lab, url!, clear ? 'PASS' : 'FAIL', a.stage,
            clear ? 'refused with HTTP ' + c.expectStatus + ', which the app can say plainly' : explain(a.stage) + ' (no clear HTTP ' + c.expectStatus + ')', extra);
        }
        if (c.expect === 'reachable') {
          var ok = a.stage === 'opaque-answer' || a.stage === 'ok' || a.stage.indexOf('http-') === 0;
          return outcomeOf(a, c.lab, url!, ok ? 'PASS' : 'FAIL', a.stage, explain(a.stage), extra);
        }
        if (a.stage !== 'ok') return outcomeOf(a, c.lab, url!, 'FAIL', a.stage, explain(a.stage) + (a.res.error ? ' (' + a.res.error + ')' : ''), extra);
        if (c.serverMustSee) {
          for (var i = 0; i < c.serverMustSee.length; i++) {
            if (!arrived[c.serverMustSee[i]]) {
              return outcomeOf(a, c.lab, url!, 'FAIL', 'header-not-sent', 'read, but the ' + c.serverMustSee[i] + ' header did not reach the server', extra);
            }
          }
        }
        if (c.expect === 'm3u') {
          var started = now();
          var playlist = parseM3u(a.res.body || '');
          extra.parseMs = Math.round(now() - started);
          extra.entries = playlist.entries.length;
          if (playlist.entries.length === 0) return outcomeOf(a, c.lab, url!, 'FAIL', 'not-a-playlist', 'read, but no channels in it', extra);
          return outcomeOf(a, c.lab, url!, 'PASS', 'ok', 'read ' + playlist.entries.length + ' channels in ' + Math.round(a.res.durationMs) + ' ms', extra);
        }
        return outcomeOf(a, c.lab, url!, 'PASS', 'ok', 'read ' + a.res.length + ' characters', extra);
      });
    }
  };
}

/** Which of the headers this app tries to send the lab saw arrive, from its record. */
function headersArrived(requests: any[]): { [name: string]: boolean } {
  var out: { [name: string]: boolean } = {};
  for (var i = 0; i < requests.length; i++) {
    var r = requests[i];
    if (r.method === 'OPTIONS') continue;
    if (r.ua && r.ua.indexOf('MotionTV') >= 0) out['User-Agent'] = true;
    if (r.referer && r.referer.indexOf('motiontv.example') >= 0) out['Referer'] = true;
    if (r.token) out['X-Probe-Token'] = true;
    if (r.authorization) out['Authorization'] = true;
  }
  return out;
}

/** A case that must fail, and fail cleanly: no answer read, in bounded time, the screen still responding. */
function failCase(testId: string, caseId: string, title: string, method: Method, url: () => string | null, missing: string, lab: boolean, limitMs: number): CaseDef {
  return {
    testId: testId, caseId: caseId, title: title, phase: 1,
    run: function () {
      var u = url();
      if (!u) return Promise.resolve(notRun(missing));
      return attempt(method, u, lab).then(function (a) {
        if (!a.res.available) return outcomeOf(a, lab, u!, 'NOT_AVAILABLE', 'not-available', explain('not-available'));
        var succeeded = a.stage === 'ok' || a.stage === 'opaque-answer';
        if (succeeded) return outcomeOf(a, lab, u!, 'FAIL', 'unexpected-success', 'an answer came: this should have been refused');
        var bounded = a.res.durationMs <= limitMs;
        var responsive = a.uiMaxStallMs < 1000;
        var result: records.Result = bounded && responsive ? 'PASS' : 'FAIL';
        return outcomeOf(a, lab, u!, result, a.stage,
          explain(a.stage) + ' after ' + Math.round(a.res.durationMs) + ' ms; screen ' + (responsive ? 'kept responding' : 'stalled ' + a.uiMaxStallMs + ' ms') +
          (bounded ? '' : '; took longer than ' + limitMs + ' ms'));
      });
    }
  };
}

// ---- Xtream cases ----

function signInCase(testId: string, caseId: string, title: string, login: () => XtreamLogin | null, missing: string, lab: boolean, expect: string): CaseDef {
  return {
    testId: testId, caseId: caseId, title: title, phase: 1,
    run: function () {
      var found = login();
      if (!found) return Promise.resolve(notRun(missing));
      var l: XtreamLogin = found;
      var url = apiUrl(l);
      return attempt('xhr', url, lab).then(function (a) {
        if (a.stage !== 'ok' && a.stage.indexOf('http-') !== 0) {
          return outcomeOf(a, lab, url, 'FAIL', a.stage, 'sign-in answer not read: ' + explain(a.stage), { server: serverLabel(l) });
        }
        var s = readSignIn(a.res.status, a.res.body || '', Date.now());
        var extra: any = { server: serverLabel(l), signIn: s.kind };
        var got = s.kind === 'accepted' ? 'accepted' : s.kind === 'refused' ? s.problem.kind : s.kind;
        var said = s.kind === 'accepted' ? describeAccount(s.account) : s.kind === 'refused' ? describeProblem(s.problem) : s.kind === 'no-interface' ? 'no player interface: ' + s.reason : s.reason;
        if (s.kind === 'accepted') {
          extra.outputs = s.account.outputs;
          extra.formatAsAndroid = streamExtension(l.output, s.account.outputs);
          extra.maxConnections = s.account.maxConnections;
          extra.activeConnections = s.account.activeConnections;
        }
        return outcomeOf(a, lab, url, got === expect ? 'PASS' : 'FAIL', got, 'panel said: ' + said, extra);
      });
    }
  };
}

function channelListCase(testId: string, caseId: string, title: string, login: () => XtreamLogin | null, missing: string, lab: boolean): CaseDef {
  return {
    testId: testId, caseId: caseId, title: title, phase: 1,
    run: function () {
      var l = login();
      if (!l) return Promise.resolve(notRun(missing));
      var catUrl = apiUrl(l, 'get_live_categories');
      var streamsUrl = apiUrl(l, 'get_live_streams');
      return attempt('xhr', catUrl, lab).then(function (c) {
        if (c.stage !== 'ok') return outcomeOf(c, lab, catUrl, 'FAIL', c.stage, 'categories: ' + explain(c.stage));
        return attempt('xhr', streamsUrl, lab, { timeoutMs: 120000 }).then(function (st) {
          if (st.stage !== 'ok') return outcomeOf(st, lab, streamsUrl, 'FAIL', st.stage, 'channel list: ' + explain(st.stage));
          var started = now();
          var live = readLiveChannels(c.res.status, c.res.body || '', st.res.status, st.res.body || '', l!, 'ts');
          var extra = { parseMs: Math.round(now() - started), categoriesMs: Math.round(c.res.durationMs), length: st.res.length };
          if (live.kind !== 'channels') return outcomeOf(st, lab, streamsUrl, 'FAIL', 'no-interface', live.reason, extra);
          var detail = live.entries.length + ' channels (' + live.listed + ' listed) in ' + Math.round(st.res.durationMs) + ' ms, read in ' + extra.parseMs + ' ms';
          return outcomeOf(st, lab, streamsUrl, live.entries.length > 0 ? 'PASS' : 'FAIL', live.entries.length > 0 ? 'ok' : 'no-channels', detail, extra);
        });
      });
    }
  };
}

// ---- where things are ----

function lab(path: string): () => string | null {
  return function () { var b = labBase(); return b ? b + path : null; };
}

function labLogin(user: string, password: string): () => XtreamLogin | null {
  return function () { var b = labSecond(); return b ? loginFromParts(b, user, password) : null; };
}

function providerM3u(scheme: string | null): () => string | null {
  return function () {
    var u = settings().m3uUrl.trim();
    if (!u || accountInLink()) return null;
    if (scheme && u.toLowerCase().indexOf(scheme + '://') !== 0) return null;
    return u;
  };
}

function providerLogin(): XtreamLogin | null {
  return xtreamLogin() || accountInLink();
}

function providerApi(): string | null {
  var l = providerLogin();
  return l ? apiUrl(l) : null;
}

var NO_LAB = 'no lab address in Setup (start tools/probe-lab/lab.py on a computer on this network)';
var NO_M3U = 'no M3U link in Setup';
var NO_XTREAM = 'no Xtream account in Setup';
var M3U_PATH = '/m3u/none/playlist.m3u';

// ---- the catalogue ----

function phase0(): CaseDef[] {
  return [
    {
      testId: 'P0-01', caseId: 'launch', title: 'App launch and ready time', phase: 0,
      run: function (ctx) {
        var ms = ctx.launch.readyMs;
        return Promise.resolve({
          result: ms !== null && ms <= 10000 ? 'PASS' : ms === null ? 'INCONCLUSIVE' : 'FAIL',
          outcome: ms !== null ? 'ready' : 'unknown', detail: ms !== null ? 'ready ' + ms + ' ms after the page started loading (Samsung asks ≤ 10 s)' : 'no navigation timing',
          method: null, target: null, httpStatus: null, reachedServer: 'unknown', durationMs: ms, data: null
        } as Outcome);
      }
    },
    {
      testId: 'P0-02', caseId: 'inventory', title: 'Device inventory readable', phase: 0,
      run: function () {
        var d = records.deviceSummary();
        var complete = !!(d.tvModel && d.firmware && d.tizenVersion);
        return Promise.resolve({
          result: d.platform !== 'Tizen' ? 'INCONCLUSIVE' : complete ? 'PASS' : 'FAIL',
          outcome: complete ? 'complete' : 'incomplete',
          detail: (d.tvModel || '?') + ' · firmware ' + (d.firmware || '?') + ' · Tizen ' + (d.tizenVersion || '?') + ' · ' + (d.connection || '?'),
          method: null, target: null, httpStatus: null, reachedServer: 'unknown', durationMs: null, data: d
        } as Outcome);
      }
    },
    {
      testId: 'P0-03', caseId: 'avplay-reference', title: 'AVPlay plays the reference HLS stream', phase: 0,
      run: function (ctx) {
        var url = settings().referenceUrl;
        if (!url) return Promise.resolve(notRun('no reference stream in Setup'));
        var started = now();
        return ctx.playReference(url).then(function (r) {
          // Passes when the picture came within 20 s. A later picture, or AVPlay's own error, is
          // waited for and recorded, so that a failure says why.
          var inTime = !!r && r.succeeded && r.firstReportMs !== null && r.firstReportMs <= 20000;
          return {
            result: inTime ? 'PASS' : 'FAIL',
            outcome: r === null ? 'no-outcome' : r.succeeded ? (inTime ? 'played' : 'played-late') : 'failed',
            detail: r === null ? 'neither playback nor an error from AVPlay' : r.succeeded ? 'played' + (r.codec ? ' ' + r.codec : '') + ', first playback report ' + r.firstReportMs + ' ms after the tune' + (inTime ? '' : ' (over 20 s)') : r.detail,
            method: 'avplay', target: safeTarget(url), httpStatus: null, reachedServer: 'unknown', durationMs: now() - started, data: r
          } as Outcome;
        });
      }
    },
    {
      testId: 'P0-04', caseId: 'monotonic-clock', title: 'Monotonic clock for timings', phase: 0,
      run: function () {
        if (!monotonicAvailable()) return Promise.resolve({ result: 'FAIL', outcome: 'missing', detail: 'performance.now() is not available', method: null, target: null, httpStatus: null, reachedServer: 'unknown', durationMs: null, data: null } as Outcome);
        var samples: number[] = [];
        var a = now();
        for (var i = 0; i < 2000; i++) samples.push(now());
        var steps: number[] = [];
        var backwards = 0;
        for (var j = 1; j < samples.length; j++) {
          var d = samples[j] - samples[j - 1];
          if (d < 0) backwards++;
          else if (d > 0) steps.push(d);
        }
        steps.sort(function (x, y) { return x - y; });
        var resolution = steps.length ? steps[0] : null;
        return Promise.resolve({
          result: backwards === 0 ? 'PASS' : 'FAIL', outcome: backwards === 0 ? 'monotonic' : 'went-backwards',
          detail: 'performance.now(), smallest step ' + (resolution !== null ? resolution.toFixed(3) + ' ms' : 'not seen') + ', ' + backwards + ' backward steps',
          method: null, target: null, httpStatus: null, reachedServer: 'unknown', durationMs: now() - a, data: { resolutionMs: resolution }
        } as Outcome);
      }
    },
    {
      testId: 'P0-05', caseId: 'storage', title: 'Results kept on the TV (localStorage)', phase: 0,
      run: function () {
        var ok = false;
        var detail = '';
        try {
          window.localStorage.setItem('motiontv.poc.check', wallTime());
          ok = !!window.localStorage.getItem('motiontv.poc.check');
          window.localStorage.removeItem('motiontv.poc.check');
          detail = ok ? 'written and read back; ' + records.allResults().length + ' records kept' : 'written but not read back';
        } catch (e) {
          detail = 'localStorage refused: ' + String(e);
        }
        return Promise.resolve({ result: ok ? 'PASS' : 'FAIL', outcome: ok ? 'ok' : 'failed', detail: detail, method: null, target: null, httpStatus: null, reachedServer: 'unknown', durationMs: null, data: null } as Outcome);
      }
    },
    {
      testId: 'P0-06', caseId: 'remote-keys', title: 'Channel, colour and Info keys registered', phase: 0,
      run: function (ctx) {
        var k = ctx.keys;
        var channels = k.registered.join(' ').indexOf('ChannelUp') >= 0 && k.registered.join(' ').indexOf('ChannelDown') >= 0;
        return Promise.resolve({
          result: k.error ? 'INCONCLUSIVE' : channels ? 'PASS' : 'FAIL', outcome: channels ? 'registered' : 'missing',
          detail: k.error ? k.error : 'registered ' + k.registered.join(', ') + (k.missing.length ? '; not on this TV: ' + k.missing.join(', ') : ''),
          method: null, target: null, httpStatus: null, reachedServer: 'unknown', durationMs: null, data: k
        } as Outcome);
      }
    }
  ];
}

function phase1(): CaseDef[] {
  return [
    // NET-00 is not in the plan: it says whether the lab can explain the others.
    readCase({ testId: 'NET-00', caseId: 'lab-reachable', title: 'Lab server reachable (with CORS headers)', method: 'xhr', url: lab('/hello'), missing: NO_LAB, lab: true, expect: 'readable' }),

    readCase({ testId: 'NET-01', caseId: 'public-https-m3u', title: 'HTTPS M3U, public (iptv-org, Morocco)', method: 'xhr', url: function () { return PUBLIC_HTTPS_M3U; }, missing: '', lab: false, expect: 'm3u' }),
    readCase({ testId: 'NET-01', caseId: 'provider-https-m3u', title: "HTTPS M3U, the provider's", method: 'xhr', url: providerM3u('https'), missing: 'no https M3U link in Setup', lab: false, expect: 'm3u' }),

    readCase({ testId: 'NET-02', caseId: 'lab-http-m3u', title: 'HTTP M3U, lab, no CORS headers', method: 'xhr', url: lab(M3U_PATH), missing: NO_LAB, lab: true, expect: 'm3u' }),
    readCase({ testId: 'NET-02', caseId: 'provider-http-m3u', title: "HTTP M3U, the provider's", method: 'xhr', url: providerM3u('http'), missing: 'no http M3U link in Setup', lab: false, expect: 'm3u' }),

    signInCase('NET-03', 'lab-panel-sign-in', 'Xtream sign-in, lab panel', labLogin(LAB_USER, LAB_PASSWORD), NO_LAB, true, 'accepted'),
    signInCase('NET-03', 'provider-sign-in', "Xtream sign-in, the provider's", providerLogin, NO_XTREAM, false, 'accepted'),

    channelListCase('NET-04', 'lab-panel-channels', 'Xtream channel list, lab panel', labLogin(LAB_USER, LAB_PASSWORD), NO_LAB, true),
    channelListCase('NET-04', 'provider-channels', "Xtream channel list, the provider's", providerLogin, NO_XTREAM, false),

    // The CORS experiment: the same playlist with CORS headers, without, and behind authentication
    // or a required header; each through every way the TV offers.
    readCase({ testId: 'NET-05', caseId: 'permissive-cors/xhr', title: 'CORS headers sent · XHR', method: 'xhr', url: lab('/m3u/open/playlist.m3u'), missing: NO_LAB, lab: true, expect: 'm3u' }),
    readCase({ testId: 'NET-05', caseId: 'permissive-cors/fetch', title: 'CORS headers sent · fetch', method: 'fetch', url: lab('/m3u/open/playlist.m3u'), missing: NO_LAB, lab: true, expect: 'm3u' }),
    readCase({ testId: 'NET-05', caseId: 'no-cors/xhr', title: 'No CORS headers · XHR', method: 'xhr', url: lab(M3U_PATH), missing: NO_LAB, lab: true, expect: 'm3u' }),
    readCase({ testId: 'NET-05', caseId: 'no-cors/fetch', title: 'No CORS headers · fetch', method: 'fetch', url: lab(M3U_PATH), missing: NO_LAB, lab: true, expect: 'm3u' }),
    readCase({ testId: 'NET-05', caseId: 'no-cors/fetch-opaque', title: 'No CORS headers · fetch no-cors (reach only)', method: 'fetch-opaque', url: lab(M3U_PATH), missing: NO_LAB, lab: true, expect: 'reachable' }),
    readCase({ testId: 'NET-05', caseId: 'no-cors/download-api', title: 'No CORS headers · Tizen Download API', method: 'download', url: lab(M3U_PATH), missing: NO_LAB, lab: true, expect: 'm3u' }),
    readCase({ testId: 'NET-05', caseId: 'basic-auth/xhr-credentials', title: 'HTTP Basic authentication · XHR open(user, password)', method: 'xhr', url: lab('/auth/basic/playlist.m3u'), missing: NO_LAB, lab: true, user: LAB_USER, password: LAB_PASSWORD, expect: 'm3u' }),
    readCase({ testId: 'NET-05', caseId: 'basic-auth/xhr-header', title: 'HTTP Basic authentication · Authorization header', method: 'xhr', url: lab('/auth/basic/playlist.m3u'), missing: NO_LAB, lab: true, headers: { Authorization: 'Basic cHJvYmU6cHJvYmU=' }, expect: 'm3u', serverMustSee: ['Authorization'] }),
    readCase({ testId: 'NET-05', caseId: 'token-header/xhr', title: 'Custom header required · XHR', method: 'xhr', url: lab('/auth/token/playlist.m3u'), missing: NO_LAB, lab: true, headers: { 'X-Probe-Token': 'motiontv' }, expect: 'm3u', serverMustSee: ['X-Probe-Token'] }),
    readCase({ testId: 'NET-05', caseId: 'token-header/download-api', title: 'Custom header required · Download API', method: 'download', url: lab('/auth/token/playlist.m3u'), missing: NO_LAB, lab: true, headers: { 'X-Probe-Token': 'motiontv' }, expect: 'm3u', serverMustSee: ['X-Probe-Token'] }),
    readCase({ testId: 'NET-05', caseId: 'user-agent/xhr', title: 'User-Agent required · XHR', method: 'xhr', url: lab('/auth/ua/playlist.m3u'), missing: NO_LAB, lab: true, headers: { 'User-Agent': 'MotionTV/1.0 (probe)' }, expect: 'm3u', serverMustSee: ['User-Agent'] }),
    readCase({ testId: 'NET-05', caseId: 'user-agent/download-api', title: 'User-Agent required · Download API', method: 'download', url: lab('/auth/ua/playlist.m3u'), missing: NO_LAB, lab: true, headers: { 'User-Agent': 'MotionTV/1.0 (probe)' }, expect: 'm3u', serverMustSee: ['User-Agent'] }),
    readCase({ testId: 'NET-05', caseId: 'referer/xhr', title: 'Referer required · XHR', method: 'xhr', url: lab('/auth/referer/playlist.m3u'), missing: NO_LAB, lab: true, headers: { Referer: 'http://motiontv.example/' }, expect: 'm3u', serverMustSee: ['Referer'] }),
    readCase({ testId: 'NET-05', caseId: 'referer/download-api', title: 'Referer required · Download API', method: 'download', url: lab('/auth/referer/playlist.m3u'), missing: NO_LAB, lab: true, headers: { Referer: 'http://motiontv.example/' }, expect: 'm3u', serverMustSee: ['Referer'] }),
    readCase({ testId: 'NET-05', caseId: 'provider-m3u/xhr', title: "Provider's M3U · XHR", method: 'xhr', url: providerM3u(null), missing: NO_M3U, lab: false, expect: 'm3u' }),
    readCase({ testId: 'NET-05', caseId: 'provider-m3u/fetch', title: "Provider's M3U · fetch", method: 'fetch', url: providerM3u(null), missing: NO_M3U, lab: false, expect: 'm3u' }),
    readCase({ testId: 'NET-05', caseId: 'provider-m3u/fetch-opaque', title: "Provider's M3U · fetch no-cors (reach only)", method: 'fetch-opaque', url: providerM3u(null), missing: NO_M3U, lab: false, expect: 'reachable' }),
    readCase({ testId: 'NET-05', caseId: 'provider-m3u/download-api', title: "Provider's M3U · Download API", method: 'download', url: providerM3u(null), missing: NO_M3U, lab: false, expect: 'm3u' }),
    readCase({ testId: 'NET-05', caseId: 'provider-xtream/xhr', title: "Provider's panel · XHR", method: 'xhr', url: providerApi, missing: NO_XTREAM, lab: false, expect: 'readable' }),
    readCase({ testId: 'NET-05', caseId: 'provider-xtream/fetch', title: "Provider's panel · fetch", method: 'fetch', url: providerApi, missing: NO_XTREAM, lab: false, expect: 'readable' }),
    readCase({ testId: 'NET-05', caseId: 'provider-xtream/fetch-opaque', title: "Provider's panel · fetch no-cors (reach only)", method: 'fetch-opaque', url: providerApi, missing: NO_XTREAM, lab: false, expect: 'reachable' }),
    readCase({ testId: 'NET-05', caseId: 'provider-xtream/download-api', title: "Provider's panel · Download API", method: 'download', url: providerApi, missing: NO_XTREAM, lab: false, expect: 'readable' }),

    readCase({ testId: 'NET-06', caseId: '301-same-origin', title: 'Redirect 301, same server', method: 'xhr', url: lab('/redirect/301?to=' + encodeURIComponent(M3U_PATH)), missing: NO_LAB, lab: true, expect: 'm3u' }),
    readCase({ testId: 'NET-06', caseId: '302-same-origin', title: 'Redirect 302, same server', method: 'xhr', url: lab('/redirect/302?to=' + encodeURIComponent(M3U_PATH)), missing: NO_LAB, lab: true, expect: 'm3u' }),
    readCase({ testId: 'NET-06', caseId: '307-same-origin', title: 'Redirect 307, same server', method: 'xhr', url: lab('/redirect/307?to=' + encodeURIComponent(M3U_PATH)), missing: NO_LAB, lab: true, expect: 'm3u' }),
    readCase({ testId: 'NET-06', caseId: '308-same-origin', title: 'Redirect 308, same server', method: 'xhr', url: lab('/redirect/308?to=' + encodeURIComponent(M3U_PATH)), missing: NO_LAB, lab: true, expect: 'm3u' }),
    readCase({ testId: 'NET-06', caseId: '302-other-origin', title: 'Redirect 302 to another origin (port + 1)', method: 'xhr', url: lab('/redirect/302?to=' + encodeURIComponent('@second' + M3U_PATH)), missing: NO_LAB, lab: true, expect: 'm3u' }),
    readCase({ testId: 'NET-06', caseId: '302-to-https', title: 'Redirect 302 from http to a public https M3U', method: 'xhr', url: lab('/redirect/302?to=' + encodeURIComponent(PUBLIC_HTTPS_M3U)), missing: NO_LAB, lab: true, expect: 'm3u' }),

    signInCase('NET-07', 'wrong-password', 'Wrong password (lab panel)', labLogin(LAB_USER, 'wrong'), NO_LAB, true, 'wrong-login'),
    signInCase('NET-07', 'expired-account', 'Expired account (lab panel)', labLogin('expired', 'expired'), NO_LAB, true, 'ended'),
    signInCase('NET-07', 'banned-account', 'Banned account (lab panel)', labLogin('banned', 'banned'), NO_LAB, true, 'stopped'),
    readCase({ testId: 'NET-07', caseId: 'm3u-forbidden', title: 'M3U link refused with 403 (expect a clear HTTP 403)', method: 'xhr', url: lab('/status/403'), missing: NO_LAB, lab: true, expect: 'readable', expectStatus: 403 }),

    failCase('NET-08', 'dns-failure', 'Host name that does not exist', 'xhr', function () { return 'http://motiontv-probe.invalid/playlist.m3u'; }, '', false, TIMEOUT_MS + 2000),
    failCase('NET-08', 'connect-timeout', 'Address that never answers (10.255.255.1)', 'xhr', function () { return 'http://10.255.255.1/playlist.m3u'; }, '', false, TIMEOUT_MS + 2000),
    failCase('NET-08', 'no-answer', 'Server that accepts and never answers (lab)', 'xhr', lab('/slow/40000'), NO_LAB, true, TIMEOUT_MS + 2000),

    // fetch in no-cors mode: it fails on a refused certificate and not on missing CORS headers, so a
    // failure here is the certificate's. XHR would fail either way and could not tell the two apart.
    failCase('NET-09', 'expired-certificate', 'Expired certificate (badssl.com)', 'fetch-opaque', function () { return 'https://expired.badssl.com/'; }, '', false, TIMEOUT_MS + 2000),
    failCase('NET-09', 'self-signed', 'Self-signed certificate (badssl.com)', 'fetch-opaque', function () { return 'https://self-signed.badssl.com/'; }, '', false, TIMEOUT_MS + 2000),
    failCase('NET-09', 'wrong-host', 'Certificate for another host (badssl.com)', 'fetch-opaque', function () { return 'https://wrong.host.badssl.com/'; }, '', false, TIMEOUT_MS + 2000),
    failCase('NET-09', 'untrusted-root', 'Untrusted root (badssl.com)', 'fetch-opaque', function () { return 'https://untrusted-root.badssl.com/'; }, '', false, TIMEOUT_MS + 2000),
    readCase({ testId: 'NET-09', caseId: 'valid-control', title: 'Valid certificate, control (badssl.com)', method: 'fetch-opaque', url: function () { return 'https://badssl.com/'; }, missing: '', lab: false, expect: 'reachable' })
  ];
}

export function catalogue(): CaseDef[] {
  return phase0().concat(phase1());
}

/** Runs [c] once and records it. */
export function runCase(c: CaseDef, ctx: RunContext): Promise<records.TestRecord> {
  var previous = records.latestByCase()[c.testId + ' ' + c.caseId];
  var attemptNo = previous && previous.runId === ctx.runId ? previous.attempt + 1 : 1;
  var started = now();
  return c.run(ctx).then(function (o) { return o; }, function (e) {
    return {
      result: 'FAIL', outcome: 'test-crashed', detail: 'the test itself failed: ' + String(e && e.message ? e.message : e),
      method: null, target: null, httpStatus: null, reachedServer: 'unknown', durationMs: now() - started, data: null
    } as Outcome;
  }).then(function (o) {
    return records.addTest({
      testId: c.testId, caseId: c.caseId, runId: ctx.runId, attempt: attemptNo, method: o.method, target: o.target,
      result: o.result, outcome: o.outcome, detail: o.detail, httpStatus: o.httpStatus, reachedServer: o.reachedServer,
      durationMs: o.durationMs, data: o.data
    });
  });
}

/** Sends every record to the lab (POST /results) as JSON lines. */
export function exportToLab(extra: any[]): Promise<string> {
  var base = labBase();
  if (!base) return Promise.resolve('No lab address in Setup.');
  records.flush();
  return request('xhr', {
    url: base + '/results', method: 'POST', body: records.asJsonLines(extra), timeoutMs: 30000,
    headers: { 'Content-Type': 'text/plain' }
  }).then(function (r) {
    if (r.status >= 200 && r.status <= 299) {
      var saved = '';
      try { saved = JSON.parse(r.body || '{}').file || ''; } catch (e) { saved = ''; }
      return 'Exported ' + records.allResults().length + ' records to the lab' + (saved ? ' (' + saved + ')' : '') + '.';
    }
    return 'Export failed: ' + (r.status ? 'HTTP ' + r.status : r.error || 'no answer') + '.';
  });
}
