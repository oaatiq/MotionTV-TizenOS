// TV, as Android MotionTV's Easy Mode (ui/easymode/EasyModeScreen.kt, MainActivity.handleRemoteKey,
// AppViewModel): the picture, the channel banner, the channel list, the number entry and the short
// messages over them.
//
// The remote, as on Android:
//   anywhere        CH+ CH− (and ⏭ ⏮) the next or previous channel, closing what is open; the digits
//                   a channel number; PRE-CH the channel watched before (the banner while there is
//                   none); Menu Settings
//   on the picture  ▲ ▼ the next or previous channel, ◀ the banner, ▶ Info Guide show or hide it,
//                   OK the channel list (held 2 s: Settings, with a ring filling from 0.4 s), Back
//                   the channel list; with no channels, OK opens Settings; in the developer build
//                   only, yellow a sound check (the probe's measurement)
//   number entry    up to 4 digits, OK watches that channel at once, else 2.5 s after the last digit;
//                   Back closes it
//   in the list     ▲ ▼ move the focus and never tune, OK tunes the focused channel (the one on
//                   just closes the list), ◀ to the categories and on to Settings, ▶ back; moving
//                   through the categories shows each one's channels after 140 ms; Back leaves the
//                   app, at once (EasyModeScreen's BackHandler: the list is the last stop)
// Moving the focus never changes what plays; only OK does.

import { Key, digitOf } from '../platform/keys';
import { now } from '../platform/clock';
import { StepRun, HeldZapPace, QUICK_STEP_MS, HELD_STEP_WAIT_MS } from '../core/steps';
import { BUSY_GRACE_MS } from '../core/recovery';
import { otherVersion, Versioned } from '../core/channelVersions';
import { Channel, LoadResult, loadForWatch, hasSource } from './sources';
import { SavedPlaylist, playlists, viewerSwitching, activePlaylist, playlistById, setLastChannel, toggleFavorite, favoritesOnly, takeLegacyLastChannel, programmeInList, tidyNames, openOnChosenChannel } from './playlists';
import { watchPlaylist as watchSavedPlaylist, flowState } from './playlistFlows';
import { lineupOf, stepInLineup, startChannelOf } from '../core/startChannel';
import { guideUrlsOf } from './sources';
import { currentGuide, guideFor, isLoading as isGuideLoading, guideProblem, onGuideChange } from './guide';
import { NameShower, withoutSharedStart } from '../core/names';
import { GuideReadiness, MoreGuide, guideReadiness, moreGuideFor } from '../core/moreGuide';
import { NowNext } from '../core/xmltv';
import { M3uEntry } from '../core/m3u';
import { ChannelSearchIndex } from '../core/channelSearch';
import { channelsText } from './words';
import { timeText } from '../platform/timeFormat';
import {
  channelRow, categoryRow, searchField, morePanel, banner, clockCard, tagBadge, logoFailed, retryLogos, connectionBadge
} from './listView';
import { listLayout, robotoLine, spPx } from './textScale';
import { groupsOf } from '../core/lineup';
import { PlaybackView, LineupFacts, AtStep } from './playback';
import { problemIcon, MOVIES_ICON, SERIES_ICON } from './icons';
import { LibraryKind } from '../core/library';
import { loginFromLink } from '../core/xtream';
import { settings } from './settings';
import * as records from './records';
import { developerBuild } from './flavour';
import { Screen, esc, refresh, drawNow, afterPaint, setBusy, setCalibrationClock, setCalibrationMark, currentScreen, getDeps, rootElement, keyUpsCome } from './screen';
import { exactNow } from './netTime';
import * as slide from './slide';
import * as shortGuide from './shortGuide';

var LAST_CHANNEL_SAVE_DELAY_MS = 3000;
/** OK held this long on the picture opens Settings, on letting go (AppViewModel.HOLD_FOR_SETTINGS_MS). */
export var HOLD_FOR_SETTINGS_MS = 2000;
/** The ring shows only once OK has been held this long: a plain press never flashes it. */
var HOLD_HINT_AFTER_MS = 400;
var BANNER_MS = 4500; // FluxTV BANNER_MS
/** The banner stays this long when it has the guide's Now / Next to read (AppViewModel.BANNER_WITH_GUIDE_MS). */
var BANNER_WITH_GUIDE_MS = 7000;
/** A typed channel number is watched this long after its last digit (AppViewModel.onDigit). */
export var NUMBER_ENTRY_MS = 2500;
var NUMBER_DIGITS = 4;
/** A short message over the picture ("No channel 123") stays this long (AppViewModel.showTransient). */
var TRANSIENT_MS = 2500;
/** Moving through the categories shows the focused one's channels once the focus has rested this long. */
export var CATEGORY_PREVIEW_MS = 140;
/** A first load that failed is tried again after this, doubling up to the maximum (recoverFirstLoad). */
export var FIRST_LOAD_RETRY_MS = 15000;
var FIRST_LOAD_RETRY_MAX_MS = 15 * 60000;
/** A network that has only just come back is given this long before the next try. */
var NETWORK_SETTLE_MS = 3000;

/** A category of the channel list: its name and its channels' places in the whole list. */
/** [key]: BROWSE_FAVORITES, BROWSE_ALL or the group's own name, as Android keys its categories. */
interface Category { key: string; name: string; members: number[]; }

/** The last channel focused in the list, and the category it was focused in (ChannelListOverlay's ListPlace). */
interface ListPlace { category: string; key: string; }

/** Keys of the two built-in categories at the top of the column (AppViewModel BROWSE_FAVORITES, BROWSE_ALL). */
var BROWSE_FAVORITES = '\u0000favorites';
var BROWSE_ALL = '\u0000all';
/** What a search found, shown in place of a category (ChannelListOverlay SEARCH_KEY). */
var SEARCH_KEY = '\u0000search';
/** The longest search kept: longer than any channel name worth typing (SEARCH_MAX). */
var SEARCH_MAX = 40;

/**
 * OK held this long on a channel in the list toggles its favorite, on letting go (the system's
 * long-press time Android's RemoteOk uses: 400 ms from Android 12, 500 ms before; 500 ms here).
 */
var FAVORITE_HOLD_MS = 500;
/** OK let go, as far as can be told, this long after its last press or repeat with no key-up. */
var RELEASE_INFERRED_MS = 700;
/** On a TV that sends key-ups, an OK still down this long with no repeat is forgotten (its key-up lost). */
var PRESS_FORGOTTEN_MS = 10000;


// Material Design's "settings" icon (Apache 2.0), as MotionTV's rail shows it.
export var GEAR = '<svg viewBox="0 0 24 24"><path d="M19.14 12.94c.04-.3.06-.61.06-.94 0-.32-.02-.64-.07-.94l2.03-1.58c.18-.14.23-.41.12-.61l-1.92-3.32c-.12-.22-.37-.29-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54c-.04-.24-.24-.41-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96c-.22-.08-.47 0-.59.22L2.74 8.87c-.12.21-.08.47.12.61l2.03 1.58c-.05.3-.09.63-.09.94s.02.64.07.94l-2.03 1.58c-.18.14-.23.41-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.01-1.58zM12 15.6c-1.98 0-3.6-1.62-3.6-3.6s1.62-3.6 3.6-3.6 3.6 1.62 3.6 3.6-1.62 3.6-3.6 3.6z"/></svg>';
/** The rail's Playlists (Icons.AutoMirrored.Filled.List). */
var LIST_ICON = '<svg viewBox="0 0 24 24"><path d="M3 13h2v-2H3v2zm0 4h2v-2H3v2zm0-8h2V7H3v2zm4 4h14v-2H7v2zm0 4h14v-2H7v2zM7 7v2h14V7H7z"/></svg>';

/** The rail's buttons. */
var RAIL: { [id: string]: { icon: string; label: string } } = {
  settings: { icon: GEAR, label: 'Settings' }, playlists: { icon: LIST_ICON, label: 'Playlists' },
  movies: { icon: MOVIES_ICON, label: 'Movies' }, series: { icon: SERIES_ICON, label: 'Series' }
};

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

/**
 * OK held on the picture: a ring filling around the Settings sign, and in words what holding does,
 * then, once it is full, that letting go opens Settings (Overlays.kt HoldForSettingsHint). It lives
 * outside the page each refresh redraws (#hold), so that it fills smoothly.
 */
class HoldHint {
  private since = 0;
  private timer: any = null;
  private shownFull: boolean | null = null;

  start(since: number): void {
    this.since = since;
    this.shownFull = null;
    clearTimeout(this.timer);
    var self = this;
    // The ring comes with no draw of the page, which is what takes the waiting dots off (after()): dots
    // on already would stay under it.
    this.timer = setTimeout(function () { setBusy(false, ''); self.frame(); }, HOLD_HINT_AFTER_MS);
  }

  stop(): void {
    this.since = 0;
    clearTimeout(this.timer);
    var el = document.getElementById('hold');
    if (el && el.className) el.className = '';
  }

  holding(): boolean {
    return this.since > 0;
  }

  /** How far the ring has filled, 0 to 1; null while it does not show. */
  progress(t: number): number | null {
    if (!this.since) return null;
    var shownAt = this.since + HOLD_HINT_AFTER_MS;
    if (t < shownAt) return null;
    return Math.min(1, (t - shownAt) / (HOLD_FOR_SETTINGS_MS - HOLD_HINT_AFTER_MS));
  }

  private frame(): void {
    var f = this.progress(now());
    var el = document.getElementById('hold');
    if (f === null || !el) return;
    var full = f >= 1;
    el.className = full ? 'on full' : 'on';
    var arc = el.querySelector('.hold-arc') as SVGElement | null;
    if (arc) {
      // r 96 of a 208 px box: 2πr.
      var length = 603.19;
      arc.setAttribute('stroke-dashoffset', String(length * (1 - f)));
      arc.setAttribute('opacity', f > 0 ? '1' : '0');
    }
    if (full !== this.shownFull) {
      var text = el.querySelector('.hold-text');
      if (text) text.textContent = full ? 'Let go of OK to open Settings' : 'Keep holding OK for Settings';
      this.shownFull = full;
    }
    if (full) return;
    var self = this;
    if (window.requestAnimationFrame) window.requestAnimationFrame(function () { self.frame(); });
    else this.timer = setTimeout(function () { self.frame(); }, 16);
  }
}

export interface LiveHooks {
  /** Settings (Android requestAdmin): OK held, OK with no channels, the rail's Settings, Menu. */
  openSettings: () => void;
  /** Movies or Series, from the rail, for an account with a provider (AppViewModel.openLibrary). */
  openLibrary?: (kind: LibraryKind) => void;
  /**
   * Back on the picture with no channels. Android does nothing then (there is no list to open); the
   * developer build goes back to the probe's home.
   */
  backWithoutChannels?: () => void;
}

