import { partitionPoint, section } from './core.js';
import { chartIndex } from './chart-index.js';
import { sharedHoldTime } from './note-drag.js';

function sharedSelectionTime(notes, selected) {
  return selected?.size > 1 ? sharedHoldTime(notes.filter((n) => selected.has(n.id))) : null;
}

function moveSharedRow(notes, selected, duration, time, target) {
  if (time === target) return notes;
  if (notes.some((n) => selected.has(n.id) && n.locked))
    throw Error('Unlock the selected notes before moving this row.');
  return mapAlignedNotes(notes, selected, duration, (n) =>
    n.end === time ? { ...n, end: target } : { ...n, t: target }
  );
}

export function endpointMove(edge, time) {
  const n = edge.note;
  if (edge.tail) return { ...n, end: time };
  if (edge.shared) return { ...n, t: time };
  return n.end == null ? { ...n, t: time } : { ...n, t: time, end: time + n.end - n.t };
}

export function alignEndpoints(notes, group, time) {
  const moved = new Map(group.map((edge) => [edge.id, endpointMove(edge, time)]));
  return notes.map((n) => moved.get(n.id) ?? n);
}

export function alignmentSuggestions(project, duration, toleranceMs) {
  const edges = [],
    neighbors = new Map();
  for (const lane of chartIndex(project).lanes) {
    lane.forEach(({ note }, i) => {
      neighbors.set(note.id, [lane[i - 1]?.note, lane[i + 1]?.note]);
      edges.push({ note, id: note.id, lane: note.lane, t: note.t, tail: false });
      if (note.end != null) edges.push({ note, id: note.id, lane: note.lane, t: note.end, tail: true });
    });
  }
  edges.sort((a, b) => a.t - b.t);
  const suggestions = [];
  for (let start = 0; start < edges.length; ) {
    const first = edges[start],
      timing = section(first.t, project.points);
    const tolerance = toleranceMs ?? Math.min(25, timing.beat / 24);
    let end = start + 1;
    while (
      end < edges.length &&
      end - start < 9 &&
      edges[end].t - first.t <= tolerance &&
      section(edges[end].t, project.points) === timing
    )
      end++;
    const group = edges.slice(start, end);
    const spread = group.at(-1).t - first.t;
    if (!spread) {
      start = end;
      continue;
    }
    if (group.length > 8 || new Set(group.map((e) => e.id)).size !== group.length) {
      // Try again at the next event so a short hold cannot hide its release chord.
      do {
        start++;
      } while (start < end && edges[start].t === first.t);
      continue;
    }
    start = end;
    // Already joined ends stay joined if a third, nearby note anchors the suggestion.
    const releases = new Set(group.filter((e) => e.tail).map((e) => e.t));
    for (const edge of group) {
      if (!edge.tail && edge.note.end != null && releases.has(edge.t)) edge.shared = true;
    }
    const median = group[Math.floor((group.length - 1) / 2)].t;
    const anchors = group
      .filter((anchor) => {
        const moved = new Map(group.map((edge) => [edge.id, endpointMove(edge, anchor.t)]));
        return group.every((edge) => {
          const n = moved.get(edge.id),
            [prev, next] = neighbors.get(edge.id);
          const a = moved.get(prev?.id) ?? prev,
            b = moved.get(next?.id) ?? next;
          return (
            (!edge.note.locked || edge.t === anchor.t) &&
            (n.end == null || n.end > n.t) &&
            (n.end ?? n.t) <= duration &&
            !(a && (a.t >= n.t || a.end > n.t)) &&
            !(b && (n.t >= b.t || n.end > b.t))
          );
        });
      })
      .sort((a, b) => Math.abs(a.t - median) - Math.abs(b.t - median));
    if (anchors.length) suggestions.push({ group, anchors, target: anchors[0], spread });
  }
  return suggestions;
}

function alignSelection(notes, selected, duration, timeFor, selectedReleases, preserveHeadDuration = true) {
  return mapAlignedNotes(notes, selected, duration, (note) => {
    const release = note.end != null && selectedReleases?.has(note.id);
    const anchor = release ? note.end : note.t;
    const target = timeFor(note, anchor);
    if (target === anchor) return note;
    const aligned = release ? { ...note, end: target } : { ...note, t: target };
    if (note.end != null && !release && preserveHeadDuration) aligned.end += target - note.t;
    return aligned;
  });
}

function mapAlignedNotes(notes, selected, duration, align) {
  const changed = new Set();
  const result = notes.map((note) => {
    if (note.locked || (selected && !selected.has(note.id))) return note;
    const aligned = align(note);
    if (aligned === note) return note;
    const t = aligned.t;
    if (aligned.end != null && aligned.end <= t)
      throw Error('The snapped release must be after the held note’s start.');
    if (t < 0) throw Error('Aligning here would move a note before the start of the song.');
    if ((aligned.end ?? t) > duration)
      throw Error('Aligning here would move a note past the end of the song.');
    changed.add(aligned);
    return aligned;
  });
  if (!changed.size) return notes;
  result.sort((a, b) => a.t - b.t || a.lane - b.lane);
  const occupiedUntil = Array(4).fill(-Infinity),
    movedUntil = Array(4).fill(-Infinity);
  for (const note of result) {
    const moving = changed.has(note);
    if (note.t < (moving ? occupiedUntil : movedUntil)[note.lane])
      throw Error('Aligning here would overlap notes in the same lane.');
    // Heads occupy their timestamp. A hold releases its lane at the tail.
    const freeAt = Math.max(note.t + 1, note.end ?? note.t);
    occupiedUntil[note.lane] = Math.max(occupiedUntil[note.lane], freeAt);
    if (moving) movedUntil[note.lane] = freeAt;
  }
  return result;
}

