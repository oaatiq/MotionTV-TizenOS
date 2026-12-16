// The parts of Settings after Playlists, as Android MotionTV's on a TV (ui/admin/AdminScreen.kt,
// TvSettingsLayout.kt, StartChannelUi.kt): the PIN asked before Settings opens, Channels & favorites,
// Preferences in two panes (the settings at the left, at the right the panel about the one in focus),
// the channels to choose the one MotionTV opens on, and Diagnostics. Sizes are Android's at 2 px per
// dp and per sp; Settings keeps them whatever Text size on TV says.
//
// What is not here, and why (docs/parity/03): Even volume and Match refresh rate (D-04: AVPlay gives
// the app no sound to level and no control of the panel's refresh rate); Maximum quality (LIM-07: a
// change to how AVPlay is set up, to verify on a TV first); Start with the TV is guidance, as the TV
// itself opens the last app when it turns on (D-04).

import { Key } from '../platform/keys';
import { tvTime } from '../platform/timeFormat';
import { Channel } from './sources';
import {
  activePlaylist, playlistById, favoritesOnly, setFavoritesOnly, toggleFavorite, textSizePercent, setTextSizePercent,
  programmeInList, setProgrammeInList, tidyNames, setTidyNames, openOnChosenChannel, setOpenOnChosenChannel,
  refreshIntervalHours, setRefreshHours, adminPin, setAdminPin, chooseStartChannel, TEXT_SIZES
} from './playlists';
import { settings, update as updateSettings } from './settings';
import { startChannelState, firstChoiceOf, channelAtNumber, StartChannelState } from '../core/startChannel';
import { NameShower } from '../core/names';
import { channelRow, CHECK_ICON } from './listView';
import { streamRequestFor } from '../core/streamRequest';
import * as records from './records';
import { Form } from './form';
import { esc, refresh } from './screen';

/** What the pages need of TV. */
export interface SettingsData {
  /** The channels of the playlist on TV, and its id. */
  channels: () => Channel[];
  playlistId: () => string | null;
  /** Those TV goes through: in favorites-only mode, the favorites. */
  lineup: () => Channel[];
  channelOn: () => Channel | null;
  version: () => string;
}

/** One part of Settings drawn in the page. */
export interface Page {
  render(): string;
  key(k: Key, phase: 'down' | 'up', repeat: boolean): boolean;
  after?(): void;
  isTyping?(): boolean;
}

/** The app's own name for the provider (HttpClient.DEFAULT_USER_AGENT). */
export var DEFAULT_USER_AGENT = 'MotionTV/1.0';

/** The screen's width inside the overscan. */
var WIDTH = 1728;

/** U+FE0E: the plain sign, never an emoji. */
var LEFT = '◀︎';
var RIGHT = '▶︎';

var ARROW_LEFT = '<svg viewBox="0 0 24 24"><path d="M15.41 16.59L10.83 12l4.58-4.59L14 6l-6 6 6 6 1.41-1.41z"/></svg>';
var ARROW_RIGHT = '<svg viewBox="0 0 24 24"><path d="M8.59 16.59L13.17 12 8.59 7.41 10 6l6 6-6 6-1.41-1.41z"/></svg>';

function hint(text: string): string {
  return '<div class="mtv-admin-hint">' + esc(text).replace(/ {2}/g, '&nbsp;&nbsp;') + '</div>';
}

function crumb(path: string[]): string {
  return '<div class="mtv-crumb">' + esc(path.join('  ›  ') + '  ›').replace(/ {2}/g, '&nbsp;&nbsp;') + '</div>';
}

function favoritesOf(playlistId: string | null): string[] {
  var p = playlistId ? playlistById(playlistId) : null;
  return p ? p.favorites : [];
}

// ---- the PIN asked before Settings opens (PinGate) ----

export class PinGate implements Page {
  private form = new Form();
  private pin = '';
  private wrong = false;

  constructor(private unlock: () => void, private cancel: () => void) {}

  private tryPin(): void {
    if (this.pin === adminPin()) this.unlock();
    else {
      this.wrong = true;
      refresh();
    }
  }

  isTyping(): boolean { return this.form.isTyping(); }
  after(): void { this.form.after(); }

  key(k: Key, phase: 'down' | 'up', repeat: boolean): boolean {
    if (this.form.isTyping()) return this.form.key(k, phase, repeat);
    if (k === 'back') {
      if (phase === 'down' && !repeat) this.cancel();
      return true;
    }
    this.form.key(k, phase, repeat);
    return true;
  }

  render(): string {
    var self = this;
    var f = this.form;
    f.begin();
    // Android draws PinGate before Settings' overscan padding: its field is 35 % of the whole screen.
    var html = '<div class="mtv-pin"><div class="mtv-section-title">Enter settings PIN</div>' +
      f.field({
        id: 'pin', label: 'PIN', value: this.pin, password: true, digits: true, max: 8, width: Math.round(1920 * 0.35),
        set: function (v) { self.pin = v; self.wrong = false; },
        done: function () { self.tryPin(); }
      });
    // In the warning colour, and in words.
    if (this.wrong) html += '<div class="mtv-pin-wrong">Incorrect PIN</div>';
    html += '<div class="mtv-btn-row mtv-pin-buttons">' + f.button('unlock', 'Unlock', function () { self.tryPin(); }) +
      f.button('cancel', 'Cancel', function () { self.cancel(); }, true) + '</div></div>';
    f.end();
    return html;
  }
}

