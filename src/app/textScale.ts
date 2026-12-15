// Preferences › Text size on TV (Theme.kt ScaledText, LocalTextScale): 100, 125 or 150 % on TV and the
// start-up screen, for Viewers who see poorly; Settings and the quick setup keep their sizes. As on
// Android, everything in sp grows (text, and the heights made of lines of text) and sizes in dp stay as
// they are, but for the widths Android grows with the text: the channel list's rail, categories and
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
  var header = px(80, s);
  var bodyTop = OVERSCAN_Y + header + 32;
  // The hint strip: 8 dp, a line of 1 dp, 8 dp, one line of 20 sp text.
  var foot = 34 + px(47, s);
  var bodyHeight = SCREEN_H - OVERSCAN_Y - foot - bodyTop;
  // Two lines of 27 sp and 23 sp and 2 dp between, or the logo and its bar, with 9 dp above and below.
  var twoLines = Math.max(px(54, s) + px(46, s) + 4, 106) + 36;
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
    badge: 24 + 48 + Math.max(64, px(52, s)),
    header: header,
    mark: px(32, s),
    number: px(116, s),
    twoLines: twoLines,
    logoRow: Math.max(px(52, s), 88) + 48,
    plainRow: px(52, s) + 48,
    categoryRow: px(47, s) + 48,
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
      if (size) parts.push('font-size:' + px(parseFloat(size[1]), s) + 'px');
      var line = /^([\d.]+)px$/.exec(rule.style.lineHeight || '');
      if (line) parts.push('line-height:' + px(parseFloat(line[1]), s) + 'px');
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
    css.push(scope + t[0] + '{' + t[1] + ':' + t[2] * px(t[3], s) + 'px}');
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
