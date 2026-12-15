import test from 'node:test';
import assert from 'node:assert/strict';
import { orderedBeatmaps } from '../dist/songs.js';
import { sameAudioFile } from '../dist/io.js';
import { analyze } from '../dist/analysis.js';
import {
  snap,
  collision,
  recorded,
  parseOsu,
  serialize,
  songCreditChanges,
  grade,
  maniaRank,
  demoProject,
} from '../dist/core.js';
const points = [
  { t: 137, beat: 500, meter: 4 },
  { t: 2137, beat: 400, meter: 3 },
];
test('Song select orders individual charts before grouping adjacent difficulties', () => {
  const charts = [
    { key: 'a2', songId: 'a', title: 'Zinnia', artist: 'X', stars: 5, version: 'Hard', addedAt: 30 },
    { key: 'b', title: 'Aria', artist: 'Y', stars: 3, version: 'Normal', addedAt: 20 },
    { key: 'a1', songId: 'a', title: 'Zinnia', artist: 'X', stars: 1, version: 'Easy', addedAt: 10 },
    { key: 'old', title: 'Delta', artist: 'Z', stars: 4, version: 'Normal' },
  ];
  const keys = (mode) => orderedBeatmaps(charts, mode).map((c) => c.key);
  assert.deepEqual(keys('beatmap'), ['a1', 'a2', 'b', 'old']);
  assert.deepEqual(keys('difficulty'), ['a1', 'b', 'old', 'a2']);
  assert.deepEqual(keys('alphabetical'), ['b', 'old', 'a1', 'a2']);
  assert.deepEqual(keys('date'), ['a2', 'b', 'a1', 'old']);
});
test('adaptive and fixed snap across tempo sections', () => {
  assert.equal(snap(390, points, 'smart'), 387);
  assert.equal(snap(307, points, 'smart'), 304);
  assert.equal(snap(199, points, 8), 200);
  assert.equal(snap(169, points, 'smart'), 168);
  assert.equal(snap(155, [{ t: 137, beat: 280 }], 'smart'), 155);
  assert.equal(snap(2274, points, 3), 2270);
  assert.equal(snap(-10, points, 4), 0);
});
test('holds classify on raw time, preserve chords, reject overlaps, allow end-to-start transitions', () => {
  const h = recorded(1, 639, 1139, 190, points, 'smart', 5000);
  assert.deepEqual([h.t, h.end], [637, 1137]);
  assert.equal(recorded(0, 638, 659, 190, points, 'smart', 5000).end, null);
  assert.ok(collision({ lane: 1, t: 700 }, [h]));
  assert.ok(!collision({ lane: 0, t: 637 }, [h]));
  assert.ok(!collision({ lane: 1, t: 1137 }, [h]));
});
test('4K map preserves flags, hitsounds, inherited timing, meter, breaks and custom sections', () => {
  const raw =
    'osu file format v14\n[General]\nMode:3\nAudioFilename:song.mp3\n[Difficulty]\nCircleSize:4\nOverallDifficulty:7\n[Events]\n2,5000,6000\n[TimingPoints]\n137,500,4,1,0,70,1,0\n300,-50,4,2,1,65,0,1\n2137,400,3,1,0,80,1,0\n[Extra]\nLook:here\n[HitObjects]\n192,192,637,132,2,2360:2:3:4:45:rim.wav\n64,192,637,1,0,0:0:0:0:\n448,192,900,1,8,0:0:0:0:';
  const p = parseOsu(raw),
    out = serialize(p),
    after = parseOsu(out);
  assert.equal(p.notes[0].end, 2360);
  assert.ok(out.includes('132,2,2360:2:3:4:45:rim.wav'));
  assert.ok(out.includes('Look:here'));
  assert.deepEqual(after.inherited, p.inherited);
  assert.deepEqual(after.points, p.points);
  assert.ok(out.includes('2,5000,6000'));
  assert.equal(after.notes.length, 3);
  assert.throws(() => parseOsu(raw.replace('CircleSize:4', 'CircleSize:7')), /four keys/);
});
test('demo notes are playable and nonoverlapping', () => {
  const demo = demoProject();
  for (const n of demo.notes) assert.ok(!collision(n, demo.notes));
  assert.equal(grade(0), 'MAX');
  assert.equal(grade(500), 'MISS');
});
for (const bpm of [96, 127.5, 156]) {
  test('onset analysis recovers ' + bpm + ' BPM and an off-zero phase', () => {
    const rate = 8000,
      offset = 0.137,
      samples = new Float32Array(rate * 24);
    for (let t = offset; t < 24; t += 60 / bpm)
      for (let j = 0; j < 300 && Math.round(t * rate) + j < samples.length; j++)
        samples[Math.round(t * rate) + j] = Math.exp(-j / 70) * Math.sin(j * 0.3);
    const a = analyze(samples, rate);
    assert.ok(Math.abs(a.bpm - bpm) < 0.36, JSON.stringify([a.bpm, bpm]));
    assert.ok(Math.abs(a.offset - offset * 1000) < 13, JSON.stringify(a.offset));
  });
}
test('silence requests a manual tempo', () => assert.equal(analyze(new Float32Array(80000), 8000).bpm, null));
test('practice score rewards a perfect run and reduces subsequent bonuses after misses', async () => {
  const { addPracticeScore } = await import('../dist/core.js'),
    score = { totalRaw: 0, bonus: 100 };
  for (let i = 0; i < 10; i++) addPracticeScore(score, 'MAX', 10);
  assert.equal(score.score, 1_000_000);
  const partial = { totalRaw: 0, bonus: 100 };
  addPracticeScore(partial, 'MISS', 2);
  addPracticeScore(partial, '300', 2);
  assert.ok(partial.score > 0 && partial.score < 500000);
});
test('sample selection inherits timing banks and retains per-note overrides', async () => {
  const { sampleNames } = await import('../dist/samples.js');
  const project = {
    points: [{ t: 0, fields: [0, 500, 4, 1, 1, 60, 1, 0] }],
    inherited: [[500, -50, 4, 2, 2, 45, 0, 0]],
  };
  assert.deepEqual(sampleNames({ t: 700, sound: 8 }, project), {
    names: ['soft-hitnormal2', 'soft-hitclap2'],
    volume: 0.45,
  });
  assert.deepEqual(sampleNames({ t: 100, sound: 2, sample: '2:3:4:35:rim.wav' }, project), {
    names: ['rim.wav', 'drum-hitwhistle4'],
    volume: 0.35,
  });
});

