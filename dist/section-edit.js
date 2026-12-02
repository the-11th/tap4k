import {partitionPoint} from './core.js';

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
