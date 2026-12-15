// Measure attacks per channel before combining them so stereo phase cannot cancel a beat.
function measureAttacks(samples, sr) {
  const channels = Array.isArray(samples) ? samples : [samples];
  const hop = Math.max(1, Math.round(sr / 200)),
    rate = sr / hop;
  const length = channels[0].length,
    n = Math.ceil(length / hop);
  const env = new Float32Array(n),
    waveform = new Float32Array(360);
  const bands = Array.from({ length: 3 }, () => new Float32Array(n));
  const midAlpha = 1 - Math.exp((-2 * Math.PI * 1900) / sr);
  const peakLevel = new Float32Array(n);
  const alpha = 1 - Math.exp((-2 * Math.PI * 180) / sr);
  for (const channel of channels) {
    let low = 0,
      mid = 0,
      prevLow = 0,
      prevHigh = 0;
    for (let f = 0; f < n; f++) {
      let bass = 0,
        high = 0,
        middle = 0,
        treble = 0,
        peak = 0;
      for (let i = f * hop; i < Math.min(length, (f + 1) * hop); i++) {
        const sample = channel[i];
        low += alpha * (sample - low);
        mid += midAlpha * (sample - mid);
        middle += (mid - low) ** 2;
        treble += (sample - mid) ** 2;
        bass += low * low;
        high += (sample - low) ** 2;
        peak = Math.max(peak, Math.abs(sample));
      }
      const l = Math.log1p(40 * Math.sqrt(bass / hop)),
        h = Math.log1p(30 * Math.sqrt(high / hop));
      bands[0][f] += bass;
      bands[1][f] += middle;
      bands[2][f] += treble;
      env[f] += (Math.max(0, l - prevLow) * 1.8 + Math.max(0, h - prevHigh)) / channels.length;
      prevLow = l;
      prevHigh = h;
      peakLevel[f] = Math.max(peakLevel[f], peak);
      const bin = Math.floor((f / n) * waveform.length);
      waveform[bin] = Math.max(waveform[bin], peak);
    }
  }
  const frames = [];
  let localMean = 0;
  for (let i = 0; i < n - 1; i++) {
    if (env[i] >= (env[i - 1] || 0) && env[i] > env[i + 1] && env[i] > Math.max(0.006, localMean * 1.6)) {
      if (!frames.length || i - frames.at(-1) > 5) frames.push(i);
      else if (env[i] > env[frames.at(-1)]) frames[frames.length - 1] = i;
    }
    localMean += (env[i] - localMean) * 0.012;
  }
  // Recover sub-hop onset positions for sharp attacks. Keep the envelope weights for tempo voting.
  const weights = new Map();
  const peaks = frames.map((f) => {
    const start = f * hop,
      gate = peakLevel[f] * 0.2;
    let at = start;
    while (
      at < Math.min(start + hop - 1, length - 1) &&
      channels.every((channel) => Math.abs(channel[at]) < gate)
    )
      at++;
    const index = at / hop;
    weights.set(index, env[f]);
    return index;
  });
  return { peaks, weights, rate, waveform, bands, env, length, channels, hop };
}

export function reviewAttacks(samples, sr) {
  const { peaks, weights, rate } = measureAttacks(samples, sr);
  return peaks.map((p) => [Math.round((1000 * p) / rate), Math.round(weights.get(p) * 100)]);
}

export function analyze(samples, sr) {
  const { peaks, weights, rate, waveform, bands, env, length, channels, hop } = measureAttacks(samples, sr);
  const timing = detectTiming(peaks, weights, rate);
  if (peaks.length >= 5 && timing.length <= 1 && (timing[0]?.confidence ?? 0) < 0.5) {
    const steady = steadyPulse(bands, rate, channels.length * hop, timing[0]?.bpm);
    if (steady) timing[0] = { ...steady, t: firstBeat(steady, (peaks[0] * 1000) / rate) };
  }
  const first = timing[0];
  return {
    waveform,
    points: timing.map((p, i) => {
      const beat = 60000 / p.bpm;
      const meter = estimateMeter(env, rate, p.t, timing[i + 1]?.t ?? (length * 1000) / sr, beat);
      return { t: p.t, beat, meter: meter ?? 4, meterDetected: meter != null };
    }),
    bpm: first?.bpm ?? null,
    offset: first?.t ?? 0,
    confidence: first?.confidence ?? 0,
  };
}

