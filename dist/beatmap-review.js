import { collision, id, section } from './core.js';
import { reviewAttacks } from './analysis.js';
import { waveFile } from './samples.js';

export const passageMs = 12000;

export function reviewContext(project, from, to, duration, clipStart, clipEnd, attacks, lyricTimes = []) {
  const grid = new Set(),
    beats = [];
  for (let i = 0; i < project.points.length; i++) {
    const point = project.points[i],
      period = point.beat;
    const start = i ? Math.max(clipStart, point.t) : clipStart;
    const stop = Math.min(clipEnd, project.points[i + 1]?.t ?? Infinity);
    if (start >= stop || !Number.isFinite(period) || period < 1) continue;
    for (let n = Math.floor((start - point.t) / period); point.t + n * period < stop; n++) {
      const beat = point.t + n * period;
      if (beat >= start)
        beats.push([Math.round(beat), (((n % point.meter) + point.meter) % point.meter) + 1]);
      for (const divisor of [16, 12]) {
        for (let k = 0; k < divisor; k++) {
          const ms = Math.round(beat + (k * period) / divisor);
          if (ms >= start && ms < stop) grid.add(ms);
        }
      }
    }
  }
  const notes = [],
    before = [],
    after = [];
  project.notes.forEach((n, index) => {
    if (n.t < clipEnd && (n.end ?? n.t) >= clipStart) notes.push([index, n.lane, n.t, n.end ?? null]);
    else if (n.t >= clipStart - 6000 && n.t < clipStart) before.push([n.lane, n.t, n.end ?? null]);
    else if (n.t >= clipEnd && n.t < clipEnd + 6000 && after.length < 48)
      after.push([n.lane, n.t, n.end ?? null]);
  });
  const active = section(clipStart, project.points);
  const timing = project.points
    .filter((p) => p === active || (p.t > clipStart && p.t < clipEnd))
    .map((p) => [p.t, p.beat, p.meter]);
  const onsets = attacks.map(([time, weight]) => [time + clipStart, weight]);
  const rows = new Map();
  for (const [index, , start, end] of notes) {
    for (const at of [start, end]) {
      if (at == null || at < clipStart || at >= clipEnd) continue;
      if (!rows.has(at)) rows.set(at, []);
      rows.get(at).push(index);
    }
  }
  const lines = [...rows].filter(([, members]) => members.length > 1).sort((a, b) => a[0] - b[0]);
  const lyricCues = lyricTimes.filter((t) => Number.isInteger(t) && t >= clipStart && t < clipEnd);
  const locked = notes.filter(([i]) => project.notes[i].locked).map(([i]) => i);
  const context = {
    from,
    to,
    locked,
    clipStart,
    clipEnd,
    duration,
    timing,
    beats,
    lines,
    lyricCues,
    grid: [...grid].sort((a, b) => a - b),
    onsets,
    notes,
    neighborNotes: [...before.slice(-48), ...after],
  };
  return context;
}

export async function reviewClip(buffer, start, end) {
  const rate = 24000;
  const offline = new OfflineAudioContext(1, Math.max(1, Math.round(((end - start) * rate) / 1000)), rate);
  const src = offline.createBufferSource();
  src.buffer = buffer;
  src.connect(offline.destination);
  src.start(0, start / 1000, (end - start) / 1000);
  const clip = await offline.startRendering();
  const samples = clip.getChannelData(0);
  const attacks = reviewAttacks(samples, rate);
  const bytes = new Uint8Array(waveFile(clip)),
    parts = [];
  for (let i = 0; i < bytes.length; i += 16384)
    parts.push(String.fromCharCode(...bytes.subarray(i, i + 16384)));
  return { audio: btoa(parts.join('')), attacks };
}

