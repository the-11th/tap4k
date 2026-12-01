export class StudioAudio {
  constructor() {
    this.ctx = new AudioContext();
    this.music = this.ctx.createGain();
    this.hit = this.ctx.createGain();
    this.music.connect(this.ctx.destination);
    this.hit.connect(this.ctx.destination);
    this.bank = new Map()
  }
  async unlock() {
    await this.ctx.resume()
  }
  start(buffer, ms, rate = 1, delay = 0) {
    this.stop();
    const a = this.ctx.createBufferSource();
    a.buffer = buffer;
    a.playbackRate.value = rate;
    this.rate = rate;
    a.connect(this.music);
    this.anchor = this.ctx.currentTime + delay;
    this.offset = ms;
    this.source = a;
    a.start(this.anchor, ms / 1000)
  }
  stop() {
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
  kitBuffer(kit, downbeat = false) {
    const key = kit + (downbeat ? '1' : '0');
    let buf = this.bank.get(key);
    if (!buf) {
      const sr = this.ctx.sampleRate, duration = kit === 'Glass' ? .095 : .052;
      buf = this.ctx.createBuffer(1, Math.floor(sr * duration), sr);
      const arr = buf.getChannelData(0);
      let seed = 12345;
      for (let i = 0; i < arr.length; i++) {
        const t = i / sr;
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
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
  sample(buffer, volume = 1) {
    const src = this.ctx.createBufferSource(), gain = this.ctx.createGain();
    gain.gain.value = volume;
    src.buffer = buffer;
    src.connect(gain);
    gain.connect(this.hit);
    src.start();
    src.onended = () => {
      src.disconnect();
      gain.disconnect()
    }
  }
  sound(kit, accent = false) {
    this.sample(this.kitBuffer(kit, accent))
  }
}
export function analyzeBuffer(buffer) {
  const a = new Float32Array(buffer.length);
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const ch = buffer.getChannelData(c);
    for (let i = 0; i < a.length; i++) a[i] += ch[i] / buffer.numberOfChannels
  }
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
    worker.postMessage({samples: a, rate: buffer.sampleRate}, [a.buffer])
  })
}