export class WatchScreen implements Screen {
  /** See-through to the video only when there are channels; a message alone gets the dark page. */
  get transparent(): boolean { return this.channels.length > 0; }
  scaledText = true;
  private channels: Channel[] = [];
  /** The saved playlist [channels] are from: favorites and the last channel are kept for it. */
  private playlistId: string | null = null;
  private played = false;
  private loaded = false;
  /** Whether a lineup has been loaded since the app started: the next load is not an opening. */
  private opened = false;
  /** How the first channels after launch came, for the first channel's tune record; then null. */
  private openingLineup: LineupFacts | null = null;
  /** The number beside the calibration clock: one more for each channel chosen or stepped to. */
  private selectionNo = 0;
  /** CH+ and CH− steps since a channel was last handed to AVPlay: a quick run's, or a press whose tune a run cancelled. */
  private stepsSinceTune = 0;
  private lineupKept: { channels: Channel[]; key: string; lineup: Channel[] } | null = null;
  private loading = false;
  /** A provider is set, but no channels could be loaded: tried again by itself (firstLoadFailed). */
  private failed = false;
  private loadMessage = '';
  private loadStep = '';
  private currentIndex = -1;
  /** What is over the picture: the channel list, the number entry, or the Viewer's Playlists. */
  private overlay: 'none' | 'list' | 'number' | 'playlists' = 'none';
  /** In the list: the focused channel's place in the shown category. */
  private focus = 0;
  private categories: Category[] = [];
  private column: 'rail' | 'categories' | 'channels' = 'channels';
  /** The rail's focused button: Settings, then Playlists when the Viewer may choose one. */
  private railIndex = 0;
  /** Playlists: the focused playlist, and why the last one chosen could not be put on (PlaylistSwitch.Failed). */
  private chooserFocus = 0;
  private chooserFailed = '';
  /** The category whose channels the list shows, and the one focused in the categories' column. */
  private shownCat = 0;
  private catFocus = 0;
  private previewTimer: any = null;
  private place: ListPlace | null = null;
  /** The search field's words, what they found, and whether that is what the list shows. */
  private query = '';
  private searchCat: Category = { key: SEARCH_KEY, name: '', members: [] };
  private searchShown = false;
  private searchIndex: ChannelSearchIndex | null = null;
  /** In the categories' column: the search field has the focus, rather than a category. */
  private onSearch = false;
  /** The TV's keyboard is up on the search field. */
  private typing = false;
  /** More beside the channels; and whether the press of ◀ under way closed it. */
  private moreOpen = false;
  private moreClosedByPress = false;
  /** How far the channels and the categories are scrolled, in px; the list the channels' is for. */
  private chanScroll = 0;
  /** The two-line rows' height when the channels were last drawn: the scroll follows a change. */
  private drawnTwoHeight = 0;
  private chanListKey = '';
  private catScroll = 0;
  private showers: { [key: string]: NameShower } = {};
  private showerCount = 0;
  private namesCache: { list: Category; count: number; names: string[] } | null = null;
  /** A held key going too fast to read what is on: the banner without Now and Next. */
  private bannerBrief = false;
  private numberEntry = '';
  private numberTimer: any = null;
  private transient = '';
  private transientTimer: any = null;
  private clockTimer: any = null;
  /** The height the connection badge took at the last drawing: 0 with none. */
  private badgeShown = 0;
  private bannerUntil = 0;
  private bannerTimer: any = null;
  private okDownAt = 0;
  private okWatchdog: any = null;
  /** OK down on a channel in the list, for tap or hold (0: no press the list saw). */
  private listOkDownAt = 0;
  private listOkWatchdog: any = null;
  private hold = new HoldHint();
  private stepRun = new StepRun(QUICK_STEP_MS);
  private pace = new HeldZapPace();
  private runTimer: any = null;
  /** What ends the quick run waiting on [runTimer]: the channel shown handed to AVPlay, or kept on. */
  private runEnd: (() => void) | null = null;
  private saveTimer: any = null;
  private retryTimer: any = null;
  private retryWait = FIRST_LOAD_RETRY_MS;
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
  /** The channel on before the one on now (AppViewModel.previousChannelId): where PRE-CH goes. */
  private previousKey: string | null = null;
  /** The channel last handed to the player (key): a quick run's steps shown meanwhile are not. */
  private tunedKey: string | null = null;
  /** Channels found not on a moment ago (keys), never offered as a way out; one that plays leaves it. */
  private notOn: string[] = [];
  private versions: Versioned[] | null = null;
  private wayOutKey = '';
  private wayOutFound: WayOut | null = null;
  /** The channel and since when its picture has been awaited, for the waiting dots' grace. */
  private waitKey = '';
  private waitSince = 0;
  private waitTimer: any = null;
  /** Hears when the first load has an answer (the starting screen). */
  private loadListeners: (() => void)[] = [];
  private stepListeners: ((step: string) => void)[] = [];

  constructor(private hooks: LiveHooks) {
    var self = this;
    // A guide that arrives redraws what shows it: the list's rows, More, the banner.
    onGuideChange(function () { if (currentScreen() === self) refresh(); });
    shortGuide.onChange(function () { if (currentScreen() === self) refresh(); });
  }

  /** The provider was changed: load again next time. */
  invalidate(): void {
    this.generation++;
    this.loaded = false;
    this.loading = false;
    this.failed = false;
    this.channels = [];
    this.currentIndex = -1;
    this.categories = [];
    this.previousKey = null;
    this.tunedKey = null;
    this.cancelRun();
    clearTimeout(this.retryTimer);
    this.forgetChannels();
  }

  /** What was worked out from the channel list, for a list that changed. */
  private forgetChannels(): void {
    this.searchIndex = null;
    this.namesCache = null;
    this.playedIndex = this.previousIndex = -1;
    this.notOn = [];
    this.versions = null;
    this.wayOutKey = '';
    this.wayOutFound = null;
  }

  /** Whether the channels are in (loaded, with at least one). */
  hasChannels(): boolean {
    return this.channels.length > 0;
  }

  /** Why the channels could not be loaded, while they are tried again; empty otherwise. */
  loadNote(): string {
    return this.failed ? this.loadMessage : '';
  }

  /** The channels TV has (a refresh in Settings keeps their numbers). */
  currentChannels(): Channel[] {
    return this.channels;
  }

  /** How many channels TV has. */
  channelCount(): number {
    return this.channels.length;
  }

  /** Whether a load is running now. */
  isLoading(): boolean {
    return this.loading;
  }

  /** The channel on, for Settings ("Back to TV": Channel 12  Name). */
  channelOn(): Channel | null {
    return this.channels[this.currentIndex] || null;
  }

  /**
   * The channels TV goes through (UiState.lineup): all of them, or in favorites-only mode those marked
   * ★ (all again while none is). Worked out once for the same channels and favorites.
   */
  lineup(): Channel[] {
    var p = this.playlistId ? playlistById(this.playlistId) : null;
    var favorites = p ? p.favorites : [];
    var only = favoritesOnly();
    var key = (only ? '1' : '0') + favorites.join('\n');
    if (this.lineupKept && this.lineupKept.channels === this.channels && this.lineupKept.key === key) return this.lineupKept.lineup;
    var lineup = lineupOf(this.channels, favorites, only);
    this.lineupKept = { channels: this.channels, key: key, lineup: lineup };
    return lineup;
  }

  /** The place of [channel] among the playlist's channels, or -1. */
  private indexOfChannel(channel: Channel | null): number {
    if (!channel) return -1;
    if (this.channels[channel.number - 1] === channel) return channel.number - 1;
    for (var i = 0; i < this.channels.length; i++) if (this.channels[i] === channel) return i;
    return -1;
  }

  /**
   * Starts loading the channels, if they are not in and no load runs; [onStep] hears what a download
   * is doing (none comes for the list saved on the TV), [onDone] once the load has an answer.
   */
  prepare(onStep: (step: string) => void, onDone: () => void): void {
    this.stepListeners.push(onStep);
    this.loadListeners.push(onDone);
    if (this.loaded) { this.answered(); return; }
    this.load();
  }

  private answered(): void {
    var listeners = this.loadListeners;
    this.loadListeners = [];
    this.stepListeners = [];
    for (var i = 0; i < listeners.length; i++) listeners[i]();
  }

  enter(): void {
    clearInterval(this.clockTimer);
    this.clockTimer = setInterval(function () { refresh(); }, 15000);
    var self = this;
    slide.onChange(function () { if (currentScreen() === self) refresh(); });
    this.overlay = 'none';
    this.numberEntry = '';
    setCalibrationClock(settings().calibrationClock);
    getDeps().playback.entered();
    // A load that failed is tried again on its own schedule (firstLoadFailed), not each time TV opens.
    if (!this.loaded && !this.failed) this.load();
    else if (this.channels.length) this.tune(this.currentIndex >= 0 ? this.currentIndex : 0, now(), 'start');
  }

  leave(): void {
    clearInterval(this.clockTimer);
    this.cancelRun();
    clearTimeout(this.saveTimer);
    clearTimeout(this.bannerTimer);
    clearTimeout(this.okWatchdog);
    clearTimeout(this.numberTimer);
    clearTimeout(this.previewTimer);
    clearTimeout(this.waitTimer);
    this.okDownAt = 0;
    this.hold.stop();
    this.pendingPlay = null;
    this.overlay = 'none';
    slide.focusRow('', now());
    shortGuide.stopWanting();
    setBusy(false, '');
    setCalibrationClock(false);
    getDeps().playback.stop('left Watch');
  }

  /**
   * The app was hidden and is back: the channel on before plays again; or, with Preferences › When
   * MotionTV opens on a chosen channel, that one (onOpenedAgain, channelToResume). The TV does not say
   * whether the app was opened from its home screen or came back from its recent apps: both count as
   * opening (docs/parity/03, LIM-17).
   */
  resume(): void {
    if (!this.channels.length || this.currentIndex < 0) return;
    var chosen = this.chosenStartChannel();
    if (chosen !== null) {
      var index = this.indexOfChannel(chosen);
      if (index >= 0) this.currentIndex = index;
    }
    this.tune(this.currentIndex, now(), 'resume');
  }

  /**
   * The app is hidden: nothing waiting runs while it is, or as it comes back before resume() (a TV can
   * hold the page's timers while the app is hidden, and let them all go at once on its return). A quick
   * run still to end stays on the channel shown, which resume() plays; a number half typed is dropped.
   */
  suspend(): void {
    this.cancelRun();
    this.pendingPlay = null;
    clearTimeout(this.okWatchdog);
    this.okDownAt = 0;
    clearTimeout(this.listOkWatchdog);
    this.listOkDownAt = 0;
    this.hold.stop();
    if (this.overlay === 'number') this.closeOverlay();
    clearTimeout(this.numberTimer);
  }

  /** The channel chosen in Preferences › When MotionTV opens, while the lineup has it; else null. */
  private chosenStartChannel(): Channel | null {
    var p = this.playlistId ? playlistById(this.playlistId) : null;
    if (!p || !openOnChosenChannel() || p.startChannelStableId === null) return null;
    var lineup = this.lineup();
    for (var i = 0; i < lineup.length; i++) if (lineup[i].stableId === p.startChannelStableId) return lineup[i];
    return null;
  }

  /** The network is back: a first load that failed is tried again, after a moment for it to settle. */
  networkBack(): void {
    setTimeout(function () { retryLogos(); refresh(); }, NETWORK_SETTLE_MS);
    if (!this.failed || this.loading) return;
    clearTimeout(this.retryTimer);
    var self = this;
    this.retryTimer = setTimeout(function () { self.load(); }, NETWORK_SETTLE_MS);
  }

  /** Whether a channel has played since TV opened: the programme guide waits for it (keepGuideCurrent). */
  hasPlayed(): boolean {
    if (!this.played && getDeps().playback.view().status === 'playing') this.played = true;
    return this.played;
  }

  /** The saved playlist the channels on TV are from (ChannelRepository.playlistId). */
  channelsPlaylistId(): string | null {
    return this.playlistId;
  }

