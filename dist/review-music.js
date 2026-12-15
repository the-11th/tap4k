import { section } from './core.js';

export const reviewModes = {
  full: 'Full review · Check musical timing, phrase and lane variety, and relative alignment throughout.',
  timing: 'Timing · Match percussion, melody, vocal cues, pickups and offbeats. Change timing only.',
  patterns: 'Patterns · Preserve motifs, balance hand strain and fill missing accents. Keep existing timing.',
  alignment:
    'Alignment · Tighten chord rows, held endpoints and uneven spacing. Respect distinct attacks and syncopation.',
};

// Give short passages a map of the surrounding phrases, including repeated
// rhythms on different lanes. Read only the range the mapper chose.
export function phraseMap(project, buffer, from, to) {
  const groups = [];
  let index = 0;
  const samples = buffer.getChannelData(0),
    rate = buffer.sampleRate / 1000;
  for (let a = from; a < to; ) {
    const point = section(a, project.points),
      bar = point.beat * (point.meter || 4);
    if (!Number.isFinite(bar) || bar < 100) break;
    const boundary = project.points.find((p) => p.t > a)?.t ?? to;
    const b = Math.min(to, boundary, point.t + (Math.floor((a - point.t) / bar + 1e-6) + 4) * bar);
    if (b <= a) break;
    let power = 0,
      frames = 0;
    for (let i = Math.floor(a * rate); i < Math.min(samples.length, b * rate); i += 47) {
      power += samples[i] ** 2;
      frames++;
    }
    while (index < project.notes.length && project.notes[index].t < a) index++;
    const rows = new Map(),
      chords = new Map();
    let starts = 0,
      holds = 0,
      left = 0;
    while (index < project.notes.length && project.notes[index].t < b) {
      const n = project.notes[index++];
      starts++;
      if (n.end != null) holds++;
      if (n.lane < 2) left++;
      chords.set(n.t, (chords.get(n.t) ?? 0) + 1);
      const tick = Math.round((12 * (n.t - a)) / point.beat);
      rows.set(tick, (rows.get(tick) ?? '') + 'DFJK'[n.lane]);
    }
    const stats = {
      nps: Math.round((starts * 10000) / (b - a)) / 10,
      holds,
      chords: [...chords.values()].filter((count) => count > 1).length,
      leftStarts: left,
      rightStarts: starts - left,
    };
    groups.push({ at: Math.round(a), power: Math.sqrt(power / (frames || 1)), rows, stats });
    a = b;
  }
  const loudest = Math.max(0.0001, ...groups.map((g) => g.power)),
    patterns = new Map();
  return groups.map(({ at, power, rows, stats }) => {
    const key = [...rows.keys()].join(',');
    const repeated = patterns.get(key);
    if (rows.size >= 4 && !patterns.has(key)) patterns.set(key, at);
    return {
      at,
      level: Math.round((100 * power) / loudest),
      rows: rows.size,
      ...stats,
      opening: [...rows.values()].slice(0, 8).join(' '),
      sameRhythmAs: repeated,
    };
  });
}
