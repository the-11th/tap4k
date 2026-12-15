import test from 'node:test';
import assert from 'node:assert/strict';
import { maniaStars, starBand, sectionDifficulty } from '../dist/difficulty.js';
import { bundledSongs } from '../dist/songs.js';

test('base mania rating handles empty charts, individual strain and time decay', () => {
  assert.equal(maniaStars([]), 0);
  assert.equal(maniaStars([{ t: 100, lane: 1 }]), 0);
  const secondObject = [
    { t: 1000, lane: 1 },
    { t: 2000, lane: 1 },
  ];
  // The second object starts a section with 2 points of column strain and 1.3 overall.
  assert.ok(Math.abs(maniaStars(secondObject) - 0.018 * 3.3) < 1e-12);
  assert.equal(maniaStars(secondObject.toReversed()), maniaStars(secondObject));
});

test('base mania rating responds to jacks, patterns, hold overlaps and density', () => {
  const stream = Array.from({ length: 120 }, (_, i) => ({ t: 100 + i * 150, lane: i % 4 }));
  const jacks = stream.map((n) => ({ ...n, lane: 0 }));
  const dense = stream.map((n) => ({ ...n, t: n.t / 2 }));
  const holds = stream.map((n, i) => (i % 4 === 0 ? { ...n, end: n.t + 410 } : n));
  assert.ok(maniaStars(jacks) > maniaStars(stream));
  assert.ok(maniaStars(dense) > maniaStars(stream));
  assert.ok(maniaStars(holds) > maniaStars(stream));
  assert.ok(bundledSongs.get('afterburn').stars > bundledSongs.get('tidal-glass').stars);
});

test('three-second difficulty bins preserve silence and count held sections and chords', () => {
  const notes = [
    { t: 3000, lane: 0 },
    { t: 3000, lane: 2 },
    { t: 6200, end: 9300, lane: 1 },
  ];
  const levels = sectionDifficulty(notes, 15000);
  assert.equal(levels.length, 5);
  assert.equal(levels[0], 0);
  assert.equal(levels[1], 2 / 3);
  assert.ok(levels[2] > levels[3] && levels[3] > 0);
  assert.equal(levels[4], 0);
});

test('star colors follow the displayed rating through all seven bands', () => {
  for (let i = 0; i < 7; i++) {
    assert.equal(starBand(i), i);
    assert.equal(starBand(i + 0.99), i);
  }
  assert.equal(starBand(1.996), 2);
  assert.equal(starBand(8.27), 6);
});
