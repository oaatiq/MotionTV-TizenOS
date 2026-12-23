// Asking a provider for its films and series (XtreamLibrary's requests). Every read can be called off:
// whoever asked for it stops it once the answer is no longer wanted (CallCanceller). A short answer is
// read whole, through XHR, which can be aborted at once. A list is read as it arrives, through fetch's
// stream, and taken apart a few items at a time (core/jsonItems), so that neither the memory nor the
// remote feels a large one; a TV with no fetch stream reads it whole, 64 MB at most.
//
// A web page cannot set the User-Agent of these requests, as Android does.

import { JsonItems } from '../core/jsonItems';
import { TextStream } from '../core/inflate';
import {
  LibraryKind, LibraryCategory, LibraryItem, LibraryResult, MovieDetails, SeriesDetails, Numbered, failed, categoriesUrl, listUrl, detailsUrl,
  problemOfStatus, refusesAccount, readCategories, readMovie, readSeries, itemOf, categoryIdsOf, inPanelOrder
} from '../core/library';
import { XtreamLogin, parseJson, num } from '../core/xtream';
import { sliced } from './quiet';

/** A read under way. [promise] never fails; it does not resolve once [cancel] was called. */
export interface Call<T> {
  promise: Promise<LibraryResult<T>>;
  cancel(): void;
}

var CATEGORIES_LIMIT = 8 * 1024 * 1024;
var DETAILS_LIMIT = 4 * 1024 * 1024;
/** A soap with thousands of episodes runs to a few megabytes. */
var SERIES_LIMIT = 32 * 1024 * 1024;
var WHOLE_LIST_LIMIT = 64 * 1024 * 1024;

var DETAILS_TIMEOUT_MS = 45000;
var LIST_TIMEOUT_MS = 3 * 60000;
var SCAN_TIMEOUT_MS = 10 * 60000;

/** What the app reads the catalogue with; the tests put their own in its place. */
export interface LibraryApi {
  categories(login: XtreamLogin, kind: LibraryKind): Call<LibraryCategory[]>;
  items(login: XtreamLogin, kind: LibraryKind, categoryId: string): Call<LibraryItem[]>;
  /** The whole list, one item at a time with its place and its categories, until [take] says enough. */
  scan(login: XtreamLogin, kind: LibraryKind, take: (item: LibraryItem, num: number, categoryIds: string[]) => boolean): Call<number>;
  movie(login: XtreamLogin, id: string): Call<MovieDetails>;
  series(login: XtreamLogin, id: string): Call<SeriesDetails>;
}

/** A call around [start], which hands its result to `end` and gives what stops it. */
function call<T>(start: (end: (r: LibraryResult<T>) => void) => () => void): Call<T> {
  var over = false;
  var stop: () => void = function () { /* set below */ };
  var promise = new Promise<LibraryResult<T>>(function (resolve) {
    stop = start(function (r) {
      if (over) return;
      over = true;
      resolve(r);
    });
  });
  return {
    promise: promise,
    cancel: function () {
      if (over) return;
      over = true;
      stop();
    }
  };
}

