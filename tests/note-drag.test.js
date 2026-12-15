import test from 'node:test';
import assert from 'node:assert/strict';
import { createNoteDrag, holdEdge, planNoteDrag } from '../dist/note-drag.js';

const points = [{ t: 0, beat: 500, meter: 4 }];

test('a drag translates every selected note from its original position with one shared delta', () => {
  const notes = [
    { id: 'a', lane: 1, t: 100, end: 720, sample: 'kick.wav' },
    { id: 'b', lane: 2, t: 100, end: null },
    { id: 'c', lane: 1, t: 900, end: null },
  ];
  const move = createNoteDrag({ notes, points }, notes, 2000);
  assert.deepEqual(move(240, -1), [
    { ...notes[0], lane: 0, t: 340, end: 960 },
    { ...notes[1], lane: 1, t: 340 },
    { ...notes[2], lane: 0, t: 1140 },
  ]);
  assert.deepEqual(
    move(0, 1),
    notes.map((n) => ({ ...n, lane: n.lane + 1 }))
  );
  assert.equal(move(0, 0), null);
  assert.deepEqual(
    notes.map((n) => [n.lane, n.t, n.end]),
    [
      [1, 100, 720],
      [2, 100, null],
      [1, 900, null],
    ]
  );
});

test('the outer lanes and longest hold limit a group drag without compressing the pattern', () => {
  const notes = [
    { id: 'a', lane: 0, t: 200, end: 3990 },
    { id: 'b', lane: 2, t: 700, end: null },
  ];
  const move = createNoteDrag({ notes, points }, notes, 4000.5);
  assert.equal(move(0, -1), null);
  assert.deepEqual(move(900, 3), [
    { ...notes[0], lane: 1, t: 210, end: 4000 },
    { ...notes[1], lane: 3, t: 710 },
  ]);
  assert.deepEqual(move(-900, -1), [
    { ...notes[0], t: 0, end: 3790 },
    { ...notes[1], t: 500 },
  ]);
});

test('both ends of a hold resize while its middle stays draggable at every zoom', () => {
  for (const height of [3, 9, 18, 60, 500]) {
    const head = 550,
      release = head - height;
    assert.equal(holdEdge(head, head, release), 'start');
    assert.equal(holdEdge(release, head, release), 'end');
    assert.equal(holdEdge((head + release) / 2, head, release), null);
  }
  assert.equal(holdEdge(192, 200, 100), 'start');
  assert.equal(holdEdge(104, 200, 100), 'end');
  assert.equal(holdEdge(110, 200, 100), null);
});

test('gold outlines on held notes accept edge clicks without covering the middle', () => {
  assert.equal(holdEdge(187, 200, 100, true), 'start');
  assert.equal(holdEdge(107, 200, 100, true), 'end');
  assert.equal(holdEdge(150, 200, 100, true), null);
  assert.equal(holdEdge(194, 200, 188, true), null);
  assert.equal(holdEdge(187, 200, 100), null);
});

test('taps follow either edge of one or several holds without changing lanes', () => {
  const a = { id: 'a', lane: 1, t: 200, end: 850, sample: 'kick.wav' };
  const b = { id: 'b', lane: 2, t: 450, end: 950 };
  const tap = { id: 'c', lane: 3, t: 520, end: null };
  const notes = [a, b, tap],
    project = { notes, points };
  const starts = createNoteDrag(project, notes, 1400.75, { edge: 'start' });
  const releases = createNoteDrag(project, notes, 1400.75, { edge: 'end' });
  assert.deepEqual(starts(120, 1), [
    { ...a, t: 320 },
    { ...b, t: 570 },
    { ...tap, t: 640 },
  ]);
  assert.deepEqual(releases(-75, -1), [
    { ...a, end: 775 },
    { ...b, end: 875 },
    { ...tap, t: 445 },
  ]);
  assert.deepEqual(starts(-400), [
    { ...a, t: 0 },
    { ...b, t: 250 },
    { ...tap, t: 320 },
  ]);
  assert.deepEqual(releases(600), [
    { ...a, end: 1300 },
    { ...b, end: 1400 },
    { ...tap, t: 970 },
  ]);
  assert.deepEqual(starts(700), [
    { ...a, t: 699 },
    { ...b, t: 949 },
    { ...tap, t: 1019 },
  ]);
  assert.deepEqual(releases(-700), [
    { ...a, end: 351 },
    { ...b, end: 451 },
    { ...tap, t: 21 },
  ]);
  assert.equal(starts(0), null);
  assert.equal(releases(0), null);
  assert.deepEqual(
    notes.map((n) => [n.t, n.end]),
    [
      [200, 850],
      [450, 950],
      [520, null],
    ]
  );
  const pair = createNoteDrag(project, [a, tap], 1400, { edge: 'end' });
  assert.deepEqual(pair(80), [
    { ...a, end: 930 },
    { ...tap, t: 600 },
  ]);
});

test('adjacent selected taps share the limit of the nearest unselected neighbor', () => {
  const hold = { id: 'a', lane: 0, t: 100, end: 900 };
  const taps = [400, 405].map((t) => ({ id: String(t), lane: 1, t, end: null }));
  const members = [hold, ...taps];
  const notes = [...members, { id: 'prev', lane: 1, t: 210, end: 350 }, { id: 'next', lane: 1, t: 540 }];
  const starts = createNoteDrag({ notes, points }, members, 2000, { edge: 'start' });
  const ends = createNoteDrag({ notes, points }, members, 2000, { edge: 'end' });
  assert.deepEqual(
    starts(-100).map((n) => n.t),
    [50, 350, 355]
  );
  assert.deepEqual(
    ends(200).map((n) => [n.t, n.end]),
    [
      [100, 1034],
      [534, null],
      [539, null],
    ]
  );
});

