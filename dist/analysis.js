// Use an onset envelope sampled at roughly 200 Hz. Adjacent stereo samples are
// combined by the decoder before this worker receives its mono input.
export function analyze(samples, sr) {
  const hop = Math.max(1, Math.round(sr / 200)), rate = sr / hop,
        n = Math.ceil(samples.length / hop), env = new Float32Array(n);
  const waveform = new Float32Array(360);
  let low = 0, prevLow = 0, prevHigh = 0, mean = 0;
  const alpha = 1 - Math.exp(-2 * Math.PI * 180 / sr);
  for (let f = 0; f < n; f++) {
    let bass = 0, high = 0, peak = 0;
    for (let i = f * hop; i < Math.min(samples.length, (f + 1) * hop); i++) {
      const s = samples[i];
      low += alpha * (s - low);
      bass += low * low;
      high += (s - low) ** 2;
      peak = Math.max(peak, Math.abs(s))
    }
    const l = Math.log1p(40 * Math.sqrt(bass / hop)), h = Math.log1p(30 * Math.sqrt(high / hop));
    env[f] = Math.max(0, l - prevLow) * 1.8 + Math.max(0, h - prevHigh);
    prevLow = l;
    prevHigh = h;
    mean += env[f];
    const j = Math.floor(f / n * waveform.length);
    waveform[j] = Math.max(waveform[j], peak);
  }
  mean /= n;
  const peaks = [];
  let last = -9;
  for (let i = 1; i < n - 1; i++)
    if (env[i] >= env[i - 1] && env[i] > env[i + 1] && env[i] > Math.max(.015, mean * 1.6)) {
      if (i - last > 5) {
        peaks.push(i);
        last = i
      } else if (env[i] > env[last]) {
        peaks[peaks.length - 1] = i;
        last = i
      }
    }
  if (peaks.length < 5 || n / rate < 2) return {waveform, bpm: null, offset: 0, confidence: 0};
  // Vote for consistent intervals spanning both neighboring and distant onsets.
  const votes = new Float64Array(1801);
  for (let i = 0; i < peaks.length; i++)
    for (let j = i + 1; j < peaks.length && peaks[j] - peaks[i] < rate * 4; j++) {
      const dt = (peaks[j] - peaks[i]) / rate;
      for (let count = 1; count <= 8; count++) {
        const bpm = 60 * count / dt;
        if (bpm < 55 || bpm > 235) continue;
        const center = Math.round((bpm - 55) * 10),
              weight = Math.sqrt(env[peaks[i]] * env[peaks[j]]) / Math.sqrt(count);
        for (let d = -10; d <= 10; d++) {
          const k = center + d;
          if (k >= 0 && k < votes.length) votes[k] += weight * (1 - Math.abs(d) / 11)
        }
      }
    }
  const candidates = [];
  for (let i = 1; i < votes.length - 1; i++)
    if (votes[i] >= votes[i - 1] && votes[i] > votes[i + 1]) candidates.push(i);
  candidates.sort((a, b) => votes[b] - votes[a]);
  const strongest = [];
  for (const v of candidates) {
    if (strongest.every(x => Math.abs(x - v) > 22)) strongest.push(v);
    if (strongest.length === 7) break
  }
  const sampled = peaks.filter((_, i) => i % Math.max(1, Math.floor(peaks.length / 1500)) === 0);
  let best = {score: -1, bpm: null, offset: 0, confidence: 0};
  for (const v of strongest)
    for (let delta = -.85; delta <= .86; delta += .05) {
      const bpm = 55 + v / 10 + delta, period = rate * 60 / bpm;
      let x = 0, y = 0, w = 0;
      for (const i of sampled) {
        const angle = i / period * Math.PI * 2, amp = env[i];
        x += Math.cos(angle) * amp;
        y += Math.sin(angle) * amp;
        w += amp
      }
      const concentration = Math.hypot(x, y) / w;
      const score = (.18 + concentration) * Math.sqrt(votes[v] / votes[strongest[0]]) *
          (bpm >= 75 && bpm <= 175 ? 1 : .91);
      if (score > best.score) {
        let offset = ((Math.atan2(y, x) / (Math.PI * 2) + 1) % 1) * 60000 / bpm;
        if (offset > 60000 / bpm - 12) offset = 0;
        best = {
          score,
          bpm: Math.round(bpm * 100) / 100,
          offset: Math.round(offset),
          confidence: concentration
        }
      }
    }
  // The circular mean can drift toward syncopated offbeats. Align its phase
  // with the densest cluster of actual attacks in the surrounding quarter beat.
  if (best.bpm) {
    const period = 60000 / best.bpm, bins = Math.max(12, Math.round(period / 4)),
          hist = new Float64Array(bins);
    for (const i of sampled) {
      const bin = Math.round(((i * 1000 / rate) % period) / period * bins) % bins;
      for (let d = -3; d <= 3; d++) hist[(bin + d + bins) % bins] += env[i] * (4 - Math.abs(d));
    }
    let strongestBin = -1;
    for (let j = 0; j < bins; j++) {
      const delta = Math.abs(j / bins * period - best.offset);
      if (Math.min(delta, period - delta) < period / 5 &&
          (strongestBin < 0 || hist[j] > hist[strongestBin]))
        strongestBin = j;
    }
    if (strongestBin >= 0) best.offset = Math.round(strongestBin / bins * period);
  }
  return {waveform, bpm: best.bpm, offset: best.offset, confidence: best.confidence};
}
if (typeof self !== 'undefined' && typeof document === 'undefined')
  self.onmessage = e => {
    try {
      self.postMessage(analyze(e.data.samples, e.data.rate))
    } catch (error) {
      self.postMessage({error: error.message})
    }
  };
