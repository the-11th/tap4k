import assert from 'node:assert/strict';
import test from 'node:test';
import { recorded } from '../dist/core.js';
import { hitsoundMode } from '../dist/offset.js';
import { playTiming, recenteredOffset, validTiming } from '../dist/play-calibration.js';
import { StudioAudio, synthesizedKits } from '../dist/audio.js';

// Record the actual Web Audio start(when, offset) calls from the production mixer.
function mixer(shift) {
  const sources = [];
  const audio = Object.create(StudioAudio.prototype);
  Object.assign(audio, { universalOffset: shift, samples: new Set(), music: {}, hit: {}, bank: new Map() });
  audio.ctx = {
    currentTime: 10,
    sampleRate: 48000,
    createBufferSource() {
      const source = {
        playbackRate: {
          setValueAtTime(rate, when) {
            this.change = { rate, when };
          },
        },
        connect() {},
        disconnect() {},
        start(...args) {
          this.started = args;
        },
        stop() {
          this.stopped = true;
        },
      };
      sources.push(source);
      return source;
    },
    createGain() {
      return { gain: {}, connect() {}, disconnect() {} };
    },
    createBuffer(channels, length) {
      const samples = new Float32Array(length);
      return { duration: length / this.sampleRate, getChannelData: () => samples };
    },
  };
  return { audio, sources };
}
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-8, actual + ' vs ' + expected);

test('music, authored hitsounds and live feedback share the calibrated audio schedule', () => {
  const { audio, sources } = mixer(80),
    buffer = { duration: 60 };
  audio.start(buffer, 0, 1.5, 1);
  close(audio.anchor, 11);
  close(sources[0].started[0], 11.08);
  close(sources[0].started[1], 0);
  close(audio.now(), -1500);
  close(audio.timeForNote(1500), 12.08);
  audio.sample(buffer, 0.8, audio.timeForNote(1500));
  audio.ctx.currentTime = 12;
  audio.sample(buffer); // A key press at the chart's 1500 ms point.
  close(sources[1].started[0], 12.08);
  close(sources[2].started[0], 12.08);
  audio.stop();
  assert.ok(sources.every((source) => source.stopped));
});
test('both offset signs resume at the same chart position across practice rates', () => {
  for (const rate of [0.75, 1, 1.5])
    for (const shift of [-140, 0, 125]) {
      const { audio, sources } = mixer(shift);
      audio.start({ duration: 60 }, 4000, rate);
      close(audio.now(), 4000);
      const [when, seconds] = sources[0].started;
      close(seconds, audio.musicPosition(4000 + (when - 10) * 1000 * rate) / 1000);
      audio.ctx.currentTime = 10.37;
      const chartTime = audio.now(),
        songTime = audio.musicPosition(chartTime);
      audio.stop();
      audio.ctx.currentTime = 14;
      audio.start({ duration: 60 }, chartTime, rate);
      close(audio.now(), chartTime);
      close(sources[1].started[1], songTime / 1000);
      close(audio.timeForNote(chartTime), 14 + shift / 1000);
    }
});
test('negative calibration keeps the first sample, advances scheduled audio and preserves live-input causality', () => {
  const { audio, sources } = mixer(-180);
  audio.start({ duration: 60 }, 0, 0.75);
  close(sources[0].started[0], 10);
  close(sources[0].started[1], 0);
  close(audio.now(), -135);
  close(audio.timeForNote(750), 11);
  audio.ctx.currentTime = 11.18;
  audio.sound('Soft Pop');
  close(sources[1].started[0], 11.18);
});
test('short percussive kits have distinct, finite signals suitable for dense chords', () => {
  const { audio } = mixer(0);
  const signatures = new Set();
  for (const kit of synthesizedKits) {
    const buffer = audio.kitBuffer(kit),
      samples = buffer.getChannelData(0);
    const peak = samples.reduce((peak, value) => Math.max(Math.abs(value), peak), 0);
    assert.ok(buffer.duration <= 0.1 && peak > 0.1 && peak <= 1, kit);
    close(samples[0], 0);
    assert.ok(Math.abs(samples.at(-1)) < 0.001);
    assert.equal(buffer, audio.kitBuffer(kit));
    signatures.add([...samples.slice(20, 24)].join(','));
  }
  assert.equal(signatures.size, synthesizedKits.length);
});

test('gameplay automatically mutes large offsets and restores the chosen timing in range', () => {
  for (const mode of ['Auto', 'Live', 'Beatmap', 'Off']) {
    for (const offset of [-500, -204, -100, 100, 204, 500])
      assert.equal(hitsoundMode(mode, offset, 'practice'), 'Off');
    for (const offset of [-99, 0, 99])
      assert.equal(hitsoundMode(mode, offset, 'practice'), mode === 'Auto' ? 'Live' : mode);
  }
});

