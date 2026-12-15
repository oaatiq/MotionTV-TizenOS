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
import { StepRun, HeldZapPace, stepFrom, QUICK_STEP_MS, HELD_STEP_WAIT_MS } from '../core/steps';
import { BUSY_GRACE_MS } from '../core/recovery';
import { otherVersion, Versioned } from '../core/channelVersions';
import { Channel, LoadResult, loadForWatch, hasSource } from './sources';
import { activePlaylist, setLastChannel, toggleFavorite, favoritesOnly, takeLegacyLastChannel } from './playlists';
import { groupsOf } from '../core/lineup';
import { PlaybackView } from './playback';
import { problemIcon } from './icons';
import { settings } from './settings';
import * as records from './records';
import { developerBuild } from './flavour';
import { Screen, esc, refresh, drawNow, afterPaint, setBusy, setCalibrationClock, currentScreen, getDeps, rootElement } from './screen';

var LAST_CHANNEL_SAVE_DELAY_MS = 3000;
/** OK held this long on the picture opens Settings, on letting go (AppViewModel.HOLD_FOR_SETTINGS_MS). */
export var HOLD_FOR_SETTINGS_MS = 2000;
/** The ring shows only once OK has been held this long: a plain press never flashes it. */
var HOLD_HINT_AFTER_MS = 400;
var BANNER_MS = 4500; // FluxTV BANNER_MS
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
var LIST_ROWS = 8;

/** A category of the channel list: its name and its channels' places in the whole list. */
/** [key]: BROWSE_FAVORITES, BROWSE_ALL or the group's own name, as Android keys its categories. */
interface Category { key: string; name: string; members: number[]; }

/** The last channel focused in the list, and the category it was focused in (ChannelListOverlay's ListPlace). */
interface ListPlace { category: string; key: string; }

/** Keys of the two built-in categories at the top of the column (AppViewModel BROWSE_FAVORITES, BROWSE_ALL). */
var BROWSE_FAVORITES = '\u0000favorites';
var BROWSE_ALL = '\u0000all';

/**
 * OK held this long on a channel in the list toggles its favorite, on letting go (the system's
 * long-press time Android's RemoteOk uses: 400 ms from Android 12, 500 ms before; 500 ms here).
 */
var FAVORITE_HOLD_MS = 500;

function clock(): string {
  var d = new Date();
  var two = function (n: number): string { return n < 10 ? '0' + n : String(n); };
  return two(d.getHours()) + ':' + two(d.getMinutes());
}

// Material Design's "settings" icon (Apache 2.0), as MotionTV's rail shows it.
export var GEAR = '<svg viewBox="0 0 24 24"><path d="M19.14 12.94c.04-.3.06-.61.06-.94 0-.32-.02-.64-.07-.94l2.03-1.58c.18-.14.23-.41.12-.61l-1.92-3.32c-.12-.22-.37-.29-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54c-.04-.24-.24-.41-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96c-.22-.08-.47 0-.59.22L2.74 8.87c-.12.21-.08.47.12.61l2.03 1.58c-.05.3-.09.63-.09.94s.02.64.07.94l-2.03 1.58c-.18.14-.23.41-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.01-1.58zM12 15.6c-1.98 0-3.6-1.62-3.6-3.6s1.62-3.6 3.6-3.6 3.6 1.62 3.6 3.6-1.62 3.6-3.6 3.6z"/></svg>';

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
    this.timer = setTimeout(function () { self.frame(); }, HOLD_HINT_AFTER_MS);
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
  /**
   * Back on the picture with no channels. Android does nothing then (there is no list to open); the
   * developer build goes back to the probe's home.
   */
  backWithoutChannels?: () => void;
}

export class WatchScreen implements Screen {
  /** See-through to the video only when there are channels; a message alone gets the dark page. */
  get transparent(): boolean { return this.channels.length > 0; }
  private channels: Channel[] = [];
  /** The saved playlist [channels] are from: favorites and the last channel are kept for it. */
  private playlistId: string | null = null;
  private played = false;
  private loaded = false;
  private loading = false;
  /** A provider is set, but no channels could be loaded: tried again by itself (firstLoadFailed). */
  private failed = false;
  private loadMessage = '';
  private loadStep = '';
  private currentIndex = -1;
  private overlay: 'none' | 'list' | 'number' = 'none';
  /** In the list: the focused channel's place in the shown category. */
  private focus = 0;
  private categories: Category[] = [];
  private column: 'rail' | 'categories' | 'channels' = 'channels';
  /** The category whose channels the list shows, and the one focused in the categories' column. */
  private shownCat = 0;
  private catFocus = 0;
  private previewTimer: any = null;
  private place: ListPlace | null = null;
  private numberEntry = '';
  private numberTimer: any = null;
  private transient = '';
  private transientTimer: any = null;
  private clockTimer: any = null;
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

