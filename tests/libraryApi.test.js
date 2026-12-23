// How a provider's list of films is read (app/libraryApi), whichever way the TV hands it over: through
// fetch's stream, fetch without one, or XHR.
'use strict';
var test = require('node:test');
var assert = require('node:assert/strict');
var page = require('./fakePage');
var xhr = require('./fakeXhr');
page.fake(true);
var api = require('../build/app/libraryApi').providerApi;
var xtream = require('../build/core/xtream');
page.fake(false);

var LOGIN = xtream.loginFromParts('http://panel.example', 'anna', 'secret99');
var LIST = '[{"stream_id":7,"name":"Heat","num":2},{"stream_id":8,"name":"Alien","num":1}]';

/** What the provider's 200 answer [body] is read as, one way after another. */
async function readings(body) {
  var bytes = new Uint8Array(Buffer.from(body, 'utf8'));
  var answer = function (stream) {
    var sent = false;
    return Promise.resolve({
      ok: true, status: 200, headers: { get: function () { return null; } }, text: function () { return Promise.resolve(body); },
      body: stream ? { getReader: function () {
        return {
          read: function () {
            var first = !sent && bytes.length > 0;
            sent = true;
            return Promise.resolve(first ? { done: false, value: bytes } : { done: true });
          },
          cancel: function () { return Promise.resolve(); }
        };
      } } : null
    });
  };
  var out = [];
  try {
    global.window.fetch = function () { return answer(true); };
    out.push(await api.items(LOGIN, 'movies', '1').promise);
    global.window.fetch = function () { return answer(false); };
    out.push(await api.items(LOGIN, 'movies', '1').promise);
    delete global.window.fetch;
    xhr.install(function () { return { status: 200, body: body }; });
    out.push(await api.items(LOGIN, 'movies', '1').promise);
  } finally {
    delete global.window.fetch;
    xhr.remove();
  }
  return out;
}

test('a category\'s films, in the provider\'s order; one with none in it is empty', async function () {
  (await readings(LIST)).forEach(function (r) { assert.deepEqual(r.value.map(function (i) { return i.name; }), ['Alien', 'Heat']); });
  (await readings('[]')).forEach(function (r) { assert.deepEqual(r, { ok: true, value: [] }); });
});

test('an answer with nothing at all in it is a provider too busy, not a category with no films', async function () {
  var all = (await readings('')).concat(await readings(' \n'));
  assert.equal(all.length, 6);
  all.forEach(function (r) { assert.deepEqual([r.ok, r.problem], [false, 'busy']); });
});