  private load(): void {
    if (this.loading) return;
    clearTimeout(this.retryTimer);
    if (!hasSource()) {
      // No playlist: nothing to load, and TV says to add one (Android never loads without a playlist).
      this.failed = false;
      this.answered();
      refresh();
      return;
    }
    this.loading = true;
    this.loadMessage = 'Loading channels…';
    this.loadStep = '';
    refresh();
    var self = this;
    var generation = this.generation;
    var askedAt = now();
    loadForWatch(function (step) {
      if (generation !== self.generation) return;
      self.loadStep = step;
      for (var i = 0; i < self.stepListeners.length; i++) self.stepListeners[i](step);
      refresh();
    }, function (fresh) {
      if (generation === self.generation) self.freshList(fresh);
    }, function () {
      return generation === self.generation ? self.channels : [];
    }).then(function (result) {
      if (generation !== self.generation) return;
      self.loading = false;
      self.loaded = result.ok && result.channels.length > 0;
      self.channels = result.channels;
      self.playlistId = result.playlistId;
      self.categories = [];
      self.buildCategories();
      self.loadMessage = result.message;
      if (self.loaded) self.takeLegacyLastChannel();
      if (self.loaded) {
        self.failed = false;
        self.retryWait = FIRST_LOAD_RETRY_MS;
        if (!self.opened) self.openingLineup = { saved: !!result.saved, askedMs: Math.round(askedAt), readyMs: Math.round(now()) };
        self.currentIndex = self.startIndex(!self.opened);
        self.opened = true;
        if (currentScreen() === self) self.tune(self.currentIndex, now(), 'start');
      } else {
        self.firstLoadFailed();
      }
      self.answered();
      refresh();
    }).then(null, function (e) {
      // Whatever went wrong, TV must not stay on "Loading channels…": it says it keeps trying, and does.
      if (generation !== self.generation) return;
      self.loading = false;
      self.loaded = false;
      self.loadMessage = 'Channels not loaded: ' + String(e && e.message ? e.message : e);
      records.error('Watch could not start', { error: String(e), stack: e && e.stack ? String(e.stack).slice(0, 600) : null });
      self.firstLoadFailed();
      self.answered();
      refresh();
    });
  }

  /**
   * A provider is set, but no channels came and none were saved: said so, and tried again by itself,
   * 15 s later, then at doubling intervals up to 15 min, and as soon as the network is back.
   */
  private firstLoadFailed(): void {
    if (!hasSource()) {
      this.failed = false;
      return;
    }
    this.failed = true;
    clearTimeout(this.retryTimer);
    var self = this;
    var wait = this.retryWait;
    this.retryWait = Math.min(FIRST_LOAD_RETRY_MAX_MS, this.retryWait * 2);
    records.info('First load failed: trying again in ' + Math.round(wait / 1000) + ' s');
    this.retryTimer = setTimeout(function () { self.load(); }, wait);
  }

  /**
   * The channel TV starts on (tuneStartChannel, StartChannel.startChannelOf), from the lineup: at an
   * opening, the one chosen in Preferences › When MotionTV opens, if any; else the playlist's own last
   * channel; else the first. Another playlist put in use in Settings is not an opening.
   */
  private startIndex(opening: boolean): number {
    var p = this.playlistId ? playlistById(this.playlistId) : null;
    var last = p ? p.lastChannelStableId : null;
    var chosen = opening && p && openOnChosenChannel() ? p.startChannelStableId : null;
    var index = this.indexOfChannel(startChannelOf(this.lineup(), last, chosen));
    return index >= 0 ? index : 0;
  }

  /**
   * The single-provider app kept its last channel as "name#group": the first list loaded after the
   * move to saved playlists finds that channel and keeps it as the playlist's last channel, so TV
   * starts on the same channel after the update (Android REQ-UPD-002).
   */
  private takeLegacyLastChannel(): void {
    var key = takeLegacyLastChannel();
    if (key === null || !this.playlistId) return;
    for (var i = 0; i < this.channels.length; i++) {
      var c = this.channels[i];
      if (c.name + '#' + (c.group || '') === key) {
        setLastChannel(this.playlistId, c.stableId);
        return;
      }
    }
  }

  /**
   * A newer list came in the background. The channel on keeps playing; the list, the numbers and
   * the categories become the new ones.
   */
  private freshList(fresh: LoadResult): void {
    if (!fresh.ok || !fresh.channels.length) return;
    var self = this;
    var shown = this.channels[this.currentIndex];
    var keyOf = function (index: number): string | null { var c = self.channels[index]; return c ? c.key : null; };
    var playedKey = keyOf(this.playedIndex);
    var previousPlayedKey = keyOf(this.previousIndex);
    var notOn = this.notOn;
    this.channels = fresh.channels;
    this.forgetChannels();
    // What is known of the channels still in the list stays: the way back from one not on, and which are not.
    this.playedIndex = this.indexOfKey(playedKey);
    this.previousIndex = this.indexOfKey(previousPlayedKey);
    for (var n = 0; n < notOn.length; n++) if (this.indexOfKey(notOn[n]) >= 0) this.notOn.push(notOn[n]);
    this.categories = [];
    this.buildCategories();
    this.currentIndex = shown ? this.indexOfKey(shown.key) : -1;
    var gone = !!shown && this.currentIndex < 0;
    if (this.currentIndex < 0) this.currentIndex = shown ? this.atOrAfterNumber(shown.number) : 0;
    // The player's channels take their new entries: a try of the channel on, or the next one loaded in
    // advance, goes to its address in the new list (a provider can change a channel's address or token).
    getDeps().playback.channelsRefreshed(function (key) {
      var at = self.indexOfKey(key);
      return at >= 0 ? self.channels[at] : null;
    });
    if (gone && shown) {
      records.info('The channel on is no longer in the list', { channel: shown.name, now: this.channels[this.currentIndex].name });
      // On the picture, the channel now in its place plays, so that the banner and the picture agree;
      // with the list or a number open, or Watch not shown, the next channel chosen does.
      if (currentScreen() === this && this.overlay === 'none' && !this.runEnd && this.pendingPlay === null && !document.hidden) {
        this.loadMessage = fresh.message;
        this.tune(this.currentIndex, now(), 'refreshed');
        return;
      }
    }
    if (this.overlay === 'list') {
      // The open list follows the channel on, as when it was opened.
      this.catFocus = this.shownCat = this.startCategory();
      this.chanListKey = '';
      if (this.searchShown) this.showSearch();
      else this.focusIn(this.categories[this.shownCat]);
    }
    this.loadMessage = fresh.message;
    records.info('Channel list refreshed in the background', { channels: this.channels.length });
    refresh();
  }

  /**
   * [channel] is handed to the player; the one handed over before it is where PRE-CH goes back to. A
   * quick run's last step keeps the way back its first step had: the channel that first step opened was
   * gone past at once, not watched (CH+ from 1 to 2, 3 and 4 in a run: PRE-CH goes back to 1).
   */
  private handedOver(channel: Channel, reason: string): void {
    var was = this.tunedKey;
    if (was !== null && was !== channel.key && (reason !== 'switch-run' || this.previousKey === null || this.previousKey === channel.key)) {
      this.previousKey = was;
    }
    this.tunedKey = channel.key;
  }

  /** The quick run waiting to end, if any, is called off: nothing is handed to AVPlay for it. */
  private cancelRun(): void {
    clearTimeout(this.runTimer);
    this.runTimer = null;
    this.runEnd = null;
  }

  /** The quick run waiting to end, if any, ends now, as it would have: before the list opens over it. */
  private settleRun(): void {
    var end = this.runEnd;
    if (end) end();
  }

  /**
   * The quick run waiting to end, if any, is called off, and the channel shown goes back to the one
   * playing: before a number is typed, which goes elsewhere.
   */
  private abandonRun(): void {
    if (!this.runEnd) return;
    this.cancelRun();
    var at = this.indexOfKey(this.tunedKey);
    if (at >= 0) this.currentIndex = at;
  }

  /** The channel with [number], else the first after it, else the last: where a channel gone was. */
  private atOrAfterNumber(number: number): number {
    for (var i = 0; i < this.channels.length; i++) if (this.channels[i].number >= number) return i;
    return this.channels.length - 1;
  }

  /** The index of the channel with [key], or -1. */
  private indexOfKey(key: string | null): number {
    if (key === null) return -1;
    for (var i = 0; i < this.channels.length; i++) if (this.channels[i].key === key) return i;
    return -1;
  }

  /** Whether [channel] is the one the player has, and starting or playing: not to be started again. */
  private isOn(channel: Channel): boolean {
    if (this.tunedKey !== channel.key || this.pendingPlay !== null) return false;
    var view = getDeps().playback.view();
    return !!view.channel && view.channel.key === channel.key && view.status !== 'failed' && view.status !== 'idle';
  }

  /**
   * Plays channel [index]. AVPlay clears the picture as it lets the last channel go (no frame is kept,
   * one player or two: seen on the test TV), so the banner is painted first, and the channel is handed
   * to AVPlay only then: the screen never stands black with nothing on it. Whatever was open closes
   * (AppViewModel.tuneTo).
   */
  private tune(index: number, selectedAt: number, reason: string, direction?: number, step?: { no: number; state: AtStep['state'] }): void {
    this.cancelRun();
    var selection = step ? step.no : this.markSelection();
    var channel = this.channels[index];
    this.handedOver(channel, reason);
    this.currentIndex = index;
    this.closeOverlay();
    this.clearTransient();
    // Zapping: the next channel the same way is loaded in advance once this one plays. A channel chosen
    // another way gets its neighbour in the last zap's direction, when Setup asks for it.
    var way = direction || (settings().preloadAfterPick ? this.lastDirection : 0);
    var lineup = this.lineup();
    var next = way && lineup.length > 1 ? stepInLineup(lineup, channel.stableId, way) : null;
    if (next === channel) next = null;
    this.pendingPlay = channel;
    // Waited for from now, whatever wait it had before: a stall, or a start left for Settings.
    this.waitKey = '';
    this.startBanner(false);
    drawNow();
    var self = this;
    var lineupFacts = this.openingLineup;
    this.openingLineup = null;
    afterPaint(function () {
      if (self.pendingPlay !== channel) return;
      self.pendingPlay = null;
      // Left meanwhile, or the app hidden (a quick run's last step can fall due then): nothing plays,
      // and coming back plays the channel shown.
      if (currentScreen() !== self || document.hidden) return;
      if (self.playedIndex !== index && self.playedIndex >= 0) self.previousIndex = self.playedIndex;
      self.playedIndex = index;
      var atStep: AtStep | null = step ? { state: step.state, steps: self.stepsSinceTune } : null;
      self.stepsSinceTune = 0;
      getDeps().playback.play(channel, selectedAt, reason, null, next, { lineup: lineupFacts, selection: selection, atStep: atStep });
    });
    clearTimeout(this.saveTimer);
    var playlistId = this.playlistId;
    this.saveTimer = setTimeout(function () {
      if (playlistId) setLastChannel(playlistId, channel.stableId);
    }, LAST_CHANNEL_SAVE_DELAY_MS);
  }

  /** The banner, for its time (AppViewModel.showChannelInfo): only over the picture. */
  private showBanner(brief?: boolean): void {
    if (this.overlay !== 'none') return;
    this.startBanner(!!brief);
    refresh();
  }

  /**
   * The banner, for a while: longer when it has the guide's Now / Next to read. Whether it has them is
   * asked when it would go, not when it comes (AppViewModel.showBanner): a guide can arrive meanwhile.
   */
  private startBanner(brief: boolean): void {
    this.bannerBrief = brief;
    this.bannerUntil = now() + BANNER_MS;
    clearTimeout(this.bannerTimer);
    var self = this;
    this.bannerTimer = setTimeout(function () {
      var channel = self.channels[self.currentIndex];
      if (channel && now() < self.bannerUntil + 100 && self.nowNextOf(channel.entry, exactNow(), false) !== null) {
        self.bannerUntil += BANNER_WITH_GUIDE_MS - BANNER_MS;
        self.bannerTimer = setTimeout(refresh, BANNER_WITH_GUIDE_MS - BANNER_MS + 50);
      }
      refresh();
    }, BANNER_MS + 50);
  }

