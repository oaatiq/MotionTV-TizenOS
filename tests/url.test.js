'use strict';
var test = require('node:test');
var assert = require('node:assert/strict');
var url = require('../build/core/url');

test('reads http and https addresses only', function () {
  assert.equal(url.parseHttpUrl('ftp://h/x'), null);
  assert.equal(url.parseHttpUrl('http://'), null);
  assert.equal(url.parseHttpUrl('not a link'), null);
  var u = url.parseHttpUrl('HTTP://User:Pw@Host.Example:8080/a/b%20c/?x=1#f');
  assert.equal(u.scheme, 'http');
  assert.equal(u.host, 'host.example');
  assert.equal(u.port, '8080');
  assert.deepEqual(u.segments, ['a', 'b c', '']);
  assert.equal(u.query, 'x=1');
});

test('the default port is not written', function () {
  assert.equal(url.origin(url.parseHttpUrl('http://h:80/')), 'http://h');
  assert.equal(url.origin(url.parseHttpUrl('https://h:443/')), 'https://h');
  assert.equal(url.origin(url.parseHttpUrl('https://h:8443/')), 'https://h:8443');
});

test('query parameters are decoded, a plus being a space', function () {
  var u = url.parseHttpUrl('http://h/get.php?username=a%40b&password=c+d&e');
  assert.equal(url.queryParameter(u, 'username'), 'a@b');
  assert.equal(url.queryParameter(u, 'password'), 'c d');
  assert.equal(url.queryParameter(u, 'missing'), null);
});

test('encodes as OkHttp does', function () {
  assert.equal(url.encodePathSegment('p@ss/w#rd'), 'p@ss%2Fw%23rd');
  assert.equal(url.encodePathSegment('an na'), 'an%20na');
  assert.equal(url.encodeQueryComponent('a+b c&d'), 'a%2Bb%20c%26d');
  assert.equal(url.encodeQueryComponent('é'), '%C3%A9');
  assert.equal(url.percentDecode('%C3%A9%2', false), 'é%2');
});