// ---- a list of channels, a window of it drawn (LazyColumn) ----

class ChannelWindow {
  focus = 0;
  scroll = 0;
  viewHeight = 440;
  private heights: number[] = [];
  private tops: number[] = [];
  private of: Channel[] | null = null;

  private measure(channels: Channel[]): void {
    if (this.of === channels) return;
    this.of = channels;
    this.heights = [];
    this.tops = [];
    var top = 0;
    for (var i = 0; i < channels.length; i++) {
      var logo = channels[i].entry.logo;
      var h = logo && !/^\s*$/.test(logo) ? 136 : 100;
      this.tops.push(top);
      this.heights.push(h);
      top += h;
    }
    this.tops.push(top);
  }

  /** The focused row brought into view, with as little scrolling as it takes; [atTop]: put it at the top. */
  show(channels: Channel[], atTop?: boolean): void {
    this.measure(channels);
    if (!channels.length) return;
    this.focus = Math.max(0, Math.min(channels.length - 1, this.focus));
    var top = this.tops[this.focus];
    var h = this.heights[this.focus];
    if (atTop) this.scroll = top;
    else if (top < this.scroll) this.scroll = top;
    else if (top + h > this.scroll + this.viewHeight) this.scroll = top + h - this.viewHeight;
    this.scroll = Math.max(0, Math.min(this.scroll, this.tops[channels.length] - this.viewHeight));
  }

  render(channels: Channel[], row: (c: Channel, focused: boolean) => string, focused: boolean): string {
    this.measure(channels);
    var first = 0;
    while (first < channels.length - 1 && this.tops[first + 1] <= this.scroll) first++;
    var html = '<div class="mtv-set-rows" style="top:' + (this.tops[first] - this.scroll) + 'px">';
    for (var i = first; i < channels.length && this.tops[i] < this.scroll + this.viewHeight; i++) html += row(channels[i], focused && i === this.focus);
    return html + '</div>';
  }

  /** After the draw: the height the window really has, and the focus kept in it. */
  after(id: string): boolean {
    var box = document.getElementById(id);
    if (!box || !box.clientHeight || box.clientHeight === this.viewHeight) return false;
    this.viewHeight = box.clientHeight;
    return true;
  }
}

function settingsRow(c: Channel, name: { text: string; badge: string | null }, focused: boolean, current: boolean, favorite: boolean, checked: boolean): string {
  return channelRow({
    number: c.number, name: name, logo: c.entry.logo, current: current, favorite: favorite, focused: focused,
    twoLines: false, programme: null, nowMs: 0, moreHint: false, checked: checked
  });
}

// ---- Channels & favorites (ChannelsSection) ----

export class ChannelsPage implements Page {
  private form = new Form();
  private inList = false;
  private list = new ChannelWindow();

  constructor(private data: SettingsData) {}

  after(): void {
    if (this.list.after('mtv-set-list')) {
      this.list.show(this.data.channels());
      refresh();
    }
  }

  key(k: Key, phase: 'down' | 'up', repeat: boolean): boolean {
    var channels = this.data.channels();
    if (this.inList) {
      if (phase !== 'down') return true;
      if (k === 'up' || k === 'down') {
        if (k === 'up' && this.list.focus === 0) {
          this.inList = false;
        } else {
          this.list.focus = Math.max(0, Math.min(channels.length - 1, this.list.focus + (k === 'up' ? -1 : 1)));
          this.list.show(channels);
        }
        refresh();
        return true;
      }
      if (k === 'ok' && !repeat) {
        var c = channels[this.list.focus];
        var id = this.data.playlistId();
        if (c && id) toggleFavorite(id, c.stableId);
        refresh();
        return true;
      }
      return k === 'left' || k === 'right';
    }
    if (k === 'back') return false;
    if (k === 'down' && phase === 'down' && channels.length) {
      this.inList = true;
      this.list.show(channels);
      refresh();
      return true;
    }
    this.form.key(k, phase, repeat);
    return true;
  }

  render(): string {
    var channels = this.data.channels();
    var p = activePlaylist();
    var f = this.form;
    f.begin();
    var html = crumb(['Settings']) + '<div class="mtv-section-title">Channels &amp; favorites</div><div class="mtv-set-page">';
    if (p) html += '<div class="mtv-set-muted">Favorites of “' + esc(p.name) + '”: each playlist keeps its own.</div>';
    html += '<div class="mtv-set-gap"></div>' + f.toggle('only', 'Show only favorite channels', favoritesOnly(), function () {
      setFavoritesOnly(!favoritesOnly());
      refresh();
    }, Math.round(WIDTH * 0.7)).replace('mtv-toggle focus', this.inList ? 'mtv-toggle' : 'mtv-toggle focus');
    html += '<div class="mtv-set-small" style="width:' + Math.round(WIDTH * 0.8) + 'px">TV then lists only the channels marked ★. With none marked, it still shows them all.</div>' +
      '<div class="mtv-set-muted">OK: add or remove a favorite ★</div>';
    if (!channels.length) {
      html += '<div class="mtv-set-empty">No channels yet. Add a playlist first.</div>';
    } else {
      var favorites = favoritesOf(this.data.playlistId());
      var inList = this.inList;
      html += '<div class="mtv-set-list" id="mtv-set-list" style="width:' + Math.round(WIDTH * 0.8) + 'px">' +
        this.list.render(channels, function (c, focused) {
          return settingsRow(c, { text: c.name, badge: null }, focused, false, favorites.indexOf(c.stableId) >= 0, false);
        }, inList) + '</div>';
    }
    f.end();
    return html + '</div>' + hint('Back: Settings');
  }
}

