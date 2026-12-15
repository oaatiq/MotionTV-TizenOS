// Names as Android MotionTV shows them: Android's own SharedStartTest, ShownNamesTest and
// LanguageTagsTest (split), case for case (UX-29).
'use strict';
var test = require('node:test');
var assert = require('node:assert/strict');
var n = require('../build/core/names');

function tagged(tag, rest) { return { tag: tag, rest: rest }; }
function shown(badge, text) { return { badge: badge, text: text }; }
function two(k) { return k < 10 ? '0' + k : String(k); }

var events = [];
var numbers = [];
for (var k = 1; k <= 16; k++) {
  events.push('|FR| DISNEYPLUS EVENTS ' + two(k));
  numbers.push(two(k));
}

test('SharedStart: the category\'s name goes, what tells the channels apart stays', function () {
  assert.deepEqual(n.withoutSharedStart(['|FR| DISNEYPLUS EVENTS 01', '|FR| DISNEYPLUS EVENTS 02', '|FR| DISNEYPLUS EVENTS 10'], 'FR| DISNEYPLUS EVENTS'), ['01', '02', '10']);
  assert.deepEqual(n.withoutSharedStart(['|FR| DISNEYPLUS EVENTS 01 : NBA Lakers - Celtics', '|FR| DISNEYPLUS EVENTS 02'], 'FR| DISNEYPLUS EVENTS'),
    ['01 : NBA Lakers - Celtics', '02']);
  // A word is never cut in two.
  assert.deepEqual(n.withoutSharedStart(['AR: BEIN SPORTS 1 HD', 'AR: BEIN SPORTS 10 HD', 'AR: BEIN SPORTS 2 HD'], 'ARAB| BEIN SPORTS'), ['1 HD', '10 HD', '2 HD']);
  // Only the part the heading says goes.
  assert.deepEqual(n.withoutSharedStart(['FR| BEIN SPORTS 1', 'FR| BEIN SPORTS 2', 'FR| CANAL+ SPORT'], 'FR| SPORTS'), ['BEIN SPORTS 1', 'BEIN SPORTS 2', 'CANAL+ SPORT']);
  assert.deepEqual(n.withoutSharedStart(['FR| BEIN SPORTS 1', 'FR| BEIN SPORTS 2'], 'FR| SPORTS'), ['BEIN SPORTS 1', 'BEIN SPORTS 2']);
  var tf1 = ['TF1 HD', 'TF1 Séries Films'];
  assert.equal(n.withoutSharedStart(tf1, 'FR| TNT'), tf1);
  assert.deepEqual(n.withoutSharedStart(['Séries 1', 'Séries 2'], 'FR| SERIES'), ['1', '2']);
});

test('SharedStart: no name is left empty; a title or an odd name does not stop the rest', function () {
  assert.deepEqual(n.withoutSharedStart(['FR| SPORTS', 'FR| SPORTS HD'], 'FR| SPORTS'), ['SPORTS', 'SPORTS HD']);
  assert.deepEqual(n.withoutSharedStart(['FR| EVENTS |', 'FR| EVENTS 2'], 'FR| EVENTS'), ['EVENTS |', '2']);
  var heading = 'FR| DISNEYPLUS EVENTS';
  assert.deepEqual(n.withoutSharedStart(['##### DISNEYPLUS EVENTS #####'].concat(events), heading), ['##### DISNEYPLUS EVENTS #####'].concat(numbers));
  ['FR| DISNEYPLUS EVENTS 16', '|FR| DisneyPlus Events 16', '|FR|  DISNEYPLUS EVENTS 16', '|FR|DISNEYPLUS EVENTS 16'].forEach(function (odd) {
    assert.deepEqual(n.withoutSharedStart(events.slice(0, 15).concat([odd]), heading), numbers, odd);
  });
  assert.deepEqual(n.withoutSharedStart(events.concat(['|FR| DISNEYPLUS EVENTS']), heading), numbers.concat(['EVENTS']));
  var few = ['FR| BEIN SPORTS 1', 'FR| BEIN SPORTS 2', 'BEIN SPORTS 3', 'RMC SPORT 1', 'RMC SPORT 2'];
  assert.equal(n.withoutSharedStart(few, 'FR| BEIN SPORTS'), few);
});

