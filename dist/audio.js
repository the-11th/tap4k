import {beatmapTime} from './offset.js';

const clickKits = {
  'Porcelain': {pitch: 1220, decay: .007, ring: 2.27, bass: 470, noise: .15},
  'Soft Pop': {pitch: 890, decay: .009, ring: 1.78, bass: 330, noise: .08},
  'Maple Block': {pitch: 680, decay: .012, ring: 2.62, bass: 205, noise: .09},
  'Switch Click': {pitch: 2150, decay: .003, ring: 1.46, bass: 720, noise: .45},
  'Muted Bell': {pitch: 1510, decay: .015, ring: 3.83, bass: 550, noise: .025},
  'Dry Tick': {pitch: 1680, decay: .0045, ring: 2.71, bass: 590, noise: .28}
};
export const synthesizedKits = [...Object.keys(clickKits), 'Soft', 'Rim', 'Glass'];
export const hitsoundKits = ['WhiteCat', ...synthesizedKits];

export class StudioAudio {
  constructor(context = new AudioContext({latencyHint: 'interactive'})) {
    this.ctx = context;
    this.music = this.ctx.createGain();
    this.hit = this.ctx.createGain();
    this.testBacking = this.ctx.createGain();
    this.testBacking.gain.value = .30;
    this.testBacking.connect(this.music);
    this.music.connect(this.ctx.destination);
    this.hit.connect(this.ctx.destination);
    this.bank = new Map();
    this.samples = new Set();
    this.universalOffset = 0
  }
  async loadWhiteCat() {
    const response = await fetch('./assets/whitecat-hitnormal.wav');
    if (!response.ok) throw Error('WhiteCat hitsound could not be loaded.');
    this.whiteCat = await this.ctx.decodeAudioData(await response.arrayBuffer());
  }
  async unlock() {
    await this.ctx.resume()
  }
  start(buffer, ms, rate = 1, delay = 0, testingBpm = false) {
    this.stop();
    const a = this.ctx.createBufferSource();
    a.buffer = buffer;
    a.playbackRate.value = rate;
    this.rate = rate;
    a.connect(testingBpm ? this.testBacking : this.music);
    // The chart stays on the transport clock. Shift the actual soundtrack against it.
    // Protect the first sample when a negative offset needs a lead-in from song start.
    const shift = this.universalOffset / 1000, current = this.ctx.currentTime;
    this.anchor = current + Math.max(delay, ms === 0 ? -shift : 0);
    this.offset = ms;
    this.source = a;
    const when = Math.max(current, this.anchor + Math.min(0, shift), this.timeForNote(0));
    const mediaPosition = (when - this.timeForNote(0)) * rate;
    if (mediaPosition < buffer.duration) a.start(when, Math.max(0, mediaPosition))
  }
  stop() {
    for (const sample of this.samples) {
      sample.stop();
      sample.disconnect();
    }
    this.samples.clear();
    if (this.source) {
      try {
        this.source.stop()
      } catch {
      }
      this.source.disconnect();
      this.source = null
    }
  }
  outputTime(eventTime) {
    let t = this.ctx.currentTime;
    if (this.ctx.getOutputTimestamp) {
      const stamp = this.ctx.getOutputTimestamp();
      if (stamp.performanceTime > 0)
        t = stamp.contextTime + ((eventTime ?? performance.now()) - stamp.performanceTime) / 1000
    } else if (eventTime)
      t += (eventTime - performance.now()) / 1000;
    return t;
  }
  now(eventTime) {
    return this.offset + 1000 * (this.outputTime(eventTime) - this.anchor) * this.rate
  }
  timeForNote(noteTime) {
    return this.anchor + (noteTime - this.offset) / (1000 * this.rate) + this.universalOffset / 1000;
  }
  musicPosition(chartTime) {
    return beatmapTime(chartTime, -this.universalOffset, this.rate);
  }
  tapTime(stamp) {
    // Never predict a live input. Include elapsed event-delivery time when scheduling it.
    const time = this.ctx.currentTime;
    if (this.universalOffset <= 0) return time;
    const eventClock = stamp == null ? this.outputTime() : this.outputTime(stamp);
    return Math.max(time, eventClock + this.universalOffset / 1000);
  }
  kitBuffer(kit, downbeat = false) {
    if (kit === 'WhiteCat') {
      if (!this.whiteCat) throw Error('WhiteCat hitsound is unavailable.');
      return this.whiteCat;
    }
    const key = kit + (downbeat ? '1' : '0');
    let buf = this.bank.get(key);
    if (!buf) {
      const click = clickKits[kit], sr = this.ctx.sampleRate;
      const duration = click ? click.decay * 6 : kit === 'Glass' ? .095 : .052;
      buf = this.ctx.createBuffer(1, Math.floor(sr * duration), sr);
      const arr = buf.getChannelData(0);
      let seed = 12345;
      for (let i = 0; i < arr.length; i++) {
        const t = i / sr;
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        if (click) {
          // Damped, slightly inharmonic resonances and a short filtered attack.
          const phase = 2 * Math.PI * click.pitch * (downbeat ? 1.18 : 1) * t;
          const tone = Math.sin(phase) * .47 + Math.sin(phase * click.ring) * .19;
          const body = .25 * Math.sin(2 * Math.PI * click.bass * t) * Math.exp(-t / .009);
          const noise = click.noise * (seed / 2147483648 - 1) * Math.exp(-t / .0012);
          arr[i] = (tone * Math.exp(-t / click.decay) + body + noise) *
              Math.min(1, t / .0006, (duration - t) / .003) * .85;
          continue;
        }
        const freq = downbeat ? 1450 : 1050, phase = t * freq * 2 * Math.PI;
        const signal = kit === 'Glass' ? Math.sin(phase) * .8 + Math.sin(phase * 2.34) * .2 :
            kit === 'Rim' ? Math.sin(phase * 1.35) * .4 + ((seed / 4294967296) * 2 - 1) * .6 :
                            Math.asin(Math.sin(phase * .76)) * 2 / Math.PI;
        arr[i] = signal * .48 * Math.min(1, t / .0018) * Math.exp(-t / (duration / 5)) *
            Math.min(1, (duration - t) / .005)
      }
      this.bank.set(key, buf)
    }
    return buf
  }
  sample(buffer, volume = 1, when = this.tapTime(), output = this.hit) {
    const src = this.ctx.createBufferSource(), gain = this.ctx.createGain();
    gain.gain.value = volume;
    src.buffer = buffer;
    src.connect(gain);
    gain.connect(output);
    this.samples.add(src);
    src.start(Math.max(when, this.ctx.currentTime));
    src.onended = () => {
      this.samples.delete(src);
      src.disconnect();
      gain.disconnect()
    };
    return src;
  }
  testBeat(accent, when) {
    return this.sample(this.kitBuffer('Glass', accent), accent ? 1.45 : 1.32, when, this.ctx.destination);
  }
  sound(kit, accent = false, when) {
    return this.sample(this.kitBuffer(kit, accent), 1, when)
  }
}
export function analyzeBuffer(buffer) {
  const channels = Array.from({length:buffer.numberOfChannels}, (_, i) => buffer.getChannelData(i).slice());
  return new Promise((res, rej) => {
    const worker = new Worker(new URL('./analysis.js', import.meta.url), {type: 'module'});
    worker.onmessage = e => {
      worker.terminate();
      e.data.error ? rej(Error(e.data.error)) : res(e.data)
    };
    worker.onerror = e => {
      worker.terminate();
      rej(Error(e.message))
    };
    worker.postMessage({samples: channels, rate: buffer.sampleRate}, channels.map(ch => ch.buffer))
  })
}