// ---- Preferences in two panes (TvSettingsList) ----

type Kind =
  | { kind: 'toggle'; on: boolean; flip: (on: boolean) => void }
  | { kind: 'choice'; options: string[]; selected: number; notes?: (string | null)[]; shown?: string[]; select: (i: number) => void }
  | { kind: 'edit'; value: string }
  | { kind: 'info'; value: string };

interface Item {
  key: string;
  label: string;
  title?: string;
  description: string;
  type: Kind;
  note?: string | null;
  /** What OK does on a choice instead of the next option, and what the hint calls it. */
  onOk?: () => void;
  okHint?: string;
  /** The panel's own part: a field and buttons (an edit), or more words. */
  panel?: (form: Form) => string;
}

/** The key of When MotionTV opens, where the focus comes back from its channels. */
export var OPENS_ON_KEY = 'opensOn';

var TIDY_NAMES_DESCRIPTION = 'Names written all in capitals, such as “POP MASRAHIYAT”, read “Pop Masrahiyat”: quicker to read, ' +
  'and more of a long name fits. Initials and codes stay as they are (MBC, HD, 2M).';

/** The channel When MotionTV opens gives, as the channel list shows it: "2  Big Buck Bunny". */
export function channelLabel(c: Channel): string {
  return c.number + '  ' + new NameShower(null, tidyNames()).show(c.name).text;
}

/** Where When MotionTV opens stands for the playlist on TV (StartChannelInfo). */
export interface StartChannelInfo {
  openOnChosen: boolean;
  chosen: Channel | null;
  chosenLabel: string | null;
  state: StartChannelState;
  lineup: Channel[];
}

export function startChannelInfo(data: SettingsData): StartChannelInfo {
  var id = data.playlistId();
  var p = id ? playlistById(id) : null;
  var chosenId = p ? p.startChannelStableId : null;
  var channels = data.channels();
  var lineup = data.lineup();
  var chosen: Channel | null = null;
  if (chosenId !== null) for (var i = 0; i < channels.length; i++) if (channels[i].stableId === chosenId) chosen = channels[i];
  return {
    openOnChosen: openOnChosenChannel(),
    chosen: chosen,
    chosenLabel: chosen ? channelLabel(chosen) : null,
    state: startChannelState(openOnChosenChannel(), chosenId, channels, lineup),
    lineup: lineup
  };
}

/** When MotionTV opens in a few words, for the Settings menu: "Last channel", or the channel chosen. */
export function opensOnSummary(data: SettingsData): string {
  if (!openOnChosenChannel()) return 'Last channel';
  var info = startChannelInfo(data);
  return info.chosenLabel || 'A chosen channel';
}

/** What stands in the way of opening on the chosen channel, in full (startChannelWarning). */
function startChannelWarning(info: StartChannelInfo): string | null {
  switch (info.state) {
    case 'NONE_CHOSEN': return 'No channel is chosen for this playlist yet, so MotionTV opens on the last channel. Press OK to choose one.';
    case 'NOT_SHOWN': return info.chosenLabel + ' is not among the favorites MotionTV shows, so it opens on the last channel. ' +
      'Choose another, or make it a favorite in Channels & favorites.';
    case 'GONE': return 'The channel chosen is no longer in the playlist, so MotionTV opens on the last channel. Choose another.';
    default: return null;
  }
}

function shortWarning(state: StartChannelState): string | null {
  switch (state) {
    case 'NONE_CHOSEN': return 'None chosen yet';
    case 'NOT_SHOWN': return 'Not a favorite';
    case 'GONE': return 'Not in the playlist';
    default: return null;
  }
}

/**
 * Preferences › When MotionTV opens, A chosen channel picked (setOpenOnChosenChannel): never without
 * a channel; with none chosen that the lineup still has, the one on now, else the last one watched.
 */
export function pickOpenOnChosen(data: SettingsData, on: boolean): void {
  var id = data.playlistId();
  var p = id ? playlistById(id) : null;
  var lineup = data.lineup();
  var kept = false;
  if (p && p.startChannelStableId !== null) for (var i = 0; i < lineup.length; i++) if (lineup[i].stableId === p.startChannelStableId) kept = true;
  if (on && !kept && p && id) {
    var on2 = data.channelOn();
    var first = firstChoiceOf(lineup, on2 ? on2.stableId : null, p.lastChannelStableId);
    if (first) {
      chooseStartChannel(id, first.stableId);
      return;
    }
  }
  setOpenOnChosenChannel(on);
}

