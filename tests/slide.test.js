// A cut line of the focused channel row slides (src/app/slide.ts, Android's slidesWhenCut): after the
// row has been rested on for 1 s, three slides with 2 s between, then at rest; one row at a time.
'use strict';
var test = require('node:test');
var assert = require('node:assert/strict');

var page = require('./fakePage');
var slide = require('../build/app/slide');

/** A page that keeps the keyframes written, and a row whose lines are [width] px in a [box] px place. */
var sheets = [];
global.document.head = { appendChild: function (el) { sheets.push(el); } };
global.document.createElement = function () {
  return { parentNode: null, texts: [], appendChild: function (n) { this.texts.push(n.text); } };
};
global.document.createTextNode = function (text) { return { text: text }; };
function cssWritten() {
  return sheets.map(function (s) { return s.texts.join(''); }).join('');
}

function rootWith(sizes) {
  return {
    querySelectorAll: function () {
      return Object.keys(sizes).map(function (line) {
        return { getAttribute: function () { return line; }, scrollWidth: sizes[line][0], clientWidth: sizes[line][1] };
      });
    }
  };
}

/** A page whose measured lines ([data-slide-at]) are now in places [boxes] px wide; none waits to be measured. */
function placedIn(boxes) {
  return {
    querySelectorAll: function (selector) {
      if (selector !== '[data-slide-at]') return [];
      return Object.keys(boxes).map(function (line) {
        return { getAttribute: function () { return line; }, scrollWidth: 0, clientWidth: boxes[line] };
      });
    }
  };
}

function start() {
  page.reset();
  slide.resetForTests();
  var drawn = { n: 0 };
  slide.onChange(function () { drawn.n++; });
  return drawn;
}

var NAME = '|FR| DISNEYPLUS EVENTS 07 : PSG - Marseille 21:00';

test('a row passed over keeps its "…": nothing slides until it has been rested on for a second', function () {
  var drawn = start();
  slide.focusRow('All\nc1', page.clock.t);
  var html = slide.lineHtml('name', NAME, 'mtv-cname', page.clock.t);
  assert.equal(html, '<span class="mtv-cname" dir="auto">' + NAME + '</span>');
  page.advance(400);
  // ▼ to the next row: the wait starts again, the row before is not drawn again for it.
  slide.focusRow('All\nc2', page.clock.t);
  page.advance(999);
  assert.equal(drawn.n, 0);
  assert.doesNotMatch(slide.lineHtml('name', NAME, 'mtv-cname', page.clock.t), /data-slide|mtv-slide/);
  page.advance(1);
  assert.equal(drawn.n, 1, 'drawn again once rested on');
  assert.match(slide.lineHtml('name', NAME, 'mtv-cname', page.clock.t), /data-slide="name"/);
});

test('a line that fits does not move', function () {
  var drawn = start();
  slide.focusRow('All\nc1', page.clock.t);
  page.advance(1000);
  slide.lineHtml('name', 'TF1', 'mtv-cname one', page.clock.t);
  slide.measure(rootWith({ name: [120, 900] }));
  assert.equal(drawn.n, 1, 'not drawn again for it');
  assert.equal(slide.lineHtml('name', 'TF1', 'mtv-cname one', page.clock.t), '<span class="mtv-cname one" dir="auto" data-slide-at="name">TF1</span>');
});

