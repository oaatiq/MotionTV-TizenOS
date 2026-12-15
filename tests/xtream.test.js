// Cases from FluxTV's XtreamLoginTest.kt and XtreamClientTest.kt, run against the same panel answers.
'use strict';
var test = require('node:test');
var assert = require('node:assert/strict');
var x = require('../build/core/xtream');

var NOW = Date.UTC(2026, 11, 14);

test("reads the account in a provider's link", function () {
  var login = x.loginFromLink('http://provider.example:8080/get.php?username=anna&password=s3cret&type=m3u_plus&output=ts');
  assert.equal(x.serverLabel(login), 'http://provider.example:8080');
  assert.equal(login.username, 'anna');
  assert.equal(login.password, 's3cret');
  assert.equal(login.output, 'ts');
});

test('knows the ways a link names a format', function () {
  function output(v) { return x.loginFromLink('http://p.example/get.php?username=a&password=b&output=' + v).output; }
  assert.equal(output('mpegts'), 'ts');
  assert.equal(output('m3u8'), 'm3u8');
  assert.equal(output('hls'), 'm3u8');
  assert.equal(output('rtmp'), null);
  assert.equal(x.loginFromLink('http://p.example/get.php?username=a&password=b').output, null);
});

test("takes the player interface's address too, and keeps the path a panel sits under", function () {
  assert.equal(x.serverLabel(x.loginFromLink('https://p.example/player_api.php?username=a&password=b')), 'https://p.example');
  var login = x.loginFromLink('http://p.example/iptv/get.php?username=a&password=b');
  assert.equal(x.serverLabel(login), 'http://p.example/iptv');
  assert.equal(x.liveUrl(login, '7', 'ts'), 'http://p.example/iptv/live/a/b/7.ts');
});

test('any other link is not an account', function () {
  ['http://p.example/playlist.m3u', 'http://p.example/get.php?username=a', 'http://p.example/get.php?username=&password=b',
    'http://p.example/xmltv.php?username=a&password=b', '/sdcard/get.php', 'not a link'].forEach(function (link) {
    assert.equal(x.loginFromLink(link), null, link);
  });
});

test('saves the account as the link it came from', function () {
  var login = x.loginFromParts('provider.example:8080', 'anna', 's3cret');
  assert.equal(x.linkOf(login), 'http://provider.example:8080/get.php?username=anna&password=s3cret&type=m3u_plus&output=ts');
  assert.equal(x.loginFromLink(x.linkOf(login)).password, 's3cret');
});

test('cleans up a typed server', function () {
  function label(s) { return x.serverLabel(x.loginFromParts(s, 'a', 'b')); }
  assert.equal(label(' provider.example:8080/ '), 'http://provider.example:8080');
  assert.equal(label('https://provider.example/'), 'https://provider.example');
  assert.equal(label('HTTP://Provider.Example'), 'http://provider.example');
  assert.equal(label('http://provider.example:8080/get.php?username=x&password=y'), 'http://provider.example:8080');
  assert.equal(label('provider.example:8080/player_api.php'), 'http://provider.example:8080');
});

test('a whole link pasted as the server signs in on its own', function () {
  var login = x.loginFromParts('http://provider.example:8080/get.php?username=anna&password=s3cret&output=m3u8', '', '');
  assert.equal(login.username, 'anna');
  assert.equal(login.password, 's3cret');
  assert.equal(login.output, 'm3u8');
});

test('a sign-in needs all three', function () {
  assert.equal(x.loginFromParts('', 'a', 'b'), null);
  assert.equal(x.loginFromParts('provider.example', '', 'b'), null);
  assert.equal(x.loginFromParts('provider.example', 'a', ' '), null);
  assert.equal(x.loginFromParts('ftp://provider.example', 'a', 'b'), null);
  assert.equal(x.loginFromParts('http://', 'a', 'b'), null);
  assert.equal(x.loginFromParts('10.0.0.5:25461', ' a ', ' b ').username, 'a');
});

