import { id } from './core.js';

// Copies retain sample settings and the exact rhythm, including off-grid pickups.
export function patternEdit(notes, pattern, duration, { at, mirror = false } = {}) {
  if (!pattern.length) throw Error('Select a pattern first.');
  const paste = at != null,
    first = pattern.reduce((v, n) => Math.min(v, n.t), Infinity);
  const shift = paste ? Math.round(at) - first : 0;
  const ids = new Set(pattern.map((n) => n.id));
  const rest = paste ? notes : notes.filter((n) => !ids.has(n.id));
  const moved = pattern.map((n) => ({
    ...n,
    id: paste ? id() : n.id,
    lane: mirror ? 3 - n.lane : n.lane,
    t: n.t + shift,
    end: n.end == null ? null : n.end + shift,
  }));
  const result = [...rest, ...moved].sort((a, b) => a.t - b.t || a.lane - b.lane);
  const changes = new Set(moved),
    end = [-1, -1, -1, -1],
    changedEnd = [-1, -1, -1, -1];
  for (const n of result) {
    const edited = changes.has(n);
    if (edited && (n.t < 0 || (n.end ?? n.t) > duration)) throw Error('Pattern would extend past the song.');
    if (n.t < (edited ? end : changedEnd)[n.lane]) throw Error('Pattern would overlap another note.');
    const free = Math.max(n.t + 1, n.end ?? n.t);
    end[n.lane] = Math.max(end[n.lane], free);
    if (edited) changedEnd[n.lane] = free;
  }
  return { notes: result, ids: new Set(moved.map((n) => n.id)) };
}

// Store only the editable chart. Never nest prior versions or duplicate media.
// Group rapid edits together and preserve a checkpoint before each review/restore.
export function checkpoint(project, state, label, now = Date.now()) {
  const versions = (project.revisions ??= []);
  if (!label && versions[0]?.label === 'Autosave' && now - versions[0].date < 45000) return;
  const data = JSON.stringify({ notes: state.notes, points: state.points, bookmarks: state.bookmarks ?? [] });
  if (versions[0]?.data === data && !label) return;
  versions.unshift({ label: label || 'Autosave', date: now, count: state.notes.length, data });
  let size = 0;
  for (let i = 0; i < versions.length; i++) {
    size += versions[i].data.length;
    if (i >= 12 || (i && size > 6000000)) {
      versions.length = i;
      break;
    }
  }
}
export function changedNotes(before, after) {
  const match = new Map(after.map((n) => [n.id, n]));
  return before.filter((n) => {
    const other = match.get(n.id);
    return !other || n.t !== other.t || n.end !== other.end || n.lane !== other.lane;
  });
}
export function loopTime(time, range) {
  if (!range || time < range.b) return time;
  return range.a + ((time - range.a) % (range.b - range.a));
}

// Schedule each audio event once in the unwrapped clock, including the next
// cycle when the scheduling horizon straddles B.
export function loopEvents(range, from, to, visit) {
  const { a, b } = range,
    period = b - a;
  for (let shift = Math.max(0, Math.floor((from - a) / period)) * period; a + shift < to; shift += period)
    visit(Math.max(a, from - shift), Math.min(b, to - shift), shift);
}
