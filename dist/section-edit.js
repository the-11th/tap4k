import {partitionPoint} from './core.js';

function alignHeads(notes, selected, duration, timeFor) {
  const changed = new Set();
  const result = notes.map(note => {
    if (selected && !selected.has(note.id)) return note;
    const t = timeFor(note);
    if (t === note.t) return note;
    const aligned = {...note, t};
    if (note.end != null) aligned.end = t + (note.end - note.t);
    if ((aligned.end ?? t) > duration)
      throw Error('Aligning here would move a note past the end of the song.');
    changed.add(aligned);
    return aligned;
  });
  if (!changed.size) return notes;
  result.sort((a,b) => a.t - b.t || a.lane - b.lane);
  const occupiedUntil = Array(4).fill(-Infinity), movedUntil = Array(4).fill(-Infinity);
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

export function alignNotes(notes, selected, target, duration) {
  const group = notes.filter(note => selected.has(note.id));
  if (new Set(group.map(note => note.lane)).size !== group.length)
    throw Error('Select at most one note per lane to align.');
  return alignHeads(notes, selected, duration, () => target.t);
}

export function quantizeNotes(notes, selected, points, divisor, duration) {
  return alignHeads(notes, selected, duration, note => {
    const next = partitionPoint(points, point => point.t <= note.t);
    const point = points[Math.max(0, next - 1)], step = point.beat / divisor;
    const index = Math.floor((note.t - point.t) / step);
    const candidates = [point.t + index * step, point.t + (index + 1) * step];
    if (next < points.length) candidates.push(points[next].t);
    const limit = Math.min(duration, points[next]?.t ?? Infinity);
    const valid = candidates.map(Math.round).filter(t => t >= 0 && t <= limit);
    if (!valid.length) throw Error('There is no grid line in the playable range for this note.');
    return valid.reduce((a,b) => Math.abs(note.t-a) < Math.abs(note.t-b) ? a : b);
  });
}

// Count through tempo changes continuously, even when a timing point falls mid-beat.
export function shiftSection(notes, selected, points, duration, {beats, target}) {
  const starts = [0];
  for (let i = 1; i < points.length; i++)
    starts.push(starts[i-1] + (points[i].t - points[i-1].t) / points[i-1].beat);
  function beatAt(time) {
    const i = Math.max(0, partitionPoint(points, p => p.t <= time) - 1);
    return starts[i] + (time - points[i].t) / points[i].beat;
  }
  function timeAt(beat) {
    const i = Math.max(0, partitionPoint(starts, start => start <= beat) - 1);
    return Math.round(points[i].t + (beat - starts[i]) * points[i].beat);
  }
  const group = notes.filter(n => selected.has(n.id));
  if (!group.length) throw Error('Select notes to move.');
  const first = group.reduce((t,n) => Math.min(t,n.t), Infinity);
  const delta = target == null ? beats : beatAt(target) - beatAt(first);
  const move = t => timeAt(beatAt(t) + delta);
  const moved = notes.map(n => selected.has(n.id) ?
    {...n, t:move(n.t), end:n.end == null ? null : move(n.end)} : n);
  const tails = Array(4).fill(-Infinity), heads = Array(4).fill(-Infinity);
  moved.sort((a,b) => a.t-b.t || a.lane-b.lane);
  for (const n of moved) {
    if (selected.has(n.id) && (n.t < 0 || (n.end ?? n.t) > duration || n.end != null && n.end <= n.t))
      throw Error('This move would put a note outside the playable range.');
    if (n.t === heads[n.lane] || n.t < tails[n.lane])
      throw Error('This move would overlap notes in the same lane.');
    heads[n.lane] = n.t;
    tails[n.lane] = n.end ?? n.t;
  }
  return moved;
}
