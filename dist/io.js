import { coverFilename } from './covers.js';
import { parseOsu, serialize } from './core.js';
const chartExt = /\.osu$/i,
  archiveExt = /\.osz$/i,
  audioExt = /\.(mp3|wav|ogg|m4a|aac|flac)$/i;
const norm = (s) => s.replace(/\\/g, '/').replace(/^\.\//, '').toLowerCase();
export async function stageImport(files, choose) {
  const all = [...files],
    archive = all.find((f) => archiveExt.test(f.name));
  let p,
    blob,
    chartPath,
    zip,
    entries = [];
  if (archive) {
    zip = await JSZip.loadAsync(archive);
    entries = Object.values(zip.files).filter((e) => !e.dir);
    const charts = [];
    for (const e of entries.filter((e) => chartExt.test(e.name))) {
      const raw = await e.async('string');
      if (!/^Mode\s*:\s*3\s*$/im.test(raw) || !/^CircleSize\s*:\s*4(?:\.0+)?\s*$/im.test(raw)) continue;
      charts.push({ name: e.name, raw });
    }
    if (!charts.length) throw Error('This package has no four-key mania difficulty.');
    const chosen = charts.length === 1 ? charts[0] : charts[await choose(charts.map((c) => c.name))];
    if (!chosen) throw Error('Import cancelled.');
    p = parseOsu(chosen.raw);
    chartPath = chosen.name;
    const path = chartPath.slice(0, chartPath.lastIndexOf('/') + 1) + p.audioName;
    const audio = entries.find((e) => norm(e.name) === norm(path));
    if (!audio) throw Error('The package is missing its chart audio.');
    blob = await audio.async('blob');
  } else {
    const chart = all.find((f) => chartExt.test(f.name));
    if (chart) {
      p = parseOsu(await chart.text());
      chartPath = chart.name;
      blob = all.find((f) => norm(f.name) === norm(p.audioName).split('/').pop());
      if (!blob) throw Error('Select the .osu chart and its matching audio file together.');
    } else {
      blob = all.find((f) => audioExt.test(f.name) || f.type.startsWith('audio/'));
      if (!blob) throw Error('Choose an audio file, a four-key .osz, or .osu with its audio.');
      p = {
        title: blob.name.replace(/\.[^.]+$/, ''),
        artist: 'Unknown artist',
        creator: 'Tap4K',
        version: '4K',
        audioName: blob.name,
        points: [{ t: 0, beat: 500, meter: 4 }],
        notes: [],
        inherited: [],
        od: 5,
      };
    }
  }
  return {
    p,
    media: { blob, archive: archive ?? null, chartPath: chartPath ?? null },
    detect: !chartPath,
  };
}
// Compare original file bytes so renaming a song cannot bypass the import check.
// Read in chunks and stop as soon as two same-size recordings differ.
export async function sameAudioFile(a, b) {
  if (!b || a.size !== b.size) return false;
  const chunk = 1024 * 1024;
  for (let start = 0; start < a.size; start += chunk) {
    const [left, right] = await Promise.all(
      [a, b].map(async (blob) => new Uint8Array(await blob.slice(start, start + chunk).arrayBuffer()))
    );
    if (!left.every((byte, i) => byte === right[i])) return false;
  }
  return true;
}

export const safeName = (name) =>
  name
    .replace(/[\\/:*?"<>|\x00-\x1f]/g, '_')
    .trim()
    .slice(0, 150) || 'Beatmap';
export async function editedCoverName(media, blob) {
  const base = coverFilename(blob);
  if (!media.archive) return base;
  const ext = base.slice(base.lastIndexOf('.'));
  if (media.coverFile?.endsWith(ext)) return media.coverFile;
  const zip = await JSZip.loadAsync(media.archive);
  const prefix = media.chartPath.slice(0, media.chartPath.lastIndexOf('/') + 1);
  const existing = new Set(Object.keys(zip.files).map(norm));
  let name = base;
  for (let i = 2; existing.has(norm(prefix + name)); i++) name = 'tap4k-cover-' + i + ext;
  return name;
}
export async function packageMap(p, media, kitFile) {
  const zip = media.archive ? await JSZip.loadAsync(media.archive) : new JSZip();
  const name = safeName(p.artist + ' - ' + p.title + ' [' + p.version + ']');
  let path = media.chartPath || name + '.osu';
  if (p.songId && media.chartPath) {
    const prefix = media.chartPath.slice(0, media.chartPath.lastIndexOf('/') + 1);
    path = prefix + name + '.osu';
    const existing = new Set(Object.keys(zip.files).map(norm));
    for (let i = 2; existing.has(norm(path)); i++) path = prefix + name + ' (' + i + ').osu';
  }
  zip.file(path, serialize(p));
  if (!media.archive)
    zip.file(path.slice(0, path.lastIndexOf('/') + 1) + p.audioName, await media.blob.arrayBuffer());
  if ((!media.archive || media.coverFile) && media.artwork instanceof Blob) {
    const prefix = path.slice(0, path.lastIndexOf('/') + 1);
    zip.file(prefix + (media.coverFile || coverFilename(media.artwork)), await media.artwork.arrayBuffer());
  }
  if (kitFile) {
    const prefix = path.slice(0, path.lastIndexOf('/') + 1);
    for (const bank of ['normal', 'soft', 'drum']) {
      const name = prefix + bank + '-hitnormal.wav';
      if (!zip.file(name)) zip.file(name, kitFile);
    }
  }
  return zip.generateAsync({ type: 'blob', compression: 'STORE' });
}
export function download(blob, name) {
  const url = URL.createObjectURL(blob),
    a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 15000);
}
