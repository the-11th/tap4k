import { clamp, partitionPoint } from './core.js';

const charts = new WeakMap();
const controlTracks = new WeakMap();

export function invalidateChart(project) {
  charts.delete(project);
  controlTracks.delete(project);
}

// Red timing points reset the inherited multiplier. A green point at the same time
// applies after that reset. Sample settings follow the same ordering.
function controls(project) {
  let track = controlTracks.get(project);
  if (track) return track;
  track = [
    ...project.points.map((p) => ({ t: p.t, beat: p.beat, multiplier: 1, fields: p.fields || [] })),
    ...(project.inherited || []).map((a) => ({
      t: +a[0],
      multiplier: clamp(-100 / +a[1], 0.1, 10),
      fields: a,
    })),
  ].sort((a, b) => a.t - b.t);
  controlTracks.set(project, track);
  return track;
}

export function sampleControlAt(project, t) {
  const track = controls(project);
  const i = partitionPoint(track, (point) => point.t <= t) - 1;
  return track[i]?.fields || [];
}

function scrollTimeline(project, lastNoteTime) {
  const points = project.points;
  const durations = new Map(),
    measures = [1];
  let baseBeat = points[0].beat,
    longest = -1;
  for (let i = 0; i < points.length; i++) {
    const p = points[i],
      end = points[i + 1]?.t ?? lastNoteTime;
    const start = i ? p.t : Math.min(0, p.t);
    const duration = Math.max(0, Math.min(lastNoteTime, end) - start);
    const total = (durations.get(p.beat) || 0) + duration;
    durations.set(p.beat, total);
    if (total > longest) {
      longest = total;
      baseBeat = p.beat;
    }
    measures.push(measures[i] + Math.ceil((end - p.t) / p.beat / p.meter));
  }
  // Integrate scroll distance over time; positive multipliers also give us
  // an inverse lookup for the precise time range intersecting the viewport.
  const segments = [];
  let last = 0,
    sum = 0,
    speed = 1,
    beat = points[0].beat;
  for (const point of controls(project)) {
    sum += (point.t - last) * speed;
    if (point.beat !== undefined) beat = point.beat;
    speed = (baseBeat / beat) * point.multiplier;
    segments.push({ t: point.t, sum, speed });
    last = point.t;
  }
  return { segments, measures };
}

export function chartIndex(project) {
  let index = charts.get(project);
  if (index) return index;
  const lanes = Array.from({ length: 4 }, () => []);
  let last = 0,
    holdCount = 0;
  for (const n of project.notes) {
    lanes[n.lane].push({ note: n, latestEnd: 0, remaining: 0 });
    if (n.end != null) holdCount++;
    last = Math.max(last, n.end ?? n.t);
  }
  for (const lane of lanes) {
    lane.sort((a, b) => a.note.t - b.note.t);
    // A hold contributes both its start and release to the score.
    let remaining = 0;
    for (let i = lane.length - 1; i >= 0; i--) {
      remaining += lane[i].note.end == null ? 1 : 2;
      lane[i].remaining = remaining;
    }
    let latestEnd = -Infinity;
    for (const item of lane) {
      latestEnd = Math.max(latestEnd, item.note.end ?? item.note.t);
      item.latestEnd = latestEnd;
    }
  }
  index = { lanes, holdCount, ...scrollTimeline(project, last) };
  charts.set(project, index);
  return index;
}

// Share the immutable lane index with rendering. Only cursors belong to a run.
export function practiceStart(project, start) {
  const { lanes } = chartIndex(project);
  const index = lanes.map((lane) => partitionPoint(lane, (item) => item.note.t < start - 2));
  const total = lanes.reduce((count, lane, l) => count + (lane[index[l]]?.remaining ?? 0), 0);
  return { lanes, index, total };
}

export function visitVisibleNotes(index, start, end, visit) {
  for (const lane of index.lanes) {
    // Prefix end times preserve holds which begin above or below the current window.
    const first = partitionPoint(lane, (item) => item.latestEnd < start);
    for (let i = first; i < lane.length; i++) {
      const n = lane[i].note;
      if (n.t > end) break;
      if ((n.end ?? n.t) >= start) visit(n);
    }
  }
}

export function noteIdsOnLine(index, time, releases) {
  const ids = [];
  visitVisibleNotes(index, time, time, (note) => {
    if (note.t === time || note.end === time) ids.push(note.id);
    if (note.end === time) releases?.add(note.id);
  });
  return ids;
}

export function scrollDistance(segments, t) {
  if (!segments) return t;
  const i = partitionPoint(segments, (point) => point.t <= t) - 1;
  const point = segments[i];
  return point ? point.sum + (t - point.t) * point.speed : t;
}

export function timeAtDistance(segments, distance) {
  if (!segments) return distance;
  const i = partitionPoint(segments, (point) => point.sum <= distance) - 1;
  const point = segments[i];
  return point ? point.t + (distance - point.sum) / point.speed : distance;
}