test('editor playback and recording always use mapped sounds, with no live lane echoes', () => {
  for (const mode of ['Auto', 'Live', 'Beatmap', 'Off']) {
    for (const offset of [-500, -204, 0, 204, 500]) {
      assert.equal(hitsoundMode(mode, offset, 'play'), 'Beatmap');
      assert.equal(hitsoundMode(mode, offset, 'record'), 'Beatmap');
      assert.equal(hitsoundMode(mode, offset, ''), 'Off');
      assert.equal(hitsoundMode(mode, offset, 'timing'), 'Off');
    }
  }
});

test('beatmap hitsounds at −204 ms start on the music sample at every playback rate', () => {
  for (const rate of [0.25, 0.5, 1, 1.5, 2]) {
    const { audio, sources } = mixer(-204);
    audio.start({ duration: 60 }, 0, rate, 1.1);
    const [musicStart] = sources[0].started;
    audio.sound('Soft Pop', false, audio.timeForNote(1500));
    close(sources[1].started[0], musicStart + 1.5 / rate);
    close(sources[1].started[0], audio.anchor + 1.5 / rate - 0.204);
    audio.stop();
    assert.ok(sources[1].stopped);
  }
});

test('editor notes and hitsounds share the song sample regardless of gameplay calibration', () => {
  for (const offset of [-500, -204, 0, 204, 500]) {
    for (const rate of [0.25, 0.5, 1, 1.5, 2]) {
      const { audio, sources } = mixer(offset);
      const buffer = { duration: 60 };
      audio.startEditor(buffer, 4000, rate);
      const [start, sample] = sources[0].started;
      close(sample, 4);
      close(audio.timeForNote(4000), start);
      audio.sound('Soft Pop', false, audio.timeForNote(5500));
      const hit = sources[1].started[0];
      close(hit, start + 1.5 / rate);
      audio.ctx.currentTime = hit;
      close(audio.editorMusicTime(), 5500);
      close(audio.now(), 5500);
      close(audio.musicPosition(audio.now()), 5500);
      audio.universalOffset = -offset;
      close(audio.timeForNote(5500), hit);
      close(audio.now(), 5500);
    }
  }
});

test('editor count-in and resume use the same audio position without a calibration jump', () => {
  for (const offset of [-204, 204]) {
    const { audio, sources } = mixer(offset);
    const buffer = { duration: 60 };
    audio.startEditor(buffer, 8000, 0.5, { countIn: 4 });
    const [start] = sources[0].started;
    close(audio.timeForNote(6000), start - 4);
    audio.ctx.currentTime = start + 2;
    const chart = audio.now(),
      position = audio.editorMusicTime();
    close(position, 9000);
    audio.stop();
    audio.ctx.currentTime += 5;
    audio.startEditor(buffer, position, 0.5);
    close(audio.now(), chart);
    audio.ctx.currentTime = audio.timeForNote(10000);
    close(audio.now(), 10000);
    audio.start(buffer, 0, 1, 1);
    close(audio.timeForNote(0), audio.anchor + offset / 1000);
  }
});

test('last-play correction uses the full signed mean before binning and rounds only the result', () => {
  const timing = playTiming([23.4, -3.2, 15.7], -204);
  close(timing.mean, 35.9 / 3);
  assert.equal(recenteredOffset(timing), -216);
  assert.equal(recenteredOffset(playTiming([-15, -5], -204)), -194);
  assert.equal(recenteredOffset(playTiming([100, ...Array(19).fill(0)], 0)), -5);
  const restored = JSON.parse(JSON.stringify(timing));
  assert.ok(validTiming(restored));
  assert.equal(recenteredOffset(restored), -216);
});

test('timing distribution includes each hit once and clamps the proposed offset to the settings range', () => {
  const timing = playTiming([-150, 0, 0, 10, 150], 0);
  assert.equal(
    timing.bins.reduce((a, b) => a + b),
    5
  );
  assert.equal(timing.bins[20], 2);
  assert.equal(recenteredOffset(playTiming([32], -490)), -500);
  assert.equal(recenteredOffset(playTiming([-45], 490)), 500);
  assert.equal(playTiming([], 0), null);
  assert.equal(validTiming(null), false);
  assert.equal(validTiming({ ...timing, bins: [] }), false);
});

