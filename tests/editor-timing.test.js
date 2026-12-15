import test from 'node:test';
import assert from 'node:assert/strict';
import { analyze } from '../dist/analysis.js';
import { recordingDivision, snap } from '../dist/core.js';
import {
  alignEndpoints,
  alignmentSuggestions,
  alignNotes,
  moveToBeatLine,
  quantizeNotes,
  shiftSection,
} from '../dist/section-edit.js';

const points = [
  { t: 0, beat: 500, meter: 4 },
  { t: 2000, beat: 250, meter: 4 },
];
test('captured rhythm resolves jitter on repeating subdivisions and allows deliberate faster notes', () => {
  const hint = recordingDivision(515, points, [1, 137, 244, 382]);
  assert.equal(hint, 4);
  assert.equal(snap(515, points, 'smart', 5000, hint), 500);
  assert.equal(snap(531, points, 'smart', 5000, hint), 531);
  assert.equal(recordingDivision(2130, points, [1500, 1625, 1750, 1990]), 0);
  const triplet = recordingDivision(680, points, [10, 176, 345, 509]);
  assert.equal(triplet, 3);
  assert.equal(snap(680, points, 'smart', 5000, triplet), 667);
  assert.equal(snap(994, [points[0], { t: 996, beat: 350 }], 4), 996);
});

test('section moves transpose chords and hold tails in beat time across a tempo change', () => {
  const notes = [
    { id: 'a', t: 1500, end: 2125, lane: 0 },
    { id: 'b', t: 1500, lane: 1 },
    { id: 'c', t: 1750, lane: 3 },
  ];
  const ids = new Set(notes.map((n) => n.id));
  const moved = shiftSection(notes, ids, points, 5000, { beats: 1 });
  assert.deepEqual(
    moved.map((n) => [n.t, n.end]),
    [
      [2000, 2375],
      [2000, null],
      [2125, null],
    ]
  );
  assert.deepEqual(
    shiftSection(notes, ids, points, 5000, { target: 2500 }).map((n) => n.t),
    [2500, 2500, 2625]
  );
  assert.throws(
    () => shiftSection([...notes, { id: 'x', t: 2100, lane: 0 }], ids, points, 5000, { beats: 1 }),
    /overlap/
  );
  assert.throws(() => shiftSection(notes, ids, points, 2150, { beats: 1 }), /range/);
  assert.equal(notes[0].end, 2125);
});

test('alignment uses the exact target head and keeps hold duration and hitsound metadata', () => {
  const hold = { id: 'a', lane: 0, t: 1500, end: 2125, sample: 'clap.wav' };
  const tap = { id: 'b', lane: 1, t: 2100, end: null };
  const target = { id: 'c', lane: 2, t: 2037, end: 2400 };
  const notes = [hold, tap, target];
  for (const selected of [new Set(['a', 'b']), new Set(['a', 'b', 'c'])]) {
    const aligned = alignNotes(notes, selected, target, 5000);
    assert.deepEqual(aligned, [{ ...hold, t: 2037, end: 2662 }, { ...tap, t: 2037 }, target]);
    assert.equal(aligned[2], target);
    assert.equal(alignNotes(aligned, selected, target, 5000), aligned);
  }
  assert.equal(hold.t, 1500);
});

test('alignment rejects lane conflicts and hold overruns without changing the chart', () => {
  const hold = { id: 'a', lane: 0, t: 400, end: 900 };
  const target = { id: 'b', lane: 1, t: 1300 };
  const other = { id: 'c', lane: 0, t: 1600 };
  const notes = [hold, target, other];
  assert.throws(() => alignNotes(notes, new Set(['a', 'c']), target, 3000), /one note per lane/);
  assert.throws(() => alignNotes(notes, new Set(['a']), other, 3000), /overlap/);
  assert.throws(() => alignNotes(notes, new Set(['a']), target, 3000), /overlap/);
  assert.throws(() => alignNotes(notes, new Set(['a']), target, 1700), /past the end/);
  assert.equal(hold.t, 400);
  assert.equal(hold.end, 900);
});

