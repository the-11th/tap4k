import { songCreditChanges } from './core.js';
import {
  canSaveLocalFile,
  localCatalog,
  readLocalChart,
  writeLocalChart,
  retireLocalChart,
} from './local-beatmaps.js';
import { maniaStars } from './difficulty.js';

// Upgrades retain their signed app identity and its private WebKit storage origin.
export const nativeStudio = Boolean(globalThis.webkit?.messageHandlers?.displayClock);
async function storageNamespace() {
  if (nativeStudio) return location.protocol.slice(0, -1);
  // A locally served browser build can also have a library from an earlier release.
  if (globalThis.indexedDB?.databases) {
    const databases = await indexedDB.databases();
    if (databases.some((db) => db.name === 'tap4k-studio')) return 'tap4k';
    for (const { name } of databases) {
      if (!name?.endsWith('-studio')) continue;
      const library = await new Promise((resolve) => {
        const request = indexedDB.open(name);
        request.onerror = () => resolve(false);
        request.onupgradeneeded = () => request.transaction.abort();
        request.onsuccess = () => {
          const db = request.result;
          const matches = ['studio', 'charts', 'media', 'songs'].every((store) =>
            db.objectStoreNames.contains(store)
          );
          db.close();
          resolve(matches);
        };
      });
      if (library) return name.slice(0, -7);
    }
  }
  return 'tap4k';
}
const namespace = await storageNamespace().catch(() => 'tap4k');
export const preferenceKey = namespace + '-prefs';
let opening;
function db() {
  return (opening ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(namespace + '-studio', 3);
    request.onupgradeneeded = () => {
      const database = request.result;
      for (const store of ['studio', 'charts', 'media', 'songs'])
        if (!database.objectStoreNames.contains(store)) database.createObjectStore(store);
      if (!database.objectStoreNames.contains('plays')) {
        const plays = database.createObjectStore('plays', { keyPath: 'id' });
        plays.createIndex('song', 'songKey');
      }
    };
    request.onsuccess = () => {
      const database = request.result;
      database.onversionchange = () => {
        database.close();
        opening = null;
      };
      database.onclose = () => {
        opening = null;
      };
      resolve(database);
    };
    request.onerror = () => reject(request.error);
  }).catch((error) => {
    opening = null;
    throw error;
  }));
}
function completion(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = resolve;
    tx.onabort = tx.onerror = () => reject(tx.error);
  });
}
export async function restore(key) {
  const files = await localCatalog();
  if (!key && files.size) {
    // A recovery write can succeed while IndexedDB still points to the previous difficulty.
    let lastActive;
    try {
      lastActive = localStorage.getItem(namespace + '-active-chart');
    } catch {}
    if (files.has(lastActive)) return readLocalChart(lastActive);
  }
  if (key && files.has(key)) return readLocalChart(key);
  let stored;
  try {
    stored = await restoreIndexed(key);
  } catch (error) {
    if (key || !files.size) throw error;
  }
  if (!key && files.size) {
    const active = stored?.chart?.p?.libraryKey;
    if (!stored || files.has(active))
      return readLocalChart(active && files.has(active) ? active : [...files.keys()].at(-1));
  }
  return stored;
}
async function restoreIndexed(key) {
  const database = await db();
  if (!key) {
    const tx = database.transaction('studio'),
      studio = tx.objectStore('studio');
    const active = studio.get('active'),
      chart = studio.get('chart'),
      media = studio.get('media');
    await completion(tx);
    if (!active.result) return chart.result ? { chart: chart.result, media: media.result } : null;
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
    for (const key of ['title', 'artist']) {
      if (p[key] !== song.result[key]) Object.assign(p, songCreditChanges(p, key, song.result[key]));
    }
  }
  if (media.result?.coverFile) {
    p.sections ??= {};
    p.sections.Events = [
      '0,0,"' + media.result.coverFile + '",0,0',
      ...(p.sections.Events || []).filter((line) => !/^\s*(?:0|Background)\s*,/i.test(line)),
    ];
  }
  return { chart: chart.result, media: media.result };
}
let lastListing = [],
  lastDeleted = [];
