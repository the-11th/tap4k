import { EditorClock } from './editor-clock.js';
import { loopTime } from './editing.js';
import { beatmapTime } from './offset.js';

const clickKits = {
  Porcelain: { pitch: 1220, decay: 0.007, ring: 2.27, bass: 470, noise: 0.15 },
  'Soft Pop': { pitch: 890, decay: 0.009, ring: 1.78, bass: 330, noise: 0.08 },
  'Maple Block': { pitch: 680, decay: 0.012, ring: 2.62, bass: 205, noise: 0.09 },
  'Switch Click': { pitch: 2150, decay: 0.003, ring: 1.46, bass: 720, noise: 0.45 },
  'Muted Bell': { pitch: 1510, decay: 0.015, ring: 3.83, bass: 550, noise: 0.025 },
  'Dry Tick': { pitch: 1680, decay: 0.0045, ring: 2.71, bass: 590, noise: 0.28 },
};
export const synthesizedKits = [...Object.keys(clickKits), 'Soft', 'Rim', 'Glass'];
const skinFiles = new Map([
  ['WhiteCat', './assets/whitecat-hitnormal.wav'],
  ['WhiteCat Mild', './assets/whitecat-mild-hitnormal.wav'],
]);

export class StudioAudio {
  constructor(context = new AudioContext({ latencyHint: 'interactive' }), skinSamples = new Map()) {
    this.ctx = context;
    this.skinSamples = skinSamples;
    this.music = this.ctx.createGain();
    this.hit = this.ctx.createGain();
    this.testBacking = this.ctx.createGain();
    this.testBacking.gain.value = 0.3;
    this.testBacking.connect(this.music);
    this.music.connect(this.ctx.destination);
    this.hit.connect(this.ctx.destination);
    this.bank = new Map();
    this.samples = new Set();
    this.ctx.addEventListener('statechange', () => {
      if (this.ctx.state === 'running') this.outputClock = null;
    });
    this.universalOffset = 0;
  }
  get hitsoundKits() {
    return [...skinFiles.keys()].filter((kit) => this.skinSamples.has(kit)).concat(synthesizedKits);
  }
  async loadSkinSamples() {
    await Promise.allSettled(
      [...skinFiles].map(async ([kit, file]) => {
        const response = await fetch(file);
        if (!response.ok) throw Error(kit + ' hitsound could not be loaded.');
        this.skinSamples.set(kit, await this.ctx.decodeAudioData(await response.arrayBuffer()));
      })
    );
  }
  unlock() {
    if (this.waking) return this.waking;
    const now = performance.now();
    if (this.lastRequestAt != null && now - this.lastRequestAt > 30000) this.checkClockOnUnlock = true;
    this.lastRequestAt = now;
    if (this.ctx.state === 'running' && !this.checkClockOnUnlock) return Promise.resolve();
    this.waking = this.wake().finally(() => {
      this.waking = null;
    });
    return this.waking;
  }
  async wake() {
    // WebKit can leave resume pending while another app owns the audio device.
    // Release the transport controls so the player can try again.
    let timer;
    try {
      const resume = async () => {
        if (this.ctx.state === 'running' && this.checkClockOnUnlock) {
          const before = this.ctx.currentTime;
          await new Promise((resolve) => setTimeout(resolve, 100));
          if (this.ctx.state === 'running' && this.ctx.currentTime === before) await this.ctx.suspend();
        }
        if (this.ctx.state !== 'running') await this.ctx.resume();
      };
      await Promise.race([
        resume(),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(Error('Audio is unavailable. Try playback again.')), 4000);
        }),
      ]);
      if (this.ctx.state !== 'running') throw Error('Audio is interrupted. Try playback again.');
      this.checkClockOnUnlock = false;
      this.wakeFailed = false;
    } catch (error) {
      this.wakeFailed = true;
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }
  prepareSource(buffer, rate, testingBpm) {
    this.stop();
    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = rate;
    source.connect(testingBpm ? this.testBacking : this.music);
    this.source = source;
    this.rate = rate;
    return source;
  }
  startEditor(buffer, ms, rate, { countIn = 0, testingBpm = false, repeat = null } = {}) {
    const source = this.prepareSource(buffer, rate, testingBpm);
    // Gameplay calibration must never move the editor away from an audio sample.
    this.offset = ms;
    this.anchor = this.ctx.currentTime + 0.02 + countIn;
    this.editor = new EditorClock(this.anchor, ms, rate);
    this.editorVoices = new Map();
    this.countIn = countIn;
    this.repeat = repeat;
    if (repeat) {
      source.loop = true;
      source.loopStart = repeat.a / 1000;
      source.loopEnd = repeat.b / 1000;
      this.loopCursor = ms;
    }
    if (ms < buffer.duration * 1000) source.start(this.anchor, ms / 1000);
  }
  editorMusicTime(at = this.outputTime()) {
    const position = this.editor.position(at);
    const ms = this.countIn ? position : Math.max(this.offset, position);
    return loopTime(ms, this.repeat);
  }
  recordingTime(eventTime) {
    // Calibration measures real input milliseconds against audible output.
    // Correct before converting to song time, even across a rate change.
    const at = this.outputTime(eventTime) + this.universalOffset / 1000;
    return this.editor.position(at);
  }
  changeEditorRate(rate) {
    // Switch on a future audio block. Keep the song playing and replace only
    // clicks and hits scheduled at or beyond that boundary.
    const block = (this.ctx.renderQuantumSize || 128) / this.ctx.sampleRate;
    const when = Math.ceil(Math.max(this.anchor, this.ctx.currentTime + 0.012) / block) * block;
    this.source.playbackRate.setValueAtTime(rate, when);
    const ms = this.editor.changeRate(when, rate);
    this.rate = rate;
    for (const [voice, start] of this.editorVoices) {
      if (start >= when) {
        voice.stop();
        this.editorVoices.delete(voice);
      }
    }
    if (this.repeat) this.loopCursor = ms;
    return ms;
  }
  start(buffer, ms, rate = 1, delay = 0, testingBpm = false) {
    const source = this.prepareSource(buffer, rate, testingBpm);
    // The chart stays on the transport clock. Shift the actual soundtrack against it.
    // Protect the first sample when a negative offset needs a lead-in from song start.
    const shift = this.universalOffset / 1000,
      current = this.ctx.currentTime;
    this.anchor = current + Math.max(delay, ms === 0 ? -shift : 0);
    this.offset = ms;
    this.resuming = ms > 0 && delay === 0;
    const when = Math.max(current, this.anchor + Math.min(0, shift), this.timeForNote(0));
    const mediaPosition = (when - this.timeForNote(0)) * rate;
    if (mediaPosition < buffer.duration) source.start(when, Math.max(0, mediaPosition));
  }
  stop() {
    this.editor = null;
    this.editorVoices = null;
    this.repeat = null;
    for (const sample of this.samples) {
      sample.stop();
      sample.disconnect();
    }
    this.samples.clear();
    if (this.source) {
      try {
        this.source.stop();
      } catch {}
      this.source.disconnect();
      this.source = null;
    }
  }
  outputTime(eventTime) {
    const current = this.ctx.currentTime;
    if (this.ctx.state && this.ctx.state !== 'running')
      return Math.max(0, current - (this.outputClock?.lag ?? 0));
    const now = performance.now();
    const stamp = this.ctx.getOutputTimestamp?.();
    const age = now - stamp?.performanceTime;
    const valid =
      stamp?.performanceTime > 0 &&
      age >= 0 &&
      age < 250 &&
      Number.isFinite(stamp.contextTime) &&
      stamp.contextTime >= 0 &&
      stamp.contextTime <= current;
    const clock = (this.outputClock ??= { at: null, rendered: 0, heard: 0, stamp: -Infinity, lag: null });
    const fresh = valid && stamp.performanceTime > clock.stamp;
    // Track each playback frame even when the device stops reporting timestamps.
    // The first returning report can be noisy and should not instantly move the lanes.
    const reportedLag = (this.ctx.outputLatency || 0) + (this.ctx.baseLatency || 0);
    let target = current - (clock.lag ?? reportedLag);
    if (fresh) {
      target = Math.min(current, stamp.contextTime + age / 1000);
      clock.stamp = stamp.performanceTime;
    } else if (valid && stamp.performanceTime === clock.stamp) {
      target = Math.min(current, stamp.contextTime + age / 1000);
    }
    const elapsed = (now - clock.at) / 1000;
    let heard = target;
    const renderElapsed = current - clock.rendered;
    if (clock.at !== null && elapsed >= 0 && elapsed < 0.5 && Math.abs(renderElapsed - elapsed) < 0.25) {
      const predicted = clock.heard + elapsed;
      const correction = Math.max(-elapsed * 0.1, Math.min(elapsed * 0.1, target - predicted));
      heard = predicted + correction;
    }
    heard = Math.max(0, Math.min(current, heard));
    clock.at = now;
    clock.rendered = current;
    clock.heard = heard;
    if (fresh) clock.lag = current - heard;
    const event = Number.isFinite(eventTime) && eventTime >= 0 && eventTime <= now ? eventTime : now;
    return Math.max(0, heard + (event - now) / 1000);
  }
  now(eventTime) {
    if (this.editor) return this.editorMusicTime(this.outputTime(eventTime));
    const elapsed = this.outputTime(eventTime) - this.anchor;
    // On resume the new audio must travel through the output buffer. Hold at the
    // paused beat until it arrives instead of drawing the last few notes twice.
    const chart = this.offset + 1000 * (this.resuming ? Math.max(0, elapsed) : elapsed) * this.rate;
    return chart;
  }
  timeForNote(noteTime) {
    if (this.editor) return this.editor.timeForNote(noteTime);
    return this.anchor + (noteTime - this.offset) / (1000 * this.rate) + this.universalOffset / 1000;
  }
  musicPosition(chartTime) {
    if (this.editor) return chartTime;
    return beatmapTime(chartTime, -this.universalOffset, this.rate);
  }
  tapTime(stamp, offset = this.universalOffset) {
    // Never predict a live input. Include elapsed event-delivery time when scheduling it.
    const time = this.ctx.currentTime;
    if (offset <= 0) return time;
    const eventClock = stamp == null ? this.outputTime() : this.outputTime(stamp);
    return Math.max(time, eventClock + offset / 1000);
  }
  kitBuffer(kit, downbeat = false) {
    if (skinFiles.has(kit)) {
      const sample = this.skinSamples.get(kit);
      if (!sample) throw Error(kit + ' hitsound is unavailable.');
      return sample;
    }
    const key = kit + (downbeat ? '1' : '0');
    let buf = this.bank.get(key);
    if (!buf) {
      const click = clickKits[kit],
        sr = this.ctx.sampleRate;
      const duration = click ? click.decay * 6 : kit === 'Glass' ? 0.095 : 0.052;
      buf = this.ctx.createBuffer(1, Math.floor(sr * duration), sr);
      const arr = buf.getChannelData(0);
      let seed = 12345;
      for (let i = 0; i < arr.length; i++) {
        const t = i / sr;
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        if (click) {
          // Damped, slightly inharmonic resonances and a short filtered attack.
          const phase = 2 * Math.PI * click.pitch * (downbeat ? 1.18 : 1) * t;
          const tone = Math.sin(phase) * 0.47 + Math.sin(phase * click.ring) * 0.19;
          const body = 0.25 * Math.sin(2 * Math.PI * click.bass * t) * Math.exp(-t / 0.009);
          const noise = click.noise * (seed / 2147483648 - 1) * Math.exp(-t / 0.0012);
          arr[i] =
            (tone * Math.exp(-t / click.decay) + body + noise) *
            Math.min(1, t / 0.0006, (duration - t) / 0.003) *
            0.85;
          continue;
        }
        const freq = downbeat ? 1450 : 1050,
          phase = t * freq * 2 * Math.PI;
        const signal =
          kit === 'Glass'
            ? Math.sin(phase) * 0.8 + Math.sin(phase * 2.34) * 0.2
            : kit === 'Rim'
              ? Math.sin(phase * 1.35) * 0.4 + ((seed / 4294967296) * 2 - 1) * 0.6
              : (Math.asin(Math.sin(phase * 0.76)) * 2) / Math.PI;
        arr[i] =
          signal *
          0.48 *
          Math.min(1, t / 0.0018) *
          Math.exp(-t / (duration / 5)) *
          Math.min(1, (duration - t) / 0.005);
      }
      this.bank.set(key, buf);
    }
    return buf;
  }
  sample(buffer, volume = 1, when = this.tapTime(), output = this.hit) {
    const src = this.ctx.createBufferSource(),
      gain = this.ctx.createGain();
    gain.gain.value = volume;
    src.buffer = buffer;
    src.connect(gain);
    gain.connect(output);
    this.samples.add(src);
    if (this.editorVoices) this.editorVoices.set(src, when);
    src.start(Math.max(when, this.ctx.currentTime));
    src.onended = () => {
      this.samples.delete(src);
      this.editorVoices?.delete(src);
      src.disconnect();
      gain.disconnect();
    };
    return src;
  }
  testBeat(accent, when) {
    return this.sample(this.kitBuffer('Glass', accent), accent ? 1.45 : 1.32, when, this.ctx.destination);
  }
  sound(kit, accent = false, when) {
    return this.sample(this.kitBuffer(kit, accent), 1, when);
  }
}
export function analyzeBuffer(buffer) {
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, i) =>
    buffer.getChannelData(i).slice()
  );
  return new Promise((res, rej) => {
    const worker = new Worker(new URL('./analysis.js', import.meta.url), { type: 'module' });
    worker.onmessage = (e) => {
      worker.terminate();
      e.data.error ? rej(Error(e.data.error)) : res(e.data);
    };
    worker.onerror = (e) => {
      worker.terminate();
      rej(Error(e.message));
    };
    worker.postMessage(
      { samples: channels, rate: buffer.sampleRate },
      channels.map((ch) => ch.buffer)
    );
  });
}