test('a cut line slides three times round, 2 s between, at 40 dp a second, then rests at its beginning', function () {
  var drawn = start();
  slide.focusRow('All\nc1', page.clock.t);
  page.advance(1000);
  slide.lineHtml('name', NAME, 'mtv-cname', page.clock.t);
  // 704 px of text in a 600 px place: 800 px round with the 96 px gap, 10 s a slide at 80 px a second.
  slide.measure(rootWith({ name: [704, 600] }));
  assert.equal(drawn.n, 2, 'drawn again to slide');
  page.advance(60);
  var html = slide.lineHtml('name', NAME, 'mtv-cname', page.clock.t);
  assert.match(html, /^<span class="mtv-cname mtv-slide" dir="ltr" data-slide-at="name">/);
  assert.equal(html.split('<span class="mtv-slide-text">' + NAME + '</span>').length - 1, 2, 'the text, then its beginning again after the gap');
  assert.match(html, /<span class="mtv-slide-gap"><\/span>/);
  assert.match(html, /animation:mtv-slide-800 34000ms linear -0ms 1 both/, 'three slides of 10 s and two pauses of 2 s');
  assert.match(html, /mtv-slide-fade start" style="width:48px;[^"]*animation:mtv-slide-fade-800-48 34000ms/);
  assert.match(html, /mtv-slide-fade end" style="width:48px"/);
  assert.equal(slide.slideMs(704), 10000);
  assert.equal(slide.slidesMs(704), 34000);
  // Drawn again for some other reason, 5 s on: it carries on from where it had got to.
  page.advance(5000);
  assert.match(slide.lineHtml('name', NAME, 'mtv-cname', page.clock.t), /animation:mtv-slide-800 34000ms linear -5000ms/);
  // After the third slide: still, at its beginning, its end faded as the line is cut.
  page.advance(29000);
  html = slide.lineHtml('name', NAME, 'mtv-cname', page.clock.t);
  assert.doesNotMatch(html, /animation/);
  assert.match(html, /mtv-slide-fade end/);
  assert.doesNotMatch(html, /mtv-slide-fade start/);
  assert.equal(drawn.n, 2, 'no timers once it slides: one animation for all three');
  // The next time the row has the focus, it slides again.
  slide.focusRow('All\nc2', page.clock.t);
  slide.focusRow('All\nc1', page.clock.t);
  assert.doesNotMatch(slide.lineHtml('name', NAME, 'mtv-cname', page.clock.t), /mtv-slide/);
});

test('the keyframes: each slide 0 to −800 px, back at once, still between; the beginning fades while letters go past it', function () {
  start();
  slide.focusRow('All\nc9', page.clock.t);
  page.advance(1000);
  slide.lineHtml('name', 'A long name to slide', 'mtv-cname', page.clock.t);
  slide.measure(rootWith({ name: [704, 600] }));
  slide.lineHtml('name', 'A long name to slide', 'mtv-cname', page.clock.t);
  var css = cssWritten();
  assert.match(css, /@keyframes mtv-slide-800\{0%\{-webkit-transform:translateX\(0px\);transform:translateX\(0px\)\}29\.4118%\{[^}]*translateX\(-800px\)\}29\.4119%\{[^}]*translateX\(0px\)\}35\.2941%/);
  assert.match(css, /64\.7059%\{[^}]*translateX\(-800px\)\}/);
  assert.match(css, /70\.5882%\{[^}]*translateX\(0px\)\}100%\{[^}]*translateX\(-800px\)\}\}/);
  assert.match(css, /@-webkit-keyframes mtv-slide-800\{/);
  // 48 px of 800: 6 % of each slide's time, in and out.
  assert.match(css, /@keyframes mtv-slide-fade-800-48\{0%\{opacity:0\}0%\{opacity:0\}1\.7647%\{opacity:1\}27\.6471%\{opacity:1\}29\.4118%\{opacity:0\}/);
  // Written once.
  slide.focusRow('All\nc10', page.clock.t);
  page.advance(1000);
  slide.lineHtml('name', 'Another long name', 'mtv-cname', page.clock.t);
  slide.measure(rootWith({ name: [704, 600] }));
  slide.lineHtml('name', 'Another long name', 'mtv-cname', page.clock.t);
  assert.equal(cssWritten().split('@keyframes mtv-slide-800{').length - 1, 1);
});