// Score repeating accents against held-out bars. Equal-strength clicks and
// ambiguous patterns leave the existing time signature in place.
function estimateMeter(envelope, rate, start, end, beat) {
  const accents = [],
    radius = (Math.min(55, beat * 0.12) * rate) / 1000;
  for (let ms = start; ms < end - beat * 0.15; ms += beat) {
    const center = (ms * rate) / 1000;
    let peak = 0;
    for (
      let i = Math.max(0, Math.floor(center - radius));
      i <= Math.min(envelope.length - 1, center + radius);
      i++
    )
      peak = Math.max(peak, envelope[i]);
    accents.push(peak);
  }
  const mean = accents.reduce((a, b) => a + b, 0) / accents.length;
  const variance = accents.reduce((sum, v) => sum + (v - mean) ** 2, 0);
  if (!mean || variance < accents.length * (mean * 0.08) ** 2) return null;
  let best = null,
    high = 0.32;
  for (const meter of [4, 3, 5, 7]) {
    if (accents.length < meter * 4) continue;
    const sums = [new Float64Array(meter), new Float64Array(meter)];
    const counts = [new Uint32Array(meter), new Uint32Array(meter)];
    accents.forEach((v, i) => {
      const fold = Math.floor(i / meter) % 2;
      sums[fold][i % meter] += v;
      counts[fold][i % meter]++;
    });
    const error = accents.reduce((total, v, i) => {
      const fold = 1 - (Math.floor(i / meter) % 2);
      return total + (v - sums[fold][i % meter] / counts[fold][i % meter]) ** 2;
    }, 0);
    const score = 1 - error / variance;
    if (score > high) {
      best = meter;
      high = score;
    }
  }
  return best;
}

// Measure repetition independently in bass, midrange and treble. An alternating
// kick and snare can give a strong two-beat cycle while hats still mark every beat.
function steadyPulse(bands, rate, energyScale, onsetBpm) {
  const length = bands[0].length,
    window = Math.round(10 * rate);
  if (length < 3 * window) return null;
  for (const band of bands) {
    let energy = 0,
      previous = 0;
    for (let i = 0; i < length; i++) {
      energy += 0.28 * (band[i] / energyScale - energy);
      const level = Math.log1p(80 * Math.sqrt(energy));
      band[i] = Math.max(0, level - previous);
      previous = level;
    }
  }
  const estimates = [];
  for (let start = 0; start + window <= length; start += window)
    estimates.push(windowPulse(bands, start, window, rate));
  if (length % window >= window / 2) estimates.push(windowPulse(bands, length - window, window, rate));

  const clear = estimates.filter((estimate) => estimate.score > 0.11);
  if (clear.length < Math.max(3, estimates.length * 0.6)) return null;
  const sorted = clear.map((estimate) => estimate.bpm).sort((a, b) => a - b);
  let bpm = sorted[Math.floor(sorted.length / 2)];
  const supported = (candidate, fraction) =>
    clear.every((estimate) => estimate.support(candidate) >= estimate.score * fraction);

  // Dense subdivisions can put the onset-interval vote at double the beat rate.
  if (onsetBpm && supported(onsetBpm, 0.85)) bpm = onsetBpm;
  else if (onsetBpm >= 110 && supported(onsetBpm / 2, 0.85)) bpm = onsetBpm / 2;
  else if (onsetBpm && nearTempo(2 * bpm, onsetBpm)) return null;
  if (!supported(bpm, 0.6)) return null;
  return { ...fitPulseGrid(bands, rate, bpm), confidence: clear.length / estimates.length };
}