export class PreferencesPage implements Page {
  private selected = 0;
  private inPanel = false;
  private form = new Form();
  private userAgent = '';
  private pin = '';

  constructor(private data: SettingsData, private chooseChannel: () => void) {}

  /** Preferences opens at its first setting, or back from the channels of When MotionTV opens, on it. */
  open(key: string | null): void {
    this.inPanel = false;
    this.selected = 0;
    var items = this.items();
    for (var i = 0; i < items.length; i++) if (items[i].key === key) this.selected = i;
    var ua = settings().userAgent;
    this.userAgent = ua === DEFAULT_USER_AGENT ? '' : ua;
    this.pin = '';
  }

  private items(): Item[] {
    var self = this;
    var data = this.data;
    var sizes = TEXT_SIZES;
    var refreshHours = [6, 12, 24];
    var info = startChannelInfo(data);
    var warning = startChannelWarning(info);
    var ua = settings().userAgent;
    return [
      {
        key: 'textSize', label: 'Text size on TV',
        description: 'The size of the letters while watching: the channel list, the banner and the messages. Settings keeps its own size.',
        type: {
          kind: 'choice', options: ['Normal', 'Large', 'Extra large'], selected: Math.max(0, sizes.indexOf(textSizePercent())),
          select: function (i) { setTextSizePercent(sizes[i]); }
        },
        // A channel row as TV shows it at the size chosen.
        panel: function () {
          return '<div class="mtv-set-preview" style="font-size:' + Math.round(44 * textSizePercent() / 100) + 'px">12&nbsp;&nbsp;&nbsp;Channel name, as the channel list shows it</div>';
        }
      },
      {
        key: 'programmeInList', label: 'What is on, in the list', title: 'Show what is on in the channel list',
        description: 'The programme on now, in smaller grey letters after each channel name, when the programme guide has it.',
        type: { kind: 'toggle', on: programmeInList(), flip: setProgrammeInList }
      },
      {
        key: 'tidyNames', label: 'Tidy capitals', title: 'Tidy capitals in channel names',
        description: TIDY_NAMES_DESCRIPTION,
        type: { kind: 'toggle', on: tidyNames(), flip: setTidyNames }
      },
      {
        // D-04: a Samsung TV opens the app last used by itself, where it has the setting; MotionTV cannot.
        // LIM-16: many 2019–2020 TVs reopen only store and built-in apps that way, not ones installed from a
        // computer (Developer Mode), and only when the app was on screen as the TV went off.
        key: 'startOnBoot', label: 'Start with the TV', title: 'Start MotionTV when the TV turns on',
        description: 'A Samsung TV can open the app last used when it turns on: on the TV, ' +
          'Settings › General › Smart Features › Autorun Last App, where the TV has it. Turn the TV off with MotionTV on screen. ' +
          'Many TVs do this only for apps from the Samsung store, not for apps installed from a computer, as MotionTV is for now. ' +
          'If it does not open, put MotionTV first on the TV\'s home screen. MotionTV opens on the channel Opens on says.',
        type: { kind: 'info', value: 'On the TV' }
      },
      {
        key: OPENS_ON_KEY, label: 'Opens on', title: 'When MotionTV opens',
        description: 'The channel MotionTV shows each time it opens: from the TV\'s home screen, and when the TV turns on or wakes.',
        type: {
          kind: 'choice', options: ['Last channel', 'A chosen channel'], selected: info.openOnChosen ? 1 : 0,
          notes: ['The one watched last', info.chosenLabel && info.state === 'CHOSEN' ? 'Always ' + info.chosenLabel : 'The same one every time'],
          shown: ['Last channel', info.chosenLabel || 'A chosen channel'],
          select: function (i) { pickOpenOnChosen(data, i === 1); }
        },
        note: shortWarning(info.state),
        onOk: function () { self.chooseChannel(); },
        okHint: 'choose',
        panel: function () {
          return '<div class="mtv-set-text">' + esc(info.openOnChosen ? 'OK: choose another channel, from the list of channels.' :
            'OK: choose the channel from the list, to open on it every time.') + '</div>' +
            (warning ? '<div class="mtv-set-warning">' + esc(warning) + '</div>' : '');
        }
      },
      {
        key: 'refresh', label: 'Playlist refresh', title: 'Automatic playlist refresh',
        description: 'How often the playlist in use is downloaded again, for the channels the provider adds or moves. Channel numbers and favorites stay as they are.',
        type: {
          kind: 'choice', options: ['Every 6 hours', 'Every 12 hours', 'Every 24 hours'], selected: Math.max(0, refreshHours.indexOf(refreshIntervalHours())),
          select: function (i) { setRefreshHours(refreshHours[i]); }
        }
      },
      {
        key: 'userAgent', label: 'Player name',
        description: 'The name MotionTV gives the provider. Some only serve players they know: enter the one they give, for example VLC/3.0.20. Empty: ' + DEFAULT_USER_AGENT + '.',
        type: { kind: 'edit', value: ua && ua !== DEFAULT_USER_AGENT ? ua : 'MotionTV\'s own' },
        panel: function (f) {
          return f.field({
            id: 'ua', label: 'User-Agent', value: self.userAgent, placeholder: DEFAULT_USER_AGENT, max: 200,
            set: function (v) { self.userAgent = v; }
          }) + '<div class="mtv-btn-row mtv-set-buttons">' +
            f.button('ua-save', 'Save', function () { self.saveUserAgent(self.userAgent); }) +
            f.button('ua-own', 'Use MotionTV\'s own', function () { self.userAgent = ''; self.saveUserAgent(''); }, true) + '</div>';
        }
      },
      {
        key: 'pin', label: 'Settings PIN',
        description: 'Asked before Settings opens, so that only whoever knows it can change the playlists and preferences. Digits only, up to 8. Optional.',
        type: { kind: 'edit', value: adminPin() ? 'Set' : 'None' },
        panel: function (f) {
          return f.field({
            id: 'new-pin', label: 'New PIN (digits)', value: self.pin, digits: true, max: 8, width: 520,
            set: function (v) { self.pin = v; }
          }) + '<div class="mtv-btn-row mtv-set-buttons">' +
            f.button('pin-save', 'Save PIN', function () { setAdminPin(self.pin); self.pin = ''; self.backToList(); }) +
            f.button('pin-clear', 'Clear PIN', function () { setAdminPin(''); self.pin = ''; self.backToList(); }, true) + '</div>';
        }
      }
    ];
  }

