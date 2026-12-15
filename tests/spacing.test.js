import test from 'node:test';
import assert from 'node:assert/strict';
import { spacingSuggestions } from '../dist/spacing.js';

const points = [{ t: 100, beat: 500, meter: 4 }];
const chart = (times) => ({ points, notes: times.map((t, i) => ({ id: 'n' + i, t, lane: i % 4 })) });
const suggest = (p) => spacingSuggestions(p, 10000, 20);

test('a three-onset stream snaps its first note and preserves chord, samples and held duration', () => {
  const p = chart([109, 231, 346]);
  p.notes[0].end = 260;
  p.notes.push({ id: 'chord', t: 231, lane: 3, sample: 'clap.wav' });
  const [run] = suggest(p);
  assert.equal(run.label, '1/4 beat');
  assert.deepEqual(
    run.moves.map((n) => n.t),
    [100, 225, 225, 350]
  );
  assert.equal(run.moves[0].end, 251);
  assert.equal(run.moves[2].sample, 'clap.wav');
  assert.deepEqual(suggest({ ...p, notes: run.moves }), []);
  assert.equal(p.notes[0].t, 109);
});
test('triplets use absolute rounded grid times and respect a new timing point', () => {
  const p = chart([103, 262, 439, 598, 769, 903, 1044, 1183]);
  p.points = [points[0], { t: 900, beat: 420, meter: 4 }];
  const runs = suggest(p);
  assert.deepEqual(
    runs.map((r) => r.label),
    ['1/3 beat', '1/3 beat']
  );
  assert.deepEqual(
    runs.map((r) => r.moves.map((n) => n.t)),
    [
      [100, 267, 433, 600, 767],
      [900, 1040, 1180],
    ]
  );
});
test('fewer than three onsets, unvaried grid notes, unrelated intervals and unsafe holds are skipped', () => {
  for (const times of [
    [103, 230],
    [101, 101, 233],
    [100, 225, 350],
    [100, 230, 755],
  ])
    assert.deepEqual(suggest(chart(times)), []);
  const p = chart([104, 232, 354]);
  p.notes[1].lane = 0;
  p.notes[0].end = 231;
  assert.deepEqual(suggest(p), []);
  assert.deepEqual(spacingSuggestions(chart([104, 232, 354]), 348, 20), []);
});
test('an unmetered run keeps its first note and evenly redistributes the remaining notes', () => {
  const p = chart([210, 641, 1050, 1481, 1906]);
  const [r] = suggest(p);
  assert.equal(r.label, '424 ms');
  assert.deepEqual(
    r.moves.map((n) => n.t),
    [210, 634, 1058, 1482, 1906]
  );
  assert.deepEqual(suggest({ ...p, notes: r.moves }), []);
});

test('a dotted run retains its offbeat entry and stops before a rest', () => {
  const [r] = suggest(chart([238, 594, 985, 1343, 8200]));
  assert.equal(r.label, '3/4 beat');
  assert.deepEqual(
    r.moves.map((n) => n.t),
    [225, 600, 975, 1350]
  );
});
test('the tolerance controls how much playing variance a run can contain', () => {
  const p = chart([600, 739, 849]);
  assert.deepEqual(spacingSuggestions(p, 4000, 2), []);
  const [r] = spacingSuggestions(p, 4000, 20);
  assert.deepEqual(
    r.moves.map((n) => n.t),
    [600, 725, 850]
  );
});

test('each consecutive row gap must fit the inclusive tolerance, regardless of chord size', () => {
  const p = chart([]);
  // Intervals of 115 and 135 ms straddle the 125 ms sixteenth-note grid.
  for (const [t, count] of [
    [100, 2],
    [215, 3],
    [350, 4],
  ]) {
    for (let lane = 0; lane < count; lane++) p.notes.push({ id: t + '-' + lane, t, lane });
  }
  assert.deepEqual(spacingSuggestions(p, 4000, 9), []);
  const [r] = spacingSuggestions(p, 4000, 10);
  assert.equal(r.step, 125);
  assert.deepEqual(
    r.moves.map((n) => n.t),
    [100, 100, 225, 225, 225, 350, 350, 350, 350]
  );
});

test('consistent interval errors may accumulate beyond the per-gap tolerance', () => {
  const times = [100, 235, 370, 505, 640, 755, 870, 985, 1100];
  const [r] = spacingSuggestions(chart(times), 4000, 10);
  assert.equal(r.step, 125);
  assert.equal(r.moves.length, times.length);
  assert.ok(r.moves.every((n, i) => !i || n.t - r.moves[i - 1].t === 125));
});