export async function listSongs() {
  const files = await localCatalog();
  try {
    lastListing = await listIndexedSongs();
  } catch (error) {
    if (!files.size) throw error;
  }
  const all = new Map(lastListing.map((row) => [row.key, row]));
  for (const [key, row] of files)
    all.set(key, { ...all.get(key), ...row, artwork: row.artwork ?? all.get(key)?.artwork });
  return [...all.values()].map((row) => {
    const song = all.get(row.songId);
    return song && song !== row
      ? { ...row, title: song.title, artist: song.artist, artwork: song.artwork }
      : row;
  });
}
async function listIndexedSongs() {
  const database = await db();
  const tx = database.transaction(['songs', 'charts'], 'readonly');
  const songs = tx.objectStore('songs'),
    charts = tx.objectStore('charts');
  const entries = songs.getAll();
  entries.onsuccess = () => {
    for (const song of entries.result) {
      if (Number.isFinite(song.stars)) continue;
      const request = charts.get(song.key);
      request.onsuccess = () => {
        if (!request.result?.p?.notes) return;
        song.stars = maniaStars(request.result.p.notes);
      };
    }
  };
  await completion(tx);
  return entries.result;
}
class RemovedBeatmap extends Error {}
export async function persist(chart, media, summary, makeActive = true, options = {}) {
  const files = await localCatalog(),
    key = summary.key,
    recovering = files.has(key);
  const audio = (media ?? options.fallbackMedia)?.blob;
  if (audio) summary = { ...summary, audioBytes: audio.size };
  const verify = (saved) => {
    const p = saved?.chart?.p;
    if (
      !p ||
      p.libraryKey !== chart.p.libraryKey ||
      !saved.media?.blob ||
      (audio && saved.media.blob.size !== audio.size) ||
      p.version !== chart.p.version ||
      JSON.stringify(p.notes) !== JSON.stringify(chart.p.notes) ||
      JSON.stringify(p.points) !== JSON.stringify(chart.p.points) ||
      JSON.stringify(p.bookmarks) !== JSON.stringify(chart.p.bookmarks) ||
      JSON.stringify(p.revisions) !== JSON.stringify(chart.p.revisions)
    )
      throw Error('The saved difficulty could not be verified.');
  };
  if (recovering && !options.force) {
    await writeLocalChart(chart, summary, media);
  } else {
    let indexed = false;
    try {
      const assets = recovering ? (media ?? (await readLocalChart(key)).media) : media;
      await persistIndexed(chart, assets, summary, makeActive, options.fallbackMedia);
      if (options.force) verify(await restoreIndexed(key));
      indexed = true;
    } catch (error) {
      if (!canSaveLocalFile || error instanceof RemovedBeatmap) throw error;
      const assets = media ?? (recovering ? undefined : options.fallbackMedia);
      if (!recovering && !assets?.blob) throw error;
      await writeLocalChart(chart, summary, assets);
      if (options.force) verify(await readLocalChart(key));
    }
    if (indexed && recovering) await retireLocalChart(key);
  }
  if (makeActive) {
    try {
      localStorage.setItem(namespace + '-active-chart', key);
    } catch {}
  }
}
async function persistIndexed(chart, media, summary, makeActive, fallbackMedia) {
  const tx = (await db()).transaction(['studio', 'charts', 'media', 'songs'], 'readwrite', {
    durability: 'strict',
  });
  const studio = tx.objectStore('studio');
  const songs = tx.objectStore('songs'),
    songId = chart.p.songId || summary.key;
  let removedMap = false;
  const removed = studio.get('deletedSongs'),
    deletedChart = studio.get('deletedBeatmap:' + summary.key);
  deletedChart.onsuccess = () => {
    if (removed.result?.includes(songId) || (deletedChart.result && !chart.p.songOnly)) {
      removedMap = true;
      tx.abort();
      return;
    }
    tx.objectStore('charts').put(chart, summary.key);
    songs.put(songId === summary.key ? summary : { ...summary, artwork: undefined }, summary.key);
    if (songId !== summary.key) {
      const root = songs.get(songId);
      root.onsuccess = () => {
        if (!root.result) {
          tx.abort();
          return;
        }
        if (
          media === undefined &&
          root.result.title === summary.title &&
          root.result.artist === summary.artist
        )
          return;
        songs.put(
          { ...root.result, title: summary.title, artist: summary.artist, artwork: summary.artwork },
          songId
        );
      };
    }
    const mediaStore = tx.objectStore('media');
    if (media !== undefined) mediaStore.put(media, songId);
    else if (fallbackMedia?.blob) {
      // A first chart-only save can follow an interrupted import. Restore missing
      // audio in this transaction without replacing healthy shared media.
      const exists = mediaStore.getKey(songId);
      exists.onsuccess = () => {
        if (exists.result === undefined) mediaStore.put(fallbackMedia, songId);
      };
    }
    if (makeActive) studio.put(summary.key, 'active');
    studio.delete('chart');
    studio.delete('media');
  };
  try {
    await completion(tx);
  } catch (error) {
    if (removedMap) throw new RemovedBeatmap('This difficulty has been deleted.');
    throw error;
  }
}