  private saveUserAgent(value: string): void {
    var v = value.replace(/^\s+|\s+$/g, '');
    updateSettings({ userAgent: v || DEFAULT_USER_AGENT });
    this.backToList();
  }

  private backToList(): void {
    this.inPanel = false;
    refresh();
  }

  isTyping(): boolean { return this.form.isTyping(); }
  after(): void { this.form.after(); }

  key(k: Key, phase: 'down' | 'up', repeat: boolean): boolean {
    var items = this.items();
    var item = items[this.selected];
    if (this.inPanel) {
      if (this.form.isTyping()) return this.form.key(k, phase, repeat);
      if (phase !== 'down') return true;
      if (k === 'back' || (k === 'left' && this.form.onFirstOfLine() && !repeat)) {
        if (k === 'left' && !this.form.onFirstOfLine()) return this.form.key(k, phase, repeat);
        this.backToList();
        return true;
      }
      this.form.key(k, phase, repeat);
      return true;
    }
    if (phase !== 'down') return k !== 'back';
    if (k === 'back') return false;
    var t = item.type;
    if (k === 'up' || k === 'down') {
      this.selected = Math.max(0, Math.min(items.length - 1, this.selected + (k === 'up' ? -1 : 1)));
      refresh();
      return true;
    }
    if (t.kind === 'choice' && (k === 'left' || k === 'right')) {
      var to = t.selected + (k === 'left' ? -1 : 1);
      if (to >= 0 && to < t.options.length) t.select(to);
      refresh();
      return true;
    }
    if (k === 'ok' && !repeat) {
      if (t.kind === 'toggle') t.flip(!t.on);
      else if (t.kind === 'choice') {
        if (item.onOk) item.onOk();
        else t.select((t.selected + 1) % t.options.length);
      } else if (t.kind === 'edit') this.enterPanel();
      refresh();
      return true;
    }
    if (k === 'right' && !repeat && t.kind === 'edit') {
      this.enterPanel();
      return true;
    }
    return true;
  }

  private enterPanel(): void {
    this.inPanel = true;
    this.form.focus = '';
    refresh();
  }

  render(): string {
    var items = this.items();
    if (this.selected >= items.length) this.selected = items.length - 1;
    var html = crumb(['Settings']) + '<div class="mtv-admin-body mtv-set-body"><div class="mtv-menu"><div class="mtv-section-title mtv-set-title">Preferences</div>';
    for (var i = 0; i < items.length; i++) html += this.row(items[i], i === this.selected && !this.inPanel);
    var item = items[this.selected];
    html += '</div><div class="mtv-panel"><div class="mtv-panel-head"><span class="mtv-panel-title">' + esc(item.title || item.label) + '</span></div>' +
      '<div class="mtv-panel-content"><div class="mtv-panel-text">' + esc(item.description) + '</div>';
    var t = item.type;
    if (t.kind === 'choice') {
      html += '<div class="mtv-set-options">';
      for (var o = 0; o < t.options.length; o++) {
        var note = t.notes ? t.notes[o] : null;
        html += '<div class="mtv-set-option' + (o === t.selected ? ' chosen' : '') + '"><span class="mtv-set-check">' + (o === t.selected ? CHECK_ICON : '') + '</span>' +
          '<span><span class="mtv-set-option-text">' + esc(t.options[o]) + '</span>' + (note ? '<span class="mtv-set-option-note">' + esc(note) + '</span>' : '') + '</span></div>';
      }
      html += '</div>';
    }
    var f = this.form;
    f.begin();
    if (item.panel) html += '<div class="mtv-set-panel-part">' + item.panel(f) + '</div>';
    f.end();
    if (!this.inPanel) f.focus = '';
    html = html.replace(/mtv-(field-box|btn) focus/g, this.inPanel ? 'mtv-$1 focus' : 'mtv-$1');
    var keys = this.inPanel ? LEFT + ' or Back: return to the list' : this.listHint(item);
    return html + '</div><div class="mtv-panel-hint">' + esc(keys).replace(/ {2}/g, '&nbsp;&nbsp;') + '</div></div></div>';
  }

