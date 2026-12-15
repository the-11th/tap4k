import assert from 'node:assert/strict';
import test from 'node:test';
import { reviewContext, parseReview, planReview } from '../dist/beatmap-review.js';
import { phraseMap } from '../dist/review-music.js';
import { playability, reviewBrief } from '../dist/review-quality.js';

function fixture(mode, rows, attacks = [], cues = [], focus = '') {
  const project = {
    points: [{ t: 0, beat: 500, meter: 4 }],
    notes: rows.map(([lane, t, end = null, locked = false], i) => ({ lane, t, end, id: String(i), locked })),
  };
  const ctx = reviewContext(
    project,
    0,
    3000,
    3000,
    0,
    3000,
    attacks.map((t) => [t, 100]),
    cues
  );
  const inspect = () => ({
    ...reviewBrief(mode, focus),
    playability: playability(project.notes, ctx.from, ctx.to),
  });
  const stage = (suggestions = []) => {
    const report = parseReview(
      JSON.stringify({ summary: 'Preview', suggestions }),
      { ...ctx, mode },
      project
    );
    const plan = planReview(project.notes, report.suggestions);
    return {
      ...plan,
      discarded: report.discarded,
      proposedPlayability: playability(plan.notes, ctx.from, ctx.to),
    };
  };
  return { inspect, stage, project };
}
const move = (note, at) => ({ action: 'move', note, at, basis: 'beat', reason: 'Onset' });
const lane = (note, lane) => ({ action: 'lane', note, lane, basis: 'pattern', reason: 'Alternate hands' });

test('optional focus preserves all standard checks and evidence in every mode', () => {
  for (const mode of ['full', 'timing', 'patterns', 'alignment']) {
    const args = [
      mode,
      [
        [0, 504],
        [1, 750],
        [2, 753],
      ],
      [500, 750],
      [],
    ];
    const base = fixture(...args).inspect();
    const focus = 'Only check the chorus chords';
    const extra = fixture(...args, focus).inspect();
    assert.match(extra.task, /cannot replace or narrow/);
    assert.deepEqual(extra, { ...base, focus });
  }
});

test('review adds mode-specific guidance and compares the proposed hand load without editing the chart', () => {
  const f = fixture('full', [
    [0, 500],
    [2, 520],
    [1, 760, 1000],
    [1, 1015],
    [3, 1200, 1226],
  ]);
  const before = f.inspect();
  assert.match(before.qualityChecks.join(' '), /vocal consonants/);
  assert.match(before.qualityChecks.join(' '), /minijacks/);
  assert.doesNotMatch(fixture('alignment', []).inspect().qualityChecks.join(' '), /minijacks/);
  assert.deepEqual(before.playability, {
    leftStarts: 3,
    rightStarts: 2,
    peakStartsIn1s: 5,
    peakAt: 500,
    warningCount: 2,
    warnings: [
      { kind: 'release to repress', at: 1015, lane: 'F', ms: 15 },
      { kind: 'short hold', at: 1200, lane: 'K', ms: 26 },
    ],
  });
  const proposed = f.stage([lane(1, 0)]).proposedPlayability;
  assert.equal(proposed.leftStarts, 4);
  assert.equal(proposed.warningCount, 3);
  assert.deepEqual(proposed.warnings[0], { kind: 'rapid repeat', at: 520, lane: 'D', ms: 20 });
  assert.deepEqual(f.inspect().playability, before.playability);
  assert.equal(f.stage([]).proposedPlayability.warningCount, 2);
});

test('playability checks passage boundaries and honors exact minimum gaps', () => {
  const notes = [
    { lane: 0, t: 100, end: 489 },
    { lane: 0, t: 500 },
    { lane: 0, t: 535 },
    { lane: 1, t: 600, end: 628 },
    { lane: 1, t: 652 },
    { lane: 2, t: 985 },
    { lane: 2, t: 1010 },
    { lane: 2, t: 1020 },
  ];
  const stats = playability(notes, 500, 1000);
  assert.deepEqual(
    stats.warnings.map((w) => w.ms),
    [11, 25]
  );
  assert.equal(stats.peakStartsIn1s, 5);
  assert.equal(playability(notes, 1500, 1800).peakAt, null);
});