  /** The banner shown, or hidden when it is (AppViewModel.toggleChannelInfo): only over the picture. */
  private toggleBanner(): void {
    if (this.overlay !== 'none') return;
    if (now() < this.bannerUntil) { this.bannerUntil = 0; refresh(); } else this.showBanner();
  }

  private zap(direction: number, repeat: boolean, t: number): void {
    if (!this.channels.length) return;
    this.lastDirection = direction;
    if (!repeat) {
      this.pace.pressed(t);
      this.step(direction, false, t);
    } else if (this.pace.repeat(t)) {
      // Too fast to read what is on: the banner leaves it out (channelStepHeld's fast).
      this.step(direction, true, t, this.pace.fast(t));
    }
  }

  private step(direction: number, held: boolean, t: number, brief?: boolean): void {
    var on = this.channels[this.currentIndex];
    var next = this.indexOfChannel(stepInLineup(this.lineup(), on ? on.stableId : null, direction));
    if (next < 0) return;
    // What is loaded in advance for this channel at the step itself: a quick run hands it to AVPlay
    // 400 or 700 ms later, by when a channel still loading may be ready.
    var state = getDeps().playback.inAdvanceNow(this.channels[next]);
    this.stepsSinceTune++;
    if (!this.stepRun.step(t, held)) {
      this.tune(next, t, 'switch', direction, { no: this.markSelection(), state: state });
      return;
    }
    // One of a quick run: shown, and tuned only once the run stops. A step still waiting for its frame
    // is not handed to AVPlay: the viewer has gone past it, and opening it would only close it again.
    var mark = { no: this.markSelection(), state: state };
    this.pendingPlay = null;
    this.currentIndex = next;
    this.closeOverlay();
    this.clearTransient();
    this.showBanner(brief);
    this.cancelRun();
    var self = this;
    var end = function (): void {
      if (self.runEnd !== end) return;
      self.cancelRun();
      var shown = self.channels[self.currentIndex];
      if (shown && self.isOn(shown)) {
        // Back on the channel the run's first step opened, still starting or playing: it plays on.
        self.stepsSinceTune = 0;
        records.info('Quick run ended on the channel on: it plays on', { channel: shown.name });
        refresh();
        return;
      }
      self.tune(self.currentIndex, t, 'switch-run', direction, mark);
    };
    this.runEnd = end;
    this.runTimer = setTimeout(end, held ? HELD_STEP_WAIT_MS : QUICK_STEP_MS);
  }

  /**
   * Whether a channel is about to be handed to AVPlay: a quick run waiting to stop, or the banner of a
   * change not yet painted. Background work waits meanwhile, as while a channel starts (quiet.ts).
   */
  handingOver(): boolean {
    return this.runEnd !== null || this.pendingPlay !== null;
  }

  /** A channel chosen or stepped to: the calibration clock shows its number beside the banner. */
  private markSelection(): number {
    this.selectionNo++;
    setCalibrationMark(this.selectionNo);
    return this.selectionNo;
  }

  /** PRE-CH: the channel watched before, and pressed again the one left (AppViewModel.previousChannel). */
  private previousChannel(t: number): boolean {
    if (!this.previousKey) return false;
    for (var i = 0; i < this.channels.length; i++) {
      if (this.channels[i].key === this.previousKey) {
        this.tune(i, t, 'previous');
        return true;
      }
    }
    return false;
  }

  private okReleased(t: number, inferred: boolean): void {
    clearTimeout(this.okWatchdog);
    this.hold.stop();
    var start = this.okDownAt;
    this.okDownAt = 0;
    if (start === 0) return; // a release whose press this screen never saw
    var held = t - start;
    records.info('OK released after ' + Math.round(held) + ' ms' + (inferred ? ' (no key-up came: release inferred from the repeats stopping)' : ''));
    refresh();
    if (held >= HOLD_FOR_SETTINGS_MS) { this.hooks.openSettings(); return; }
    var view = getDeps().playback.view();
    if (!this.channels.length) { this.hooks.openSettings(); return; }
    if (view.status === 'failed' && this.currentIndex >= 0) {
      // A channel not on: OK goes to its way out, when it has one; otherwise it tries again at once.
      var way = view.problem && view.problem.notOn ? this.wayOut() : null;
      if (way) this.tune(way.index, t, 'way-out');
      else this.tune(this.currentIndex, t, 'retry');
      return;
    }
    this.openList();
  }

  // ---- number entry (AppViewModel.onDigit, confirmNumberEntry) ----

  private onDigit(d: number, t: number): void {
    // A quick run still to end goes nowhere: the number typed does, and until then the channel playing is on.
    this.abandonRun();
    var base = this.overlay === 'number' ? this.numberEntry : '';
    this.numberEntry = (base + d).substring(0, NUMBER_DIGITS);
    if (this.overlay === 'list') this.leaveList();
    this.overlay = 'number';
    this.bannerUntil = 0;
    this.hold.stop();
    clearTimeout(this.numberTimer);
    var self = this;
    this.numberTimer = setTimeout(function () { self.confirmNumber(t + NUMBER_ENTRY_MS); }, NUMBER_ENTRY_MS);
    refresh();
  }

  /**
   * The channel a number typed goes to (UiState.channelNumbered): one of the lineup first, else any
   * channel with that number.
   */
  private channelNumbered(n: number): number {
    var lineup = this.lineup();
    for (var i = 0; i < lineup.length; i++) if (lineup[i].number === n) return this.indexOfChannel(lineup[i]);
    for (var j = 0; j < this.channels.length; j++) if (this.channels[j].number === n) return j;
    return -1;
  }

  private confirmNumber(t: number): void {
    clearTimeout(this.numberTimer);
    var typed = this.numberEntry;
    var n = parseInt(typed, 10);
    if (!typed || isNaN(n)) { this.closeOverlay(); refresh(); return; }
    var index = this.channelNumbered(n);
    if (index >= 0) {
      this.tune(index, t, 'number');
      return;
    }
    this.closeOverlay();
    this.showTransient('No channel ' + typed);
  }

  private showTransient(text: string): void {
    this.transient = text;
    clearTimeout(this.transientTimer);
    var self = this;
    this.transientTimer = setTimeout(function () { self.transient = ''; refresh(); }, TRANSIENT_MS);
    refresh();
  }

  private clearTransient(): void {
    clearTimeout(this.transientTimer);
    this.transient = '';
  }

  /** Whatever is over the picture closes (AppViewModel.closeOverlay). */
  private closeOverlay(): void {
    if (this.overlay === 'list') this.leaveList();
    clearTimeout(this.numberTimer);
    this.overlay = 'none';
    this.numberEntry = '';
    this.chooserFailed = '';
  }

  // ---- Playlists (PlaylistChooser): the Viewer's choice of playlist, when Settings allows it ----

  /** The saved playlists the Viewer may choose from (UiState.switchablePlaylists): none unless allowed and two or more. */
  private switchable(): SavedPlaylist[] {
    var saved = playlists();
    return viewerSwitching() && saved.length >= 2 ? saved : [];
  }

  /**
   * The rail's buttons, from the top: Settings, then Playlists when the Viewer may choose one, then
   * Movies and Series for an account with a provider. Nothing is asked of the provider to show them.
   */
  private railEntries(): string[] {
    var rail = this.switchable().length ? ['settings', 'playlists'] : ['settings'];
    var active = activePlaylist();
    return this.hooks.openLibrary && active && loginFromLink(active.url) ? rail.concat(['movies', 'series']) : rail;
  }

  /** The rail's Playlists (AppViewModel.openPlaylists): the list closes, the focus on the playlist on TV. */
  private openPlaylists(): void {
    var list = this.switchable();
    if (!list.length) return;
    if (this.overlay === 'list') this.leaveList();
    clearTimeout(this.numberTimer);
    this.numberEntry = '';
    this.overlay = 'playlists';
    this.chooserFailed = '';
    var active = activePlaylist();
    this.chooserFocus = 0;
    for (var i = 0; i < list.length; i++) if (active && list[i].id === active.id) this.chooserFocus = i;
  }

  /** ▲ ▼ go from playlist to playlist, OK watches the focused one, Back closes (over the picture). */
  private chooserKey(k: Key, phase: 'down' | 'up', first: boolean): boolean {
    if (phase !== 'down') return true;
    var list = this.switchable();
    if (!list.length) {
      this.closeOverlay();
    } else if (k === 'up' || k === 'down') {
      this.chooserFocus = Math.max(0, Math.min(list.length - 1, this.chooserFocus + (k === 'up' ? -1 : 1)));
    } else if (k === 'ok') {
      if (first) this.watchPlaylist(list[Math.min(this.chooserFocus, list.length - 1)].id);
    } else if (k === 'back') {
      if (first) this.closeOverlay();
    }
    refresh();
    return true;
  }

  /**
   * The Viewer chose a playlist (AppViewModel.watchPlaylist). The one on TV: Playlists closes. Another:
   * loaded first, said "Loading…" on its row; once it has loaded TV goes on with its own last channel
   * and says "Now watching “…”". One that cannot be loaded is said in the panel while it is open, else
   * for a moment over the picture, and TV stays as it was.
   */
  private watchPlaylist(id: string): void {
    var active = activePlaylist();
    if (active && active.id === id) {
      this.closeOverlay();
      return;
    }
    var self = this;
    this.chooserFailed = '';
    watchSavedPlaylist(id, { current: function () { return self.channels; }, loaded: function () { return self.loaded; } }, function (ok, message) {
      if (ok) {
        if (self.overlay === 'playlists') self.closeOverlay();
        self.invalidate();
        self.loadListeners.push(function () { self.showTransient(message); });
        if (currentScreen() === self) self.load();
      } else if (self.overlay === 'playlists') {
        self.chooserFailed = message;
      } else {
        self.showTransient(message);
      }
      refresh();
    });
  }

  /** Playlists over the picture: the saved playlists by their names, the one on TV marked, what each brings. */
  private chooser(): string {
    var list = this.switchable();
    var active = activePlaylist();
    var loading = flowState().watching;
    var html = '<div class="mtv-chooser"><div class="mtv-chooser-panel" id="mtv-chooser-panel">' +
      '<div class="mtv-chooser-title">Playlists</div><div class="mtv-chooser-sub">Choose what to watch.</div>';
    for (var i = 0; i < list.length; i++) {
      var p = list[i];
      var on = !!active && active.id === p.id;
      var focused = i === this.chooserFocus;
      var tag = loading === p.id ? 'Loading…' : on ? 'Watching now' : '';
      // What it brings in plain words, never a link or "M3U".
      html += '<div class="mtv-choice' + (focused ? ' focus' : '') + (on ? ' active' : '') + '"' + (focused ? ' id="mtv-choice-focus"' : '') + '>' +
        '<div class="mtv-choice-text"><div class="mtv-choice-name" dir="auto">' + esc(p.name) + '</div><div class="mtv-choice-brings">' + (loginFromLink(p.url) ? 'Live TV, films and series' : 'Live TV') + '</div></div>' +
        (tag ? '<div class="mtv-choice-tag">' + esc(tag) + '</div>' : '') + '</div>';
    }
    if (this.chooserFailed) html += '<div class="mtv-chooser-failed">' + esc(this.chooserFailed) + '</div>';
    return html + '<div class="mtv-chooser-hint">OK: watch  •  Back: close</div></div></div>';
  }

