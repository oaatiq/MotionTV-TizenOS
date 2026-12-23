// Which screen MotionTV shows, as Android MotionTV's modes (AppViewModel AppMode, FluxApp.kt):
//   STARTING  the name and "Starting television…" while the channels are read or downloaded
//   WELCOME   the quick setup of a first start (welcome.ts), while there is no playlist and no PIN
//   EASY      TV: the picture and what goes over it (live.ts)
//   ADMIN     Settings (admin.ts)
//   LIBRARY   Movies and Series of an account with a provider (libraryScreen.ts), TV stopped meanwhile
//
// The way in: no playlist, the quick setup (or Settings on Playlists once a Settings PIN is set, as
// Android's welcomeFits); a playlist with channels saved on the TV, TV on the
// last channel at once; a playlist with none saved, "Preparing television…" for 20 s at most, then TV
// with "Loading channels…" while the download carries on. Settings stops the stream; leaving it tunes
// the channel again (requestAdmin, exitAdmin).

import * as records from './records';
import { show, currentScreen, refresh } from './screen';
import { WatchScreen } from './live';
import { AdminScreen, installedVersion } from './admin';
import { StartingScreen } from './starting';
import { WelcomeScreen } from './welcome';
import { App } from './boot';
import { hasSource, guideUrlsOf, Channel } from './sources';
import { playlists, adminPin, activePlaylist } from './playlists';
import { LibraryScreen } from './libraryScreen';
import { LibraryKind } from '../core/library';
import { loginFromLink, serverLabel, sameCatalogue, XtreamLogin } from '../core/xtream';
import * as flows from './playlistFlows';
import { keepGuideCurrent } from './guide';
import { GuideEntry } from '../core/xmltv';
import * as quiet from './quiet';

export interface Shell {
  watch: WatchScreen;
  admin: AdminScreen;
  starting: StartingScreen;
  welcome: WelcomeScreen;
  library: LibraryScreen;
  /** Settings, from TV (AppViewModel.requestAdmin). */
  requestAdmin: () => void;
  /** TV, from Settings (AppViewModel.exitAdmin). */
  exitAdmin: () => void;
  /** The first screen once the settings are in: the quick setup, Settings on Playlists, or TV by way of the start-up. */
  route: () => void;
}

