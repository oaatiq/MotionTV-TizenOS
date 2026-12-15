// The developer build's screens (decision D-07, docs/parity): the probe's home, its tests and
// measurements of phases 0 and 1, Setup with the lab and playback choices, the records and the device
// inventory. Deliberately plain, but readable from a sofa: large type, one strongly marked focus, and
// every action reachable with the arrows, OK and Back of any Samsung remote. Only the developer build
// (app/devmain) includes this module; viewers get Android MotionTV's screens alone (app/main).

import { Key } from '../platform/keys';
import { loginFromParts, serverLabel } from '../core/xtream';
import { redact, safeTarget } from '../core/redact';
import { secondConnectionAllowed } from './sources';
import { bufferPlan } from '../core/buffering';
import { settings, update, labBase, xtreamLogin, accountInLink } from './settings';
import { catalogue, runCase, exportToLab, CaseDef, RunContext } from './nettests';
import * as records from './records';
import { Inventory } from '../platform/device';
import { Screen, esc, show, refresh, getDeps } from './screen';

/** What only the probe's screens need: the device inventory and the tests' context. */
export interface ProbeDeps {
  inventory: () => Inventory | null;
  context: () => RunContext;
}

var probe: ProbeDeps;

export function useProbe(d: ProbeDeps): void {
  probe = d;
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
      if (phase === 'down' && !repeat && k === 'ok') getDeps().exit();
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
    var support = getDeps().playback.preloadSupport();
    var paused = getDeps().playback.preloadPaused();
    var when = s.preloadAfterPick ? 'while zapping, and after a channel picked from the list' : 'while zapping with CH+ and CH−';
    var where = !secondConnectionAllowed() ? 'not with this provider: one connection only'
      : support === false ? 'not on this TV: one player' : paused ? 'paused until the app restarts: ' + paused : when;
    rows.push({ kind: 'field', label: 'Next channel in advance', value: s.preloadNext ? 'on, ' + where : 'off: one connection at a time', ok: function () {
      // Off, then while zapping (the default), then also after a pick from the list (opt-in), then off.
      var was = settings();
      if (!was.preloadNext) update({ preloadNext: true, preloadAfterPick: false });
      else if (!was.preloadAfterPick) update({ preloadAfterPick: true });
      else update({ preloadNext: false, preloadAfterPick: false });
      getDeps().playback.preloadAgain();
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
    var ctx = probe.context();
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
        var inv = probe.inventory();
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