function tempoFixture(sections) {
  const rate = 8000,
    offset = 137,
    starts = [];
  let time = offset;
  const times = [];
  for (const [bpm, beats] of sections) {
    starts.push(time);
    for (let i = 0; i < beats; i++) {
      times.push(time);
      time += 60000 / bpm;
    }
  }
  const samples = new Float32Array(Math.ceil((time * rate) / 1000));
  for (const start of times)
    for (let j = 0; j < 240; j++)
      samples[Math.round((start * rate) / 1000) + j] = Math.sin(j * 0.27) * Math.exp(-j / 55);
  return { starts, points: analyze(samples, rate).points };
}
test('detects sustained tempo changes and a return to the opening BPM', () => {
  const sections = [
      [120, 32],
      [150, 32],
      [105, 24],
      [120, 24],
    ],
    { starts, points } = tempoFixture(sections);
  assert.equal(points.length, sections.length, JSON.stringify(points));
  points.forEach((p, i) => {
    assert.ok(Math.abs(60000 / p.beat - sections[i][0]) < 0.55);
    assert.ok(Math.abs(starts[i] - p.t) < 42, JSON.stringify({ starts, points }));
  });
});
test('constant tempo yields one timing point and silence has none', () => {
  assert.equal(tempoFixture([[127.5, 96]]).points.length, 1);
  assert.deepEqual(analyze(new Float32Array(32000), 8000).points, []);
});
test('universal offset uses real milliseconds at all rates and migrates old input correction', async () => {
  const { beatmapTime, savedOffset } = await import('../dist/offset.js');
  assert.equal(beatmapTime(900, 40), 940);
  assert.equal(beatmapTime(900, -40, 1.5), 840);
  assert.equal(savedOffset({ calibration: 28 }), -28);
  assert.equal(savedOffset({ calibration: 28, universalOffset: 0 }), 0);
});
test('offset wizard ignores warmup, repeats and outliers and rejects inconsistent taps', async () => {
  const { tapMeasurement, calibrationResult } = await import('../dist/offset.js');
  assert.equal(tapMeasurement(1521, 500, -1), null);
  assert.deepEqual(tapMeasurement(2040, 500, 1), { beat: 4, error: 40 });
  assert.equal(tapMeasurement(2050, 500, 4), null);
  assert.equal(tapMeasurement(2240, 500, 3), null);
  const taps = [42, 39, 41, 40, 40, 39, 38, 182, 40, 40, 40, 41, 38, 39, 41, 40];
  assert.deepEqual(calibrationResult(taps), { offset: -40, spread: 1, kept: 15 });
  assert.equal(calibrationResult(taps.map((e) => -e)).offset, 40);
  assert.equal(calibrationResult(taps, -39).offset, -39);
  assert.equal(calibrationResult(taps, -25).offset, -40);
  for (const saved of [-375, 375]) {
    const residual = tapMeasurement(4 * 600 - saved + 6 + saved, 600, 3);
    assert.equal(residual.beat, 4);
    assert.equal(calibrationResult(Array(16).fill(residual.error - saved), saved).offset, saved - 6);
  }
  assert.equal(calibrationResult(taps.slice(2)), null);
  assert.equal(calibrationResult(Array.from({ length: 16 }, (_, i) => (i % 2 ? -65 : 75))), null);
  assert.equal(calibrationResult(Array.from({ length: 16 }, (_, i) => i * 5)), null);
  assert.equal(calibrationResult(Array(16).fill(0)).offset, 0);
});
test('finds a tempo switch in a short two-section clip', () => {
  const { points, starts } = tempoFixture([
    [120, 12],
    [160, 16],
  ]);
  assert.equal(points.length, 2, JSON.stringify(points));
  assert.ok(Math.abs(points[1].t - starts[1]) < 40);
});

