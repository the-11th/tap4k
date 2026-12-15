// Media is copied only on the first recovery save or when the song's assets change.
const native = globalThis.webkit?.messageHandlers?.localBeatmaps;
let catalog;
export const canSaveLocalFile = !!native;
export async function localCatalog() {
  if (!native) return new Map();
  if (!catalog)
    catalog = native
      .postMessage({ op: 'list' })
      .then((items) => {
        const entries = new Map();
        for (const item of items) {
          const row = JSON.parse(item);
          entries.set(row.key, row);
        }
        return entries;
      })
      .catch((error) => {
        catalog = null;
        throw error;
      });
  return catalog;
}
function dataURL(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}
async function packMedia(media) {
  const packed = { ...media };
  for (const [key, value] of Object.entries(media)) {
    if (!(value instanceof Blob)) continue;
    packed[key] = { data: await dataURL(value), name: value.name };
  }
  return JSON.stringify(packed);
}
export async function writeLocalChart(chart, summary, media) {
  const entries = await localCatalog(),
    key = summary.key;
  let artwork = summary.artwork;
  if (artwork instanceof Blob) artwork = (!media && entries.get(key)?.artwork) || (await dataURL(artwork));
  const row = { ...summary, artwork };
  const request = {
    op: 'write',
    key,
    chart: JSON.stringify({ ...chart, peaks: Array.from(chart.peaks ?? []) }),
    summary: JSON.stringify(row),
  };
  if (media) request.media = await packMedia(media);
  await native.postMessage(request);
  entries.delete(key);
  entries.set(key, row);
}
export async function readLocalChart(key) {
  const value = await native.postMessage({ op: 'read', key });
  if (!value) throw Error('The local beatmap file could not be found.');
  const media = JSON.parse(value.media);
  for (const [field, v] of Object.entries(media)) {
    if (!v || typeof v.data !== 'string' || !v.data.startsWith('data:')) continue;
    const split = v.data.indexOf(','),
      type = v.data.slice(5, split).split(';')[0];
    const bytes = Uint8Array.from(atob(v.data.slice(split + 1)), (ch) => ch.charCodeAt(0));
    media[field] = v.name ? new File([bytes], v.name, { type }) : new Blob([bytes], { type });
  }
  return { chart: JSON.parse(value.chart), media };
}
export async function retireLocalChart(key) {
  const entries = await localCatalog();
  if (!entries.has(key)) return;
  await native.postMessage({ op: 'remove', key });
  entries.delete(key);
}
