import test from 'node:test';
import assert from 'node:assert/strict';
import {analyze} from '../dist/analysis.js';
import {snap, collision, recorded, parseOsu, serialize, grade, demoProject} from '../dist/core.js';
const points = [{t: 137, beat: 500, meter: 4}, {t: 2137, beat: 400, meter: 3}];
test('adaptive and fixed snap across tempo sections', () => {
  assert.equal(snap(390, points, 'smart'), 387);
  assert.equal(snap(307, points, 'smart'), 304);
  assert.equal(snap(199, points, 8), 200);
  assert.equal(snap(169, points, 'smart'), 168);
  assert.equal(snap(155, [{t: 137, beat: 280}], 'smart'), 155);
  assert.equal(snap(2274, points, 3), 2270);
  assert.equal(snap(-10, points, 4), 0);
});
test(
    'holds classify on raw time, preserve chords, reject overlaps, allow end-to-start transitions',
    () => {
      const h = recorded(1, 639, 1139, 190, points, 'smart', 5000);
      assert.deepEqual([h.t, h.end], [637, 1137]);
      assert.equal(recorded(0, 638, 659, 190, points, 'smart', 5000).end, null);
      assert.ok(collision({lane: 1, t: 700}, [h]));
      assert.ok(!collision({lane: 0, t: 637}, [h]));
      assert.ok(!collision({lane: 1, t: 1137}, [h]));
    });
test('4K map preserves flags, hitsounds, inherited timing, meter, breaks and custom sections', () => {
  const raw =
      'osu file format v14\n[General]\nMode:3\nAudioFilename:song.mp3\n[Difficulty]\nCircleSize:4\nOverallDifficulty:7\n[Events]\n2,5000,6000\n[TimingPoints]\n137,500,4,1,0,70,1,0\n300,-50,4,2,1,65,0,1\n2137,400,3,1,0,80,1,0\n[Extra]\nLook:here\n[HitObjects]\n192,192,637,132,2,2360:2:3:4:45:rim.wav\n64,192,637,1,0,0:0:0:0:\n448,192,900,1,8,0:0:0:0:';
  const p = parseOsu(raw), out = serialize(p), after = parseOsu(out);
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
  assert.equal(grade(500), 'MISS')
});
for (const bpm of [96, 127.5, 156]) {
  test('onset analysis recovers ' + bpm + ' BPM and an off-zero phase', () => {
    const rate = 8000, offset = .137, samples = new Float32Array(rate * 24);
    for (let t = offset; t < 24; t += 60 / bpm)
      for (let j = 0; j < 300 && Math.round(t * rate) + j < samples.length; j++)
        samples[Math.round(t * rate) + j] = Math.exp(-j / 70) * Math.sin(j * .3);
    const a = analyze(samples, rate);
    assert.ok(Math.abs(a.bpm - bpm) < .36, JSON.stringify([a.bpm, bpm]));
    assert.ok(Math.abs(a.offset - offset * 1000) < 13, JSON.stringify(a.offset));
  });
}
test(
    'silence requests a manual tempo',
    () => assert.equal(analyze(new Float32Array(80000), 8000).bpm, null));
test(
    'practice score rewards a perfect run and reduces subsequent bonuses after misses',
    async () => {
      const {addPracticeScore} = await import('../dist/core.js'), score = {totalRaw: 0, bonus: 100};
      for (let i = 0; i < 10; i++) addPracticeScore(score, 'MAX', 10);
      assert.equal(score.score, 1_000_000);
      const partial = {totalRaw: 0, bonus: 100};
      addPracticeScore(partial, 'MISS', 2);
      addPracticeScore(partial, '300', 2);
      assert.ok(partial.score > 0 && partial.score < 500000);
    });
test('sample selection inherits timing banks and retains per-note overrides', async () => {
  const {sampleNames} = await import('../dist/samples.js');
  const project = {
    points: [{t: 0, fields: [0, 500, 4, 1, 1, 60, 1, 0]}],
    inherited: [[500, -50, 4, 2, 2, 45, 0, 0]]
  };
  assert.deepEqual(
      sampleNames({t: 700, sound: 8}, project),
      {names: ['soft-hitnormal2', 'soft-hitclap2'], volume: .45});
  assert.deepEqual(
      sampleNames({t: 100, sound: 2, sample: '2:3:4:35:rim.wav'}, project),
      {names: ['rim.wav', 'drum-hitwhistle4'], volume: .35});
});
