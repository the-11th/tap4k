// No-mod 4K strain calculation, based on osu!mania's 20241007 model.
// Upstream: https://github.com/ppy/osu/tree/master/osu.Game.Rulesets.Mania/Difficulty
// Copyright (c) ppy Pty Ltd. MIT license in lib/osu-difficulty-LICENSE.txt.
const decay = (base, elapsed) => Math.pow(base, elapsed / 1000);

export function maniaStars(notes) {
  if (notes.length < 2) return 0;
  const sorted = [...notes].sort((a, b) => a.t - b.t);
  const lastInColumn = Array(4).fill(null),
    columnStrain = Array(4).fill(0);
  const peaks = [];
  let individual = 0,
    overall = 1,
    sectionPeak = 0;
  let sectionEnd = Math.ceil(sorted[1].t / 400) * 400;
  for (let i = 1; i < sorted.length; i++) {
    const { lane, t, end } = sorted[i],
      release = end ?? t,
      last = sorted[i - 1].t;
    while (t > sectionEnd) {
      peaks.push(sectionPeak);
      const elapsed = sectionEnd - last;
      sectionPeak = individual * decay(0.125, elapsed) + overall * decay(0.3, elapsed);
      sectionEnd += 400;
      // Contributions below floating-point precision cannot change the displayed SR.
      if (sectionPeak < 1e-14 && t > sectionEnd) sectionEnd = Math.ceil(t / 400) * 400;
    }

    let holdFactor = 1,
      overlap = false,
      releaseGap = release - t;
    for (const earlier of lastInColumn) {
      if (!earlier) continue;
      const tail = earlier.end ?? earlier.t;
      releaseGap = Math.min(releaseGap, Math.abs(release - tail));
      if (t - earlier.t <= 1) continue;
      if (tail - release > 1) holdFactor = 1.25;
      if (tail - t > 1 && release - tail > 1) overlap = true;
    }
    const laneElapsed = t - (lastInColumn[lane]?.t ?? 0);
    columnStrain[lane] = columnStrain[lane] * decay(0.125, laneElapsed) + 2 * holdFactor;
    const interval = t - last;
    individual = interval <= 1 ? Math.max(individual, columnStrain[lane]) : columnStrain[lane];
    const releaseStrain = overlap ? 1 / (1 + Math.exp(-0.27 * (releaseGap - 30))) : 0;
    overall = overall * decay(0.3, interval) + holdFactor * (1 + releaseStrain);
    sectionPeak = Math.max(sectionPeak, individual + overall);
    lastInColumn[lane] = sorted[i];
  }
  peaks.push(sectionPeak);
  peaks.sort((a, b) => b - a);
  let rating = 0,
    weight = 1;
  for (const peak of peaks) {
    rating += weight * peak;
    weight *= 0.9;
  }
  return rating * 0.018;
}

// Use the same precision as the displayed rating at tier boundaries.
export function starBand(stars) {
  return Math.min(6, Math.max(0, Math.floor(Number(stars.toFixed(2)))));
}

export function ratingText(stars, label = '★ ' + stars.toFixed(2)) {
  const span = document.createElement('span');
  span.dataset.starBand = starBand(stars);
  span.textContent = label;
  return span;
}

export const difficultySectionMs = 3000;

// Note actions per second, with a small contribution for sustaining occupied lanes.
export function sectionDifficulty(notes, duration) {
  const levels = new Float64Array(Math.max(1, Math.ceil(duration / difficultySectionMs)));
  const bucket = (t) => Math.max(0, Math.min(levels.length - 1, Math.floor(t / difficultySectionMs)));
  for (const note of notes) {
    const first = bucket(note.t);
    levels[first] += 1;
    if (note.end == null) continue;
    const last = bucket(note.end);
    levels[last] += 0.5;
    for (let i = first; i <= last; i++)
      levels[i] +=
        Math.max(
          0,
          Math.min(note.end, (i + 1) * difficultySectionMs) - Math.max(note.t, i * difficultySectionMs)
        ) / difficultySectionMs;
  }
  return levels.map((level) => level / 3);
}
