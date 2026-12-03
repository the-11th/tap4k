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
  const tx = database.transaction(['charts', 'media', 'songs']);
  const chart = tx.objectStore('charts').get(key);
  let media, song;
  chart.onsuccess = () => {
    if (!chart.result) return;
    const songId = chart.result.p.songId || key;
    media = tx.objectStore('media').get(songId);
    song = tx.objectStore('songs').get(songId);
  };
  await completion(tx);
  if (!chart.result) return null;
  const p = chart.result.p;
  if (song.result) {
    if (song.result.title !== p.title && p.sections?.Metadata)
      p.sections.Metadata = p.sections.Metadata.map(line => /^TitleUnicode\s*:/.test(line) ? 'TitleUnicode:'+song.result.title : line);
    p.title = song.result.title;
    p.artist = song.result.artist;
  }
  if (media.result?.coverFile) {
    p.sections ??= {};
    p.sections.Events = ['0,0,"'+media.result.coverFile+'",0,0', ...(p.sections.Events || []).filter(line => !/^\s*(?:0|Background)\s*,/i.test(line))];
  }
  return {chart:chart.result, media:media.result};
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
  const byKey = new Map(entries.result.map(entry => [entry.key,entry]));
  return entries.result.map(entry => {
    const root = byKey.get(entry.songId);
    return root && root !== entry ? {...entry,title:root.title,artist:root.artist,artwork:root.artwork} : entry;
  });
}
export async function persist(chart, media, summary, makeActive = true) {
  const tx = (await db()).transaction(['studio', 'charts', 'media', 'songs'], 'readwrite');
  const studio = tx.objectStore('studio');
  const songs = tx.objectStore('songs'), songId = chart.p.songId || summary.key;
  const removed = studio.get('deletedSongs'), deletedChart = studio.get('deletedBeatmap:'+summary.key);
  deletedChart.onsuccess = () => {
    if (removed.result?.includes(songId) || (deletedChart.result && !chart.p.songOnly)) { tx.abort(); return; }
    tx.objectStore('charts').put(chart, summary.key);
    songs.put(songId === summary.key ? summary : {...summary,artwork:undefined}, summary.key);
    if (songId !== summary.key) {
      const root = songs.get(songId);
      root.onsuccess = () => {
        if (!root.result) { tx.abort(); return; }
        songs.put({...root.result, title:summary.title, artist:summary.artist,
                   artwork:summary.artwork}, songId);
      };
    }
    if (media !== undefined) tx.objectStore('media').put(media, songId);
    if (makeActive) studio.put(summary.key, 'active');
    studio.delete('chart');
    studio.delete('media');
  };
  await completion(tx);
}

export async function deletedSongs() {
  const tx = (await db()).transaction('studio');
  const request = tx.objectStore('studio').get('deletedSongs');
  await completion(tx);
  return request.result || [];
}

function removeChartScores(tx, key) {
  const scores = tx.objectStore('plays').index('song').openCursor(key);
  scores.onsuccess = () => {
    const cursor = scores.result;
    if (cursor) {cursor.delete(); cursor.continue();}
  };
}

export async function deleteBeatmap(key) {
  const tx = (await db()).transaction(['songs','charts','plays','studio'], 'readwrite');
  const songs = tx.objectStore('songs'), charts = tx.objectStore('charts'), studio = tx.objectStore('studio');
  const entries = songs.getAll(), active = studio.get('active'), target = charts.get(key);
  let nextKey;
  target.onsuccess = () => {
    const chart = target.result, entry = entries.result.find(song => song.key === key);
    if (!entry || !chart || chart.p.songOnly) {tx.abort(); return;}
    const songId = entry.songId || key;
    const siblings = entries.result.filter(song => song.key !== key && !song.songOnly && (song.songId || song.key) === songId);
    nextKey = siblings.find(song => song.key === active.result)?.key || siblings[0]?.key || songId;
    if (key === songId) {
      // This key also owns the shared song metadata and audio. Retain its timing
      // as the starting point for future charts, even if no difficulties remain.
      chart.p.notes = [];
      chart.p.version = '';
      chart.p.songOnly = true;
      if (chart.p.sections) delete chart.p.sections.HitObjects;
      charts.put({...chart,pos:0,mode:'edit'},key);
      songs.put({...entry,songOnly:true,notes:0,holds:0,version:'',stars:0},key);
    } else {
      charts.delete(key);
      songs.delete(key);
    }
    removeChartScores(tx,key);
    studio.put(true,'deletedBeatmap:'+key);
    if (active.result === key) studio.put(nextKey,'active');
  };
  await completion(tx);
  return nextKey;
}

export async function deleteSong(songId) {
  const tx = (await db()).transaction(['songs','charts','media','plays','studio'], 'readwrite');
  const songs = tx.objectStore('songs'), studio = tx.objectStore('studio');
  const entries = songs.getAll(), removed = studio.get('deletedSongs');
  removed.onsuccess = () => studio.put([...new Set([...(removed.result || []),songId])], 'deletedSongs');
  entries.onsuccess = () => {
    const keys = new Set([songId, ...entries.result.filter(s => (s.songId || s.key) === songId).map(s => s.key)]);
    for (const key of keys) {
      songs.delete(key);
      tx.objectStore('charts').delete(key);
      removeChartScores(tx,key);
    }
    tx.objectStore('media').delete(songId);
    const active = studio.get('active');
    active.onsuccess = () => {if (keys.has(active.result)) studio.delete('active');};
  };
  await completion(tx);
}

export async function savePlay(play) {
  const tx = (await db()).transaction(['plays','studio'], 'readwrite');
  const deleted = tx.objectStore('studio').get('deletedBeatmap:'+play.songKey);
  deleted.onsuccess = () => { if (!deleted.result) tx.objectStore('plays').put(play); };
  await completion(tx);
}
export async function playsForSong(songKey) {
  const tx = (await db()).transaction('plays');
  const request = tx.objectStore('plays').index('song').getAll(songKey);
  await completion(tx);
  return request.result.sort((a, b) => b.playedAt - a.playedAt);
}
