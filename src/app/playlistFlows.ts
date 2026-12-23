// Adding, switching and refreshing playlists, as Android MotionTV's AppViewModel does it
// (addTypedPlaylist, addSignIn, addPlaylist, usePlaylist, refreshNow), and what Settings says of each
// (UiState.addStatus, lastRefreshMessage, switched).
//
// A playlist is saved only once it has loaded, so a link that does not work changes nothing. It is
// not put in use either, unless it is the first: then there is nothing it could replace, and TV
// starts on it. Replacing the playlist in use takes "Use this playlist", which also loads it first.

import { loginFromParts, loginFromLink, linkOf } from '../core/xtream';
import { Channel, loadPlaylist, checkLink, noteOf } from './sources';
import {
  SavedPlaylist, playlists, activePlaylist, playlistById, addPlaylist, setActivePlaylist, newPlaylistId,
  defaultName, sameLink, linkProblem, isAccountLink, renamePlaylist as renameSaved, setPlaylistLink,
  setGuideUrl as setSavedGuideUrl, deletePlaylist as deleteSaved
} from './playlists';
import { describeProblem, describeRefresh, signInFormProblem, channelsText } from './words';
import * as records from './records';

/** MotionTV's demo channels (FluxTV build.gradle.kts, the play build's SAMPLE_PLAYLIST_URL / NAME). */
export var DEMO_PLAYLIST_URL = 'https://raw.githubusercontent.com/oaatiq/FluxTV/main/play/demo-playlist.m3u';
export var DEMO_PLAYLIST_NAME = 'MotionTV demo';

export type AddStatus =
  | { kind: 'checking'; signIn: boolean; step: string }
  | { kind: 'added'; playlistId: string; name: string; count: number; inUse: boolean }
  | { kind: 'already'; playlistId: string; name: string }
  | { kind: 'failed'; message: string };

export interface FlowHooks {
  /** The channels TV has now (a refresh keeps their numbers). */
  current: () => Channel[];
  /** Whether TV has channels on screen now (a failure then keeps them). */
  loaded: () => boolean;
}

interface State {
  addStatus: AddStatus | null;
  /** What the last refresh, switch or edit said. */
  lastRefreshMessage: string | null;
  /** A switch, a refresh or a new link is loading (UiState.isRefreshing). */
  refreshing: boolean;
  /** What that load is doing now (UiState.loadProgress), or empty. */
  step: string;
  /** "Use this playlist" has put this one in use. */
  switched: { playlistId: string; name: string; count: number } | null;
  /** The playlist in use, or its channels, changed: TV loads them again when Settings is left. */
  changed: boolean;
  /** The channel list's Playlists is loading this one (PlaylistSwitch.Loading). */
  watching: string | null;
}

var state: State = { addStatus: null, lastRefreshMessage: null, refreshing: false, step: '', switched: null, changed: false, watching: null };
var adding = false;
var listeners: (() => void)[] = [];

function changed(): void {
  for (var i = 0; i < listeners.length; i++) listeners[i]();
}

export function onFlowChange(listener: () => void): void {
  listeners.push(listener);
}

export function flowState(): State {
  return state;
}

/** Whether the playlist in use or its channels changed since TV last heard (exitAdmin). */
export function takePlaylistChange(): boolean {
  var was = state.changed;
  state.changed = false;
  return was;
}

/** Settings opened again: what was said last time goes (clearPlaylistMessages). */
export function clearPlaylistMessages(): void {
  state.lastRefreshMessage = null;
  state.switched = null;
  if (state.addStatus && state.addStatus.kind !== 'checking') state.addStatus = null;
  changed();
}

/** A link typed on the TV. */
export function addTypedPlaylist(link: string, name: string, hooks: FlowHooks): void {
  startAdd(link.trim(), name, false, hooks);
}

/** The demo channels, in one press, so there is something to watch now. */
export function addDemoPlaylist(hooks: FlowHooks): void {
  startAdd(DEMO_PLAYLIST_URL, DEMO_PLAYLIST_NAME, false, hooks);
}