  // ---- the channel list (ChannelListOverlay) ----

  /**
   * Favorites (always first, with its count, even at 0), All channels, then the playlist's groups in
   * the order they first appear; a channel with no group is in All channels only (ChannelListOverlay).
   */
  private buildCategories(): void {
    var all: number[] = [];
    for (var i = 0; i < this.channels.length; i++) all.push(i);
    this.categories = [
      { key: BROWSE_FAVORITES, name: 'Favorites', members: this.favoriteMembers() },
      { key: BROWSE_ALL, name: 'All channels', members: all }
    ];
    var groups = groupsOf(this.channels);
    for (var g = 0; g < groups.length; g++) this.categories.push({ key: groups[g].name, name: groups[g].name, members: groups[g].members });
  }

  /** The playlist's favorites, in channel order. */
  private favoriteMembers(): number[] {
    var p = activePlaylist();
    var favorites = p && p.id === this.playlistId ? p.favorites : [];
    var out: number[] = [];
    if (!favorites.length) return out;
    for (var i = 0; i < this.channels.length; i++) if (favorites.indexOf(this.channels[i].stableId) >= 0) out.push(i);
    return out;
  }

  private isFavorite(index: number): boolean {
    var p = activePlaylist();
    return !!p && p.id === this.playlistId && !!this.channels[index] && p.favorites.indexOf(this.channels[index].stableId) >= 0;
  }

  private categoryAt(key: string): number {
    for (var c = 0; c < this.categories.length; c++) if (this.categories[c].key === key) return c;
    return -1;
  }

  /** The channels the list shows: a category's, or what a search found. */
  private shownList(): Category {
    return this.searchShown ? this.searchCat : this.categories[this.shownCat];
  }

  /** Which list a channel was focused in (ListPlace.list): a category, or a search for its words. */
  private listKeyOf(list: Category): string {
    return list === this.searchCat ? SEARCH_KEY + '\u0000' + this.query : list.key;
  }

  /**
   * The category the list opens on (UiState.browseStartKey): Favorites in favorites-only mode, if this
   * playlist has any; else the channel on's group; else All channels.
   */
  private startCategory(): number {
    var fav = this.categoryAt(BROWSE_FAVORITES);
    if (favoritesOnly() && fav >= 0 && this.categories[fav].members.length) return fav;
    var on = this.channels[this.currentIndex >= 0 ? this.currentIndex : 0];
    var group = on && on.group && on.group.replace(/\s+/g, '') !== '' ? this.categoryAt(on.group) : -1;
    return group >= 0 ? group : this.categoryAt(BROWSE_ALL);
  }

  /**
   * The focus in the channels of [list]: the channel last focused there while the list is open, else
   * the channel on, if it is there, else the first. A list shown afresh starts with that channel at
   * its top (LazyListState(firstVisibleItemIndex)).
   */
  private focusIn(list: Category): void {
    var members = list.members;
    var back = -1;
    if (this.place && this.place.category === this.listKeyOf(list)) {
      for (var i = 0; i < members.length; i++) if (this.channels[members[i]].key === this.place.key) back = i;
    }
    var on = members.indexOf(this.currentIndex);
    this.focus = back >= 0 ? back : on >= 0 ? on : 0;
    var key = this.listKeyOf(list);
    if (key !== this.chanListKey) {
      this.chanListKey = key;
      this.chanScroll = this.clampScroll(this.chanTop(on >= 0 ? on : 0), this.chanTotal());
    }
    // A category only previewed, the focus still on the categories, focuses no channel.
    if (this.column === 'channels') {
      this.remember();
      this.chanIntoView(true);
    }
  }

  /** The channel focused now is the place the list comes back to. */
  private remember(): void {
    var list = this.shownList();
    var index = list ? list.members[this.focus] : undefined;
    if (index !== undefined) this.place = { category: this.listKeyOf(list), key: this.channels[index].key };
  }

  // ---- the lists' scrolling, as a LazyColumn's: the focused row brought into view, no further ----

  /**
   * The rows' height with the programme line: all alike, and from 150 % as Android's with no second
   * line while no guide has been read. (Android's row with nothing on, in a guide, has no second line
   * either; here it keeps the line's height, so that 20 000 rows scroll without being measured.)
   */
  private twoLineHeight(): number {
    return guideFor(this.playlistId).channelCount > 0 ? listLayout().twoLines : listLayout().twoLinesBare;
  }

  /** The height of the channels' rows: all alike with the programme line; a logo makes a one-line row taller. */
  private chanHeight(i: number): number {
    if (programmeInList()) return this.twoLineHeight();
    var index = this.shownList().members[i];
    var c = this.channels[index];
    return c && c.entry.logo && !/^\s*$/.test(c.entry.logo) ? listLayout().logoRow : listLayout().plainRow;
  }

  private chanTop(i: number): number {
    if (programmeInList()) return i * this.twoLineHeight();
    var top = 0;
    for (var k = 0; k < i; k++) top += this.chanHeight(k);
    return top;
  }

  private chanTotal(): number {
    return this.chanTop(this.shownList().members.length);
  }

  private clampScroll(scroll: number, total: number, view?: number): number {
    return Math.max(0, Math.min(scroll, total - (view || this.bodyHeight())));
  }

  /**
   * A lost or slow connection, said under the list's title while it lasts (ChannelListOverlay's
   * ConnectionBadge): it is why channels may not start. '' with none.
   */
  private connection(): string {
    return getDeps().playback.view().notice || '';
  }

  /** The columns' height, less the badge's while it shows. */
  private bodyHeight(): number {
    return listLayout().bodyHeight - (this.connection() ? listLayout().badge : 0);
  }

  private categoriesHeight(): number {
    return listLayout().categoriesHeight - (this.connection() ? listLayout().badge : 0);
  }

  /**
   * The focused channel in view: scrolled no more than it takes. [jump]: coming back to the channels,
   * a row out of sight altogether is put at the top, as scrollToItem does.
   */
  private chanIntoView(jump: boolean): void {
    var top = this.chanTop(this.focus);
    var h = this.chanHeight(this.focus);
    var s = this.chanScroll;
    var height = this.bodyHeight();
    if (jump && (top + h <= s || top >= s + height)) s = top;
    else if (top < s) s = top;
    else if (top + h > s + height) s = top + h - height;
    this.chanScroll = this.clampScroll(s, this.chanTotal());
  }

  /** The focused category in view; [toTop]: put at the top, as coming back to the categories does. */
  private catIntoView(toTop: boolean): void {
    var top = this.catFocus * listLayout().categoryRow;
    var s = this.catScroll;
    var height = this.categoriesHeight();
    if (toTop || top < s) s = top;
    else if (top + listLayout().categoryRow > s + height) s = top + listLayout().categoryRow - height;
    this.catScroll = this.clampScroll(s, this.categories.length * listLayout().categoryRow, height);
  }

  // ---- opening, closing, moving between the columns ----

  private openList(): void {
    if (!this.channels.length) return;
    // A quick run still to end ends here, on the channel shown: the list opens over it, and stays.
    this.settleRun();
    if (!this.categories.length) this.buildCategories();
    else {
      // Favorites as they are now: Settings › Channels & favorites may have changed them since
      // (ChannelListOverlay counts them from the favorites each time, as each row's ★ is).
      var fav = this.categoryAt(BROWSE_FAVORITES);
      if (fav >= 0) this.categories[fav].members = this.favoriteMembers();
    }
    this.overlay = 'list';
    this.column = 'channels';
    this.railIndex = 0;
    this.bannerUntil = 0;
    this.place = null;
    this.listOkDownAt = 0;
    this.query = '';
    this.searchShown = false;
    this.onSearch = false;
    this.typing = false;
    this.moreOpen = false;
    this.chanListKey = '';
    this.catFocus = this.shownCat = this.startCategory();
    this.catScroll = 0;
    this.catIntoView(true);
    this.focusIn(this.categories[this.shownCat]);
    // A category the list opens on with no channels (Favorites) leaves the focus on the categories.
    if (!this.categories[this.shownCat].members.length) this.column = 'categories';
    refresh();
  }

  private leaveList(): void {
    clearTimeout(this.previewTimer);
    this.stopTyping();
    this.place = null;
    this.moreOpen = false;
  }

  /** The focused category's channels, once the focus has rested on it [CATEGORY_PREVIEW_MS]. */
  private previewSoon(): void {
    clearTimeout(this.previewTimer);
    var self = this;
    this.previewTimer = setTimeout(function () {
      if (self.overlay !== 'list' || self.column !== 'categories') return;
      // The search field with words in it shows what they found; a category its channels.
      if (self.onSearch) {
        if (!self.query.replace(/\s+/g, '') || self.searchShown) return;
        self.showSearch();
      } else {
        if (!self.searchShown && self.shownCat === self.catFocus) return;
        self.searchShown = false;
        self.shownCat = self.catFocus;
        self.focusIn(self.categories[self.shownCat]);
      }
      refresh();
    }, CATEGORY_PREVIEW_MS);
  }

  /** OK or ▶ on a category: its channels, with the focus on them (openCategory). */
  private openCategory(c: number): void {
    clearTimeout(this.previewTimer);
    this.searchShown = false;
    this.shownCat = c;
    this.column = 'channels';
    this.focusIn(this.categories[c]);
  }

  /** Into the channels from the categories' column (▶, or what a search found). */
  private intoChannels(): void {
    clearTimeout(this.previewTimer);
    this.column = 'channels';
    this.onSearch = false;
    this.focusIn(this.shownList());
  }

  /** ◀ from the channels: the field when it is a search's channels, else the category shown. */
  private toCategories(): void {
    this.column = 'categories';
    this.moreOpen = false;
    if (this.searchShown) {
      this.onSearch = true;
    } else {
      this.onSearch = false;
      this.catFocus = this.shownCat;
      this.catIntoView(true);
    }
  }

  // ---- the search field (ChannelSearchField, ChannelSearch.kt) ----

  /** The words typed changed: what they find is shown, or All channels once they are gone. */
  private queryChanged(): void {
    if (this.query.replace(/\s+/g, '')) {
      this.showSearch();
    } else if (this.searchShown) {
      this.searchShown = false;
      this.shownCat = Math.max(0, this.categoryAt(BROWSE_ALL));
      this.catFocus = this.shownCat;
      this.focusIn(this.categories[this.shownCat]);
    }
  }

  private showSearch(): void {
    if (!this.searchIndex) {
      this.searchIndex = new ChannelSearchIndex(this.channels.map(function (c) { return c.name; }), this.channels.map(function (c) { return c.number; }));
    }
    this.searchCat = { key: SEARCH_KEY, name: 'Find “' + this.query.replace(/^\s+|\s+$/g, '') + '”', members: this.searchIndex.find(this.query) };
    this.searchShown = true;
    this.chanListKey = '';
    this.focusIn(this.searchCat);
  }

  /** OK on the field: the TV's keyboard, to type a name or a number. */
  private startTyping(): void {
    if (this.searchIndex) this.searchIndex.prepare();
    this.typing = true;
    refresh();
  }

  /** The keyboard goes; what was typed stays in the field. */
  private stopTyping(): void {
    if (!this.typing) return;
    this.typing = false;
    var input = document.getElementById('mtv-search-input') as HTMLInputElement | null;
    if (input) {
      input.oninput = null;
      input.blur();
    }
  }