test('classic mania ranks use strict cutoffs and full accuracy precision', () => {
  for (const [accuracy, rank] of [
    [100, 'SS'],
    [99.99999, 'S'],
    [95.00001, 'S'],
    [95, 'A'],
    [90.00001, 'A'],
    [90, 'B'],
    [80.00001, 'B'],
    [80, 'C'],
    [70.00001, 'C'],
    [70, 'D'],
    [0, 'D'],
    [null, '—'],
  ]) {
    assert.equal(maniaRank(accuracy), rank);
  }
});

test('audio imports compare bytes across chunks independently of the filename', async () => {
  const bytes = new Uint8Array(1024 * 1024 + 1);
  const first = new File([bytes], 'track.mp3');
  assert.ok(await sameAudioFile(first, new File([bytes], 'renamed.mp3')));
  bytes[bytes.length - 1] = 1;
  assert.equal(await sameAudioFile(first, new File([bytes], 'track.mp3')), false);
  assert.equal(await sameAudioFile(first, first.slice(1)), false);
});

test('editing the artist carries through to both osu artist fields', () => {
  const chart = demoProject();
  chart.sections = { Metadata: ['ArtistUnicode:Old artist', 'TitleUnicode:Original title'] };
  const updated = { ...chart, ...songCreditChanges(chart, 'artist', 'Renée & 光') };
  const text = serialize(updated);
  assert.equal(parseOsu(text).artist, 'Renée & 光');
  assert.match(text, /^ArtistUnicode:Renée & 光\r?$/m);
  assert.match(text, /^TitleUnicode:Original title\r?$/m);
});
