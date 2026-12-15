import assert from 'node:assert/strict';
import test from 'node:test';
import { AudioOutput } from '../dist/audio-output.js';

function setup(t, { desktop = true, rejectRate = false } = {}) {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'] });
  const original = globalThis.AudioContext;
  t.after(() => {
    if (original) globalThis.AudioContext = original;
    else delete globalThis.AudioContext;
  });
  globalThis.AudioContext = class extends EventTarget {
    constructor({ sampleRate }) {
      super();
      if (rejectRate && sampleRate) throw new DOMException('Unsupported', 'NotSupportedError');
      this.sampleRate = sampleRate ?? 48000;
      this.state = 'running';
    }
    async suspend() {
      this.state = 'suspended';
    }
    async close() {
      this.state = 'closed';
    }
  };
  const state = { active: false, changes: 0 };
  const output = new AudioOutput({
    desktop,
    active: () => state.active,
    create: (ctx, previous) => ({
      ctx,
      samples: previous?.samples ?? new Map(),
      stop() {
        this.stopped = true;
      },
    }),
    onStateChange: () => state.changes++,
  });
  return { output, state, first: output.prepare() };
}

test('wake retires the old output once and preserves decoded samples', (t) => {
  const { first, output, state } = setup(t);
  first.samples.set('kit', {});
  output.invalidate();
  output.invalidate();
  const next = output.prepare();
  assert.equal(first.ctx.state, 'closed');
  assert.ok(first.stopped);
  assert.equal(next.samples, first.samples);
  assert.equal(next.ctx.sampleRate, 44100);
  first.ctx.dispatchEvent(new Event('statechange'));
  next.ctx.dispatchEvent(new Event('statechange'));
  assert.equal(state.changes, 1);
  assert.equal(output.prepare(), next);
  output.invalidate();
  assert.equal(output.prepare().ctx.sampleRate, 48000);
});

test('idle releases audio, but active playback and short pauses keep the same clock', (t) => {
  const { first, output, state } = setup(t);
  state.active = true;
  t.mock.timers.tick(30000);
  assert.equal(first.ctx.state, 'running');
  state.active = false;
  output.touch();
  t.mock.timers.tick(29999);
  assert.equal(output.prepare(), first);
  t.mock.timers.tick(30000);
  assert.equal(first.ctx.state, 'suspended');
  assert.notEqual(output.prepare().ctx.sampleRate, first.ctx.sampleRate);
});

test('a wake before the timer fires still resets on the first playback request', (t) => {
  const { first, output } = setup(t);
  t.mock.timers.setTime(Date.now() + 4 * 3600000);
  assert.equal(first.ctx.state, 'running');
  assert.notEqual(output.prepare(), first);
});

test('a rejected explicit sample rate falls back to device defaults', (t) => {
  const { first, output } = setup(t, { rejectRate: true });
  output.invalidate();
  const next = output.prepare();
  assert.notEqual(next, first);
  assert.equal(next.ctx.state, 'running');
});

test('normal browser playback does not rotate or suspend the device on idle', (t) => {
  const { first, output } = setup(t, { desktop: false });
  t.mock.timers.tick(90000);
  assert.equal(output.prepare(), first);
  assert.equal(first.ctx.state, 'running');
});