  /** While the keyboard is up: Done or OK shows what was found, Back puts the keyboard away, ▼ leaves the field. */
  private typingKey(k: Key, phase: 'down' | 'up', repeat: boolean, e: KeyboardEvent): boolean {
    if (phase !== 'down' || repeat) return k === 'ok' || k === 'done';
    // Backspace, which a desktop keyboard's map gives as Back, deletes in the field.
    if (k === 'back' && e && e.keyCode === 8) return false;
    if (k === 'ok' || k === 'done') {
      this.stopTyping();
      // The keyboard's Search (onSubmit): to what was found.
      if (this.query.replace(/\s+/g, '')) this.intoChannels();
      refresh();
      return true;
    }
    if (k === 'cancel' || k === 'back') { this.stopTyping(); refresh(); return true; }
    if (k === 'down') { this.stopTyping(); this.fieldDown(); refresh(); return true; }
    if (k === 'up') return true;
    return false; // the field takes it
  }

  /** ▼ from the field: to the category under it, the first in sight. */
  private fieldDown(): void {
    this.onSearch = false;
    this.catFocus = Math.min(this.categories.length - 1, Math.ceil(this.catScroll / listLayout().categoryRow));
    this.previewSoon();
  }

  private searchTyped(): void {
    var input = document.getElementById('mtv-search-input') as HTMLInputElement | null;
    if (!input) return;
    var value = input.value.substring(0, SEARCH_MAX);
    if (value === this.query) return;
    this.query = value;
    this.queryChanged();
    refresh();
  }

  // ---- the remote ----

  key(k: Key, phase: 'down' | 'up', repeat: boolean, t: number, e?: KeyboardEvent): boolean {
    var first = phase === 'down' && !repeat;
    if (this.overlay === 'list' && this.typing) return this.typingKey(k, phase, repeat, e as KeyboardEvent);
    // What the keys do whatever is open (MainActivity.handleRemoteKey, before the overlay's turn).
    switch (k) {
      case 'chup': case 'chdown':
        if (phase === 'down') this.zap(k === 'chup' ? 1 : -1, repeat, t);
        return true;
      case 'prech':
        if (first && !this.previousChannel(t)) this.showBanner();
        return true;
      case 'info': case 'guide':
        if (first) this.toggleBanner();
        return true;
      case 'menu':
        if (first) this.hooks.openSettings();
        return true;
    }
    var digit = digitOf(k);
    if (digit >= 0) {
      // With the search field in focus, a digit goes into it (TvTextEntry), not to the number entry.
      if (this.overlay === 'list' && this.column === 'categories' && this.onSearch) {
        if (first && this.query.length < SEARCH_MAX) {
          this.query += String(digit);
          this.queryChanged();
          refresh();
        }
        return true;
      }
      if (first) this.onDigit(digit, t);
      return true;
    }
    if (this.overlay === 'list') return this.listKey(k, phase, repeat, t);
    if (this.overlay === 'number') return this.numberKey(k, phase, first, t);
    if (this.overlay === 'playlists') return this.chooserKey(k, phase, first);
    switch (k) {
      case 'up':
        if (phase === 'down') this.zap(1, repeat, t);
        return true;
      case 'down':
        if (phase === 'down') this.zap(-1, repeat, t);
        return true;
      case 'left':
        // In MotionTV only the banner: ◀ is pressed by the way (it steps out of the list), so it
        // never changes the channel.
        if (first) this.showBanner();
        return true;
      case 'yellow':
        if (!developerBuild()) return false;
        if (first) {
          var said = getDeps().playback.soundCheck();
          if (said) {
            this.soundNote = said;
            this.soundNoteUntil = now() + BANNER_MS;
            this.showBanner();
          }
        }
        return true;
      case 'right':
        if (first) this.toggleBanner();
        return true;
      case 'ok':
        if (phase === 'down') {
          if (!repeat) {
            this.okDownAt = t;
            if (this.channels.length) this.hold.start(t);
          }
          if (this.okDownAt) {
            clearTimeout(this.okWatchdog);
            var self = this;
            var seenAt = t;
            if (repeat || !keyUpsCome()) {
              // Should the key-up not come, the release is taken from the repeats stopping; on a TV
              // that has sent none yet, from 700 ms with none.
              this.okWatchdog = setTimeout(function () { if (self.okDownAt) self.okReleased(seenAt, true); }, RELEASE_INFERRED_MS);
            } else {
              // The key-up will come, however long OK is held: one lost meanwhile (the app hidden) is
              // forgotten in the end, doing nothing.
              this.okWatchdog = setTimeout(function () { self.okDownAt = 0; self.hold.stop(); refresh(); }, PRESS_FORGOTTEN_MS);
            }
          }
        } else {
          this.okReleased(t, false);
        }
        return true;
      case 'back':
        if (first) {
          if (this.channels.length) this.openList();
          else if (this.hooks.backWithoutChannels) this.hooks.backWithoutChannels();
        }
        return true;
    }
    return false;
  }

  /** The number entry: OK watches the number typed, Back closes it; the arrows do nothing. */
  private numberKey(k: Key, phase: 'down' | 'up', first: boolean, t: number): boolean {
    if (k === 'ok') {
      // An OK held since before the digits is not a press on the picture any more.
      this.okDownAt = 0;
      clearTimeout(this.okWatchdog);
      this.hold.stop();
      if (first) this.confirmNumber(t);
      return true;
    }
    if (k === 'back') {
      if (first) { this.closeOverlay(); refresh(); }
      return true;
    }
    return phase === 'down' || phase === 'up';
  }

  // As MotionTV's channel list (ChannelListOverlay.onPreviewKeyEvent): ▲ ▼ move the focus and never
  // tune; OK tunes; ▶ on a channel shows More; ◀ closes More, else goes to the categories and on to
  // Settings, ▶ back; moving through the categories shows each one's channels; Back closes More,
  // then clears a search, then leaves the app.
  private listKey(k: Key, phase: 'down' | 'up', repeat: boolean, t: number): boolean {
    if (k === 'ok' && this.column === 'channels') return this.channelOk(phase, repeat, t);
    if (phase !== 'down') return true;
    var first = !repeat;
    if (k === 'left' && first) this.moreClosedByPress = false;
    if (k === 'back') {
      if (!first) return true;
      if (this.moreOpen) {
        this.moreOpen = false;
      } else if (this.query && (this.searchShown || (this.column === 'categories' && this.onSearch))) {
        // Back clears a search first, and leaves the focus on the field to type another.
        this.query = '';
        this.queryChanged();
        this.column = 'categories';
        this.onSearch = true;
      } else {
        // As on Android: Back on the picture opened the list; Back here leaves the app, with no question.
        records.info('Leaving: Back in the channel list');
        getDeps().exit();
        return true;
      }
      refresh();
      return true;
    }
    var step = k === 'up' ? -1 : k === 'down' ? 1 : 0;
    if (this.column === 'rail') {
      // ▲ ▼ go from button to button of the rail, and never wander into the categories.
      var rail = this.railEntries();
      if (k === 'right') this.toCategoriesFromRail();
      else if (step) this.railIndex = Math.max(0, Math.min(rail.length - 1, this.railIndex + step));
      else if (k === 'ok' && first) {
        var chosen = rail[Math.min(this.railIndex, rail.length - 1)];
        if (chosen === 'playlists') this.openPlaylists();
        else if ((chosen === 'movies' || chosen === 'series') && this.hooks.openLibrary) {
          this.hooks.openLibrary(chosen);
          return true;
        } else this.hooks.openSettings();
        refresh();
        return true;
      }
    } else if (this.column === 'categories') {
      if (this.onSearch) {
        if (k === 'down') this.fieldDown();
        else if (k === 'left') { if (first) this.column = 'rail'; }
        else if (k === 'right') { if (this.query.replace(/\s+/g, '')) { if (!this.searchShown) this.showSearch(); this.intoChannels(); } }
        else if (k === 'ok' && first) { this.startTyping(); return true; }
      } else if (step) {
        if (step < 0 && this.catFocus === 0) {
          // ▲ on the first category: the search field above it.
          this.onSearch = true;
          if (this.query.replace(/\s+/g, '')) this.previewSoon();
        } else {
          this.catFocus = Math.max(0, Math.min(this.categories.length - 1, this.catFocus + step));
          this.catIntoView(false);
          this.previewSoon();
        }
      } else if (k === 'left') {
        // Only a fresh press goes on to Settings: a held ◀ that brought the focus here stops here.
        if (first) this.column = 'rail';
      } else if (k === 'right' || (k === 'ok' && first)) {
        this.openCategory(this.catFocus);
      }
    } else {
      var members = this.shownList().members;
      if (step) {
        this.focus = Math.max(0, Math.min(members.length - 1, this.focus + step));
        this.remember();
        this.chanIntoView(false);
      } else if (k === 'left') {
        if (this.moreOpen) {
          // That press goes no further: held on, it does not run on into the categories.
          this.moreOpen = false;
          this.moreClosedByPress = true;
        } else if (!this.moreClosedByPress) {
          this.toCategories();
        }
      } else if (k === 'right') {
        // More about the channel in focus; nothing changes what plays. A fresh press only.
        if (first && !this.moreOpen && members.length) this.moreOpen = true;
      }
    }
    refresh();
    return true;
  }

  /** ▶ from the rail: the field when a search is shown, else the category shown, at the top of the column. */
  private toCategoriesFromRail(): void {
    this.column = 'categories';
    if (this.searchShown) {
      this.onSearch = true;
    } else {
      this.onSearch = false;
      this.catFocus = this.shownCat;
      this.catIntoView(true);
    }
  }

  /**
   * OK on a channel in the list, as Android's RemoteOk: let go at once, it is watched; held past the
   * long-press time, its favorite is toggled. Both on letting go; a release whose press the list never
   * saw (the OK that opened it) does nothing. Should the TV never send the key-up, the release is taken
   * from the repeats stopping.
   */
  private channelOk(phase: 'down' | 'up', repeat: boolean, t: number): boolean {
    if (phase === 'down') {
      if (!repeat) this.listOkDownAt = t;
      if (this.listOkDownAt) {
        clearTimeout(this.listOkWatchdog);
        var self = this;
        var seenAt = t;
        // As on the picture: inferred from the repeats stopping, or from none on a TV that sends no key-up.
        if (repeat || !keyUpsCome()) {
          this.listOkWatchdog = setTimeout(function () { if (self.listOkDownAt) self.channelOkReleased(seenAt); }, RELEASE_INFERRED_MS);
        } else {
          this.listOkWatchdog = setTimeout(function () { self.listOkDownAt = 0; }, PRESS_FORGOTTEN_MS);
        }
      }
      return true;
    }
    this.channelOkReleased(t);
    return true;
  }

  private channelOkReleased(t: number): void {
    clearTimeout(this.listOkWatchdog);
    var since = this.listOkDownAt;
    this.listOkDownAt = 0;
    if (!since || this.overlay !== 'list' || this.column !== 'channels') return;
    var members = this.shownList().members;
    var index = members[this.focus];
    if (index === undefined) return;
    if (t - since >= FAVORITE_HOLD_MS) {
      this.toggleFavorite(index);
      return;
    }
    var view = getDeps().playback.view();
    if (index === this.currentIndex && view.status !== 'failed' && view.status !== 'idle') {
      // The channel already on: the list closes and its banner shows.
      this.closeOverlay();
      this.showBanner();
    } else {
      this.tune(index, t, 'list');
    }
  }

