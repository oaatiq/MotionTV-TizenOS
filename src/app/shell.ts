// Which screen MotionTV shows, as Android MotionTV's modes (AppViewModel AppMode, FluxApp.kt):
//   STARTING  the name and "Starting television…" while the channels are read or downloaded
//   EASY      TV: the picture and what goes over it (live.ts)
//   ADMIN     Settings (admin.ts)
// Android's WELCOME, the quick setup of a first start, comes with phase D of docs/parity; until then a
// first start with no playlist opens Settings on Playlists, as Android does when the quick setup does
// not fit.
//
// The way in: no playlist, Settings on Playlists; a playlist with channels saved on the TV, TV on the
// last channel at once; a playlist with none saved, "Preparing television…" for 20 s at most, then TV
// with "Loading channels…" while the download carries on. Settings stops the stream; leaving it tunes
// the channel again (requestAdmin, exitAdmin).

import * as records from './records';
import { show, currentScreen } from './screen';
import { WatchScreen } from './live';
import { AdminScreen, installedVersion } from './admin';
import { StartingScreen } from './starting';
import { App } from './boot';
import { hasSource, guideUrlsOf, Channel } from './sources';
import { playlists } from './playlists';
import { keepGuideCurrent } from './guide';
import { GuideEntry } from '../core/xmltv';

export interface Shell {
  watch: WatchScreen;
  admin: AdminScreen;
  starting: StartingScreen;
  /** Settings, from TV (AppViewModel.requestAdmin). */
  requestAdmin: () => void;
  /** TV, from Settings (AppViewModel.exitAdmin). */
  exitAdmin: () => void;
  /** The first screen once the settings are in: Settings on Playlists, or TV by way of the start-up. */
  route: () => void;
}

export function makeShell(app: App, options: { backWithoutChannels?: () => void }): Shell {
  var watch = new WatchScreen({ openSettings: requestAdmin, backWithoutChannels: options.backWithoutChannels });
  var admin = new AdminScreen({
    exitToTv: exitAdmin,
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

  function exitAdmin(): void {
    if (admin.takeChange()) watch.invalidate();
    records.info('Settings closed');
    show(watch);
  }

  function route(): void {
    if (!hasSource()) {
      records.info('No playlist yet: Settings opens on Playlists');
      admin.opening();
      show(admin);
      return;
    }
    if (currentScreen() !== starting) show(starting);
    starting.begin();
  }

  return { watch: watch, admin: admin, starting: starting, requestAdmin: requestAdmin, exitAdmin: exitAdmin, route: route };
}
