// What is kept on the TV of guides and catalogues: larger than localStorage holds, so in a database of
// its own (IndexedDB), apart from the channel list's (channelCache.ts), whose start must never wait for
// this one. Every failure is quiet: what cannot be read is asked for again, as on Android, where these
// are files of the app's cache folder (CatalogueStore, guide_cache.json).

var DB_NAME = 'motiontv-library';
var STORE = 'kept';
/** IndexedDB has been seen to hang on some engines: past this, carry on without it. */
var GIVE_UP_MS = 5000;

export interface KeyStore {
  get(key: string): Promise<any>;
  /** Resolves with whether it was written. */
  put(key: string, value: any): Promise<boolean>;
  drop(key: string): Promise<void>;
  /** Every key that starts with [prefix] goes; but for those that start with [keep]. */
  remove(prefix: string, keep?: string): Promise<void>;
}

var opening: Promise<IDBDatabase | null> | null = null;

function database(): Promise<IDBDatabase | null> {
  if (opening) return opening;
  var mine: Promise<IDBDatabase | null> = new Promise(function (resolve) {
    var done = false;
    function end(db: IDBDatabase | null): void {
      if (done) {
        if (db) db.close();
        return;
      }
      done = true;
      clearTimeout(timer);
      // A failure is not kept: the next call tries again.
      if (!db) opening = null;
      resolve(db);
    }
    var timer = setTimeout(function () { end(null); }, GIVE_UP_MS);
    try {
      var open = window.indexedDB.open(DB_NAME, 1);
      open.onupgradeneeded = function () { open.result.createObjectStore(STORE); };
      open.onsuccess = function () {
        var db = open.result;
        db.onversionchange = db.onclose = function () {
          opening = null;
          try { db.close(); } catch (e) { /* closed already */ }
        };
        end(db);
      };
      open.onerror = function () { end(null); };
      open.onblocked = function () { end(null); };
    } catch (e) {
      setTimeout(function () { end(null); }, 0);
    }
  });
  opening = mine;
  return mine;
}

/** Runs [work] on the store; [none] when it fails or takes too long. */
function run<T>(mode: 'readonly' | 'readwrite', none: T, work: (store: IDBObjectStore, set: (v: T) => void) => void): Promise<T> {
  return database().then(function (db) {
    if (!db) return none;
    return new Promise<T>(function (resolve) {
      var value = none;
      var timer = setTimeout(function () { resolve(none); }, GIVE_UP_MS * 3);
      function end(v: T): void {
        clearTimeout(timer);
        resolve(v);
      }
      try {
        var tx = db.transaction(STORE, mode);
        tx.oncomplete = function () { end(value); };
        tx.onerror = tx.onabort = function () { end(none); };
        work(tx.objectStore(STORE), function (v) { value = v; });
      } catch (e) {
        opening = null;
        end(none);
      }
    });
  });
}

export var tvStore: KeyStore = {
  get: function (key) {
    return run<any>('readonly', null, function (store, set) {
      var r = store.get(key);
      r.onsuccess = function () { set(r.result === undefined ? null : r.result); };
    });
  },
  put: function (key, value) {
    return run<boolean>('readwrite', false, function (store, set) {
      store.put(value, key);
      set(true);
    });
  },
  drop: function (key) {
    return run<void>('readwrite', undefined, function (store) { store.delete(key); });
  },
  remove: function (prefix, keep) {
    return run<void>('readwrite', undefined, function (store) {
      var r = store.openCursor(IDBKeyRange.bound(prefix, prefix + '\uffff'));
      r.onsuccess = function () {
        var c = r.result;
        if (!c) return;
        if (keep === undefined || String(c.key).indexOf(keep) !== 0) c.delete();
        c.continue();
      };
    });
  }
};