test('a tap can follow a moving release but cannot pass a fixed release in its lane', () => {
  const hold = { id: 'a', lane: 0, t: 200, end: 600 };
  const tap = { id: 'b', lane: 0, t: 610, end: null };
  const notes = [hold, tap],
    project = { notes, points };
  assert.deepEqual(createNoteDrag(project, notes, 1000, { edge: 'start' })(-100), [
    { ...hold, t: 190 },
    { ...tap, t: 600 },
  ]);
  assert.deepEqual(createNoteDrag(project, notes, 1000, { edge: 'end' })(100), [
    { ...hold, end: 700 },
    { ...tap, t: 710 },
  ]);
});

test('moving a highlighted row shifts its taps, starts and releases together', () => {
  const notes = [
    { id: 'a', lane: 1, t: 100, end: 500 },
    { id: 'b', lane: 2, t: 500, end: 750 },
    { id: 'c', lane: 3, t: 500 },
  ];
  const row = createNoteDrag({ notes, points }, notes, 2000, { lineTime: 500 });
  assert.deepEqual(
    row(60).map((n) => [n.t, n.end]),
    [
      [100, 560],
      [560, 750],
      [560, undefined],
    ]
  );
});

test('selected holds respect neighboring notes in every lane, including other selected holds', () => {
  const a = { id: 'a', lane: 1, t: 200, end: 500 };
  const b = { id: 'b', lane: 1, t: 540, end: 700 };
  const c = { id: 'c', lane: 2, t: 300, end: 900 };
  const notes = [a, b, c],
    project = { notes, points };
  assert.deepEqual(
    createNoteDrag(project, notes, 2000, { edge: 'start' })(-100).map((n) => n.t),
    [160, 500, 260]
  );
  assert.deepEqual(
    createNoteDrag(project, notes, 2000, { edge: 'end' })(100).map((n) => n.end),
    [540, 740, 940]
  );
  const neighbors = { points, notes: [...notes, { id: 'd', lane: 2, t: 290 }, { id: 'e', lane: 2, t: 920 }] };
  assert.deepEqual(
    createNoteDrag(neighbors, notes, 2000, { edge: 'start' })(-100).map((n) => n.t),
    [191, 531, 291]
  );
  assert.deepEqual(
    createNoteDrag(neighbors, notes, 2000, { edge: 'end' })(100).map((n) => n.end),
    [520, 720, 920]
  );
});

test('either touching edge or a tap on the row moves the same endpoints on every preview', () => {
  const left = { id: 'a', lane: 0, t: 180, end: 500, sample: 'hit.wav' };
  const right = { id: 'b', lane: 1, t: 500, end: 900 };
  const tap = { id: 'c', lane: 2, t: 500 };
  const notes = [right, tap, left];
  for (const [n, edge] of [
    [left, 'end'],
    [right, 'start'],
    [tap, null],
  ]) {
    const plan = planNoteDrag({ notes, points }, notes, 1200, { n, edge });
    assert.equal(plan.anchor, 500);
    assert.deepEqual(plan.releases, new Set(['a']));
    for (const delta of [120, -40, 10]) {
      const time = 500 + delta;
      assert.deepEqual(plan.preview(delta, 1), [
        { ...right, t: time },
        { ...tap, t: time },
        { ...left, end: time },
      ]);
    }
    assert.equal(plan.preview(0), null);
  }
  const body = planNoteDrag({ notes, points }, notes, 1200, { n: right, edge: null });
  assert.deepEqual(
    body.preview(100).map((n) => [n.t, n.end]),
    [
      [600, 1000],
      [600, null],
      [280, 600],
    ]
  );
  assert.equal(body.releases, null);
  assert.equal(left.end, 500);
  assert.equal(right.t, 500);
});

test('a same-lane handoff slides between the two fixed ends without a gap or overlap', () => {
  const a = { id: 'a', lane: 1, t: 100, end: 450 };
  const b = { id: 'b', lane: 1, t: 450, end: 600 };
  const notes = [a, b];
  for (const edge of ['start', 'end']) {
    const preview = createNoteDrag({ notes, points }, notes, 900, { edge, lineTime: 450 });
    assert.deepEqual(preview(-500), [
      { ...a, end: 101 },
      { ...b, t: 101 },
    ]);
    assert.deepEqual(preview(500), [
      { ...a, end: 599 },
      { ...b, t: 599 },
    ]);
  }
});

test('exact timestamp wins over edge type, and nearby staggered holds keep their original spacing', () => {
  const a = { id: 'a', lane: 0, t: 100, end: 500 };
  const b = { id: 'b', lane: 1, t: 500, end: 950 };
  const c = { id: 'c', lane: 2, t: 350, end: 501 };
  const d = { id: 'd', lane: 3, t: 499, end: 920 };
  const notes = [a, b, c, d];
  const project = { notes, points };
  assert.deepEqual(planNoteDrag(project, notes, 1000, { n: b, edge: 'start' }).preview(25), [
    { ...a, end: 525 },
    { ...b, t: 525 },
    { ...c, t: 375 },
    { ...d, t: 524 },
  ]);
  assert.deepEqual(planNoteDrag(project, notes, 1000, { n: a, edge: 'end' }).preview(-20), [
    { ...a, end: 480 },
    { ...b, t: 480 },
    { ...c, end: 481 },
    { ...d, end: 900 },
  ]);
  const alone = planNoteDrag(project, [b], 1000, { n: b, edge: 'start' });
  assert.deepEqual(alone.preview(20), [{ ...b, t: 520 }]);
});