function windowPulse(bands, start, length, rate) {
  const maxLag = Math.ceil((120 * rate) / 55) + 1;
  const correlation = new Float64Array(maxLag + 1);
  for (const band of bands) {
    const signal = band.slice(start, start + length);
    const mean = signal.reduce((sum, value) => sum + value, 0) / length;
    let energy = 0;
    for (let i = 0; i < length; i++) {
      signal[i] -= mean;
      energy += signal[i] ** 2;
    }
    if (energy < 1e-6) continue;
    for (let lag = Math.floor((60 * rate) / 235); lag <= maxLag; lag++) {
      let cross = 0;
      for (let i = lag; i < length; i++) cross += signal[i] * signal[i - lag];
      correlation[lag] += cross / (energy * bands.length);
    }
  }
  const at = (lag) => {
    const index = Math.floor(lag);
    return correlation[index] + (lag - index) * (correlation[index + 1] - correlation[index]);
  };
  const support = (bpm) => {
    if (bpm < 55 || bpm > 235) return 0;
    const lag = (rate * 60) / bpm;
    return 0.7 * at(lag) + 0.3 * at(2 * lag);
  };
  let best = { bpm: 0, score: 0, support };
  for (let bpm = 55; bpm <= 235; bpm += 0.25) {
    const score = support(bpm) * (bpm < 75 || bpm > 175 ? 0.9 : 1);
    if (score > best.score) best = { bpm, score, support };
  }
  return best;
}

function fitPulseGrid(bands, rate, bpm) {
  const envelope = new Float32Array(bands[0].length);
  for (const band of bands) {
    const sum = band.reduce((total, value) => total + value, 0);
    if (sum > 0) for (let i = 0; i < envelope.length; i++) envelope[i] += band[i] / sum;
  }
  // For long recordings fit the most active four minutes. Keep absolute frame
  // times so the resulting phase still refers to the beginning of the audio.
  const length = Math.min(envelope.length, Math.round(240 * rate));
  let start = 0,
    sum = 0,
    bestSum = 0;
  for (let i = 0; i < envelope.length; i++) {
    sum += envelope[i];
    if (i >= length) sum -= envelope[i - length];
    if (i >= length - 1 && sum > bestSum) {
      bestSum = sum;
      start = i - length + 1;
    }
  }
  const bins = 64,
    profile = new Float64Array(bins);
  let fit;
  function evaluate(candidate) {
    profile.fill(0);
    const step = (bins * candidate) / (60 * rate);
    let phase = (start * step) % bins;
    for (let i = start; i < start + length; i++) {
      const bin = Math.floor(phase),
        fraction = phase - bin;
      profile[bin] += envelope[i] * (1 - fraction);
      profile[(bin + 1) % bins] += envelope[i] * fraction;
      phase = (phase + step) % bins;
    }
    // Concentration across all phases keeps syncopated attacks from cancelling
    // each other. The strongest cluster supplies the beat offset.
    let energy = 0,
      peak = 0,
      peakBin = 0;
    for (let i = 0; i < bins; i++) {
      const value = (profile[(i + bins - 1) % bins] + 2 * profile[i] + profile[(i + 1) % bins]) / 4;
      energy += value * value;
      if (value > peak) {
        peak = value;
        peakBin = i;
      }
    }
    if (!fit || energy > fit.energy)
      fit = { energy, bpm: candidate, offset: Math.round(((peakBin / bins) * 60000) / candidate) };
  }
  const coarse = Math.min(0.05, (12 * rate) / length);
  for (let candidate = bpm - 1.5; candidate <= bpm + 1.5; candidate += coarse) evaluate(candidate);
  const center = fit.bpm;
  for (let i = -8; i <= 8; i++) evaluate(center + (i * coarse) / 8);
  return { bpm: Math.round(fit.bpm * 100) / 100, offset: fit.offset };
}