  /**
   * Hold OK on a channel: in or out of Favorites, said at the top (AppViewModel.toggleFavorite with
   * announce). In Favorites, a channel taken out leaves the focus on the one that takes its place (the
   * one before, for the last), or with none left on Favorites in the categories.
   */
  private toggleFavorite(index: number): void {
    if (!this.playlistId) return;
    var channel = this.channels[index];
    var was = this.isFavorite(index);
    // The name set apart, so that an Arabic one does not carry the words after it to its side.
    var name = '⁨' + channel.name + '⁩';
    toggleFavorite(this.playlistId, channel.stableId);
    var fav = this.categoryAt(BROWSE_FAVORITES);
    if (fav >= 0) this.categories[fav].members = this.favoriteMembers();
    if (!this.searchShown && this.shownCat === fav && was) {
      var left = this.categories[fav].members.length;
      if (!left) {
        this.column = 'categories';
        this.catFocus = fav;
        this.place = null;
        this.moreOpen = false;
      } else {
        this.focus = Math.min(this.focus, left - 1);
        this.remember();
        this.chanIntoView(false);
      }
    }
    this.showTransient(was ? name + ' removed from Favorites' : name + ' added to Favorites');
  }

  // ---- drawing ----

  render(): string {
    if (!this.channels.length) return this.noChannels();
    var view = getDeps().playback.view();
    var shownChannel = this.channels[this.currentIndex] || null;
    var html = '';
    if (this.overlay === 'list') html += this.list();
    var watching = this.overlay === 'none';
    // The same channel by its identity: a list refreshed in the background brings new objects for it.
    var mine = !!view.channel && !!shownChannel && view.channel.key === shownChannel.key && this.pendingPlay === null;
    var problem = mine && view.status === 'failed' ? view.problem : null;
    if (problem && shownChannel && watching) html += this.reconnecting(shownChannel, problem);
    var showBanner = !!shownChannel && watching && now() < this.bannerUntil && !problem;
    if (showBanner) {
      // The codec and the start time are the probe's measurements: the developer build's alone.
      var status = !developerBuild() ? '' : now() < this.soundNoteUntil ? this.soundNote : mine && (view.status === 'playing' || view.status === 'stalled') ? view.message : '';
      html += this.bannerOf(shownChannel as Channel, status);
    }
    // The top right corner (TopRightOverlay): the clock with the banner, and under it what is wrong
    // with the connection. Not twice: a retry and the reconnecting screen show the reason themselves.
    var notice = view.notice && this.overlay !== 'list' && !problem && !view.retry ? view.notice : '';
    if (showBanner || notice) {
      html += '<div class="mtv-topright">' + (showBanner ? clockCard(exactNow()) : '') +
        (notice ? '<div class="corner-notice' + (showBanner ? ' under' : '') + '">' + esc(notice) + '</div>' : '') + '</div>';
    }
    if (this.overlay === 'number') html += this.numberOverlay();
    if (this.overlay === 'playlists') html += this.chooser();
    if (this.transient) html += '<div class="mtv-transient"><div class="mtv-transient-box">' + esc(this.transient) + '</div></div>';
    return html;
  }

  /** A shower of names for [heading], kept while it and the tidying stay the same. */
  private showerFor(heading: string | null): NameShower {
    var tidy = tidyNames();
    var key = (heading === null ? '\u0000' : heading) + (tidy ? '\u0001' : '\u0002');
    if (!this.showers[key]) {
      // A handful are in use at a time: the shown category's, the categories', the banner's.
      if (++this.showerCount > 64) { this.showers = {}; this.showerCount = 1; }
      this.showers[key] = new NameShower(heading, tidy);
    }
    return this.showers[key];
  }

  /** The names [list] shows: under a category's own name, without the start they share with it. */
  private namesOf(list: Category): string[] | null {
    if (list.key === BROWSE_ALL || list.key === BROWSE_FAVORITES || list === this.searchCat) return null;
    var c = this.namesCache;
    if (c && c.list === list && c.count === list.members.length) return c.names;
    var self = this;
    var names = withoutSharedStart(list.members.map(function (i) { return self.channels[i].name; }), list.key);
    this.namesCache = { list: list, count: list.members.length, names: names };
    return names;
  }

  /** The guide's readiness for the playlist in use (guideReadiness), as More tells it. */
  private readiness(): GuideReadiness {
    var g = currentGuide();
    var p = this.playlistId ? playlistById(this.playlistId) : null;
    var hasSource = (!!p && !!p.guideUrl && !/^\s*$/.test(p.guideUrl)) || (!!this.playlistId && guideUrlsOf(this.playlistId).length > 0);
    return guideReadiness(g.updatedAtMs, g.playlistId, this.playlistId, isGuideLoading(), guideProblem(), hasSource);
  }

  /**
   * Now and Next for [entry]: the TV guide's, or, when it has nothing on now, the account's short guide
   * (D-02 b), asked for once the channel is rested on when [ask].
   */
  private nowNextOf(entry: M3uEntry, nowMs: number, ask: boolean): NowNext | null {
    var nn = guideFor(this.playlistId).nowAndNext(entry, nowMs);
    if (nn && nn.now) return nn;
    if (ask) shortGuide.want(entry, nowMs);
    var short = shortGuide.nowAndNext(entry, nowMs);
    if (short && short.now) return short;
    return nn || short;
  }

  /** The channel banner (ChannelInfoBanner): the name without the label its category says; Now and Next unless brief. */
  private bannerOf(channel: Channel, status: string): string {
    var nowMs = exactNow();
    var nn = this.bannerBrief ? null : this.nowNextOf(channel.entry, nowMs, true);
    var group = channel.group && !/^\s*$/.test(channel.group) ? channel.group : null;
    return banner({
      number: channel.number,
      name: this.showerFor(group).show(channel.name),
      category: group ? this.showerFor(null).show(group) : null,
      logo: channel.entry.logo,
      now: nn ? nn.now : null,
      next: nn ? nn.next : null,
      nowMs: nowMs,
      status: status
    });
  }

  /** The words at the foot of the list, as Android's for each place the focus can be. */
  private hints(): string {
    if (this.column === 'channels') {
      if (this.moreOpen) return 'OK: watch  •  Hold OK: favorite  •  ▲ ▼: browse channels  •  ◀ / Back: close';
      if (this.searchShown) return 'OK: watch  •  Hold OK: favorite  •  ▶: more  •  ◀: search  •  Back: clear search';
      return 'OK: watch  •  Hold OK: favorite  •  ▶: more  •  ◀: categories  •  Back: exit';
    }
    if (this.column === 'categories') {
      if (this.onSearch) {
        return this.query.replace(/\s+/g, '') ? '▶: found channels  •  ▼: categories  •  Back: clear search' : 'OK: type a name or number  •  ▼: categories  •  Back: exit';
      }
      return 'OK / ▶: open  •  ▲: find a channel  •  ◀: Settings  •  Back: exit';
    }
    // The rail's buttons are named under them: the hint need not list them again.
    return this.railEntries().length > 1 ? 'OK: open  •  ▲ ▼: move  •  ▶: categories  •  Back: exit' : 'OK: open Settings  •  ▶: categories  •  Back: exit';
  }

  /** The header: the shown list's name with its badge, how many channels, the time. */
  private listHead(list: Category): string {
    var title = list === this.searchCat ? { badge: null, text: list.name } : this.showerFor(null).show(list.name);
    return '<div class="mtv-head-main">' + (title.badge !== null ? tagBadge(title.badge, 'b40 mtv-head-badge') : '') +
      '<span class="mtv-title" dir="auto">' + esc(title.text) + '</span><span class="mtv-count">' + esc(channelsText(list.members.length)) + '</span></div>' +
      '<span class="mtv-clock">' + esc(timeText(exactNow())) + '</span>';
  }

  /** The categories in sight, under the search field. */
  private categoryRows(): string {
    var shower = this.showerFor(null);
    var first = Math.floor(this.catScroll / listLayout().categoryRow);
    var html = '<div class="mtv-krows" style="top:' + (first * listLayout().categoryRow - this.catScroll) + 'px">';
    for (var c = first; c < this.categories.length && c * listLayout().categoryRow < this.catScroll + this.categoriesHeight(); c++) {
      var cat = this.categories[c];
      html += categoryRow(shower.show(cat.name), cat.members.length, !this.searchShown && c === this.shownCat,
        this.column === 'categories' && !this.onSearch && c === this.catFocus);
    }
    return html + '</div>';
  }

  /** The shown list's channels in sight, or the words for a list with none. */
  private channelRows(list: Category): string {
    var n = list.members.length;
    if (!n) {
      var q = this.query.replace(/^\s+|\s+$/g, '');
      var words = list.key === BROWSE_FAVORITES ? 'No favorite channels yet.'
        : list === this.searchCat ? 'No channel matches “' + q + '”.' : 'No channels.';
      return '<div class="mtv-empty-cat">' + esc(words) + '</div>';
    }
    var names = this.namesOf(list);
    var shower = this.showerFor(list === this.searchCat || list.key === BROWSE_ALL || list.key === BROWSE_FAVORITES ? null : list.key);
    var two = programmeInList();
    var g = guideFor(this.playlistId);
    var nowMs = two && g.channelCount > 0 ? exactNow() : 0;
    // The first row in sight, and where it starts.
    var first = 0;
    var top = 0;
    if (two) {
      var rowHeight = this.twoLineHeight();
      // The guide read while the list is open (from 150 %, rows then take their programme line): the
      // same rows stay in sight, as a LazyColumn keeps its first item.
      if (this.drawnTwoHeight && rowHeight !== this.drawnTwoHeight) {
        this.chanScroll = this.clampScroll(Math.round(this.chanScroll * rowHeight / this.drawnTwoHeight), n * rowHeight);
      }
      this.drawnTwoHeight = rowHeight;
      first = Math.floor(this.chanScroll / rowHeight);
      top = first * rowHeight;
    } else {
      while (first < n - 1 && top + this.chanHeight(first) <= this.chanScroll) top += this.chanHeight(first++);
    }
    var html = '<div class="mtv-crows" style="top:' + (top - this.chanScroll) + 'px">';
    var focusedHere = this.column === 'channels';
    // The focused row's lines slide when cut, once it has been rested on (slide.ts): one row at a time.
    var focusedChannel = focusedHere ? this.channels[list.members[this.focus]] : null;
    var t = now();
    slide.focusRow(focusedChannel ? list.key + '\n' + focusedChannel.key : '', t);
    var line = function (which: string, text: string, cls: string): string { return slide.lineHtml(which, text, cls, t); };
    for (var i = first; i < n && top < this.chanScroll + this.bodyHeight(); i++) {
      var index = list.members[i];
      var c = this.channels[index];
      var nn = nowMs ? g.nowAndNext(c.entry, nowMs) : null;
      html += channelRow({
        number: c.number,
        name: shower.show(names ? names[i] : c.name),
        logo: c.entry.logo,
        current: index === this.currentIndex,
        favorite: this.isFavorite(index),
        focused: focusedHere && i === this.focus,
        twoLines: two,
        bare: two && !nowMs,
        programme: nn ? nn.now : null,
        nowMs: nowMs,
        moreHint: !this.moreOpen,
        line: line
      });
      top += this.chanHeight(i);
    }
    return html + '</div>';
  }

