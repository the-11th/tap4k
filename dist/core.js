export const divisors = [1, 2, 3, 4, 5, 6, 7, 8, 9, 12, 16];
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export function id() {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  // WebKit also serves the desktop app on a private bundle URL scheme.
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}
// First index past a sorted prefix (the array length if every item matches).
export function partitionPoint(items, inPrefix) {
  let low = 0,
    high = items.length;
  while (low < high) {
    const mid = low + Math.floor((high - low) / 2);
    if (inPrefix(items[mid])) low = mid + 1;
    else high = mid;
  }
  return low;
}
export function section(t, points) {
  return points[Math.max(0, partitionPoint(points, (p) => p.t <= t) - 1)];
}
const adaptiveDivisors = [1, 2, 3, 4, 6, 8, 12, 16];
// Infer a local subdivision from recent independent key-downs in this tempo section.
export function recordingDivision(t, points, attacks) {
  const p = section(t, points);
  const recent = attacks.filter((a) => a >= p.t && a >= t - p.beat * 3 && a < t);
  if (recent.length < 3) return 0;
  return (
    adaptiveDivisors.find((d) => {
      const step = p.beat / d,
        tolerance = Math.min(20, step * 0.18);
      return recent.every((a) => Math.abs(a - p.t - Math.round((a - p.t) / step) * step) <= tolerance);
    }) || 0
  );
}
export function snap(t, points, mode, max = Infinity, hint = 0) {
  if (t < 0) return 0;
  if (mode === 'off') return Math.round(clamp(t, 0, max));
  const p = section(t, points),
    beat = p.beat;
  const candidate = (d) => p.t + (Math.round(((t - p.t) * d) / beat) * beat) / d;
  let v;
  if (mode === 'smart') {
    const ds = adaptiveDivisors;
    // Prefer simple rhythms when input is ambiguous, without swallowing an
    // accurately played fine subdivision at high tempos.
    const cost = (d) => Math.abs(t - candidate(d)) + Math.log2(d) * Math.min(2.6, beat / 205);
    const divisor = ds.reduce((best, d) => (cost(d) < cost(best) ? d : best), 1);
    v = candidate(divisor);
    if (hint && Math.abs(t - v) > 2 && Math.abs(t - candidate(hint)) <= Math.min(18, (beat / hint) * 0.18))
      v = candidate(hint);
  } else v = candidate(Number(mode));
  const next = points.find((q) => q.t > t);
  if (next && (v > next.t || next.t - t < Math.abs(t - v))) v = next.t;
  return Math.round(clamp(v, 0, max));
}
export function collision(a, notes, skip = a.id) {
  return notes.some(
    (b) =>
      b.id !== skip &&
      a.lane === b.lane &&
      (a.t === b.t || (a.t < b.t ? (a.end ?? a.t) > b.t : (b.end ?? b.t) > a.t))
  );
}
export function recorded(lane, start, stop, threshold, points, grid, max, hint = 0) {
  const t = snap(start, points, grid, max, hint),
    tail = snap(stop, points, grid, max, section(start, points) === section(stop, points) ? hint : 0);
  return { id: id(), lane, t, end: stop - start >= threshold && tail > t ? tail : null };
}
export function fmt(t, precise = false) {
  const v = Math.floor(Math.max(0, t));
  return (
    Math.floor(v / 60000)
      .toString()
      .padStart(2, '0') +
    ':' +
    Math.floor((v / 1000) % 60)
      .toString()
      .padStart(2, '0') +
    (precise
      ? '.' +
        Math.floor(v % 1000)
          .toString()
          .padStart(3, '0')
      : '')
  );
}
export function hitWindows(od = 5) {
  const delta = 3 * (10 - od);
  return [16, 34 + delta, 67 + delta, 97 + delta, 121 + delta, 158 + delta].map((ms) => Math.floor(ms) + 0.5);
}
const judgements = ['MAX', '300', '200', '100', '50'];
export function gradeInWindows(error, windows) {
  const distance = Math.abs(error);
  for (let i = 0; i < judgements.length; i++) if (distance <= windows[i]) return judgements[i];
  return 'MISS';
}
export function grade(error, od = 5) {
  return gradeInWindows(error, hitWindows(od));
}
// Classic osu!mania uses strict accuracy cutoffs and gives MAX and 300 equal accuracy weight.
export function maniaRank(accuracy) {
  if (!Number.isFinite(accuracy)) return '—';
  if (accuracy === 100) return 'SS';
  if (accuracy > 95) return 'S';
  if (accuracy > 90) return 'A';
  if (accuracy > 80) return 'B';
  if (accuracy > 70) return 'C';
  return 'D';
}
const scoreWeights = {
  MAX: [320, 32, 2],
  300: [300, 32, 1],
  200: [200, 16, -8],
  100: [100, 8, -24],
  50: [50, 4, -44],
  MISS: [0, 0, -100],
};
export function addPracticeScore(score, grade, total) {
  const [value, bonusValue, change] = scoreWeights[grade];
  score.bonus = clamp(score.bonus + change, 0, 100);
  score.totalRaw += ((500000 / Math.max(1, total)) * (value + bonusValue * Math.sqrt(score.bonus))) / 320;
  score.score = Math.round(score.totalRaw);
}
export const pointsFor = {
  MAX: 300,
  300: 300,
  200: 200,
  100: 100,
  50: 50,
  MISS: 0,
};
export function parseOsu(raw) {
  let name = '',
    sections = {},
    kv = {};
  for (const line of raw.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const header = line.trim().match(/^\[([^\]]+)\]$/);
    if (header) {
      name = header[1];
      sections[name] ??= [];
      kv[name] ??= {};
      continue;
    }
    if (!name) continue;
    sections[name].push(line);
    const i = line.indexOf(':');
    if (i >= 0) kv[name][line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  if (+kv.General?.Mode !== 3 || +kv.Difficulty?.CircleSize !== 4)
    throw Error('Choose an osu!mania chart with four keys.');
  const timing = (sections.TimingPoints ?? []).filter((l) => /^\s*[-\d]/.test(l)).map((l) => l.split(','));
  const points = timing
    .filter((a) => +a[1] > 0 && a[6] !== '0')
    .map((a) => ({ t: +a[0], beat: +a[1], meter: +a[2] || 4, fields: a }))
    .sort((a, b) => a.t - b.t);
  if (!points.length) points.push({ t: 0, beat: 500, meter: 4 });
  const notes = (sections.HitObjects ?? [])
    .filter((l) => /^\s*\d/.test(l))
    .map((l) => {
      const a = l.split(','),
        type = +a[3],
        isHold = !!(type & 128);
      if (!isHold && !(type & 1)) throw Error('Unsupported object in this four-key chart.');
      const t = +a[2],
        tail = a.slice(5).join(','),
        sep = tail.indexOf(':');
      const end = isHold ? Number(tail.split(':')[0]) : null;
      if (!Number.isFinite(t) || (isHold && (!Number.isFinite(end) || end <= t)))
        throw Error('Invalid note timing.');
      return {
        id: id(),
        lane: clamp(Math.floor((+a[0] * 4) / 512), 0, 3),
        t,
        end,
        flags: type & ~129,
        sound: +a[4] || 0,
        sample: isHold ? (sep < 0 ? '' : tail.slice(sep + 1)) : tail,
      };
    })
    .sort((a, b) => a.t - b.t);
  return {
    formatVersion: (raw.match(/osu file format v(\d+)/) || [])[1] || '14',
    sections,
    notes,
    points,
    inherited: timing.filter((a) => a[6] === '0' || +a[1] < 0),
    title: kv.Metadata?.Title || 'Untitled',
    artist: kv.Metadata?.Artist || 'Unknown artist',
    creator: kv.Metadata?.Creator || 'Tap4K',
    version: kv.Metadata?.Version || '4K',
    audioName: kv.General?.AudioFilename || 'audio.mp3',
    od: clamp(Number(kv.Difficulty?.OverallDifficulty ?? 5), 0, 10),
  };
}
export function songCreditChanges(p, key, value) {
  const unicode = key === 'artist' ? 'ArtistUnicode' : 'TitleUnicode';
  const metadata = p.sections?.Metadata;
  const matches = (line) => line.split(':', 1)[0].trim() === unicode;
  if (!metadata?.some(matches)) return { [key]: value };
  return {
    [key]: value,
    sections: {
      ...p.sections,
      Metadata: metadata.map((line) => (matches(line) ? unicode + ':' + value : line)),
    },
  };
}

export function serialize(p) {
  const s = structuredClone(p.sections ?? {});
  function put(group, data) {
    const existing = s[group] ?? [];
    const keys = new Set(Object.keys(data));
    s[group] = existing
      .filter((line) => line.trim() && !keys.has(line.split(':')[0].trim()))
      .concat(Object.entries(data).map(([k, v]) => k + ':' + String(v).replace(/[\r\n]/g, ' ')));
  }
  put('General', { AudioFilename: p.audioName, Mode: 3 });
  if (!s.Editor) put('Editor', { BeatDivisor: 4 });
  put('Metadata', { Title: p.title, Artist: p.artist, Creator: p.creator, Version: p.version });
  put('Difficulty', {
    CircleSize: 4,
    OverallDifficulty: p.od ?? 5,
    ...(!s.Difficulty ? { HPDrainRate: 5, SliderMultiplier: 1.4, SliderTickRate: 1 } : {}),
  });
  s.Events ??= [];
  s.TimingPoints = [
    ...p.points.map((q) => {
      const a = [...(q.fields ?? [0, 500, 4, 1, 0, 70, 1, 0])];
      a[0] = q.t;
      a[1] = q.beat;
      a[2] = q.meter;
      return a;
    }),
    ...(p.inherited ?? []),
  ]
    .sort((a, b) => +a[0] - +b[0] || +b[6] - +a[6])
    .map((a) => a.join(','));
  s.HitObjects = [...p.notes]
    .sort((a, b) => a.t - b.t || a.lane - b.lane)
    .map((n) =>
      [
        64 + 128 * n.lane,
        192,
        Math.round(n.t),
        (n.end != null ? 128 : 1) | (n.flags ?? 0),
        n.sound ?? 0,
        (n.end != null ? Math.round(n.end) + ':' : '') + (n.sample ?? '0:0:0:0:'),
      ].join(',')
    );
  return (
    'osu file format v' +
    (p.formatVersion ?? 14) +
    '\r\n\r\n' +
    Object.entries(s)
      .map(([k, v]) => '[' + k + ']\r\n' + v.join('\r\n').trimEnd())
      .join('\r\n\r\n') +
    '\r\n'
  );
}
export function demoProject() {
  const notes = [],
    beat = 60000 / 128,
    patterns = [
      [0, 1, 2, 3],
      [3, 1, 0, 2],
      [1, 3, 2, 0],
      [2, 0, 3, 1],
    ];
  for (let bar = 0; bar < 32; bar++)
    for (let b = 0; b < 4; b++) {
      const lane = patterns[bar % 4][b],
        t = Math.round((bar * 4 + b) * beat);
      notes.push({ id: id(), lane, t, end: b === 2 && bar % 3 === 2 ? Math.round(t + beat * 0.78) : null });
      if (b === 3 && bar % 2 === 1)
        notes.push({ id: id(), lane: (lane + 2) % 4, t: Math.round(t + beat * 0.5), end: null });
      if (b === 0 && bar % 4 === 1) notes.push({ id: id(), lane: (lane + 2) % 4, t, end: null });
      if (bar % 8 === 6 && b === 1)
        for (let j = 1; j <= 2; j++)
          notes.push({ id: id(), lane: (lane + j) % 4, t: Math.round(t + (beat * j) / 3), end: null });
    }
  return {
    title: 'Violet Horizon',
    artist: 'Tap4K',
    creator: 'Tap4K',
    version: 'Studio Mix',
    audioName: 'Violet Horizon.mp3',
    points: [{ t: 0, beat, meter: 4 }],
    inherited: [],
    notes,
    od: 5,
    demo: true,
  };
}
