// The channel list as last loaded, kept on the TV (IndexedDB) so that Watch starts from it at once
// instead of downloading and reading the whole playlist on every start. One list is kept: that of the
// saved playlist in use, recognised by its id, so a list is never shown for another playlist. Every failure here is quiet and harmless: without a saved list, the app downloads
// as it always did.

import { M3uEntry } from '../core/m3u';

var DB_NAME = 'motiontv';
var STORE = 'channels';
var KEY = 'current';
/** IndexedDB has been seen to hang on some engines: past this, carry on without it. */
var GIVE_UP_MS = 3000;

export interface SavedList {
  /** The saved playlist the list came from (its id, as Android's PlaylistCache keeps playlistId). */
  source: string;
  /** Date.now() when it was saved. */
  savedAt: number;
  message: string;
  entries: M3uEntry[];
  /** Each entry's identity and number, so that numbers, favorites and the last channel survive a restart. */
  stableIds?: string[];
  numbers?: number[];
  /** The programme guides the playlist names. */
  guideUrls?: string[];
}

function database(): Promise<IDBDatabase | null> {
  return new Promise(function (resolve) {
    var idb: IDBFactory | undefined;
    try {
      idb = window.indexedDB;
    } catch (e) {
      idb = undefined;
    }
    if (!idb) {
      resolve(null);
      return;
    }
    var done = false;
    var giveUp: any = null;
    function end(db: IDBDatabase | null): void {
      if (done) {
        // Opened after this gave up on it: nothing will use it, so it is closed at once.
        release(db);
        return;
      }
      done = true;
      clearTimeout(giveUp);
      resolve(db);
    }
    giveUp = setTimeout(function () { end(null); }, GIVE_UP_MS);
    try {
      var open = idb.open(DB_NAME, 1);
      open.onupgradeneeded = function () {
        try {
          if (!open.result.objectStoreNames.contains(STORE)) open.result.createObjectStore(STORE);
        } catch (e) { /* end() hears of it through onerror */ }
      };
      open.onsuccess = function () {
        var db = open.result;
        // A later version of this app that changes the database must not be held up by this connection.
        db.onversionchange = function () { try { db.close(); } catch (e) { /* closed already */ } };
        end(db);
      };
      open.onerror = function () { end(null); };
      open.onblocked = function () { end(null); };
    } catch (e) {
      end(null);
    }
  });
}

/** Closes [db] once its transaction is over (IndexedDB waits for it): one connection per read or write, none kept. */
function release(db: IDBDatabase | null): void {
  try { if (db) db.close(); } catch (e) { /* closed already */ }
}

/** The saved list for [source], or null: none, another provider's, or no storage. */
export function readSaved(source: string): Promise<SavedList | null> {
  return database().then(function (db) {
    if (!db) return null;
    return new Promise<SavedList | null>(function (resolve) {
      var done = false;
      var giveUp: any = null;
      function end(v: SavedList | null): void {
        if (done) return;
        done = true;
        clearTimeout(giveUp);
        release(db);
        resolve(v);
      }
      giveUp = setTimeout(function () { end(null); }, GIVE_UP_MS);
      try {
        var get = db.transaction(STORE, 'readonly').objectStore(STORE).get(KEY);
        get.onsuccess = function () {
          var v = get.result as SavedList | undefined;
          end(v && v.source === source && Object.prototype.toString.call(v.entries) === '[object Array]' ? v : null);
        };
        get.onerror = function () { end(null); };
      } catch (e) {
        end(null);
      }
    });
  });
}

/** Saves [list] in place of any other; resolves with whether it was written. */
export function save(list: SavedList): Promise<boolean> {
  return database().then(function (db) {
    if (!db) return false;
    return new Promise<boolean>(function (resolve) {
      var done = false;
      var giveUp: any = null;
      function end(v: boolean): void {
        if (done) return;
        done = true;
        clearTimeout(giveUp);
        release(db);
        resolve(v);
      }
      giveUp = setTimeout(function () { end(false); }, GIVE_UP_MS * 3);
      try {
        var tx = db.transaction(STORE, 'readwrite');
        tx.objectStore(STORE).put(list, KEY);
        tx.oncomplete = function () { end(true); };
        tx.onerror = function () { end(false); };
        tx.onabort = function () { end(false); };
      } catch (e) {
        end(false);
      }
    });
  });
}
