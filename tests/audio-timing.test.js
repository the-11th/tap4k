import assert from 'node:assert/strict';
import test from 'node:test';
import {StudioAudio, synthesizedKits} from '../dist/audio.js';

// Record the actual Web Audio start(when, offset) calls from the production mixer.
function mixer(shift) {
  const sources = [];
  const audio = Object.create(StudioAudio.prototype);
  Object.assign(audio, {universalOffset: shift, samples: new Set(), music: {}, hit: {}, bank: new Map()});
  audio.ctx = {
    currentTime: 10, sampleRate: 48000,
    createBufferSource() {
      const source = {playbackRate:{}, connect(){}, disconnect(){},
        start(...args) { this.started = args }, stop() { this.stopped = true }};
      sources.push(source);
      return source;
    },
    createGain() { return {gain:{},connect(){},disconnect(){}} },
    createBuffer(channels, length) {
      const samples = new Float32Array(length);
      return {duration: length / this.sampleRate, getChannelData: () => samples};
    }
  };
  return {audio,sources};
}
const close = (actual, expected) => assert.ok(Math.abs(actual-expected)<1e-8, actual+' vs '+expected);

test('music, authored hitsounds and live feedback share the calibrated audio schedule', () => {
  const {audio,sources} = mixer(80), buffer = {duration:60};
  audio.start(buffer,0,1.5,1);
  close(audio.anchor,11);
  close(sources[0].started[0],11.08);
  close(sources[0].started[1],0);
  close(audio.now(),-1500);
  close(audio.timeForNote(1500),12.08);
  audio.sample(buffer,.8,audio.timeForNote(1500));
  audio.ctx.currentTime = 12;
  audio.sample(buffer); // A key press at the chart's 1500 ms point.
  close(sources[1].started[0],12.08);
  close(sources[2].started[0],12.08);
  audio.stop();
  assert.ok(sources.every(source=>source.stopped));
});
test('both offset signs resume at the same chart position across practice rates', () => {
  for (const rate of [.75,1,1.5]) for (const shift of [-140,0,125]) {
    const {audio,sources} = mixer(shift);
    audio.start({duration:60},4000,rate);
    close(audio.now(),4000);
    const [when,seconds] = sources[0].started;
    close(seconds, audio.musicPosition(4000 + (when-10)*1000*rate)/1000);
    audio.ctx.currentTime = 10.37;
    const chartTime = audio.now(), songTime = audio.musicPosition(chartTime);
    audio.stop();audio.ctx.currentTime = 14;
    audio.start({duration:60},chartTime,rate);
    close(audio.now(),chartTime);
    close(sources[1].started[1],songTime/1000);
    close(audio.timeForNote(chartTime),14+shift/1000);
  }
});
test('negative calibration keeps the first sample, advances scheduled audio and preserves live-input causality', () => {
  const {audio,sources} = mixer(-180);
  audio.start({duration:60},0,.75);
  close(sources[0].started[0],10);
  close(sources[0].started[1],0);
  close(audio.now(),-135);
  close(audio.timeForNote(750),11);
  audio.ctx.currentTime=11.18;
  audio.sound('Soft Pop');
  close(sources[1].started[0],11.18);
});
test('short percussive kits have distinct, finite signals suitable for dense chords', () => {
  const {audio}=mixer(0);
  const signatures = new Set();
  for (const kit of synthesizedKits) {
    const buffer = audio.kitBuffer(kit), samples = buffer.getChannelData(0);
    const peak = samples.reduce((peak,value) => Math.max(Math.abs(value),peak),0);
    assert.ok(buffer.duration<=.1 && peak>.1 && peak<=1,kit);
    close(samples[0],0);
    assert.ok(Math.abs(samples.at(-1))<.001);
    assert.equal(buffer,audio.kitBuffer(kit));
    signatures.add([...samples.slice(20,24)].join(','));
  }
  assert.equal(signatures.size,synthesizedKits.length);
});