test("channel addresses are get.php's own; only what an address cannot carry is encoded", function () {
  var login = x.loginFromParts('provider.example:8080', 'anna', 's3cret');
  assert.equal(x.liveUrl(login, '1234', 'ts'), 'http://provider.example:8080/live/anna/s3cret/1234.ts');
  assert.equal(x.liveUrl(login, '1234', 'm3u8'), 'http://provider.example:8080/live/anna/s3cret/1234.m3u8');
  var odd = x.loginFromParts('p.example', 'an na', 'p@ss/w#rd');
  assert.equal(x.liveUrl(odd, '5', 'ts'), 'http://p.example/live/an%20na/p@ss%2Fw%23rd/5.ts');
  var again = x.loginFromLink(x.linkOf(odd));
  assert.equal(again.username, 'an na');
  assert.equal(again.password, 'p@ss/w#rd');
  assert.equal(x.apiUrl(login, 'get_live_streams'), 'http://provider.example:8080/player_api.php?username=anna&password=s3cret&action=get_live_streams');
});

// ---- the panel's answers (XtreamClientTest.kt) ----

var ACTIVE = '{"user_info":{"username":"anna","password":"s3cret","message":"","auth":1,' +
  '"status":"Active","exp_date":"1893456000","is_trial":"0","active_cons":"1","created_at":"1700000000",' +
  '"max_connections":"2","allowed_output_formats":["m3u8","ts","rtmp"]},' +
  '"server_info":{"url":"provider.example","port":"8080","https_port":"8443","server_protocol":"http",' +
  '"rtmp_port":"8880","timezone":"UTC","timestamp_now":1764000000,"time_now":"2025-11-24 16:00:00"}}';
var EXPIRED = ACTIVE.replace('"Active"', '"Expired"').replace('"exp_date":"1893456000"', '"exp_date":"1700000000"');
var CATEGORIES = '[{"category_id":"1","category_name":"UK","parent_id":0},{"category_id":"2","category_name":"Sports","parent_id":0}]';
var STREAMS = '[' + [
  '{"num":2,"name":"Sport 1, HD","stream_type":"live","stream_id":"102","stream_icon":"","epg_channel_id":null,"is_adult":"0","category_id":"2","category_ids":[2]}',
  '{"num":1,"name":"BBC One HD","stream_type":"live","stream_id":101,"stream_icon":"http://logos.example/bbc1.png","epg_channel_id":"bbc1.uk","is_adult":0,"category_id":"1"}',
  '{"num":"3","name":"Sport 1, SD","stream_type":"live","stream_id":103.0,"stream_icon":null,"epg_channel_id":"","is_adult":"0","category_id":2}',
  '{"num":6,"name":"Adults only","stream_type":"live","stream_id":107,"is_adult":"1","category_id":"2"}',
  '{"num":4,"name":"News 24","stream_type":"live","stream_id":104,"stream_icon":"http://logos.example/news.png","epg_channel_id":"news.uk","is_adult":"0","category_id":null,"category_ids":[1]}',
  '{"num":5,"name":"  News 24 SD  ","stream_type":"live","stream_id":105,"stream_icon":"http://logos.example/news.png","epg_channel_id":"news.uk","is_adult":"0","category_id":"1"}',
  '{"num":7,"name":"","stream_type":"live","stream_id":106,"is_adult":"0"}'
].join(',') + ']';

var LOGIN = x.loginFromParts('http://127.0.0.1:9999', 'anna', 's3cret');

test('reads the account however the panel writes its numbers', function () {
  var a = x.readSignIn(200, ACTIVE, NOW).account;
  assert.equal(a.status, 'Active');
  assert.equal(a.expiresAtMs, 1893456000000);
  assert.equal(a.trial, false);
  assert.equal(a.activeConnections, 1);
  assert.equal(a.maxConnections, 2);
  assert.deepEqual(a.outputs, ['m3u8', 'ts', 'rtmp']);
  var other = x.readSignIn(200, '{"user_info":{"auth":"1","status":"Active","exp_date":null,"is_trial":1,"active_cons":0,' +
    '"max_connections":"0","allowed_output_formats":null},"server_info":{}}', NOW).account;
  assert.equal(other.expiresAtMs, null);
  assert.equal(other.trial, true);
  assert.equal(other.activeConnections, 0);
  assert.equal(other.maxConnections, null, '0 is no limit');
  assert.deepEqual(other.outputs, []);
});