test('SharedStart: nothing goes without a heading, a second name, or a shared start', function () {
  var names = ['|FR| DISNEYPLUS EVENTS 01', '|FR| DISNEYPLUS EVENTS 02'];
  assert.equal(n.withoutSharedStart(names, null), names);
  assert.equal(n.withoutSharedStart(names, ' '), names);
  var one = ['|FR| DISNEYPLUS EVENTS 01'];
  assert.equal(n.withoutSharedStart(one, 'FR| DISNEYPLUS EVENTS'), one);
  var apart = ['2M Monde', 'Al Aoula', 'Medi 1 TV'];
  assert.equal(n.withoutSharedStart(apart, 'Maroc'), apart);
});

test('SharedStart: codes, brands and the names of countries', function () {
  assert.deepEqual(n.withoutSharedStart(['FR| CINE+ PREMIER HD', 'FR| CINE+ FRISSON HD', 'FR| CINE+ EMOTION', 'FR| OCS MAX'], 'FR| CINEMA'),
    ['CINE+ PREMIER HD', 'CINE+ FRISSON HD', 'CINE+ EMOTION', 'OCS MAX']);
  assert.deepEqual(n.withoutSharedStart(['MA| 2M', 'MA| AL AOULA', 'ESP: LA 1'], 'MAROC'), ['2M', 'AL AOULA', 'ESP: LA 1']);
  assert.deepEqual(n.withoutSharedStart(['ESP: LA 1', 'ESP: LA 2'], 'ESPANA'), ['LA 1', 'LA 2']);
  assert.deepEqual(n.withoutSharedStart(['CANAL+ CINEMA', 'CANAL+ SPORT'], 'FR| CANAL+'), ['CINEMA', 'SPORT']);
  assert.deepEqual(n.withoutSharedStart(['|MA| POP CHOUMICHA', '|MA| POP QURAAN MAHIR AL MUAIQLY', '|MA| POP QURAAN SAAD AL GHAMDI'], 'ARAB| MOROCCO المغرب'),
    ['POP CHOUMICHA', 'POP QURAAN MAHIR AL MUAIQLY', 'POP QURAAN SAAD AL GHAMDI']);
  assert.deepEqual(n.withoutSharedStart(['MAR: 2M', 'MAR: AL AOULA'], 'Maroc'), ['2M', 'AL AOULA']);
  assert.deepEqual(n.withoutSharedStart(['DE| ARD', 'DE| ZDF'], 'ALLEMAGNE'), ['ARD', 'ZDF']);
  assert.deepEqual(n.withoutSharedStart(['DE| ARD', 'DE| ZDF'], 'GERMAN'), ['ARD', 'ZDF']);
  var egypt = ['|MA| 2M', '|MA| AL AOULA'];
  assert.equal(n.withoutSharedStart(egypt, 'ARAB| EGYPT مصر'), egypt);
  assert.equal(n.codeSaid('ma', ['arab', 'morocco']), true);
  assert.equal(n.codeSaid('eg', ['arab', 'morocco']), false);
  assert.equal(n.codeSaid('pop', ['arab', 'morocco']), false);
  // In Arabic, as Android's locale data names Morocco.
  assert.equal(n.codeSaid('ma', n.foldedWords('المغرب')), true);
});

test('ShownNames: the provider\'s labels are found, and names that only look labelled stay whole', function () {
  assert.deepEqual(n.splitProviderTag('|MA| POP CHOUMICHA'), tagged('MA', 'POP CHOUMICHA'));
  assert.deepEqual(n.splitProviderTag('ARAB| ROTANA روتانا'), tagged('ARAB', 'ROTANA روتانا'));
  assert.deepEqual(n.splitProviderTag('FR| TF1'), tagged('FR', 'TF1'));
  assert.deepEqual(n.splitProviderTag('AR: BEIN SPORTS 1 HD'), tagged('AR', 'BEIN SPORTS 1 HD'));
  assert.deepEqual(n.splitProviderTag('|AR-4K| القدر'), tagged('AR-4K', 'القدر'));
  assert.deepEqual(n.splitProviderTag('[EN] BBC One'), tagged('EN', 'BBC One'));
  assert.deepEqual(n.splitProviderTag('Love | Death'), tagged(null, 'Love | Death'));
  assert.deepEqual(n.splitProviderTag('SPORTS | EVENTS'), tagged(null, 'SPORTS | EVENTS'));
  assert.deepEqual(n.splitProviderTag('TF1: 20H'), tagged(null, 'TF1: 20H'));
  assert.deepEqual(n.splitProviderTag('FR|'), tagged(null, 'FR|'));
  assert.deepEqual(n.splitProviderTag('2M Monde'), tagged(null, '2M Monde'));
});

