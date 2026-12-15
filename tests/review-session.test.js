import test from 'node:test';
import assert from 'node:assert/strict';
import { reviewSession } from '../dist/review-session.js';
import { planReview } from '../dist/beatmap-review.js';

function fixture() {
  const project = {
    libraryKey: 'copy',
    points: [{ t: 0, beat: 500, meter: 4 }],
    notes: [
      { id: 'a', lane: 1, t: 480, end: 1010, sound: 2 },
      { id: 'b', lane: 2, t: 1010, end: null },
    ],
  };
  const old = structuredClone(project);
  const db = new Map([
    ['copy', old],
    ['original', { ...old, libraryKey: 'original' }],
  ]);
  const reports = [];
  const session = reviewSession({
    project,
    current: () => true,
    replace: (notes) => {
      project.notes = notes;
    },
    undo: () => {
      project.notes = structuredClone(old.notes);
    },
    save: async () => db.set(project.libraryKey, structuredClone(project)),
    restore: async (key) => ({ chart: { p: db.get(key) } }),
    report: (ids, error) => reports.push(error ?? [...ids]),
  });
  return { project, old, db, reports, session };
}

test('review commits a detached copy of exactly the approved endpoints to the active difficulty', async () => {
  const { project, old, db, reports, session } = fixture();
  const plan = planReview(project.notes, [
    { action: 'start', at: 500, source: 'a' },
    { action: 'line', at: 1000, old: 1010, members: ['a', 'b'] },
  ]);
  session.apply(plan.notes);
  plan.notes[0].lane = 0;
  await session.save();
  session.onClose();
  assert.deepEqual(reports, [['a', 'b']]);
  assert.deepEqual(db.get('copy').notes, [
    { id: 'a', lane: 1, t: 500, end: 1000, sound: 2 },
    { id: 'b', lane: 2, t: 1000, end: null },
  ]);
  assert.deepEqual(db.get('original').notes, old.notes);
  assert.deepEqual(project, db.get('copy'));
});
test('readback mismatch cannot produce a saved confirmation', async () => {
  const { project, old, db, reports, session } = fixture();
  session.apply([...project.notes, { id: 'c', lane: 3, t: 500, end: null }]);
  const pending = session.save();
  db.set('copy', old);
  await assert.rejects(pending, /verify/);
  session.onClose();
  assert.match(reports[0], /verify/);
  assert.equal(project.notes.length, 3);
});
test('rejects stale data and changed difficulties, tolerates rebuilt indices', async () => {
  const { project, old, session } = fixture();
  const edited = [...project.notes, { id: 'c', lane: 3, t: 500, end: null }];
  project.notes[0].t++;
  assert.throws(() => session.apply(edited), /changed/);
  project.notes = structuredClone(old.notes);
  project.libraryKey = 'other';
  assert.throws(() => session.apply(edited), /changed/);
  project.libraryKey = 'copy';
  session.apply(edited);
  await session.save();
  session.undoEdit();
  await session.save();
  assert.deepEqual(project, old);
});