export function alignNotes(notes, selected, target, duration, releases) {
  const row = sharedSelectionTime(notes, selected);
  if (row != null) return moveSharedRow(notes, selected, duration, row, target.t);
  const starts = notes.filter(
    (note) => !note.locked && selected.has(note.id) && !(note.end != null && releases?.has(note.id))
  );
  if (new Set(starts.map((note) => note.lane)).size !== starts.length)
    throw Error('Select at most one note per lane to align.');
  return alignSelection(notes, selected, duration, () => target.t, releases, true);
}

export function moveToBeatLine(notes, selected, points, divisor, line, duration) {
  const nextBeat = line === 5;
  if (!nextBeat && line > divisor)
    throw Error('This beat has only ' + divisor + ' grid ' + (divisor === 1 ? 'line.' : 'lines.'));
  const row = sharedSelectionTime(notes, selected);
  let first = row ?? Infinity;
  if (row == null) {
    for (const n of notes) if (selected.has(n.id)) first = Math.min(first, n.t);
  }
  if (!Number.isFinite(first)) return notes;
  const next = partitionPoint(points, (p) => (nextBeat ? Math.round(p.t) : p.t) <= first);
  const point = points[Math.max(0, next - 1)];
  let beat = Math.floor((first - point.t) / point.beat);
  // A fractional beat line can round down to the note's integer timestamp.
  if (Math.round(point.t + (beat + 1) * point.beat) <= first) beat++;
  const nextTiming = points[Math.max(1, next)];
  let target;
  if (nextBeat) {
    // A new timing section starts a beat even if it cuts the previous beat short.
    target = Math.round(Math.min(point.t + (beat + 1) * point.beat, nextTiming?.t ?? Infinity));
  } else {
    target = Math.round(point.t + (beat + (line - 1) / divisor) * point.beat);
    if (target < 0 || (nextTiming && target >= nextTiming.t))
      throw Error('That grid line is outside this beat’s playable timing section.');
  }
  if (row != null) return moveSharedRow(notes, selected, duration, row, target);
  const delta = target - first;
  return alignSelection(notes, selected, duration, (n) => n.t + delta);
}

function nearestGridTime(anchor, points, divisor, duration) {
  const next = partitionPoint(points, (point) => point.t <= anchor);
  const point = points[Math.max(0, next - 1)],
    step = point.beat / divisor;
  const index = Math.floor((anchor - point.t) / step);
  const candidates = [point.t + index * step, point.t + (index + 1) * step];
  if (next < points.length) candidates.push(points[next].t);
  const limit = points[next]?.t ?? Infinity;
  const valid = candidates.filter((t) => t >= 0 && t <= limit && t <= duration).map(Math.round);
  if (!valid.length) throw Error('There is no grid line in the playable range for this note.');
  return valid.reduce((a, b) => (Math.abs(anchor - a) < Math.abs(anchor - b) ? a : b));
}

export function quantizeNotes(
  notes,
  selected,
  points,
  divisor,
  duration,
  releases,
  preserveHeadDuration = !releases
) {
  const row = sharedSelectionTime(notes, selected);
  if (row != null)
    return moveSharedRow(notes, selected, duration, row, nearestGridTime(row, points, divisor, duration));
  return alignSelection(
    notes,
    selected,
    duration,
    (_note, anchor) => nearestGridTime(anchor, points, divisor, duration),
    releases,
    preserveHeadDuration
  );
}

export function quantizeChart(notes, points, divisor, duration) {
  const snap = (time) => nearestGridTime(time, points, divisor, duration);
  return mapAlignedNotes(notes, null, duration, (note) => {
    const t = snap(note.t),
      end = note.end == null ? note.end : snap(note.end);
    if (t === note.t && end === note.end) return note;
    return note.end == null ? { ...note, t } : { ...note, t, end };
  });
}

// Count through tempo changes continuously, even when a timing point falls mid-beat.
export function shiftSection(notes, selected, points, duration, { beats, target }) {
  const starts = [0];
  for (let i = 1; i < points.length; i++)
    starts.push(starts[i - 1] + (points[i].t - points[i - 1].t) / points[i - 1].beat);
  function beatAt(time) {
    const i = Math.max(0, partitionPoint(points, (p) => p.t <= time) - 1);
    return starts[i] + (time - points[i].t) / points[i].beat;
  }
  function timeAt(beat) {
    const i = Math.max(0, partitionPoint(starts, (start) => start <= beat) - 1);
    return Math.round(points[i].t + (beat - starts[i]) * points[i].beat);
  }
  const group = notes.filter((n) => selected.has(n.id));
  if (!group.length) throw Error('Select notes to move.');
  const row = sharedHoldTime(group);
  const first = row ?? group.reduce((t, n) => Math.min(t, n.t), Infinity);
  const delta = target == null ? beats : beatAt(target) - beatAt(first);
  const move = (t) => timeAt(beatAt(t) + delta);
  if (row != null) return moveSharedRow(notes, selected, duration, row, move(row));
  const moved = notes.map((n) =>
    selected.has(n.id) ? { ...n, t: move(n.t), end: n.end == null ? null : move(n.end) } : n
  );
  const tails = Array(4).fill(-Infinity),
    heads = Array(4).fill(-Infinity);
  moved.sort((a, b) => a.t - b.t || a.lane - b.lane);
  for (const n of moved) {
    if (selected.has(n.id) && (n.t < 0 || (n.end ?? n.t) > duration || (n.end != null && n.end <= n.t)))
      throw Error('This move would put a note outside the playable range.');
    if (n.t === heads[n.lane] || n.t < tails[n.lane])
      throw Error('This move would overlap notes in the same lane.');
    heads[n.lane] = n.t;
    tails[n.lane] = n.end ?? n.t;
  }
  return moved;
}