/**
 * An account with a provider, signed in to with the server, user name and password the provider
 * gave. It is saved as the account's playlist link (get.php), so from then on it is a playlist like
 * any other.
 */
export function addSignIn(server: string, username: string, password: string, name: string, hooks: FlowHooks): void {
  if (adding) return;
  var login = loginFromParts(server, username, password);
  if (!login) {
    state.addStatus = { kind: 'failed', message: signInFormProblem(server, username, password) };
    changed();
    return;
  }
  startAdd(linkOf(login), name, true, hooks);
}

function startAdd(link: string, name: string, signIn: boolean, hooks: FlowHooks): void {
  if (adding) return;
  adding = true;
  state.addStatus = { kind: 'checking', signIn: signIn, step: '' };
  changed();
  addPlaylistNow(link, name, hooks, function (step) {
    if (state.addStatus && state.addStatus.kind === 'checking') {
      state.addStatus.step = step;
      changed();
    }
  }).then(function (status) {
    adding = false;
    state.addStatus = status;
    changed();
  });
}

function addPlaylistNow(link: string, name: string, hooks: FlowHooks, onStep: (step: string) => void): Promise<AddStatus> {
  if (link === '') return Promise.resolve({ kind: 'failed', message: 'Enter the playlist link first.' } as AddStatus);
  var problem = linkProblem(link);
  if (problem) return Promise.resolve({ kind: 'failed', message: problem } as AddStatus);
  var saved = playlists();
  for (var i = 0; i < saved.length; i++) {
    if (sameLink(saved[i], link, 'url')) return Promise.resolve({ kind: 'already', playlistId: saved[i].id, name: saved[i].name } as AddStatus);
  }
  var playlist: SavedPlaylist = {
    id: newPlaylistId(), name: name.trim() || defaultName(link, saved), url: link, type: 'url', favorites: [],
    lastChannelStableId: null, guideUrl: '', account: null, startChannelStableId: null
  };
  var first = activePlaylist() === null;
  var account = isAccountLink(link, 'url');
  var loading = first
    ? loadPlaylist(playlist, { old: [], loadedNow: hooks.loaded(), onStep: onStep }).then(function (r) {
      return { ok: r.ok, count: r.channels.length, failure: r.failure, account: r.account };
    })
    : checkLink(link, onStep);
  return loading.then(function (outcome) {
    if (!outcome.ok) {
      records.info('Could not add “' + playlist.name + '”: ' + (outcome.failure ? outcome.failure.reason : 'not loaded'));
      return { kind: 'failed', message: outcome.failure ? describeProblem(outcome.failure, account) : 'Could not load the playlist.' } as AddStatus;
    }
    // With what the provider said about the account, for Settings › Playlists.
    playlist.account = noteOf(outcome.account, null);
    addPlaylist(playlist, first);
    records.info('Added “' + playlist.name + '” (' + channelsText(outcome.count) + ')' + (first ? ', now in use' : ''));
    if (first) state.changed = true;
    return { kind: 'added', playlistId: playlist.id, name: playlist.name, count: outcome.count, inUse: first } as AddStatus;
  });
}

/** What a switch, a refresh or a new link's load is doing, for the line that says it. */
function onLoadStep(step: string): void {
  if (!state.refreshing) return;
  state.step = step;
  changed();
}

/**
 * "Use this playlist": it is loaded first, and only once it has loaded does it replace the one in
 * use, so a playlist that will not load leaves TV as it was. TV then resumes this playlist's own last
 * channel, else its first.
 */
