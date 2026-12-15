// A running Web Audio clock can outlive the Core Audio connection on macOS.
// WebKit shares an output between contexts at the same sample rate, even
// across close(). Use the other standard rate on recovery to get a separate
// destination. Web Audio resamples existing buffers without changing song time.
const idleMs = 30000;

function openContext(previousRate) {
  const options = { latencyHint: 'interactive' };
  if (previousRate) {
    const sampleRate = previousRate === 48000 ? 44100 : 48000;
    try {
      return new AudioContext({ ...options, sampleRate });
    } catch (error) {
      if (error.name !== 'NotSupportedError') throw error;
    }
  }
  return new AudioContext(options);
}

export class AudioOutput {
  constructor({ desktop, create, active, onStateChange, open = openContext }) {
    this.desktop = desktop;
    this.create = create;
    this.active = active;
    this.onStateChange = onStateChange;
    this.open = open;
  }

  invalidate() {
    this.stale = true;
  }

  get needsReset() {
    return this.stale || this.mixer?.wakeFailed || this.mixer?.ctx.state === 'closed';
  }

  replace() {
    const previous = this.mixer;
    const ctx = this.open(this.desktop ? previous?.ctx.sampleRate : undefined);
    const next = this.create(ctx, previous);
    this.mixer = next;
    this.stale = false;
    if (this.onStateChange) ctx.addEventListener('statechange', this.onStateChange);
    if (previous) {
      if (this.onStateChange) previous.ctx.removeEventListener('statechange', this.onStateChange);
      previous.stop();
      if (previous.ctx.state !== 'closed') previous.ctx.close().catch(() => {});
    }
    this.touch();
    return next;
  }

  // Only arm a timer on the Mac. No polling on frame, input or audio callbacks.
  touch() {
    if (!this.desktop) return;
    this.lastUse = Date.now();
    clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => {
      if (this.active()) return this.touch();
      this.invalidate();
      const { ctx } = this.mixer;
      if (ctx.state === 'running') ctx.suspend().catch(() => {});
    }, idleMs);
  }

  prepare() {
    if (!this.mixer) return this.replace();
    // A sleeping computer may not run the idle timer before the first click.
    const idle = this.desktop && Date.now() - this.lastUse >= idleMs;
    if ((idle || this.needsReset) && !this.active()) return this.replace();
    this.touch();
    return this.mixer;
  }
}