  /** More, for the channel in focus (ChannelMorePanel). */
  private moreOf(list: Category): string {
    var index = list.members[this.focus];
    var c = this.channels[index];
    if (!c) return '';
    var readiness = this.readiness();
    var g = currentGuide();
    var nowMs = exactNow();
    var nn = readiness === 'READY' ? g.nowAndNext(c.entry, nowMs) : null;
    var found = readiness === 'READY' && (nn !== null || g.programmesFor(c.entry) !== null);
    var more = moreGuideFor(readiness, found, nn);
    if (!more.showing && shortGuide.applies(c.entry)) more = this.withShortGuide(more, c.entry, nowMs);
    var group = c.group && !/^\s*$/.test(c.group) ? c.group : null;
    return morePanel({ number: c.number, name: this.showerFor(group).show(c.name), logo: c.entry.logo, more: more, nowMs: nowMs });
  }

  /**
   * More for an account's channel the TV guide has nothing on now for: what the account's short guide
   * has (D-02 b); "Loading programme information" while it is asked for; else what the TV guide says.
   */
  private withShortGuide(more: MoreGuide, entry: M3uEntry, nowMs: number): MoreGuide {
    shortGuide.want(entry, nowMs);
    var short = shortGuide.nowAndNext(entry, nowMs);
    if (short && short.now) return { showing: true, now: short.now, next: short.next };
    if (shortGuide.isAsking(entry)) return { showing: false, gap: 'LOADING', next: null };
    if (short && short.next && !more.next) return { showing: false, gap: 'NOTHING_NOW', next: short.next };
    return more;
  }

  /**
   * The channel list (ChannelListOverlay): the header; the rail, the search field and the categories,
   * or, with More open, More at the right of the channels; the hint strip at the foot.
   */
  private list(): string {
    var list = this.shownList();
    var more = this.moreOpen && this.column === 'channels' && list.members.length > 0;
    if (this.moreOpen && !more) this.moreOpen = false;
    // A connection badge under the title takes its height from the columns, as Android's Column does.
    var L = listLayout();
    var notice = this.connection();
    var b = notice ? L.badge : 0;
    if (b !== this.badgeShown) {
      this.badgeShown = b;
      this.chanIntoView(false);
      this.catIntoView(false);
    }
    var tall = function (h: number): string { return b ? ' style="height:' + (h - b) + 'px"' : ''; };
    var html = '<div class="mtv-list"><div class="mtv-head" id="mtv-head">' + this.listHead(list) + '</div>' +
      (notice ? connectionBadge(notice, L.bodyTop - 8) : '') +
      '<div class="mtv-body"' + (b ? ' style="top:' + (L.bodyTop + b) + 'px;height:' + (L.bodyHeight - b) + 'px"' : '') + '>';
    var chans = '<div class="mtv-chans" id="mtv-chans"' + tall(L.bodyHeight) + '>' + this.channelRows(list) + '</div>';
    var divider = '<div class="mtv-divider"></div>';
    if (more) {
      html += chans + divider + this.moreOf(list).replace('<div class="mtv-more">', '<div class="mtv-more"' + tall(L.bodyHeight) + '>');
    } else {
      html += this.railHtml(L.bodyHeight - b, b > 0) +
        '<div class="mtv-cats">' + searchField(this.query, this.column === 'categories' && this.onSearch, this.typing) +
        '<div class="mtv-kview" id="mtv-kview"' + tall(L.categoriesHeight) + '>' + this.categoryRows() + '</div></div>' + divider + chans;
    }
    return html + '</div><div class="mtv-foot"><div class="mtv-foot-line"></div><div class="mtv-hints" id="mtv-hints">' + esc(this.hints()) + '</div></div></div>';
  }

  /**
   * The rail: its buttons stand closer once they are more than fill it (RailButton's railFull), and
   * those that still do not fit, with larger text, are reached as the focus goes down to them.
   */
  private railHtml(height: number, underNotice: boolean): string {
    var count = this.railEntries().length;
    var full = count > (underNotice ? 3 : 4);
    var row = (full ? 92 : 100) + 12 + robotoLine(spPx(32, listLayout().scale)) + (full ? 8 : 28);
    var over = this.column === 'rail' ? Math.max(0, 4 + (Math.min(this.railIndex, count - 1) + 1) * row - height) : 0;
    return '<div class="mtv-rail' + (full ? ' full' : '') + '" style="height:' + height + 'px"><div' + (over ? ' style="margin-top:-' + over + 'px"' : '') + '>' + this.railButtons() + '</div></div>';
  }

  /** The rail's buttons, each named under it: muted until the focus reaches it (RailButton). */
  private railButtons(): string {
    var rail = this.railEntries();
    var at = Math.min(this.railIndex, rail.length - 1);
    var html = '';
    for (var i = 0; i < rail.length; i++) {
      var focused = this.column === 'rail' && i === at;
      var b = RAIL[rail[i]];
      html += '<div class="mtv-rail-button"><div class="mtv-tile' + (focused ? ' focus' : '') + '">' + b.icon + '</div>' +
        '<div class="mtv-tile-label' + (focused ? ' focus' : '') + '">' + b.label + '</div></div>';
    }
    return html;
  }

  /**
   * While the TV's keyboard is up, the page is not drawn again around the field: that would take the
   * keyboard away at each letter. What the letters change is put in place instead.
   */
  drawInPlace(): boolean {
    if (this.overlay !== 'list' || !this.typing) return false;
    var input = document.getElementById('mtv-search-input');
    var head = document.getElementById('mtv-head');
    var kview = document.getElementById('mtv-kview');
    var chans = document.getElementById('mtv-chans');
    var hints = document.getElementById('mtv-hints');
    if (!input || !head || !kview || !chans || !hints) return false;
    var list = this.shownList();
    head.innerHTML = this.listHead(list);
    kview.innerHTML = this.categoryRows();
    chans.innerHTML = this.channelRows(list);
    hints.textContent = this.hints();
    return true;
  }

  /** The number typed, and the channel it is, or that there is none (NumberEntryOverlay). */
  private numberOverlay(): string {
    var n = parseInt(this.numberEntry, 10);
    var index = isNaN(n) ? -1 : this.channelNumbered(n);
    var target = index >= 0 ? this.channels[index] : null;
    var html = '<div class="mtv-number"><div class="mtv-number-box"><div class="mtv-number-label">Channel</div>' +
      '<div class="mtv-number-digits">' + esc(this.numberEntry || '_') + '</div><div class="mtv-number-target">';
    if (!target) html += '<span class="mtv-number-none">No channel ' + esc(this.numberEntry) + '</span>';
    else {
      var logo = target.entry.logo;
      if (logo && failedLogos.indexOf(logo) < 0) html += '<img class="mtv-number-logo rc-logo" src="' + esc(logo) + '">';
      html += '<span class="mtv-number-name">' + esc(target.name) + '</span>';
    }
    return html + '</div><div class="mtv-number-hint' + (target ? '' : ' hidden') + '">OK to watch</div></div></div>';
  }

  /**
   * No channels to show yet (EasyModeScreen NoChannelsHint): loading, failed and trying again, or no
   * playlist; with "Open Settings", drawn as the button OK presses, which takes no focus of its own.
   */
  private noChannels(): string {
    var prompt = '<div class="mtv-open-settings"><span class="mtv-open-settings-icon">' + GEAR + '</span>Open Settings</div>';
    if (this.loading && !this.failed) {
      return '<div class="mtv-empty"><div class="dots mtv-empty-dots"><i></i><i></i><i></i></div>' +
        '<div class="mtv-empty-title">' + esc(this.loadStep || 'Loading channels…') + '</div>' +
        '<div class="mtv-empty-text">The first time can take a few minutes. TV starts on its own when they arrive.</div>' + prompt + '</div>';
    }
    var title = this.failed ? 'Can\'t load the channels' : 'No channels yet';
    var detail = this.failed
      ? 'MotionTV keeps trying, and TV starts on its own when they arrive.<br>If this lasts, check the internet connection and the playlist in Settings.'
      : 'Open Settings to add your playlist.';
    return '<div class="mtv-empty"><div class="mtv-empty-title">' + title + '</div><div class="mtv-empty-text">' + detail + '</div>' + prompt + '</div>';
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

  /**
   * The waiting dots (StreamNotices.rememberStreamNotice): with the reason and FluxTV's words at once
   * while a channel is tried again; a channel that is starting or catching up only once it has been
   * waited for [BUSY_GRACE_MS], so that a quick start shows the banner alone. None over the list,
   * the number entry or the ring of OK held. Then what the screen learnt.
   */
  after(): void {
    var view = getDeps().playback.view();
    var watching = this.channels.length > 0 && this.overlay === 'none' && !this.hold.holding();
    var starting = this.pendingPlay !== null;
    var retry = watching && !starting ? view.retry : null;
    var waiting = starting || view.busy;
    var waitedLong = false;
    if (waiting) waitedLong = this.waitedLong(starting ? this.pendingPlay : view.channel, !starting && view.status === 'stalled');
    else this.waitKey = '';
    var on = !!retry || (watching && waitedLong);
    setBusy(on, retry ? retry.message : on && !starting ? view.busyText : '', retry ? problemIcon(retry.problem) : '');
    this.noteNotOn(view);
    this.watchLogos();
    // The focused row's lines, once rested on, are measured: one that is cut slides (slide.ts).
    if (this.overlay === 'list') slide.measure(rootElement());
    else slide.focusRow('', now());
    if (this.overlay === 'playlists') {
      // Playlists scrolls when there are more than the panel holds: the focused one stays in sight.
      var panel = document.getElementById('mtv-chooser-panel');
      var row = document.getElementById('mtv-choice-focus');
      if (panel && row) {
        if (row.offsetTop < panel.scrollTop) panel.scrollTop = row.offsetTop - 40;
        else if (row.offsetTop + row.offsetHeight > panel.scrollTop + panel.clientHeight) panel.scrollTop = row.offsetTop + row.offsetHeight - panel.clientHeight + 40;
      }
    }
    if (this.overlay === 'list' && this.typing) {
      var input = document.getElementById('mtv-search-input') as HTMLInputElement | null;
      if (input) {
        var self = this;
        input.oninput = function () { self.searchTyped(); };
        if (document.activeElement !== input) {
          input.focus();
          try { input.setSelectionRange(input.value.length, input.value.length); } catch (e) { /* not a text input */ }
        }
      }
    }
  }

  /**
   * Whether [channel]'s picture has been waited for [BUSY_GRACE_MS]; counted afresh for each channel, and
   * each time one is chosen (tune). A wait that begins with a stall ([stalled]) is past it already: playback
   * says that a channel stalled mid-play is waited for only once it has been for that long (Playback.view).
   * A start still buffering at its first report is stalled too, but its wait began when it was chosen.
   */
  private waitedLong(channel: Channel | null, stalled: boolean): boolean {
    var key = channel ? channel.key : '';
    var t = now();
    if (key !== this.waitKey) {
      this.waitKey = key;
      this.waitSince = stalled ? t - BUSY_GRACE_MS : t;
      clearTimeout(this.waitTimer);
      if (!stalled) this.waitTimer = setTimeout(refresh, BUSY_GRACE_MS + 20);
    }
    return t - this.waitSince >= BUSY_GRACE_MS;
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
    // The list's, the banner's and More's keep their place, empty, as Android's NetworkImage does.
    var kept = rootElement().querySelectorAll('img.mtv-logo-img');
    for (var k = 0; k < kept.length; k++) {
      var keptImg = kept[k] as HTMLImageElement;
      var hide = function (el: HTMLImageElement) {
        return function () {
          logoFailed(el.getAttribute('src') || '');
          if (el.parentNode) el.parentNode.removeChild(el);
        };
      }(keptImg);
      if (keptImg.complete && keptImg.naturalWidth === 0 && keptImg.getAttribute('src')) hide();
      else keptImg.onerror = hide;
    }
    var logos = rootElement().querySelectorAll('img.rc-logo');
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