/** An answer of at most [limit] characters, as JSON, handed to [read]. */
function readWhole<T>(url: string, limit: number, timeoutMs: number, read: (root: any) => LibraryResult<T>): Call<T> {
  return call<T>(function (end) {
    var xhr = new XMLHttpRequest();
    var timer = setTimeout(function () {
      end(failed<T>('unreachable', 'timeout'));
      stop();
    }, timeoutMs);
    function stop(): void {
      clearTimeout(timer);
      xhr.onreadystatechange = null;
      try { xhr.abort(); } catch (e) { /* nothing more to do */ }
    }
    xhr.onreadystatechange = function () {
      if (xhr.readyState === 3) {
        var length = 0;
        try { length = xhr.responseText.length; } catch (e) { /* not yet */ }
        if (length > limit) {
          stop();
          end(failed<T>('not-offered', 'answer too large'));
        }
        return;
      }
      if (xhr.readyState !== 4) return;
      clearTimeout(timer);
      var status = xhr.status;
      if (!status) { end(failed<T>('unreachable', 'no answer')); return; }
      if (status < 200 || status > 299) { end(failed<T>(problemOfStatus(status), 'HTTP ' + status)); return; }
      var root = parseJson(xhr.responseText || '');
      if (root === undefined || root === null || typeof root !== 'object') { end(failed<T>('not-offered', 'answer is not JSON')); return; }
      if (refusesAccount(root)) { end(failed<T>('refused', 'account not accepted')); return; }
      end(read(root));
    };
    try {
      xhr.open('GET', url, true);
      xhr.send(null);
    } catch (e) {
      clearTimeout(timer);
      end(failed<T>('unreachable', 'request not sent'));
    }
    return stop;
  });
}

/** Reads a list as it arrives, handing each film or series to [take]; the value is how many there were. */
function stream(url: string, kind: LibraryKind, timeoutMs: number, take: (item: LibraryItem, num: number, obj: any) => boolean): Call<number> {
  return call<number>(function (end) {
    var stopped = false;
    var stops: (() => void)[] = [];
    var timer = setTimeout(function () {
      end(failed<number>('unreachable', 'timeout'));
      stop();
    }, timeoutMs);
    function stop(): void {
      stopped = true;
      clearTimeout(timer);
      for (var i = 0; i < stops.length; i++) stops[i]();
      stops = [];
    }
    function finish(r: LibraryResult<number>): void {
      end(r);
      stop();
    }
    var json = new JsonItems();
    var count = 0;
    var enough = false;
    var refused = false;

    /** Takes what [text] completes, a slice at a time; whether more is wanted. */
    function feed(text: string): Promise<boolean> {
      json.push(text);
      return sliced(function () {
        if (stopped || enough) return false;
        var next = json.next();
        if (!next) return false;
        if (next.key === 'user_info' && refusesAccount({ user_info: next.value })) {
          refused = enough = true;
          return false;
        }
        var item = itemOf(next.value, kind);
        if (item) {
          count++;
          var n = num(next.value.num);
          if (!take(item, n !== null ? n : Number.MAX_VALUE, next.value)) enough = true;
        }
        return true;
      }).then(function () { return !stopped && !enough && !json.closed && json.kind !== 'bad'; });
    }

    function ended(): void {
      if (refused) finish(failed<number>('refused', 'account not accepted'));
      else if (json.kind === 'bad') finish(failed<number>('not-offered', 'list is not JSON'));
      // Nothing at all is not an empty list ("[]"): a panel too busy to answer. What is kept of it stays.
      else if (json.kind === 'none') finish(failed<number>('busy', 'empty answer'));
      else if (!enough && !json.closed) finish(failed<number>('unreachable', 'the list broke off'));
      else finish({ ok: true, value: count });
    }

    function broke(e: any): void {
      if (stopped) return;
      // Not its message: it can quote the address, which holds the password.
      finish(failed<number>(e && e.tooLarge ? 'too-large' : 'unreachable', e && e.tooLarge ? 'too large to read whole' : 'connection failed'));
    }

    var fetchFn = (window as any).fetch;
    if (typeof fetchFn !== 'function') {
      stops.push(whole(url, function (status, body) {
        if (!status) broke(null);
        else if (status < 200 || status > 299) finish(failed<number>(problemOfStatus(status), 'HTTP ' + status));
        else feed(body).then(ended, broke);
      }, function () { broke({ tooLarge: true }); }));
      return stop;
    }
    // A fetch that has not answered cannot be called off before Chromium 66: what it sends is let go then.
    fetchFn.call(window, url, { method: 'GET', credentials: 'omit', cache: 'no-store', redirect: 'follow' }).then(function (response: any): any {
      var body = response.body;
      var reader = body && typeof body.getReader === 'function' ? body.getReader() : null;
      var letGo = function (): void {
        if (!reader) return;
        try {
          var done = reader.cancel();
          if (done && typeof done.then === 'function') done.then(null, function () { /* nothing more to do */ });
        } catch (e) { /* nothing more to do */ }
      };
      if (stopped) { letGo(); return undefined; }
      stops.push(letGo);
      if (!response.ok) { finish(failed<number>(problemOfStatus(response.status), 'HTTP ' + response.status)); return undefined; }
      if (!reader) {
        var length = Number(response.headers && response.headers.get ? response.headers.get('content-length') : NaN);
        if (length > WHOLE_LIST_LIMIT) throw { tooLarge: true };
        return response.text().then(feed).then(ended);
      }
      var text = new TextStream();
      var pump = function (): Promise<void> {
        return reader.read().then(function (chunk: { done: boolean; value?: Uint8Array }) {
          if (stopped) return undefined;
          if (chunk.done) return feed(text.text(new Uint8Array(0), true)).then(ended);
          return feed(text.text(chunk.value || new Uint8Array(0), false)).then(function (more) {
            if (stopped) return undefined;
            if (more) return pump();
            ended();
            return undefined;
          });
        });
      };
      return pump();
    }).then(null, broke);
    return stop;
  });
}

