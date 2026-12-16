// Preferences › Text size on TV (Theme.kt ScaledText, LocalTextScale): 100, 125 or 150 % on TV and the
// start-up screen, for Viewers who see poorly; Settings and the quick setup keep their sizes. As on
// Android, everything in sp grows (text, and the heights made of lines of text), by Compose's tables
// rather than by the percentage (spToDp: large text grows less), and sizes in dp stay as they are,
// but for the widths Android grows with the text by the percentage itself: the channel list's rail, categories and
// panel (ChannelListOverlay), the mark and number of a row, the banner's Now and Next labels, the
// search field's magnifier.
//
// Chromium 47 has no CSS variables: the sizes of app.css are read once from its rules, and a style
// sheet of the same rules at the size chosen is written under a class (ts125, ts150) that the screens
// that scale put on #root (screen.ts).

import { textSizePercent } from './playlists';

/** The channel list at a text size, in px at 1920 × 1080 (2 px per dp). */
export interface ListLayout {
  scale: number;
  /** The panel, from the left edge of the screen; at 150 % it reaches the right edge. */
  panel: number;
  /** Inside the overscan: the header, the columns and the hint strip. */
  content: number;
  rail: number;
  categories: number;
  channels: number;
  /** More, where the rail and the categories were. */
  more: number;
  /** The columns: from the top of the screen, and their height. */
  bodyTop: number;
  bodyHeight: number;
  /** The categories under the search field. */
  categoriesHeight: number;
  /**
   * What the connection badge takes from the columns while it shows (ChannelListOverlay: 12 dp, the
   * badge with 12 dp above and below a line of 22 sp or its 32 dp icon; the 16 dp under it were there).
   */
  badge: number;
  header: number;
  mark: number;
  number: number;
  /** A channel row: on two lines; on one, with a logo and without. */
  twoLines: number;
  /**
   * A row on two lines with no programme line, as every row is while no guide has been read
   * (ChannelRow draws the second line only for a programme): the same but from 150 %.
   */
  twoLinesBare: number;
  logoRow: number;
  plainRow: number;
  categoryRow: number;
  bannerLabel: number;
  searchIcon: number;
}

var OVERSCAN_X = 96;
var OVERSCAN_Y = 54;
var SCREEN_W = 1920;
var SCREEN_H = 1080;

function px(n: number, s: number): number {
  return Math.round(n * s);
}

// ---- Android's sp at a text size ----
// FluxTV's ScaledText multiplies the font scale (Density(density, fontScale × scale)), and Compose
// (1.7.3, FontScaleConverterFactory: on every Android version, from a scale of 1.03 on) does not turn
// an sp into scale × sp but reads it from tables, so that large text grows less than small: at 125 %,
// 20 sp is 23, 22 sp 24.5, 30 sp and up stay as they are (below 100 sp). Font sizes and line heights in
// sp both go through it; sizes in dp grow by the scale itself. Measured on the phase E references.
var SP_POINTS = [8, 10, 12, 14, 18, 20, 24, 30, 100];
var SP_TABLES: [number, number[]][] = [
  [1.15, [9.2, 11.5, 13.8, 16.4, 19.8, 21.8, 25.2, 30, 100]],
  [1.3, [10.4, 13, 15.6, 18.8, 21.6, 23.6, 26.4, 30, 100]],
  [1.5, [12, 15, 18, 22, 24, 26, 28, 30, 100]],
  [1.8, [14.4, 18, 21.6, 24.4, 27.6, 30.8, 32.8, 34.8, 100]],
  [2, [16, 20, 24, 26, 30, 34, 36, 38, 100]]
];

/** FontScaleConverterTable.lookupAndInterpolate: between two points in a line; past the last, its ratio. */
function lookUp(sp: number, from: number[], to: number[]): number {
  for (var i = 0; i < from.length; i++) {
    if (sp === from[i]) return to[i];
    if (sp < from[i]) {
      var s0 = i ? from[i - 1] : 0;
      var d0 = i ? to[i - 1] : 0;
      return d0 + (to[i] - d0) * (sp - s0) / (from[i] - s0);
    }
  }
  return sp * to[to.length - 1] / from[from.length - 1];
}

/** The dp an [sp] is at the font scale [scale] (FontScaleConverterFactory.forScale, convertSpToDp). */
export function spToDp(sp: number, scale: number): number {
  if (scale < 1.03) return sp * scale;
  var lower = -1;
  for (var i = 0; i < SP_TABLES.length; i++) {
    if (Math.abs(SP_TABLES[i][0] - scale) < 0.005) return lookUp(sp, SP_POINTS, SP_TABLES[i][1]);
    if (SP_TABLES[i][0] < scale) lower = i;
  }
  // Past the last table: the scale itself. Before the first: from 1 ×.
  if (lower === SP_TABLES.length - 1) return sp * scale;
  var startScale = lower < 0 ? 1 : SP_TABLES[lower][0];
  var start = lower < 0 ? SP_POINTS : SP_TABLES[lower][1];
  var end = SP_TABLES[lower + 1];
  var t = Math.min(1, Math.max(0, (scale - startScale) / (end[0] - startScale)));
  var mixed: number[] = [];
  for (var k = 0; k < SP_POINTS.length; k++) {
    var a = lookUp(SP_POINTS[k], SP_POINTS, start);
    mixed.push(a + (lookUp(SP_POINTS[k], SP_POINTS, end[1]) - a) * t);
  }
  return lookUp(sp, SP_POINTS, mixed);
}