test('grid alignment applies straight and tuplet grids relative to each tempo point', () => {
  const timing = [
    { t: 100, beat: 600 },
    { t: 1910, beat: 300 },
  ];
  const notes = [
    { id: 'a', lane: 0, t: 337, end: 500 },
    { id: 'b', lane: 1, t: 2030 },
  ];
  for (const [divisor, first, second] of [
    [0.25, 100, 1910],
    [0.5, 100, 1910],
    [1, 100, 1910],
    [2, 400, 2060],
    [3, 300, 2010],
    [4, 400, 2060],
    [5, 340, 2030],
    [6, 300, 2010],
    [8, 325, 2023],
    [12, 350, 2035],
    [16, 325, 2023],
  ]) {
    const aligned = quantizeNotes(notes, null, timing, divisor, 5000);
    assert.deepEqual(
      aligned.map((n) => n.t),
      [first, second]
    );
    assert.equal(aligned[0].end, first + 163);
  }
  const selected = quantizeNotes(notes, new Set(['b']), timing, 2, 5000);
  assert.equal(selected[0], notes[0]);
  assert.equal(selected[1].t, 2060);
});

test('grid alignment respects tempo boundaries, the last playable grid line, and lane conflicts', () => {
  const notes = [
    { id: 'a', lane: 0, t: 1890 },
    { id: 'b', lane: 1, t: 2860 },
  ];
  const timing = [
    { t: 100, beat: 600 },
    { t: 1910, beat: 500 },
  ];
  assert.deepEqual(
    quantizeNotes(notes, null, timing, 0.5, 2900).map((n) => n.t),
    [1910, 1910]
  );
  assert.throws(
    () =>
      quantizeNotes(
        [
          { ...notes[0], t: 1930 },
          { ...notes[1], lane: 0, t: 2000 },
        ],
        null,
        timing,
        1,
        5000
      ),
    /overlap/
  );
  assert.throws(() => quantizeNotes([{ ...notes[1], end: 2900 }], null, timing, 1, 2920), /past the end/);
});

test('tempo and phase survive inverted stereo and a much quieter second tempo section', () => {
  const sr = 8000,
    left = new Float32Array(30 * sr);
  let at = 173.5;
  const switchAt = at + 24 * 500;
  for (let i = 0; i < 60; i++) {
    const start = Math.round((at * sr) / 1000);
    for (let j = 0; j < 220; j++)
      left[start + j] = (i < 24 ? 0.8 : 0.026) * Math.exp(-j / 40) * Math.sin(j * 0.5);
    at += i < 24 ? 500 : 400;
  }
  const result = analyze([left, left.map((sample) => -sample)], sr);
  assert.equal(result.points.length, 2);
  assert.ok(Math.abs(result.points[0].t - 173.5) < 6);
  assert.ok(Math.abs(60000 / result.points[1].beat - 150) < 0.4);
  assert.ok(Math.abs(result.points[1].t - switchAt) < 42, JSON.stringify(result.points));
});

test('chord suggestions use the local tempo, distinct lanes and a bounded total spread', () => {
  const note = (t, lane, end = null) => ({ t, lane, end, id: t + '-' + lane });
  const notes = [
    note(600, 0),
    note(613, 1, 1100),
    note(620, 2),
    note(638, 3),
    note(900, 2),
    note(900, 3),
    note(1300, 0),
    note(1310, 0),
    note(1315, 1),
    note(1995, 1),
    note(2002, 2),
    note(2500, 1),
    note(2515, 2),
  ];
  const suggested = alignmentSuggestions({ notes, points }, 3500);
  assert.equal(suggested.length, 1);
  const [{ group, anchors, target, spread }] = suggested;
  assert.deepEqual(new Set(anchors.map((n) => n.t)), new Set([600, 613, 620]));
  assert.deepEqual(
    group.map((n) => n.t),
    [600, 613, 620]
  );
  assert.equal(target.t, 613);
  assert.equal(spread, 20);
  assert.equal(
    alignNotes(notes, new Set(group.map((n) => n.id)), target, 3500).find((n) => n.lane === 1).end,
    1100
  );
});

test('mixed release and start anchors keep the lane free and respect the chart end', () => {
  const notes = [
    { id: 'h', lane: 0, t: 0, end: 1005 },
    { id: 'a', lane: 0, t: 1010, end: 1500 },
    { id: 'b', lane: 1, t: 1000, end: 1500 },
  ];
  const [short] = alignmentSuggestions({ notes, points }, 1500);
  assert.deepEqual(
    short.anchors.map((n) => n.t),
    [1000]
  );
  const aligned = alignEndpoints(notes, short.group, 1000);
  assert.deepEqual(
    aligned.map((n) => [n.t, n.end]),
    [
      [0, 1000],
      [1000, 1490],
      [1000, 1500],
    ]
  );
  const [longer] = alignmentSuggestions({ notes, points }, 1600);
  assert.deepEqual(
    longer.anchors.map((n) => n.t),
    [1005, 1000, 1010]
  );
});