  /** What the remote does on [item]'s line (listHint). */
  private listHint(item: Item): string {
    var t = item.type;
    var keys: string;
    if (t.kind === 'toggle') keys = 'OK: turn ' + (t.on ? 'off' : 'on');
    else if (t.kind === 'choice') keys = item.onOk ? LEFT + ' ' + RIGHT + ': change   •   OK: ' + item.okHint : LEFT + ' ' + RIGHT + ' or OK: change';
    else if (t.kind === 'edit') keys = 'OK or ' + RIGHT + ': change';
    else return 'Back: Settings';
    return keys + '   •   Back: Settings';
  }

  /** One setting's line (TvSettingRow): its label and note, its state at the right. */
  private row(item: Item, focused: boolean): string {
    var t = item.type;
    var html = '<div class="mtv-set-row' + (focused ? ' focus' : '') + '"><span class="mtv-set-label-box"><span class="mtv-set-label">' + esc(item.label) + '</span>' +
      (item.note ? '<span class="mtv-set-note">' + esc(item.note) + '</span>' : '') + '</span>';
    if (t.kind === 'toggle') {
      html += '<span class="mtv-set-value">' + (t.on ? 'On' : 'Off') + '</span><span class="mtv-switch' + (t.on ? ' on' : '') + '"><i></i></span>';
    } else if (t.kind === 'choice') {
      var shown = t.shown ? t.shown[t.selected] : t.options[t.selected];
      html += '<span class="mtv-set-arrow' + (focused ? (t.selected > 0 ? ' on' : ' dim') : '') + '">' + ARROW_LEFT + '</span>' +
        '<span class="mtv-set-value limited">' + esc(shown || '') + '</span>' +
        '<span class="mtv-set-arrow' + (focused ? (t.selected < t.options.length - 1 ? ' on' : ' dim') : '') + '">' + ARROW_RIGHT + '</span>';
    } else if (t.kind === 'edit') {
      html += '<span class="mtv-set-value limited">' + esc(t.value) + '</span><span class="mtv-set-chevron">' + ARROW_RIGHT + '</span>';
    } else {
      html += '<span class="mtv-set-value limited">' + esc(t.value) + '</span>';
    }
    return html + '</div>';
  }
}

// ---- the channels to choose the one MotionTV opens on (StartChannelSection) ----

/** How long a number typed in the list stays, for the next digit to add to it. */
var NUMBER_KEPT_MS = 1500;
var MAX_DIGITS = 5;

export class StartChannelPage implements Page {
  private list = new ChannelWindow();
  private typed = '';
  private typedTimer: any = null;

  constructor(private data: SettingsData, private done: () => void) {}

  /** The list starts on the channel chosen, else the one A chosen channel would take. */
  open(): void {
    var info = startChannelInfo(this.data);
    var lineup = info.lineup;
    var start: Channel | null = null;
    if (info.chosen) for (var i = 0; i < lineup.length; i++) if (lineup[i] === info.chosen) start = info.chosen;
    if (!start) {
      var id = this.data.playlistId();
      var p = id ? playlistById(id) : null;
      var on = this.data.channelOn();
      start = firstChoiceOf(lineup, on ? on.stableId : null, p ? p.lastChannelStableId : null);
    }
    this.list.focus = Math.max(0, start ? lineup.indexOf(start) : 0);
    // Two rows above it in sight, as Android's list starts (firstVisibleItemIndex − 2).
    this.list.scroll = 0;
    this.list.show(lineup);
    this.typed = '';
  }

  after(): void {
    if (this.list.after('mtv-set-list')) {
      this.list.show(this.data.lineup());
      refresh();
    }
  }

  key(k: Key, phase: 'down' | 'up', repeat: boolean): boolean {
    var lineup = this.data.lineup();
    if (phase !== 'down') return k !== 'back';
    if (k === 'back') return false;
    if (/^[0-9]$/.test(k)) {
      this.typed = (this.typed + k).slice(-MAX_DIGITS);
      var to = channelAtNumber(lineup, this.typed);
      if (to) {
        this.list.focus = lineup.indexOf(to);
        this.list.show(lineup);
      }
      clearTimeout(this.typedTimer);
      var self = this;
      this.typedTimer = setTimeout(function () { self.typed = ''; refresh(); }, NUMBER_KEPT_MS);
      refresh();
      return true;
    }
    if (k === 'up' || k === 'down') {
      this.list.focus = Math.max(0, Math.min(lineup.length - 1, this.list.focus + (k === 'up' ? -1 : 1)));
      this.list.show(lineup);
      refresh();
      return true;
    }
    if (k === 'ok' && !repeat && lineup[this.list.focus]) {
      var id = this.data.playlistId();
      if (id) chooseStartChannel(id, lineup[this.list.focus].stableId);
      this.done();
      return true;
    }
    return true;
  }

