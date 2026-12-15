import { maniaStars } from './difficulty.js';
import { demoProject, id } from './core.js';

const violet = 'violet-horizon';
const tracks = [
  [violet, 'Violet Horizon', 'Studio Mix', 128, 'cover.svg', 'mp3'],
  ['tidal-glass', 'Tidal Glass', 'Normal', 104, 'tidal-glass.svg', 'wav'],
  ['afterburn', 'Afterburn', 'Hyper', 160, 'afterburn.svg', 'wav'],
];
export function songSummary(key, p, duration, artwork, stars = maniaStars(p.notes)) {
  const tempos = p.points.map((point) => Math.round(60000 / point.beat));
  const min = Math.min(...tempos),
    max = Math.max(...tempos);
  return {
    key,
    addedAt: p.addedAt,
    songId: p.songId || key,
    songOnly: !!p.songOnly,
    title: p.title,
    artist: p.artist,
    version: p.version,
    creator: p.creator,
    tempo: min === max ? String(min) : min + '–' + max,
    duration,
    notes: p.notes.length,
    stars,
    holds: p.notes.filter((n) => n.end != null).length,
    artwork,
  };
}
const libraryNames = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
export function orderedBeatmaps(entries, order) {
  const groupRank = new Map();
  const songId = (chart) => chart.songId || chart.key;
  for (const chart of entries) {
    const key = songId(chart);
    if (!groupRank.has(key)) groupRank.set(key, groupRank.size);
  }
  const rating = (chart) => (chart.songOnly || !Number.isFinite(chart.stars) ? Infinity : chart.stars);
  const compareSongs = (a, b) =>
    libraryNames.compare(a.title, b.title) ||
    libraryNames.compare(a.artist, b.artist) ||
    songId(a).localeCompare(songId(b));
  return [...entries].sort((a, b) => {
    if (order === 'difficulty') {
      const difference = rating(a) - rating(b);
      if (difference) return difference;
    } else if (order === 'date') {
      const difference = (b.addedAt || 0) - (a.addedAt || 0);
      if (difference) return difference;
    }
    const group =
      order === 'beatmap' ? groupRank.get(songId(a)) - groupRank.get(songId(b)) : compareSongs(a, b);
    return (
      group ||
      rating(a) - rating(b) ||
      libraryNames.compare(a.version, b.version) ||
      a.key.localeCompare(b.key)
    );
  });
}
function makeProject(key, title, version, bpm, ext) {
  if (key === violet) return demoProject();
  const fast = key === 'afterburn',
    beat = 60000 / bpm,
    notes = [];
  const pattern = fast ? [0, 2, 1, 3, 1, 2, 0, 3] : [0, 2, 1, 3, 2, 0, 3, 1];
  function note(lane, at, length) {
    notes.push({
      id: id(),
      lane,
      t: Math.round(at * beat),
      end: length ? Math.round((at + length) * beat) : null,
    });
  }
  for (let b = 0; b < 64; b++) {
    const lane = pattern[b % 8];
    note(lane, b, !fast && b % 8 === 6 ? 1.5 : null);
    if (fast && b % 4 !== 0) note((lane + 1) % 4, b + 0.5, null);
    if (fast && b % 4 === 0) note((lane + 2) % 4, b, b % 8 === 0 ? 0.75 : null);
  }
  return {
    title,
    artist: 'Tap4K',
    creator: 'Tap4K',
    version,
    audioName: key + '.' + ext,
    points: [{ t: 0, beat, meter: 4 }],
    inherited: [],
    notes,
    od: fast ? 7 : 4,
  };
}
export const bundledSongs = new Map(
  tracks.map(([key, title, version, bpm, art, ext]) => {
    const p = makeProject(key, title, version, bpm, ext);
    return [
      key,
      {
        ...songSummary(key, p, key === violet ? 60000 : (64 * 60000) / bpm + 600, './assets/' + art),
        p,
        file: './assets/' + key + '.' + ext,
      },
    ];
  })
);
export function waveformPeaks(buffer) {
  const peaks = new Float32Array(400),
    samples = buffer.getChannelData(0);
  for (let i = 0; i < peaks.length; i++) {
    const a = Math.floor((i * samples.length) / peaks.length),
      z = Math.floor(((i + 1) * samples.length) / peaks.length);
    let sum = 0;
    for (let j = a; j < z; j += 4) sum += samples[j] * samples[j];
    peaks[i] = Math.min(1, Math.sqrt(sum / Math.max(1, (z - a) / 4)) * 3.65);
  }
  return peaks;
}
