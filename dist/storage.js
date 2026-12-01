let opening;
function db() {
  return opening ??= new Promise((res, rej) => {
           const r = indexedDB.open('phaseform-studio', 1);
           r.onupgradeneeded = () => r.result.createObjectStore('studio');
           r.onsuccess = () => res(r.result);
           r.onerror = () => rej(r.error)
         })
}
export async function restore() {
  const d = await db();
  return new Promise((res, rej) => {
    const tx = d.transaction('studio'), s = tx.objectStore('studio'), chart = s.get('chart'),
          media = s.get('media');
    tx.oncomplete = () => res(chart.result ? {chart: chart.result, media: media.result} : null);
    tx.onerror = () => rej(tx.error)
  })
}
export async function persist(chart, media) {
  const d = await db();
  return new Promise((res, rej) => {
    const tx = d.transaction('studio', 'readwrite'), s = tx.objectStore('studio');
    s.put(chart, 'chart');
    if (media !== undefined) s.put(media, 'media');
    tx.oncomplete = res;
    tx.onerror = () => rej(tx.error);
    tx.onabort = () => rej(tx.error)
  })
}