test('ShownNames: the label is a badge unless the heading says it', function () {
  var all = new n.NameShower(null, false);
  assert.deepEqual(all.show('|MA| POP CHOUMICHA'), shown('MA', 'POP CHOUMICHA'));
  assert.deepEqual(all.show('2M Monde'), shown(null, '2M Monde'));
  var morocco = new n.NameShower('ARAB| MOROCCO المغرب', false);
  assert.deepEqual(morocco.show('|MA| POP CHOUMICHA'), shown(null, 'POP CHOUMICHA'));
  assert.deepEqual(morocco.show('ARAB| ROTANA'), shown(null, 'ROTANA'));
  assert.deepEqual(morocco.show('FR| TV5'), shown('FR', 'TV5'));
  assert.deepEqual(new n.NameShower('AR| SERIES', false).show('|AR-4K| القدر'), shown('4K', 'القدر'));
  assert.deepEqual(new n.NameShower('ARAB| MOROCCO', true).show('|MA| POP CHOUMICHA'), shown(null, 'Pop Choumicha'));
  assert.deepEqual(new n.NameShower('ARAB| MOROCCO', false).show('|MA| POP CHOUMICHA'), shown(null, 'POP CHOUMICHA'));
});

test('ShownNames: capitals tidied, initials, codes and brands kept', function () {
  [['POP MASRAHIYAT TELEMAROC', 'Pop Masrahiyat Telemaroc'], ['POP QURAAN MAHIR AL MUAIQLY', 'Pop Quraan Mahir Al Muaiqly'],
    ['ROTANA روتانا', 'Rotana روتانا'], ['MOROCCO المغرب', 'Morocco المغرب'], ['SÉRIES FILMS', 'Séries Films'],
    ['L\'EQUIPE', 'L\'Equipe'], ['AL-AOULA INTER', 'Al-Aoula Inter'],
    ['MBC DRAMA HD', 'MBC Drama HD'], ['BEIN SPORTS 1 FHD', 'beIN Sports 1 FHD'], ['TF1 SÉRIES FILMS', 'TF1 Séries Films'],
    ['HBO MAX FAMILY USA', 'HBO Max Family USA'], ['CANAL+ SPORT 4K', 'Canal+ Sport 4K'], ['2M MONDE', '2M Monde'],
    ['beIN SPORTS 1', 'beIN SPORTS 1'], ['TF1 Séries Films', 'TF1 Séries Films'], ['MBC 1', 'MBC 1'], ['POP', 'POP'],
    ['الجزيرة', 'الجزيرة'], ['РОССИЯ 1', 'РОССИЯ 1']].forEach(function (c) {
    assert.equal(n.tidyCapitals(c[0]), c[1], c[0]);
  });
});

test('LanguageTags: the labels films\' and series\' names start with', function () {
  assert.deepEqual(n.splitLanguageTag('|MULTI| Girls Incarcerated'), tagged('MULTI', 'Girls Incarcerated'));
  assert.deepEqual(n.splitLanguageTag('|FR| Chespirito : sans le vouloir - 4K'), tagged('FR', 'Chespirito : sans le vouloir - 4K'));
  assert.deepEqual(n.splitLanguageTag('|AR-4K| القدر'), tagged('AR-4K', 'القدر'));
  assert.deepEqual(n.splitLanguageTag('[EN] The Office'), tagged('EN', 'The Office'));
  assert.deepEqual(n.splitLanguageTag('|AR| TURKISH SERIES مسلسلات تركية'), tagged('AR', 'TURKISH SERIES مسلسلات تركية'));
  assert.deepEqual(n.splitLanguageTag('  | FR |Lupin '), tagged('FR', 'Lupin'));
  assert.deepEqual(n.splitLanguageTag('RAMADANK SHOWS 2026'), tagged(null, 'RAMADANK SHOWS 2026'));
  assert.deepEqual(n.splitLanguageTag('Love | Death'), tagged(null, 'Love | Death'));
  assert.deepEqual(n.splitLanguageTag('|FR|'), tagged(null, '|FR|'));
  assert.deepEqual(n.splitLanguageTag('|2024| Best of'), tagged(null, '|2024| Best of'));
});