test('a wrong password is said so; an ended or stopped account is refused', function () {
  assert.deepEqual(x.readSignIn(200, '{"user_info":{"auth":0}}', NOW), { kind: 'refused', problem: { kind: 'wrong-login' } });
  assert.deepEqual(x.readSignIn(200, EXPIRED, NOW), { kind: 'refused', problem: { kind: 'ended', endedAtMs: 1700000000000 } });
  assert.deepEqual(x.readSignIn(200, ACTIVE.replace('"Active"', '"Banned"'), NOW), { kind: 'refused', problem: { kind: 'stopped', status: 'Banned' } });
  assert.deepEqual(x.readSignIn(200, ACTIVE.replace('"Active"', '"Disabled"'), NOW), { kind: 'refused', problem: { kind: 'stopped', status: 'Disabled' } });
});

test('an end date still to come is not given as the day it ended', function () {
  var later = ACTIVE.replace('"Active"', '"Expired"');
  assert.deepEqual(x.readSignIn(200, later, NOW), { kind: 'refused', problem: { kind: 'ended', endedAtMs: null } });
});

test('a server without the player interface is told apart', function () {
  assert.deepEqual(x.readSignIn(404, 'Not found', NOW), { kind: 'no-interface', reason: 'HTTP 404', httpCode: 404 });
  assert.equal(x.readSignIn(200, '<html>panel</html>', NOW).kind, 'no-interface');
  assert.equal(x.readSignIn(200, '{"error":"x"}', NOW).kind, 'no-interface');
});

test('a byte order mark before the JSON is skipped', function () {
  assert.equal(x.readSignIn(200, '﻿' + ACTIVE, NOW).kind, 'accepted');
  assert.equal(x.readLiveChannels(200, '﻿' + CATEGORIES, 200, '﻿' + STREAMS, LOGIN, 'ts').entries.length, 6);
});

test("channels are in the panel's order without adult ones", function () {
  var live = x.readLiveChannels(200, CATEGORIES, 200, STREAMS, LOGIN, 'm3u8');
  var base = 'http://127.0.0.1:9999';
  assert.equal(live.listed, 7);
  assert.deepEqual(live.entries.map(function (e) { return e.name; }),
    ['BBC One HD', 'Sport 1, HD', 'Sport 1, SD', 'News 24', 'News 24 SD', base + '/live/anna/s3cret/106.m3u8']);
  assert.equal(live.entries[0].url, base + '/live/anna/s3cret/101.m3u8');
  assert.equal(live.entries[1].idName, 'HD');
  assert.equal(live.entries[0].tvgId, 'bbc1.uk');
});

test('categories may come as an object; a channel may name its category in a list or not at all', function () {
  var asObject = '{"a":{"category_id":1,"category_name":"UK"},"b":{"category_id":"2","category_name":"Sports"}}';
  var live = x.readLiveChannels(200, asObject, 200, STREAMS, LOGIN, 'ts');
  assert.deepEqual(live.entries.map(function (e) { return e.group; }), ['UK', 'Sports', 'Sports', 'UK', 'UK', null]);
});

test('a channel list that is not JSON is no interface', function () {
  assert.equal(x.readLiveChannels(200, CATEGORIES, 200, '<html>', LOGIN, 'ts').kind, 'no-interface');
  assert.equal(x.readLiveChannels(200, CATEGORIES, 200, '{"0":{}}', LOGIN, 'ts').kind, 'no-interface');
  assert.deepEqual(x.readLiveChannels(200, CATEGORIES, 500, '', LOGIN, 'ts'), { kind: 'no-interface', reason: 'HTTP 500', httpCode: 500 });
});

test('picks a format the account may use', function () {
  assert.equal(x.streamExtension(null, []), 'ts');
  assert.equal(x.streamExtension('m3u8', []), 'm3u8');
  assert.equal(x.streamExtension('m3u8', ['m3u8', 'ts']), 'm3u8');
  assert.equal(x.streamExtension(null, ['m3u8', 'ts', 'rtmp']), 'ts');
  assert.equal(x.streamExtension('m3u8', ['ts']), 'ts');
  assert.equal(x.streamExtension('ts', ['m3u8', 'rtmp']), 'm3u8');
  assert.equal(x.streamExtension(null, ['hls']), 'm3u8');
});

test('the identity name is what follows the last comma', function () {
  assert.equal(x.idNameOf('BBC One'), null);
  assert.equal(x.idNameOf('Sport 1, HD'), 'HD');
  assert.equal(x.idNameOf('Sport 1,'), null);
});

