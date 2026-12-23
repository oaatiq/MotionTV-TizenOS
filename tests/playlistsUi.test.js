// Settings › Playlists as Android MotionTV's on a TV (PlaylistsUi.kt; AdminScreen.kt AddByTypingSection,
// SignInSection, PlaylistSection; AppViewModel addTypedPlaylist, addSignIn, usePlaylist, refreshNow):
// docs/parity/02 IPTV-02, IPTV-05..08, IPTV-16, SET-01..03, and journeys J-02, J-03, J-16.
'use strict';
var test = require('node:test');
var assert = require('node:assert/strict');
var page = require('./fakePage');
var xhr = require('./fakeXhr');

page.fake(true);
global.document.getElementById = function () { return null; };
var screen = require('../build/app/screen');
var shellModule = require('../build/app/shell');
var settings = require('../build/app/settings');
var store = require('../build/app/playlists');
var flows = require('../build/app/playlistFlows');
var progress = require('../build/app/watchProgress');
page.fake(false);

var M3U_A = '#EXTM3U\n#EXTINF:-1 tvg-id="one" group-title="News",News One\nhttp://media.a/1.ts\n' +
  '#EXTINF:-1 group-title="Sport",Sport Two\nhttp://media.a/2.ts\n#EXTINF:-1,Film Three\nhttp://media.a/3.ts\n';
var M3U_B = '#EXTM3U\n#EXTINF:-1,Bee One\nhttp://media.b/1.ts\n#EXTINF:-1,Bee Two\nhttp://media.b/2.ts\n';
var LINK_A = 'http://provider-a.example/list.m3u';
var LINK_B = 'http://www.provider-b.example/list.m3u';

function answers(extra) {
  var table = {};
  table[LINK_A] = { status: 200, body: M3U_A };
  table[LINK_B] = { status: 200, body: M3U_B };
  table['http://gone.example/list.m3u'] = { status: 404, body: '' };
  for (var k in extra || {}) table[k] = extra[k];
  return table;
}

function setup(extra) {
  page.reset();
  delete page.storage['motiontv.playlists'];
  settings.update({ source: 'm3u', m3uUrl: '', xtreamServer: '', xtreamUser: '', xtreamPassword: '', lastChannelKey: '' });
  store.reloadForTests();
  store.migrateSingleProvider();
  flows.resetForTests();
  xhr.install(answers(extra));
  global.document.getElementById = function () { return null; };
  var app = { exit: function () {}, watch: function () {} };
  var view = { channel: null, status: 'idle', busy: false, busyText: '', problem: null, retry: null, notice: '', message: '', errorCode: null };
  var playback = { view: function () { return view; }, play: function () {}, stop: function () {}, entered: function () {} };
  var shell = shellModule.makeShell(app, {});
  var root = { innerHTML: '', className: '', querySelectorAll: function () { return []; } };
  screen.start(root, { playback: playback, exit: app.exit }, shell.starting);
  shell.route();
  page.advance(100);
  // A first start opens the quick setup: Settings › Playlists is its More options in Settings
  // (openSettingsFromWelcome).
  press('down');
  press('ok');
  return { shell: shell, root: root, html: function () { return root.innerHTML; } };
}

function done() {
  xhr.remove();
  global.document.getElementById = function () { return null; };
  page.fake(false);
}

function press(k) {
  var s = screen.currentScreen();
  s.key(k, 'down', false, page.clock.t, {});
  s.key(k, 'up', false, page.clock.t + 50, {});
  page.advance(100);
}

/** OK on the field that has the focus, the text typed with the TV's keyboard, then Done. */
function type(text) {
  var input = { value: text, focus: function () {}, blur: function () {}, setSelectionRange: function () {} };
  global.document.getElementById = function (id) { return id === 'edit' ? input : null; };
  press('ok');
  screen.currentScreen().key('done', 'down', false, page.clock.t, {});
  page.advance(100);
  global.document.getElementById = function () { return null; };
}

/** Lets the downloads, the reading of the playlist and what follows run on the page's clock. */
function settle(rounds) {
  var p = Promise.resolve();
  for (var i = 0; i < (rounds || 30); i++) {
    p = p.then(function () {
      page.advance(20);
      return new Promise(function (resolve) { setImmediate(resolve); });
    });
  }
  return p.then(function () { page.advance(100); });
}

