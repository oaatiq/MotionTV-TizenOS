// The ways a packaged Tizen web app can fetch a provider's playlist or panel answer, each reporting
// exactly what happened rather than only "failed":
//
//   xhr           XMLHttpRequest, the usual way.
//   fetch         fetch() in its default "cors" mode.
//   fetch-opaque  fetch() in "no-cors" mode: the answer cannot be read, but whether it came at all can
//                 be told. A request that fails as XHR and succeeds this way was stopped by CORS, not
//                 by the network or TLS.
//   download      Tizen's Download API (tizen.download), which saves to a file the app then reads, and
//                 can send headers a web request may not set (User-Agent, Referer). A platform-supported
//                 alternative to a relay, if the TV allows it.
//
// Nothing here is retried: one call, one attempt, one record.

import { now } from './clock';

export type Method = 'xhr' | 'fetch' | 'fetch-opaque' | 'download';

export interface HttpRequest {
  url: string;
  method?: string;
  headers?: { [name: string]: string };
  /** XHR only: credentials for an HTTP authentication challenge. */
  user?: string;
  password?: string;
  body?: string;
  timeoutMs: number;
}

export interface HttpResult {
  method: Method;
  /** False when this way of fetching does not exist on this device. */
  available: boolean;
  /** 0 when no answer could be read. */
  status: number;
  /** The address the answer came from, after redirects, when the platform says. */
  responseUrl: string | null;
  body: string | null;
  /** Characters of the body (not bytes). */
  length: number;
  /** The response headers as the page sees them; under CORS only the safelisted ones show. */
  responseHeaders: string | null;
  error: string | null;
  timedOut: boolean;
  /** fetch-opaque: an answer came, unreadable by design. */
  opaque: boolean;
  durationMs: number;
  /** When the response headers arrived (readyState 2), when known. */
  headersMs: number | null;
  /** What happened, in order, with times: "35ms readyState=2 status=200". */
  timeline: string[];
}

function describe(e: any): string {
  if (!e) return 'error';
  if (typeof e === 'string') return e;
  return (e.name ? e.name : 'Error') + (e.message ? ': ' + e.message : '');
}

function blank(method: Method): HttpResult {
  return {
    method: method, available: true, status: 0, responseUrl: null, body: null, length: 0, responseHeaders: null,
    error: null, timedOut: false, opaque: false, durationMs: 0, headersMs: null, timeline: []
  };
}

export function request(method: Method, req: HttpRequest): Promise<HttpResult> {
  if (method === 'xhr') return viaXhr(req);
  if (method === 'fetch') return viaFetch(req, false);
  if (method === 'fetch-opaque') return viaFetch(req, true);
  return viaDownload(req);
}

function viaXhr(req: HttpRequest): Promise<HttpResult> {
  return new Promise(function (resolve) {
    var r = blank('xhr');
    var start = now();
    var done = false;
    var xhr = new XMLHttpRequest();
    function mark(what: string): void {
      r.timeline.push(Math.round(now() - start) + 'ms ' + what);
    }
    function finish(): void {
      if (done) return;
      done = true;
      clearTimeout(guard);
      r.durationMs = now() - start;
      try { r.status = xhr.status; } catch (e) { r.status = 0; }
      try { r.responseUrl = (xhr as any).responseURL || null; } catch (e) { r.responseUrl = null; }
      try { r.responseHeaders = xhr.getAllResponseHeaders() || null; } catch (e) { r.responseHeaders = null; }
      try {
        r.body = xhr.responseText;
        r.length = r.body ? r.body.length : 0;
      } catch (e) {
        r.body = null;
      }
      if (r.status === 0 && !r.error) r.error = 'no answer readable (status 0)';
      resolve(r);
    }
    xhr.onreadystatechange = function () {
      var status = 0;
      try { status = xhr.status; } catch (e) { status = 0; }
      mark('readyState=' + xhr.readyState + ' status=' + status);
      if (xhr.readyState === 2 && r.headersMs === null) r.headersMs = now() - start;
      if (xhr.readyState === 4) setTimeout(finish, 0);
    };
    xhr.onerror = function () { mark('error event'); if (!r.error) r.error = 'error event'; };
    xhr.ontimeout = function () { mark('timeout event'); r.timedOut = true; r.error = 'timeout after ' + req.timeoutMs + ' ms'; };
    xhr.onabort = function () { mark('abort event'); };
    try {
      if (req.user !== undefined) xhr.open(req.method || 'GET', req.url, true, req.user, req.password);
      else xhr.open(req.method || 'GET', req.url, true);
    } catch (e) {
      r.error = 'open threw ' + describe(e);
      mark(r.error);
      finish();
      return;
    }
    try { xhr.timeout = req.timeoutMs; } catch (e) { mark('timeout not settable'); }
    var headers = req.headers || {};
    for (var name in headers) {
      if (!Object.prototype.hasOwnProperty.call(headers, name)) continue;
      try {
        xhr.setRequestHeader(name, headers[name]);
        mark('header ' + name + ' set');
      } catch (e) {
        mark('header ' + name + ' refused: ' + describe(e));
      }
    }
    // The real limit is xhr.timeout; this one only catches a platform that never ends the request.
    var guard = setTimeout(function () {
      if (done) return;
      r.timedOut = true;
      r.error = 'no end after ' + (req.timeoutMs + 3000) + ' ms (aborted)';
      try { xhr.abort(); } catch (e) { /* nothing more to do */ }
      finish();
    }, req.timeoutMs + 3000);
    try {
      xhr.send(req.body !== undefined ? req.body : null);
      mark('sent');
    } catch (e) {
      r.error = 'send threw ' + describe(e);
      mark(r.error);
      finish();
    }
  });
}

