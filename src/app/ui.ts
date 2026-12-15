// The screens. Deliberately plain (the test plan asks for no polished interface yet), but readable
// from a sofa: large type, one strongly marked focus, and every action reachable with the arrows,
// OK and Back of any Samsung remote.
//
// Watch keeps Android MotionTV's remote rules (MainActivity.handleRemoteKey, AppViewModel.step):
//   on the picture  ▲ CH+ next channel, ▼ CH− previous, ◀ the banner, ▶ and Info show or hide it,
//                   OK the channel list (held 2 s: Setup), Back the channel list,
//                   yellow a sound check (the audio as AVPlay has it now, in the records)
//   in the list     ▲ ▼ move the focus and never tune, CH+ CH− a page, OK tunes the focused channel
//                   (the one already on just closes the list), Back leaves the app, at once
//                   (EasyModeScreen's BackHandler: the list is the last stop)
// Moving the focus never changes what plays; only OK does.

import { Key } from '../platform/keys';
import { now, utcClockText } from '../platform/clock';
import { StepRun, HeldZapPace, stepFrom, QUICK_STEP_MS, HELD_STEP_WAIT_MS } from '../core/steps';
import { loginFromParts, serverLabel } from '../core/xtream';
import { redact, safeTarget } from '../core/redact';
import { Channel, LoadResult, loadForWatch, secondConnectionAllowed } from './sources';
import { Playback, PlaybackView } from './playback';
import { problemIcon } from './icons';
import { otherVersion, Versioned } from '../core/channelVersions';
import { bufferPlan } from '../core/buffering';
import { settings, update, labBase, xtreamLogin, accountInLink } from './settings';
import { catalogue, runCase, exportToLab, CaseDef, RunContext } from './nettests';
import * as records from './records';
import { Inventory } from '../platform/device';

export interface Screen {
  /** The page shows the video under it (no opaque background). */
  transparent?: boolean;
  render(): string;
  /** A key, [phase] down or up; [repeat] for a key held down. True when handled. */
  key(k: Key, phase: 'down' | 'up', repeat: boolean, t: number, e: KeyboardEvent): boolean;
  enter?(): void;
  leave?(): void;
  /** After the HTML is in place (to focus an input). */
  after?(): void;
}

export interface Deps {
  playback: Playback;
  inventory: () => Inventory | null;
  context: () => RunContext;
  exit: () => void;
}

var root: HTMLElement;
var current: Screen;
var pending = false;
var deps: Deps;