/** The text of the part that has the focus. */
function focused(html) {
  var at = html.indexOf('id="mtv-focus"');
  if (at < 0) return null;
  var start = html.indexOf('>', at) + 1;
  var depth = 1;
  var re = /<(\/?)(div|span)\b[^>]*>/g;
  re.lastIndex = start;
  var m;
  while ((m = re.exec(html))) {
    depth += m[1] ? -1 : 1;
    if (depth === 0) return html.substring(start, m.index).replace(/<[^>]+>/g, '');
  }
  return null;
}

function run(body) {
  return function () {
    var s = setup();
    return Promise.resolve().then(function () { return body(s); }).then(done, function (e) { done(); throw e; });
  };
}

test('first run: Welcome, what the provider gave, and the demo channels; a way of adding has Back: Playlists', run(function (s) {
  var html = s.html();
  assert.match(html, /Welcome to MotionTV/);
  assert.match(html, /What did your provider give you\?/);
  assert.match(html, /M3U[\s\S]*A link[\s\S]*Live TV · type it with the remote[\s\S]*http:\/\/…\/list\.m3u/);
  assert.match(html, /XTREAM[\s\S]*A login[\s\S]*server · user · pass/);
  assert.match(html, /No provider yet\? Try the demo channels/);
  assert.match(html, /mtv-add-tile focus" id="mtv-focus"[\s\S]*?A link/, 'the first way has the focus');
  assert.doesNotMatch(html, /Saved playlists/);
  press('right');
  assert.match(s.html(), /mtv-add-tile accent focus" id="mtv-focus"[\s\S]*?A login/);
  press('down');
  assert.equal(focused(s.html()), 'No provider yet? Try the demo channels');
  press('up');
  press('left');
  press('ok');
  html = s.html();
  assert.match(html, /mtv-crumb">Settings&nbsp;&nbsp;›&nbsp;&nbsp;Playlists&nbsp;&nbsp;›</);
  assert.match(html, /Type a playlist link/);
  assert.match(html, /Playlist address \(M3U URL\)[\s\S]*https:\/\/provider\.example\/playlist\.m3u/);
  assert.match(html, /Back: Playlists/);
  press('back');
  assert.match(s.html(), /Welcome to MotionTV/);
  assert.match(s.html(), /Back: Settings/);
}));

test('a link typed and checked: Added, in use, and TV starts by itself after 5 s', run(function (s) {
  press('ok');
  type(LINK_A);
  assert.match(s.html(), /mtv-field-value">http:\/\/provider-a\.example\/list\.m3u</);
  press('down');
  press('down');
  assert.equal(focused(s.html()), 'Check and add');
  press('ok');
  assert.match(s.html(), /mtv-progress/);
  return settle().then(function () {
    var html = s.html();
    assert.match(html, /Added “provider-a\.example”/);
    assert.match(html, /Your channels are ready\./);
    assert.match(html, /3 channels/);
    assert.match(html, /TV starts in 5 s/);
    assert.match(html, /To stay in Settings, press Back\./);
    assert.equal(focused(html), 'Watch now');
    assert.equal(store.activePlaylist().name, 'provider-a.example');
    page.advance(4000);
    assert.equal(screen.currentScreen(), s.shell.admin);
    page.advance(1000);
    assert.equal(screen.currentScreen(), s.shell.watch, 'TV, by itself');
  });
}));

test('moving off Watch now stops TV from starting by itself', run(function (s) {
  flows.addTypedPlaylist(LINK_A, 'Family', s.shell.admin.hooks.flow);
  return settle().then(function () {
    assert.match(s.html(), /TV starts in 5 s/);
    press('up');
    var html = s.html();
    assert.doesNotMatch(html, /TV starts in/);
    assert.match(html, /In use: TV shows it when you leave Settings\./);
    page.advance(6000);
    assert.equal(screen.currentScreen(), s.shell.admin);
  });
}));

test('what is wrong with a link is said before anything is tried, and nothing is changed', run(function (s) {
  press('ok');
  press('down');
  press('down');
  press('ok');
  return settle(3).then(function () {
    assert.match(s.html(), /Not added[\s\S]*Enter the playlist link first\. Nothing was changed\./);
    press('up');
    press('up');
    type('provider.example/list.m3u');
    press('down');
    press('down');
    press('ok');
    return settle(3);
  }).then(function () {
    assert.match(s.html(), /That is not a playlist link: a playlist link starts with http:\/\/ or https:\/\/\. Nothing was changed\./);
    assert.equal(xhr.asked().length, 0, 'nothing was asked of any server');
    assert.equal(store.playlists().length, 0);
  });
}));

test('a link that does not load is not saved, and says why in the provider\'s terms', run(function (s) {
  flows.addTypedPlaylist('http://gone.example/list.m3u', '', s.shell.admin.hooks.flow);
  return settle().then(function () {
    assert.match(s.html(), /The provider has no playlist at this link\. Check that the link is complete\. Nothing was changed\./);
    assert.equal(store.playlists().length, 0);
    assert.equal(store.isConfigured(), false);
  });
}));

test('a second playlist is saved, not in use, until Use this playlist; the same link again is saved already', run(function (s) {
  var hooks = s.shell.admin.hooks.flow;
  flows.addTypedPlaylist(LINK_A, '', hooks);
  return settle().then(function () {
    press('up'); // stays in Settings
    press('back');
    press('ok'); // Playlists, from the menu
    press('right');
    press('left');
    press('ok'); // A link
    type(LINK_B);
    press('down');
    type('Bees');
    press('down');
    press('ok');
    return settle();
  }).then(function () {
    var html = s.html();
    assert.match(html, /Added “Bees”[\s\S]*Saved\. It is not in use yet\./);
    assert.match(html, /2 channels/);
    assert.doesNotMatch(html, /TV starts in/);
    assert.equal(focused(html), 'Use this playlist');
    assert.match(html, /Not now/);
    assert.match(html, /TV keeps showing “provider-a\.example” until you choose Use this playlist\./);
    assert.equal(store.activePlaylist().name, 'provider-a.example');
    press('ok');
    return settle();
  }).then(function () {
    var html = s.html();
    assert.equal(store.activePlaylist().name, 'Bees');
    assert.match(html, /Added “Bees”[\s\S]*Your channels are ready\.[\s\S]*TV starts in 5 s/);
    assert.equal(focused(html), 'Watch now', 'the focus stays on the button whose job followed the playlist');
    press('back');
    press('ok');
    flows.addTypedPlaylist(LINK_B, '', hooks);
    return settle(3);
  }).then(function () {
    assert.match(s.html(), /Already saved[\s\S]*This playlist is saved already, as “Bees”\./);
    assert.equal(store.playlists().length, 2);
  });
}));

test('Saved playlists: the one in use outlined with its channels; Use this playlist under another', run(function (s) {
  var hooks = s.shell.admin.hooks.flow;
  flows.addTypedPlaylist(LINK_A, '', hooks);
  return settle().then(function () {
    flows.addTypedPlaylist(LINK_B, '', hooks);
    return settle();
  }).then(function () {
    press('back');
    press('back');
    // TV has the channels of the playlist in use now.
    return settle();
  }).then(function () {
    s.shell.requestAdmin();
    page.advance(100);
    var html = s.html();
    assert.match(html, /Saved playlists<\/span><span class="mtv-info-value">2/, 'the menu counts them');
    press('ok');
    html = s.html();
    assert.match(html, /Saved playlists/);
    assert.match(html, /mtv-pl-saved in-use[\s\S]*?provider-a\.example[\s\S]*?IN USE[\s\S]*?M3U link · 3 channels · updated today \d\d:\d\d/);
    assert.match(html, /provider-b\.example[\s\S]*?Not in use[\s\S]*?Use this playlist/);
    assert.match(html, /Use this playlist puts it on TV\. Choose a playlist to refresh it, rename it, change it or delete it\. TV shows one playlist at a time\./);
    press('down');
    assert.match(focused(s.html()), /provider-a\.example/);
    press('down');
    press('down');
    assert.equal(focused(s.html()), 'Use this playlist');
    press('ok');
    assert.match(s.html(), /Loading the channels…/);
    return settle();
  }).then(function () {
    var html = s.html();
    assert.equal(store.activePlaylist().name, 'provider-b.example');
    assert.match(html, /Now using “provider-b\.example”[\s\S]*Your channels are ready\./);
    assert.equal(focused(html), 'Watch now');
    page.advance(5000);
    assert.equal(screen.currentScreen(), s.shell.watch);
  });
}));

test('a playlist that will not load is not put in use: "Still using" the one before', run(function (s) {
  var hooks = s.shell.admin.hooks.flow;
  flows.addTypedPlaylist(LINK_A, '', hooks);
  return settle().then(function () {
    flows.addTypedPlaylist(LINK_B, '', hooks);
    return settle();
  }).then(function () {
    xhr.install(answers((function () { var t = {}; t[LINK_B] = { status: 500, body: '' }; return t; })()));
    var b = store.playlists()[1];
    flows.usePlaylist(b.id, hooks);
    return settle();
  }).then(function () {
    assert.equal(store.activePlaylist().name, 'provider-a.example');
    assert.equal(flows.flowState().lastRefreshMessage,
      'The provider\'s server did not send the playlist (error 500). Try again later. Still using “provider-a.example”.');
  });
}));

test('a playlist\'s own screen: Refresh now keeps its numbers; Rename; Delete asks twice; the one in use is kept', run(function (s) {
  var hooks = s.shell.admin.hooks.flow;
  flows.addTypedPlaylist(LINK_A, '', hooks);
  return settle().then(function () {
    flows.addTypedPlaylist(LINK_B, '', hooks);
    return settle();
  }).then(function () {
    press('back');
    press('ok');
    press('down'); // the playlist in use
    press('ok');
    var html = s.html();
    assert.match(html, /mtv-section-title">provider-a\.example</);
    assert.match(html, /In use: TV shows this playlist's/);
    assert.match(html, /To delete this playlist, first choose Use this playlist on another one\./);
    assert.equal(focused(html), 'Refresh now');
    press('ok');
    return settle();
  }).then(function () {
    assert.match(s.html(), /Loaded 3 channels\./);
    press('right');
    assert.equal(focused(s.html()), 'Rename');
    press('ok');
    assert.match(s.html(), /Save name/);
    type('Family');
    press('down');
    assert.equal(focused(s.html()), 'Save name');
    press('ok');
    assert.equal(store.activePlaylist().name, 'Family');
    assert.equal(focused(s.html()), 'Rename', 'back on its button');
    press('back');
    assert.match(s.html(), /Family/);
    press('down');
    press('down');
    assert.match(focused(s.html()), /provider-b\.example/);
    press('ok');
    var html = s.html();
    assert.match(html, /Saved\. Not in use: TV shows “Family”\./);
    assert.match(html, /Programme guide: the one the playlist names, if it names one\./);
    for (var i = 0; i < 6; i++) press('down');
    assert.equal(focused(s.html()), 'Delete this playlist');
    press('ok');
    assert.equal(focused(s.html()), 'Press again to delete “provider-b.example”');
    press('ok');
    assert.equal(store.playlists().length, 1);
    assert.match(s.html(), /Deleted “provider-b\.example”\./);
  });
}));

test('a login: what is missing is said; one that signs in is added; a wrong one says so', run(function (s) {
  var api = 'http://panel.example:8080/player_api.php?username=anna&password=secret99';
  var extra = {};
  extra[api] = { status: 200, body: JSON.stringify({ user_info: { auth: 1, status: 'Active', exp_date: null, max_connections: '1', active_cons: '0' }, server_info: {} }) };
  extra[api + '&action=get_live_categories'] = { status: 200, body: JSON.stringify([{ category_id: '1', category_name: 'News' }]) };
  extra[api + '&action=get_live_streams'] = {
    status: 200,
    body: JSON.stringify([{ name: 'News 24', stream_id: 11, category_id: '1' }, { name: 'Sport 1', stream_id: 12, category_id: '1' }])
  };
  xhr.install(answers(extra));
  press('right');
  press('ok');
  var html = s.html();
  assert.match(html, /Provider login/);
  assert.match(html, /XTREAM CODES/);
  assert.match(html, /The server address, user name and password your provider gave you for apps\./);
  assert.match(html, /Server address[\s\S]*http:\/\/provider\.example:8080[\s\S]*User name[\s\S]*Password[\s\S]*Show the password[\s\S]*OFF/);
  type('panel.example:8080');
  press('down');
  type('anna');
  for (var i = 0; i < 4; i++) press('down');
  assert.equal(focused(s.html()), 'Sign in and add');
  press('ok');
  assert.match(s.html(), /Not added[\s\S]*Enter the user name and password your provider gave you\. Nothing was changed\./);
  press('up');
  press('up');
  press('up');
  type('secret99');
  assert.match(s.html(), /mtv-field-value">••••••••</, 'the password shows as dots');
  press('down');
  press('ok');
  assert.match(s.html(), /Show the password[\s\S]*ON/);
  assert.match(s.html(), /mtv-field-value">secret99</);
  press('down');
  press('down');
  press('ok');
  assert.match(s.html(), /Signing in…/);
  return settle().then(function () {
    var html = s.html();
    assert.match(html, /Added “panel\.example”[\s\S]*2 channels/);
    var p = store.activePlaylist();
    assert.equal(store.isAccountLink(p.url, p.type), true);
    assert.ok(p.account, 'what the provider said of the account is kept with it');
    assert.equal(p.account.problem, null);
    flows.addSignIn('panel.example:8080', 'anna', 'other', '', s.shell.admin.hooks.flow);
    return settle(3);
  }).then(function () {
    assert.match(s.html(), /Already saved[\s\S]*as “panel\.example”/, 'the same account with another password is saved already');
  });
}));

test('a playlist given another provider\'s account: what was watched of its films goes; a new account there, or the provider moved, keeps it', run(function (s) {
  // Any panel, any account: the check of a new sign-in.
  xhr.install(function (url) {
    if (url.indexOf('player_api.php') < 0) return { status: 404, body: '' };
    if (url.indexOf('get_live_categories') >= 0) return { status: 200, body: JSON.stringify([{ category_id: '1', category_name: 'News' }]) };
    if (url.indexOf('get_live_streams') >= 0) return { status: 200, body: JSON.stringify([{ name: 'News 24', stream_id: 11, category_id: '1' }]) };
    return { status: 200, body: JSON.stringify({ user_info: { auth: 1, status: 'Active', exp_date: null, max_connections: '1', active_cons: '0' }, server_info: {} }) };
  });
  var hooks = s.shell.admin.hooks.flow;
  var id = null;
  var watched = function () { return progress.watched().map(function (e) { return e.playlistId + ' ' + e.id; }); };
  var film = function (playlistId) {
    return {
      playlistId: playlistId, kind: 'movie', id: '123', title: 'Heat', posterUrl: null, extension: 'mkv', seriesId: null, season: null, episode: null,
      episodeTitle: null, positionMs: 600000, durationMs: 6000000, updatedAtMs: 1
    };
  };
  var change = function (server, user, pass) {
    assert.equal(flows.editSignIn(id, server, user, pass, hooks), true);
    return settle();
  };
  delete page.storage['motiontv.watched'];
  progress.reloadForTests();
  flows.addSignIn('one.example', 'anna', 'secret11', '', hooks);
  return settle().then(function () {
    id = store.activePlaylist().id;
    progress.record(film(id));
    progress.record(film('another'));
    return change('one.example', 'annie', 'secret22');
  }).then(function () {
    assert.deepEqual(watched(), [id + ' 123', 'another 123'], 'a new account with the same provider');
    return change('moved.example', 'annie', 'secret22');
  }).then(function () {
    assert.deepEqual(watched(), [id + ' 123', 'another 123'], 'the same account at the provider\'s new address');
    return change('two.example', 'bob', 'other333');
  }).then(function () {
    assert.match(store.activePlaylist().url, /two\.example/);
    assert.deepEqual(watched(), ['another 123'], 'film 123 is another one there');
  });
}));
