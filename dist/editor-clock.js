// One reversible mapping between AudioContext seconds and unwrapped song
// milliseconds. Keep previous rates for audio already in the output buffer.
export class EditorClock {
  constructor(when, ms, rate) {
    this.segments = [{ when, ms, rate }];
  }

  position(at) {
    let i = this.segments.length - 1;
    while (i && at < this.segments[i].when) i--;
    const segment = this.segments[i];
    return segment.ms + (at - segment.when) * 1000 * segment.rate;
  }

  timeForNote(ms) {
    let i = this.segments.length - 1;
    while (i && ms < this.segments[i].ms) i--;
    const segment = this.segments[i];
    return segment.when + (ms - segment.ms) / (1000 * segment.rate);
  }

  changeRate(when, rate) {
    const ms = this.position(when);
    while (this.segments.length > 1 && this.segments.at(-1).when >= when) this.segments.pop();
    this.segments.push({ when, ms, rate });
    return ms;
  }
}