export function esc(s: string | number | null | undefined): string {
  if (s === null || s === undefined) return '';
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function show(next: Screen): void {
  if (current && current.leave) current.leave();
  current = next;
  if (next.enter) next.enter();
  draw();
}

function draw(): void {
  pending = false;
  root.className = current.transparent ? 'see-through' : '';
  root.innerHTML = current.render();
  if (current.after) current.after();
}

/** Draws at once, for what must be on screen before the work that follows (a channel change). */
export function drawNow(): void {
  draw();
}

/**
 * Runs [fn] once the page has been painted: after the next animation frame, or after 100 ms should no
 * frame come.
 */
function afterPaint(fn: () => void): void {
  var done = false;
  function run(): void {
    if (done) return;
    done = true;
    fn();
  }
  if (window.requestAnimationFrame) window.requestAnimationFrame(function () { setTimeout(run, 0); });
  setTimeout(run, 100);
}

var busyEl: HTMLElement | null = null;
var busyClass = '';
var busyIcon = '';

/**
 * The waiting dots in the middle of the screen, with [text] beside them when there is something to say,
 * and before them the reason's [icon] while a channel is tried again (FluxTV's notice card: ProblemIcon,
 * WaitingDots, message). They live outside the page that every refresh redraws, so that their animation
 * runs on undisturbed.
 */
export function setBusy(on: boolean, text: string, icon?: string): void {
  if (!busyEl) busyEl = document.getElementById('busy');
  if (!busyEl) return;
  var shownIcon = on && icon ? icon : '';
  var cls = on ? 'on' + (text ? ' with-text' : '') + (shownIcon ? ' with-icon' : '') : '';
  if (on && text) {
    var label = busyEl.querySelector('.busy-text');
    if (label && label.textContent !== text) label.textContent = text;
  }
  if (shownIcon && shownIcon !== busyIcon) {
    var holder = busyEl.querySelector('.busy-icon');
    if (holder) holder.innerHTML = shownIcon;
    busyIcon = shownIcon;
  }
  if (cls !== busyClass) {
    busyEl.className = cls;
    busyClass = cls;
  }
}

var calibEl: HTMLElement | null = null;
var calibOn = false;

/**
 * The calibration clock: the wall clock (UTC) to the millisecond in a corner, drawn every frame while
 * Watch is on screen and Setup has it on. On a film of the screen, the first frame with the new
 * channel's picture says when it was seen, on the clock the tune records keep (timing.selectedWallMs);
 * the time it shows is when the page drew that frame, a frame or two before it reached the screen.
 */
export function setCalibrationClock(on: boolean): void {
  if (!calibEl) calibEl = document.getElementById('calib');
  if (!calibEl || on === calibOn) return;
  calibOn = on;
  calibEl.className = on ? 'on' : '';
  if (!on) return;
  var el = calibEl;
  function frame(): void {
    if (!calibOn) return;
    el.textContent = utcClockText(Date.now());
    if (window.requestAnimationFrame) window.requestAnimationFrame(frame);
    else setTimeout(frame, 16);
  }
  frame();
}

/** Draws again soon; many changes in a row draw once. */
export function refresh(): void {
  if (pending) return;
  pending = true;
  setTimeout(draw, 60);
}

export function dispatch(k: Key, phase: 'down' | 'up', repeat: boolean, t: number, e: KeyboardEvent): boolean {
  return current ? current.key(k, phase, repeat, t, e) : false;
}

export function editing(): boolean {
  return !!(document.activeElement && document.activeElement.tagName === 'INPUT');
}

// ---- a list of rows with one focus, scrolled to keep it in view ----

interface Row {
  kind: 'action' | 'field' | 'info' | 'header';
  label: string;
  value?: string;
  badge?: string;
  ok?: () => void;
  id?: string;
}

class Menu {
  rows: Row[] = [];
  focus = 0;
  top = 0;

  constructor(private visible: number) {}

  set(rows: Row[]): void {
    this.rows = rows;
    if (this.focus >= rows.length) this.focus = Math.max(0, rows.length - 1);
    if (!this.focusable(this.focus)) this.move(1);
  }

  focusable(i: number): boolean {
    var r = this.rows[i];
    return !!r && r.kind !== 'header' && r.kind !== 'info';
  }

  move(d: number): void {
    var i = this.focus;
    for (var n = 0; n < this.rows.length; n++) {
      i += d;
      if (i < 0 || i >= this.rows.length) return;
      if (this.focusable(i)) {
        this.focus = i;
        return;
      }
    }
  }

  /** Scrolls a list with nothing focusable (the log). */
  scroll(d: number): void {
    this.top = Math.max(0, Math.min(this.rows.length - this.visible, this.top + d));
  }

  selected(): Row | null {
    return this.focusable(this.focus) ? this.rows[this.focus] : null;
  }

  key(k: Key, phase: 'down' | 'up'): boolean {
    if (phase !== 'down') return k === 'ok' || k === 'up' || k === 'down';
    var anyFocusable = false;
    for (var i = 0; i < this.rows.length; i++) if (this.focusable(i)) anyFocusable = true;
    if (k === 'up') { if (anyFocusable) this.move(-1); else this.scroll(-1); return true; }
    if (k === 'down') { if (anyFocusable) this.move(1); else this.scroll(1); return true; }
    if (k === 'chup') { if (anyFocusable) for (var a = 0; a < this.visible - 1; a++) this.move(-1); else this.scroll(-(this.visible - 1)); return true; }
    if (k === 'chdown') { if (anyFocusable) for (var b = 0; b < this.visible - 1; b++) this.move(1); else this.scroll(this.visible - 1); return true; }
    if (k === 'ok') {
      var r = this.selected();
      if (r && r.ok) r.ok();
      return true;
    }
    return false;
  }

  render(cls?: string): string {
    if (this.focusable(this.focus)) {
      if (this.focus < this.top) this.top = this.focus;
      if (this.focus >= this.top + this.visible) this.top = this.focus - this.visible + 1;
    }
    if (this.top > 0 && this.top > this.rows.length - this.visible) this.top = Math.max(0, this.rows.length - this.visible);
    var html = '<div class="rows ' + (cls || '') + '">';
    if (this.top > 0) html += '<div class="more">▲ ' + this.top + ' more</div>';
    var end = Math.min(this.rows.length, this.top + this.visible);
    for (var i = this.top; i < end; i++) {
      var r = this.rows[i];
      var focused = i === this.focus && this.focusable(i);
      html += '<div class="row ' + r.kind + (focused ? ' focus' : '') + '"' + (r.id ? ' id="' + esc(r.id) + '"' : '') + '>' +
        '<span class="label">' + esc(r.label) + '</span>' +
        (r.value !== undefined ? '<span class="value">' + esc(r.value) + '</span>' : '') +
        (r.badge ? '<span class="badge ' + esc(r.badge) + '">' + esc(r.badge.replace('_', ' ')) + '</span>' : '') +
        '</div>';
    }
    if (end < this.rows.length) html += '<div class="more">▼ ' + (this.rows.length - end) + ' more</div>';
    return html + '</div>';
  }
}

function header(title: string, subtitle: string): string {
  var d = records.deviceSummary();
  var device = d.platform === 'Tizen'
    ? esc((d.tvModel || 'model ?') + ' · Tizen ' + (d.tizenVersion || '?') + ' · Chromium ' + (d.chromium || '?') + ' · ' + (d.connection || 'network ?') + ' · build ' + d.buildAccess)
    : '<span class="warn">Desktop browser: these results say nothing about a Samsung TV.</span>';
  return '<div class="head"><div class="title">' + esc(title) + '</div><div class="subtitle">' + esc(subtitle) + '</div><div class="device">' + device + '</div></div>';
}

function hint(text: string): string {
  return '<div class="hint">' + esc(text) + '</div>';
}

// ---- Home ----

export class HomeScreen implements Screen {
  private menu = new Menu(9);
  private confirmExit = false;
  private labNote = '';

  constructor(private screens: { watch: () => Screen; tests: (phase: number) => Screen; setup: () => Screen; results: () => Screen; device: () => Screen; log: () => Screen }) {}

  enter(): void {
    this.confirmExit = false;
    var s = settings();
    var provider = s.source === 'xtream'
      ? (xtreamLogin() ? 'Xtream account at ' + serverLabel(xtreamLogin()!) : 'Xtream account incomplete')
      : s.m3uUrl ? (accountInLink() ? 'Xtream account (get.php link)' : 'M3U link ' + safeTarget(s.m3uUrl)) : 'none set';
    this.labNote = 'Provider: ' + provider + ' · Lab: ' + (labBase() || 'none set');
    var self = this;
    this.menu.set([
      { kind: 'action', label: 'Watch TV', ok: function () { show(self.screens.watch()); } },
      { kind: 'action', label: 'Phase 0 checks: environment and instrumentation', ok: function () { show(self.screens.tests(0)); } },
      { kind: 'action', label: 'Phase 1 tests: provider connectivity and CORS', ok: function () { show(self.screens.tests(1)); } },
      { kind: 'action', label: 'Setup: provider, lab, playback', ok: function () { show(self.screens.setup()); } },
      { kind: 'action', label: 'Results and export', ok: function () { show(self.screens.results()); } },
      { kind: 'action', label: 'Device inventory', ok: function () { show(self.screens.device()); } },
      { kind: 'action', label: 'Diagnostic log', ok: function () { show(self.screens.log()); } },
      { kind: 'action', label: 'Leave', ok: function () { self.confirmExit = true; refresh(); } }
    ]);
  }

  render(): string {
    var html = header('MotionTV Probe', 'Tizen proof of concept · test plan phases 0 and 1') +
      '<div class="body">' + this.menu.render() + '<div class="note">' + esc(this.labNote) + '</div></div>' +
      hint('▲ ▼ choose · OK open · Back leave');
    if (this.confirmExit) {
      html += '<div class="dialog"><div class="dialog-box"><div class="dialog-title">Leave MotionTV Probe?</div>' +
        '<div class="dialog-text">OK: leave · Back: stay</div></div></div>';
    }
    return html;
  }

  key(k: Key, phase: 'down' | 'up', repeat: boolean): boolean {
    if (this.confirmExit) {
      if (phase === 'down' && !repeat && k === 'ok') deps.exit();
      if (phase === 'down' && !repeat && k === 'back') { this.confirmExit = false; refresh(); }
      return true;
    }
    if (k === 'back') {
      if (phase === 'down' && !repeat) { this.confirmExit = true; refresh(); }
      return true;
    }
    var handled = this.menu.key(k, phase);
    if (handled) refresh();
    return handled;
  }
}

// ---- Setup ----

interface FieldDef {
  key: string;
  label: string;
  secret?: boolean;
  url?: boolean;
  shown: () => boolean;
}

export class SetupScreen implements Screen {
  private menu = new Menu(9);
  private editingKey: string | null = null;
  private before = '';
  private message = '';

  constructor(private back: () => void, private changed: () => void) {}

  private fields(): FieldDef[] {
    var xtream = function () { return settings().source === 'xtream'; };
    var m3u = function () { return settings().source === 'm3u'; };
    return [
      { key: 'm3uUrl', label: 'M3U link', url: true, shown: m3u },
      { key: 'xtreamServer', label: 'Xtream server', url: true, shown: xtream },
      { key: 'xtreamUser', label: 'User name', secret: true, shown: xtream },
      { key: 'xtreamPassword', label: 'Password', secret: true, shown: xtream },
      { key: 'labUrl', label: 'Lab address', shown: function () { return true; } },
      { key: 'referenceUrl', label: 'Reference stream (AVPlay check)', shown: function () { return true; } },
      { key: 'userAgent', label: 'User-Agent for streams', shown: function () { return true; } }
    ];
  }

  enter(): void {
    this.build();
  }

  private build(): void {
    var s = settings();
    var self = this;
    var rows: Row[] = [
      { kind: 'field', label: 'Provider', value: s.source === 'xtream' ? 'Xtream account' : 'M3U link', ok: function () {
        update({ source: settings().source === 'xtream' ? 'm3u' : 'xtream' });
        self.changed();
        self.build();
        refresh();
      } }
    ];
    var fields = this.fields();
    for (var i = 0; i < fields.length; i++) {
      (function (f: FieldDef) {
        if (!f.shown()) return;
        var value = String((s as any)[f.key] || '');
        var masked = !value ? 'not set' : f.secret ? (f.key === 'xtreamPassword' ? '••••••' : value.charAt(0) + '•••') : f.url && f.key === 'm3uUrl' ? safeTarget(value) : redact(value);
        rows.push({ kind: 'field', label: f.label, value: masked, id: 'field-' + f.key, ok: function () { self.edit(f.key); } });
      })(fields[i]);
    }
    rows.push({ kind: 'field', label: 'Xtream stream format', value: s.xtreamFormat === 'auto' ? 'as Android (TS unless the account lacks it)' : s.xtreamFormat === 'ts' ? 'always MPEG-TS (.ts)' : 'always HLS (.m3u8)', ok: function () {
      var order = ['auto', 'ts', 'm3u8'];
      update({ xtreamFormat: order[(order.indexOf(settings().xtreamFormat) + 1) % order.length] });
      self.changed();
      self.build();
      refresh();
    } });
    var plan = bufferPlan(s.startBufferSeconds);
    rows.push({ kind: 'field', label: 'AVPlay start buffer', value: plan ? plan.play + ' s (' + plan.resume + ' s after a stall)' : "the TV's default", ok: function () {
      // The plan's comparison: 1 s (the default), 2 and 5 seconds, and the TV's own default.
      var order: (number | null)[] = [1, 2, 5, null];
      var at = 0;
      for (var n = 0; n < order.length; n++) if (order[n] === settings().startBufferSeconds) at = n;
      update({ startBufferSeconds: order[(at + 1) % order.length] });
      self.build();
      refresh();
    } });
    var support = deps.playback.preloadSupport();
    var paused = deps.playback.preloadPaused();
    var when = s.preloadAfterPick ? 'while zapping, and after a channel picked from the list' : 'while zapping with CH+ and CH−';
    var where = !secondConnectionAllowed() ? 'not with this provider: one connection only'
      : support === false ? 'not on this TV: one player' : paused ? 'paused until the app restarts: ' + paused : when;
    rows.push({ kind: 'field', label: 'Next channel in advance', value: s.preloadNext ? 'on, ' + where : 'off: one connection at a time', ok: function () {
      // Off, then while zapping (the default), then also after a pick from the list (opt-in), then off.
      var was = settings();
      if (!was.preloadNext) update({ preloadNext: true, preloadAfterPick: false });
      else if (!was.preloadAfterPick) update({ preloadAfterPick: true });
      else update({ preloadNext: false, preloadAfterPick: false });
      deps.playback.preloadAgain();
      self.build();
      refresh();
    } });
    rows.push({ kind: 'field', label: 'Calibration clock', value: s.calibrationClock ? 'on: the time to the ms, top left of Watch, for filming' : 'off', ok: function () {
      update({ calibrationClock: !settings().calibrationClock });
      self.build();
      refresh();
    } });
    rows.push({ kind: 'action', label: 'Done', ok: function () { self.back(); } });
    this.menu.set(rows);
  }

  private edit(key: string): void {
    this.editingKey = key;
    this.before = String((settings() as any)[key] || '');
    refresh();
  }

  private finish(save: boolean): void {
    var key = this.editingKey;
    if (!key) return;
    var input = document.getElementById('edit') as HTMLInputElement | null;
    var value = input ? input.value.trim() : this.before;
    this.editingKey = null;
    if (input) input.blur();
    if (save && value !== this.before) {
      if (key === 'xtreamServer' && value && !loginFromParts(value, 'x', 'y')) {
        this.message = 'That is not a server address (try provider.example:8080).';
      } else {
        var change: any = {};
        change[key] = value;
        update(change);
        this.message = '';
        this.changed();
      }
    }
    this.build();
    refresh();
  }

  render(): string {
    var html = header('Setup', 'Kept on this TV only; never in exports or on screen in full') + '<div class="body">' + this.menu.render() +
      (this.message ? '<div class="note warn">' + esc(this.message) + '</div>' : '') + '</div>';
    if (this.editingKey) {
      var f: FieldDef | null = null;
      var fields = this.fields();
      for (var i = 0; i < fields.length; i++) if (fields[i].key === this.editingKey) f = fields[i];
      html += '<div class="dialog"><div class="dialog-box"><div class="dialog-title">' + esc(f ? f.label : '') + '</div>' +
        '<input id="edit" type="' + (f && f.key === 'xtreamPassword' ? 'password' : 'text') + '" value="' + esc(this.before) + '" autocomplete="off" spellcheck="false">' +
        '<div class="dialog-text">Type with the TV keyboard · Done: keep · Cancel or Back: undo</div></div></div>';
    }
    return html + hint('▲ ▼ choose · OK change · Back done');
  }

  after(): void {
    if (!this.editingKey) return;
    var input = document.getElementById('edit') as HTMLInputElement | null;
    if (input && document.activeElement !== input) {
      input.focus();
      try { input.setSelectionRange(input.value.length, input.value.length); } catch (e) { /* not a text input */ }
    }
  }

  key(k: Key, phase: 'down' | 'up', repeat: boolean): boolean {
    if (this.editingKey) {
      if (phase !== 'down' || repeat) return k === 'ok' || k === 'done';
      if (k === 'ok' || k === 'done') { this.finish(true); return true; }
      if (k === 'cancel' || k === 'back') { this.finish(false); return true; }
      return false; // the input takes it
    }
    if (k === 'back') {
      if (phase === 'down' && !repeat) this.back();
      return true;
    }
    var handled = this.menu.key(k, phase);
    if (handled) refresh();
    return handled;
  }
}

// ---- Tests ----

export class TestsScreen implements Screen {
  transparent = false;
  private menu = new Menu(9);
  private cases: CaseDef[] = catalogue();
  private running = false;
  private cancel = false;
  private status = '';
  private videoCaption = '';

  constructor(private phase: number, private back: () => void) {}

  enter(): void {
    this.build();
  }

  private build(): void {
    var self = this;
    var latest = records.latestByCase();
    var rows: Row[] = [];
    var titles = ['Phase 0 · environment and instrumentation', 'Phase 1 · provider connectivity and CORS (gate G1)'];
    rows.push({ kind: 'header', label: titles[this.phase] });
    var mine: CaseDef[] = [];
    for (var i = 0; i < this.cases.length; i++) if (this.cases[i].phase === this.phase) mine.push(this.cases[i]);
    rows.push({ kind: 'action', label: '▶ Run all ' + mine.length + ' ' + (this.phase === 0 ? 'checks' : 'tests'), ok: function () { self.runAll(mine); } });
    for (var j = 0; j < mine.length; j++) {
      (function (c: CaseDef) {
        var last = latest[c.testId + ' ' + c.caseId];
        rows.push({ kind: 'action', label: c.testId + ' · ' + c.title, badge: last ? last.result : undefined, id: c.testId + ' ' + c.caseId, ok: function () { self.runAll([c]); } });
      })(mine[j]);
    }
    this.menu.set(rows);
  }

  private runAll(list: CaseDef[]): void {
    if (this.running) return;
    this.running = true;
    this.cancel = false;
    var self = this;
    var ctx = deps.context();
    var index = 0;
    function next(): void {
      if (index >= list.length || self.cancel) {
        self.running = false;
        self.status = self.cancel ? 'Stopped after ' + index + ' of ' + list.length + '.' : 'Done: ' + list.length + ' run. Results and export has the records.';
        records.info('Test run ' + ctx.runId + ': ' + self.status);
        self.build();
        refresh();
        return;
      }
      var c = list[index++];
      self.status = 'Running ' + index + ' of ' + list.length + ': ' + c.testId + ' · ' + c.title + '…';
      refresh();
      // Whatever becomes of one case, the run goes on to the next.
      var onward = function (): void {
        self.build();
        refresh();
        setTimeout(next, 300);
      };
      runCase(c, ctx).then(onward, function (e) {
        records.error('Test ' + c.testId + ' ' + c.caseId + ' not recorded', { error: String(e) });
        onward();
      });
    }
    next();
  }

  /** The AVPlay check plays over this screen. */
  setVideo(caption: string): void {
    this.videoCaption = caption;
    this.transparent = !!caption;
    refresh();
  }

  render(): string {
    if (this.videoCaption) return '<div class="caption">' + esc(this.videoCaption) + '</div>';
    var detail = '';
    var row = this.menu.selected();
    var last = row && row.id ? records.latestByCase()[row.id] : null;
    if (last) {
      var d = last.data || {};
      var lines: string[][] = [
        ['Result', last.result + ' · ' + last.outcome], ['What happened', last.detail], ['Method', last.method || '—'],
        ['Target', last.target || '—'], ['HTTP status', last.httpStatus !== null ? String(last.httpStatus) : '—'],
        ['Reached server', last.reachedServer], ['Took', last.durationMs !== null ? last.durationMs + ' ms' : '—'],
        ['When', last.at + ' · run ' + last.runId + ' · attempt ' + last.attempt]
      ];
      if (d.allowOrigin !== undefined) lines.push(['Allow-Origin header', d.allowOrigin === null ? 'none visible' : d.allowOrigin]);
      if (d.nonSafelistedHeaderVisible !== undefined && d.nonSafelistedHeaderVisible !== null) lines.push(['All headers visible', d.nonSafelistedHeaderVisible ? 'yes (no CORS filtering)' : 'only safelisted ones']);
      if (d.headersArrived) {
        var names: string[] = [];
        for (var h in d.headersArrived) if (d.headersArrived[h]) names.push(h);
        lines.push(['Headers that arrived', names.length ? names.join(', ') : 'none of those tried']);
      }
      if (d.responseUrl) lines.push(['Answer from', d.responseUrl]);
      if (d.uiMaxStallMs !== undefined) lines.push(['Screen stalled', d.uiMaxStallMs + ' ms at most']);
      if (d.error) lines.push(['Error', d.error]);
      detail = '<div class="detail">';
      for (var i = 0; i < lines.length; i++) detail += '<div class="kv"><span class="k">' + esc(lines[i][0]) + '</span><span class="v">' + esc(lines[i][1]) + '</span></div>';
      detail += '</div>';
    } else if (row && row.id) {
      detail = '<div class="detail"><div class="kv"><span class="v">Not run yet. OK runs it.</span></div></div>';
    }
    return header(this.phase === 0 ? 'Phase 0 checks' : 'Phase 1 tests', this.status || 'OK runs a test; each run adds a record') +
      '<div class="body split">' + this.menu.render('narrow') + detail + '</div>' +
      hint(this.running ? 'Back: stop after this test' : '▲ ▼ choose · OK run · CH+ CH− page · Back home');
  }

  key(k: Key, phase: 'down' | 'up', repeat: boolean): boolean {
    if (this.videoCaption) return true;
    if (k === 'back') {
      if (phase === 'down' && !repeat) {
        if (this.running) { this.cancel = true; this.status = 'Stopping after this test…'; refresh(); } else this.back();
      }
      return true;
    }
    if (this.running && k === 'ok') return true;
    var handled = this.menu.key(k, phase);
    if (handled) refresh();
    return handled;
  }
}

// ---- Results ----

function median(values: number[]): number | null {
  if (!values.length) return null;
  var sorted = values.slice().sort(function (a, b) { return a - b; });
  var mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

export class ResultsScreen implements Screen {
  private menu = new Menu(9);
  private status = '';
  private clearArmed = false;

  constructor(private back: () => void) {}

  enter(): void {
    this.build();
  }

  private build(): void {
    var self = this;
    var rows: Row[] = [
      { kind: 'action', label: 'Export every record to the lab', ok: function () {
        self.status = 'Exporting…';
        refresh();
        var inv = deps.inventory();
        exportToLab(inv ? [{ kind: 'device', summary: inv.summary, values: inv.values }] : []).then(function (text) {
          self.status = text;
          records.info(text);
          refresh();
        }, function (e) {
          self.status = 'Export failed: ' + String(e && e.message ? e.message : e) + '.';
          records.error(self.status);
          refresh();
        });
      } },
      { kind: 'action', label: this.clearArmed ? 'Press OK again to clear every record' : 'Clear every record on this TV', ok: function () {
        if (self.clearArmed) {
          records.clearAll();
          self.status = 'Cleared.';
          self.clearArmed = false;
        } else self.clearArmed = true;
        self.build();
        refresh();
      } }
    ];
    var latest = records.latestByCase();
    var byTest: { [id: string]: { [result: string]: number } } = {};
    var order: string[] = [];
    for (var key in latest) {
      if (!Object.prototype.hasOwnProperty.call(latest, key)) continue;
      var r = latest[key];
      if (!byTest[r.testId]) { byTest[r.testId] = {}; order.push(r.testId); }
      byTest[r.testId][r.result] = (byTest[r.testId][r.result] || 0) + 1;
    }
    order.sort();
    rows.push({ kind: 'header', label: 'Latest result of each case' });
    if (!order.length) rows.push({ kind: 'info', label: 'No tests run yet.' });
    for (var i = 0; i < order.length; i++) {
      var counts = byTest[order[i]];
      var parts: string[] = [];
      var names = ['PASS', 'FAIL', 'INCONCLUSIVE', 'NOT_AVAILABLE', 'NOT_RUN'];
      for (var n = 0; n < names.length; n++) if (counts[names[n]]) parts.push(counts[names[n]] + ' ' + names[n].replace('_', ' '));
      rows.push({ kind: 'info', label: order[i], value: parts.join(' · ') });
    }
    rows.push({ kind: 'header', label: 'Gate G1 evidence: your provider, directly from the TV' });
    var g1 = [['NET-05 provider-m3u/xhr', 'M3U link by XHR'], ['NET-05 provider-m3u/download-api', 'M3U link by Download API'],
      ['NET-03 provider-sign-in', 'Xtream sign-in'], ['NET-04 provider-channels', 'Xtream channel list'],
      ['NET-05 provider-xtream/download-api', 'Xtream panel by Download API'], ['NET-05 no-cors/xhr', 'Lab without CORS headers, by XHR']];
    for (var g = 0; g < g1.length; g++) {
      var rec = latest[g1[g][0]];
      rows.push({ kind: 'info', label: g1[g][1], value: rec ? rec.outcome : 'not run', badge: rec ? rec.result : 'NOT_RUN' });
    }
    var tunes = records.allResults().filter(function (x) { return x.kind === 'tune'; });
    var played = tunes.filter(function (x) { return x.playbackSucceeded === true; });
    var failed = tunes.filter(function (x) { return x.playbackSucceeded === false; });
    var lastTimes = played.slice(-20).map(function (x) { return x.firstReportFromTuneMs; }).filter(function (x) { return typeof x === 'number'; });
    rows.push({ kind: 'header', label: 'Channels tuned (Watch and the AVPlay check)' });
    rows.push({ kind: 'info', label: 'Played / failed', value: played.length + ' / ' + failed.length });
    rows.push({ kind: 'info', label: 'Typical time to first playback report, last ' + lastTimes.length, value: lastTimes.length >= 3 ? median(lastTimes) + ' ms from tune (as Android\'s "Picture in")' : 'needs 3 channels played' });
    this.menu.set(rows);
  }

  render(): string {
    return header('Results', this.status || records.allResults().length + ' records kept on this TV') + '<div class="body">' + this.menu.render() + '</div>' +
      hint('▲ ▼ choose · OK do · Back home');
  }

  key(k: Key, phase: 'down' | 'up', repeat: boolean): boolean {
    if (k === 'back') {
      if (phase === 'down' && !repeat) this.back();
      return true;
    }
    if (phase === 'down' && (k === 'up' || k === 'down') && this.clearArmed) { this.clearArmed = false; this.build(); }
    var handled = this.menu.key(k, phase);
    if (handled) refresh();
    return handled;
  }
}

// ---- Device inventory and log ----

export class InfoScreen implements Screen {
  private menu = new Menu(13);

  constructor(private title: string, private rows: () => Row[], private back: () => void, private subtitle: string) {}

  enter(): void {
    this.menu.set(this.rows());
    this.menu.top = 0;
  }

  render(): string {
    return header(this.title, this.subtitle) + '<div class="body">' + this.menu.render('small') + '</div>' + hint('▲ ▼ scroll · CH+ CH− page · Back home');
  }

  key(k: Key, phase: 'down' | 'up', repeat: boolean): boolean {
    if (k === 'back') {
      if (phase === 'down' && !repeat) this.back();
      return true;
    }
    var handled = this.menu.key(k, phase);
    if (handled) refresh();
    return handled;
  }
}

export function inventoryRows(inv: Inventory | null, record: () => void): Row[] {
  var rows: Row[] = [{ kind: 'action', label: 'Add this inventory to the records', ok: record }];
  if (!inv) return rows.concat([{ kind: 'info', label: 'Still reading…' }]);
  var keys: string[] = [];
  for (var k in inv.values) if (Object.prototype.hasOwnProperty.call(inv.values, k)) keys.push(k);
  for (var i = 0; i < keys.length; i++) rows.push({ kind: 'info', label: keys[i], value: inv.values[keys[i]] });
  return rows;
}

export function logRows(): Row[] {
  var log = records.allLog();
  var rows: Row[] = [];
  for (var i = log.length - 1; i >= 0 && rows.length < 300; i--) {
    rows.push({ kind: 'info', label: log[i].at.substring(11, 19) + ' ' + log[i].level.toUpperCase() + ' ' + log[i].message, value: log[i].data !== null ? JSON.stringify(log[i].data).substring(0, 160) : undefined });
  }
  if (!rows.length) rows.push({ kind: 'info', label: 'Nothing logged yet.' });
  return rows;
}

// ---- Watch ----

var LAST_CHANNEL_SAVE_DELAY_MS = 3000;
var HOLD_FOR_SETUP_MS = 2000;
var BANNER_MS = 4500; // FluxTV BANNER_MS
var LIST_ROWS = 8;

/** A category of the channel list: its name and its channels' places in the whole list. */
interface Category { name: string; members: number[]; }

function clock(): string {
  var d = new Date();
  var two = function (n: number): string { return n < 10 ? '0' + n : String(n); };
  return two(d.getHours()) + ':' + two(d.getMinutes());
}

// Material Design's "settings" icon (Apache 2.0), as MotionTV's rail shows it.
var GEAR = '<svg viewBox="0 0 24 24"><path d="M19.14 12.94c.04-.3.06-.61.06-.94 0-.32-.02-.64-.07-.94l2.03-1.58c.18-.14.23-.41.12-.61l-1.92-3.32c-.12-.22-.37-.29-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54c-.04-.24-.24-.41-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96c-.22-.08-.47 0-.59.22L2.74 8.87c-.12.21-.08.47.12.61l2.03 1.58c-.05.3-.09.63-.09.94s.02.64.07.94l-2.03 1.58c-.18.14-.23.41-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.01-1.58zM12 15.6c-1.98 0-3.6-1.62-3.6-3.6s1.62-3.6 3.6-3.6 3.6 1.62 3.6 3.6-1.62 3.6-3.6 3.6z"/></svg>';

/** The first row to show of [count] so that [focus] is in view, a little below the top. */
function windowTop(focus: number, count: number): number {
  return Math.max(0, Math.min(focus - 3, count - LIST_ROWS));
}

/** A remote key and what it does, as Android MotionTV's KeyHint: "OK  Try again", "▲ ▼  Change channel". */
function keyHint(key: string, label: string): string {
  return '<span class="rc-keyhint"><span class="rc-key">' + esc(key) + '</span>' + esc(label) + '</span>';
}

/** Channel logos that would not load: left out from then on, so no empty frame shows. */
var failedLogos: string[] = [];

/** Where OK goes from a channel that is not on (Android MotionTV NotOnWayOut). */
interface WayOut {
  /** "Watch" for another version of the channel, "Back to" for the one watched before. */
  verb: string;
  index: number;
}

export class WatchScreen implements Screen {
  /** See-through to the video only when there are channels; a message alone gets the dark page. */
  get transparent(): boolean { return this.channels.length > 0; }
  private channels: Channel[] = [];
  private loaded = false;
  private loading = false;
  private loadMessage = '';
  private currentIndex = -1;
  private listOpen = false;
  /** In the list: the focused channel's place in the shown category. */
  private focus = 0;
  private categories: Category[] = [];
  private column: 'rail' | 'categories' | 'channels' = 'channels';
  private shownCat = 0;
  private catFocus = 0;
  private clockTimer: any = null;
  private bannerUntil = 0;
  private bannerTimer: any = null;
  private okDownAt = 0;
  private okWatchdog: any = null;
  private stepRun = new StepRun(QUICK_STEP_MS);
  private pace = new HeldZapPace();
  private runTimer: any = null;
  private saveTimer: any = null;
  /** The channel whose tune waits for the banner and the dots to be painted. */
  private pendingPlay: Channel | null = null;
  /** Counts provider changes, so that a list fetched for the previous provider is never applied. */
  private generation = 0;
  /** The way the viewer last zapped (1: CH+, -1: CH−): the neighbour loaded after a pick from the list. */
  private lastDirection = 1;
  /** What the last sound check said, shown in the banner until [soundNoteUntil]. */
  private soundNote = '';
  private soundNoteUntil = 0;
  /** The channel last handed to the player, and the one before it: the way back from a channel not on. */
  private playedIndex = -1;
  private previousIndex = -1;
  /** Channels found not on a moment ago (keys), never offered as a way out; one that plays leaves it. */
  private notOn: string[] = [];
  private versions: Versioned[] | null = null;
  private wayOutKey = '';
  private wayOutFound: WayOut | null = null;

  constructor(private back: () => void, private openSetup: () => void) {}

  /** The provider was changed: load again next time. */
  invalidate(): void {
    this.generation++;
    this.loaded = false;
    this.loading = false;
    this.channels = [];
    this.currentIndex = -1;
    this.categories = [];
    this.forgetChannels();
  }

  /** What was worked out from the channel list, for a list that changed. */
  private forgetChannels(): void {
    this.playedIndex = this.previousIndex = -1;
    this.notOn = [];
    this.versions = null;
    this.wayOutKey = '';
    this.wayOutFound = null;
  }

  enter(): void {
    clearInterval(this.clockTimer);
    this.clockTimer = setInterval(function () { refresh(); }, 15000);
    this.listOpen = false;
    setCalibrationClock(settings().calibrationClock);
    deps.playback.entered();
    if (!this.loaded) this.load();
    else if (this.channels.length) this.tune(this.currentIndex >= 0 ? this.currentIndex : 0, now(), 'start');
  }

  leave(): void {
    clearInterval(this.clockTimer);
    clearTimeout(this.runTimer);
    clearTimeout(this.saveTimer);
    clearTimeout(this.bannerTimer);
    clearTimeout(this.okWatchdog);
    this.pendingPlay = null;
    setBusy(false, '');
    setCalibrationClock(false);
    deps.playback.stop('left Watch');
  }

  /** The app was hidden and is back: the channel on before plays again. */
  resume(): void {
    if (this.channels.length && this.currentIndex >= 0) this.tune(this.currentIndex, now(), 'resume');
  }

  private load(): void {
    if (this.loading) return;
    this.loading = true;
    this.loadMessage = 'Loading channels…';
    refresh();
    var self = this;
    var generation = this.generation;
    loadForWatch(function (step) {
      if (generation !== self.generation) return;
      self.loadMessage = step;
      refresh();
    }, function (fresh) {
      if (generation === self.generation) self.freshList(fresh);
    }).then(function (result) {
      if (generation !== self.generation) return;
      self.loading = false;
      self.loaded = result.ok;
      self.channels = result.channels;
      self.categories = [];
      self.buildCategories();
      self.loadMessage = result.message;
      if (result.ok && current === self) {
        var start = 0;
        var last = settings().lastChannelKey;
        for (var i = 0; i < self.channels.length; i++) if (self.channels[i].key === last) start = i;
        self.tune(start, now(), 'start');
      }
      refresh();
    }).then(null, function (e) {
      // Whatever went wrong, Watch must not stay on "Loading channels…": OK opens Setup, and coming
      // back to Watch loads again.
      if (generation !== self.generation) return;
      self.loading = false;
      self.loaded = false;
      self.loadMessage = 'Channels not loaded: ' + String(e && e.message ? e.message : e);
      records.error('Watch could not start', { error: String(e), stack: e && e.stack ? String(e.stack).slice(0, 600) : null });
      refresh();
    });
  }

  /**
   * A newer list came in the background. The channel on keeps playing; the list, the numbers and
   * the categories become the new ones.
   */
  private freshList(fresh: LoadResult): void {
    if (!fresh.ok || !fresh.channels.length) return;
    var on = this.channels[this.currentIndex];
    var onKey = on ? on.key : null;
    this.channels = fresh.channels;
    this.forgetChannels();
    this.categories = [];
    this.buildCategories();
    this.currentIndex = -1;
    for (var i = 0; i < this.channels.length; i++) if (this.channels[i].key === onKey) this.currentIndex = i;
    if (this.currentIndex < 0) this.currentIndex = 0;
    if (this.listOpen) {
      // The open list follows the channel on, as when it was opened.
      this.catFocus = this.categoryOf(this.currentIndex);
      this.showCategory(this.catFocus);
    }
    this.loadMessage = fresh.message;
    records.info('Channel list refreshed in the background', { channels: this.channels.length });
    refresh();
  }

  /**
   * Plays channel [index]. AVPlay clears the picture as it lets the last channel go (no frame is kept,
   * one player or two: seen on the test TV), so the banner and the waiting dots are painted first, and
   * the channel is handed to AVPlay only then: the screen never stands black with nothing on it.
   */
  private tune(index: number, selectedAt: number, reason: string, direction?: number): void {
    clearTimeout(this.runTimer);
    this.currentIndex = index;
    this.listOpen = false;
    var channel = this.channels[index];
    // Zapping: the next channel the same way is loaded in advance once this one plays. A channel chosen
    // another way gets its neighbour in the last zap's direction, when Setup asks for it.
    var way = direction || (settings().preloadAfterPick ? this.lastDirection : 0);
    var next = way && this.channels.length > 1 ? this.channels[stepFrom(this.channels.length, index, way)] : null;
    this.pendingPlay = channel;
    this.bannerUntil = now() + BANNER_MS;
    clearTimeout(this.bannerTimer);
    this.bannerTimer = setTimeout(refresh, BANNER_MS + 50);
    drawNow();
    var self = this;
    afterPaint(function () {
      if (self.pendingPlay !== channel) return;
      self.pendingPlay = null;
      // Left meanwhile, or the app hidden (a quick run's last step can fall due then): nothing plays,
      // and coming back plays the channel shown.
      if (current !== self || document.hidden) return;
      if (self.playedIndex !== index && self.playedIndex >= 0) self.previousIndex = self.playedIndex;
      self.playedIndex = index;
      deps.playback.play(channel, selectedAt, reason, null, next);
    });
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(function () { update({ lastChannelKey: channel.key }); }, LAST_CHANNEL_SAVE_DELAY_MS);
  }

  private showBanner(): void {
    this.bannerUntil = now() + BANNER_MS;
    clearTimeout(this.bannerTimer);
    this.bannerTimer = setTimeout(refresh, BANNER_MS + 50);
    refresh();
  }

  private zap(direction: number, repeat: boolean, t: number): void {
    if (!this.channels.length) return;
    this.lastDirection = direction;
    if (!repeat) {
      this.pace.pressed(t);
      this.step(direction, false, t);
    } else if (this.pace.repeat(t)) {
      this.step(direction, true, t);
    }
  }

  private step(direction: number, held: boolean, t: number): void {
    var next = stepFrom(this.channels.length, this.currentIndex, direction);
    if (!this.stepRun.step(t, held)) {
      this.tune(next, t, 'switch', direction);
      return;
    }
    // One of a quick run: shown, and tuned only once the run stops. A step still waiting for its frame
    // is not handed to AVPlay: the viewer has gone past it, and opening it would only close it again.
    this.pendingPlay = null;
    this.currentIndex = next;
    this.showBanner();
    clearTimeout(this.runTimer);
    var self = this;
    this.runTimer = setTimeout(function () { self.tune(self.currentIndex, t, 'switch-run', direction); }, held ? HELD_STEP_WAIT_MS : QUICK_STEP_MS);
  }

  private okReleased(t: number, inferred: boolean): void {
    clearTimeout(this.okWatchdog);
    var start = this.okDownAt;
    this.okDownAt = 0;
    if (start === 0) return; // a release whose press this screen never saw
    var held = t - start;
    records.info('OK released after ' + Math.round(held) + ' ms' + (inferred ? ' (no key-up came: release inferred from the repeats stopping)' : ''));
    if (held >= HOLD_FOR_SETUP_MS) { this.openSetup(); return; }
    var view = deps.playback.view();
    if (!this.channels.length) { this.openSetup(); return; }
    if (view.status === 'failed' && this.currentIndex >= 0) {
      // A channel not on: OK goes to its way out, when it has one; otherwise it tries again at once.
      var way = view.problem && view.problem.notOn ? this.wayOut() : null;
      if (way) this.tune(way.index, t, 'way-out');
      else this.tune(this.currentIndex, t, 'retry');
      return;
    }
    this.openList();
  }

  /** Categories in the order the provider lists them; channels with none share one. */
  private buildCategories(): void {
    var at: { [name: string]: number } = {};
    this.categories = [];
    for (var i = 0; i < this.channels.length; i++) {
      var name = this.channels[i].group || 'Other channels';
      if (!Object.prototype.hasOwnProperty.call(at, name)) {
        at[name] = this.categories.length;
        this.categories.push({ name: name, members: [] });
      }
      this.categories[at[name]].members.push(i);
    }
  }

  private categoryOf(index: number): number {
    for (var c = 0; c < this.categories.length; c++) if (this.categories[c].members.indexOf(index) >= 0) return c;
    return 0;
  }

  /** Shows category [c]; the focus goes to the channel on, if it is there. */
  private showCategory(c: number): void {
    this.shownCat = c;
    var at = this.categories[c].members.indexOf(this.currentIndex);
    this.focus = at >= 0 ? at : 0;
  }

  private openList(): void {
    if (!this.channels.length) return;
    if (!this.categories.length) this.buildCategories();
    this.listOpen = true;
    this.column = 'channels';
    this.bannerUntil = 0;
    this.catFocus = this.categoryOf(this.currentIndex >= 0 ? this.currentIndex : 0);
    this.showCategory(this.catFocus);
    refresh();
  }

  key(k: Key, phase: 'down' | 'up', repeat: boolean, t: number): boolean {
    if (this.listOpen) return this.listKey(k, phase, repeat, t);
    var first = phase === 'down' && !repeat;
    switch (k) {
      case 'up': case 'chup':
        if (phase === 'down') this.zap(1, repeat, t);
        return true;
      case 'down': case 'chdown':
        if (phase === 'down') this.zap(-1, repeat, t);
        return true;
      case 'left':
        if (first) this.showBanner();
        return true;
      case 'yellow':
        if (first) {
          var said = deps.playback.soundCheck();
          if (said) {
            this.soundNote = said;
            this.soundNoteUntil = now() + BANNER_MS;
            this.showBanner();
          }
        }
        return true;
      case 'right': case 'info':
        if (first) {
          if (now() < this.bannerUntil) { this.bannerUntil = 0; refresh(); } else this.showBanner();
        }
        return true;
      case 'ok':
        if (phase === 'down') {
          if (!repeat) this.okDownAt = t;
          if (this.okDownAt) {
            // Should the TV never send the key-up, the release is taken from the repeats stopping.
            clearTimeout(this.okWatchdog);
            var self = this;
            var seenAt = t;
            this.okWatchdog = setTimeout(function () { if (self.okDownAt) self.okReleased(seenAt, true); }, 700);
          }
        } else {
          this.okReleased(t, false);
        }
        return true;
      case 'back':
        if (first) {
          if (this.channels.length) this.openList(); else this.back();
        }
        return true;
    }
    return false;
  }

  // As MotionTV's channel list: ▲ ▼ move the focus and never tune; OK tunes; ◀ goes to the
  // categories and on to Settings, ▶ back; moving through the categories shows each one's channels.
  private listKey(k: Key, phase: 'down' | 'up', repeat: boolean, t: number): boolean {
    if (phase !== 'down') return true;
    var first = !repeat;
    if (k === 'back') {
      // As on Android: Back on the picture opened the list; Back here leaves the app, with no question.
      if (first) {
        records.info('Leaving: Back in the channel list');
        deps.exit();
      }
      return true;
    }
    var page = LIST_ROWS - 1;
    var step = k === 'up' ? -1 : k === 'down' ? 1 : k === 'chup' ? -page : k === 'chdown' ? page : 0;
    if (this.column === 'rail') {
      if (k === 'right') this.column = 'categories';
      else if (k === 'ok' && first) { this.openSetup(); return true; }
    } else if (this.column === 'categories') {
      if (step) {
        this.catFocus = Math.max(0, Math.min(this.categories.length - 1, this.catFocus + step));
        this.showCategory(this.catFocus);
      } else if (k === 'left') this.column = 'rail';
      else if (k === 'right' || (k === 'ok' && first)) this.column = 'channels';
    } else {
      var members = this.categories[this.shownCat].members;
      if (step) this.focus = Math.max(0, Math.min(members.length - 1, this.focus + step));
      else if (k === 'left') { this.column = 'categories'; this.catFocus = this.shownCat; }
      else if (k === 'ok') {
        if (!first) return true;
        var index = members[this.focus];
        var view = deps.playback.view();
        if (index === this.currentIndex && view.status !== 'failed' && view.status !== 'idle') {
          // The channel already on: the list closes and its banner shows.
          this.listOpen = false;
          this.showBanner();
        } else {
          this.tune(index, t, 'list');
        }
        return true;
      }
    }
    refresh();
    return true;
  }

  render(): string {
    if (!this.channels.length) {
      return '<div class="screen-message"><div class="big">' + esc(this.loading ? this.loadMessage : this.loadMessage || 'No channels') + '</div>' +
        (this.loading ? '' : '<div class="small">OK: Setup · Back: home</div>') + '</div>';
    }
    var view = deps.playback.view();
    var shownChannel = this.channels[this.currentIndex] || null;
    var html = '';
    if (this.listOpen) {
      var cat = this.categories[this.shownCat];
      var n = cat.members.length;
      html += '<div class="mtv-list"><div class="mtv-head"><span class="mtv-title">' + esc(cat.name) + '</span><span class="mtv-count">' +
        n + (n === 1 ? ' channel' : ' channels') + '</span><span class="mtv-clock">' + clock() + '</span></div>';
      html += '<div class="mtv-rail"><div class="mtv-tile' + (this.column === 'rail' ? ' focus' : '') + '">' + GEAR + '</div><div class="mtv-tile-label">Settings</div></div>';
      html += '<div class="mtv-cats">';
      var ct = windowTop(this.catFocus, this.categories.length);
      for (var c = ct; c < Math.min(this.categories.length, ct + LIST_ROWS); c++) {
        var focusedCat = this.column === 'categories' && c === this.catFocus;
        html += '<div class="mtv-row' + (focusedCat ? ' focus' : c === this.shownCat ? ' shown' : '') + '"><span class="mtv-name">' + esc(this.categories[c].name) +
          '</span><span class="mtv-n">' + this.categories[c].members.length + '</span></div>';
      }
      html += '</div><div class="mtv-divider"></div><div class="mtv-chans">';
      var top = windowTop(this.focus, n);
      for (var i = top; i < Math.min(n, top + LIST_ROWS); i++) {
        var index = cat.members[i];
        html += '<div class="mtv-row' + (this.column === 'channels' && i === this.focus ? ' focus' : '') + '"><span class="mtv-mark">' + (index === this.currentIndex ? '▸' : '') +
          '</span><span class="mtv-num">' + (i + 1) + '</span><span class="mtv-name">' + esc(this.channels[index].name) + '</span></div>';
      }
      var hints = this.column === 'channels' ? 'OK: watch • ◀: categories • Back: leave'
        : this.column === 'categories' ? 'OK: open • ◀: settings • Back: leave' : 'OK: settings • ▶: categories • Back: leave';
      html += '</div><div class="mtv-hints">' + hints + '</div></div>';
    }
    var mine = view.channel === shownChannel && this.pendingPlay === null;
    var problem = mine && view.status === 'failed' ? view.problem : null;
    if (problem && shownChannel && !this.listOpen) html += this.reconnecting(shownChannel, problem);
    // Not twice: a retry and the reconnecting screen show the connection's reason themselves.
    if (view.notice && !this.listOpen && !problem && !view.retry) html += '<div class="corner-notice">' + esc(view.notice) + '</div>';
    if (shownChannel && !this.listOpen && now() < this.bannerUntil && !problem) {
      var status = now() < this.soundNoteUntil ? this.soundNote : mine && (view.status === 'playing' || view.status === 'stalled') ? view.message : '';
      html += '<div class="banner"><span class="num">' + shownChannel.number + '</span><div class="what"><div class="name">' + esc(shownChannel.name) + '</div>' +
        '<div class="group">' + esc(shownChannel.group || '') + '</div>' + (status ? '<div class="status">' + esc(status) + '</div>' : '') + '</div></div>';
    }
    return html;
  }

  /**
   * Android MotionTV's reconnecting screen, for a channel that could not be brought back: the channel as
   * the viewer knows it (logo, number, name), then the slow dots and "Reconnecting…" while MotionTV
   * brings it back by itself, or, for a channel the provider says is not on or this TV cannot play, the
   * reason's icon and title, still, with what the remote can do. Why, in small print at the bottom.
   */
  private reconnecting(channel: Channel, problem: NonNullable<PlaybackView['problem']>): string {
    var waiting = problem.healing && !problem.notOn;
    var icon = problemIcon(problem.kind);
    var logo = channel.entry.logo;
    var html = '<div class="rc-screen"><div class="rc-middle">';
    if (logo && failedLogos.indexOf(logo) < 0) html += '<img class="rc-logo" src="' + esc(logo) + '">';
    html += '<div class="rc-mark"><span class="rc-num">' + channel.number + '</span><span class="rc-name">' + esc(channel.name) + '</span></div>';
    if (waiting) html += '<div class="dots rc-dots"><i></i><i></i><i></i></div><div class="rc-word">Reconnecting…</div>';
    else html += '<div class="rc-icon">' + icon + '</div><div class="rc-word">' + esc(problem.title) + '</div>';
    var keys = '';
    if (problem.notOn) {
      var way = this.wayOut();
      var to = way ? this.channels[way.index] : null;
      keys = keyHint('OK', way && to ? way.verb + ' ' + to.number + ' · ' + to.name : 'Try again') + keyHint('▲ ▼', 'Change channel');
    } else if (!problem.healing) {
      keys = keyHint('▲ ▼', 'Change channel');
    }
    if (keys) html += '<div class="rc-keys">' + keys + '</div>';
    // An icon with the title in the middle has said the title already.
    var reason = waiting ? problem.title + ' ' + problem.hint : problem.hint;
    html += '</div><div class="rc-reason"><div class="rc-reason-row"><span class="rc-small-icon">' + icon + '</span>' +
      '<span class="rc-reason-text">' + esc(reason) + '</span></div></div></div>';
    return html;
  }

  /**
   * Where OK goes from the channel on, which is not on: another version of it ("ARRABIAA HD" for
   * "ARRABIAA FHD"), which a provider often still sends when one version is down, or else the channel
   * watched before; neither when it too was found not on a moment ago (Android MotionTV NotOnWayOut).
   */
  private wayOut(): WayOut | null {
    var channel = this.channels[this.currentIndex];
    if (!channel) return null;
    var key = this.currentIndex + ':' + this.previousIndex + ':' + this.notOn.join(',');
    if (key === this.wayOutKey) return this.wayOutFound;
    if (!this.versions) {
      this.versions = this.channels.map(function (c) {
        return { number: c.number, name: c.name, group: c.group, key: c.key, url: c.entry.url };
      });
    }
    var found: WayOut | null = null;
    var other = otherVersion(this.versions[this.currentIndex], this.versions, this.notOn);
    if (other) found = { verb: 'Watch', index: this.versions.indexOf(other) };
    else {
      var back = this.channels[this.previousIndex];
      if (back && this.previousIndex !== this.currentIndex && this.notOn.indexOf(back.key) < 0) found = { verb: 'Back to', index: this.previousIndex };
    }
    this.wayOutKey = key;
    this.wayOutFound = found;
    return found;
  }

  /** The waiting dots, with the reason and FluxTV's words while a channel is tried again; what the screen learnt. */
  after(): void {
    var view = deps.playback.view();
    var starting = this.pendingPlay !== null;
    var on = this.channels.length > 0 && !this.listOpen && (starting || view.busy);
    var retry = on && !starting ? view.retry : null;
    setBusy(on, retry ? retry.message : on && !starting ? view.busyText : '', retry ? problemIcon(retry.problem) : '');
    this.noteNotOn(view);
    this.watchLogos();
  }

  /** Keeps the channels found not on a moment ago: one shown so is added, one that plays leaves the list. */
  private noteNotOn(view: PlaybackView): void {
    var channel = view.channel;
    if (!channel) return;
    var at = this.notOn.indexOf(channel.key);
    if (view.status === 'failed' && view.problem && view.problem.notOn && at < 0) {
      this.notOn.push(channel.key);
      if (this.notOn.length > 50) this.notOn.shift();
    } else if (view.status === 'playing' && at >= 0) {
      this.notOn.splice(at, 1);
    }
  }

  /** A logo that does not load is taken away, and left out from then on. */
  private watchLogos(): void {
    var logos = root.querySelectorAll('img.rc-logo');
    for (var i = 0; i < logos.length; i++) {
      var img = logos[i] as HTMLImageElement;
      var drop = function (el: HTMLImageElement) {
        return function () {
          var src = el.getAttribute('src') || '';
          if (failedLogos.indexOf(src) < 0) failedLogos.push(src);
          if (el.parentNode) el.parentNode.removeChild(el);
        };
      }(img);
      if (img.complete && img.naturalWidth === 0) drop();
      else img.onerror = drop;
    }
  }
}

export function start(element: HTMLElement, d: Deps, first: Screen): void {
  root = element;
  deps = d;
  show(first);
  records.onChange(function () {
    if (!(current instanceof WatchScreen)) refresh();
  });
}

export function currentScreen(): Screen {
  return current;
}