test('editor rate changes leave the song running and replace only upcoming sounds', () => {
  const { audio, sources } = mixer(-204);
  audio.startEditor({ duration: 60 }, 4000, 1);
  const song = sources[0];
  audio.ctx.currentTime = audio.timeForNote(4500);
  const ringing = audio.sample({ duration: 0.1 }, 1, audio.ctx.currentTime);
  const queued = audio.sample({ duration: 0.1 }, 1, audio.timeForNote(4600));
  const atSwitch = audio.changeEditorRate(2);
  const boundary = song.playbackRate.change.when;
  assert.equal(song.stopped, undefined);
  assert.equal(ringing.stopped, undefined);
  assert.equal(queued.stopped, true);
  close(audio.editorMusicTime(boundary - 0.01), atSwitch - 10);
  close(audio.editorMusicTime(boundary), atSwitch);
  close(audio.editorMusicTime(boundary + 0.01), atSwitch + 20);
  close(audio.timeForNote(4600), boundary + (4600 - atSwitch) / 2000);
  audio.ctx.currentTime = boundary + 0.1;
  audio.changeEditorRate(0.25);
  for (const ms of [4000, 4500, 4550, 4999, 9000]) close(audio.editorMusicTime(audio.timeForNote(ms)), ms);
  assert.equal(audio.source, song);
});
test('editor respects the audible output clock when the device has buffered audio', () => {
  const { audio } = mixer(500);
  audio.startEditor({ duration: 60 }, 1200, 1.5);
  audio.ctx.outputLatency = 0.07;
  audio.ctx.baseLatency = 0.01;
  close(audio.now(), 1200);
  audio.ctx.currentTime = audio.timeForNote(3200) + 0.08;
  close(audio.now(), 3200);
});

test('an immediate editor rate change waits for an audio block at or after song start', () => {
  const { audio, sources } = mixer(500);
  audio.startEditor({ duration: 60 }, 500, 1.5);
  const ms = audio.changeEditorRate(0.25);
  const { when } = sources[0].playbackRate.change;
  assert.ok(when >= audio.anchor);
  const blocks = (when * audio.ctx.sampleRate) / 128;
  close(blocks, Math.round(blocks));
  close(ms, 500 + (when - audio.anchor) * 1500);
  close(audio.timeForNote(ms + 100), when + 0.4);
});

test('calibrated recording corrects taps and both hold endpoints before beat snapping', (t) => {
  // On the Mac the output clock reconciles rendered time with monotonic time.
  // Simulate the passage of real time along with the audio context.
  let wallClockMs = 0;
  t.mock.method(performance, 'now', () => wallClockMs);
  const points = [
    { t: 137, beat: 500 },
    { t: 2137, beat: 400 },
  ];
  for (const shift of [-500, -204, 0, 204, 500])
    for (const rate of [0.25, 0.5, 1, 1.5, 2]) {
      const { audio } = mixer(shift);
      audio.startEditor({ duration: 60 }, 512, rate, { countIn: 2 });
      // A negative calibration is measured when keys arrive late, and vice versa.
      const input = (ms) => {
        const event = audio.anchor + (ms - 512) / (rate * 1000) - shift / 1000;
        audio.ctx.currentTime = event + 0.08;
        wallClockMs = event * 1000;
        audio.ctx.baseLatency = 0.01;
        audio.ctx.outputLatency = 0.07;
        const position = audio.recordingTime();
        close(position, ms);
        return position;
      };
      for (const grid of ['smart', 4, 'off']) {
        const a = input(2012),
          b = input(2040),
          c = input(2437);
        const tap = recorded(2, a, b, 195, points, grid, 60000);
        const hold = recorded(1, a, c, 195, points, grid, 60000);
        assert.deepEqual([tap.t, tap.end, hold.t, hold.end], [2012, null, 2012, 2437]);
        close(audio.timeForNote(hold.t), audio.anchor + 1.5 / rate);
        close(audio.timeForNote(hold.end), audio.anchor + 1.925 / rate);
      }
    }
});

test('correction uses input time across a speed change during a hold', () => {
  for (const shift of [-204, 204]) {
    const { audio } = mixer(shift);
    audio.startEditor({ duration: 60 }, 0, 0.5);
    audio.ctx.currentTime = audio.anchor + 2;
    const pivot = audio.changeEditorRate(2);
    const boundary = audio.source.playbackRate.change.when;
    // Event timestamps and their corrected positions can be on opposite sides of the switch.
    audio.outputTime = (stamp) => boundary + (stamp - shift) / 1000;
    const a = audio.recordingTime(-100),
      b = audio.recordingTime(150);
    close(a, pivot - 50);
    close(b, pivot + 300);
    close(audio.timeForNote(a), boundary - 0.1);
    close(audio.timeForNote(b), boundary + 0.15);
  }
});

test('recording uses the original event timestamp even when delivery is delayed', (t) => {
  t.mock.method(performance, 'now', () => 10000);
  const { audio } = mixer(-204);
  audio.startEditor({ duration: 60 }, 3500, 1.5);
  audio.ctx.currentTime = audio.anchor + 1.38;
  audio.ctx.getOutputTimestamp = () => ({ performanceTime: 9980, contextTime: audio.anchor + 1.284 });
  close(audio.recordingTime(9900), 5000);
  close(audio.now(), 5456);
});