function viaFetch(req: HttpRequest, opaque: boolean): Promise<HttpResult> {
  var method: Method = opaque ? 'fetch-opaque' : 'fetch';
  var r = blank(method);
  if (typeof (window as any).fetch !== 'function') {
    r.available = false;
    r.error = 'fetch() not available';
    return Promise.resolve(r);
  }
  var start = now();
  return new Promise(function (resolve) {
    var done = false;
    function finish(): void {
      if (done) return;
      done = true;
      r.durationMs = now() - start;
      resolve(r);
    }
    var timer = setTimeout(function () {
      r.timedOut = true;
      r.error = 'timeout after ' + req.timeoutMs + ' ms';
      r.timeline.push(Math.round(now() - start) + 'ms timeout');
      finish();
    }, req.timeoutMs);
    var init: any = { method: req.method || 'GET', mode: opaque ? 'no-cors' : 'cors', credentials: 'omit', redirect: 'follow', cache: 'no-store' };
    if (req.headers) init.headers = req.headers;
    if (req.body !== undefined) init.body = req.body;
    var call: Promise<any>;
    try {
      call = (window as any).fetch(req.url, init);
    } catch (e) {
      clearTimeout(timer);
      r.error = 'fetch threw ' + describe(e);
      finish();
      return;
    }
    call.then(function (response: any) {
      r.headersMs = now() - start;
      r.timeline.push(Math.round(r.headersMs) + 'ms response type=' + response.type + ' status=' + response.status);
      r.status = response.status;
      r.responseUrl = response.url || null;
      r.opaque = response.type === 'opaque';
      var lines: string[] = [];
      try {
        response.headers.forEach(function (value: string, name: string) { lines.push(name + ': ' + value); });
      } catch (e) { /* older engines: no forEach on Headers */ }
      r.responseHeaders = lines.length ? lines.join('\r\n') : null;
      return response.text();
    }).then(function (text: string) {
      clearTimeout(timer);
      r.body = text;
      r.length = text ? text.length : 0;
      r.timeline.push(Math.round(now() - start) + 'ms body read');
      if (r.status === 0 && !r.opaque && !r.error) r.error = 'status 0';
      finish();
    }, function (e: any) {
      clearTimeout(timer);
      r.error = describe(e);
      r.timeline.push(Math.round(now() - start) + 'ms rejected: ' + r.error);
      finish();
    });
  });
}

var downloadCount = 0;

