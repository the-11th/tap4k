const halfBins = 20;
const binCount = halfBins * 2 + 1;

// Keep a compact histogram across launches. The correction uses the unbinned
// signed key-down errors in real milliseconds, including the first part of the run.
export function playTiming(errors, offset) {
  if (!errors.length) return null;
  let sum = 0,
    peak = 0;
  for (const error of errors) {
    sum += error;
    peak = Math.max(peak, Math.abs(error));
  }
  const step = Math.max(2, Math.ceil(peak / halfBins));
  const bins = Array(binCount).fill(0);
  for (const error of errors) bins[halfBins + Math.round(error / step)]++;
  return { offset, mean: sum / errors.length, step, bins };
}

export function validTiming(data) {
  return (
    Number.isInteger(data?.offset) &&
    Math.abs(data.offset) <= 500 &&
    Number.isFinite(data.mean) &&
    Number.isInteger(data.step) &&
    data.step > 0 &&
    Array.isArray(data.bins) &&
    data.bins.length === binCount &&
    data.bins.every((n) => Number.isSafeInteger(n) && n >= 0) &&
    data.bins.some((n) => n > 0)
  );
}

export function recenteredOffset({ offset, mean }) {
  return Math.max(-500, Math.min(500, Math.round(offset - mean))) || 0;
}

function signed(ms) {
  return (ms > 0 ? '+' : ms < 0 ? '−' : '') + Math.abs(ms);
}

export function renderPlayTiming(root, timing, current, apply, quick = false) {
  const { bins, mean, step } = timing;
  const count = bins.reduce((a, b) => a + b);
  const target = recenteredOffset(timing);
  const direction =
    Math.abs(mean) < 0.05 ? 'On time' : Math.abs(mean).toFixed(1) + ' ms ' + (mean < 0 ? 'early' : 'late');
  const extent = halfBins * step;
  root.innerHTML = `
    <div class="timing-summary"><strong>Mean · ${direction}</strong>
      <span>${count} ${count === 1 ? 'hit' : 'hits'}</span></div>
    <div class="timing-plot" role="img" aria-label="Keypress timing distribution. Mean ${direction}."></div>
    <div class="timing-axis"><span>−${extent} ms</span><span>0</span><span>+${extent} ms</span></div>
    <div class="timing-offset"><span>Timing offset</span><strong>${signed(current)} → ${signed(target)} ms</strong></div>
    <button type="button" class="btn bright"></button>`;
  const plot = root.querySelector('.timing-plot');
  const max = Math.max(...bins);
  bins.forEach((n, i) => {
    const bar = document.createElement('span');
    const ms = (i - halfBins) * step;
    bar.style.height = n ? Math.max(4, (n * 100) / max) + '%' : '0';
    bar.title = signed(ms) + ' ms · ' + n + (n === 1 ? ' hit' : ' hits');
    plot.append(bar);
  });
  plot.style.setProperty('--mean', 50 + (100 * mean) / (binCount * step) + '%');
  const button = root.querySelector('button');
  button.disabled = current === target;
  button.textContent = button.disabled ? 'Offset already set' : quick ? 'Apply & restart' : 'Apply offset';
  button.onclick = () => apply(target);
}
