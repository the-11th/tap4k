import test from 'node:test';
import assert from 'node:assert/strict';
import { trimProject, cutAudio } from '../dist/audio-trim.js';
import { parseOsu, serialize, snap } from '../dist/core.js';

test('a trimmed copy clips holds at both edges and retains tempo phase and changes', () => {
  const original = {
    title: 'Example',
    version: '4K',
    audioName: 'source.mp3',
    libraryKey: 'source',
    points: [
      { t: 120, beat: 450, meter: 3 },
      { t: 1100, beat: 300, meter: 4 },
      { t: 2450, beat: 600, meter: 4 },
    ],
    notes: [
      [90, null],
      [300, 655],
      [500, 800],
      [660, null],
      [1850, 2190],
      [2000, null],
    ].map(([t, end], i) => ({ lane: i % 4, t, end })),
    sections: { Events: ['0,0,"cover.jpg",0,0'] },
  };
  const p = trimProject(original, 655, 2000),
    reimport = parseOsu(serialize(p));
  assert.deepEqual(
    reimport.notes.map((n) => [n.t, n.end]),
    [
      [0, 145],
      [5, null],
      [1195, 1345],
    ]
  );
  assert.deepEqual(
    reimport.points.map((p) => p.t),
    [-535, 445]
  );
  assert.equal(snap(273, p.points, 4), snap(928, original.points, 4) - 655);
  assert.notEqual(p.libraryKey, original.libraryKey);
  assert.equal(original.notes.length, 6);
  assert.deepEqual(p.sections.Events, original.sections.Events);
});

test('PCM cut keeps the selected sample frames in stereo channel order', async () => {
  function createBuffer(ch, length, sampleRate) {
    const channels = Array.from({ length: ch }, () => new Float32Array(length));
    return {
      length,
      sampleRate,
      numberOfChannels: ch,
      getChannelData: (i) => channels[i],
      copyToChannel: (data, i) => channels[i].set(data),
    };
  }
  const source = createBuffer(2, 8, 2000);
  source.getChannelData(0).set([0, 0, 0.25, 0.5, 0.75, 1, 0, 0]);
  source.getChannelData(1).set([0, 0, -0.25, -0.5, -0.75, -1, 0, 0]);
  const { buffer, blob } = cutAudio({ createBuffer }, source, 1, 3);
  assert.equal(buffer.length, 4);
  const view = new DataView(await blob.arrayBuffer());
  assert.equal(view.getUint16(22, true), 2);
  assert.equal(view.getUint32(24, true), 2000);
  assert.equal(view.getUint32(40, true), 16);
  assert.deepEqual(
    Array.from({ length: 8 }, (_, i) => view.getInt16(44 + 2 * i, true)),
    [8192, -8192, 16384, -16383, 24575, -24575, 32767, -32767]
  );
});