function estimate(peaks, weights, rate) {
  if (peaks.length < 5 || peaks.at(-1) - peaks[0] < rate * 1.6) return null;
  // Vote for consistent intervals spanning both neighboring and distant onsets.
  const votes = new Float64Array(1801);
  for (let i = 0; i < peaks.length; i++)
    for (let j = i + 1; j < peaks.length && peaks[j] - peaks[i] < rate * 4; j++) {
      const dt = (peaks[j] - peaks[i]) / rate;
      for (let count = 1; count <= 8; count++) {
        const bpm = (60 * count) / dt;
        if (bpm < 55 || bpm > 235) continue;
        const center = Math.round((bpm - 55) * 10),
          weight = Math.sqrt(weights.get(peaks[i]) * weights.get(peaks[j])) / Math.sqrt(count);
        for (let d = -10; d <= 10; d++) {
          const k = center + d;
          if (k >= 0 && k < votes.length) votes[k] += weight * (1 - Math.abs(d) / 11);
        }
      }
    }
  const candidates = [];
  for (let i = 1; i < votes.length - 1; i++)
    if (votes[i] >= votes[i - 1] && votes[i] > votes[i + 1]) candidates.push(i);
  candidates.sort((a, b) => votes[b] - votes[a]);
  const strongest = [];
  for (const v of candidates) {
    if (strongest.every((x) => Math.abs(x - v) > 22)) strongest.push(v);
    if (strongest.length === 7) break;
  }
  const sampled = peaks.filter((_, i) => i % Math.max(1, Math.floor(peaks.length / 1500)) === 0);
  let best = { score: -1, bpm: null, offset: 0, confidence: 0 };
  for (const v of strongest)
    for (let delta = -0.85; delta <= 0.86; delta += 0.05) {
      const bpm = 55 + v / 10 + delta,
        period = (rate * 60) / bpm;
      let x = 0,
        y = 0,
        w = 0;
      for (const i of sampled) {
        const angle = (i / period) * Math.PI * 2,
          amp = weights.get(i);
        x += Math.cos(angle) * amp;
        y += Math.sin(angle) * amp;
        w += amp;
      }
      const concentration = Math.hypot(x, y) / w;
      const score =
        (0.18 + concentration) *
        Math.sqrt(votes[v] / votes[strongest[0]]) *
        (bpm >= 75 && bpm <= 175 ? 1 : 0.91);
      if (score > best.score) {
        let offset = (((Math.atan2(y, x) / (Math.PI * 2) + 1) % 1) * 60000) / bpm;
        if (offset > 60000 / bpm - 12) offset = 0;
        best = {
          score,
          bpm: Math.round(bpm * 100) / 100,
          offset: Math.round(offset),
          confidence: concentration,
        };
      }
    }
  // The circular mean can drift toward syncopated offbeats. Align its phase
  // with the densest cluster of actual attacks in the surrounding quarter beat.
  if (best.bpm) {
    const period = 60000 / best.bpm,
      bins = Math.max(12, Math.round(period / 4)),
      hist = new Float64Array(bins);
    for (const i of sampled) {
      const bin = Math.round(((((i * 1000) / rate) % period) / period) * bins) % bins;
      for (let d = -3; d <= 3; d++) hist[(bin + d + bins) % bins] += weights.get(i) * (4 - Math.abs(d));
    }
    let strongestBin = -1;
    for (let j = 0; j < bins; j++) {
      const delta = Math.abs((j / bins) * period - best.offset);
      if (Math.min(delta, period - delta) < period / 5 && (strongestBin < 0 || hist[j] > hist[strongestBin]))
        strongestBin = j;
    }
    if (strongestBin >= 0) best.offset = Math.round((strongestBin / bins) * period);
  }
  if (!best.bpm) return null;
  // Regression across on-grid attacks resolves the period more precisely than
  // the initial tempo histogram, especially in short timing sections.
  const originalPeriod = 60000 / best.bpm;
  let weight = 0,
    sx = 0,
    sy = 0,
    sxx = 0,
    sxy = 0;
  for (const index of sampled) {
    const time = (index * 1000) / rate,
      beat = Math.round((time - best.offset) / originalPeriod);
    if (Math.abs(time - (best.offset + beat * originalPeriod)) > Math.min(32, originalPeriod * 0.09))
      continue;
    const w = weights.get(index);
    weight += w;
    sx += w * beat;
    sy += w * time;
    sxx += w * beat * beat;
    sxy += w * beat * time;
  }
  const denominator = weight * sxx - sx * sx;
  if (denominator > 0) {
    const period = (weight * sxy - sx * sy) / denominator;
    if (Math.abs(period / originalPeriod - 1) < 0.015) {
      const phase = (sy - period * sx) / weight;
      best.bpm = Math.round((60000 / period) * 100) / 100;
      best.offset = Math.round(((phase % period) + period) % period);
      if (best.offset > period - 8) best.offset = 0;
    }
  }
  return best;
}