// Treat model output as proposals. Every editable destination must be present in
// the local chart, the timing grid or the measured attacks of this passage.
export function parseReview(text, context, project) {
  const cleaned = text
    .trim()
    .replace(/^\x60\x60\x60(?:json)?\s*/i, '')
    .replace(/\s*\x60\x60\x60$/, '');
  let report;
  try {
    report = JSON.parse(cleaned);
  } catch {
    throw Error('The model returned an unreadable review. Try this passage again.');
  }
  if (typeof report?.summary !== 'string' || !Array.isArray(report.suggestions))
    throw Error('The model returned an incomplete review. Try this passage again.');
  const { from, to, duration } = context;
  const inRange = (t) => Number.isInteger(t) && t >= from && (t < to || (t === to && to === duration));
  // Keep source ownership strict, including a single selected row. A target
  // can be just across a passage boundary without making its neighbors editable.
  const destination = (t) =>
    Number.isInteger(t) &&
    t >= (context.targetFrom ?? from) &&
    (t < (context.targetTo ?? to) || (t === duration && (context.targetTo ?? to) === duration));
  const anchors = new Set([
    ...context.grid,
    ...(context.lyricCues ?? []),
    ...context.onsets.map((a) => a[0]),
    ...context.notes.flatMap((n) => n.slice(2).filter(Number.isFinite)),
  ]);
  const suggestions = [],
    seen = new Set();
  for (const item of report.suggestions.slice(0, 256)) {
    if (
      !item ||
      !['keep', 'move', 'start', 'line', 'release', 'add', 'lane'].includes(item.action) ||
      !['beat', 'offbeat', 'vocal', 'pattern'].includes(item.basis) ||
      typeof item.reason !== 'string' ||
      !item.reason.trim()
    )
      continue;
    const { action } = item,
      n = action !== 'add' && Number.isInteger(item.note) ? project.notes[item.note] : null;
    const at = action === 'lane' ? n?.t : item.at;
    if (context.mode === 'patterns' && !['lane', 'add', 'keep'].includes(action)) continue;
    if (['timing', 'alignment'].includes(context.mode) && ['lane', 'add'].includes(action)) continue;
    if (
      action === 'lane' &&
      (!n ||
        n.lane === item.lane ||
        !Number.isInteger(item.lane) ||
        item.lane < 0 ||
        item.lane > 3 ||
        (n.end != null && n.end > (context.targetTo ?? to)))
    )
      continue;
    const old = action === 'release' || (action === 'line' && item.edge === 'release') ? n?.end : n?.t;
    if (action !== 'add' && (!n || !inRange(old))) continue;
    if (n?.locked && action !== 'keep') continue;
    if (
      action !== 'keep' &&
      action !== 'add' &&
      action !== 'lane' &&
      (context.lyricCues?.includes(old) ||
        (action === 'move' && n.end != null && context.lyricCues?.includes(n.end)))
    )
      continue;
    if (action !== 'keep' && (!(action === 'add' ? inRange(at) : destination(at)) || !anchors.has(at)))
      continue;
    if (action === 'release' && (!Number.isFinite(n.end) || at <= n.t)) continue;
    if (action === 'move' || action === 'start' || action === 'line' || action === 'release') {
      if (at === old || Math.abs(at - old) > 180) continue;
    }
    if (action === 'add' && (!Number.isInteger(item.lane) || item.lane < 0 || item.lane > 3)) continue;
    const key = action === 'add' ? 'add-' + item.lane + '-' + at : action + '-' + n.id + '-' + old;
    if (seen.has(key)) continue;
    seen.add(key);
    const change = {
      action,
      at: action === 'keep' ? old : at,
      lane: action === 'add' ? item.lane : n.lane,
      source: n?.id,
      start: n?.t,
      old,
      basis: item.basis,
      reason: item.reason.trim().slice(0, 300),
    };
    if (action === 'lane') {
      change.oldLane = n.lane;
      change.lane = item.lane;
      change.end = n.end;
    }
    if (action === 'add') {
      change.newId = id();
      if (item.end != null) {
        if (!inRange(item.end) || !anchors.has(item.end) || item.end <= at) continue;
        change.end = item.end;
      }
    }
    if (action === 'line') {
      change.members = context.notes
        .filter(([, , t, end]) => t === old || end === old)
        .map(([index]) => project.notes[index].id);
      if (change.members.length < 2) continue;
    }
    if (action === 'start') {
      if (n.end == null || at >= n.end) continue;
      change.end = n.end;
    }
    if (action === 'move' && n.end != null) {
      change.end = inRange(n.end) ? n.end + (at - old) : n.end;
      if (change.end <= at || change.end > duration || (inRange(n.end) && !destination(change.end))) continue;
    }
    suggestions.push(change);
  }
  const protectedNotes = new Set(suggestions.filter((c) => c.action === 'keep').map((c) => c.source));
  const usable = suggestions.filter(
    (c) =>
      c.action === 'keep' ||
      (c.action === 'line'
        ? !c.members.some((id) => protectedNotes.has(id)) && !!lineEdits(c, project.notes)
        : !protectedNotes.has(c.source) && !collision(proposedNote(c), project.notes))
  );
  return {
    summary: report.summary.trim().slice(0, 700),
    suggestions: usable,
    discarded: report.suggestions.length - usable.length,
  };
}

