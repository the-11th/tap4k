import test from 'node:test';
import assert from 'node:assert/strict';
import { patternEdit, loopEvents, loopTime, checkpoint, changedNotes } from '../dist/editing.js';
import { quantizeChart, quantizeNotes, alignmentSuggestions } from '../dist/section-edit.js';
import { reviewContext, parseReview } from '../dist/beatmap-review.js';
import { spacingSuggestions } from '../dist/spacing.js';
import { StudioAudio } from '../dist/audio.js';
import { trimProject } from '../dist/audio-trim.js';

const points = [{ t: 0, beat: 500, meter: 4 }];
const notes = [
  { id: 'a', t: 510, lane: 0, end: 813, locked: true, sound: 4 },
  { id: 'b', t: 507, lane: 1, end: null },
];

test('snap, spacing and chord align preserve locked vocal timing including releases', () => {
  const p = { points, notes };
  assert.deepEqual(
    quantizeChart(notes, points, 4, 1500).find((n) => n.id === 'a'),
    notes[0]
  );
  assert.equal(quantizeNotes(notes, new Set(['a']), points, 4, 1500), notes);
  const suggestions = alignmentSuggestions(p, 1500, 15);
  assert.deepEqual(
    suggestions[0].anchors.map((n) => n.t),
    [510]
  );
  const run = [500, 641, 750].map((t, lane) => ({ id: String(lane), t, lane }));
  assert.ok(spacingSuggestions({ points, notes: run }, 1500, 20).length);
  assert.equal(
    spacingSuggestions({ points, notes: run.map((n) => ({ ...n, locked: true })) }, 1500, 20).length,
    0
  );
});
test('review cannot move a locked note alone or along with its chord', () => {
  const project = { points, notes: [notes[0], { ...notes[1], t: 510 }] };
  const context = reviewContext(project, 0, 1000, 1500, 0, 1000, []);
  const suggestions = ['line', 'start', 'move', 'release'].map((action) => ({
    action,
    note: action === 'line' ? 1 : 0,
    at: action === 'release' ? 750 : 500,
    basis: 'beat',
    reason: 'Grid',
  }));
  assert.deepEqual(context.locked, [0]);
  assert.equal(parseReview(JSON.stringify({ summary: 'Try', suggestions }), context, project).discarded, 4);
});
test('paste mirrors all lanes, preserves holds and samples, and rejects overlap atomically', () => {
  const pasted = patternEdit(notes, notes, 2000, { at: 1100, mirror: true });
  const n = pasted.notes.find((n) => n.lane === 3);
  assert.deepEqual([n.t, n.end, n.sound, n.locked], [1103, 1406, 4, true]);
  assert.notEqual(n.id, 'a');
  assert.equal(pasted.ids.size, 2);
  assert.throws(() => patternEdit(notes, notes, 2000, { at: 512 }), /overlap/);
  assert.throws(() => patternEdit(notes, notes, 2000, { at: 1900 }), /extend/);
  const mirrored = patternEdit(notes, notes, 2000, { mirror: true });
  assert.equal(mirrored.notes.find((n) => n.id === 'a').lane, 3);
  assert.equal(changedNotes(notes, mirrored.notes).length, 2);
  assert.equal(notes[0].lane, 0);
});
test('checkpoints preserve timing, bookmarks and note metadata with bounded storage', () => {
  const p = { points, notes: structuredClone(notes), bookmarks: [{ t: 650, name: 'Verse' }], version: '4K' };
  checkpoint(p, p, null, 0);
  p.notes[0].t = 502;
  checkpoint(p, p, null, 2000);
  assert.equal(p.revisions.length, 1);
  const initial = JSON.parse(p.revisions[0].data);
  assert.equal(initial.notes[0].t, 510);
  assert.deepEqual(initial.bookmarks, p.bookmarks);
  for (let i = 0; i < 20; i++) checkpoint(p, p, 'Save ' + i);
  assert.equal(p.revisions.length, 12);
  assert.ok(!('revisions' in JSON.parse(p.revisions[0].data)));
  const cut = trimProject(p, 200, 1000);
  assert.equal(cut.revisions, undefined);
  assert.deepEqual(cut.bookmarks, [{ t: 450, name: 'Verse' }]);
});
test('loop lookahead crosses boundaries without dropping or duplicating hits', () => {
  const range = { a: 1010, b: 1230 },
    events = [];
  for (let t = 1010; t < 2000; t += 55)
    loopEvents(range, t, t + 55, (a, b, shift) => {
      for (const time of [1010, 1220, 1230]) if (time >= a && time < b) events.push(time + shift);
    });
  assert.deepEqual(events, [1010, 1220, 1230, 1440, 1450, 1660, 1670, 1880, 1890]);
  assert.equal(loopTime(1230, range), 1010);
  assert.equal(loopTime(1230 + 220 * 15000 + 3, range), 1013);
});
test('playback uses an actual audio loop at the editor rate independently of gameplay offset, reset for unlooped plays', () => {
  const calls = [];
  const ctx = {
    currentTime: 5,
    createBufferSource: () => ({
      playbackRate: {},
      connect() {},
      start(...args) {
        calls.push(args);
      },
      stop() {},
      disconnect() {},
    }),
  };
  const mixer = Object.assign(Object.create(StudioAudio.prototype), {
    ctx,
    samples: new Set(),
    universalOffset: 40,
  });
  mixer.startEditor({ duration: 45 }, 1000, 0.5, { repeat: { a: 1000, b: 2000 } });
  assert.deepEqual([mixer.source.loopStart, mixer.source.loopEnd, mixer.source.loop], [1, 2, true]);
  assert.deepEqual(calls[0], [5.02, 1]);
  mixer.outputTime = () => 7.52;
  assert.ok(Math.abs(mixer.now() - 1250) < 1e-7);
  mixer.startEditor({ duration: 45 }, 1000, 1);
  assert.ok(!mixer.source.loop);
  assert.equal(mixer.repeat, null);
});