test('the programme slides too, its fade at most a third of a narrow place; a new programme is measured again', function () {
  var drawn = start();
  slide.focusRow('All\nc1', page.clock.t);
  page.advance(1000);
  slide.lineHtml('name', 'TF1', 'mtv-cname', page.clock.t);
  slide.lineHtml('programme', 'Le Journal de 20 heures et la météo', 'mtv-prog-title', page.clock.t);
  slide.measure(rootWith({ name: [100, 900], programme: [300, 120] }));
  assert.equal(drawn.n, 2);
  var html = slide.lineHtml('programme', 'Le Journal de 20 heures et la météo', 'mtv-prog-title', page.clock.t);
  assert.match(html, /mtv-prog-title mtv-slide/);
  assert.match(html, /mtv-slide-fade end" style="width:40px"/, '120 px / 3');
  assert.doesNotMatch(slide.lineHtml('name', 'TF1', 'mtv-cname', page.clock.t), /mtv-slide/);
  // The next programme, on the same row: laid out again, to be measured.
  assert.match(slide.lineHtml('programme', 'Météo', 'mtv-prog-title', page.clock.t), /data-slide="programme"/);
});

test('a line written from right to left starts at the right and slides from there', function () {
  start();
  assert.equal(slide.startsRightToLeft('قناة الجزيرة الإخبارية'), true);
  assert.equal(slide.startsRightToLeft('2M مباشر'), false, 'its first letter is Latin');
  assert.equal(slide.startsRightToLeft('|AR| 123 - '), false);
  assert.equal(slide.startsRightToLeft('« 123 - العربية'), true, 'signs and digits are passed over');
  assert.equal(slide.startsRightToLeft('ערוץ 12'), true);
  assert.equal(slide.startsRightToLeft(''), false);
  var name = 'قناة الجزيرة الإخبارية مباشر';
  slide.focusRow('All\nc4', page.clock.t);
  page.advance(1000);
  slide.lineHtml('name', name, 'mtv-cname', page.clock.t);
  slide.measure(rootWith({ name: [704, 600] }));
  var html = slide.lineHtml('name', name, 'mtv-cname', page.clock.t);
  assert.match(html, /^<span class="mtv-cname mtv-slide rtl" dir="rtl" data-slide-at="name">/);
  assert.match(html, /animation:mtv-slide-r800 /);
  assert.match(cssWritten(), /@keyframes mtv-slide-r800\{0%\{[^}]*translateX\(0px\)\}29\.4118%\{[^}]*translateX\(800px\)\}/);
});

test('its place wider (More opened): measured again, and still where it fits now; narrower again: it slides afresh', function () {
  var drawn = start();
  var PROG = 'Cartoons show 1';
  slide.focusRow('Kids\nch101', page.clock.t);
  page.advance(1000);
  slide.lineHtml('programme', PROG, 'mtv-prog-title', page.clock.t);
  // In the list: 248 px of text in a 240 px place, so it slides.
  slide.measure(rootWith({ programme: [248, 240] }));
  assert.equal(drawn.n, 2);
  assert.match(slide.lineHtml('programme', PROG, 'mtv-prog-title', page.clock.t), /mtv-slide/);
  page.advance(3000);
  // The same place drawn again: nothing changes, no drawing for it.
  slide.measure(placedIn({ programme: 240 }));
  assert.equal(drawn.n, 2);
  assert.match(slide.lineHtml('programme', PROG, 'mtv-prog-title', page.clock.t), /animation:mtv-slide-344 \d+ms linear -3000ms/);
  // More opens beside the list: the row's place is 366 px; measured again, the line fits and is still.
  slide.measure(placedIn({ programme: 366 }));
  assert.equal(drawn.n, 3, 'drawn again to be measured');
  assert.match(slide.lineHtml('programme', PROG, 'mtv-prog-title', page.clock.t), /data-slide="programme"/);
  slide.measure(rootWith({ programme: [248, 366] }));
  assert.equal(drawn.n, 3);
  assert.equal(slide.lineHtml('programme', PROG, 'mtv-prog-title', page.clock.t), '<span class="mtv-prog-title" dir="auto" data-slide-at="programme">' + PROG + '</span>');
  // More closes: 240 px again, cut, so it slides from its beginning, with no second wait.
  page.advance(2000);
  slide.measure(placedIn({ programme: 240 }));
  assert.equal(drawn.n, 4);
  slide.lineHtml('programme', PROG, 'mtv-prog-title', page.clock.t);
  slide.measure(rootWith({ programme: [248, 240] }));
  assert.equal(drawn.n, 5);
  assert.match(slide.lineHtml('programme', PROG, 'mtv-prog-title', page.clock.t), /animation:mtv-slide-344 \d+ms linear -0ms/);
});

test('no row: nothing waits, nothing slides', function () {
  var drawn = start();
  slide.focusRow('All\nc1', page.clock.t);
  slide.focusRow('', page.clock.t);
  page.advance(5000);
  assert.equal(drawn.n, 0);
  assert.equal(page.pending(), 0);
  assert.doesNotMatch(slide.lineHtml('name', NAME, 'mtv-cname', page.clock.t), /data-slide|mtv-slide/);
  slide.measure(rootWith({ name: [704, 600] }));
  assert.equal(drawn.n, 0);
});