function viaDownload(req: HttpRequest): Promise<HttpResult> {
  var r = blank('download');
  var t = window.tizen;
  if (!t || !t.download || !t.DownloadRequest) {
    r.available = false;
    r.error = 'tizen.download not available';
    return Promise.resolve(r);
  }
  var start = now();
  return new Promise(function (resolve) {
    var done = false;
    var id = -1;
    var fileName = 'probe-' + Date.now() + '-' + downloadCount++ + '.txt';
    function mark(what: string): void {
      r.timeline.push(Math.round(now() - start) + 'ms ' + what);
    }
    function finish(): void {
      if (done) return;
      done = true;
      clearTimeout(timer);
      r.durationMs = now() - start;
      resolve(r);
    }
    var timer = setTimeout(function () {
      r.timedOut = true;
      r.error = 'timeout after ' + req.timeoutMs + ' ms';
      mark('timeout');
      try { if (id >= 0 && t!.download!.cancel) t!.download!.cancel(id); } catch (e) { mark('cancel failed: ' + describe(e)); }
      finish();
    }, req.timeoutMs);
    var callbacks: TizenDownloadCallback = {
      onprogress: function (_id: number, received: number, total: number) {
        if (r.headersMs === null) {
          r.headersMs = now() - start;
          mark('first progress ' + received + '/' + total);
        }
      },
      oncompleted: function (_id: number, path: string) {
        mark('completed ' + path);
        try {
          var mime = t!.download!.getMIMEType ? t!.download!.getMIMEType(id) : null;
          if (mime) mark('mime ' + mime);
        } catch (e) { /* not essential */ }
        readFile(path, fileName, mark).then(function (text) {
          // The Download API does not give the HTTP status: a completed download is taken as 200.
          r.status = 200;
          r.body = text;
          r.length = text.length;
          finish();
        }, function (e) {
          r.error = 'downloaded but not readable: ' + describe(e);
          finish();
        });
      },
      onfailed: function (_id: number, e: WebApiError) {
        r.error = 'download failed: ' + describe(e);
        mark(r.error);
        finish();
      },
      oncanceled: function () { mark('canceled'); },
      onpaused: function () { mark('paused'); }
    };
    function start1(destination: string): boolean {
      try {
        var request = new t!.DownloadRequest!(req.url, destination, fileName, 'ALL', req.headers || {});
        id = t!.download!.start(request, callbacks);
        mark('started to ' + destination + ' (id ' + id + ')');
        return true;
      } catch (e) {
        mark('start to ' + destination + ' threw ' + describe(e));
        r.error = 'start threw ' + describe(e);
        return false;
      }
    }
    if (!start1('wgt-private-tmp') && !start1('downloads')) finish();
  });
}

/** A downloaded file's text: the Tizen 5.0+ file API first, then the older one. */
function readFile(path: string, fileName: string, mark: (what: string) => void): Promise<string> {
  var fs = window.tizen && window.tizen.filesystem;
  return new Promise(function (resolve, reject) {
    if (!fs) {
      reject(new Error('tizen.filesystem not available'));
      return;
    }
    var tries = [path, 'wgt-private-tmp/' + fileName, 'downloads/' + fileName];
    if (fs.openFile) {
      for (var i = 0; i < tries.length; i++) {
        try {
          var handle = fs.openFile(tries[i], 'r');
          var text = handle.readString();
          handle.close();
          mark('read with openFile(' + tries[i] + ')');
          try { if (fs.deleteFile) fs.deleteFile(tries[i]); } catch (e) { /* left in the app's temporary folder */ }
          resolve(text);
          return;
        } catch (e) {
          mark('openFile(' + tries[i] + ') threw ' + describe(e));
        }
      }
    }
    if (!fs.resolve) {
      reject(new Error('no way to read the file'));
      return;
    }
    var legacy = ['file://' + path, path];
    var at = 0;
    function next(): void {
      if (at >= legacy.length) {
        reject(new Error('resolve failed for every path'));
        return;
      }
      var p = legacy[at++];
      try {
        fs!.resolve!(p, function (file) {
          file.readAsText(function (text) {
            mark('read with resolve(' + p + ')');
            resolve(text);
          }, function (e) {
            mark('readAsText(' + p + ') failed ' + describe(e));
            next();
          }, 'UTF-8');
        }, function (e) {
          mark('resolve(' + p + ') failed ' + describe(e));
          next();
        }, 'r');
      } catch (e) {
        mark('resolve(' + p + ') threw ' + describe(e));
        next();
      }
    }
    next();
  });
}
