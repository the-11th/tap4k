// All positions use real milliseconds. Hold releases can use 1.5× the tap window.
export class HitErrorMeter {
  constructor(root) {
    this.bands = root.querySelector('#errorBands');
    this.ticks = root.querySelector('#errorTicks');
    this.mean = root.querySelector('#errorMean');
    this.summary = root.querySelector('title');
  }

  reset(windows, hasHolds) {
    this.recent = [];
    this.extent = windows[5] * (hasHolds ? 1.5 : 1);
    this.ticks.replaceChildren();
    this.mean.setAttribute('visibility', 'hidden');
    this.summary.textContent = 'Hit error meter. Centre is on time.';
    const colors = ['#719eb5', '#557f83', '#5b7066', '#7d6e52', '#745a50', '#594550'];
    const bands = [];
    for (let i = windows.length - 1; i >= 0; i--) {
      const rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
      const x = this.position(-windows[i]);
      rect.setAttribute('x', x);
      rect.setAttribute('width', 240 - 2 * x);
      rect.setAttribute('y', 11);
      rect.setAttribute('height', 5);
      rect.setAttribute('fill', colors[i]);
      bands.push(rect);
    }
    this.bands.replaceChildren(...bands);
  }

  position(ms) {
    return 120 + 117 * Math.max(-1, Math.min(1, ms / this.extent));
  }

  add(error) {
    this.recent.push(error);
    if (this.recent.length > 16) this.recent.shift();
    const average = this.recent.reduce((sum, e) => sum + e, 0) / this.recent.length;
    this.mean.setAttribute('transform', 'translate(' + this.position(average) + ' 0)');
    this.mean.setAttribute('visibility', 'visible');
    this.summary.textContent = 'Hit error ' + Math.round(error) + ' ms. Recent average ' +
        Math.round(average) + ' ms.';
    const tick = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    const x = this.position(error);
    tick.setAttribute('x1', x);
    tick.setAttribute('x2', x);
    tick.setAttribute('y1', 8);
    tick.setAttribute('y2', 19);
    tick.addEventListener('animationend', () => tick.remove(), {once: true});
    if (this.ticks.childElementCount >= 64) this.ticks.firstElementChild.remove();
    this.ticks.append(tick);
  }
}