test('phrase statistics distinguish exact chords from close attacks', () => {
  const { project } = fixture('full', [
    [0, 0],
    [2, 0],
    [3, 10],
    [1, 500, 700],
    [3, 2000],
  ]);
  const [{ nps, holds, chords, leftStarts, rightStarts }] = phraseMap(
    project,
    { sampleRate: 1000, getChannelData: () => new Float32Array(3000) },
    0,
    2000
  );
  assert.deepEqual([nps, holds, chords, leftStarts, rightStarts], [2, 1, 1, 2, 2]);
});

test('timing accepts confirmed anchors, rejects changes to locked notes and protects vocal cues', () => {
  const f = fixture(
    'timing',
    [
      [0, 504],
      [1, 723],
      [3, 951],
      [2, 1489, null, true],
    ],
    [500, 723, 1000, 1500],
    [971]
  );
  const result = f.stage([move(0, 500), move(2, 971), lane(1, 3), move(3, 1500)]);
  assert.deepEqual(
    result.notes.map((n) => n.t),
    [500, 723, 971, 1489]
  );
  assert.equal(result.discarded, 2);
  assert.equal(f.project.notes[0].t, 504);
});

test('patterns allow lane changes and new notes while preserving existing timing', () => {
  const f = fixture(
    'patterns',
    [
      [0, 0],
      [1, 250],
      [1, 750],
      [0, 1000],
    ],
    [500, 755]
  );
  const result = f.stage([
    move(2, 755),
    lane(1, 2),
    { action: 'add', at: 500, lane: 0, basis: 'pattern', reason: 'Kick' },
  ]);
  assert.equal(result.discarded, 1);
  assert.equal(result.accepted.length, 2);
  assert.equal(result.notes.find((n) => n.id === '1').lane, 2);
  assert.equal(result.notes.find((n) => n.id === '2').t, 750);
});

test('alignment keeps lanes fixed and moves held starts and releases with their chords', () => {
  const f = fixture(
    'alignment',
    [
      [0, 498, 1005],
      [1, 498],
      [2, 1005],
      [0, 1500],
      [2, 1520],
    ],
    [500, 1000, 1500, 1520]
  );
  const result = f.stage([
    { ...move(0, 500), action: 'line' },
    { ...move(0, 1000), action: 'line', edge: 'release' },
    lane(3, 2),
  ]);
  assert.equal(result.discarded, 1);
  assert.equal(result.accepted.length, 2);
  assert.deepEqual(
    result.notes.map((n) => [n.t, n.end]),
    [
      [500, 1000],
      [500, null],
      [1000, null],
      [1500, null],
      [1520, null],
    ]
  );
});

test('full review combines lane and timing proposals without introducing overlaps', () => {
  const f = fixture('full', [
    [0, 504],
    [1, 750, 1200],
    [2, 990],
  ]);
  const result = f.stage([move(0, 500), lane(0, 2), lane(2, 1)]);
  assert.deepEqual(
    result.notes.map((n) => [n.lane, n.t]),
    [
      [2, 500],
      [1, 750],
      [2, 990],
    ]
  );
  assert.equal(result.accepted.length, 2);
  assert.equal(f.project.notes[0].t, 504);
});

test('a timed pickup protects a chord against a grid edit', () => {
  const f = fixture(
    'full',
    [
      [0, 700, 972],
      [1, 972],
      [2, 972],
      [3, 1180, null, true],
    ],
    [1000],
    [972]
  );
  const result = f.stage([
    move(1, 1000),
    { ...move(0, 1000), action: 'line', edge: 'release' },
    move(0, 750),
    lane(3, 2),
  ]);
  assert.equal(result.discarded, 4);
  assert.equal(result.accepted.length, 0);
});

test('phrase summaries recognize a repeated rhythm on different lanes and honor the selected range', () => {
  const { project } = fixture(
    'patterns',
    Array.from({ length: 12 }, (_, i) => [Math.floor(i / 4), 2000 * i])
  );
  const samples = new Float32Array(24000).fill(0.5);
  samples.fill(1, 8000, 16000);
  const phrases = phraseMap(project, { sampleRate: 1000, getChannelData: () => samples }, 0, 16000);
  assert.deepEqual(
    phrases.map((p) => p.level),
    [50, 100]
  );
  assert.equal(phrases[1].sameRhythmAs, 0);
  assert.equal(phrases[1].opening, 'F F F F');
});