test('held releases align with single notes at the user-selected tolerance', () => {
  const notes = [
    { id: 'a', lane: 0, t: 0, end: 510 },
    { id: 'b', lane: 1, t: 140, end: 520 },
    { id: 'c', lane: 2, t: 500 },
  ];
  const project = { notes, points };
  assert.equal(alignmentSuggestions(project, 2000, 9).length, 0);
  const [match] = alignmentSuggestions(project, 2000, 20);
  assert.deepEqual(
    match.anchors.map((n) => n.t),
    [510, 500, 520]
  );
  assert.deepEqual(
    alignEndpoints(notes, match.group, 520).map((n) => [n.t, n.end]),
    [
      [0, 520],
      [140, 520],
      [520, undefined],
    ]
  );
});

test('audio accent cycles distinguish triple and quadruple meter and leave flat pulses uncertain', () => {
  for (const meter of [3, 4, 5, 7, 0]) {
    const sr = 8000,
      samples = new Float32Array(32 * sr);
    for (let i = 0; i < 64; i++) {
      const start = i * 4000,
        level = meter && i % meter === 0 ? 0.95 : 0.22;
      for (let j = 0; j < 200; j++) samples[start + j] = level * Math.sin(j * 0.34) * Math.exp(-j / 40);
    }
    const result = analyze(samples, sr);
    assert.ok(Math.abs(result.bpm - 120) < 1);
    assert.equal(result.points[0].meter, meter || 4);
    assert.equal(result.points[0].meterDetected, Boolean(meter));
  }
});

test('multiband pulse detection resolves a 102 BPM drum beat under syncopated triplets', () => {
  const rate = 8000,
    samples = new Float32Array(57 * rate);
  let seed = 22;
  const random = () => (seed = (1664525 * seed + 1013904223) >>> 0) / 2 ** 32;
  function attack(time, length, level, frequency, noise = false) {
    const start = Math.round(time * rate);
    for (let j = 0; j < length && start + j < samples.length; j++) {
      const tone = noise ? 2 * random() - 1 : Math.sin((j * frequency * 2 * Math.PI) / rate);
      samples[start + j] += level * Math.exp((-5 * j) / length) * tone;
    }
  }
  const beat = 60 / 102,
    phase = 0.173;
  for (let i = 0; phase + i * beat < 57; i++) {
    const t = phase + i * beat;
    attack(t, 900, 0.16, 62);
    attack(t, 500, 0.15, 3000, true);
    attack(t + beat / 2, 270, 0.07, 3100, true);
  }
  for (let i = 0; i * beat < 57; i++)
    for (const offset of [1 / 3, 2 / 3])
      if (random() < 0.84)
        attack(phase + (i + offset) * beat, 1300, 0.6 * (0.2 + 0.3 * random()), 350 + random() * 600);
  const result = analyze(samples, rate);
  assert.equal(result.points.length, 1);
  assert.ok(Math.abs(result.bpm - 102) < 0.1);
  assert.ok(Math.abs(result.offset - 173) < 10);
});

test('beat-line shortcuts anchor the earliest selected start and translate the entire group', () => {
  const notes = [
    { id: 'other', t: 50, lane: 0 },
    { id: 'later', t: 2300, end: 2430, lane: 1 },
    { id: 'first', t: 1870, end: 2050, lane: 2 },
    { id: 'chord', t: 1870, lane: 3 },
  ];
  const ids = new Set(['later', 'first', 'chord']);
  const timing = [
    { t: 100, beat: 500 },
    { t: 2000, beat: 250 },
  ];
  for (const [line, t] of [
    [1, 1600],
    [2, 1725],
    [3, 1850],
    [4, 1975],
    [5, 2000],
  ]) {
    const moved = moveToBeatLine(notes, ids, timing, 4, line, 4000);
    assert.equal(
      moved.find((n) => n.id === 'other'),
      notes[0]
    );
    for (const n of notes.slice(1)) {
      const updated = moved.find((item) => item.id === n.id);
      assert.deepEqual(
        updated,
        n.end == null ? { ...n, t: n.t + t - 1870 } : { ...n, t: n.t + t - 1870, end: n.end + t - 1870 }
      );
    }
  }
});

test('beat-line shortcuts follow fractional tempo, triplets and rounded numbered lines', () => {
  const t = [
    { t: 100, beat: 500.2 },
    { t: 2102, beat: 310 },
  ];
  const ids = new Set(['n']),
    notes = [{ id: 'n', t: 600, lane: 0 }];
  assert.equal(moveToBeatLine(notes, ids, t, 3, 1, 5000), notes);
  assert.equal(moveToBeatLine(notes, ids, t, 3, 3, 5000)[0].t, 934);
  assert.throws(() => moveToBeatLine(notes, ids, t, 3, 4, 5000), /3 grid lines/);
  assert.equal(moveToBeatLine([{ ...notes[0], t: 2210 }], ids, t, 8, 2, 5000)[0].t, 2141);
});