  render(): string {
    var info = startChannelInfo(this.data);
    var lineup = info.lineup;
    var on = this.data.channelOn();
    var favorites = favoritesOf(this.data.playlistId());
    var shower = new NameShower(null, tidyNames());
    var html = crumb(['Settings', 'Preferences']) + '<div class="mtv-set-head"><div class="mtv-section-title">Choose the channel MotionTV opens on</div>' +
      (this.typed ? '<div class="mtv-set-typed">' + esc(this.typed) + '</div>' : '') + '</div>' +
      '<div class="mtv-set-page"><div class="mtv-set-text">Each time MotionTV opens, from the TV\'s home screen or when the TV turns on or wakes, it shows this channel.</div>';
    if (!lineup.length) {
      html += '<div class="mtv-set-empty">No channels yet. Add a playlist first.</div></div>' + hint('Back: Preferences');
      return html;
    }
    html += '<div class="mtv-set-list" id="mtv-set-list" style="width:' + Math.round(WIDTH * 0.8) + 'px">' +
      this.list.render(lineup, function (c, focused) {
        var shown = shower.show(c.name);
        return settingsRow(c, { text: shown.text, badge: shown.badge }, focused, !!on && c.stableId === on.stableId,
          favorites.indexOf(c.stableId) >= 0, info.openOnChosen && !!info.chosen && c.stableId === info.chosen.stableId);
      }, true) + '</div></div>';
    return html + hint('OK: open on this channel   •   0–9: go to a channel number   •   Back: Preferences');
  }
}

// ---- Diagnostics (DiagnosticsSection) ----

interface HistoryEntry {
  at: string;
  kind: string;
  channel: string;
  message: string;
}

function two(n: number): string { return (n < 10 ? '0' : '') + n; }

/** Diagnostics' history: to the second, as a log is read ("12-15 17:43:05"). */
function historyTime(at: string): string {
  var ms = new Date(at).getTime();
  if (isNaN(ms)) return at;
  var d = tvTime(ms);
  return two(d.getUTCMonth() + 1) + '-' + two(d.getUTCDate()) + ' ' + two(d.getUTCHours()) + ':' + two(d.getUTCMinutes()) + ':' + two(d.getUTCSeconds());
}

/** The stream facts AVPlay gave when the channel last played: its tune record. */
function lastTuneOf(channel: Channel | null): any {
  if (!channel) return null;
  var all = records.allResults();
  for (var i = all.length - 1; i >= 0; i--) {
    var r = all[i];
    if (r && r.kind === 'tune' && r.channel === channel.name && r.outcome === 'played') return r;
  }
  return null;
}

function streamOf(tune: any, type: string): any {
  var streams = tune && tune.streams;
  if (!streams || !streams.length) return null;
  for (var i = 0; i < streams.length; i++) if (String(streams[i].type).toUpperCase() === type && streams[i].info && typeof streams[i].info === 'object') return streams[i].info;
  return null;
}

function valueOf(info: any, pattern: RegExp): string | null {
  if (!info) return null;
  for (var k in info) if (Object.prototype.hasOwnProperty.call(info, k) && pattern.test(k) && info[k] !== '' && info[k] !== null) return String(info[k]);
  return null;
}

export class DiagnosticsPage implements Page {
  private form = new Form();
  private reachability: string | null = null;
  private historyFocus = -1;
  private historyScroll = 0;

  constructor(private data: SettingsData) {}

  open(): void {
    this.reachability = null;
    this.historyFocus = -1;
    this.historyScroll = 0;
    // As Android's first.requestFocus(): drawn focused from the start, not after the first key.
    this.form.focus = 'check';
  }

  private history(): HistoryEntry[] {
    var out: HistoryEntry[] = [];
    var all = records.allResults();
    for (var i = 0; i < all.length; i++) {
      var r = all[i];
      if (r && r.kind === 'tune') {
        out.push({
          at: r.at, kind: 'channel', channel: r.channel || '',
          message: r.outcome === 'played' ? 'Picture in ' + (r.firstReportFromTuneMs !== null && r.firstReportFromTuneMs !== undefined ? r.firstReportFromTuneMs + ' ms' : '—') :
            'Did not play' + (r.errorCode ? ': ' + r.errorCode : '')
        });
      }
    }
    var log = records.allLog();
    for (var j = 0; j < log.length; j++) {
      if (log[j].level !== 'info') out.push({ at: log[j].at, kind: log[j].level === 'error' ? 'error' : 'warning', channel: '', message: log[j].message });
    }
    out.sort(function (a, b) { return a.at < b.at ? 1 : a.at > b.at ? -1 : 0; });
    return out.slice(0, 100);
  }

  private check(): void {
    var channel = this.data.channelOn();
    if (!channel) return;
    this.reachability = 'Checking…';
    refresh();
    var self = this;
    var done = false;
    var finish = function (ok: boolean) {
      if (done) return;
      done = true;
      self.reachability = ok ? 'Reachable' : 'Not reachable';
      refresh();
    };
    try {
      var req = streamRequestFor(channel.entry, settings().userAgent);
      var xhr = new XMLHttpRequest();
      xhr.open('GET', req.address, true);
      xhr.timeout = 10000;
      xhr.onreadystatechange = function () {
        if (xhr.readyState >= 2 && !done) {
          var ok = xhr.status >= 200 && xhr.status < 400;
          if (xhr.status !== 0 || xhr.readyState === 4) {
            finish(ok);
            try { xhr.abort(); } catch (e) { /* done with it */ }
          }
        }
      };
      xhr.onerror = function () { finish(false); };
      xhr.ontimeout = function () { finish(false); };
      xhr.send();
    } catch (e) {
      finish(false);
    }
  }