/** The px at [s] of a size in sp that is [px100] px at 100 % (2 px per dp), to 1/100 px. */
export function spPx(px100: number, s: number): number {
  return Math.round(spToDp(px100 / 2, s) * 2 * 100) / 100;
}

/**
 * The height of one line of Roboto at [fontPx] (hhea 1900 and 500 per 2048, each rounded, as Android
 * and Chromium round them): what a line of text of that size takes, its line height trimmed (52 px at 44).
 */
export function robotoLine(fontPx: number): number {
  return Math.round(fontPx * 1900 / 2048) + Math.round(fontPx * 500 / 2048);
}

/**
 * The height of a line of [fontPx] text with a symbol of Noto Sans Symbols in it (hhea 2189 and 600
 * per 2048), each rounded as Android and Chromium round them: 55 px at 40 px.
 */
export function symbolLine(fontPx: number): number {
  return Math.round(fontPx * 2189 / 2048) + Math.round(fontPx * 600 / 2048);
}

/** The list's sizes at [percent] (ChannelListOverlay, ChannelRow, CategoryRow at 2 px per dp). */
export function layoutFor(percent: number): ListLayout {
  var s = percent / 100;
  // panelWidth = 750 dp + 320 dp × (s − 1) + rail 80 dp × s + gap 14 dp; it gives way at the screen's edge.
  var panel = Math.min(SCREEN_W, Math.round((750 + 320 * (s - 1) + 80 * s + 14) * 2));
  var content = panel - 2 * OVERSCAN_X;
  var rail = px(160, s);
  var categories = Math.round((250 + 120 * (s - 1)) * 2);
  // Rail, 14 dp, categories, then the divider: 14 dp, 2 dp, 14 dp.
  var channels = content - rail - 28 - categories - 60;
  // The header's line: the title (30 sp), how many channels (20 sp), the clock (34 sp).
  var header = Math.max(robotoLine(spPx(68, s)), robotoLine(spPx(60, s)), robotoLine(spPx(40, s)));
  var bodyTop = OVERSCAN_Y + header + 32;
  // The hint strip: 8 dp, a line of 1 dp, 8 dp, one line of 20 sp text. Each hint has a ▶ ◀ ▲ or ▼,
  // from Noto Sans Symbols, whose ascent and descent the line grows to on Android (and in Chromium).
  var foot = 34 + symbolLine(spPx(40, s));
  var bodyHeight = SCREEN_H - OVERSCAN_Y - foot - bodyTop;
  // ChannelRow on two lines: at least the line heights of 27 sp and 23 sp and 2 dp between, or the
  // logo (44 dp) and its bar (5 dp, 4 dp), with 9 dp above and below (heightIn min, rounded to px);
  // more when its lines of 22 sp and 18 sp, each as tall as its font, take more (from 150 %).
  var least = Math.round(2 * (Math.max(spToDp(27, s) + spToDp(23, s) + 2, 53) + 18));
  var twoLines = Math.max(least, robotoLine(spPx(44, s)) + 4 + robotoLine(spPx(36, s)) + 36);
  var name = robotoLine(spPx(44, s));
  // With no programme: the name alone between the same 9 dp, or the least.
  var twoLinesBare = Math.max(least, name + 36);
  return {
    scale: s,
    panel: panel,
    content: content,
    rail: rail,
    categories: categories,
    channels: channels,
    more: rail + 28 + categories,
    bodyTop: bodyTop,
    bodyHeight: bodyHeight,
    categoriesHeight: bodyHeight - 96 - 20,
    badge: 24 + 48 + Math.max(64, name),
    header: header,
    mark: px(32, s),
    number: px(116, s),
    twoLines: twoLines,
    twoLinesBare: twoLinesBare,
    logoRow: Math.max(name, 88) + 48,
    plainRow: name + 48,
    categoryRow: robotoLine(spPx(40, s)) + 48,
    bannerLabel: px(144, s),
    searchIcon: px(48, s)
  };
}

var kept: ListLayout | null = null;

/** The list's sizes at the text size chosen now. */
export function listLayout(): ListLayout {
  var percent = textSizePercent();
  if (!kept || kept.scale !== percent / 100) kept = layoutFor(percent);
  return kept;
}