export function usePlaylist(id: string, hooks: FlowHooks): void {
  var playlist = playlistById(id);
  var before = activePlaylist();
  if (!playlist || state.refreshing || (before && before.id === id)) return;
  var target = playlist;
  state.refreshing = true;
  state.step = '';
  state.lastRefreshMessage = null;
  state.switched = null;
  changed();
  loadPlaylist(target, { old: [], loadedNow: hooks.loaded(), onStep: onLoadStep }).then(function (r) {
    state.refreshing = false;
    state.step = '';
    if (r.ok) {
      setActivePlaylist(target.id);
      state.changed = true;
      state.switched = { playlistId: target.id, name: target.name, count: r.channels.length };
      records.info('Now using “' + target.name + '” (' + channelsText(r.channels.length) + ')');
    } else {
      var failure = r.failure;
      state.lastRefreshMessage = (failure ? describeProblem(failure, isAccountLink(target.url, target.type)) : 'Could not load the playlist.') +
        (before ? ' Still using “' + before.name + '”.' : '');
      records.info('Could not switch to “' + target.name + '”: ' + (failure ? failure.reason : 'not loaded'));
    }
    changed();
  });
}

/**
 * The channel list's Playlists (AppViewModel.watchPlaylist): as Use this playlist, it is loaded first
 * and replaces the one on TV only once it has loaded, so one that will not load leaves TV as it was.
 * [done] hears how it went: true and "Now watching “…”" once it is in use, else false and what to say.
 * False when nothing was started: the playlist is unknown, or a load is under way (OK pressed twice
 * must not switch twice).
 */
export function watchPlaylist(id: string, hooks: FlowHooks, done: (ok: boolean, message: string) => void): boolean {
  var playlist = playlistById(id);
  if (!playlist || state.refreshing) return false;
  var before = activePlaylist();
  var target = playlist;
  state.refreshing = true;
  state.watching = id;
  state.step = '';
  changed();
  loadPlaylist(target, { old: [], loadedNow: hooks.loaded(), onStep: onLoadStep }).then(function (r) {
    state.refreshing = false;
    state.watching = null;
    state.step = '';
    if (r.ok) {
      setActivePlaylist(target.id);
      records.info('Now using “' + target.name + '” (' + channelsText(r.channels.length) + ')');
      changed();
      done(true, 'Now watching “' + target.name + '”');
    } else {
      // The Viewer is told plainly; why is in the records, for whoever looks after the TV.
      records.info('Could not switch to “' + target.name + '”: ' + (r.failure ? r.failure.reason : 'not loaded'));
      changed();
      done(false, '“' + target.name + '” could not be loaded just now.' + (before ? ' Still watching “' + before.name + '”.' : ''));
    }
  });
  return true;
}

/** Refresh the playlist in use now; its channels keep their numbers. */
export function refreshNow(hooks: FlowHooks): void {
  var playlist = activePlaylist();
  if (!playlist || state.refreshing) return;
  state.refreshing = true;
  state.step = '';
  state.lastRefreshMessage = null;
  changed();
  loadPlaylist(playlist, { old: hooks.current(), loadedNow: hooks.loaded(), onStep: onLoadStep }).then(function (r) {
    state.refreshing = false;
    state.step = '';
    state.lastRefreshMessage = describeRefresh(r.ok, r.channels.length, r.failure);
    if (r.ok) state.changed = true;
    changed();
  });
}

/** A new name for a saved playlist; an empty one changes nothing. */
export function renamePlaylist(id: string, name: string): void {
  var clean = name.trim();
  if (clean === '') return;
  renameSaved(id, clean);
  changed();
}

/**
 * A new link for a saved playlist, kept only once it has loaded. For the playlist in use, its
 * channels are replaced there and then, and keep their numbers; another one is only checked.
 */
