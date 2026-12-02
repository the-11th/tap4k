import {maniaStars} from './difficulty.js';

// Upgrades retain their signed app identity and its private WebKit storage origin.
export const nativeStudio = Boolean(globalThis.webkit?.messageHandlers?.displayClock);
async function storageNamespace() {
  if (nativeStudio) return location.protocol.slice(0,-1);
  // A locally served browser build can also have a library from an earlier release.
  if (globalThis.indexedDB?.databases) {
    const databases = await indexedDB.databases();
    if (databases.some(db => db.name === 'tap4k-studio')) return 'tap4k';
    for (const {name} of databases) {
      if (!name?.endsWith('-studio')) continue;
      const library = await new Promise(resolve => {
        const request = indexedDB.open(name);
        request.onerror = () => resolve(false);
        request.onupgradeneeded = () => request.transaction.abort();
        request.onsuccess = () => {
          const db = request.result;
          const matches = ['studio','charts','media','songs'].every(store => db.objectStoreNames.contains(store));
          db.close();
          resolve(matches);
        };
      });
      if (library) return name.slice(0,-7);
    }
  }
  return 'tap4k';
}
const namespace = await storageNamespace().catch(() => 'tap4k');
export const preferenceKey = namespace + '-prefs';
let opening;
function db() {
  return opening ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(namespace + '-studio', 3);
    request.onupgradeneeded = () => {
      const database = request.result;
      for (const store of ['studio', 'charts', 'media', 'songs'])
        if (!database.objectStoreNames.contains(store)) database.createObjectStore(store);
      if (!database.objectStoreNames.contains('plays')) {
        const plays = database.createObjectStore('plays', {keyPath:'id'});
        plays.createIndex('song', 'songKey');
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
function completion(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = resolve;
    tx.onabort = tx.onerror = () => reject(tx.error);
  });
}
export async function restore(key) {
  const database = await db();
  if (!key) {
    const tx = database.transaction('studio'), studio = tx.objectStore('studio');
    const active = studio.get('active'), chart = studio.get('chart'), media = studio.get('media');
    await completion(tx);
    if (!active.result) return chart.result ? {chart: chart.result, media: media.result} : null;
    key = active.result;
  }
  const tx = database.transaction(['charts', 'media']);
  const chart = tx.objectStore('charts').get(key), media = tx.objectStore('media').get(key);
  await completion(tx);
  return chart.result ? {chart: chart.result, media: media.result} : null;
}
export async function listSongs() {
  const database = await db();
  const tx = database.transaction(['songs','charts'], 'readwrite');
  const songs = tx.objectStore('songs'), charts = tx.objectStore('charts');
  const entries = songs.getAll();
  entries.onsuccess = () => {
    for (const song of entries.result) {
      if (Number.isFinite(song.stars)) continue;
      const request = charts.get(song.key);
      request.onsuccess = () => {
        if (!request.result?.p?.notes) return;
        song.stars = maniaStars(request.result.p.notes);
        songs.put(song,song.key);
      };
    }
  };
  await completion(tx);
  return entries.result;
}
export async function persist(chart, media, summary, makeActive = true) {
  const tx = (await db()).transaction(['studio', 'charts', 'media', 'songs'], 'readwrite');
  const studio = tx.objectStore('studio');
  tx.objectStore('charts').put(chart, summary.key);
  tx.objectStore('songs').put(summary, summary.key);
  if (media !== undefined) tx.objectStore('media').put(media, summary.key);
  if (makeActive) studio.put(summary.key, 'active');
  // Retire the single-session storage only when its replacement transaction commits.
  studio.delete('chart');
  studio.delete('media');
  await completion(tx);
}

export async function savePlay(play) {
  const tx = (await db()).transaction('plays', 'readwrite');
  tx.objectStore('plays').put(play);
  await completion(tx);
}
export async function playsForSong(songKey) {
  const tx = (await db()).transaction('plays');
  const request = tx.objectStore('plays').index('song').getAll(songKey);
  await completion(tx);
  return request.result.sort((a, b) => b.playedAt - a.playedAt);
}
