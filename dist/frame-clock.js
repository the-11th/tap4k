// WebKit runs the ordinary animation loop. During Mac gameplay the window's
// display link can supply a finer cadence; only one source owns the next draw.
export class FrameClock {
  constructor(draw, host = window) {
    this.host = host;
    this.draw = draw;
    this.bridge = host.webkit?.messageHandlers?.displayClock;
    this.pending = null;
    this.running = false;
    this.lastNative = -Infinity;
    host.tap4kDisplayFrame = () => {
      if (!this.running) return;
      if (this.pending !== null) host.cancelAnimationFrame(this.pending);
      this.pending = null;
      this.lastNative = host.performance.now();
      this.draw(this.lastNative);
    };
  }

  requestFallback() {
    if (this.pending !== null || this.host.performance.now() - this.lastNative < 100) return;
    const id = this.host.requestAnimationFrame((time) => {
      if (this.pending !== id) return; // A native frame may have superseded this callback.
      this.pending = null;
      this.draw(time);
      this.requestFallback();
    });
    this.pending = id;
  }

  setPlaying(active) {
    if (!this.bridge || active === this.running) return;
    this.running = active;
    this.lastNative = -Infinity;
    if (active) {
      this.watchdog = this.host.setInterval(() => this.requestFallback(), 100);
    } else {
      this.host.clearInterval(this.watchdog);
    }
    try {
      this.bridge.postMessage(active);
    } catch {}
    this.requestFallback();
  }
}

export class FrameRateCounter {
  constructor(label) {
    this.label = label;
    this.active = false;
  }

  setActive(active) {
    if (this.active === active) return;
    this.active = active;
    this.label.hidden = !active;
    this.label.textContent = '— FPS';
    this.start = null;
    this.frames = 0;
  }

  rendered(time) {
    if (!this.active) return;
    if (this.start === null) {
      this.start = time;
      return;
    }
    this.frames++;
    const elapsed = time - this.start;
    if (elapsed < 500) return;
    const reading = Math.round((this.frames * 1000) / elapsed) + ' FPS';
    if (reading !== this.label.textContent) this.label.textContent = reading;
    this.start = time;
    this.frames = 0;
  }
}