export function editPlaylistLink(id: string, link: string, hooks: FlowHooks): void {
  var newLink = link.trim();
  var playlist = playlistById(id);
  if (!playlist || newLink === '' || state.refreshing) return;
  if (newLink === playlist.url) return;
  var saved = playlists();
  for (var i = 0; i < saved.length; i++) {
    if (saved[i].id !== id && sameLink(saved[i], newLink, 'url')) {
      state.lastRefreshMessage = (isAccountLink(newLink, 'url') ? 'This account' : 'This link') + ' is already saved, as “' + saved[i].name + '”.';
      changed();
      return;
    }
  }
  var target = playlist;
  var oldLink = playlist.url;
  var active = activePlaylist();
  var inUse = !!active && active.id === id;
  var account = isAccountLink(newLink, 'url');
  state.refreshing = true;
  state.step = '';
  state.lastRefreshMessage = null;
  changed();
  var edited: SavedPlaylist = {
    id: target.id, name: target.name, url: newLink, type: 'url', favorites: target.favorites, lastChannelStableId: target.lastChannelStableId,
    guideUrl: target.guideUrl, account: null, startChannelStableId: target.startChannelStableId
  };
  // The same provider's list at a new link: its channels keep their numbers.
  var loading = inUse
    ? loadPlaylist(edited, { old: hooks.current(), loadedNow: hooks.loaded(), onStep: onLoadStep }).then(function (r) {
      return { ok: r.ok, count: r.channels.length, failure: r.failure, account: r.account };
    })
    : checkLink(newLink, onLoadStep);
  loading.then(function (outcome) {
    state.refreshing = false;
    state.step = '';
    if (outcome.ok) {
      setPlaylistLink(id, newLink, 'url', noteOf(outcome.account, null));
      for (var k = 0; k < relinkedListeners.length; k++) relinkedListeners[k](id, oldLink, newLink);
      if (inUse) state.changed = true;
      records.info('New link for “' + target.name + '” (' + channelsText(outcome.count) + ')');
      state.lastRefreshMessage = (account ? 'Sign-in saved: ' : 'Link saved: ') + channelsText(outcome.count) + '.';
    } else {
      var failure = outcome.failure;
      var why = failure ? describeProblem(failure, account) : 'Could not load the playlist.';
      state.lastRefreshMessage = why + (account ? ' The sign-in was not changed.' : ' The link was not changed.');
      records.info('New link for “' + target.name + '” not kept: ' + (failure ? failure.reason : 'not loaded'));
    }
    changed();
  });
}

/**
 * A new server, user name or password for a saved account. False when something is missing, which the
 * message then names (the form stays open).
 */
export function editSignIn(id: string, server: string, username: string, password: string, hooks: FlowHooks): boolean {
  var playlist = playlistById(id);
  if (!playlist) return false;
  var typed = loginFromParts(server, username, password);
  if (!typed) {
    state.lastRefreshMessage = signInFormProblem(server, username, password);
    changed();
    return false;
  }
  var before = loginFromLink(playlist.url);
  // The stream format the saved link asked for stays.
  if (before) typed.output = before.output;
  editPlaylistLink(id, linkOf(typed), hooks);
  return true;
}

/** The programme guide link for a playlist: empty goes back to the playlist's own. */
export function setGuideUrl(id: string, url: string): void {
  var active = activePlaylist();
  setSavedGuideUrl(id, url.trim());
  if (active && active.id === id) state.changed = true;
  changed();
}

var relinkedListeners: ((id: string, before: string, after: string) => void)[] = [];

/** Hears of each playlist given another link or sign-in, for what else is kept of it (films watched). */
export function onRelinked(listener: (id: string, before: string, after: string) => void): void {
  relinkedListeners.push(listener);
}

var deletedListeners: ((p: SavedPlaylist) => void)[] = [];

/** Hears of each playlist deleted, for what else is kept of it (films watched, its catalogue). */
export function onDeleted(listener: (p: SavedPlaylist) => void): void {
  deletedListeners.push(listener);
}

/** Deletes a saved playlist that is not in use; true when it is gone. */
export function deletePlaylist(id: string): boolean {
  var playlist = playlistById(id);
  if (!playlist || !deleteSaved(id)) return false;
  records.info('Deleted “' + playlist.name + '”');
  state.lastRefreshMessage = 'Deleted “' + playlist.name + '”.';
  for (var i = 0; i < deletedListeners.length; i++) deletedListeners[i](playlist);
  changed();
  return true;
}

/** For tests: back to nothing said, nothing running. */
export function resetForTests(): void {
  state = { addStatus: null, lastRefreshMessage: null, refreshing: false, step: '', switched: null, changed: false, watching: null };
  adding = false;
}