function proposedNote(c, old = { id: c.source, lane: c.lane, t: c.start, end: c.end }) {
  if (c.action === 'add') return { id: c.newId, lane: c.lane, t: c.at, end: c.end ?? null };
  if (c.action === 'lane') return { ...old, lane: c.lane };
  if (c.action === 'release') return { ...old, end: c.at };
  if (c.action === 'start') return { ...old, t: c.at };
  return { ...old, t: c.at, end: c.end ?? null };
}

// Stage every head and release on the row before checking lane occupancy.
function lineEdits(c, notes) {
  const ids = new Set(c.members),
    moved = [],
    rest = [];
  for (const n of notes) {
    if (!ids.has(n.id)) {
      rest.push(n);
      continue;
    }
    if (n.locked || (n.t !== c.old && n.end !== c.old)) return null;
    const edit = { ...n, t: n.t === c.old ? c.at : n.t, end: n.end === c.old ? c.at : n.end };
    if (edit.end != null && edit.end <= edit.t) return null;
    moved.push(edit);
  }
  if (moved.length !== ids.size) return null;
  for (const edit of moved) {
    if (collision(edit, rest)) return null;
    rest.push(edit);
  }
  return moved;
}

export function planReview(notes, selected) {
  const result = [...notes],
    accepted = [],
    rejected = [],
    changed = new Set(),
    starts = new Set(),
    releases = new Set(),
    lanes = new Set();
  const conflict = (id, action) =>
    changed.has(id) || (action !== 'release' && starts.has(id)) || (action !== 'start' && releases.has(id));
  for (const c of selected) {
    if (c.action === 'keep') continue;
    if (c.action === 'line') {
      const moves = c.members.some((id) =>
        conflict(id, notes.find((n) => n.id === id)?.t === c.old ? 'start' : 'release')
      )
        ? null
        : lineEdits(c, result);
      if (!moves) {
        rejected.push(c);
        continue;
      }
      for (const n of moves) {
        result[result.findIndex((old) => old.id === n.id)] = n;
        (n.t === c.at ? starts : releases).add(n.id);
      }
      accepted.push(c);
      continue;
    }
    const i = c.action === 'add' ? -1 : result.findIndex((n) => n.id === c.source);
    const old = result[i];
    if (
      c.action !== 'add' &&
      (!old || old.locked || (c.action === 'lane' ? lanes.has(old.id) : conflict(old.id, c.action)))
    ) {
      rejected.push(c);
      continue;
    }
    const next = proposedNote(c, old);
    if (collision(next, result) || (next.end != null && next.end <= next.t)) {
      rejected.push(c);
      continue;
    }
    if (i < 0) result.push(next);
    else result[i] = next;
    (c.action === 'lane'
      ? lanes
      : c.action === 'start'
        ? starts
        : c.action === 'release'
          ? releases
          : changed
    ).add(next.id);
    accepted.push(c);
  }
  return { notes: result.sort((a, b) => a.t - b.t || a.lane - b.lane), accepted, rejected };
}