export function makeShell(app: App, options: { backWithoutChannels?: () => void }): Shell {
  var watch = new WatchScreen({ openSettings: requestAdmin, openLibrary: openLibrary, backWithoutChannels: options.backWithoutChannels });
  // Background work waits while a change is on its way to AVPlay (quiet.ts).
  quiet.holdWhile(function () { return watch.handingOver(); });
  var admin = new AdminScreen({
    exitToTv: exitAdmin,
    openLibrary: openLibrary,
    exitApp: function () {
      records.info('Leaving: Exit MotionTV in Settings');
      app.exit();
    },
    channelOn: function () { return watch.channelOn(); },
    channels: function () { return { count: watch.channelCount(), loading: watch.isLoading() }; },
    loadNote: function () { return watch.loadNote(); },
    flow: {
      current: function () { return watch.currentChannels(); },
      loaded: function () { return watch.hasChannels(); }
    },
    data: {
      channels: function () { return watch.currentChannels(); },
      playlistId: function () { return watch.channelsPlaylistId(); },
      lineup: function () { return watch.lineup(); },
      channelOn: function () { return watch.channelOn(); },
      version: installedVersion
    }
  });
  var starting = new StartingScreen(watch, function () { show(watch); });
  var flowHooks = {
    current: function () { return watch.currentChannels(); },
    loaded: function () { return watch.hasChannels(); }
  };
  var welcome = new WelcomeScreen({
    flow: flowHooks,
    finish: startWatching,
    openSettings: requestAdmin,
    openLibrary: openLibrary,
    offers: function (playlistId, kind) {
      var offered = library.model.offered;
      return offered && offered.playlistId === playlistId ? offered[kind] : null;
    },
    exitApp: function () { app.exit(); }
  });
  var library = new LibraryScreen({ close: function () { show(watch); }, player: app.player, screensaver: app.screensaver });
  // An account just added: the categories of its films and series are read once its channels are in, for
  // the quick setup's All set, and for Movies and Series to open on them at once.
  var early: string | null = null;
  flows.onFlowChange(function () {
    var status = flows.flowState().addStatus;
    if (!status || status.kind !== 'added' || status.playlistId === early) return;
    early = status.playlistId;
    var added = playlists().filter(function (p) { return p.id === early; })[0];
    var login = added ? loginFromLink(added.url) : null;
    if (login) library.model.prefetchAll(login, added.id);
  });
  library.onEarlyRead = function () { if (currentScreen() === welcome) refresh(); };
  /** What was watched of [playlistId]'s films goes, and [login]'s catalogue, unless a saved playlist still has that account. */
  function forgetFilms(playlistId: string, login: XtreamLogin | null): void {
    var same = login && playlists().some(function (p) {
      var other = loginFromLink(p.url);
      return !!other && serverLabel(other) === serverLabel(login!) && other.username === login!.username;
    });
    library.model.forgetPlaylist(playlistId, same ? null : login);
  }
  flows.onDeleted(function (deleted) { forgetFilms(deleted.id, loginFromLink(deleted.url)); });
  // Another provider's account in the same playlist has other films under the same numbers: Continue
  // watching would play one for another.
  flows.onRelinked(function (id, before, after) {
    var was = loginFromLink(before);
    var is = loginFromLink(after);
    if (was && !(is && sameCatalogue(was, is))) forgetFilms(id, was);
  });
  // The programme guide of the playlist in use: the link set for it in Settings, else the ones it names.
  var guideChannels: Channel[] | null = null;
  var guideEntries: GuideEntry[] = [];
  keepGuideCurrent({
    playing: function () { return watch.hasPlayed(); },
    request: function () {
      var id = watch.channelsPlaylistId();
      if (!id) return null;
      var set = '';
      var all = playlists();
      for (var i = 0; i < all.length; i++) if (all[i].id === id) set = all[i].guideUrl;
      var channels = watch.currentChannels();
      if (channels !== guideChannels) {
        guideChannels = channels;
        guideEntries = channels.map(function (c) { return c.entry; });
      }
      return { sources: set ? [set] : guideUrlsOf(id), playlistId: id, channels: guideEntries };
    }
  });
  app.watch(watch);

  function requestAdmin(): void {
    if (currentScreen() === admin) return;
    records.info('Settings opened');
    admin.opening();
    show(admin);
  }

  /** Movies or Series of the account in use (AppViewModel.openLibrary): TV stops, and its connection with it. */
  function openLibrary(kind: LibraryKind): void {
    var p = activePlaylist();
    var login = p ? loginFromLink(p.url) : null;
    if (!p || !login) return;
    if (admin.takeChange()) watch.invalidate();
    records.info((kind === 'movies' ? 'Movies' : 'Series') + ' opened');
    library.opening(login, p.id, kind);
    show(library);
  }

  /**
   * Leaves Settings for TV. With still no playlist and no channels, MotionTV goes back to its quick
   * setup instead, which is where a first playlist is added: TV would have nothing to show.
   */
  function exitAdmin(): void {
    records.info('Settings closed');
    if (welcomeFits() && !watch.hasChannels()) {
      openWelcome();
      return;
    }
    startWatching();
  }

  /** TV, from Settings or the quick setup: the channels again if the playlist changed. */
  function startWatching(): void {
    if (admin.takeChange()) watch.invalidate();
    show(watch);
  }

  /** The quick setup fits a first start: no playlist yet to protect, and no Settings PIN (welcomeFits). */
  function welcomeFits(): boolean {
    return playlists().length === 0 && adminPin() === '';
  }

  function openWelcome(): void {
    welcome.opening();
    show(welcome);
  }

  function route(): void {
    if (!hasSource()) {
      if (welcomeFits()) {
        records.info('No playlist yet: the quick setup opens');
        openWelcome();
        return;
      }
      records.info('No playlist yet: Settings opens on Playlists');
      admin.opening();
      show(admin);
      return;
    }
    if (currentScreen() !== starting) show(starting);
    starting.begin();
  }

  return { watch: watch, admin: admin, starting: starting, welcome: welcome, library: library, requestAdmin: requestAdmin, exitAdmin: exitAdmin, route: route };
}
