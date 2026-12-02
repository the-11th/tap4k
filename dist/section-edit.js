import {partitionPoint, section} from './core.js';
import {chartIndex} from './chart-index.js';

export function endpointMove(edge, time) {
  const n = edge.note;
  if (edge.tail) return {...n, end:time};
  return n.end == null ? {...n, t:time} : {...n, t:time, end:time + n.end - n.t};
}

export function alignEndpoints(notes, group, time) {
  const moved = new Map(group.map(edge => [edge.id, endpointMove(edge, time)]));
  return notes.map(n => moved.get(n.id) ?? n);
}

export function alignmentSuggestions(project, duration, toleranceMs) {
  const edges = [], neighbors = new Map();
  for (const lane of chartIndex(project).lanes) {
    lane.forEach(({note}, i) => {
      neighbors.set(note.id, [lane[i-1]?.note, lane[i+1]?.note]);
      edges.push({note, id:note.id, lane:note.lane, t:note.t, tail:false});
      if (note.end != null) edges.push({note, id:note.id, lane:note.lane, t:note.end, tail:true});
    });
  }
  edges.sort((a,b) => a.t-b.t);
  const suggestions = [];
  for (let start = 0; start < edges.length;) {
    const first = edges[start], timing = section(first.t, project.points);
    const tolerance = toleranceMs ?? Math.min(25, timing.beat / 24);
    let end = start + 1;
    while (end < edges.length && end-start < 9 && edges[end].t-first.t <= tolerance &&
           section(edges[end].t, project.points) === timing) end++;
    const group = edges.slice(start, end);
    const spread = group.at(-1).t-first.t;
    if (!spread) { start = end; continue; }
    if (group.length > 8 || new Set(group.map(e => e.id)).size !== group.length) {
      // Try again at the next event so a short hold cannot hide its release chord.
      do { start++; } while (start < end && edges[start].t === first.t);
      continue;
    }
    start = end;
    const median = group[Math.floor((group.length-1)/2)].t;
    const anchors = group.filter(anchor => {
      const moved = new Map(group.map(edge => [edge.id, endpointMove(edge, anchor.t)]));
      return group.every(edge => {
        const n = moved.get(edge.id), [prev, next] = neighbors.get(edge.id);
        const a = moved.get(prev?.id) ?? prev, b = moved.get(next?.id) ?? next;
        return (n.end == null || n.end > n.t) && (n.end ?? n.t) <= duration &&
            !(a && (a.t >= n.t || a.end > n.t)) &&
            !(b && (n.t >= b.t || n.end > b.t));
      });
    }).sort((a,b) => Math.abs(a.t-median)-Math.abs(b.t-median));
    if (anchors.length) suggestions.push({group, anchors, target:anchors[0], spread});
  }
  return suggestions;
}

export function translateSelection(notes, ids, dt, dl) {
  return notes.filter(n => ids.has(n.id)).map(n => ({
    ...n, lane:n.lane+dl, t:n.t+dt, end:n.end == null ? null : n.end+dt
  }));
}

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

export function moveToBeatLine(notes, selected, points, divisor, line, duration) {
  const nextBeat = line === 5;
  if (!nextBeat && line > divisor) throw Error('This beat has only '+divisor+' grid '+(divisor===1 ? 'line.' : 'lines.'));
  let first = Infinity;
  for (const n of notes) if (selected.has(n.id)) first = Math.min(first,n.t);
  if (!Number.isFinite(first)) return notes;
  const next = partitionPoint(points,p=>(nextBeat ? Math.round(p.t) : p.t)<=first);
  const point = points[Math.max(0,next-1)];
  let beat = Math.floor((first-point.t)/point.beat);
  // A fractional beat line can round down to the note's integer timestamp.
  if (Math.round(point.t+(beat+1)*point.beat)<=first) beat++;
  const nextTiming = points[Math.max(1,next)];
  let target;
  if (nextBeat) {
    // A new timing section starts a beat even if it cuts the previous beat short.
    target = Math.round(Math.min(point.t+(beat+1)*point.beat, nextTiming?.t ?? Infinity));
  } else {
    target = Math.round(point.t+(beat+(line-1)/divisor)*point.beat);
    if (target<0 || (nextTiming && target>=nextTiming.t))
      throw Error('That grid line is outside this beat’s playable timing section.');
  }
  const delta = target-first;
  return alignHeads(notes,selected,duration,n=>n.t+delta);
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