  key(k: Key, phase: 'down' | 'up', repeat: boolean): boolean {
    if (phase !== 'down') return k !== 'back';
    if (k === 'back') return false;
    var history = this.history();
    if (this.historyFocus >= 0) {
      if (k === 'up') {
        // ▲ from the newest entry goes back to Check this channel, not to Clear history.
        if (this.historyFocus === 0) {
          this.historyFocus = -1;
          this.form.focus = 'check';
        } else this.historyFocus--;
      } else if (k === 'down') {
        this.historyFocus = Math.min(history.length - 1, this.historyFocus + 1);
      }
      refresh();
      return true;
    }
    if (k === 'down' && history.length) {
      this.historyFocus = 0;
      refresh();
      return true;
    }
    this.form.key(k, phase, repeat);
    return true;
  }

  render(): string {
    var self = this;
    var f = this.form;
    var channel = this.data.channelOn();
    var tune = lastTuneOf(channel);
    var video = streamOf(tune, 'VIDEO');
    var audio = streamOf(tune, 'AUDIO');
    var width = valueOf(video, /^width$/i);
    var height = valueOf(video, /^height$/i);
    var rate = valueOf(video, /frame.?rate|^fps$/i);
    var bitrate = valueOf(video, /bit.?rate/i);
    var rows: [string, string][] = [
      ['MotionTV version', this.data.version()],
      ['Channel', channel ? channel.name : '—']
    ];
    if (this.reachability !== null) rows.push(['Reachability', this.reachability]);
    rows.push(
      ['Decoding', tune ? 'Hardware (the TV\'s player, AVPlay)' : '—'],
      ['Resolution', width && height ? width + '×' + height : '—'],
      ['Frame rate', rate ? parseFloat(rate) + ' fps' : '—'],
      ['Video codec', valueOf(video, /fourcc|codec/i) || '—'],
      ['Audio codec', valueOf(audio, /fourcc|codec/i) || '—'],
      ['Video bitrate', bitrate && parseInt(bitrate, 10) > 0 ? Math.round(parseInt(bitrate, 10) / 1000) + ' kbps' : '—'],
      ['Channel startup time', tune && (tune.channelSwitchMs || tune.startupMs) ? (tune.channelSwitchMs || tune.startupMs) + ' ms' : '—'],
      ['Time to picture', tune && tune.firstReportFromTuneMs ? tune.firstReportFromTuneMs + ' ms' : '—'],
      ['Playback state', 'Stopped while Settings is open']
    );
    f.begin();
    // The title is the list's first item, as in Android's LazyColumn: it goes up with the history.
    var html = crumb(['Settings']) + '<div class="mtv-diag" id="mtv-diag"><div class="mtv-diag-inner" style="top:' + -this.historyScroll + 'px">' +
      '<div class="mtv-section-title mtv-diag-title">Diagnostics</div>' +
      '<div class="mtv-btn-row mtv-diag-buttons">' + f.button('check', 'Check this channel', function () { self.check(); }) +
      f.button('clear', 'Clear history', function () { records.clearAll(); self.historyFocus = -1; refresh(); }, true) + '</div>';
    f.end();
    if (this.historyFocus >= 0) html = html.replace(/mtv-btn focus/g, 'mtv-btn');
    html += '<div class="mtv-diag-facts">';
    for (var i = 0; i < rows.length; i++) html += '<div class="mtv-info-row"><span class="mtv-info-label">' + esc(rows[i][0]) + '</span><span class="mtv-info-value">' + esc(rows[i][1]) + '</span></div>';
    html += '</div><div class="mtv-diag-heading">History</div>';
    var history = this.history();
    for (var h = 0; h < history.length; h++) {
      var e = history[h];
      html += '<div class="mtv-diag-entry' + (h === this.historyFocus ? ' focus' : '') + '" id="mtv-diag-' + h + '"><div class="mtv-diag-when">' +
        esc(historyTime(e.at) + '  [' + e.kind + ']  ' + e.channel).replace(/ {2}/g, '&nbsp;&nbsp;') + '</div><div class="mtv-diag-what">' + esc(e.message) + '</div></div>';
    }
    html += '</div></div>';
    return html + hint(history.length ? '▲ ▼: read the history   •   Back: Settings' : 'Back: Settings');
  }

  /** The entry in focus brought into view. */
  after(): void {
    var box = document.getElementById('mtv-diag');
    if (!box) return;
    if (this.historyFocus < 0) {
      if (this.historyScroll !== 0) {
        this.historyScroll = 0;
        refresh();
      }
      return;
    }
    var entry = document.getElementById('mtv-diag-' + this.historyFocus);
    if (!entry) return;
    var top = entry.offsetTop;
    var s = this.historyScroll;
    if (top < s) s = top;
    else if (top + entry.offsetHeight > s + box.clientHeight) s = top + entry.offsetHeight - box.clientHeight;
    if (s !== this.historyScroll) {
      this.historyScroll = s;
      refresh();
    }
  }
}