/** The class #root takes on a screen whose text follows Text size on TV: '' at 100 %. */
export function scaleClass(): string {
  var percent = textSizePercent();
  if (percent === 100) return '';
  writeStyle(percent);
  return 'ts' + percent;
}

/**
 * Heights made of lines of text, [lines] of [lineHeight] px at 100 %: they grow by whole lines, so a
 * text cut after its lines stays cut there.
 */
var TEXT_HEIGHTS: [string, string, number, number][] = [
  ['.mtv-now-title', 'height', 3, 62],
  ['.mtv-gap-heading', 'height', 2, 52],
  ['.mtv-gap-line', 'height', 3, 46],
  ['.mtv-next', 'height', 2, 46],
  ['.mtv-more-name-box', 'height', 2, 70],
  ['.mtv-more-name', 'max-height', 2, 70]
];

var written = 0;

function writeStyle(percent: number): void {
  if (written === percent || typeof document === 'undefined' || !document.styleSheets) return;
  var s = percent / 100;
  var scope = '.ts' + percent + ' ';
  var css: string[] = [];
  // Every size of text in app.css, and its line height.
  var sheets = document.styleSheets;
  for (var i = 0; i < sheets.length; i++) {
    var sheet = sheets[i] as CSSStyleSheet;
    if ((sheet.ownerNode as HTMLElement | null) && (sheet.ownerNode as HTMLElement).id === 'mtv-text-scale') continue;
    var rules: CSSRuleList | null = null;
    try { rules = sheet.cssRules; } catch (e) { rules = null; }
    if (!rules) continue;
    for (var r = 0; r < rules.length; r++) {
      var rule = rules[r] as CSSStyleRule;
      if (rule.type !== 1 || !rule.style) continue;
      var parts: string[] = [];
      var size = /^([\d.]+)px$/.exec(rule.style.fontSize || '');
      if (size) parts.push('font-size:' + spPx(parseFloat(size[1]), s) + 'px');
      var line = /^([\d.]+)px$/.exec(rule.style.lineHeight || '');
      if (line) parts.push('line-height:' + spPx(parseFloat(line[1]), s) + 'px');
      if (!parts.length) continue;
      var selectors = rule.selectorText.split(',');
      var scoped: string[] = [];
      for (var k = 0; k < selectors.length; k++) {
        var one = selectors[k].replace(/^\s+|\s+$/g, '');
        if (one && !/^(html|body|#root)\b/.test(one)) scoped.push(scope + one);
      }
      if (scoped.length) css.push(scoped.join(',') + '{' + parts.join(';') + '}');
    }
  }
  for (var h = 0; h < TEXT_HEIGHTS.length; h++) {
    var t = TEXT_HEIGHTS[h];
    css.push(scope + t[0] + '{' + t[1] + ':' + Math.round(t[2] * spPx(t[3], s)) + 'px}');
  }
  var L = layoutFor(percent);
  css.push(
    scope + '.mtv-list{width:' + L.panel + 'px}',
    scope + '.mtv-head,' + scope + '.mtv-body,' + scope + '.mtv-foot{width:' + L.content + 'px}',
    scope + '.mtv-head{height:' + L.header + 'px}',
    scope + '.mtv-body{top:' + L.bodyTop + 'px;height:' + L.bodyHeight + 'px}',
    scope + '.mtv-chans{height:' + L.bodyHeight + 'px}',
    scope + '.mtv-rail{width:' + L.rail + 'px}',
    scope + '.mtv-cats{width:' + L.categories + 'px}',
    scope + '.mtv-kview{height:' + L.categoriesHeight + 'px}',
    scope + '.mtv-more{width:' + L.more + 'px;height:' + L.bodyHeight + 'px}',
    scope + '.mtv-mark{width:' + L.mark + 'px}',
    scope + '.mtv-num{width:' + L.number + 'px}',
    scope + '.mtv-crow{height:' + L.plainRow + 'px}',
    scope + '.mtv-crow.logo{height:' + L.logoRow + 'px}',
    scope + '.mtv-crow.two{height:' + L.twoLines + 'px}',
    scope + '.mtv-crow.two.bare{height:' + L.twoLinesBare + 'px}',
    scope + '.mtv-krow{height:' + L.categoryRow + 'px}',
    scope + '.mtv-blabel{width:' + L.bannerLabel + 'px}',
    scope + '.mtv-bbar{margin-left:' + L.bannerLabel + 'px}',
    scope + '.mtv-search-icon svg{width:' + L.searchIcon + 'px;height:' + L.searchIcon + 'px}'
  );
  var el = document.getElementById('mtv-text-scale') as HTMLStyleElement | null;
  if (!el) {
    el = document.createElement('style');
    el.id = 'mtv-text-scale';
    (document.head || document.getElementsByTagName('head')[0]).appendChild(el);
  }
  el.textContent = css.join('\n');
  written = percent;
}