function nearTempo(a, b) {
  return Math.abs(Math.log(a / b)) < 0.024;
}
function lowerBound(values, x) {
  let lo = 0,
    hi = values.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (values[mid] < x) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}
function detectTiming(peaks, weights, rate) {
  if (peaks.length < 5) return [];
  const local = (start, end) => peaks.slice(lowerBound(peaks, start * rate), lowerBound(peaks, end * rate));
  const begin = peaks[0] / rate,
    finish = (peaks.at(-1) + 1) / rate;
  // Overlapping local estimates distinguish a persistent tempo change from one
  // syncopated measure. Refit each accepted section using its full interior.
  const width = Math.min(7, Math.max(2.6, (finish - begin) / 5)),
    step = width / 4,
    runs = [];
  for (let start = begin; start + width <= finish + 0.001; start += step) {
    const estimateHere = estimate(local(start, start + width), weights, rate);
    if (!estimateHere || estimateHere.confidence < 0.18) continue;
    const previous = runs.at(-1),
      center = start + width / 2;
    if (previous && nearTempo(previous.bpm, estimateHere.bpm)) {
      previous.last = center;
      previous.count++;
      if (estimateHere.score > previous.best.score) previous.best = estimateHere;
    } else runs.push({ first: center, last: center, count: 1, bpm: estimateHere.bpm, best: estimateHere });
  }
  const stable = [];
  for (const run of runs.filter((r) => r.count >= 2)) {
    const prev = stable.at(-1);
    if (prev && nearTempo(prev.bpm, run.bpm)) prev.last = run.last;
    else stable.push(run);
  }
  if (stable.length < 2) {
    const result = estimate(peaks, weights, rate);
    return result ? [{ ...result, t: firstBeat(result, begin * 1000) }] : [];
  }
  const fits = stable.map((r, i) => {
    const first = i ? r.first - step : begin,
      last = i === stable.length - 1 ? finish : r.last + step;
    const fit = estimate(local(first, last + 0.001), weights, rate);
    return fit && nearTempo(fit.bpm, r.bpm) ? fit : r.best;
  });
  return fits.map((fit, i) => {
    if (!i) return { ...fit, t: firstBeat(fit, begin * 1000) };
    const prev = fits[i - 1],
      center = (stable[i - 1].last + stable[i].first) * 500;
    const lo = Math.max(begin * 1000, center - 3500),
      hi = Math.min(finish * 1000, center + 3500);
    const nearby = local(lo / 1000, hi / 1000),
      period = 60000 / fit.bpm;
    const residual = (ms, f) => {
      const beat = 60000 / f.bpm,
        phase = (ms - f.offset) / beat;
      return Math.min(1, Math.abs(phase - Math.round(phase)) * 4);
    };
    let boundary = center,
      best = Infinity;
    for (let t = fit.offset + Math.ceil((lo - fit.offset) / period) * period; t <= hi; t += period) {
      let loss = 0;
      for (const index of nearby) {
        const ms = (index / rate) * 1000;
        loss += weights.get(index) * residual(ms, ms < t - 12 ? prev : fit);
      }
      // Penalize unsupported beats, including half/double-time transitions.
      for (const [f, a, b] of [
        [prev, lo, t],
        [fit, t, hi],
      ]) {
        const beat = 60000 / f.bpm;
        for (let tick = f.offset + Math.ceil((a - f.offset - 1) / beat) * beat; tick < b - 14; tick += beat) {
          const at = lowerBound(peaks, ((tick - 40) * rate) / 1000);
          if (at >= peaks.length || (peaks[at] * 1000) / rate > tick + 40) loss += 0.3;
        }
      }
      if (loss < best - 0.015) {
        best = loss;
        boundary = t;
      }
    }
    return { ...fit, t: Math.round(boundary) };
  });
}
function firstBeat(fit, firstOnset) {
  const period = 60000 / fit.bpm;
  return Math.max(
    0,
    Math.round(fit.offset + Math.max(0, Math.floor((firstOnset - fit.offset + 30) / period)) * period)
  );
}
if (typeof self !== 'undefined' && typeof document === 'undefined')
  self.onmessage = (e) => {
    try {
      self.postMessage(analyze(e.data.samples, e.data.rate));
    } catch (error) {
      self.postMessage({ error: error.message });
    }
  };