  constructor(private hooks: LiveHooks) {}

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
    clearTimeout(this.retryTimer);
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
    clearTimeout(this.runTimer);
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
    setBusy(false, '');
    setCalibrationClock(false);
    getDeps().playback.stop('left Watch');
  }

  /** The app was hidden and is back: the channel on before plays again. */
  resume(): void {
    if (this.channels.length && this.currentIndex >= 0) this.tune(this.currentIndex, now(), 'resume');
  }

  /** The network is back: a first load that failed is tried again, after a moment for it to settle. */
  networkBack(): void {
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
        self.currentIndex = self.startIndex();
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
   * The channel TV starts on (StartChannel.startChannelOf): the playlist's own last channel, else the
   * first. "When MotionTV opens: a chosen channel" comes with Preferences (phase D).
   */
  private startIndex(): number {
    var p = activePlaylist();
    var last = p ? p.lastChannelStableId : null;
    for (var i = 0; i < this.channels.length; i++) if (this.channels[i].stableId === last) return i;
    return 0;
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
    var on = this.channels[this.currentIndex];
    var onKey = on ? on.key : null;
    this.channels = fresh.channels;
    this.forgetChannels();
    this.categories = [];
    this.buildCategories();
    this.currentIndex = -1;
    for (var i = 0; i < this.channels.length; i++) if (this.channels[i].key === onKey) this.currentIndex = i;
    if (this.currentIndex < 0) this.currentIndex = 0;
    if (this.overlay === 'list') {
      // The open list follows the channel on, as when it was opened.
      this.catFocus = this.shownCat = this.startCategory();
      this.focusIn(this.shownCat);
    }
    this.loadMessage = fresh.message;
    records.info('Channel list refreshed in the background', { channels: this.channels.length });
    refresh();
  }

  /** The channel on becomes [index]; the one it was is where PRE-CH goes back to. */
  private becomeCurrent(index: number): void {
    var was = this.channels[this.currentIndex];
    var next = this.channels[index];
    if (was && next && was.key !== next.key) this.previousKey = was.key;
    this.currentIndex = index;
  }

  /**
   * Plays channel [index]. AVPlay clears the picture as it lets the last channel go (no frame is kept,
   * one player or two: seen on the test TV), so the banner is painted first, and the channel is handed
   * to AVPlay only then: the screen never stands black with nothing on it. Whatever was open closes
   * (AppViewModel.tuneTo).
   */
  private tune(index: number, selectedAt: number, reason: string, direction?: number): void {
    clearTimeout(this.runTimer);
    this.becomeCurrent(index);
    this.closeOverlay();
    this.clearTransient();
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
      if (currentScreen() !== self || document.hidden) return;
      if (self.playedIndex !== index && self.playedIndex >= 0) self.previousIndex = self.playedIndex;
      self.playedIndex = index;
      getDeps().playback.play(channel, selectedAt, reason, null, next);
    });
    clearTimeout(this.saveTimer);
    var playlistId = this.playlistId;
    this.saveTimer = setTimeout(function () {
      if (playlistId) setLastChannel(playlistId, channel.stableId);
    }, LAST_CHANNEL_SAVE_DELAY_MS);
  }

  /** The banner, for its time (AppViewModel.showChannelInfo): only over the picture. */
  private showBanner(): void {
    if (this.overlay !== 'none') return;
    this.bannerUntil = now() + BANNER_MS;
    clearTimeout(this.bannerTimer);
    this.bannerTimer = setTimeout(refresh, BANNER_MS + 50);
    refresh();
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
    this.becomeCurrent(next);
    this.closeOverlay();
    this.clearTransient();
    this.showBanner();
    clearTimeout(this.runTimer);
    var self = this;
    this.runTimer = setTimeout(function () { self.tune(self.currentIndex, t, 'switch-run', direction); }, held ? HELD_STEP_WAIT_MS : QUICK_STEP_MS);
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

  /** The lineup's channel with number [n] (UiState.channelNumbered). */
  private channelNumbered(n: number): number {
    for (var i = 0; i < this.channels.length; i++) if (this.channels[i].number === n) return i;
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
  }

  // ---- the channel list (ChannelListOverlay) ----

  /** Categories in the order the provider lists them; channels with none share one. */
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
   * The focus in category [c]'s channels: the channel last focused there while the list is open,
   * else the channel on, if it is there, else the first.
   */
  private focusIn(c: number): void {
    var members = this.categories[c].members;
    var back = -1;
    if (this.place && this.place.category === this.categories[c].key) {
      for (var i = 0; i < members.length; i++) if (this.channels[members[i]].key === this.place.key) back = i;
    }
    var on = members.indexOf(this.currentIndex);
    this.focus = back >= 0 ? back : on >= 0 ? on : 0;
    // A category only previewed, the focus still on the categories, focuses no channel.
    if (this.column === 'channels') this.remember();
  }

  /** The channel focused now is the place the list comes back to. */
  private remember(): void {
    var members = this.categories[this.shownCat] ? this.categories[this.shownCat].members : [];
    var index = members[this.focus];
    if (index !== undefined) this.place = { category: this.categories[this.shownCat].key, key: this.channels[index].key };
  }

  private openList(): void {
    if (!this.channels.length) return;
    if (!this.categories.length) this.buildCategories();
    this.overlay = 'list';
    this.column = 'channels';
    this.bannerUntil = 0;
    this.place = null;
    this.listOkDownAt = 0;
    this.catFocus = this.shownCat = this.startCategory();
    this.focusIn(this.shownCat);
    // A category the list opens on with no channels (Favorites) leaves the focus on the categories.
    if (!this.categories[this.shownCat].members.length) this.column = 'categories';
    refresh();
  }

  private leaveList(): void {
    clearTimeout(this.previewTimer);
    this.place = null;
  }

  /** The focused category's channels, once the focus has rested on it [CATEGORY_PREVIEW_MS]. */
  private previewSoon(): void {
    clearTimeout(this.previewTimer);
    var self = this;
    this.previewTimer = setTimeout(function () {
      if (self.overlay !== 'list' || self.column !== 'categories' || self.shownCat === self.catFocus) return;
      self.shownCat = self.catFocus;
      self.focusIn(self.shownCat);
      refresh();
    }, CATEGORY_PREVIEW_MS);
  }

  /** OK or ▶ on a category: its channels, with the focus on them (openCategory). */
  private openCategory(c: number): void {
    clearTimeout(this.previewTimer);
    this.shownCat = c;
    this.column = 'channels';
    this.focusIn(c);
  }

  key(k: Key, phase: 'down' | 'up', repeat: boolean, t: number): boolean {
    var first = phase === 'down' && !repeat;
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
      if (first) this.onDigit(digit, t);
      return true;
    }
    if (this.overlay === 'list') return this.listKey(k, phase, repeat, t);
    if (this.overlay === 'number') return this.numberKey(k, phase, first, t);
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

  // As MotionTV's channel list: ▲ ▼ move the focus and never tune; OK tunes; ◀ goes to the
  // categories and on to Settings, ▶ back; moving through the categories shows each one's channels.
  private listKey(k: Key, phase: 'down' | 'up', repeat: boolean, t: number): boolean {
    if (k === 'ok' && this.column === 'channels') return this.channelOk(phase, repeat, t);
    if (phase !== 'down') return true;
    var first = !repeat;
    if (k === 'back') {
      // As on Android: Back on the picture opened the list; Back here leaves the app, with no question.
      if (first) {
        records.info('Leaving: Back in the channel list');
        getDeps().exit();
      }
      return true;
    }
    var step = k === 'up' ? -1 : k === 'down' ? 1 : 0;
    if (this.column === 'rail') {
      if (k === 'right') this.column = 'categories';
      else if (k === 'ok' && first) { this.hooks.openSettings(); return true; }
    } else if (this.column === 'categories') {
      if (step) {
        this.catFocus = Math.max(0, Math.min(this.categories.length - 1, this.catFocus + step));
        this.previewSoon();
      } else if (k === 'left') {
        // Only a fresh press goes on to Settings: a held ◀ that brought the focus here stops here.
        if (first) this.column = 'rail';
      } else if (k === 'right' || (k === 'ok' && first)) {
        this.openCategory(this.catFocus);
      }
    } else {
      var members = this.categories[this.shownCat].members;
      if (step) {
        this.focus = Math.max(0, Math.min(members.length - 1, this.focus + step));
        this.remember();
      } else if (k === 'left') {
        this.column = 'categories';
        this.catFocus = this.shownCat;
      }
    }
    refresh();
    return true;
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
        this.listOkWatchdog = setTimeout(function () { if (self.listOkDownAt) self.channelOkReleased(seenAt); }, 700);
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
    var members = this.categories[this.shownCat].members;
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
    var name = '\u2068' + channel.name + '\u2069';
    toggleFavorite(this.playlistId, channel.stableId);
    var fav = this.categoryAt(BROWSE_FAVORITES);
    if (fav >= 0) this.categories[fav].members = this.favoriteMembers();
    if (this.shownCat === fav && was) {
      var left = this.categories[fav].members.length;
      if (!left) {
        this.column = 'categories';
        this.catFocus = fav;
        this.place = null;
      } else {
        this.focus = Math.min(this.focus, left - 1);
        this.remember();
      }
    }
    this.showTransient(was ? name + ' removed from Favorites' : name + ' added to Favorites');
  }

  render(): string {
    if (!this.channels.length) return this.noChannels();
    var view = getDeps().playback.view();
    var shownChannel = this.channels[this.currentIndex] || null;
    var html = '';
    if (this.overlay === 'list') html += this.list();
    var watching = this.overlay === 'none';
    var mine = view.channel === shownChannel && this.pendingPlay === null;
    var problem = mine && view.status === 'failed' ? view.problem : null;
    if (problem && shownChannel && watching) html += this.reconnecting(shownChannel, problem);
    // Not twice: a retry and the reconnecting screen show the connection's reason themselves.
    if (view.notice && this.overlay !== 'list' && !problem && !view.retry) html += '<div class="corner-notice">' + esc(view.notice) + '</div>';
    if (shownChannel && watching && now() < this.bannerUntil && !problem) {
      // The codec and the start time are the probe's measurements: the developer build's alone.
      var status = !developerBuild() ? '' : now() < this.soundNoteUntil ? this.soundNote : mine && (view.status === 'playing' || view.status === 'stalled') ? view.message : '';
      html += '<div class="banner"><span class="num">' + shownChannel.number + '</span><div class="what"><div class="name">' + esc(shownChannel.name) + '</div>' +
        '<div class="group">' + esc(shownChannel.group || '') + '</div>' + (status ? '<div class="status">' + esc(status) + '</div>' : '') + '</div></div>';
    }
    if (this.overlay === 'number') html += this.numberOverlay();
    if (this.transient) html += '<div class="mtv-transient"><div class="mtv-transient-box">' + esc(this.transient) + '</div></div>';
    return html;
  }

  /** The channel list: Settings on the rail, the categories, the shown category's channels. */
  private list(): string {
    var cat = this.categories[this.shownCat];
    var n = cat.members.length;
    var html = '<div class="mtv-list"><div class="mtv-head"><span class="mtv-title">' + esc(cat.name) + '</span><span class="mtv-count">' +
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
        '</span><span class="mtv-num">' + this.channels[index].number + '</span><span class="mtv-name">' + esc(this.channels[index].name) + '</span>' +
        (this.isFavorite(index) ? '<span class="mtv-star">★</span>' : '') + '</div>';
    }
    // A category with nothing in it (ChannelListOverlay's empty texts; search comes with phase D).
    if (!n) html += '<div class="mtv-empty-cat">' + (cat.key === BROWSE_FAVORITES ? 'No favorite channels yet.' : 'No channels.') + '</div>';
    var hints = this.column === 'channels' ? 'OK: watch • ◀: categories • Back: leave'
      : this.column === 'categories' ? 'OK: open • ◀: settings • Back: leave' : 'OK: settings • ▶: categories • Back: leave';
    return html + '</div><div class="mtv-hints">' + hints + '</div></div>';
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
    if (waiting) waitedLong = this.waitedLong(starting ? this.pendingPlay : view.channel);
    else this.waitKey = '';
    var on = !!retry || (watching && waitedLong);
    setBusy(on, retry ? retry.message : on && !starting ? view.busyText : '', retry ? problemIcon(retry.problem) : '');
    this.noteNotOn(view);
    this.watchLogos();
  }

  /** Whether [channel]'s picture has been waited for [BUSY_GRACE_MS]; counted afresh for each channel. */
  private waitedLong(channel: Channel | null): boolean {
    var key = channel ? channel.key : '';
    var t = now();
    if (key !== this.waitKey) {
      this.waitKey = key;
      this.waitSince = t;
      clearTimeout(this.waitTimer);
      this.waitTimer = setTimeout(refresh, BUSY_GRACE_MS + 20);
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