export async function deletedSongs() {
  try {
    lastDeleted = await indexedDeletedSongs();
  } catch (error) {
    if (!(await localCatalog()).size) throw error;
  }
  return lastDeleted;
}
async function indexedDeletedSongs() {
  const tx = (await db()).transaction('studio');
  const request = tx.objectStore('studio').get('deletedSongs');
  await completion(tx);
  return request.result || [];
}

function removeChartScores(tx, key) {
  const scores = tx.objectStore('plays').index('song').openCursor(key);
  scores.onsuccess = () => {
    const cursor = scores.result;
    if (cursor) {
      cursor.delete();
      cursor.continue();
    }
  };
}

async function recoverForDeletion(key) {
  const entry = (await localCatalog()).get(key);
  if (!entry) return;
  const { chart, media } = await readLocalChart(key);
  await persistIndexed(chart, media, { ...entry, artwork: media.artwork ?? entry.artwork }, false);
  await retireLocalChart(key);
}
export async function deleteBeatmap(key) {
  await recoverForDeletion(key);
  const tx = (await db()).transaction(['songs', 'charts', 'plays', 'studio'], 'readwrite');
  const songs = tx.objectStore('songs'),
    charts = tx.objectStore('charts'),
    studio = tx.objectStore('studio');
  const entries = songs.getAll(),
    active = studio.get('active'),
    target = charts.get(key);
  let nextKey;
  target.onsuccess = () => {
    const chart = target.result,
      entry = entries.result.find((song) => song.key === key);
    if (!entry || !chart || chart.p.songOnly) {
      tx.abort();
      return;
    }
    const songId = entry.songId || key;
    const siblings = entries.result.filter(
      (song) => song.key !== key && !song.songOnly && (song.songId || song.key) === songId
    );
    nextKey = siblings.find((song) => song.key === active.result)?.key || siblings[0]?.key || songId;
    if (key === songId) {
      // This key also owns the shared song metadata and audio. Retain its timing
      // as the starting point for future charts, even if no difficulties remain.
      chart.p.notes = [];
      chart.p.version = '';
      chart.p.songOnly = true;
      if (chart.p.sections) delete chart.p.sections.HitObjects;
      charts.put({ ...chart, pos: 0, mode: 'edit' }, key);
      songs.put({ ...entry, songOnly: true, notes: 0, holds: 0, version: '', stars: 0 }, key);
    } else {
      charts.delete(key);
      songs.delete(key);
    }
    removeChartScores(tx, key);
    studio.put(true, 'deletedBeatmap:' + key);
    if (active.result === key) studio.put(nextKey, 'active');
  };
  await completion(tx);
  return nextKey;
}

export async function deleteSong(songId) {
  for (const [key, row] of await localCatalog())
    if ((row.songId || key) === songId) await recoverForDeletion(key);
  const tx = (await db()).transaction(['songs', 'charts', 'media', 'plays', 'studio'], 'readwrite');
  const songs = tx.objectStore('songs'),
    studio = tx.objectStore('studio');
  const entries = songs.getAll(),
    removed = studio.get('deletedSongs');
  removed.onsuccess = () => studio.put([...new Set([...(removed.result || []), songId])], 'deletedSongs');
  entries.onsuccess = () => {
    const keys = new Set([
      songId,
      ...entries.result.filter((s) => (s.songId || s.key) === songId).map((s) => s.key),
    ]);
    for (const key of keys) {
      songs.delete(key);
      tx.objectStore('charts').delete(key);
      removeChartScores(tx, key);
    }
    tx.objectStore('media').delete(songId);
    const active = studio.get('active');
    active.onsuccess = () => {
      if (keys.has(active.result)) studio.delete('active');
    };
  };
  await completion(tx);
}

// Results are produced at the end of playback. Older scores may lack individual judgements.
export function qualifiesForLocalScores(play) {
  if ((play.start ?? 0) !== 0) return false;
  return (
    play.maxCombo > 0 ||
    play.score > 0 ||
    play.accuracy > 0 ||
    Object.entries(play.counts ?? {}).some(([grade, count]) => grade !== 'MISS' && count > 0)
  );
}
export async function savePlay(play) {
  if (!qualifiesForLocalScores(play)) return;
  const tx = (await db()).transaction(['plays', 'studio'], 'readwrite');
  const deleted = tx.objectStore('studio').get('deletedBeatmap:' + play.songKey);
  deleted.onsuccess = () => {
    if (!deleted.result) tx.objectStore('plays').put(play);
  };
  await completion(tx);
}
export async function playsForSong(songKey) {
  const tx = (await db()).transaction('plays');
  const request = tx.objectStore('plays').index('song').getAll(songKey);
  await completion(tx);
  return request.result.filter(qualifiesForLocalScores).sort((a, b) => b.playedAt - a.playedAt);
}