test('films and episodes are told from channels', function () {
  assert.equal(x.isFilmOrEpisode('http://p.example/movie/anna/pw/12.mp4', 'anna'), true);
  assert.equal(x.isFilmOrEpisode('http://p.example/series/anna/pw/12.mkv', 'anna'), true);
  assert.equal(x.isFilmOrEpisode('http://p.example/live/anna/pw/12.ts', 'anna'), false);
  assert.equal(x.isFilmOrEpisode('http://cdn.example/movie/trailer.m3u8', 'anna'), false);
});

test('lenient numbers and ids', function () {
  assert.equal(x.id('007'), '7');
  assert.equal(x.id(12.0), '12');
  assert.equal(x.id('12.0'), '12');
  assert.equal(x.id('abc'), 'abc');
  assert.equal(x.num('3'), 3);
  assert.equal(x.num('2.9'), 2);
  assert.equal(x.num(true), null);
  assert.equal(x.flag('yes'), true);
  assert.equal(x.flag(0), false);
});

// ---- why a channel is refused ----

test("a refusal is explained by the account's sign-in, as Android MotionTV explains it", function () {
  function hint(body, status) { return x.refusalHint(x.readSignIn(status || 200, body, NOW)); }
  assert.equal(hint('{"user_info":{"auth":0}}'), "The provider no longer accepts this account's user name and password.");
  assert.match(hint(EXPIRED), /^The subscription ended on \d+ November 2023\. Renew it with the provider\.$/);
  assert.equal(hint(ACTIVE.replace('"Active"', '"Banned"')), 'The provider has stopped this account (it says “Banned”). Contact the provider.');
  assert.equal(hint(ACTIVE.replace('"active_cons":"1"', '"active_cons":"2"')),
    'The provider reports all 2 screens the subscription allows in use. MotionTV keeps trying.');
  assert.equal(hint(ACTIVE.replace('"max_connections":"2"', '"max_connections":"1"')),
    'The subscription allows one screen at a time, and the provider reports it in use. MotionTV keeps trying.');
  assert.equal(hint(ACTIVE),
    'The subscription is active, with a screen free. This channel alone, an outdated address, a provider fault or this network (VPN, country) may be the cause.');
  assert.equal(hint(ACTIVE.replace('"active_cons":"1",', '')),
    'The subscription is active. Another device, this channel alone, an outdated address, a provider fault or this network (VPN, country) may be the cause.');
  assert.equal(hint('{}', 500), null, 'a sign-in that says nothing more');
  assert.equal(hint('not json'), null);
});

test('the account\'s short guide (get_short_epg): base64 titles, Unix times, by start; anything else is no guide', function () {
  var login = x.loginFromLink('http://panel.example:8080/get.php?username=anna&password=secret99&type=m3u_plus&output=ts');
  assert.equal(x.shortEpgUrl(login, '101', 2), 'http://panel.example:8080/player_api.php?username=anna&password=secret99&action=get_short_epg&stream_id=101&limit=2');
  assert.equal(x.streamIdOf('http://panel.example:8080/live/anna/secret99/101.ts'), '101');
  assert.equal(x.streamIdOf('http://panel.example:8080/live/anna/secret99/202.m3u8?token=1'), '202');
  assert.equal(x.streamIdOf('http://cdn.example/channel/stream.m3u8'), null);
  function b64(s) { return Buffer.from(s, 'utf8').toString('base64'); }
  var body = JSON.stringify({ epg_listings: [
    { title: b64('Le Journal de 20h'), start_timestamp: '1773345600', stop_timestamp: '1773347400', description: b64('…') },
    { title: b64('Météo  &amp;eacute;'), start_timestamp: '1773343800', stop_timestamp: '1773345600' },
    { title: b64(''), start_timestamp: '1773347400', stop_timestamp: '1773351000' },
    { title: b64('Backwards'), start_timestamp: '1773351000', stop_timestamp: '1773347400' }
  ] });
  assert.deepEqual(x.readShortEpg(200, body), [
    { s: 1773343800000, e: 1773345600000, t: 'Météo é' },
    { s: 1773345600000, e: 1773347400000, t: 'Le Journal de 20h' }
  ]);
  assert.deepEqual(x.readShortEpg(200, '{"epg_listings":[]}'), []);
  assert.equal(x.readShortEpg(200, '{"user_info":{"auth":0}}'), null);
  assert.equal(x.readShortEpg(200, '<html>'), null);
  assert.equal(x.readShortEpg(404, body), null);
});