test('invalid beat-line moves leave the selection intact', () => {
  const t = [
    { t: 100, beat: 500 },
    { t: 800, beat: 250 },
  ];
  const n = { id: 'a', t: 625, end: 900, lane: 0 },
    ids = new Set(['a']);
  assert.throws(() => moveToBeatLine([n], ids, t, 4, 3, 2000), /section/);
  assert.throws(() => moveToBeatLine([n], ids, t, 4, 2, 950), /end of the song/);
  assert.throws(() => moveToBeatLine([n, { id: 'b', t: 925, lane: 0 }], ids, t, 4, 2, 2000), /overlap/);
  assert.throws(() => moveToBeatLine([n], ids, t, 4, 5, 1000), /end of the song/);
  assert.throws(() => moveToBeatLine([n, { id: 'b', t: 800, lane: 0 }], ids, t, 4, 5, 2000), /overlap/);
  assert.throws(() => moveToBeatLine([{ ...n, t: 50 }], ids, t, 4, 1, 1000), /section/);
  assert.equal(n.t, 625);
});

test('5 always advances to the next beat start regardless of the snap divisor', () => {
  const points = [
    { t: 100, beat: 500.2 },
    { t: 880.25, beat: 300.5 },
  ];
  const selected = new Set(['n']);
  for (const divisor of [1, 3, 4, 8]) {
    let notes = [{ id: 'n', lane: 0, t: 599 }];
    for (const target of [600, 880, 1181, 1481]) {
      notes = moveToBeatLine(notes, selected, points, divisor, 5, 2000);
      assert.equal(notes[0].t, target);
    }
  }
});

test('either highlighted release or the nearby tap can anchor a three-note alignment', () => {
  const holds = [
    { id: 'a', lane: 0, t: 200, end: 500 },
    { id: 'b', lane: 2, t: 280, end: 500 },
  ];
  const notes = [...holds, { id: 'c', lane: 1, t: 514, end: null }];
  const [suggestion] = alignmentSuggestions({ notes, points }, 5000, 20);
  assert.equal(suggestion.anchors.length, 3);
  for (const anchor of suggestion.anchors) {
    const aligned = alignEndpoints(notes, suggestion.group, anchor.t);
    assert.deepEqual(
      aligned.map((n) => [n.t, n.end]),
      [
        [200, anchor.t],
        [280, anchor.t],
        [anchor.t, null],
      ]
    );
  }
});

test('row shortcuts and manual alignment keep opposite hold ends fixed across a handoff', () => {
  const notes = [
    { id: 'a', lane: 0, t: 100, end: 520 },
    { id: 'b', lane: 0, t: 520, end: 1400 },
    { id: 'c', lane: 2, t: 520 },
  ];
  const ids = new Set(notes.map((n) => n.id));
  for (const [time, result] of [
    [500, quantizeNotes(notes, ids, points, 4, 2000)],
    [625, moveToBeatLine(notes, ids, points, 4, 2, 2000)],
    [1020, shiftSection(notes, ids, points, 2000, { beats: 1 })],
    [450, shiftSection(notes, ids, points, 2000, { target: 450 })],
    [560, alignNotes(notes, ids, { t: 560 }, 2000)],
  ]) {
    assert.deepEqual(
      result.map((n) => [n.t, n.end]),
      [
        [100, time],
        [time, 1400],
        [time, undefined],
      ]
    );
  }
  assert.throws(() => alignNotes(notes, ids, { t: 1400 }, 2000), /after/);
  assert.throws(() => alignNotes(notes, ids, { t: 100 }, 2000), /after/);
});

test('aligning a joined release and start to a nearby note leaves the outside ends untouched', () => {
  const notes = [
    { id: 'a', lane: 0, t: 100, end: 520 },
    { id: 'b', lane: 1, t: 520, end: 900 },
    { id: 'c', lane: 2, t: 531 },
  ];
  const [plan] = alignmentSuggestions({ notes, points }, 1500, 20);
  const moved = alignEndpoints(notes, plan.group, 531);
  assert.deepEqual(
    moved.map((n) => [n.t, n.end]),
    [
      [100, 531],
      [531, 900],
      [531, undefined],
    ]
  );
});
