import { clamp, partitionPoint } from './core.js';
import { chartIndex } from './chart-index.js';

// Leave the middle third grabbable even on a short or zoomed-out hold.
export function holdEdge(y, head, release, highlighted = false) {
  const third = (head - release) / 3;
  if (y >= head - Math.min(highlighted ? 13 : 9, third)) return 'start';
  if (y <= release + Math.min(highlighted ? 7 : 6, third)) return 'end';
  return null;
}

// A selection without a pointer anchor can still describe a single joint:
// one hold releases exactly where another starts.
export function sharedHoldTime(members) {
  if (members.length < 2) return null;
  for (const time of [members[0].t, members[0].end]) {
    if (time == null || !members.every((n) => n.t === time || n.end === time)) continue;
    if (members.some((n) => n.end === time) && members.some((n) => n.t === time && n.end != null))
      return time;
  }
  return null;
}

function movingEdges(members, edge, time) {
  const field = new Map();
  for (const n of members) {
    // Prefer the actual row. Only staggered holds fall back to the grabbed side.
    const release = n.end != null && (n.end === time || (n.t !== time && edge === 'end'));
    field.set(n.id, release ? 'end' : 't');
  }
  return field;
}

export function planNoteDrag(project, members, duration, { n, edge }) {
  const anchor = edge === 'end' ? n.end : n.t;
  // A tap on a selected row is another handle for the same endpoints.
  // A hold body always translates the entire selection.
  const rowTap =
    n.end == null &&
    members.some((m) => m.end != null) &&
    members.every((m) => m.t === anchor || m.end === anchor);
  const fields = edge || rowTap ? movingEdges(members, edge, anchor) : null;
  const releases = fields && new Set(members.filter((m) => fields.get(m.id) === 'end').map((m) => m.id));
  return { anchor, releases, preview: createNoteDrag(project, members, duration, { fields }) };
}

// During a resize a tap moves as one point. Only stationary neighbors
// constrain travel, so consecutive selected taps can move past their old times.
function edgeLimits(project, members, field, duration) {
  const { lanes } = chartIndex(project);
  let min = -Infinity,
    max = Infinity;
  for (const n of members) {
    const lane = lanes[n.lane];
    const i = partitionPoint(lane, (item) => item.note.t < n.t);
    const tap = n.end == null;
    if (field.get(n.id) === 't') {
      const prev = lane[i - 1]?.note;
      const fixed = prev && field.get(prev.id) !== (prev.end == null ? 't' : 'end');
      const earliest = fixed ? (prev.end ?? prev.t + 1) : 0;
      min = Math.max(min, earliest - n.t);
      if (!tap) max = Math.min(max, n.end - n.t - 1);
    }
    if (tap || field.get(n.id) === 'end') {
      const next = lane[i + 1]?.note;
      const fixed = next && field.get(next.id) !== 't';
      // Releases may touch the next head. Two heads cannot share a timestamp.
      const latest = fixed ? next.t - (tap ? 1 : 0) : duration;
      max = Math.min(max, latest - (n.end ?? n.t));
      if (!tap) min = Math.max(min, n.t + 1 - n.end);
    }
  }
  return { min, max };
}

// Compute travel limits once per gesture. All previews use the original
// timestamps and one snapped delta, preserving the spacing of the selection.
export function createNoteDrag(project, members, duration, { edge, lineTime, fields } = {}) {
  const last = Math.floor(duration);
  if (fields || edge || lineTime != null) {
    const field = fields ?? movingEdges(members, edge, lineTime ?? sharedHoldTime(members));
    const { min, max } = edgeLimits(project, members, field, last);
    return (delta) => {
      const dt = clamp(delta, min, max);
      if (!dt) return null;
      return members.map((n) => {
        const key = field.get(n.id);
        return { ...n, [key]: n[key] + dt };
      });
    };
  }

  let minTime = -Infinity,
    maxTime = Infinity,
    minLane = -3,
    maxLane = 3;
  for (const n of members) {
    minTime = Math.max(minTime, -n.t);
    maxTime = Math.min(maxTime, last - (n.end ?? n.t));
    minLane = Math.max(minLane, -n.lane);
    maxLane = Math.min(maxLane, 3 - n.lane);
  }
  return (time, lane = 0) => {
    const dt = clamp(time, minTime, maxTime),
      dl = clamp(lane, minLane, maxLane);
    if (!dt && !dl) return null;
    return members.map((n) => ({
      ...n,
      lane: n.lane + dl,
      t: n.t + dt,
      end: n.end == null ? null : n.end + dt,
    }));
  };
}