/** The whole answer through XHR, for a TV with no fetch; returns what stops it. */
function whole(url: string, done: (status: number, body: string) => void, tooLarge: () => void): () => void {
  var xhr = new XMLHttpRequest();
  var stop = function (): void {
    xhr.onreadystatechange = null;
    xhr.onprogress = null;
    try { xhr.abort(); } catch (e) { /* nothing more to do */ }
  };
  xhr.onprogress = function (e: ProgressEvent) {
    if (e.loaded > WHOLE_LIST_LIMIT) {
      stop();
      tooLarge();
    }
  };
  xhr.onreadystatechange = function () {
    if (xhr.readyState === 4) done(xhr.status, xhr.responseText || '');
  };
  try {
    xhr.open('GET', url, true);
    xhr.send(null);
  } catch (e) {
    setTimeout(function () { done(0, ''); }, 0);
  }
  return stop;
}

export var providerApi: LibraryApi = {
  categories: function (login, kind) {
    return readWhole<LibraryCategory[]>(categoriesUrl(login, kind), CATEGORIES_LIMIT, DETAILS_TIMEOUT_MS, function (root) {
      return { ok: true, value: readCategories(root) };
    });
  },
  items: function (login, kind, categoryId) {
    var found: Numbered[] = [];
    var c = stream(listUrl(login, kind, categoryId), kind, LIST_TIMEOUT_MS, function (item, n) {
      found.push({ num: n, order: found.length, item: item });
      return true;
    });
    return {
      cancel: c.cancel,
      promise: c.promise.then(function (r): LibraryResult<LibraryItem[]> { return r.ok ? { ok: true, value: inPanelOrder(found) } : r; })
    };
  },
  scan: function (login, kind, take) {
    return stream(listUrl(login, kind), kind, SCAN_TIMEOUT_MS, function (item, n, obj) { return take(item, n, categoryIdsOf(obj, item)); });
  },
  movie: function (login, id) {
    return readWhole<MovieDetails>(detailsUrl(login, 'movies', id), DETAILS_LIMIT, DETAILS_TIMEOUT_MS, function (root) {
      var m = readMovie(root);
      return m ? { ok: true, value: m } : failed<MovieDetails>('not-found', 'no such film');
    });
  },
  series: function (login, id) {
    return readWhole<SeriesDetails>(detailsUrl(login, 'series', id), SERIES_LIMIT, LIST_TIMEOUT_MS, function (root) {
      var s = readSeries(root);
      return s ? { ok: true, value: s } : failed<SeriesDetails>('not-found', 'no such series');
    });
  }
};
